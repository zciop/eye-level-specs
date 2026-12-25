import test from "node:test";
import assert from "node:assert/strict";

import {
  ALLOWED_TRANSITIONS,
  BADGES,
  DEFAULT_CONFIG,
  HISTORY_LIMIT,
  SafeGuidanceMachine,
  createSafeGuidance,
  type GuidanceSnapshot,
  type GuidanceState,
  type TrackingSample,
} from "../src/safe_guidance.ts";

type StepOptions = { surfaceFound?: boolean; pinch?: boolean; unlock?: boolean };

function step(
  machine: SafeGuidanceMachine,
  nowMs: number,
  confidence: number,
  options: StepOptions = {},
): GuidanceSnapshot {
  const sample: TrackingSample = {
    nowMs,
    confidence,
    surfaceFound: options.surfaceFound ?? true,
    pinch: options.pinch,
    unlock: options.unlock,
  };
  return machine.update(sample);
}

/** Drive a machine into CONFIRMED at time 0 with high confidence. */
function confirmedMachine(): SafeGuidanceMachine {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.95);
  const snap = step(machine, 100, 0.95, { pinch: true });
  assert.equal(snap.state, "CONFIRMED");
  return machine;
}

// ---------------------------------------------------------------------------
// initial state + Rule of One
// ---------------------------------------------------------------------------
test("starts in ALIGNING with a single badge and no nail dot", () => {
  const machine = new SafeGuidanceMachine();
  const snap = machine.snapshot();
  assert.equal(snap.state, "ALIGNING");
  assert.equal(snap.badge, "0.0°");
  assert.equal(snap.guidanceVisible, true);
  assert.equal(snap.outlineVisible, true);
  assert.equal(snap.nailDotAllowed, false);
  assert.equal(snap.requiresReconfirm, false);
  assert.equal(snap.resumeTo, "ALIGNING");
  assert.equal(snap.message, "Look at a flat wall");
});

test("Rule of One: every state defines exactly one non-empty badge", () => {
  const states: GuidanceState[] = ["ALIGNING", "CONFIRMED", "PAUSED_LOW_CONFIDENCE", "RECOVERING"];
  const badges = states.map((s) => BADGES[s]);
  assert.equal(new Set(badges).size, 4);
  for (const badge of badges) {
    assert.equal(typeof badge, "string");
    assert.ok(badge.length > 0);
  }
});

test("snapshot returns a fresh object the caller cannot use to mutate state", () => {
  const machine = new SafeGuidanceMachine();
  const snap = machine.snapshot();
  snap.state = "CONFIRMED";
  snap.nailDotAllowed = true;
  assert.equal(machine.currentState, "ALIGNING");
  assert.equal(machine.snapshot().nailDotAllowed, false);
  assert.notEqual(machine.snapshot(), machine.snapshot());
});

// ---------------------------------------------------------------------------
// ALIGNING -> CONFIRMED
// ---------------------------------------------------------------------------
test("stable high confidence alone never locks — no auto-confirm", () => {
  const machine = new SafeGuidanceMachine();
  let snap = machine.snapshot();
  for (let i = 0; i < 30; i += 1) {
    snap = step(machine, i * 100, 0.99);
    assert.equal(snap.state, "ALIGNING");
    assert.equal(snap.nailDotAllowed, false);
  }
});

test("pinch at or above confirmAt locks the placement (CONFIRMED)", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.95);
  const snap = step(machine, 100, 0.85, { pinch: true }); // boundary: exactly confirmAt
  assert.equal(snap.state, "CONFIRMED");
  assert.equal(snap.badge, "LOCKED");
  assert.equal(snap.nailDotAllowed, true);
  assert.equal(snap.requiresReconfirm, false);
  assert.equal(snap.message, "Locked — hang the frame with both hands");
});

test("pinch below confirmAt does not lock", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.8);
  const snap = step(machine, 100, 0.84, { pinch: true });
  assert.equal(snap.state, "ALIGNING");
  assert.equal(snap.nailDotAllowed, false);
});

test("pinch with no surface found does not lock", () => {
  const machine = new SafeGuidanceMachine();
  const snap = step(machine, 0, 0.99, { surfaceFound: false, pinch: true });
  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(snap.nailDotAllowed, false);
});

// ---------------------------------------------------------------------------
// Safe Guidance: stop guidance when tracking is not trustworthy
// ---------------------------------------------------------------------------
test("confidence drop in CONFIRMED pauses guidance and revokes the nail dot", () => {
  const machine = confirmedMachine();
  const snap = step(machine, 200, 0.4);
  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(snap.badge, "Tracking paused");
  assert.equal(snap.guidanceVisible, false);
  assert.equal(snap.outlineVisible, false);
  assert.equal(snap.nailDotAllowed, false);
  assert.equal(snap.requiresReconfirm, true);
  assert.equal(snap.resumeTo, "CONFIRMED");
  assert.equal(snap.message, "Hold still or look back at the wall");

  const last = machine.history.at(-1);
  assert.deepEqual(last, {
    from: "CONFIRMED",
    to: "PAUSED_LOW_CONFIDENCE",
    reason: "confidence_below_pause",
    atMs: 200,
  });
});

