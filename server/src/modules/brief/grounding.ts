/** Grounding (D9–D14): model output -> only files/lines that were really in the input. */
import type { PrBriefRecord, ReviewFocusItem, Risk } from '@devdigest/shared';
import {
  EXPLANATION_MAX, FALLBACK_FOCUS_MAX, FOCUS_MAX, REASON_MAX, REFS_PER_RISK_MAX, RISKS_MAX,
  SUMMARY_MAX, TITLE_MAX, ellipsize,
} from './constants.js';
import type { Range } from './hunks.js';
import type { BriefFileFact, Retained } from './input.js';
import type { PrBriefModelOutput } from './model-output.js';

export interface Grounded {
  summary: string;
  risks: Risk[];
  review_focus: ReviewFocusItem[];
  focus_source: 'model' | 'fallback';
  grounding: PrBriefRecord['grounding'];
}

const norm = (p: string) => p.trim().replace(/^\.?\//, '');

/** Nearest valid line (ties -> lower); `null` when the file has none. */
function nearest(n: number, ranges: readonly Range[] | undefined, lines: Set<number> | undefined): number | null {
  const candidates = ranges ? ranges.map(([s, e]) => Math.min(Math.max(n, s), e)) : [...(lines ?? [])];
  let best: number | null = null;
  for (const c of candidates) {
    if (best === null || Math.abs(c - n) < Math.abs(best - n) || (Math.abs(c - n) === Math.abs(best - n) && c < best)) best = c;
  }
  return best;
}

export function groundBrief(
  output: PrBriefModelOutput,
  retained: Retained,
  diffFiles: BriefFileFact[],
): Grounded {
  const g = { risks_dropped: 0, refs_dropped: 0, focus_dropped: 0, lines_repaired: 0 };

  /** Resolve a path to its grounded target (diff wins over blast); null = not allowed. */
  const target = (file: string) => {
    const path = norm(file);
    const ranges = retained.diff.get(path);
    if (ranges) return { path, ranges, lines: undefined };
    const lines = retained.blast.get(path);
    return lines ? { path, ranges: undefined, lines } : null;
  };
  const fix = (t: NonNullable<ReturnType<typeof target>>, line: number | null): number | null => {
    if (line === null) return null;
    const out = nearest(line, t.ranges, t.lines);
    if (out !== line) g.lines_repaired++;
    return out;
  };

  const ref = (r: PrBriefModelOutput['risks'][number]['file_refs'][number]): string | null => {
    const t = target(r.file);
    if (!t) return null;
    const start = r.start_line === null ? null : fix(t, r.start_line);
    if (start === null) return t.path;
    let end: number | null = null;
    if (r.end_line !== null && r.end_line > start) {
      if (t.ranges) {
        const hunkEnd = t.ranges.find(([s, e]) => start >= s && start <= e)![1];
        end = Math.min(r.end_line, hunkEnd);
        if (end !== r.end_line) g.lines_repaired++;
      } else {
        end = fix(t, r.end_line);
      }
    }
    return end !== null && end > start ? `${t.path}:${start}-${end}` : `${t.path}:${start}`;
  };

  const risks: Risk[] = [];
  for (const r of output.risks) {
    const refs: string[] = [];
    for (const raw of r.file_refs) {
      const s = ref(raw);
      if (s === null || refs.includes(s) || refs.length >= REFS_PER_RISK_MAX) g.refs_dropped++;
      else refs.push(s);
    }
    if (refs.length === 0 || risks.length >= RISKS_MAX) {
      g.risks_dropped++;
      continue;
    }
    risks.push({
      kind: r.kind,
      title: ellipsize(r.title, TITLE_MAX),
      explanation: ellipsize(r.explanation, EXPLANATION_MAX),
      severity: r.severity,
      file_refs: refs,
    });
  }

  /** First valid line of a target (first hunk start / lowest caller line); null when it has none. */
  const firstLine = (t: NonNullable<ReturnType<typeof target>>): number | null =>
    t.ranges ? (t.ranges[0]?.[0] ?? null) : t.lines && t.lines.size > 0 ? Math.min(...t.lines) : null;

  let focus: ReviewFocusItem[] = [];
  for (const f of output.review_focus) {
    const t = target(f.file);
    // A focus item is "file:line" (D9): a missing model line is filled with the file's first valid line.
    let line: number | null = null;
    if (t && f.line !== null) line = fix(t, f.line);
    else if (t) {
      line = firstLine(t);
      if (line !== null) g.lines_repaired++;
    }
    const dup = !!t && focus.some((x) => x.file === t.path && x.line === line);
    if (!t || dup || focus.length >= FOCUS_MAX) g.focus_dropped++;
    else focus.push({ file: t.path, line, reason: ellipsize(f.reason, REASON_MAX) });
  }

  let focus_source: Grounded['focus_source'] = 'model';
  if (focus.length === 0) {
    focus = diffFiles
      .filter((f) => f.role === 'core')
      .sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions) || a.path.localeCompare(b.path))
      .slice(0, FALLBACK_FOCUS_MAX)
      .map((f) => ({ file: f.path, line: f.ranges[0]?.[0] ?? null, reason: `Largest core change (+${f.additions} −${f.deletions})` }));
    if (focus.length > 0) focus_source = 'fallback';
  }

  return { summary: ellipsize(output.summary, SUMMARY_MAX), risks, review_focus: focus, focus_source, grounding: g };
}
