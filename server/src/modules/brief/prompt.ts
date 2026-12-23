/** Prompt assembly: system prompt from the template + one fully-wrapped facts message (AC-40). */
import { renderPrompt } from '../../platform/prompts.js';
import { wrapUntrusted } from '../../platform/prompt.js';
import { CAPS_TEXT } from './constants.js';
import type { Range } from './hunks.js';

export async function buildSystemPrompt(): Promise<string> {
  const out = await renderPrompt('brief.system.md', { caps: CAPS_TEXT });
  if (out.includes('{{')) throw new Error('brief.system.md has an unresolved placeholder');
  return out;
}

export interface PromptFile {
  path: string;
  role: string;
  additions: number;
  deletions: number;
  ranges: readonly Range[];
}

/** Everything that reaches the model, in its current (possibly cut) state. */
export interface PromptSections {
  title: string;
  totals: { files: number; additions: number; deletions: number; roles: Record<string, number> };
  description: { text: string; cut: boolean } | null;
  intent: { goal: string; in_scope: string[]; out_of_scope: string[] } | null;
  blast: { summary: string; callers: { file: string; lines: number[] }[]; endpoints: string[] } | null;
  files: PromptFile[];
  /** Files cut from `files`, by role, rendered as one counts line. */
  omitted: Record<string, number>;
  specs: { path: string; content: string; cut: boolean }[];
}

const CUT = '[truncated]';

const rangeText = (r: Range) => `+${r[0]}..${r[1]}`;
const counts = (m: Record<string, number>) =>
  Object.entries(m)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${k} ${n}`)
    .join(', ');

export function renderUserPrompt(s: PromptSections): string {
  const parts: string[] = ['Pull request facts follow. Write the brief as JSON.'];
  parts.push(wrapUntrusted('pr-title', s.title));
  parts.push(
    `totals: ${s.totals.files} files, +${s.totals.additions} -${s.totals.deletions}; roles: ${counts(s.totals.roles) || 'none'}`,
  );
  if (s.description) {
    parts.push(wrapUntrusted('pr-description', s.description.text + (s.description.cut ? `\n${CUT}` : '')));
  }
  if (s.intent) {
    const list = (xs: string[]) => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '(none)');
    parts.push(
      wrapUntrusted(
        'intent',
        `goal: ${s.intent.goal}\nin scope:\n${list(s.intent.in_scope)}\nout of scope:\n${list(s.intent.out_of_scope)}`,
      ),
    );
  }
  if (s.blast) {
    const callers = s.blast.callers.map((c) => `${c.file}: lines ${c.lines.join(', ')}`);
    parts.push(
      wrapUntrusted(
        'blast-radius',
        [
          `summary: ${s.blast.summary}`,
          `caller files:\n${callers.join('\n') || '(none)'}`,
          ...(s.blast.endpoints.length ? [`impacted endpoints:\n${s.blast.endpoints.join('\n')}`] : []),
        ].join('\n'),
      ),
    );
  }
  const lines = s.files.map(
    (f) => `${f.path} | ${f.role} | +${f.additions} -${f.deletions} | ${f.ranges.map(rangeText).join(' ') || 'no ranges'}`,
  );
  const more = counts(s.omitted);
  if (more) lines.push(`(more files not listed: ${more})`);
  parts.push(wrapUntrusted('diff-files', lines.join('\n') || '(none)'));
  for (const d of s.specs) parts.push(wrapUntrusted(`spec:${d.path}`, d.content + (d.cut ? `\n${CUT}` : '')));
  return parts.join('\n\n');
}
