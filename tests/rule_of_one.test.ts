import test from "node:test";
import assert from "node:assert/strict";

import {
  BADGES,
  RULE_OF_ONE,
  SafeGuidanceMachine,
  assertRuleOfOne,
  validateRuleOfOne,
  type GuidanceSnapshot,
  type GuidanceState,
  type GuidanceSurface,
} from "../src/safe_guidance.ts";

function step(
  machine: SafeGuidanceMachine,
  nowMs: number,
  confidence: number,
  options: { surfaceFound?: boolean; pinch?: boolean; unlock?: boolean } = {},
): GuidanceSnapshot {
  return machine.update({
    nowMs,
    confidence,
    surfaceFound: options.surfaceFound ?? true,
    pinch: options.pinch,
    unlock: options.unlock,
  });
}

// ---------------------------------------------------------------------------
// constants
// ---------------------------------------------------------------------------
test("RULE_OF_ONE: one badge, three labels at most, silence when aligned", () => {
  assert.equal(RULE_OF_ONE.badges, 1);
  assert.equal(RULE_OF_ONE.maxLabels, 3);
  assert.equal(RULE_OF_ONE.toastsWhenAligned, 0);
  assert.equal(RULE_OF_ONE.dialogsWhenAligned, 0);
  assert.ok(Object.isFrozen(RULE_OF_ONE));
});

// ---------------------------------------------------------------------------
// badge count
// ---------------------------------------------------------------------------
test("Rule of One: one badge and three labels passes", () => {
  const result = validateRuleOfOne({ badges: ["0.0°"], labels: ["50 × 70 cm", "145 cm", "Hold steady"] });
  assert.deepEqual(result, { ok: true, violations: [] });
});

test("Rule of One: no badge is missing_badge", () => {
  const result = validateRuleOfOne({ badges: [], labels: [] });
  assert.equal(result.ok, false);
  assert.deepEqual(result.violations, ["missing_badge"]);
});

test("Rule of One: a second badge is too_many_badges", () => {
  const result = validateRuleOfOne({ badges: ["0.0°", "✓ Aligned"], labels: [] });
  assert.equal(result.ok, false);
  assert.deepEqual(result.violations, ["too_many_badges"]);
});

test("Rule of One: the one badge must be the snapshot's badge", () => {
  const machine = new SafeGuidanceMachine();
  const snap = step(machine, 0, 0.2); // PAUSED: badge "Tracking paused"
  assert.equal(snap.badge, "Tracking paused");

  const wrong = validateRuleOfOne({ badges: ["0.0°"], labels: [] }, snap);
  assert.equal(wrong.ok, false);
  assert.deepEqual(wrong.violations, ["badge_mismatch"]);

  const right = validateRuleOfOne({ badges: ["Tracking paused"], labels: ["Hold still"] }, snap);
  assert.equal(right.ok, true);
});

// ---------------------------------------------------------------------------
// label count
// ---------------------------------------------------------------------------
test("Rule of One: a fourth label is too_many_labels", () => {
  const result = validateRuleOfOne({ badges: ["0.0°"], labels: ["A", "B", "C", "D"] });
  assert.equal(result.ok, false);
  assert.deepEqual(result.violations, ["too_many_labels"]);
});

test("Rule of One: a label that repeats any status badge is rejected", () => {
  const snap = new SafeGuidanceMachine().snapshot(); // ALIGNING: badge "0.0°"
  const same = validateRuleOfOne({ badges: [snap.badge], labels: ["0.0°", "145 cm"] }, snap);
  assert.equal(same.ok, false);
  assert.deepEqual(same.violations, ["label_duplicates_badge"]);

  // Another state's badge text is a second status badge in disguise.
  const other = validateRuleOfOne({ badges: [snap.badge], labels: ["LOCKED"] }, snap);
  assert.equal(other.ok, false);
  assert.deepEqual(other.violations, ["label_duplicates_badge"]);

  // A label that merely starts with a badge text is not a badge.
  const fine = validateRuleOfOne({ badges: [snap.badge], labels: ["Locked outline"] }, snap);
  assert.equal(fine.ok, true);
});

// ---------------------------------------------------------------------------
// silence when aligned
// ---------------------------------------------------------------------------
test("Rule of One: when aligned, one badge alone passes", () => {
  const result = validateRuleOfOne({ badges: ["0.0°"], labels: [], toasts: 0, dialogs: 0, aligned: true });
  assert.equal(result.ok, true);
});

