// Our logistic xG model, run in the browser. The numbers come from
// app/src/data/xg-model.json, written by `uv run fdp xg export` (or the
// derived/xg_model_json Dagster asset). This file mirrors
// football_pipeline/xg_export.py::predict_export, and the geometry mirrors the
// dbt models int_shots and int_shot_freeze_frames.
//
// Self-contained on purpose (no "@/" imports) so `npm test` can run it with Node.

export type NumericParam = {
  median: number;
  mean: number;
  scale: number;
  coef: number;
  missing: { mean: number; scale: number; coef: number } | null;
};

export type XgModel = {
  version: string;
  model: string;
  training_shots: number;
  exported_at: string;
  intercept: number;
  numeric: Record<string, NumericParam>;
  boolean: Record<string, number>;
  categorical: Record<string, { values: Record<string, number>; unknown: number }>;
  evaluation: {
    shots: number;
    goal_rate: number;
    brier: Record<"logistic" | "gbm" | "statsbomb", number>;
    log_loss: Record<"logistic" | "gbm" | "statsbomb", number>;
  };
  location_grid: { cell_m: number; x0: number; cells: [number, number, number, number][] };
  examples: { inputs: ShotInputs; xg: number }[];
};

export type ShotInputs = Record<string, number | string | null>;
export type Point = { x: number; y: number };

/** Metres, origin at the bottom-left corner, y up, attacking towards x = 105. */
export const PITCH = { length: 105, width: 68, goalHalf: 3.66 } as const;

export type ShotContext = {
  header: boolean;
  firstTime: boolean;
  afterDribble: boolean;
  underPressure: boolean;
  openGoal: boolean;
  shotType: string;
  technique: string;
  playPattern: string;
};

/** The model's inputs for a shot from `shooter` with `opponents` on the pitch. */
export function shotFeatures(shooter: Point, opponents: Point[], ctx: ShotContext): ShotInputs {
  const { length: L, width: W, goalHalf: G } = PITCH;
  const distToGoal = (p: Point) => Math.hypot(L - p.x, W / 2 - p.y);
  const distance = distToGoal(shooter);
  const angle = Math.abs(
    Math.atan2(W / 2 + G - shooter.y, L - shooter.x) - Math.atan2(W / 2 - G - shooter.y, L - shooter.x),
  );

  const freeze: ShotInputs = {
    opponents_in_cone: null,
    opponents_within_5m: null,
    nearest_opponent_m: null,
    keeper_dist_to_goal_m: null,
    keeper_in_cone: null,
  };
  if (opponents.length) {
    const flagged = opponents.map((o) => ({
      inCone: inShootingCone(shooter, o),
      toShooter: Math.hypot(o.x - shooter.x, o.y - shooter.y),
      toGoal: distToGoal(o),
    }));
    // As in dbt: the keeper is whichever opponent is closest to the goal centre.
    const keeper = flagged.reduce((a, b) => (b.toGoal < a.toGoal ? b : a));
    freeze.opponents_in_cone = flagged.filter((f) => f.inCone).length;
    freeze.opponents_within_5m = flagged.filter((f) => f.toShooter <= 5).length;
    freeze.nearest_opponent_m = Math.min(...flagged.map((f) => f.toShooter));
    freeze.keeper_dist_to_goal_m = keeper.toGoal;
    freeze.keeper_in_cone = keeper.inCone ? 1 : 0;
  }

  return {
    distance_m: distance,
    log_distance: Math.log1p(distance),
    angle_rad: angle,
    ...freeze,
    is_header: ctx.header ? 1 : 0,
    is_first_time: ctx.firstTime ? 1 : 0,
    is_open_goal: ctx.openGoal ? 1 : 0,
    is_after_dribble: ctx.afterDribble ? 1 : 0,
    is_under_pressure: ctx.underPressure ? 1 : 0,
    shot_type: ctx.shotType,
    technique: ctx.technique,
    play_pattern: ctx.playPattern,
  };
}

/** Inside the triangle shooter / left post / right post (the same sign test as dbt). */
export function inShootingCone(s: Point, o: Point): boolean {
  const { length: L, width: W, goalHalf: G } = PITCH;
  const a = (L - s.x) * (o.y - s.y) - (W / 2 - G - s.y) * (o.x - s.x);
  const b = (L - s.x) * (o.y - s.y) - (W / 2 + G - s.y) * (o.x - s.x);
  return a * b <= 0 && o.x >= s.x && o.x <= L;
}