test("pause boundary: confidence equal to pauseBelow keeps guidance, just below pauses", () => {
  const keep = new SafeGuidanceMachine();
  assert.equal(step(keep, 0, DEFAULT_CONFIG.pauseBelow).state, "ALIGNING");

  const pause = new SafeGuidanceMachine();
  const snap = step(pause, 0, DEFAULT_CONFIG.pauseBelow - 0.001);
  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
});

test("losing the wall surface pauses guidance even at full confidence", () => {
  const machine = new SafeGuidanceMachine();
  const snap = step(machine, 0, 1, { surfaceFound: false });
  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(machine.history.at(-1)?.reason, "surface_lost");
  assert.equal(snap.guidanceVisible, false);
});

test("pinch is ignored while paused", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.2);
  const snap = step(machine, 100, 0.3, { pinch: true });
  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(snap.nailDotAllowed, false);
});

// ---------------------------------------------------------------------------
// hysteresis + RECOVERING
// ---------------------------------------------------------------------------
test("hysteresis: confidence between pauseBelow and resumeAt does not resume guidance", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.3);
  let snap = step(machine, 100, 0.6);
  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
  snap = step(machine, 200, 0.69);
  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
  snap = step(machine, 300, DEFAULT_CONFIG.resumeAt); // boundary: exactly resumeAt
  assert.equal(snap.state, "RECOVERING");
  assert.equal(snap.badge, "Re-aligning");
  assert.equal(snap.guidanceVisible, true);
  assert.equal(snap.nailDotAllowed, false);
});

test("RECOVERING returns to ALIGNING only after settleMs at confirmAt or above", () => {
  const machine = confirmedMachine();
  step(machine, 200, 0.3); // paused (resumeTo CONFIRMED)
  let snap = step(machine, 300, 0.8); // >= resumeAt -> RECOVERING
  assert.equal(snap.state, "RECOVERING");

  snap = step(machine, 400, 0.9); // hold starts at 400
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 600, 0.9); // +200ms -> not yet
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 799, 0.9); // +399ms -> not yet
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 800, 0.9); // +400ms -> ALIGNING
  assert.equal(snap.state, "ALIGNING");
  assert.equal(snap.badge, "0.0°");
  assert.equal(snap.nailDotAllowed, false);
  assert.equal(snap.requiresReconfirm, true); // a CONFIRMED placement was interrupted
  assert.equal(snap.resumeTo, "ALIGNING");
  assert.equal(machine.history.at(-1)?.reason, "recovered");
});

test("recovery without a prior lock does not require re-confirmation", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.2); // ALIGNING -> PAUSED (resumeTo ALIGNING)
  step(machine, 100, 0.9); // RECOVERING
  step(machine, 200, 0.9); // hold starts
  const snap = step(machine, 600, 0.9); // +400ms
  assert.equal(snap.state, "ALIGNING");
  assert.equal(snap.requiresReconfirm, false);
});

test("recovery hold timer restarts when confidence dips below confirmAt", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.2);
  step(machine, 100, 0.9); // RECOVERING; hold start 100
  step(machine, 300, 0.9); // +200
  let snap = step(machine, 400, 0.8); // >= resumeAt but < confirmAt -> timer reset
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 500, 0.9); // hold restarts at 500
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 850, 0.9); // +350 -> still recovering
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 900, 0.9); // +400 -> recovered
  assert.equal(snap.state, "ALIGNING");
});

test("RECOVERING falls back to PAUSED if confidence drops below pauseBelow", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.9, { pinch: true }); // CONFIRMED directly from ALIGNING
  step(machine, 100, 0.3); // PAUSED (resumeTo CONFIRMED)
  step(machine, 200, 0.9); // RECOVERING
  const snap = step(machine, 300, 0.5); // < pauseBelow
  assert.equal(snap.state, "PAUSED_LOW_CONFIDENCE");
  assert.equal(snap.nailDotAllowed, false);
  assert.equal(snap.requiresReconfirm, true);
  assert.equal(snap.resumeTo, "CONFIRMED");
});

