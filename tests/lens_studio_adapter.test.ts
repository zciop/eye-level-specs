/**
 * Eye Level — Lens Studio adapter tests (Node).
 *
 * The pure driver (lens-studio-adapter/src/guidance_driver.ts) is what runs
 * inside the Lens Studio project, so it is what gets tested here. The
 * ScriptComponent file next to it (lens-studio/SafeGuidanceController.ts) is a
 * scaffold and has never been compiled by Lens Studio 5.25 — see
 * lens-studio-adapter/README.md.
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  CONFIDENCE_WEIGHTS,
  DEBUG_DROP_CONFIDENCE,
  DEFAULT_UP,
  estimateConfidence,
  uprightness,
} from "../lens-studio-adapter/src/confidence.ts";
import {
  GuidanceDriver,
  createGuidanceDriver,
  type GuidanceDriverOptions,
  type HudFrame,
  type TrackingInput,
} from "../lens-studio-adapter/src/guidance_driver.ts";
import { DEFAULT_CONFIG } from "../src/safe_guidance.ts";
import type { WallHit } from "../lens-studio-adapter/src/types.ts";

/** A vertical wall in front of the wearer. */
const WALL: WallHit = { position: { x: 0, y: 145, z: 200 }, normal: { x: 0, y: 0, z: 1 } };
/** A ceiling (normal parallel to world up). */
const CEILING: WallHit = { position: { x: 0, y: 250, z: 200 }, normal: { x: 0, y: 1, z: 0 } };

function frame(driver: GuidanceDriver, nowMs: number, options: Partial<TrackingInput> = {}): HudFrame {
  return driver.update({ nowMs, hit: WALL, lastHitAtMs: nowMs, ...options });
}

// ---------------------------------------------------------------------------
// confidence heuristic (ours, not an SDK value)
// ---------------------------------------------------------------------------
test("uprightness: vertical wall 1, floor/ceiling 0, 45° about 0.293", () => {
  assert.equal(uprightness({ x: 0, y: 0, z: 1 }), 1);
  assert.equal(uprightness({ x: 0, y: 1, z: 0 }, DEFAULT_UP), 0);
  assert.equal(uprightness({ x: 0, y: -1, z: 0 }, DEFAULT_UP), 0);
  const tilted = uprightness({ x: 0, y: Math.SQRT1_2, z: Math.SQRT1_2 });
  assert.ok(Math.abs(tilted - (1 - Math.SQRT1_2)) < 1e-9);
  assert.equal(uprightness({ x: 0, y: 0, z: 0 }), 0); // zero normal cannot be trusted
});

test("estimateConfidence: a brand-new vertical hit is 1.0", () => {
  const reading = estimateConfidence({ hit: WALL, lastHitAtMs: 1000, nowMs: 1000 });
  assert.equal(reading.confidence, 1);
  assert.equal(reading.surfaceFound, true);
  assert.equal(reading.recency, 1);
  assert.equal(reading.upright, 1);
  assert.equal(reading.fresh, true);
});

test("estimateConfidence: recency decays across maxSampleAgeMs at the documented weights", () => {
  assert.deepEqual(CONFIDENCE_WEIGHTS, { recency: 0.35, upright: 0.65 });

  const halfAge = estimateConfidence({ hit: WALL, lastHitAtMs: 0, nowMs: 250, maxSampleAgeMs: 500 });
  assert.ok(Math.abs(halfAge.confidence - 0.825) < 1e-9); // 0.35 * 0.5 + 0.65 * 1

  const boundary = estimateConfidence({ hit: WALL, lastHitAtMs: 0, nowMs: 500, maxSampleAgeMs: 500 });
  assert.equal(boundary.fresh, true);
  assert.ok(Math.abs(boundary.confidence - 0.65) < 1e-9); // still ≥ pauseBelow 0.55, below resumeAt 0.70
});

test("estimateConfidence: a stale hit is surface lost, whatever the geometry", () => {
  const reading = estimateConfidence({ hit: WALL, lastHitAtMs: 0, nowMs: 501, maxSampleAgeMs: 500 });
  assert.equal(reading.fresh, false);
  assert.equal(reading.surfaceFound, false);
  assert.equal(reading.confidence, 0);
});

test("estimateConfidence: a ceiling or a missing hit is never a wall surface", () => {
  const ceiling = estimateConfidence({ hit: CEILING, lastHitAtMs: 0, nowMs: 0 });
  assert.equal(ceiling.surfaceFound, false);
  assert.equal(ceiling.confidence, 0);

  const missing = estimateConfidence({ hit: null, lastHitAtMs: 0, nowMs: 0 });
  assert.equal(missing.surfaceFound, false);
  assert.equal(missing.confidence, 0);

  const never = estimateConfidence({ hit: WALL, lastHitAtMs: -1, nowMs: 0 });
  assert.equal(never.fresh, false);
  assert.equal(never.confidence, 0);
});