test("Rule of One: when aligned, a leftover label or dialog breaks the silence", () => {
  const withLabel = validateRuleOfOne({ badges: ["0.0°"], labels: ["145 cm"], aligned: true });
  assert.deepEqual(withLabel.violations, ["not_silent_when_aligned"]);

  const withToast = validateRuleOfOne({ badges: ["0.0°"], labels: [], toasts: 1, aligned: true });
  assert.deepEqual(withToast.violations, ["not_silent_when_aligned"]);

  const withDialog = validateRuleOfOne({ badges: ["0.0°"], labels: [], dialogs: 1, aligned: true });
  assert.deepEqual(withDialog.violations, ["not_silent_when_aligned"]);

  // The same toasts are fine while the wearer is still aligning.
  const whileAligning = validateRuleOfOne({ badges: ["0.0°"], labels: ["145 cm"], toasts: 1, aligned: false });
  assert.equal(whileAligning.ok, true);
});

test("Rule of One: violations accumulate instead of stopping at the first one", () => {
  const result = validateRuleOfOne({ badges: ["0.0°", "LOCKED"], labels: ["A", "B", "C", "D"], aligned: true });
  assert.equal(result.ok, false);
  assert.ok(result.violations.includes("too_many_badges"));
  assert.ok(result.violations.includes("too_many_labels"));
  assert.ok(result.violations.includes("not_silent_when_aligned"));
});

test("assertRuleOfOne throws with the violation list and returns the surface when clean", () => {
  const surface: GuidanceSurface = { badges: ["0.0°"], labels: ["145 cm"] };
  assert.equal(assertRuleOfOne(surface), surface);
  assert.throws(
    () => assertRuleOfOne({ badges: ["0.0°", "LOCKED"], labels: [], aligned: true }),
    /Rule of One violated: too_many_badges/,
  );
});

// ---------------------------------------------------------------------------
// every state's snapshot can be drawn under Rule of One
// ---------------------------------------------------------------------------
test("every state's snapshot passes Rule of One with its badge and at most three labels", () => {
  const states: GuidanceState[] = ["ALIGNING", "CONFIRMED", "PAUSED_LOW_CONFIDENCE", "RECOVERING"];
  for (const state of states) {
    const snapshot: GuidanceSnapshot = {
      state,
      badge: BADGES[state],
      guidanceVisible: state !== "PAUSED_LOW_CONFIDENCE",
      nailDotAllowed: state === "CONFIRMED",
      outlineVisible: state !== "PAUSED_LOW_CONFIDENCE",
      message: "one line",
      requiresReconfirm: false,
      resumeTo: "ALIGNING",
    };
    const surface: GuidanceSurface = { badges: [snapshot.badge], labels: ["one line", "145 cm"] };
    assert.equal(validateRuleOfOne(surface, snapshot).ok, true, state);
  }
});

test("the paused snapshot is drawn with its badge, nothing else drawn, and passes Rule of One", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.95);
  step(machine, 100, 0.95, { pinch: true });
  const snap = step(machine, 200, 0.2);
  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(snap.guidanceVisible, false);
  assert.equal(snap.outlineVisible, false);
  assert.equal(snap.nailDotAllowed, false);

  const surface: GuidanceSurface = { badges: [snap.badge], labels: [snap.message], aligned: false };
  assert.deepEqual(validateRuleOfOne(surface, snap), { ok: true, violations: [] });
});

// ---------------------------------------------------------------------------
// property check: a compliant HUD stays compliant through a noisy walk
// ---------------------------------------------------------------------------
test("2,000-step random walk: a Rule-of-One-safe HUD never reports a violation", () => {
  const machine = new SafeGuidanceMachine();
  let seed = 0x0e7e1e0e1;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const pool = ["50 × 70 cm", "145 cm", "8 cm gap", "Size", "Align", "Lock", "A4", "60 × 90"];
  let now = 0;

  for (let i = 0; i < 2_000; i += 1) {
    now += 50 + Math.floor(next() * 200);
    const snap = machine.update({
      nowMs: now,
      confidence: next(),
      surfaceFound: next() > 0.1,
      pinch: next() > 0.8,
      unlock: next() > 0.97,
    });

    const aligned = next() > 0.6;
    const labels: string[] = [];
    if (!aligned) {
      const count = Math.floor(next() * 3); // 0..2 extra labels beside the message
      for (let k = 0; k < count; k += 1) {
        const label = pool[Math.floor(next() * pool.length)];
        if (label !== snap.badge) labels.push(label);
      }
    }
    const surface: GuidanceSurface = {
      badges: [snap.badge],
      labels: aligned ? [] : [snap.message, ...labels],
      toasts: 0,
      dialogs: 0,
      aligned,
    };
    const result = validateRuleOfOne(surface, snap);
    assert.deepEqual(result, { ok: true, violations: [] }, `frame ${i} in ${snap.state}`);
  }
});
