// Types come from @devdigest/shared (server's canonical copy) via the tsconfig path
// alias — `import type` only, so nothing from shared (or its zod v3) is loaded at runtime.
import type {
  Agent,
  BlastRadiusResponse,
  Convention,
  ConventionList,
  ConventionRun,
  PrRef,
  Repo,
  ReviewRecord,
  ReviewRunResponse,
  RunDetail,
} from '@devdigest/shared';

export type {
  Agent,
  BlastRadiusResponse,
  Convention,
  ConventionList,
  ConventionRun,
  PrRef,
  Repo,
  ReviewRecord,
  ReviewRunResponse,
  RunDetail,
};

/** `GET /agents` item; `skill_count` is present on list responses only. */
export type ApiAgent = Agent;

/** Finding as returned inside `RunDetail.review.findings`. */
export type ApiFinding = ReviewRecord['findings'][number];

export type Severity = ApiFinding['severity'];
