/**
 * Eye Level — Lens Studio adapter: SDK-agnostic ports and types.
 *
 * Nothing here imports Lens Studio. The same interfaces are fed by:
 *   - the Lens Studio component scaffold (../lens-studio/SafeGuidanceController.ts),
 *   - the Node tests (../../tests/lens_studio_adapter.test.ts), and
 *   - a future preview harness.
 *
 * Units follow the design pack: lengths in centimetres, time in milliseconds
 * (Lens Studio's getTime() returns seconds — multiply by 1000).
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** One wall hit-test result from the World Query Module (or the preview stand-in). */
export interface WallHit {
  /** Hit point on the wall, in world space. */
  position: Vec3;
  /** Outward surface normal at the hit point (should be unit length; normalised on use). */
  normal: Vec3;
  /**
   * Optional surface class reported by the SDK (e.g. "Wall"). The classification
   * API is Experimental and may be unavailable — nothing in the adapter requires it.
   */
  surfaceType?: string;
}

/** The HUD slices the controller writes to. Order = visual layer order. */
export interface RenderModel {
  /** Rule of One: exactly one badge, always the snapshot's badge. */
  badge: string;
  /** The snapshot's one-line message, or null when the lens is silent. */
  message: string | null;
  /** Outline quads for the selected preset (A4 · 50×70 · 60×90). */
  outlineVisible: boolean;
  /** The 145 cm eye-level rail follows the outline. */
  railVisible: boolean;
  /** True only in CONFIRMED — never while paused, never during recovery. */
  nailDotVisible: boolean;
  /** Extra text labels the caller asked for (drawn only while not aligned). */
  labels: ReadonlyArray<string>;
  /** True once alignment is complete: the lens shows one badge and nothing else. */
  aligned: boolean;
}
