import type { LineageEdge, LineageNode } from "@/lib/pipeline";

export const NODE_W = 166;
export const NODE_H = 24;
const COL_GAP = 198;
const ROW_GAP = 30;

export const LAYER_STYLE: Record<string, { label: string; color: string }> = {
  ingest: { label: "Provider loaders", color: "var(--accent)" },
  raw: { label: "Raw Parquet", color: "var(--ink-3)" },
  staging: { label: "dbt staging", color: "var(--g4)" },
  intermediate: { label: "dbt intermediate", color: "var(--g3)" },
  marts: { label: "dbt marts", color: "var(--g2)" },
  derived: { label: "Python (VAEP, xT)", color: "var(--ink)" },
  dbt: { label: "Reference seeds", color: "var(--ink-2)" },
};

export type PlacedNode = LineageNode & { x: number; y: number; depth: number };
export type Layout = { nodes: PlacedNode[]; edges: LineageEdge[]; width: number; height: number };

/** Left-to-right layered layout: column = depth in the graph, rows ordered to cut crossings. */
export function layoutLineage(nodes: LineageNode[], edges: LineageEdge[]): Layout {
  const keys = new Set(nodes.map((n) => n.asset_key));
  const valid = edges.filter((e) => keys.has(e.upstream) && keys.has(e.downstream));
  const parents = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  for (const n of nodes) {
    parents.set(n.asset_key, []);
    children.set(n.asset_key, []);
  }
  for (const e of valid) {
    parents.get(e.downstream)!.push(e.upstream);
    children.get(e.upstream)!.push(e.downstream);
  }

  // Longest path from a root. The graph is a DAG (Dagster refuses cycles).
  const depth = new Map<string, number>();
  const visit = (k: string, stack = new Set<string>()): number => {
    const known = depth.get(k);
    if (known != null) return known;
    if (stack.has(k)) return 0;
    stack.add(k);
    const d = Math.max(-1, ...parents.get(k)!.map((p) => visit(p, stack))) + 1;
    stack.delete(k);
    depth.set(k, d);
    return d;
  };
  nodes.forEach((n) => visit(n.asset_key));
  // Roots that aren't providers (dbt seeds) sit just left of their first consumer.
  for (const n of nodes) {
    if (n.layer !== "ingest" && parents.get(n.asset_key)!.length === 0) {
      const kids = children.get(n.asset_key)!.map((c) => depth.get(c)!);
      if (kids.length) depth.set(n.asset_key, Math.max(0, Math.min(...kids) - 1));
    }
  }

  const maxDepth = Math.max(0, ...depth.values());
  const order = ["ingest", "raw", "dbt", "staging", "derived", "intermediate", "marts"];
  const cols: string[][] = Array.from({ length: maxDepth + 1 }, () => []);
  for (const n of [...nodes].sort(
    (a, b) => order.indexOf(a.layer) - order.indexOf(b.layer) || a.name.localeCompare(b.name),
  )) {
    cols[depth.get(n.asset_key)!].push(n.asset_key);
  }

  // Barycentre sweeps: order each column by the mean row of its neighbours.
  const rowOf = () => new Map(cols.flatMap((c) => c.map((k, i) => [k, i / Math.max(1, c.length - 1)] as const)));
  const sweep = (range: number[], neighbours: Map<string, string[]>) => {
    for (const d of range) {
      const pos = rowOf();
      const score = (k: string) => {
        const ns = neighbours.get(k)!.filter((x) => pos.has(x));
        return ns.length ? ns.reduce((a, x) => a + pos.get(x)!, 0) / ns.length : pos.get(k)!;
      };
      cols[d].sort((a, b) => score(a) - score(b));
    }
  };
  const forward = Array.from({ length: maxDepth }, (_, i) => i + 1);
  const backward = Array.from({ length: maxDepth }, (_, i) => maxDepth - 1 - i);
  for (let i = 0; i < 3; i++) {
    sweep(forward, parents);
    sweep(backward, children);
  }

  const tallest = Math.max(...cols.map((c) => c.length));
  const height = tallest * ROW_GAP + 8;
  const byKey = new Map(nodes.map((n) => [n.asset_key, n]));
  const placed: PlacedNode[] = cols.flatMap((c, d) => {
    const offset = ((tallest - c.length) * ROW_GAP) / 2;
    return c.map((k, i) => ({ ...byKey.get(k)!, depth: d, x: d * COL_GAP, y: offset + i * ROW_GAP + 4 }));
  });

  return { nodes: placed, edges: valid, width: maxDepth * COL_GAP + NODE_W, height };
}
