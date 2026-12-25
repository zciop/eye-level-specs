/**
 * Eye Level — Safe Guidance regression tests for the winning-pack behaviours:
 *
 *   - tracking becomes untrustworthy → "Tracking paused" on that very frame,
 *     with the outline and the nail dot gone;
 *   - tracking returns → "Re-aligning" → "0.0°", and the lens NEVER re-locks
 *     by itself: one fresh pinch is required every time.
 *
 * These complement (and do not replace) the 28 tests in safe_guidance.test.ts.
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_CONFIG,
  SafeGuidanceMachine,
  type GuidanceSnapshot,
  type TransitionReason,
} from "../src/safe_guidance.ts";

type StepOptions = { surfaceFound?: boolean; pinch?: boolean; unlock?: boolean };

function step(
  machine: SafeGuidanceMachine,
  nowMs: number,
  confidence: number,
  options: StepOptions = {},
): GuidanceSnapshot {
  return machine.update({
    nowMs,
    confidence,
    surfaceFound: options.surfaceFound ?? true,
    pinch: options.pinch,
    unlock: options.unlock,
  });
}

/** Drive a machine into CONFIRMED: last sample at t = 100 ms, confidence 0.95. */
function confirmedMachine(): SafeGuidanceMachine {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.95);
  const snap = step(machine, 100, 0.95, { pinch: true });
  assert.equal(snap.state, "CONFIRMED");
  return machine;
}

/** From CONFIRMED: pause → recover → ALIGNING (requiresReconfirm = true). Last sample at t = 700 ms. */
function recoveredAfterPause(): SafeGuidanceMachine {
  const machine = confirmedMachine();
  step(machine, 200, 0.3); // PAUSED, resumeTo CONFIRMED
  step(machine, 300, 0.9); // RECOVERING (hold not started)
  step(machine, 330, 0.9); // hold starts at 330
  const snap = step(machine, 730, 0.9); // +400 ms → ALIGNING
  assert.equal(snap.state, "ALIGNING");
  assert.equal(snap.requiresReconfirm, true);
  return machine;
}

// ---------------------------------------------------------------------------
// ① immediate pause — one bad frame is enough
// ---------------------------------------------------------------------------
test("the very first untrustworthy frame pauses guidance — nothing is drawn after it", () => {
  const machine = confirmedMachine(); // last good sample at 100 ms
  const snap = step(machine, 101, DEFAULT_CONFIG.pauseBelow - 0.001); // 0.549, 1 ms later

  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(snap.badge, "Tracking paused");
  assert.equal(snap.guidanceVisible, false);
  assert.equal(snap.outlineVisible, false);
  assert.equal(snap.nailDotAllowed, false);
  assert.equal(snap.requiresReconfirm, true);
  assert.equal(snap.resumeTo, "CONFIRMED");
  assert.deepEqual(machine.history.at(-1), {
    from: "CONFIRMED",
    to: "PAUSED_LOW_CONFIDENCE",
    reason: "confidence_below_pause",
    atMs: 101,
  });
});