test("pinch is ignored during RECOVERING — recovery never auto-locks", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.9, { pinch: true }); // CONFIRMED
  step(machine, 100, 0.3); // PAUSED
  step(machine, 200, 0.9); // RECOVERING
  let snap = step(machine, 300, 0.95, { pinch: true });
  assert.equal(snap.state, "RECOVERING");
  assert.equal(snap.nailDotAllowed, false);
  snap = step(machine, 400, 0.95); // hold started at 300
  snap = step(machine, 650, 0.95); // +350ms -> still recovering
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 700, 0.95); // +400ms -> recovered -> ALIGNING
  assert.equal(snap.state, "ALIGNING");
  assert.equal(snap.requiresReconfirm, true);

  // A fresh pinch in ALIGNING re-locks and clears requiresReconfirm.
  snap = step(machine, 750, 0.95, { pinch: true });
  assert.equal(snap.state, "CONFIRMED");
  assert.equal(snap.requiresReconfirm, false);
  assert.equal(snap.nailDotAllowed, true);
});

test("a long gap between samples resets the recovery hold timer", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.2); // PAUSED
  step(machine, 100, 0.9); // RECOVERING, hold start 100 (lastSample 100)
  let snap = step(machine, 1000, 0.9); // gap 900 > maxSampleGapMs -> hold restarts at 1000
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 1300, 0.9); // +300 -> still recovering
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 1400, 0.9); // +400 -> recovered
  assert.equal(snap.state, "ALIGNING");
});

test("a backwards clock jump resets the recovery hold timer instead of completing early", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 1000, 0.2);
  step(machine, 1100, 0.9); // RECOVERING, hold start 1100
  let snap = step(machine, 1200, 0.9); // hold from 1100 (elapsed 100)
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 500, 0.9); // clock jumped backwards -> hold resets at 500
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 899, 0.9);
  assert.equal(snap.state, "RECOVERING");
  snap = step(machine, 900, 0.9); // +400 from 500
  assert.equal(snap.state, "ALIGNING");
});

// ---------------------------------------------------------------------------
// unlock + reset
// ---------------------------------------------------------------------------
test("unlock from CONFIRMED returns to ALIGNING and clears re-confirm flag", () => {
  const machine = confirmedMachine();
  const snap = step(machine, 200, 0.95, { unlock: true });
  assert.equal(snap.state, "ALIGNING");
  assert.equal(snap.nailDotAllowed, false);
  assert.equal(snap.requiresReconfirm, false);
  assert.equal(machine.history.at(-1)?.reason, "unlock");
});

test("unlock is ignored in PAUSED and RECOVERING", () => {
  const machine = new SafeGuidanceMachine();
  step(machine, 0, 0.2);
  assert.equal(step(machine, 100, 0.2, { unlock: true }).state, "PAUSED_LOW_CONFIDENCE");
  step(machine, 200, 0.9); // RECOVERING
  assert.equal(step(machine, 300, 0.9, { unlock: true }).state, "RECOVERING");
});

test("reset returns the machine to a clean initial state", () => {
  const machine = confirmedMachine();
  step(machine, 200, 0.3);
  step(machine, 300, 0.9);
  machine.reset();
  assert.equal(machine.currentState, "ALIGNING");
  assert.equal(machine.requiresReconfirm, false);
  assert.equal(machine.history.length, 0);
  assert.deepEqual(machine.snapshot(), new SafeGuidanceMachine().snapshot());
});

// ---------------------------------------------------------------------------
// input hygiene + configuration
// ---------------------------------------------------------------------------
test("invalid confidence values are clamped safely", () => {
  const nan = new SafeGuidanceMachine();
  assert.equal(step(nan, 0, Number.NaN).state, "PAUSED_LOW_CONFIDENCE");

  const high = new SafeGuidanceMachine();
  assert.equal(step(high, 0, 5, { pinch: true }).state, "CONFIRMED"); // clamped to 1

  const low = new SafeGuidanceMachine();
  assert.equal(step(low, 0, -2).state, "PAUSED_LOW_CONFIDENCE"); // clamped to 0
});

test("configuration validation rejects unsafe thresholds", () => {
  assert.throws(() => new SafeGuidanceMachine({ pauseBelow: 0.8, resumeAt: 0.7 }), RangeError);
  assert.throws(() => new SafeGuidanceMachine({ resumeAt: 0.9, confirmAt: 0.85 }), RangeError);
  assert.throws(() => new SafeGuidanceMachine({ confirmAt: 1.2 }), RangeError);
  assert.throws(() => new SafeGuidanceMachine({ settleMs: -1 }), RangeError);
  assert.throws(() => new SafeGuidanceMachine({ maxSampleGapMs: 0 }), RangeError);
});

