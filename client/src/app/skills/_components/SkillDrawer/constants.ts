import type { SkillSource } from "@devdigest/shared";

/**
 * Sources whose body is someone else's text and gets the "review before
 * attaching" notice. `manual` is yours; `extracted` was generated from your own
 * repo and accepted by you on the Conventions page — no notice for either.
 */
export const THIRD_PARTY_SOURCES: ReadonlySet<SkillSource> = new Set([
  "imported_url",
  "imported_file",
  "community",
]);
