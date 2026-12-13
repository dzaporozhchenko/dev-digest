/** Prompt assembly: system prompt from the template + a bounded, fully-wrapped facts block. */
import { renderPrompt } from '../../platform/prompts.js';
import { wrapUntrusted } from '../../platform/prompt.js';
import type { RepoFacts } from '../repo-intel/types.js';
import { CAPS_TEXT, FACTS_BLOCK_MAX_CHARS } from './constants.js';
import type { DerivedFacts, TourInputs } from './derive.js';
import { truncate } from './helpers.js';

export const TRUNCATION_NOTE = '[facts truncated]';
const MIN_KEEP_CHARS = 200;

interface Block {
  label: string;
  text: string;
  /** The header is never trimmed or dropped. */
  fixed?: boolean;
}

const render = (blocks: Block[]) => blocks.map((b) => wrapUntrusted(b.label, b.text)).join('\n\n');

export async function buildSystemPrompt(): Promise<string> {
  const out = await renderPrompt('onboarding.system.md', { caps: CAPS_TEXT });
  if (out.includes('{{')) throw new Error('onboarding.system.md has an unresolved placeholder');
  return out;
}

export function buildUserPrompt(factsBlock: string): string {
  return `Repository facts follow. Write the onboarding tour as JSON.\n\n${factsBlock}`;
}

const list = (lines: string[]) => lines.join('\n');

function blocksFor(input: TourInputs, d: DerivedFacts): Block[] {
  const { facts, graph } = input;
  const blocks: Block[] = [];
  blocks.push({
    label: 'repo-header',
    fixed: true,
    text: list([
      `repo: ${truncate(input.repo.fullName, 200)}`,
      `default branch: ${truncate(input.repo.defaultBranch, 100)}`,
      `index status: ${d.indexStatus}`,
      ...(d.description ? [`description: ${truncate(d.description, 300)}`] : []),
    ]),
  });
  blocks.push({
    label: 'stack-and-manifests',
    text: list([
      `stack: ${d.stack.join(', ') || '(unknown)'}`,
      ...facts.manifests.map(
        (m) => `${m.path} (${m.ecosystem}) name=${m.name ?? '-'} deps=${m.deps.slice(0, 15).join(', ') || '-'}`,
      ),
    ]),
  });
  if (graph.moduleGraph.nodes.length > 0) {
    blocks.push({
      label: 'module-graph',
      text: list([
        ...graph.moduleGraph.nodes.map((n) => `module ${n.id} (${n.files} files)`),
        ...graph.moduleGraph.edges.map((e) => `${e.from} -> ${e.to} (${e.count})`),
      ]),
    });
  }
  blocks.push({
    label: 'reading-path',
    text:
      list(
        d.reading.items.map(
          (i) => `${i.path}${i.score !== null ? ` score=${i.score.toFixed(4)}` : ''}${i.inDegree !== null ? ` inDegree=${i.inDegree}` : ''}`,
        ),
      ) || '(none)',
  });
  blocks.push({
    label: 'critical-paths',
    text: list(d.critical.map((c) => `${c.path} — ${c.description}`)) || '(none)',
  });
  blocks.push({
    label: 'run-steps',
    text: list(d.runSteps.map((s) => `${s.command}${s.source_file ? `   [from ${s.source_file}]` : ''}`)) || '(none)',
  });
  blocks.push({
    label: 'structure',
    text: list(d.structure.map((s) => `${s.dir}/ (${s.files} files)`)) || '(none)',
  });
  blocks.push({
    label: 'routes',
    text: list([`total: ${d.routes.total}`, ...d.routes.listed.map((r) => `${r.file}: ${truncate(r.endpoint, 120)}`)]),
  });
  blocks.push({
    label: 'scripts',
    text: list([`total: ${d.scripts.total}`, ...d.scripts.listed.map((s) => `${s.file}: ${s.name} = ${truncate(s.command, 160)}`)]),
  });
  if (facts.envKeys.length > 0) blocks.push({ label: 'env-key-names', text: facts.envKeys.join('\n') });
  if (facts.readmeHead) blocks.push({ label: 'readme-head', text: facts.readmeHead });
  const excerpts = excerptsOf(facts);
  if (excerpts) blocks.push({ label: 'config-excerpts', text: excerpts });
  return blocks;
}

function excerptsOf(f: RepoFacts): string {
  const parts: string[] = [];
  for (const t of [f.compose, f.makefile, ...f.ci]) if (t) parts.push(`--- ${t.path}\n${t.text}`);
  return parts.join('\n');
}

/**
 * Every repo-derived block is wrapped as untrusted. Over `max` chars: trim, then
 * drop, the lowest-priority block first (header never), and append a note
 * OUTSIDE the wrappers. The result is always <= `max`.
 */
export function buildFactsBlock(
  input: TourInputs,
  d: DerivedFacts,
  max: number = FACTS_BLOCK_MAX_CHARS,
): { text: string; truncated: boolean } {
  const blocks = blocksFor(input, d);
  if (render(blocks).length <= max) return { text: render(blocks), truncated: false };

  const budget = max - TRUNCATION_NOTE.length - 2;
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i]!;
    if (b.fixed) break;
    const excess = render(blocks).length - budget;
    if (excess <= 0) break;
    const keep = b.text.length - excess;
    if (keep >= MIN_KEEP_CHARS) {
      b.text = b.text.slice(0, keep);
      break;
    }
    blocks.splice(i, 1);
  }
  let text = render(blocks);
  if (text.length > budget) text = text.slice(0, budget); // header alone too large: hard cap
  return { text: `${text}\n\n${TRUNCATION_NOTE}`, truncated: true };
}