test("in CONFIRMED the pause boundary is inclusive-keep: 0.55 keeps, 0.549 pauses", () => {
  const machine = confirmedMachine();
  assert.equal(step(machine, 120, DEFAULT_CONFIG.pauseBelow).state, "CONFIRMED");
  assert.equal(step(machine, 140, DEFAULT_CONFIG.pauseBelow).nailDotAllowed, true);
  const paused = step(machine, 160, DEFAULT_CONFIG.pauseBelow - 0.001);
  assert.equal(paused.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(paused.nailDotAllowed, false);
});

test("losing the wall surface in CONFIRMED pauses on that frame even at confidence 1.0", () => {
  const machine = confirmedMachine();
  const snap = step(machine, 101, 1, { surfaceFound: false });

  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(snap.outlineVisible, false);
  assert.equal(snap.nailDotAllowed, false);
  assert.equal(snap.requiresReconfirm, true);
  assert.equal(snap.resumeTo, "CONFIRMED");
  assert.equal(machine.history.at(-1)?.reason, "surface_lost");
  assert.equal(machine.history.at(-1)?.atMs, 101);
});

test("a pinch on an untrustworthy frame can never keep or create a lock", () => {
  const machine = confirmedMachine();
  // confidence below pauseBelow, pinch on the same frame
  const paused = step(machine, 101, 0.3, { pinch: true });
  assert.equal(paused.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(paused.nailDotAllowed, false);
  // surface lost, pinch on the same frame
  const lost = step(machine, 102, 1, { surfaceFound: false, pinch: true });
  assert.equal(lost.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(lost.nailDotAllowed, false);
});

// ---------------------------------------------------------------------------
// ② recovery never re-locks by itself — a fresh pinch every time
// ---------------------------------------------------------------------------
test("after recovery it stays unlocked for 30 s of perfect tracking (no auto re-lock)", () => {
  const machine = recoveredAfterPause();
  const historyAtRecovery = machine.history.length;

  for (let i = 1; i <= 600; i += 1) {
    const snap = step(machine, 730 + i * 50, 0.99); // 30 s at 20 Hz, no pinch
    assert.equal(snap.state, "ALIGNING", `frame ${i}`);
    assert.equal(snap.nailDotAllowed, false, `frame ${i}`);
    assert.equal(snap.requiresReconfirm, true, `frame ${i}`);
    assert.equal(snap.badge, "0.0°");
  }
  assert.equal(machine.history.length, historyAtRecovery); // no hidden transition
  assert.equal(machine.history.at(-1)?.reason, "recovered");
});

test("a pinch during PAUSED, on the PAUSED→RECOVERING frame, and during RECOVERING is ignored", () => {
  const machine = confirmedMachine();

  // paused: pinch ignored (stays paused)
  let snap = step(machine, 200, 0.3, { pinch: true });
  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");

  // the frame that resumes tracking: pinch ignored (goes to RECOVERING, not CONFIRMED)
  snap = step(machine, 300, 0.9, { pinch: true });
  assert.equal(snap.state, "RECOVERING");
  assert.equal(snap.nailDotAllowed, false);

  // mid-recovery: pinch ignored
  snap = step(machine, 330, 0.95, { pinch: true }); // hold starts at 330 despite the pinch
  assert.equal(snap.state, "RECOVERING");
  assert.equal(snap.nailDotAllowed, false);

  // recovery completes on a pinch frame: still no lock — the pinch was spent on RECOVERING
  snap = step(machine, 730, 0.95, { pinch: true });
  assert.equal(snap.state, "ALIGNING");
  assert.equal(snap.nailDotAllowed, false);
  assert.equal(snap.requiresReconfirm, true);

  // the next pinch (a fresh one, in ALIGNING, at ≥ confirmAt) locks
  snap = step(machine, 746, 0.95, { pinch: true });
  assert.equal(snap.state, "CONFIRMED");
  assert.equal(snap.requiresReconfirm, false);
  assert.equal(snap.nailDotAllowed, true);
});

test("the fresh pinch still needs confirmAt — 0.84 does not lock after recovery", () => {
  const machine = recoveredAfterPause();
  let snap = step(machine, 800, 0.84, { pinch: true });
  assert.equal(snap.state, "ALIGNING");
  assert.equal(snap.nailDotAllowed, false);
  assert.equal(snap.requiresReconfirm, true);

  snap = step(machine, 816, 0.84, { pinch: true });
  assert.equal(snap.state, "ALIGNING");

  snap = step(machine, 832, DEFAULT_CONFIG.confirmAt, { pinch: true });
  assert.equal(snap.state, "CONFIRMED");
  assert.equal(snap.requiresReconfirm, false);
  assert.equal(snap.nailDotAllowed, true);
});

test("every interruption cycle demands its own fresh pinch (3 cycles in a row)", () => {
  const machine = new SafeGuidanceMachine();
  let now = 0;

  for (let cycle = 0; cycle < 3; cycle += 1) {
    // fresh pinch locks
    let snap = step(machine, now, 0.95, { pinch: true });
    assert.equal(snap.state, "CONFIRMED", `cycle ${cycle}: pinch locks`);
    assert.equal(snap.requiresReconfirm, false);
    now += 50;

    // tracking slips: paused on that frame
    snap = step(machine, now, 0.3);
    assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE", `cycle ${cycle}: pause`);
    assert.equal(snap.nailDotAllowed, false);
    assert.equal(snap.requiresReconfirm, true);
    now += 50;

    // tracking returns: Re-aligning
    snap = step(machine, now, 0.9);
    assert.equal(snap.state, "RECOVERING", `cycle ${cycle}: recovering`);
    assert.equal(snap.badge, "Re-aligning");
    now += 50;

    // settle: 400 ms at ≥ confirmAt → back to ALIGNING, still not locked
    snap = step(machine, now, 0.9); // hold starts
    now += DEFAULT_CONFIG.settleMs;
    snap = step(machine, now, 0.9);
    assert.equal(snap.state, "ALIGNING", `cycle ${cycle}: recovered`);
    assert.equal(snap.nailDotAllowed, false);
    assert.equal(snap.requiresReconfirm, true);
    now += 50;

    // 20 perfect frames with no pinch: never locks on its own
    for (let i = 0; i < 20; i += 1) {
      snap = step(machine, now, 0.99);
      assert.equal(snap.state, "ALIGNING", `cycle ${cycle}: frame ${i} stays unlocked`);
      now += 50;
    }
  }

  const reasons: TransitionReason[] = machine.history.map((entry) => entry.reason);
  const perCycle: TransitionReason[] = ["pinch_confirmed", "confidence_below_pause", "tracking_restored", "recovered"];
  assert.deepEqual(reasons, [...perCycle, ...perCycle, ...perCycle]);
});

test("surface loss during RECOVERING pauses again and keeps the re-confirm requirement", () => {
  const machine = confirmedMachine();
  step(machine, 200, 0.3); // PAUSED (resumeTo CONFIRMED)
  step(machine, 300, 0.9); // RECOVERING
  const snap = step(machine, 350, 1, { surfaceFound: false });

  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(snap.nailDotAllowed, false);
  assert.equal(snap.outlineVisible, false);
  assert.equal(snap.requiresReconfirm, true);
  assert.equal(snap.resumeTo, "CONFIRMED");
  assert.equal(machine.history.at(-1)?.reason, "surface_lost");
});

test("unlock after a recovered placement returns to a clean ALIGNING (no re-confirm flag)", () => {
  const machine = recoveredAfterPause();
  const lock = step(machine, 800, 0.95, { pinch: true });
  assert.equal(lock.state, "CONFIRMED");
  const unlocked = step(machine, 850, 0.95, { unlock: true });
  assert.equal(unlocked.state, "ALIGNING");
  assert.equal(unlocked.requiresReconfirm, false);
  assert.equal(unlocked.nailDotAllowed, false);
});

// ---------------------------------------------------------------------------
// ③ adversarial walk: pinch spam cannot break the safety rule
// ---------------------------------------------------------------------------
test("3,000-step walk with pinch spam: an untrustworthy frame always parks in PAUSED", () => {
  const machine = new SafeGuidanceMachine();
  let seed = 0xbadc0de;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  let prevState = machine.currentState;
  let now = 0;

  for (let i = 0; i < 3_000; i += 1) {
    now += 16 + Math.floor(next() * 400); // 16 ms frames up to gaps beyond maxSampleGapMs
    const confidence = next(); // full 0..1 range, deliberately noisy
    const surfaceFound = next() > 0.1;
    const pinch = next() > 0.3; // pinch spam: 70 % of frames
    const unlock = next() > 0.98;

    const snap = machine.update({ nowMs: now, confidence, surfaceFound, pinch, unlock });

    if (!surfaceFound || confidence < DEFAULT_CONFIG.pauseBelow) {
      // any untrustworthy input ends in PAUSED on that very frame — never CONFIRMED, ALIGNING or RECOVERING
      assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE", `frame ${i}`);
      assert.equal(snap.nailDotAllowed, false);
      assert.equal(snap.outlineVisible, false);
      assert.equal(snap.guidanceVisible, false);
      assert.equal(snap.badge, "Tracking paused");
    }

    if (snap.nailDotAllowed) {
      // the nail dot is only ever on in CONFIRMED, on a trustworthy frame
      assert.equal(snap.state, "CONFIRMED");
      assert.ok(surfaceFound && confidence >= DEFAULT_CONFIG.pauseBelow);
      // and a frame in CONFIRMED is either carried over or a fresh pinch in ALIGNING at ≥ confirmAt
      if (prevState !== "CONFIRMED") {
        assert.equal(prevState, "ALIGNING");
        assert.equal(pinch, true);
        assert.ok(confidence >= DEFAULT_CONFIG.confirmAt);
      }
    } else {
      assert.notEqual(snap.state, "CONFIRMED");
    }

    // a paused frame is never followed directly by CONFIRMED
    if (prevState === "PAUSED_LOW_CONFIDENCE") {
      assert.notEqual(snap.state, "CONFIRMED");
    }

    prevState = snap.state;
  }
});
