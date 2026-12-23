import type { AgentEvalCase } from "@devdigest/shared";

export const countKinds = (c: AgentEvalCase) => ({
  mustFind: c.expectations.filter((e) => e.kind === "must_find").length,
  mustNot: c.expectations.filter((e) => e.kind === "must_not_flag").length,
});
