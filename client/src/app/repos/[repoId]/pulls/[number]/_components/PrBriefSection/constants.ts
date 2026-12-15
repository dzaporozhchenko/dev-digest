import type { PrBriefFailureReason } from "@devdigest/shared";

/** Failure reasons that are fixed in Settings, not by retrying. */
export const SETTINGS_REASONS: readonly PrBriefFailureReason[] = ["llm_unconfigured"];
export const SETTINGS_HREF = "/settings/api-keys";
