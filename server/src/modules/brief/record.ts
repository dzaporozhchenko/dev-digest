import { PrBriefRecord } from '@devdigest/shared';
import { RECORD_MAX_BYTES } from './constants.js';
import type { Grounded } from './grounding.js';

export class BriefTooLargeError extends Error {
  constructor() {
    super('brief record exceeds the size limit');
  }
}

export interface RecordInput {
  prId: string;
  headSha: string;
  generatedAt: string;
  grounded: Grounded;
  usage: PrBriefRecord['usage'];
  provenance: PrBriefRecord['provenance'];
}

/** Validate and size-cap (UTF-8 bytes): drop the last focus item, then the last risk, until it fits. */
export function buildRecord(i: RecordInput): PrBriefRecord {
  const rec = PrBriefRecord.parse({
    schema_version: 1,
    pr_id: i.prId,
    head_sha: i.headSha,
    generated_at: i.generatedAt,
    summary: i.grounded.summary,
    risks: i.grounded.risks,
    review_focus: i.grounded.review_focus,
    focus_source: i.grounded.focus_source,
    usage: i.usage,
    provenance: i.provenance,
    grounding: i.grounded.grounding,
  });
  const size = () => Buffer.byteLength(JSON.stringify(rec), 'utf8');
  while (size() > RECORD_MAX_BYTES) {
    if (rec.review_focus.length > 0) {
      rec.review_focus.pop();
      rec.grounding.focus_dropped++;
    } else if (rec.risks.length > 0) {
      rec.risks.pop();
      rec.grounding.risks_dropped++;
    } else throw new BriefTooLargeError();
  }
  return rec;
}
