/**
 * Eye Level — Lens Studio adapter: the guidance driver.
 *
 * The driver is the thin layer between the tracking input (World Query hits,
 * pinch, the preview debug toggle) and the Safe Guidance state machine:
 *
 *   tracking input ──▶ estimateConfidence() ──▶ SafeGuidanceMachine.update()
 *        ──▶ GuidanceSnapshot ──▶ RenderModel (badge · outline · rail · nail dot)
 *        ──▶ validateRuleOfOne() on the surface that will actually be drawn
 *
 * It contains no Lens Studio imports and no platform globals, so the exact same
 * file runs in Node's test runner and is copied into Assets/Scripts/ of the Lens
 * Studio project (see ../README.md for the copy map and import rewrites).
 */

import {
  SafeGuidanceMachine,
  validateRuleOfOne,
  type GuidanceSnapshot,
  type GuidanceSurface,
  type RuleOfOneResult,
  type SafeGuidanceConfig,
} from "../../src/safe_guidance.ts";
import {
  DEBUG_DROP_CONFIDENCE,
  DEFAULT_SURFACE_UPRIGHT_MIN,
  DEFAULT_UP,
  CONFIDENCE_WEIGHTS,
  estimateConfidence,
  type ConfidenceInput,
} from "./confidence.ts";
import type { RenderModel, Vec3, WallHit } from "./types.ts";

export type { RenderModel, Vec3, WallHit } from "./types.ts";

export interface GuidanceDriverOptions {
  /** Optional state-machine config override. Leave empty to keep the 0.55 / 0.70 / 0.85 / 400 / 500 defaults. */
  config?: Partial<SafeGuidanceConfig>;
  /** World up for the wall test (defaults to Y-up). */
  up?: Vec3;
  /** Heuristic weights — tunable in preview. */
  weights?: { recency: number; upright: number };
  /** A hit older than this is surface lost. Defaults to the machine's maxSampleGapMs (500 ms). */
  maxSampleAgeMs?: number;
  /** Minimum perpendicularity of the normal to up for a wall. Default 0.5 (within 30° of horizontal). */
  surfaceUprightMin?: number;
  /** Confidence fed while debugDrop is on. Default 0.40 (< pauseBelow). */
  debugDropConfidence?: number;
  /** Throw on the first frame that breaks Rule of One. Default false (the violation is reported instead). */
  strictRuleOfOne?: boolean;
}

/** One tracked frame, as the controller observes it. */
export interface TrackingInput {
  /** Monotonic time in milliseconds (Lens Studio: getTime() * 1000). */
  nowMs: number;
  /** Latest wall hit, or null when the ray did not hit a wall. */
  hit: WallHit | null;
  /** When the latest hit arrived (ms), or -1 when none ever arrived. */
  lastHitAtMs: number;
  /** True on the frame the wearer pinched. */
  pinch?: boolean;
  /** True when the wearer unlocks / restarts placement. */
  unlock?: boolean;
  /** Preview stand-in: scripted tracking drop (forces confidence 0.40 and no surface). */
  debugDrop?: boolean;
  /** Extra labels the HUD draws while mixing (e.g. "50 × 70 cm", "145 cm"). Dropped when aligned. */
  labels?: ReadonlyArray<string>;
  /** True once alignment is complete: labels fade, the lens goes quiet. */
  aligned?: boolean;
  /** Draw the snapshot's one-line message. Defaults to true while not aligned. */
  showMessage?: boolean;
}

/** Everything a HUD/controller needs for one frame. */
export interface HudFrame {
  snapshot: GuidanceSnapshot;
  /** Confidence value fed to the state machine this frame (heuristic, not an SDK value). */
  confidence: number;
  /** True when a fresh hit on a wall surface existed this frame. */
  surfaceFound: boolean;
  /** The full text surface drawn this frame (what Rule of One is checked against). */
  surface: GuidanceSurface;
  /** Rule of One verdict for this frame. */
  ruleOfOne: RuleOfOneResult;
  render: RenderModel;
}

export class GuidanceDriver {
  readonly machine: SafeGuidanceMachine;
  private readonly options: GuidanceDriverOptions;

  constructor(options: GuidanceDriverOptions = {}) {
    this.options = options;
    this.machine = new SafeGuidanceMachine(options.config ?? {});
  }

  /** Advance one tracked frame. */
  update(input: TrackingInput): HudFrame {
    const reading = estimateConfidence(this.confidenceInput(input));
    const snapshot = this.machine.update({
      nowMs: input.nowMs,
      confidence: reading.confidence,
      surfaceFound: reading.surfaceFound,
      pinch: input.pinch === true,
      unlock: input.unlock === true,
    });

    const aligned = input.aligned === true;
    const showMessage = input.showMessage ?? !aligned;
    const extraLabels = aligned ? [] : (input.labels ?? []).slice();
    const message = showMessage ? snapshot.message : null;

    // Rule of One counts every text item except the badge — the one-line message included.
    const surfaceLabels: string[] = [];
    if (message !== null) surfaceLabels.push(message);
    for (const label of extraLabels) surfaceLabels.push(label);

    const surface: GuidanceSurface = {
      badges: [snapshot.badge],
      labels: surfaceLabels,
      toasts: 0,
      dialogs: 0,
      aligned,
    };
    const ruleOfOne = validateRuleOfOne(surface, snapshot);
    if (!ruleOfOne.ok && this.options.strictRuleOfOne === true) {
      throw new Error(`Rule of One violated on frame at ${input.nowMs} ms: ${ruleOfOne.violations.join(", ")}`);
    }

    const render: RenderModel = {
      badge: snapshot.badge,
      message,
      outlineVisible: snapshot.outlineVisible,
      railVisible: snapshot.outlineVisible,
      nailDotVisible: snapshot.nailDotAllowed,
      labels: extraLabels,
      aligned,
    };

    return {
      snapshot,
      confidence: reading.confidence,
      surfaceFound: reading.surfaceFound,
      surface,
      ruleOfOne,
      render,
    };
  }

  /** Back to a clean ALIGNING state, e.g. when the wearer starts a new frame. */
  reset(): void {
    this.machine.reset();
  }

  private confidenceInput(input: TrackingInput): ConfidenceInput {
    return {
      hit: input.hit,
      lastHitAtMs: input.lastHitAtMs,
      nowMs: input.nowMs,
      debugDrop: input.debugDrop === true,
      maxSampleAgeMs: this.options.maxSampleAgeMs ?? this.machine.settings.maxSampleGapMs,
      up: this.options.up ?? DEFAULT_UP,
      weights: this.options.weights ?? CONFIDENCE_WEIGHTS,
      surfaceUprightMin: this.options.surfaceUprightMin ?? DEFAULT_SURFACE_UPRIGHT_MIN,
      debugDropConfidence: this.options.debugDropConfidence ?? DEBUG_DROP_CONFIDENCE,
    };
  }
}

/** Convenience factory, mirroring createSafeGuidance(). */
export function createGuidanceDriver(options: GuidanceDriverOptions = {}): GuidanceDriver {
  return new GuidanceDriver(options);
}
