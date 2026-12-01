"use client";

import { useMemo, useState } from "react";
import { LAYER_STYLE, NODE_H, NODE_W, type Layout } from "@/lib/lineage-layout";

const KIND_LABEL: Record<string, string> = {
  source: "Provider loader (Python)",
  raw: "Raw Parquet table",
  dbt: "dbt model",
  python: "Python asset",
};

/** The asset graph, left to right. Hovering or focusing an asset lights up
 *  everything it reads from and everything that reads from it. */
export function LineageGraph({ layout }: { layout: Layout }) {
  const [active, setActive] = useState<string | null>(null);

  const { up, down, pos } = useMemo(() => {
    const up = new Map<string, string[]>();
    const down = new Map<string, string[]>();
    for (const e of layout.edges) {
      up.set(e.downstream, [...(up.get(e.downstream) ?? []), e.upstream]);
      down.set(e.upstream, [...(down.get(e.upstream) ?? []), e.downstream]);
    }
    return { up, down, pos: new Map(layout.nodes.map((n) => [n.asset_key, n])) };
  }, [layout]);

  const lit = useMemo(() => {
    if (!active) return null;
    const seen = new Set([active]);
    const walk = (k: string, next: Map<string, string[]>) => {
      for (const x of next.get(k) ?? []) {
        if (!seen.has(x)) {
          seen.add(x);
          walk(x, next);
        }
      }
    };
    walk(active, up);
    const ancestors = new Set(seen);
    seen.clear();
    seen.add(active);
    walk(active, down);
    return new Set([...ancestors, ...seen]);
  }, [active, up, down]);

  const activeNode = active ? pos.get(active) : null;
  const countAll = (k: string, next: Map<string, string[]>) => {
    const seen = new Set<string>();
    const stack = [k];
    while (stack.length) {
      for (const y of next.get(stack.pop()!) ?? []) {
        if (!seen.has(y)) {
          seen.add(y);
          stack.push(y);
        }
      }
    }
    return seen.size;
  };

  return (
    <div>
      <p className="mb-2 text-xs text-ink-3">
        {layout.nodes.length} assets, read left to right. Scroll sideways to follow a chain to the end.
      </p>
      <div
        className="-mx-4 overflow-x-auto overscroll-x-contain px-4 pb-2 sm:-mx-5 sm:px-5"
        onMouseLeave={() => setActive(null)}
        tabIndex={-1}
      >
        <svg
          viewBox={`-4 -4 ${layout.width + 8} ${layout.height + 8}`}
          width={layout.width + 8}
          height={layout.height + 8}
          role="group"
          aria-label={`Asset lineage: ${layout.nodes.length} assets and ${layout.edges.length} dependencies`}
          className="block max-w-none"
        >
          <g fill="none">
            {layout.edges.map((e) => {
              const a = pos.get(e.upstream)!;
              const b = pos.get(e.downstream)!;
              const x1 = a.x + NODE_W;
              const y1 = a.y + NODE_H / 2;
              const x2 = b.x;
              const y2 = b.y + NODE_H / 2;
              const mx = (x1 + x2) / 2;
              const on = lit ? lit.has(e.upstream) && lit.has(e.downstream) : false;
              return (
                <path
                  key={`${e.upstream}>${e.downstream}`}
                  d={`M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`}
                  stroke={on ? "var(--accent)" : "var(--line)"}
                  strokeWidth={on ? 1.6 : 1}
                  opacity={lit && !on ? 0.35 : 1}
                  className="transition-[stroke,opacity] duration-150"
                />
              );
            })}
          </g>
          {layout.nodes.map((n) => {
            const style = LAYER_STYLE[n.layer] ?? LAYER_STYLE.dbt;
            const dim = lit && !lit.has(n.asset_key);
            return (
              <g
                key={n.asset_key}
                transform={`translate(${n.x} ${n.y})`}
                tabIndex={0}
                role="img"
                aria-label={`${n.asset_key}, ${KIND_LABEL[n.kind] ?? n.kind}`}
                onMouseEnter={() => setActive(n.asset_key)}
                onFocus={() => setActive(n.asset_key)}
                onBlur={() => setActive(null)}
                opacity={dim ? 0.3 : 1}
                className="cursor-default outline-none transition-opacity duration-150 focus-visible:[&>rect:first-child]:stroke-accent"
              >
                <rect width={NODE_W} height={NODE_H} rx={3} fill="var(--surface-2)" stroke={n.asset_key === active ? "var(--accent)" : "var(--line)"} />
                <rect width={3} height={NODE_H} rx={1.5} fill={style.color} />
                <text x={10} y={NODE_H / 2} dominantBaseline="central" className="text-[11.5px]" fill="var(--ink)">
                  {n.name.length > 26 ? `${n.name.slice(0, 25)}…` : n.name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <p className="mt-3 min-h-10 text-sm text-ink-2" aria-live="polite">
        {activeNode ? (
          <>
            <span className="font-medium text-ink">{activeNode.asset_key}</span>
            <span className="text-ink-3"> · {KIND_LABEL[activeNode.kind] ?? activeNode.kind}</span>
            <span className="tnum text-ink-3">
              {" "}
              · reads from {countAll(activeNode.asset_key, up)}, feeds {countAll(activeNode.asset_key, down)}
            </span>
            {activeNode.description && (
              <span className="mt-0.5 block truncate text-xs text-ink-3">{activeNode.description.split("\n")[0]}</span>
            )}
          </>
        ) : (
          <span className="text-ink-3">Hover or tab to an asset to trace what it depends on and what depends on it.</span>
        )}
      </p>

      <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-2">
        {Object.entries(LAYER_STYLE)
          .filter(([layer]) => layout.nodes.some((n) => n.layer === layer))
          .map(([layer, s]) => (
            <span key={layer} className="flex items-center gap-1.5">
              <i aria-hidden className="inline-block h-3 w-[3px] rounded-full" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
      </div>
    </div>
  );
}
