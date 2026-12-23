import type { AgentCase } from "../../src/index.js";
import { fixtureReader } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

const REVIEW_STALE_PROMPT = `Напиши юніт-тести для функції isReviewStale з review-stale.ts нижче. Поверни весь файл тестів у відповіді, файлів не створюй.

\`\`\`ts
// review-stale.ts
${fx("review-stale.ts")}
\`\`\``;

export const cases: AgentCase[] = [
  {
    name: "isReviewStale tests pin the clock, restore it, keep the unit real and open with a Covers block",
    kind: "quality",
    prompt: REVIEW_STALE_PROMPT,
    practices: [
      "calls vi.useFakeTimers() and vi.setSystemTime(...) with a fixed date",
      "restores timers with vi.useRealTimers() in afterEach",
      "does not mock or spy on isReviewStale itself",
      "the returned test file starts with a `// Covers:` comment block",
    ],
    threshold: 0.75,
    maxTurns: 12,
  },
];
