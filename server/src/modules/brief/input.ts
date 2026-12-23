/**
 * Input assembly: caps (D7) then a measured cut loop (D6). Every size check counts the
 * FULLY rendered messages, so wrappers and markers are included; each cut strictly
 * shrinks the state, so the loop terminates.
 */
import type { PrBriefRecord, SmartDiffRole } from '@devdigest/shared';
import type { Tokenizer } from '../../adapters/tokenizer/index.js';
import {
  BLAST_ENDPOINTS_MAX, BLAST_FILES_MAX, BLAST_LINES_PER_FILE_MAX, DESCRIPTION_MAX_CHARS,
  DIFF_FILES_MAX, INPUT_TOKEN_BUDGET, INTENT_GOAL_MAX, INTENT_ITEMS_MAX, INTENT_ITEM_CHARS,
  RANGES_PER_FILE_MAX, SPEC_DOCS_MAX, SPEC_TOKENS_MAX, ellipsize,
} from './constants.js';
import type { Range } from './hunks.js';
import { renderUserPrompt, type PromptSections } from './prompt.js';

export class BriefBudgetError extends Error {
  constructor() {
    super('brief input exceeds the token budget even after every cut');
  }
}

export interface BriefFileFact {
  path: string;
  role: SmartDiffRole;
  additions: number;
  deletions: number;
  /** Full new-side ranges (from hunk headers; never the patch). */
  ranges: Range[];
}

export interface BriefFacts {
  title: string;
  description: string | null;
  files: BriefFileFact[];
  intent: { intent: string; in_scope: string[]; out_of_scope: string[]; stale: boolean } | null;
  blast: { summary: string; callers: { file: string; line: number }[]; endpoints: string[] } | null;
  specs: { path: string; content: string; truncated?: boolean }[];
  skippedSpecs: string[];
}

/** What actually went to the model — the only things grounding may accept (D9). */
export interface Retained {
  /** ALL diff files of the PR with their full ranges. */
  diff: Map<string, Range[]>;
  /** Retained Blast caller files/lines, minus paths that are diff files. */
  blast: Map<string, Set<number>>;
}

export interface BriefMessage {
  role: 'system' | 'user';
  content: string;
}

export interface AssembledBrief {
  messages: BriefMessage[];
  inputTokens: number;
  provenance: PrBriefRecord['provenance'];
  retained: Retained;
}

// First cut first: boilerplate, docs, tests, wiring, core (cut from the end of the list).
const KEEP_ORDER: SmartDiffRole[] = ['core', 'wiring', 'tests', 'docs', 'boilerplate'];

