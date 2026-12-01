import type { Shot } from "@/lib/profile";
import { ChartTooltip } from "./chart-tooltip";

// Half pitch, attacking upwards. Data is metres on 105 x 68 with the goal at x = 105
// and y pointing up from the attacking team's right touchline, so y = 0 is drawn
// on the right.
const W = 68;
const D = 52.5;
const sx = (s: Shot) => W - s.y;
const sy = (s: Shot) => 105 - s.x;

const RESULT: Record<string, string> = {
  GOAL: "Goal",
  SAVED: "Saved",
  BLOCKED: "Blocked",
  POST: "Hit the post",
  OFF_TARGET: "Off target",
};
const BODY: Record<string, string> = { LEFT_FOOT: "left foot", RIGHT_FOOT: "right foot", HEAD: "header", OTHER: "other" };

function Lines() {
  const line = { fill: "none", stroke: "var(--pitch-line)", strokeWidth: 0.3 } as const;
  const boxW = 40.32;
  const sixW = 18.32;
  const dx = Math.sqrt(9.15 ** 2 - 5.5 ** 2);
  return (
    <g>
      <rect x={0} y={0} width={W} height={D} {...line} />
      <rect x={(W - boxW) / 2} y={0} width={boxW} height={16.5} {...line} />
      <rect x={(W - sixW) / 2} y={0} width={sixW} height={5.5} {...line} />
      <path d={`M${W / 2 - 3.66} 0V-1.4H${W / 2 + 3.66}V0`} {...line} />
      <circle cx={W / 2} cy={11} r={0.35} fill="var(--pitch-line)" />
      <path d={`M${W / 2 - dx} 16.5A9.15 9.15 0 0 0 ${W / 2 + dx} 16.5`} {...line} />
      <path d={`M${W / 2 - 9.15} ${D}A9.15 9.15 0 0 1 ${W / 2 + 9.15} ${D}`} {...line} />
    </g>
  );
}

export function ShotMap({ shots, color = "var(--accent)" }: { shots: Shot[]; color?: string }) {
  const onPitch = shots.filter((s) => s.x >= 105 - D);
  const goals = shots.filter((s) => s.is_goal).length;
  const xg = shots.reduce((a, s) => a + s.xg, 0);

  return (
    <ChartTooltip>
      <svg
        viewBox={`-1.5 -2.5 ${W + 3} ${D + 4}`}
        role="img"
        aria-label={`Shot map: ${shots.length} non-penalty shots, ${goals} goals, ${xg.toFixed(1)} xG`}
        className="block h-auto w-full"
      >
        <rect x={0} y={0} width={W} height={D} fill="var(--pitch)" />
        {Array.from({ length: 3 }, (_, i) => (
          <rect key={i} x={0} y={i * 17.5} width={W} height={8.75} fill="var(--pitch-2)" />
        ))}
        <Lines />
        {onPitch.map((s, i) => (
          <circle
            key={i}
            cx={sx(s).toFixed(2)}
            cy={sy(s).toFixed(2)}
            r={(0.55 + Math.sqrt(s.xg) * 3.1).toFixed(2)}
            data-tip={`${s.match} · ${Math.floor(s.minute) + 1}' · ${s.xg.toFixed(2)} xG · ${RESULT[s.result] ?? s.result}${s.body_part ? `, ${BODY[s.body_part] ?? ""}` : ""}`}
            className="cursor-pointer transition-opacity duration-150 hover:opacity-100"
            fill={s.is_goal ? color : "none"}
            stroke={s.is_goal ? "var(--surface)" : "var(--ink-3)"}
            strokeWidth={s.is_goal ? 0.25 : 0.28}
            opacity={s.is_goal ? 1 : 0.85}
          />
        ))}
      </svg>
    </ChartTooltip>
  );
}
