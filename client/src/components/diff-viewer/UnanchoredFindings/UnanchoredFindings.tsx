/* UnanchoredFindings — footer list for findings whose line is not in the shown
   patch, so they never silently disappear. */
"use client";

import React from "react";
import type { FindingRecord } from "@devdigest/shared";
import { cs } from "../comments";
import type { DiffFindingsApi } from "../findings";

export function UnanchoredFindings({
  findings,
  api,
}: {
  findings: FindingRecord[];
  api: DiffFindingsApi;
}) {
  if (findings.length === 0) return null;
  return (
    <div style={cs.outdatedWrap}>
      <span style={cs.outdatedTitle}>{api.labels.unanchored(findings.length)}</span>
      {findings.map((f) => (
        <React.Fragment key={f.id}>{api.renderFinding(f)}</React.Fragment>
      ))}
    </div>
  );
}
