/**
 * Eye Level — tracking confidence heuristic.
 *
 * IMPORTANT: the World Query Module returns a hit position and a hit normal; it
 * does not document a 0..1 "confidence" field. So confidence is OURS, not an SDK
 * value (see ../README.md, "Unknown SDK constraints"). It is built from three
 * facts the adapter can observe:
 *
 *   1. is there a hit at all            (hit !== null)
 *   2. how fresh is it                  (depth refreshes at roughly 5 Hz)
 *   3. is the surface a vertical wall   (normal perpendicular to world up)
 *
 * The state machine's thresholds (0.55 / 0.70 / 0.85 / 400 ms / 500 ms) are NOT
 * touched here. Only the weights below are heuristic, and they are meant to be
 * tuned in Lens Studio preview.
 */

import type { Vec3, WallHit } from "./types.ts";

/** Starting weights from the design pack §3-4 (a heuristic, not an SDK value). */
export const CONFIDENCE_WEIGHTS = Object.freeze({ recency: 0.35, upright: 0.65 });

/** Confidence fed while the preview "Simulate tracking drop" toggle is on (< pauseBelow 0.55). */
export const DEBUG_DROP_CONFIDENCE = 0.4;

/** World up used by the wall test. Lens Studio's world is Y-up by convention — confirm in the 5.25 editor. */
export const DEFAULT_UP: Vec3 = Object.freeze({ x: 0, y: 1, z: 0 });

/** A surface normal must be at least this perpendicular to up to count as a wall (0.5 ⇒ within 30° of horizontal). */
export const DEFAULT_SURFACE_UPRIGHT_MIN = 0.5;

export interface ConfidenceInput {
  hit: WallHit | null;
  lastHitAtMs: number;
  nowMs: number;
  /** Preview stand-in: force a scripted tracking drop. */
  debugDrop?: boolean;
  /** A hit older than this is treated as surface lost. Defaults to the machine's maxSampleGapMs (500 ms). */
  maxSampleAgeMs?: number;
  up?: Vec3;
  weights?: { recency: number; upright: number };
  surfaceUprightMin?: number;
  debugDropConfidence?: number;
}

export interface ConfidenceReading {
  /** 0..1 value fed to SafeGuidanceMachine.update(). */
  confidence: number;
  /** True only when a fresh hit on a vertical-enough surface exists and debugDrop is off. */
  surfaceFound: boolean;
  /** 1 while the hit is brand new, 0 at maxSampleAgeMs. */
  recency: number;
  /** 1 for a vertical wall (normal ⟂ up), 0 for a floor/ceiling (normal ∥ up). */
  upright: number;
  /** True when a hit exists and is not older than maxSampleAgeMs. */
  fresh: boolean;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function length(v: Vec3): number {
  return Math.sqrt(dot(v, v));
}

/** Returns a unit vector, or null when the input has zero length. */
export function normalize(v: Vec3): Vec3 | null {
  const len = length(v);
  if (!Number.isFinite(len) || len === 0) return null;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/** 1 for a vertical wall, 0 for a floor or ceiling, 0.5 at 45°. */
export function uprightness(normal: Vec3, up: Vec3 = DEFAULT_UP): number {
  const n = normalize(normal);
  const u = normalize(up);
  if (n === null || u === null) return 0;
  return clamp01(1 - Math.abs(dot(n, u)));
}

export function estimateConfidence(input: ConfidenceInput): ConfidenceReading {
  const maxSampleAgeMs = input.maxSampleAgeMs ?? 500;
  const weights = input.weights ?? CONFIDENCE_WEIGHTS;
  const uprightMin = input.surfaceUprightMin ?? DEFAULT_SURFACE_UPRIGHT_MIN;
  const debugDropConfidence = input.debugDropConfidence ?? DEBUG_DROP_CONFIDENCE;

  if (input.debugDrop === true) {
    // Preview stand-in: the reaction is real, the input is scripted.
    return { confidence: debugDropConfidence, surfaceFound: false, recency: 0, upright: 0, fresh: false };
  }
  if (input.hit === null) {
    return { confidence: 0, surfaceFound: false, recency: 0, upright: 0, fresh: false };
  }

  const age = input.nowMs - input.lastHitAtMs;
  const fresh = Number.isFinite(age) && input.lastHitAtMs >= 0 && age >= 0 && age <= maxSampleAgeMs;
  const upright = uprightness(input.hit.normal, input.up ?? DEFAULT_UP);
  if (!fresh) {
    // A hit we cannot date is a hit we cannot trust.
    return { confidence: 0, surfaceFound: false, recency: 0, upright, fresh: false };
  }

  const recency = clamp01(1 - age / maxSampleAgeMs);
  const surfaceFound = upright >= uprightMin;
  const confidence = surfaceFound ? clamp01(weights.recency * recency + weights.upright * upright) : 0;
  return { confidence, surfaceFound, recency, upright, fresh: true };
}
