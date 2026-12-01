import type { MatchShot } from "@/lib/matches";
import { ChartTooltip } from "./chart-tooltip";

const W = 600;
const H = 240;
const PAD = { l: 36, r: 12, t: 14, b: 30 };

const SIDE = {
  home: { color: "var(--p1)", dash: undefined },
  away: { color: "var(--p2)", dash: "6 4" },
} as const;

/** Cumulative xG through the match, one step line per team. Solid is home,
 *  dashed is away, so the lines read apart without colour. Goals are dots. */
export function XgTimeline({ shots, homeTeam, awayTeam }: { shots: MatchShot[]; homeTeam: string; awayTeam: string }) {
  const end = Math.max(90, ...shots.map((s) => Math.ceil(s.minute)));
  const series = (["home", "away"] as const).map((side) => {
    let total = 0;
    const points = shots
      .filter((s) => s.side === side)
      .sort((a, b) => a.minute - b.minute)
      .map((s) => {
        total += s.xg;
        return { shot: s, xg: total };
      });
    return { side, points, total };
  });
  const top = Math.max(0.5, ...series.map((s) => s.total));
  const yMax = Math.ceil(top * 2) / 2; // round up to the next 0.5
  const x = (m: number) => PAD.l + (m / end) * (W - PAD.l - PAD.r);
  const y = (v: number) => H - PAD.b - (v / yMax) * (H - PAD.t - PAD.b);

  const path = (pts: { shot: MatchShot; xg: number }[]) => {
    let d = `M${x(0)} ${y(0)}`;
    let prev = 0;
    for (const p of pts) {
      d += `H${x(p.shot.minute)}V${y(p.xg)}`;
      prev = p.xg;
    }
    return `${d}H${x(end)}V${y(prev)}`;
  };

  const yTicks = Array.from({ length: Math.round(yMax / 0.5) + 1 }, (_, i) => i * 0.5).filter(
    (v, i, arr) => arr.length <= 7 || i % 2 === 0,
  );
  const xTicks = [0, 15, 30, 45, 60, 75, 90, ...(end > 105 ? [105, 120] : [])].filter((m) => m <= end);
  const name = { home: homeTeam, away: awayTeam };

  return (
    <div>
      <ChartTooltip>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="block h-auto w-full"
          role="img"
          aria-label={`Cumulative xG: ${homeTeam} ${series[0].total.toFixed(2)}, ${awayTeam} ${series[1].total.toFixed(2)}`}
        >
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--line)" strokeDasharray={v ? "2 4" : undefined} />
              <text x={PAD.l - 8} y={y(v)} textAnchor="end" dominantBaseline="central" className="tnum text-[11px] max-sm:text-[19px]" fill="var(--ink-3)">
                {v.toFixed(1)}
              </text>
            </g>
          ))}
          <line x1={x(45)} x2={x(45)} y1={PAD.t} y2={H - PAD.b} stroke="var(--ink-3)" strokeOpacity={0.5} />
          <text x={x(45) + 4} y={PAD.t + 8} className="text-[10.5px] max-sm:hidden" fill="var(--ink-3)">
            Half-time
          </text>
          {xTicks.map((m) => (
            <text key={m} x={x(m)} y={H - PAD.b + 18} textAnchor="middle" className="tnum text-[11px] max-sm:text-[19px]" fill="var(--ink-3)">
              {m}&apos;
            </text>
          ))}

          {series.map((s) => (
            <path
              key={s.side}
              d={path(s.points)}
              fill="none"
              stroke={SIDE[s.side].color}
              strokeWidth={2.2}
              strokeDasharray={SIDE[s.side].dash}
              strokeLinejoin="round"
            />
          ))}

          {series.map((s) =>
            s.points.map((p, i) => {
              const tip = `${Math.floor(p.shot.minute) + 1}' · ${p.shot.player ?? "Unknown"} (${name[s.side]}) · ${p.shot.xg.toFixed(2)} xG${p.shot.is_penalty ? " · penalty" : ""}${p.shot.is_goal ? " · GOAL" : ""}`;
              return (
                <g key={`${s.side}-${i}`} data-tip={tip} className="cursor-default">
                  <circle cx={x(p.shot.minute)} cy={y(p.xg)} r={10} fill="transparent" />
                  {p.shot.is_goal ? (
                    <circle cx={x(p.shot.minute)} cy={y(p.xg)} r={5.5} fill={SIDE[s.side].color} stroke="var(--surface)" strokeWidth={2} />
                  ) : (
                    <circle cx={x(p.shot.minute)} cy={y(p.xg)} r={2.2} fill={SIDE[s.side].color} />
                  )}
                </g>
              );
            }),
          )}
        </svg>
      </ChartTooltip>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-2">
        {series.map((s) => (
          <span key={s.side} className="flex items-center gap-2">
            <svg width="22" height="6" aria-hidden>
              <line x1="0" x2="22" y1="3" y2="3" stroke={SIDE[s.side].color} strokeWidth="2.2" strokeDasharray={SIDE[s.side].dash} />
            </svg>
            {name[s.side]} <span className="tnum text-ink-3">{s.total.toFixed(2)} xG</span>
          </span>
        ))}
        <span className="flex items-center gap-2 text-ink-3">
          <i className="inline-block size-2.5 rounded-full bg-ink-2" /> Goal
        </span>
      </div>
    </div>
  );
}
