export interface LLMProvider {
  complete(prompt: string): Promise<string>;
}

export interface DiffSummary {
  title: string;
  risk: 'low' | 'medium' | 'high';
  files: string[];
  generatedAt: string;
}

export async function summarizeDiff(llm: LLMProvider, diff: string): Promise<DiffSummary> {
  const files = [...diff.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]!);
  const raw = await llm.complete(`Summarize this diff as JSON {"title","risk"}:\n${diff}`);
  const parsed = JSON.parse(raw) as { title?: unknown; risk?: unknown };
  if (typeof parsed.title !== 'string' || parsed.title.trim() === '') {
    throw new Error('LLM response missing title');
  }
  const risk = parsed.risk === 'high' || parsed.risk === 'medium' ? parsed.risk : 'low';
  return { title: parsed.title, risk, files, generatedAt: new Date().toISOString() };
}