test("estimateConfidence: the preview debug drop forces 0.40 (< pauseBelow 0.55) and no surface", () => {
  assert.equal(DEBUG_DROP_CONFIDENCE, 0.4);
  assert.ok(DEBUG_DROP_CONFIDENCE < DEFAULT_CONFIG.pauseBelow);

  const reading = estimateConfidence({ hit: WALL, lastHitAtMs: 0, nowMs: 0, debugDrop: true });
  assert.equal(reading.confidence, 0.4);
  assert.equal(reading.surfaceFound, false);
});

// ---------------------------------------------------------------------------
// driver: the Safe Guidance beats through the Lens Studio-shaped port
// ---------------------------------------------------------------------------
test("driver keeps the state machine's default thresholds", () => {
  const driver = createGuidanceDriver();
  assert.deepEqual(driver.machine.settings, DEFAULT_CONFIG);
});

test("driver: a CONFIRMED placement pauses on the first debug-drop frame and draws no nail dot", () => {
  const driver = new GuidanceDriver();

  let f = frame(driver, 0);
  assert.equal(f.snapshot.state, "ALIGNING");

  f = frame(driver, 50, { pinch: true });
  assert.equal(f.snapshot.state, "CONFIRMED");
  assert.equal(f.render.badge, "LOCKED");
  assert.equal(f.render.nailDotVisible, true);
  assert.ok(f.confidence >= DEFAULT_CONFIG.confirmAt);

  // Preview stand-in: scripted tracking drop on the very next frame.
  f = frame(driver, 66, { debugDrop: true });
  assert.equal(f.confidence, 0.4);
  assert.equal(f.surfaceFound, false);
  assert.equal(f.snapshot.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(f.render.badge, "Tracking paused");
  assert.equal(f.render.outlineVisible, false);
  assert.equal(f.render.railVisible, false);
  assert.equal(f.render.nailDotVisible, false);
  assert.equal(f.snapshot.requiresReconfirm, true);
  assert.equal(f.snapshot.resumeTo, "CONFIRMED");
  assert.equal(f.ruleOfOne.ok, true);
});

test("driver: tracking returns → Re-aligning → 0.0°, never re-locks by itself; a fresh pinch locks", () => {
  const driver = new GuidanceDriver();

  frame(driver, 0);
  assert.equal(frame(driver, 50, { pinch: true }).snapshot.state, "CONFIRMED");
  assert.equal(frame(driver, 66, { debugDrop: true }).snapshot.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(frame(driver, 250, { debugDrop: true }).snapshot.state, "PAUSED_LOW_CONFIDENCE");

  // Tracking is back at full confidence.
  let f = frame(driver, 300);
  assert.equal(f.snapshot.state, "RECOVERING");
  assert.equal(f.render.badge, "Re-aligning");
  assert.equal(f.render.nailDotVisible, false);

  // A pinch while recovering is ignored — on the hold-start frame and mid-settle.
  f = frame(driver, 500, { pinch: true });
  assert.equal(f.snapshot.state, "RECOVERING");
  assert.equal(f.snapshot.nailDotAllowed, false);
  f = frame(driver, 700, { pinch: true });
  assert.equal(f.snapshot.state, "RECOVERING");

  // 500 ms + 400 ms settle → ALIGNING, still unlocked.
  f = frame(driver, 900, { pinch: true }); // pinch on the completing frame is also ignored
  assert.equal(f.snapshot.state, "ALIGNING");
  assert.equal(f.render.badge, "0.0°");
  assert.equal(f.render.nailDotVisible, false);
  assert.equal(f.snapshot.requiresReconfirm, true);

  // Two seconds of steady hits with no pinch: stays unlocked.
  for (let t = 1100; t <= 3100; t += 200) {
    f = frame(driver, t);
    assert.equal(f.snapshot.state, "ALIGNING", `t=${t}`);
    assert.equal(f.render.nailDotVisible, false, `t=${t}`);
  }

  // One fresh pinch at high confidence locks.
  f = frame(driver, 3150, { pinch: true });
  assert.equal(f.snapshot.state, "CONFIRMED");
  assert.equal(f.snapshot.requiresReconfirm, false);
  assert.equal(f.render.nailDotVisible, true);
});

test("driver: a stale hit pauses guidance even while the ray still reports a hit", () => {
  const driver = new GuidanceDriver();
  frame(driver, 0);
  assert.equal(frame(driver, 50, { pinch: true }).snapshot.state, "CONFIRMED");

  // The last hit is from t = 50 ms; at t = 560 ms it is 510 ms old (> maxSampleGapMs 500).
  const f = frame(driver, 560, { lastHitAtMs: 50 });
  assert.equal(f.surfaceFound, false);
  assert.equal(f.confidence, 0);
  assert.equal(f.snapshot.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(f.render.nailDotVisible, false);
});

test("driver: a ceiling hit is not a wall — guidance pauses", () => {
  const driver = new GuidanceDriver();
  const f = frame(driver, 0, { hit: CEILING });
  assert.equal(f.surfaceFound, false);
  assert.equal(f.snapshot.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(f.render.outlineVisible, false);
  assert.equal(f.render.badge, "Tracking paused");
});

test("driver: a 5 Hz hit stream holds CONFIRMED while the wall is steady", () => {
  const driver = new GuidanceDriver();
  frame(driver, 0); // hit at t = 0, confidence 1.0
  // Pinch at t = 100 with the hit 100 ms old: 0.35 * 0.8 + 0.65 = 0.93 ≥ confirmAt 0.85.
  const locked = frame(driver, 100, { pinch: true, lastHitAtMs: 0 });
  assert.ok(Math.abs(locked.confidence - 0.93) < 1e-9);
  assert.equal(locked.snapshot.state, "CONFIRMED");

  // Hits arrive every 200 ms; frames are read every 100 ms (worst age 100 ms → 0.93).
  for (let t = 200; t <= 2000; t += 100) {
    const hitAt = t % 200 === 0 ? t : t - 100;
    const f = frame(driver, t, { lastHitAtMs: hitAt });
    assert.equal(f.snapshot.state, "CONFIRMED", `t=${t}`);
    assert.equal(f.render.nailDotVisible, true, `t=${t}`);
    assert.ok(f.confidence >= DEFAULT_CONFIG.confirmAt, `t=${t}`);
  }
});

// ---------------------------------------------------------------------------
// driver: Rule of One on every rendered frame
// ---------------------------------------------------------------------------
test("driver: every state's frame passes Rule of One, labels included", () => {
  const driver = new GuidanceDriver();
  const labels = ["50 × 70 cm", "145 cm"]; // + the one-line message = 3 text labels

  const frames: HudFrame[] = [
    frame(driver, 0, { labels }), // ALIGNING
    frame(driver, 50, { pinch: true, labels }), // CONFIRMED
    frame(driver, 66, { debugDrop: true, labels }), // PAUSED
    frame(driver, 300, { labels }), // RECOVERING
    frame(driver, 700, { labels }), // RECOVERING, settle hold starts
    frame(driver, 1100, { labels }), // ALIGNING after recovery
  ];
  const states = frames.map((f) => f.snapshot.state);
  assert.deepEqual(states, [
    "ALIGNING",
    "CONFIRMED",
    "PAUSED_LOW_CONFIDENCE",
    "RECOVERING",
    "RECOVERING",
    "ALIGNING",
  ]);
  assert.equal(frames[5].snapshot.requiresReconfirm, true);

  for (const f of frames) {
    assert.equal(f.ruleOfOne.ok, true, f.snapshot.state);
    assert.equal(f.surface.badges.length, 1);
    assert.ok(f.surface.labels.length <= 3);
  }

  const paused = frames[2];
  assert.deepEqual(paused.surface.labels, ["Hold still or look back at the wall", "50 × 70 cm", "145 cm"]);
  assert.equal(paused.render.outlineVisible, false);
  assert.equal(paused.render.nailDotVisible, false);
});

test("driver: when aligned, the lens goes quiet — one badge, no labels, no message", () => {
  const driver = new GuidanceDriver();
  const f = frame(driver, 0, { labels: ["50 × 70 cm", "145 cm"], aligned: true });

  assert.equal(f.render.aligned, true);
  assert.equal(f.render.badge, "0.0°");
  assert.equal(f.render.message, null);
  assert.deepEqual(f.render.labels, []);
  assert.deepEqual(f.surface.labels, []);
  assert.equal(f.surface.badges.length, 1);
  assert.equal(f.ruleOfOne.ok, true);
});

test("driver: a fourth text label is reported as a violation, not silently dropped", () => {
  const driver = new GuidanceDriver();
  const f = frame(driver, 0, { labels: ["50 × 70 cm", "145 cm", "8 cm gap"] });

  assert.equal(f.surface.labels.length, 4); // message + three labels
  assert.equal(f.ruleOfOne.ok, false);
  assert.deepEqual(f.ruleOfOne.violations, ["too_many_labels"]);
});

test("driver: strictRuleOfOne throws on the first frame that breaks Rule of One", () => {
  const options: GuidanceDriverOptions = { strictRuleOfOne: true };
  const driver = new GuidanceDriver(options);
  assert.throws(
    () => frame(driver, 0, { labels: ["A", "B", "C"] }),
    /Rule of One violated on frame at 0 ms: too_many_labels/,
  );
});

test("driver: reset returns the driver to a clean initial state", () => {
  const driver = new GuidanceDriver();
  frame(driver, 0);
  frame(driver, 50, { pinch: true });
  assert.equal(driver.machine.currentState, "CONFIRMED");

  driver.reset();
  assert.equal(driver.machine.currentState, "ALIGNING");
  assert.equal(driver.machine.requiresReconfirm, false);
  assert.equal(driver.machine.history.length, 0);
  assert.deepEqual(driver.machine.snapshot(), new GuidanceDriver().machine.snapshot());
});
