import type { BlastCallerFacts, DownstreamImpact } from "@devdigest/shared";
import {
  CALLER_W,
  CALLER_X,
  ENDPOINT_W,
  ENDPOINT_X,
  LABEL_MAX_CHARS,
  MAX_CALLER_NODES,
  MAX_ENDPOINT_NODES,
  MIN_HEIGHT,
  PAD_Y,
  ROOT_W,
  ROOT_X,
  ROW_HEIGHT,
} from "./constants";

export type GraphNodeKind = "symbol" | "caller" | "endpoint" | "more";

export interface GraphNode {
  id: string;
  kind: GraphNodeKind;
  x: number;
  y: number;
  w: number;
  /** Full text (tooltip / "+N" is built by the view from `count`). */
  label: string;
  /** For `more` nodes: how many were hidden. */
  count?: number;
}

export interface GraphEdge {
  id: string;
  from: GraphNode;
  to: GraphNode;
  /** caller → endpoint edges are drawn lighter than symbol → caller. */
  secondary: boolean;
}

export interface GraphLayout {
  width: number;
  height: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export function truncateLabel(label: string, max = LABEL_MAX_CHARS): string {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

/** Evenly spread `n` rows over the column; a single row sits in the middle. */
function rowY(i: number, n: number, height: number): number {
  if (n <= 1) return height / 2;
  const span = height - PAD_Y * 2;
  return PAD_Y + (span / (n - 1)) * i;
}

/**
 * Pure layout: changed symbol → caller names → endpoints, plus caller → endpoint
 * edges taken from `callerFacts[file]`. Callers/endpoints beyond the UI caps
 * collapse into one "+N" node.
 */
export function layoutGraph(
  item: DownstreamImpact,
  callerFacts: Record<string, BlastCallerFacts>,
): GraphLayout {
  const callers = item.callers.slice(0, MAX_CALLER_NODES);
  const hiddenCallers = item.callers.length - callers.length;
  const endpoints = item.endpoints_affected.slice(0, MAX_ENDPOINT_NODES);
  const hiddenEndpoints = item.endpoints_affected.length - endpoints.length;

  const callerRows = callers.length + (hiddenCallers > 0 ? 1 : 0);
  const endpointRows = endpoints.length + (hiddenEndpoints > 0 ? 1 : 0);
  const height = Math.max(MIN_HEIGHT, PAD_Y * 2 + Math.max(callerRows, endpointRows) * ROW_HEIGHT);

  const root: GraphNode = {
    id: "root",
    kind: "symbol",
    x: ROOT_X,
    y: height / 2,
    w: ROOT_W,
    label: item.symbol,
  };
  const callerNodes: GraphNode[] = callers.map((c, i) => ({
    id: `c${i}`,
    kind: "caller",
    x: CALLER_X,
    y: rowY(i, callerRows, height),
    w: CALLER_W,
    label: c.name,
  }));
  if (hiddenCallers > 0) {
    callerNodes.push({
      id: "c-more",
      kind: "more",
      x: CALLER_X,
      y: rowY(callers.length, callerRows, height),
      w: CALLER_W,
      label: "",
      count: hiddenCallers,
    });
  }
  const endpointNodes: GraphNode[] = endpoints.map((e, i) => ({
    id: `e${i}`,
    kind: "endpoint",
    x: ENDPOINT_X,
    y: rowY(i, endpointRows, height),
    w: ENDPOINT_W,
    label: e,
  }));
  if (hiddenEndpoints > 0) {
    endpointNodes.push({
      id: "e-more",
      kind: "more",
      x: ENDPOINT_X,
      y: rowY(endpoints.length, endpointRows, height),
      w: ENDPOINT_W,
      label: "",
      count: hiddenEndpoints,
    });
  }

  const edges: GraphEdge[] = callerNodes.map((c) => ({
    id: `root-${c.id}`,
    from: root,
    to: c,
    secondary: false,
  }));
  const endpointByLabel = new Map(endpointNodes.filter((n) => n.kind === "endpoint").map((n) => [n.label, n]));
  callers.forEach((c, i) => {
    const from = callerNodes[i]!;
    for (const e of callerFacts[c.file]?.endpoints ?? []) {
      const to = endpointByLabel.get(e);
      if (to) edges.push({ id: `${from.id}-${to.id}`, from, to, secondary: true });
    }
  });

  return {
    width: ENDPOINT_X + ENDPOINT_W / 2 + 10,
    height,
    nodes: [root, ...callerNodes, ...endpointNodes],
    edges,
  };
}

/** Left/right anchor of a node for edge drawing. */
export function edgePath(a: GraphNode, b: GraphNode): string {
  const x1 = a.x + a.w / 2;
  const x2 = b.x - b.w / 2;
  const mid = (x1 + x2) / 2;
  return `M${x1},${a.y} C${mid},${a.y} ${mid},${b.y} ${x2},${b.y}`;
}
