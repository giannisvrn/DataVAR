// Run with `npm test`. Checks that the browser model matches scikit-learn and
// that the shot geometry matches the dbt SQL.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  PITCH,
  breakdown,
  inShootingCone,
  predictXg,
  shotFeatures,
  type ShotContext,
  type XgModel,
} from "../src/lib/xg-model.ts";

const model = JSON.parse(readFileSync(new URL("../src/data/xg-model.json", import.meta.url), "utf8")) as XgModel;

const ctx: ShotContext = {
  header: false,
  firstTime: false,
  afterDribble: false,
  underPressure: false,
  openGoal: false,
  shotType: "Open Play",
  technique: "Normal",
  playPattern: "Regular Play",
};

test("matches scikit-learn on the exported parity examples", () => {
  assert.ok(model.examples.length >= 10);
  for (const ex of model.examples) {
    assert.ok(Math.abs(predictXg(model, ex.inputs) - ex.xg) < 1e-9, `${predictXg(model, ex.inputs)} vs ${ex.xg}`);
  }
});

test("breakdown factors add up to the prediction", () => {
  for (const ex of model.examples) {
    const b = breakdown(model, ex.inputs);
    const logit = (p: number) => Math.log(p / (1 - p));
    const sum = b.factors.reduce((a, f) => a + f.logOdds, logit(b.baselineXg));
    assert.ok(Math.abs(sum - logit(b.xg)) < 1e-9);
    assert.ok(Math.abs(b.xg - ex.xg) < 1e-9);
  }
});

test("geometry from the penalty spot", () => {
  const spot = { x: PITCH.length - 11, y: PITCH.width / 2 };
  const f = shotFeatures(spot, [], ctx);
  assert.ok(Math.abs((f.distance_m as number) - 11) < 1e-9);
  assert.ok(Math.abs((f.angle_rad as number) - 2 * Math.atan(3.66 / 11)) < 1e-9);
  assert.equal(f.opponents_in_cone, null); // no freeze frame without opponents
});

test("cone, pressure and keeper follow the dbt definitions", () => {
  const shooter = { x: 90, y: 34 };
  const keeper = { x: 104, y: 34 }; // on the line, central: in the cone
  const blocker = { x: 94.5, y: 34.3 }; // between shooter and goal, 4.5 m away
  const marker = { x: 89, y: 37 }; // close, behind the shooter: not in the cone
  const wide = { x: 100, y: 10 }; // far outside the cone
  assert.ok(inShootingCone(shooter, keeper));
  assert.ok(inShootingCone(shooter, blocker));
  assert.ok(!inShootingCone(shooter, marker));
  assert.ok(!inShootingCone(shooter, wide));

  const f = shotFeatures(shooter, [keeper, blocker, marker, wide], ctx);
  assert.equal(f.opponents_in_cone, 2);
  assert.equal(f.opponents_within_5m, 2); // blocker 4.5 m and marker 3.2 m away
  assert.ok(Math.abs((f.nearest_opponent_m as number) - Math.hypot(1, 3)) < 1e-9);
  assert.ok(Math.abs((f.keeper_dist_to_goal_m as number) - 1) < 1e-9);
  assert.equal(f.keeper_in_cone, 1);
});

test("the model behaves like football", () => {
  const keeper = { x: 104, y: 34 };
  const xgAt = (x: number, y: number, c: Partial<ShotContext> = {}, extra: { x: number; y: number }[] = []) =>
    predictXg(model, shotFeatures({ x, y }, [keeper, ...extra], { ...ctx, ...c }));
  assert.ok(xgAt(99, 34) > xgAt(85, 34), "closer is better");
  assert.ok(xgAt(95, 34) > xgAt(100, 10), "central beats a tight angle");
  assert.ok(xgAt(95, 34) > xgAt(95, 34, { header: true }), "feet beat heads");
  assert.ok(xgAt(95, 34) > xgAt(95, 34, {}, [{ x: 98, y: 34 }, { x: 99, y: 33.5 }]), "blockers lower xG");
});
