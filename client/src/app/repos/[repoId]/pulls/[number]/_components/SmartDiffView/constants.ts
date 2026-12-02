import type { SmartDiffRole } from "@devdigest/shared";

/** `prReview` message key per role (under `smartDiff`). */
export const ROLE_LABEL_KEY: Record<SmartDiffRole, string> = {
  core: "smartDiff.coreLabel",
  tests: "smartDiff.testsLabel",
  wiring: "smartDiff.wiringLabel",
  docs: "smartDiff.docsLabel",
  boilerplate: "smartDiff.boilerplateLabel",
};

/** Group marker colour per role (CSS variables from the design system). */
export const ROLE_COLOR: Record<SmartDiffRole, string> = {
  core: "var(--accent)",
  tests: "var(--sugg)",
  wiring: "var(--warn)",
  docs: "var(--info)",
  boilerplate: "var(--text-muted)",
};

/** Groups that start collapsed (and whose file cards start collapsed once opened). */
export const COLLAPSED_ROLES: readonly SmartDiffRole[] = ["docs", "boilerplate"];
