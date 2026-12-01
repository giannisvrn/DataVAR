import type { MatchShot } from "@/lib/matches";
import { ChartTooltip } from "./chart-tooltip";
import { PitchLines } from "./zone-map";

// Full pitch drawn at 105 x 68. Shot data is in metres with each team attacking
// towards x = pitch length; home shots stay that way (attacking right) and away
// shots are turned round to attack left, so both teams share one pitch.
const L = 105;
const W = 68;

const RESULT: Record<string, string> = {
  GOAL: "Goal",
  SAVED: "Saved",
  BLOCKED: "Blocked",
  POST: "Hit the post",
  OFF_TARGET: "Off target",
};

export function MatchShotMap({
  shots,
  homeTeam,
  awayTeam,
  pitchLength,
  pitchWidth,
}: {
  shots: MatchShot[];
  homeTeam: string;
  awayTeam: string;
  pitchLength: number;
  pitchWidth: number;
}) {
  const sx = (s: MatchShot) => {
    const x = (s.x * L) / pitchLength;
    return s.side === "home" ? x : L - x;
  };
  const sy = (s: MatchShot) => {
    const y = (s.y * W) / pitchWidth;
    return s.side === "home" ? W - y : y;
  };
  const ordered = [...shots].sort((a, b) => Number(a.is_goal) - Number(b.is_goal));

  return (
    <div>
      <ChartTooltip>
        <svg viewBox={`-2 -2 ${L + 4} ${W + 4}`} className="block h-auto w-full" role="img" aria-label={`Shot map: ${shots.length} shots`}>
          <rect x={0} y={0} width={L} height={W} fill="var(--pitch)" />
          {Array.from({ length: 5 }, (_, i) => (
            <rect key={i} x={i * 21} y={0} width={10.5} height={W} fill="var(--pitch-2)" />
          ))}
          <PitchLines />
          {ordered.map((s, i) => {
            const color = s.side === "home" ? "var(--p1)" : "var(--p2)";
            const r = 0.6 + Math.sqrt(s.xg) * 3.2;
            const tip = `${Math.floor(s.minute) + 1}' · ${s.player ?? "Unknown"} · ${s.xg.toFixed(2)} xG · ${RESULT[s.result] ?? s.result}${s.is_penalty ? " (penalty)" : ""}`;
            return (
              <circle
                key={i}
                data-tip={tip}
                cx={sx(s).toFixed(2)}
                cy={sy(s).toFixed(2)}
                r={r.toFixed(2)}
                fill={s.is_goal ? color : "none"}
                stroke={s.is_goal ? "var(--surface)" : color}
                strokeWidth={s.is_goal ? 0.3 : 0.35}
                className="cursor-default"
              />
            );
          })}
        </svg>
      </ChartTooltip>
      <div className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-xs text-ink-3">
        <span className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <i className="inline-block size-2.5 rounded-full bg-p1" /> {homeTeam}, attacking right
          </span>
          <span className="flex items-center gap-1.5">
            <i className="inline-block size-2.5 rounded-full bg-p2" /> {awayTeam}, attacking left
          </span>
        </span>
        <span>Filled is a goal · circle size is xG</span>
      </div>
    </div>
  );
}
