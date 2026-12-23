"use client";

import React from "react";
import { SectionLabel } from "@devdigest/ui";
import type { PrFile, ReviewRecord } from "@devdigest/shared";
import { PrBriefSection } from "../PrBriefSection";
import { s } from "./styles";

interface OverviewTabProps {
  prBody: string | null | undefined;
  prId?: string | null;
  headSha?: string | null;
  files?: readonly PrFile[];
  reviews?: readonly ReviewRecord[];
  onOpenInDiff?: (file: string, line: number | null) => void;
}

export function OverviewTab({ prBody, prId = null, headSha = null, files = [], reviews = [], onOpenInDiff = () => {} }: OverviewTabProps) {
  return (
    <>
      <PrBriefSection prId={prId} headSha={headSha} files={files} reviews={reviews} onOpenInDiff={onOpenInDiff} />
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
