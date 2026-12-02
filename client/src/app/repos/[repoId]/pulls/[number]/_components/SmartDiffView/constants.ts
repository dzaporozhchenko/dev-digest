import type { SmartDiffRole } from "@devdigest/shared";

/** `prReview` message key per role (under `smartDiff`). */
export const ROLE_LABEL_KEY: Record<SmartDiffRole, string> = {
  core: "smartDiff.coreLabel",
  tests: "smartDiff.testsLabel",
  wiring: "smartDiff.wiringLabel",
  docs: "smartDiff.docsLabel",
  boilerplate: "smartDiff.boilerplateLabel",
};

/** `prReview` message key for the one-line role description shown in the group header. */
export const ROLE_DESC_KEY: Record<SmartDiffRole, string> = {
  core: "smartDiff.coreDesc",
  tests: "smartDiff.testsDesc",
  wiring: "smartDiff.wiringDesc",
  docs: "smartDiff.docsDesc",
  boilerplate: "smartDiff.boilerplateDesc",
};

/** Group marker colour per role (CSS variables from the design system). */
export const ROLE_COLOR: Record<SmartDiffRole, string> = {
  core: "var(--accent)",
  tests: "var(--sugg)",
  wiring: "var(--warn)",
  docs: "var(--info)",
  boilerplate: "var(--text-muted)",
};

/** Roles whose group starts collapsed (and whose file cards, once opened, start
 *  collapsed unless they carry findings). */
export const COLLAPSED_ROLES: readonly SmartDiffRole[] = ["docs", "boilerplate"];
