import type { Zone } from "@/lib/profile";
import { ChartTooltip } from "./chart-tooltip";

// Full pitch, attacking to the right. Data is metres on 105 x 68 with y pointing
// up from the attacking team's right touchline, so y = 0 is drawn at the bottom.
const L = 105;
const W = 68;
const NX = 6;
const NY = 5;
const ZW = L / NX;
const ZH = W / NY;

const BAND = ["defensive third", "defensive third", "middle third", "middle third", "final third", "final third"];
const LANE = ["right channel", "right half-space", "centre", "left half-space", "left channel"];

export function PitchLines() {
  const line = { fill: "none", stroke: "var(--pitch-line)", strokeWidth: 0.3 } as const;
  const boxW = 40.32;
  const sixW = 18.32;
  const dx = Math.sqrt(9.15 ** 2 - 5.5 ** 2);
  return (
    <g pointerEvents="none">
      <rect x={0} y={0} width={L} height={W} {...line} />
      <path d={`M${L / 2} 0V${W}`} {...line} />
      <circle cx={L / 2} cy={W / 2} r={9.15} {...line} />
      {[0, L].map((gx) => {
        const dir = gx === 0 ? 1 : -1;
        return (
          <g key={gx}>
            <rect x={gx === 0 ? 0 : L - 16.5} y={(W - boxW) / 2} width={16.5} height={boxW} {...line} />
            <rect x={gx === 0 ? 0 : L - 5.5} y={(W - sixW) / 2} width={5.5} height={sixW} {...line} />
            <path d={`M${gx} ${W / 2 - 3.66}H${gx - dir * 1.4}V${W / 2 + 3.66}H${gx}`} {...line} />
            <circle cx={gx + dir * 11} cy={W / 2} r={0.35} fill="var(--pitch-line)" />
            <path
              d={`M${gx + dir * 16.5} ${W / 2 - dx}A9.15 9.15 0 0 ${gx === 0 ? 1 : 0} ${gx + dir * 16.5} ${W / 2 + dx}`}
              {...line}
            />
          </g>
        );
      })}
    </g>
  );
}

/** Where a player's passes or carries start, by zone, with the average direction of
 *  the progressive ones from each busy zone. Built from aggregated zones, not events. */
export function ZoneMap({ zones, noun }: { zones: Zone[]; noun: "passes" | "carries" }) {
  const id = `arrow-${noun}`;
  const maxShare = Math.max(0.0001, ...zones.map((z) => z.share_of_actions));
  const totalProg = zones.reduce((a, z) => a + z.progressive, 0);
  const minProg = Math.max(3, totalProg * 0.04);
  const maxProg = Math.max(1, ...zones.map((z) => z.progressive));
  const arrows = zones.filter((z) => z.progressive >= minProg && z.prog_dx != null && z.prog_dy != null);

  return (
    <ChartTooltip>
      <svg
        viewBox={`-2 -2 ${L + 4} ${W + 4}`}
        role="img"
        aria-label={`Map of where ${noun} start, in a 6 by 5 grid, with arrows for the average progressive ${noun} from ${arrows.length} zones`}
        className="block h-auto w-full"
      >
        <defs>
          <marker id={id} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="2.6" markerHeight="2.6" markerUnits="userSpaceOnUse" orient="auto">
            <path d="M0 0L10 5L0 10Z" fill="var(--ink)" />
          </marker>
        </defs>
        <rect x={0} y={0} width={L} height={W} fill="var(--pitch)" />

        {zones.map((z) => {
          const x = z.zone_x * ZW;
          const y = W - (z.zone_y + 1) * ZH;
          const strength = z.share_of_actions / maxShare;
          const pct = Math.round(z.share_of_actions * 100);
          const completion = noun === "passes" ? `, ${Math.round((z.completed / z.actions) * 100)}% completed` : "";
          return (
            <g key={`${z.zone_x}-${z.zone_y}`}>
              <rect
                x={x + 0.25}
                y={y + 0.25}
                width={ZW - 0.5}
                height={ZH - 0.5}
                rx={0.6}
                fill="var(--accent)"
                fillOpacity={0.06 + 0.74 * strength}
                data-tip={`${BAND[z.zone_x][0].toUpperCase()}${BAND[z.zone_x].slice(1)}, ${LANE[z.zone_y]} · ${z.actions} ${noun} (${pct}%)${completion} · ${z.progressive} progressive`}
                className="cursor-default transition-[fill-opacity] duration-150 hover:[fill-opacity:0.95]"
              />
            </g>
          );
        })}

        <PitchLines />

        {arrows.map((z) => {
          const cx = (z.zone_x + 0.5) * ZW;
          const cy = W - (z.zone_y + 0.5) * ZH;
          const ex = Math.min(L - 0.8, Math.max(0.8, cx + (z.prog_dx ?? 0) * 0.8));
          const ey = Math.min(W - 0.8, Math.max(0.8, cy - (z.prog_dy ?? 0) * 0.8));
          return (
            <g key={`a-${z.zone_x}-${z.zone_y}`} pointerEvents="none">
              <circle cx={cx} cy={cy} r={0.7} fill="var(--ink)" />
              <line
                x1={cx}
                y1={cy}
                x2={ex}
                y2={ey}
                stroke="var(--ink)"
                strokeWidth={0.35 + 0.85 * (z.progressive / maxProg)}
                strokeLinecap="round"
                markerEnd={`url(#${id})`}
              />
            </g>
          );
        })}

        {zones.map((z) => {
          const pct = Math.round(z.share_of_actions * 100);
          if (pct < 2) return null;
          const x = z.zone_x * ZW;
          const y = W - (z.zone_y + 1) * ZH;
          const strength = z.share_of_actions / maxShare;
          return (
            <text
              key={`l-${z.zone_x}-${z.zone_y}`}
              x={x + 2}
              y={y + 3.6}
              className="tnum text-[2.6px] font-semibold max-sm:hidden"
              fill={strength > 0.55 ? "var(--accent-ink)" : "var(--ink-2)"}
              pointerEvents="none"
            >
              {pct}%
            </text>
          );
        })}
      </svg>
    </ChartTooltip>
  );
}