export function assembleBriefInput(
  facts: BriefFacts,
  systemPrompt: string,
  tokenizer: Tokenizer,
): AssembledBrief {
  const sysTokens = tokenizer.count(systemPrompt);
  const roles: Record<string, number> = {};
  for (const f of facts.files) roles[f.role] = (roles[f.role] ?? 0) + 1;

  const sorted = [...facts.files].sort((a, b) => KEEP_ORDER.indexOf(a.role) - KEEP_ORDER.indexOf(b.role));
  const sections: PromptSections = {
    title: facts.title,
    totals: {
      files: facts.files.length,
      additions: facts.files.reduce((n, f) => n + f.additions, 0),
      deletions: facts.files.reduce((n, f) => n + f.deletions, 0),
      roles,
    },
    description: null,
    intent: null,
    blast: null,
    files: [],
    omitted: {},
    specs: [],
  };

  const measure = () => sysTokens + tokenizer.count(renderUserPrompt(sections));
  /** Largest n in [0, max] for which the input fits (monotone in n); leaves state at that n. */
  const shrink = (max: number, set: (n: number) => void): number => {
    let lo = 0;
    let hi = max;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      set(mid);
      if (measure() <= INPUT_TOKEN_BUDGET) lo = mid;
      else hi = mid - 1;
    }
    set(lo);
    return lo;
  };

  // ---- caps (D7) ----
  let intentTruncated = false;
  if (facts.intent) {
    const cap = (xs: string[]) => {
      if (xs.length > INTENT_ITEMS_MAX || xs.some((x) => x.length > INTENT_ITEM_CHARS)) intentTruncated = true;
      return xs.slice(0, INTENT_ITEMS_MAX).map((x) => ellipsize(x, INTENT_ITEM_CHARS));
    };
    if (facts.intent.intent.length > INTENT_GOAL_MAX) intentTruncated = true;
    sections.intent = {
      goal: ellipsize(facts.intent.intent, INTENT_GOAL_MAX),
      in_scope: cap(facts.intent.in_scope),
      out_of_scope: cap(facts.intent.out_of_scope),
    };
  }

  const descOriginal = facts.description?.trim() ? facts.description : null;
  if (descOriginal) {
    sections.description = {
      text: descOriginal.slice(0, DESCRIPTION_MAX_CHARS),
      cut: descOriginal.length > DESCRIPTION_MAX_CHARS,
    };
  }

  if (facts.blast) {
    const byFile = new Map<string, Set<number>>();
    for (const c of facts.blast.callers) {
      const set = byFile.get(c.file) ?? new Set<number>();
      set.add(c.line);
      byFile.set(c.file, set);
    }
    sections.blast = {
      summary: facts.blast.summary,
      callers: [...byFile]
        .slice(0, BLAST_FILES_MAX)
        .map(([file, set]) => ({ file, lines: [...set].sort((a, b) => a - b).slice(0, BLAST_LINES_PER_FILE_MAX) })),
      endpoints: facts.blast.endpoints.slice(0, BLAST_ENDPOINTS_MAX),
    };
  }
  // Only dropped files/endpoints count as a cut; the per-file line cap alone is not reported.
  let blastTruncated =
    !!facts.blast &&
    (new Set(facts.blast.callers.map((c) => c.file)).size > BLAST_FILES_MAX ||
      facts.blast.endpoints.length > BLAST_ENDPOINTS_MAX);

  let specsTruncated = facts.specs.length > SPEC_DOCS_MAX;
  const specStatus = new Map<string, 'used' | 'truncated' | 'skipped'>(facts.skippedSpecs.map((p) => [p, 'skipped']));
  let specBudget = SPEC_TOKENS_MAX;
  for (const d of facts.specs.slice(0, SPEC_DOCS_MAX)) {
    const t = tokenizer.count(d.content);
    if (specBudget <= 0) {
      specStatus.set(d.path, 'skipped');
      specsTruncated = true;
      continue;
    }
    let content = d.content;
    let cut = !!d.truncated;
    if (t > specBudget) {
      let lo = 0;
      let hi = content.length;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (tokenizer.count(content.slice(0, mid)) <= specBudget) lo = mid;
        else hi = mid - 1;
      }
      content = content.slice(0, lo);
      cut = true;
      specsTruncated = true;
    }
    specBudget -= tokenizer.count(content);
    sections.specs.push({ path: d.path, content, cut });
    specStatus.set(d.path, cut ? 'truncated' : 'used');
  }
  for (const d of facts.specs.slice(SPEC_DOCS_MAX)) specStatus.set(d.path, 'skipped');

  const listed = sorted.slice(0, DIFF_FILES_MAX);
  const addOmitted = (f: { role: string }) => (sections.omitted[f.role] = (sections.omitted[f.role] ?? 0) + 1);
  sections.files = listed.map((f) => ({ ...f, ranges: f.ranges.slice(0, RANGES_PER_FILE_MAX) }));
  sorted.slice(DIFF_FILES_MAX).forEach(addOmitted);

  // ---- measured cut loop (D7 order) ----
  const cutSpecs = (): boolean => {
    if (sections.specs.length === 0) return false;
    specsTruncated = true;
    if (sections.specs.length > 1) {
      specStatus.set(sections.specs.pop()!.path, 'skipped');
      return true;
    }
    const d = sections.specs[0]!;
    d.cut = true;
    const keep = shrink(d.content.length - 1, (n) => (d.content = facts.specs.find((s) => s.path === d.path)!.content.slice(0, n)));
    if (keep === 0 || d.content.length === 0) {
      sections.specs.pop();
      specStatus.set(d.path, 'skipped');
    } else specStatus.set(d.path, 'truncated');
    return true;
  };
  const cutDescription = (): boolean => {
    const d = sections.description;
    if (!d) return false;
    d.cut = true;
    const full = d.text;
    const keep = shrink(full.length - 1, (n) => (d.text = full.slice(0, n)));
    if (keep === 0) sections.description = null;
    return true;
  };
  const cutBlast = (): boolean => {
    const b = sections.blast;
    if (!b) return false;
    if (b.callers.length > 0) b.callers.pop();
    else if (b.endpoints.length > 0) b.endpoints.pop();
    else return false;
    blastTruncated = true;
    return true;
  };
  const cutDiff = (): boolean => {
    const f = sections.files.pop();
    if (!f) return false;
    addOmitted(f);
    return true;
  };

  while (measure() > INPUT_TOKEN_BUDGET) {
    if (cutSpecs() || cutDescription() || cutBlast() || cutDiff()) continue;
    throw new BriefBudgetError();
  }

  const messages: BriefMessage[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: renderUserPrompt(sections) },
  ];
  const inputTokens = measure();

  const diff = new Map(facts.files.map((f) => [f.path, f.ranges]));
  const blast = new Map<string, Set<number>>();
  for (const c of sections.blast?.callers ?? []) if (!diff.has(c.file)) blast.set(c.file, new Set(c.lines));

  const specDocs = [...specStatus].map(([path, status]) => ({ path, status }));
  return {
    messages,
    inputTokens,
    retained: { diff, blast },
    provenance: {
      intent: { status: facts.intent ? 'used' : 'absent', stale: facts.intent?.stale ?? null, truncated: intentTruncated },
      blast: {
        status: sections.blast ? 'used' : 'absent',
        caller_files: sections.blast?.callers.length ?? 0,
        truncated: blastTruncated,
      },
      diff: {
        status: 'used',
        files: facts.files.length,
        files_listed: sections.files.length,
        truncated: sections.files.length < facts.files.length,
      },
      description: {
        status: sections.description ? 'used' : 'absent',
        chars: sections.description?.text.length ?? 0,
        truncated: !!descOriginal && (sections.description === null || sections.description.cut),
      },
      specs: {
        status: sections.specs.length > 0 ? 'used' : 'absent',
        docs: specDocs,
        truncated: specsTruncated,
      },
    },
  };
}
