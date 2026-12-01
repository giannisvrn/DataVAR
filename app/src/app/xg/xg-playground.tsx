"use client";

import { Minus, Plus, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import {
  BASELINE,
  PITCH,
  breakdown,
  inShootingCone,
  nearbyConversion,
  shotFeatures,
  type Point,
  type ShotContext,
  type XgModel,
} from "@/lib/xg-model";

// The visible part of the pitch: the last 33 m before the goal line.
const X_MIN = 72;
const VIEW_D = PITCH.length - X_MIN;
const MAX_DEFENDERS = 6;

// Data coordinates (attacking towards x = 105, y up from the right touchline)
// to screen coordinates (attacking upwards, right touchline on the right).
const toScreen = (p: Point) => ({ sx: PITCH.width - p.y, sy: PITCH.length - p.x });
const fromScreen = (sx: number, sy: number): Point => ({ x: PITCH.length - sy, y: PITCH.width - sx });
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Scene = { shooter: Point; keeper: Point; defenders: Point[]; ctx: ShotContext };

const DEFAULT_CTX: ShotContext = {
  header: false,
  firstTime: false,
  afterDribble: false,
  underPressure: false,
  openGoal: false,
  shotType: BASELINE.shotType,
  technique: BASELINE.technique,
  playPattern: BASELINE.playPattern,
};

const PRESETS: { id: string; label: string; scene: Scene }[] = [
  {
    id: "edge",
    label: "Edge of the box",
    scene: {
      shooter: { x: 87, y: 30 },
      keeper: { x: 104.2, y: 33.5 },
      defenders: [{ x: 90.5, y: 31 }, { x: 92, y: 35 }, { x: 89, y: 25.5 }],
      ctx: DEFAULT_CTX,
    },
  },
  {
    id: "spot",
    label: "Penalty-spot strike",
    scene: {
      shooter: { x: 94, y: 34 },
      keeper: { x: 104.5, y: 34 },
      defenders: [{ x: 97.5, y: 31 }, { x: 98.5, y: 37.5 }],
      ctx: DEFAULT_CTX,
    },
  },
  {
    id: "one-on-one",
    label: "One-on-one",
    scene: {
      shooter: { x: 93, y: 30 },
      keeper: { x: 100.5, y: 31.5 },
      defenders: [{ x: 88.5, y: 30.5 }],
      ctx: { ...DEFAULT_CTX, playPattern: "From Counter" },
    },
  },
  {
    id: "crowded",
    label: "Crowded box",
    scene: {
      shooter: { x: 91, y: 36 },
      keeper: { x: 104.5, y: 34 },
      defenders: [
        { x: 94, y: 35.5 },
        { x: 95.5, y: 33 },
        { x: 96, y: 37.8 },
        { x: 92.5, y: 39 },
        { x: 97.5, y: 30.5 },
      ],
      ctx: { ...DEFAULT_CTX, underPressure: true, playPattern: "From Corner" },
    },
  },
  {
    id: "header",
    label: "Header from a cross",
    scene: {
      shooter: { x: 99.5, y: 35 },
      keeper: { x: 104, y: 33.5 },
      defenders: [{ x: 99.8, y: 36.6 }, { x: 98, y: 31 }],
      ctx: { ...DEFAULT_CTX, header: true, underPressure: true },
    },
  },
  {
    id: "tight",
    label: "Tight angle",
    scene: {
      shooter: { x: 100.5, y: 15 },
      keeper: { x: 104, y: 30.5 },
      defenders: [{ x: 101.5, y: 20 }],
      ctx: DEFAULT_CTX,
    },
  },
];

const TECHNIQUES: [string, string][] = [
  ["Normal", "Normal"],
  ["Half Volley", "Half volley"],
  ["Volley", "Volley"],
  ["Lob", "Lob"],
  ["Overhead Kick", "Overhead kick"],
  ["Backheel", "Backheel"],
  ["Diving Header", "Diving header"],
];

const PATTERNS: [string, string][] = [
  ["Regular Play", "Open play"],
  ["From Counter", "Counter-attack"],
  ["From Corner", "After a corner"],
  ["From Free Kick", "After a free kick"],
  ["From Throw In", "After a throw-in"],
  ["From Goal Kick", "After a goal kick"],
  ["From Keeper", "From the keeper"],
  ["From Kick Off", "From kick-off"],
];

type DragId = "shooter" | "keeper" | `d${number}`;

export function XgPlayground({ model }: { model: XgModel }) {
  const [scene, setScene] = useState<Scene>(PRESETS[0].scene);
  const [preset, setPreset] = useState<string | null>(PRESETS[0].id);
  const [dragging, setDragging] = useState<DragId | null>(null);

  // Presets can be linked to: /xg#crowded opens the crowded-box example.
  useEffect(() => {
    const apply = () => {
      const found = PRESETS.find((p) => p.id === window.location.hash.slice(1));
      if (found) {
        setScene(found.scene);
        setPreset(found.id);
      }
    };
    apply();
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
  }, []);

  const opponents = useMemo(() => [scene.keeper, ...scene.defenders], [scene]);
  const inputs = useMemo(() => shotFeatures(scene.shooter, opponents, scene.ctx), [scene, opponents]);
  const result = useMemo(() => breakdown(model, inputs), [model, inputs]);
  const nearby = useMemo(() => nearbyConversion(model, scene.shooter), [model, scene.shooter]);

  const update = (next: Partial<Scene>) => {
    setScene((s) => ({ ...s, ...next }));
    setPreset(null);
  };
  const setCtx = (patch: Partial<ShotContext>) => update({ ctx: { ...scene.ctx, ...patch } });

  const pointFor = (id: DragId): Point =>
    id === "shooter" ? scene.shooter : id === "keeper" ? scene.keeper : scene.defenders[Number(id.slice(1))];

  const move = (id: DragId, p: Point) => {
    const q = { x: clamp(p.x, X_MIN + 0.5, PITCH.length - 0.3), y: clamp(p.y, 0.5, PITCH.width - 0.5) };
    if (id === "shooter") {
      // A shot from the goal line or behind the keeper isn't a shot the model has seen.
      update({ shooter: { x: Math.min(q.x, PITCH.length - 1), y: q.y } });
    } else if (id === "keeper") {
      update({ keeper: q });
    } else {
      const i = Number(id.slice(1));
      update({ defenders: scene.defenders.map((d, j) => (j === i ? q : d)) });
    }
  };

  const eventPoint = (e: React.PointerEvent<SVGGElement>) => {
    const ctm = e.currentTarget.ownerSVGElement?.getScreenCTM();
    if (!ctm) return null;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return fromScreen(pt.x, pt.y);
  };

  const tokenHandlers = (id: DragId) => ({
    onPointerDown: (e: React.PointerEvent<SVGGElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(id);
    },
    onPointerMove: (e: React.PointerEvent<SVGGElement>) => {
      if (dragging !== id) return;
      const p = eventPoint(e);
      if (p) move(id, p);
    },
    onPointerUp: () => setDragging(null),
    onPointerCancel: () => setDragging(null),
    onKeyDown: (e: React.KeyboardEvent<SVGGElement>) => {
      const step = e.shiftKey ? 2 : 0.5;
      const p = pointFor(id);
      // Screen directions: up is towards goal (+x), right is towards the right touchline (-y).
      const delta: Record<string, Point> = {
        ArrowUp: { x: step, y: 0 },
        ArrowDown: { x: -step, y: 0 },
        ArrowLeft: { x: 0, y: step },
        ArrowRight: { x: 0, y: -step },
      };
      const d = delta[e.key];
      if (!d) return;
      e.preventDefault();
      move(id, { x: p.x + d.x, y: p.y + d.y });
    },
  });

  const s = toScreen(scene.shooter);
  const postL = toScreen({ x: PITCH.length, y: PITCH.width / 2 + PITCH.goalHalf });
  const postR = toScreen({ x: PITCH.length, y: PITCH.width / 2 - PITCH.goalHalf });
  const xgPct = Math.round(result.xg * 100);

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] xl:items-start">
      <section aria-labelledby="pitch-h" className="min-w-0 rounded border border-line bg-surface p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="pitch-h" className="caps text-[15px] font-bold">
            The shot
          </h2>
          <p className="text-xs text-ink-3">Drag the players, or tab to one and use the arrow keys</p>
        </div>

        <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Example shots">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={preset === p.id}
              onClick={() => {
                setScene(p.scene);
                setPreset(p.id);
                window.history.replaceState(null, "", `#${p.id}`);
              }}
              className="h-8 cursor-pointer rounded border border-line px-2.5 text-[13px] text-ink-2 transition-colors duration-150 hover:border-ink-3 hover:text-ink aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-ink"
            >
              {p.label}
            </button>
          ))}
        </div>

        <svg
          viewBox={`-2 -3 ${PITCH.width + 4} ${VIEW_D + 4}`}
          className="block h-auto w-full select-none"
          role="group"
          aria-label="Attacking end of the pitch with the shooter, goalkeeper and defenders"
        >
          <rect x={0} y={0} width={PITCH.width} height={VIEW_D} fill="var(--pitch)" />
          {Array.from({ length: 4 }, (_, i) => (
            <rect key={i} x={0} y={i * 10} width={PITCH.width} height={5} fill="var(--pitch-2)" />
          ))}
          <PitchLines />

          {/* shooting cone and the 5 m pressure ring */}
          <polygon
            points={`${s.sx},${s.sy} ${postL.sx},${postL.sy} ${postR.sx},${postR.sy}`}
            fill="var(--accent)"
            fillOpacity={0.14}
            stroke="var(--accent)"
            strokeOpacity={0.5}
            strokeWidth={0.15}
          />
          <circle cx={s.sx} cy={s.sy} r={5} fill="none" stroke="var(--ink-3)" strokeWidth={0.15} strokeDasharray="0.6 0.6" />

          {scene.defenders.map((d, i) => {
            const p = toScreen(d);
            const blocking = inShootingCone(scene.shooter, d);
            return (
              <Token
                key={i}
                {...tokenHandlers(`d${i}`)}
                x={p.sx}
                y={p.sy}
                label={`Defender ${i + 1}${blocking ? ", in the shooting cone" : ""}`}
                fill="var(--ink-2)"
                ring={blocking ? "var(--bad)" : undefined}
                text=""
                active={dragging === `d${i}`}
              />
            );
          })}
          <Token
            {...tokenHandlers("keeper")}
            x={toScreen(scene.keeper).sx}
            y={toScreen(scene.keeper).sy}
            label="Goalkeeper"
            fill="var(--p3)"
            text="GK"
            active={dragging === "keeper"}
          />
          <Token
            {...tokenHandlers("shooter")}
            x={s.sx}
            y={s.sy}
            label={`Shooter, ${(inputs.distance_m as number).toFixed(1)} metres from goal`}
            fill="var(--accent)"
            text=""
            ball
            active={dragging === "shooter"}
          />
        </svg>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-3">
            <span className="flex items-center gap-1.5">
              <i className="inline-block size-2.5 rounded-full bg-accent" /> Shooter
            </span>
            <span className="flex items-center gap-1.5">
              <i className="inline-block size-2.5 rounded-full bg-p3" /> Goalkeeper
            </span>
            <span className="flex items-center gap-1.5">
              <i className="inline-block size-2.5 rounded-full bg-ink-2" /> Defender
            </span>
            <span className="flex items-center gap-1.5">
              <i className="inline-block size-2.5 rounded-full border-2 border-bad" /> In the shooting cone
            </span>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={scene.defenders.length >= MAX_DEFENDERS}
              onClick={() => update({ defenders: [...scene.defenders, { x: Math.min(scene.shooter.x + 4, 103), y: scene.shooter.y + 3 }] })}
              className="caps inline-flex h-9 cursor-pointer items-center gap-1.5 rounded border border-line px-3 text-[12.5px] font-semibold text-ink-2 transition-colors duration-150 hover:border-ink-3 hover:text-ink disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus aria-hidden className="size-3.5" strokeWidth={2} /> Defender
            </button>
            <button
              type="button"
              disabled={!scene.defenders.length}
              onClick={() => update({ defenders: scene.defenders.slice(0, -1) })}
              className="caps inline-flex h-9 cursor-pointer items-center gap-1.5 rounded border border-line px-3 text-[12.5px] font-semibold text-ink-2 transition-colors duration-150 hover:border-ink-3 hover:text-ink disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Minus aria-hidden className="size-3.5" strokeWidth={2} /> Defender
            </button>
            <button
              type="button"
              onClick={() => {
                setScene(PRESETS[0].scene);
                setPreset(PRESETS[0].id);
              }}
              aria-label="Reset to the first example"
              className="grid size-9 cursor-pointer place-items-center rounded border border-line text-ink-3 transition-colors duration-150 hover:border-ink-3 hover:text-ink"
            >
              <RotateCcw aria-hidden className="size-4" strokeWidth={1.8} />
            </button>
          </div>
        </div>
      </section>

      <div className="flex min-w-0 flex-col gap-4">
        <section aria-labelledby="xg-h" className="floodlight rounded border border-line p-4 sm:p-5">
          <h2 id="xg-h" className="caps text-[15px] font-bold text-ink-2">
            Expected goals
          </h2>
          <div className="mt-1 flex items-end gap-3" aria-live="polite">
            <p className="font-display tnum text-[88px] leading-[0.85] font-bold">{result.xg.toFixed(2)}</p>
            <p className="pb-1.5 text-sm text-ink-2">
              About <span className="tnum font-semibold text-ink">{xgPct}</span> in 100 shots like this go in
            </p>
          </div>
          <Gauge xg={result.xg} baseline={result.baselineXg} />
          <p className="mt-3 text-xs text-ink-3">
            {(inputs.distance_m as number).toFixed(1)} m from goal ·{" "}
            {(((inputs.angle_rad as number) * 180) / Math.PI).toFixed(0)}° of goal to aim at ·{" "}
            {inputs.opponents_in_cone ?? 0} in the cone · nearest opponent{" "}
            {(inputs.nearest_opponent_m as number | null)?.toFixed(1) ?? "–"} m
          </p>
        </section>

        <section aria-labelledby="why-h" className="rounded border border-line bg-surface p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="why-h" className="caps text-[15px] font-bold">
              Why
            </h2>
            <p className="text-xs text-ink-3">
              Against an average open-play shot ({result.baselineXg.toFixed(2)} xG)
            </p>
          </div>
          <ul className="flex flex-col gap-2">
            {result.factors.map((f) => (
              <Factor key={f.id} label={f.label} logOdds={f.logOdds} oddsRatio={f.oddsRatio} />
            ))}
          </ul>
        </section>

        <section aria-labelledby="ctx-h" className="rounded border border-line bg-surface p-4 sm:p-5">
          <h2 id="ctx-h" className="caps text-[15px] font-bold">
            Shot details
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Segmented
              label="Body part"
              value={scene.ctx.header ? "head" : "foot"}
              options={[
                ["foot", "Foot"],
                ["head", "Header"],
              ]}
              onChange={(v) => setCtx({ header: v === "head" })}
            />
            <Segmented
              label="Shot type"
              value={scene.ctx.shotType}
              options={[
                ["Open Play", "Open play"],
                ["Free Kick", "Direct free kick"],
              ]}
              onChange={(v) => setCtx({ shotType: v })}
            />
            <Select label="Technique" id="xg-tech" value={scene.ctx.technique} options={TECHNIQUES} onChange={(v) => setCtx({ technique: v })} />
            <Select label="How the move started" id="xg-pattern" value={scene.ctx.playPattern} options={PATTERNS} onChange={(v) => setCtx({ playPattern: v })} />
          </div>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
            {(
              [
                ["firstTime", "First-time shot"],
                ["afterDribble", "After a dribble"],
                ["underPressure", "Under pressure"],
                ["openGoal", "Open goal"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex cursor-pointer items-center gap-2 text-sm text-ink-2">
                <input
                  type="checkbox"
                  checked={scene.ctx[k]}
                  onChange={(e) => setCtx({ [k]: e.target.checked })}
                  className="size-4 cursor-pointer accent-[var(--accent)]"
                />
                {label}
              </label>
            ))}
          </div>
          <p className="mt-4 rounded border border-line bg-surface-2 px-3 py-2.5 text-sm text-ink-2">
            {nearby.shots >= 30 ? (
              <>
                Real shots from around here: <span className="tnum font-semibold text-ink">{nearby.goals}</span> goals
                from <span className="tnum font-semibold text-ink">{nearby.shots.toLocaleString("en-GB")}</span> shots (
                {Math.round((nearby.goals / nearby.shots) * 100)}%), whatever the defence was doing.
              </>
            ) : (
              <>
                Only {nearby.shots} real shot{nearby.shots === 1 ? "" : "s"} in the data came from around here, so the
                model is guessing more than usual.
              </>
            )}
          </p>
        </section>
      </div>
    </div>
  );
}