test("partial config merges with defaults and is exposed read-only", () => {
  const machine = createSafeGuidance({ confirmAt: 0.9, settleMs: 200 });
  assert.equal(machine.settings.confirmAt, 0.9);
  assert.equal(machine.settings.pauseBelow, DEFAULT_CONFIG.pauseBelow);
  assert.equal(machine.settings.settleMs, 200);

  // 0.88 used to be enough for the default config, but not for this one.
  step(machine, 0, 0.88);
  assert.equal(step(machine, 100, 0.88, { pinch: true }).state, "ALIGNING");
});

test("transition table matches the documented state machine", () => {
  assert.deepEqual(ALLOWED_TRANSITIONS, {
    ALIGNING: ["CONFIRMED", "PAUSED_LOW_CONFIDENCE"],
    CONFIRMED: ["ALIGNING", "PAUSED_LOW_CONFIDENCE"],
    PAUSED_LOW_CONFIDENCE: ["RECOVERING"],
    RECOVERING: ["ALIGNING", "PAUSED_LOW_CONFIDENCE"],
  });
});

test("history keeps only the most recent HISTORY_LIMIT transitions", () => {
  const machine = new SafeGuidanceMachine();
  let now = 0;
  for (let cycle = 0; cycle < HISTORY_LIMIT; cycle += 1) {
    step(machine, now, 0.1); // ALIGNING -> PAUSED
    now += 100;
    step(machine, now, 0.9); // PAUSED -> RECOVERING
    now += 100;
    step(machine, now, 0.9); // hold start
    now += DEFAULT_CONFIG.settleMs;
    step(machine, now, 0.9); // RECOVERING -> ALIGNING
    now += 100;
  }
  assert.ok(machine.history.length <= HISTORY_LIMIT);
  assert.equal(machine.history.length, HISTORY_LIMIT);
  for (let i = 1; i < machine.history.length; i += 1) {
    assert.ok(machine.history[i].atMs >= machine.history[i - 1].atMs);
  }
});

// ---------------------------------------------------------------------------
// property test: a long deterministic random walk never breaks the invariants
// ---------------------------------------------------------------------------
test("20,000-step random walk keeps every Safe Guidance invariant", () => {
  const machine = new SafeGuidanceMachine();
  let seed = 0x5eed1234;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  const states: GuidanceState[] = ["ALIGNING", "CONFIRMED", "PAUSED_LOW_CONFIDENCE", "RECOVERING"];
  let prevState: GuidanceState = "ALIGNING";
  let now = 0;

  for (let i = 0; i < 20_000; i += 1) {
    now += 50 + Math.floor(next() * 300); // sometimes larger than maxSampleGapMs
    const confidence = next(); // full range, deliberately noisy
    const surfaceFound = next() > 0.08;
    const pinch = next() > 0.85;
    const unlock = next() > 0.97;

    const beforeLength = machine.history.length;
    const snap = machine.update({ nowMs: now, confidence, surfaceFound, pinch, unlock });

    // structural invariants
    assert.ok(states.includes(snap.state));
    assert.equal(snap.badge, BADGES[snap.state]);
    assert.equal(snap.nailDotAllowed, snap.state === "CONFIRMED");
    assert.equal(snap.guidanceVisible, snap.state !== "PAUSED_LOW_CONFIDENCE");
    assert.equal(snap.outlineVisible, snap.guidanceVisible);
    assert.ok(snap.message.length > 0);

    // transitions are allowed, and each recorded transition matches a real change
    if (snap.state !== prevState) {
      assert.ok(machine.history.length === beforeLength + 1 || machine.history.length === HISTORY_LIMIT);
      const entry = machine.history.at(-1);
      assert.ok(entry);
      assert.equal(entry.from, prevState);
      assert.equal(entry.to, snap.state);
      assert.ok(ALLOWED_TRANSITIONS[prevState].includes(snap.state));

      if (snap.state === "CONFIRMED") {
        // only a pinch at confirmAt or above with the surface present may lock
        assert.equal(prevState, "ALIGNING");
        assert.equal(pinch, true);
        assert.equal(surfaceFound, true);
        assert.ok(confidence >= machine.settings.confirmAt);
      }
      if (prevState === "CONFIRMED" && snap.state === "PAUSED_LOW_CONFIDENCE") {
        assert.equal(snap.requiresReconfirm, true);
      }
      if (snap.state === "PAUSED_LOW_CONFIDENCE") {
        assert.equal(snap.nailDotAllowed, false);
        assert.equal(snap.guidanceVisible, false);
      }
    }

    // untrustworthy input can never leave guidance visible or the nail dot on
    if (!surfaceFound || confidence < machine.settings.pauseBelow || Number.isNaN(confidence)) {
      assert.notEqual(snap.state, "CONFIRMED");
      assert.equal(snap.nailDotAllowed, false);
      assert.equal(snap.guidanceVisible, false);
    }

    prevState = snap.state;
  }
});
