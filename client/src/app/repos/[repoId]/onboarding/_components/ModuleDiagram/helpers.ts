export interface DiagramNodeIn {
  id: string;
  label: string;
  files: number;
}
export interface DiagramEdgeIn {
  from: string;
  to: string;
  weight: number;
}
export interface LaidNode extends DiagramNodeIn {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface LaidEdge {
  from: string;
  to: string;
  weight: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export interface DiagramLayout {
  width: number;
  height: number;
  nodes: LaidNode[];
  edges: LaidEdge[];
}

export const NODE_W = 130;
export const NODE_H = 34;
const GAP_X = 56;
const GAP_Y = 36;
const PAD = 20;
const MAX_COLS = 4;

/** Pure grid layout: nodes in row-major order, edges between box borders. Edges to unknown nodes are dropped. */
export function layoutDiagram(nodes: readonly DiagramNodeIn[], edges: readonly DiagramEdgeIn[]): DiagramLayout {
  const cols = Math.max(1, Math.min(MAX_COLS, Math.ceil(Math.sqrt(nodes.length))));
  const rows = Math.max(1, Math.ceil(nodes.length / cols));
  const laid: LaidNode[] = nodes.map((n, i) => ({
    ...n,
    x: PAD + (i % cols) * (NODE_W + GAP_X),
    y: PAD + Math.floor(i / cols) * (NODE_H + GAP_Y),
    w: NODE_W,
    h: NODE_H,
  }));
  const byId = new Map(laid.map((n) => [n.id, n]));
  const laidEdges: LaidEdge[] = [];
  for (const e of edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b || a === b) continue;
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const p1 = border(a, bc);
    const p2 = border(b, ac);
    laidEdges.push({ from: e.from, to: e.to, weight: e.weight, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
  }
  return {
    width: PAD * 2 + cols * NODE_W + (cols - 1) * GAP_X,
    height: PAD * 2 + rows * NODE_H + (rows - 1) * GAP_Y,
    nodes: laid,
    edges: laidEdges,
  };
}

/** Point where the line from `n`'s center toward `target` leaves `n`'s rectangle. */
function border(n: LaidNode, target: { x: number; y: number }) {
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  const dx = target.x - cx;
  const dy = target.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const t = Math.min(dx !== 0 ? n.w / 2 / Math.abs(dx) : Infinity, dy !== 0 ? n.h / 2 / Math.abs(dy) : Infinity);
  return { x: cx + dx * t, y: cy + dy * t };
}