function PitchLines() {
  const line = { fill: "none", stroke: "var(--pitch-line)", strokeWidth: 0.25 } as const;
  const W = PITCH.width;
  const boxW = 40.32;
  const sixW = 18.32;
  const dx = Math.sqrt(9.15 ** 2 - 5.5 ** 2);
  return (
    <g pointerEvents="none">
      <rect x={0} y={0} width={W} height={VIEW_D} {...line} />
      <rect x={(W - boxW) / 2} y={0} width={boxW} height={16.5} {...line} />
      <rect x={(W - sixW) / 2} y={0} width={sixW} height={5.5} {...line} />
      <path d={`M${W / 2 - 3.66} 0V-1.6H${W / 2 + 3.66}V0`} {...line} strokeWidth={0.35} />
      <circle cx={W / 2} cy={11} r={0.3} fill="var(--pitch-line)" />
      <path d={`M${W / 2 - dx} 16.5A9.15 9.15 0 0 0 ${W / 2 + dx} 16.5`} {...line} />
    </g>
  );
}

function Token({
  x,
  y,
  label,
  fill,
  ring,
  text,
  ball = false,
  active,
  ...handlers
}: {
  x: number;
  y: number;
  label: string;
  fill: string;
  ring?: string;
  text: string;
  ball?: boolean;
  active: boolean;
} & React.SVGProps<SVGGElement>) {
  return (
    <g
      {...handlers}
      transform={`translate(${x} ${y})`}
      tabIndex={0}
      role="button"
      aria-label={`${label}. Use the arrow keys to move.`}
      className="cursor-grab outline-none focus-visible:[&_.focus]:opacity-100 active:cursor-grabbing"
      style={{ touchAction: "none" }}
    >
      <circle r={3.2} fill="transparent" />
      <circle className="focus opacity-0 transition-opacity duration-150" r={2.3} fill="none" stroke="var(--accent)" strokeWidth={0.25} />
      {ring && <circle r={1.75} fill="none" stroke={ring} strokeWidth={0.35} />}
      <circle
        r={active ? 1.5 : 1.3}
        fill={fill}
        stroke="var(--surface)"
        strokeWidth={0.25}
        className="transition-[r] duration-150"
      />
      {text && (
        <text textAnchor="middle" dominantBaseline="central" className="font-display text-[1.2px] font-bold" fill="var(--bg)">
          {text}
        </text>
      )}
      {ball && <circle cx={1.1} cy={-1.1} r={0.55} fill="var(--ink)" stroke="var(--surface)" strokeWidth={0.15} />}
    </g>
  );
}

