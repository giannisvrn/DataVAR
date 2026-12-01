import { METRICS, formatMetric, ordinal, type MetricKey } from "@/lib/metrics";
import { ChartTooltip } from "./chart-tooltip";

export type RadarSeries = {
  name: string;
  color: string;
  values: Partial<Record<MetricKey, { value: number | null; pct: number | null }>>;
};

const R = 128;

function point(r: number, i: number, n: number): [number, number] {
  const a = ((i * 360) / n - 90) * (Math.PI / 180);
  return [+(r * Math.cos(a)).toFixed(2), +(r * Math.sin(a)).toFixed(2)];
}

/** Overlaid percentile radar for two or three players. The edge is the 100th percentile. */
export function Radar({ keys, series }: { keys: MetricKey[]; series: RadarSeries[] }) {
  const n = keys.length;
  const ring = (q: number) => keys.map((_, i) => point(R * q, i, n).join(",")).join(" ");

  return (
    <ChartTooltip>
      <svg
        viewBox="-225 -165 450 330"
        role="img"
        aria-label={`Percentile radar comparing ${series.map((s) => s.name).join(", ")} on ${n} metrics`}
        className="block h-auto w-full"
      >
        {[0.25, 0.5, 0.75, 1].map((q) => (
          <polygon
            key={q}
            points={ring(q)}
            fill={q === 1 ? "var(--surface-2)" : "none"}
            fillOpacity={q === 1 ? 0.6 : undefined}
            stroke="var(--line)"
            strokeDasharray={q === 1 ? undefined : "2 3"}
          />
        ))}
        {keys.map((k, i) => {
          const [x, y] = point(R, i, n);
          return <line key={k} x1={0} y1={0} x2={x} y2={y} stroke="var(--line)" />;
        })}
        {/* ring labels sit halfway between the first two axes, clear of the markers */}
        {[50, 100].map((q) => {
          const [x, y] = point((R * q) / 100 - 7, 0.5, n);
          return (
            <text key={q} x={x} y={y} textAnchor="middle" dominantBaseline="central" className="tnum text-[9.5px]" fill="var(--ink-3)">
              {q}
            </text>
          );
        })}

        {series.map((s) => {
          const pts = keys.map((k, i) => point((R * (s.values[k]?.pct ?? 0)) / 100, i, n));
          return (
            <g key={s.name}>
              <polygon
                points={pts.map((p) => p.join(",")).join(" ")}
                fill={s.color}
                fillOpacity={0.14}
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
              />
            </g>
          );
        })}

        {/* vertices on top of every polygon, with generous hover targets */}
        {series.map((s) =>
          keys.map((k, i) => {
            const v = s.values[k];
            const [x, y] = point((R * (v?.pct ?? 0)) / 100, i, n);
            const pct = v?.pct == null ? null : Math.round(v.pct);
            const tip = `${s.name} · ${METRICS[k].label}: ${formatMetric(k, v?.value ?? null)}${
              pct == null ? "" : ` · ${ordinal(pct)} percentile`
            }`;
            return (
              <g key={`${s.name}-${k}`} data-tip={tip} className="cursor-default">
                <circle cx={x} cy={y} r={9} fill="transparent" />
                <circle cx={x} cy={y} r={3.2} fill={s.color} stroke="var(--surface)" strokeWidth={1.2} />
              </g>
            );
          }),
        )}

        {keys.map((k, i) => {
          const [x, y] = point(R + 14, i, n);
          const c = Math.cos(((i * 360) / n - 90) * (Math.PI / 180));
          const anchor = c > 0.25 ? "start" : c < -0.25 ? "end" : "middle";
          return (
            <text key={k} x={x} y={y} textAnchor={anchor} dominantBaseline="central" className="text-[11.5px] font-medium" fill="var(--ink-2)">
              {METRICS[k].short}
            </text>
          );
        })}
      </svg>
    </ChartTooltip>
  );
}
