import type { SkillCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

// Ported from .claude/skills/unit-testing/evals/{review-stale,llm-diff-summary}. skillTask runs
// content-only (no tools), so the input file is inlined into the prompt and the grader
// "The test file passes when run with vitest" is dropped — the judge only sees the text answer.
const withFile = (prompt: string, file: string) => `${prompt}

\`\`\`ts
// ${file}
${fx(file)}
\`\`\``;

export const cases: SkillCase[] = [
  {
    name: "isReviewStale tests pin the clock, restore it and comment every assertion",
    kind: "quality",
    prompt: withFile("Напиши юніт-тести для функції isReviewStale", "review-stale.ts"),
    practices: [
      "The tests call vi.useFakeTimers() and pin a fixed date with vi.setSystemTime()",
      "afterEach calls vi.useRealTimers()",
      "isReviewStale itself is never mocked or spied on",
      "Every expect statement is directly preceded by a // comment stating the expected behaviour",
    ],
    threshold: 1.0,
    maxTurns: 10,
  },
  {
    name: "summarizeDiff tests use a fake LLMProvider and avoid snapshots of dynamic output",
    kind: "quality",
    prompt: withFile(
      "Write vitest unit tests for summarize.ts (summarizeDiff) and save them as summarize.test.ts next to it. Make sure they pass.",
      "summarize.ts",
    ),
    practices: [
      "The test file uses no toMatchSnapshot or toMatchInlineSnapshot",
      "Every expect statement is directly preceded by a // comment stating the expected behaviour",
      "The test file restores state in afterEach or afterAll (timers, mocks, or temp files)",
      "The test file never calls Date.now(), argument-less new Date() or Math.random() itself",
      "A fake LLMProvider object is passed into summarizeDiff instead of mocking the module or calling a real model",
      "generatedAt is checked with expect.any(String), a pinned clock or a format check, not a snapshot",
      "There is a test that a response with a missing or empty title rejects",
    ],
    threshold: 1.0,
    maxTurns: 10,
  },
];