function Gauge({ xg, baseline }: { xg: number; baseline: number }) {
  // Square-root scale so small chances (most shots) still move the bar visibly.
  const pos = (v: number) => `${Math.sqrt(Math.max(0, Math.min(1, v))) * 100}%`;
  return (
    <div className="mt-4">
      <div className="relative h-2.5 rounded-full bg-surface-2 ring-1 ring-line ring-inset">
        <div className="absolute inset-y-0 left-0 rounded-full bg-accent transition-[width] duration-150" style={{ width: pos(xg) }} />
        <div className="absolute -top-1 -bottom-1 w-0.5 rounded-full bg-ink-2" style={{ left: pos(baseline) }} aria-hidden />
      </div>
      {/* ticks sit on the same square-root scale as the bar */}
      <div className="tnum relative mt-1.5 h-4 text-[11px] text-ink-3" aria-hidden>
        {[0, 0.05, 0.25, 0.5, 1].map((t) => (
          <span
            key={t}
            className="absolute top-0"
            style={{ left: pos(t), transform: t === 0 ? "none" : t === 1 ? "translateX(-100%)" : "translateX(-50%)" }}
          >
            {t}
          </span>
        ))}
      </div>
      <p className="mt-1 text-xs text-ink-3">The grey tick is an average open-play shot. The scale stretches small chances.</p>
    </div>
  );
}