const isMissing = (v: unknown) => v == null || (typeof v === "number" && Number.isNaN(v));

/** Log-odds contribution of every input, keyed by input name. */
export function terms(model: XgModel, inputs: ShotInputs): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [name, p] of Object.entries(model.numeric)) {
    const v = inputs[name];
    const missing = isMissing(v);
    const x = missing ? p.median : Number(v);
    let t = (p.coef * (x - p.mean)) / p.scale;
    if (p.missing) t += (p.missing.coef * ((missing ? 1 : 0) - p.missing.mean)) / p.missing.scale;
    out[name] = t;
  }
  for (const [name, c] of Object.entries(model.boolean)) {
    const v = inputs[name];
    out[name] = c * (isMissing(v) ? 0 : Number(v));
  }
  for (const [name, p] of Object.entries(model.categorical)) {
    out[name] = p.values[String(inputs[name])] ?? p.unknown;
  }
  return out;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

export function predictXg(model: XgModel, inputs: ShotInputs): number {
  const t = terms(model, inputs);
  return sigmoid(model.intercept + Object.values(t).reduce((a, b) => a + b, 0));
}

/** The reference shot the breakdown is measured against. */
export const BASELINE = { shotType: "Open Play", technique: "Normal", playPattern: "Regular Play" } as const;

export const FACTORS: { id: string; label: string; inputs: string[] }[] = [
  { id: "distance", label: "Distance to goal", inputs: ["distance_m", "log_distance"] },
  { id: "angle", label: "Angle to goal", inputs: ["angle_rad"] },
  { id: "cone", label: "Defenders in the way", inputs: ["opponents_in_cone"] },
  { id: "pressure", label: "Pressure on the shooter", inputs: ["opponents_within_5m", "nearest_opponent_m", "is_under_pressure"] },
  { id: "keeper", label: "Goalkeeper position", inputs: ["keeper_dist_to_goal_m", "keeper_in_cone"] },
  { id: "body", label: "Body part and technique", inputs: ["is_header", "technique"] },
  { id: "situation", label: "Situation", inputs: ["shot_type", "play_pattern", "is_first_time", "is_after_dribble", "is_open_goal"] },
];

export type Breakdown = {
  xg: number;
  /** An average open-play shot: every numeric input at its training mean. */
  baselineXg: number;
  factors: { id: string; label: string; logOdds: number; oddsRatio: number }[];
};

/**
 * Splits the logit into factors measured against the baseline shot. Numeric
 * terms are already centred on the training mean; booleans are measured
 * against "no", and categories against the baseline category.
 */
export function breakdown(model: XgModel, inputs: ShotInputs): Breakdown {
  const t = terms(model, inputs);
  const refCat: Record<string, string> = {
    shot_type: BASELINE.shotType,
    technique: BASELINE.technique,
    play_pattern: BASELINE.playPattern,
  };
  const ref = (name: string) => model.categorical[name]?.values[refCat[name]] ?? 0;
  const baselineLogit = model.intercept + Object.keys(model.categorical).reduce((a, n) => a + ref(n), 0);
  const factors = FACTORS.map((f) => {
    const logOdds = f.inputs.reduce((a, n) => a + (t[n] ?? 0) - (n in model.categorical ? ref(n) : 0), 0);
    return { id: f.id, label: f.label, logOdds, oddsRatio: Math.exp(logOdds) };
  });
  return {
    xg: sigmoid(model.intercept + Object.values(t).reduce((a, b) => a + b, 0)),
    baselineXg: sigmoid(baselineLogit),
    factors,
  };
}

/** Real shots and goals in the location-grid cell around a point, plus its neighbours. */
export function nearbyConversion(model: XgModel, p: Point, radiusCells = 1): { shots: number; goals: number } {
  const g = model.location_grid;
  const cx = Math.floor((p.x - g.x0) / g.cell_m);
  const cy = Math.floor(p.y / g.cell_m);
  let shots = 0;
  let goals = 0;
  for (const [x, y, n, k] of g.cells) {
    if (Math.abs(x - cx) <= radiusCells && Math.abs(y - cy) <= radiusCells) {
      shots += n;
      goals += k;
    }
  }
  return { shots, goals };
}
