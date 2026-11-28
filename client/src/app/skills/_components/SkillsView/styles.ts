import type { CSSProperties } from "react";
import { s as agentsList } from "../../../agents/_components/AgentsListView/styles";

/** Same page chrome as the Agents list so the two Skills Lab screens match. */
export const s = {
  ...agentsList,
  noMatch: { fontSize: 13.5, color: "var(--text-muted)", padding: "24px 0" } satisfies CSSProperties,
} as const;