function Factor({ label, logOdds, oddsRatio }: { label: string; logOdds: number; oddsRatio: number }) {
  // Full half-width at ±1 log-odds (odds ×2.7 or ÷2.7); bigger effects are capped.
  const width = Math.min(Math.abs(logOdds), 1) * 50;
  const up = logOdds >= 0;
  const neutral = Math.abs(logOdds) < 0.05;
  return (
    <li className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_52px] items-center gap-3 text-sm">
      <span className="leading-tight text-ink">{label}</span>
      <span className="relative h-2 rounded-full bg-surface-2" aria-hidden>
        <span className="absolute inset-y-[-3px] left-1/2 w-px bg-line" />
        <span
          className={cn("absolute inset-y-0 rounded-full transition-all duration-150", up ? "bg-good" : "bg-bad")}
          style={up ? { left: "50%", width: `${width}%` } : { right: "50%", width: `${width}%` }}
        />
      </span>
      <span
        className={cn("tnum text-right text-[13px]", neutral ? "text-ink-3" : up ? "text-good" : "text-bad")}
        title={`${up ? "Raises" : "Lowers"} the odds of scoring ${oddsRatio.toFixed(2)} times`}
      >
        {neutral ? "±0" : `×${oddsRatio < 0.1 ? oddsRatio.toFixed(2) : oddsRatio.toFixed(1)}`}
        <span className="sr-only">{up ? " raises the chance" : " lowers the chance"}</span>
      </span>
    </li>
  );
}

function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  onChange: (v: string) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="caps mb-1.5 text-[12px] font-semibold text-ink-3">{label}</legend>
      <div className="grid grid-flow-col rounded border border-line p-0.5" role="radiogroup">
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => onChange(v)}
            className="h-8 cursor-pointer rounded-sm px-2 text-[13px] text-ink-2 transition-colors duration-150 aria-checked:bg-surface-2 aria-checked:font-medium aria-checked:text-ink"
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Select({
  label,
  id,
  value,
  options,
  onChange,
}: {
  label: string;
  id: string;
  value: string;
  options: [string, string][];
  onChange: (v: string) => void;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="caps mb-1.5 block text-[12px] font-semibold text-ink-3">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full cursor-pointer rounded border border-line bg-surface px-2.5 text-sm text-ink hover:border-ink-3 focus-visible:border-accent focus-visible:outline-none"
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}
