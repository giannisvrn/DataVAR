import { GROUP_COLOR, METRICS, formatMetric, ordinal, type MetricKey } from "@/lib/metrics";

export type PizzaSlice = { key: MetricKey; value: number | null; pct: number };

const R0 = 24;
const R = 112;

function polar(r: number, deg: number): [number, number] {
  const t = (deg * Math.PI) / 180;
  return [+(r * Math.cos(t)).toFixed(2), +(r * Math.sin(t)).toFixed(2)];
}

function wedge(r: number, a0: number, a1: number) {
  const [x1, y1] = polar(R0, a0);
  const [x2, y2] = polar(r, a0);
  const [x3, y3] = polar(r, a1);
  const [x4, y4] = polar(R0, a1);
  return `M${x1} ${y1}L${x2} ${y2}A${r} ${r} 0 0 1 ${x3} ${y3}L${x4} ${y4}A${R0} ${R0} 0 0 0 ${x1} ${y1}Z`;
}

/** Percentile pizza: one slice per metric, length = percentile within the position group. */
export function Pizza({ slices, label }: { slices: PizzaSlice[]; label: string }) {
  const step = 360 / slices.length;
  const gap = slices.length > 6 ? 1.4 : 2;

  return (
    <svg viewBox="-215 -148 430 296" role="img" aria-label={label} className="block h-auto w-full">
      {[0.25, 0.5, 0.75].map((q) => (
        <circle key={q} r={R0 + (R - R0) * q} fill="none" stroke="var(--line)" strokeDasharray="2 3" />
      ))}
      {slices.map((s, i) => {
        const def = METRICS[s.key];
        const a0 = -90 + i * step + gap;
        const a1 = a0 + step - gap * 2;
        const am = (a0 + a1) / 2;
        const rp = R0 + ((R - R0) * s.pct) / 100;
        const inside = rp > 56;
        const [vx, vy] = polar(inside ? rp - 12 : rp + 11, am);
        const [lx, ly] = polar(R + 13, am);
        const c = Math.cos((am * Math.PI) / 180);
        const anchor = c > 0.25 ? "start" : c < -0.25 ? "end" : "middle";
        const pct = Math.round(s.pct);
        return (
          <g key={s.key}>
            <path d={wedge(R, a0, a1)} fill="var(--line)" opacity={0.6} />
            <path d={wedge(rp, a0, a1)} fill={GROUP_COLOR[def.group]}>
              <title>{`${def.label}: ${formatMetric(s.key, s.value)}${"unit" in def ? "" : " per 90"}, ${ordinal(pct)} percentile`}</title>
            </path>
            <text
              x={vx}
              y={vy}
              textAnchor="middle"
              dominantBaseline="central"
              className="font-display text-[12px] font-bold tnum"
              fill={inside ? "var(--surface)" : "var(--ink)"}
            >
              {pct}
            </text>
            <text x={lx} y={ly} textAnchor={anchor} dominantBaseline="central" className="text-[11.5px] font-medium" fill="var(--ink-2)">
              {def.short}
            </text>
          </g>
        );
      })}
      <circle r={R0 - 3} fill="var(--surface)" />
    </svg>
  );
}
