/**
 * Eye Level — Lens Studio 5.25 ScriptComponent scaffold (SafeGuidanceController).
 *
 * ⚠ STATUS: SCAFFOLD — NOT COMPILED. This file has never been opened by Lens Studio
 * 5.25. The logic it delegates to (guidance_driver.ts → src/safe_guidance.ts) is
 * unit-tested in Node; the glue below is written against the public Lens Studio
 * examples and the design pack (§3-3). In this repository the import on line 29
 * points at ../src/guidance_driver.ts so the file type-checks in place against
 * lens_studio_ambient.d.ts — that is our own ambient sketch, not the real SDK.
 *
 * Target layout after copying into the Lens Studio project:
 *
 *   Assets/Scripts/
 *     SafeGuidance.ts             ← copy of src/safe_guidance.ts (unchanged logic)
 *     guidance_driver.ts          ← copy of lens-studio-adapter/src/guidance_driver.ts
 *     confidence.ts               ← copy of lens-studio-adapter/src/confidence.ts
 *     types.ts                    ← copy of lens-studio-adapter/src/types.ts
 *     SafeGuidanceController.ts   ← this file
 *
 * Once copied there: change this file's import to "./guidance_driver", and drop the
 * ".ts" specifiers in the copied files (./SafeGuidance, ./confidence, ./types).
 * See ../README.md § "Copying into a Lens Studio project".
 *
 * Wiring (to be built in Lens Studio, not done yet):
 *   - World Query Module hit-test callback (~5 Hz, SPECS only) → onWallHit(hit, nowMs)
 *   - Interaction Kit trigger end / the Lock button        → onPinch()
 *   - the Unlock / restart control                          → onUnlock()
 *   - "Simulate tracking drop" SIK toggle (preview only)    → debugDropObject.enabled
 */

import { GuidanceDriver, type HudFrame, type WallHit } from "../src/guidance_driver.ts";

@component
export class SafeGuidanceController extends BaseScriptComponent {
  /** A4 / 50×70 / 60×90 outline quads — 1:1, centimetres. */
  @input frameOutline!: SceneObject[];
  /** The 145 cm eye-level rail (floor → horizontal centre line). */
  @input eyeRail145!: SceneObject;
  /** The single nail dot. Enabled only while the snapshot allows it (CONFIRMED). */
  @input nailDot!: SceneObject;
  /** Rule of One: the one and only status badge (0.0° · LOCKED · Tracking paused · Re-aligning). */
  @input badgeText!: Text;
  /** The snapshot's one-line message. */
  @input messageText!: Text;
  /** Preview stand-in only: when enabled, confidence is forced to 0.40 → Tracking paused. */
  @input debugDropObject!: SceneObject;

  private readonly driver = new GuidanceDriver();
  private lastHit: WallHit | null = null;
  private lastHitAtMs = -1;
  private pinchQueued = false;
  private unlockQueued = false;

  onAwake(): void {
    this.createEvent("UpdateEvent").bind(this.onUpdate.bind(this));
  }

  /** Call from the World Query hit-test callback: the hit, or null when the ray misses the wall. */
  onWallHit(hit: WallHit | null, nowMs: number): void {
    this.lastHit = hit;
    if (hit !== null) this.lastHitAtMs = nowMs;
  }

  /** Call from Interaction Kit trigger end (or the Lock control). */
  onPinch(): void {
    this.pinchQueued = true;
  }

  /** Call from the Unlock / restart control. */
  onUnlock(): void {
    this.unlockQueued = true;
  }

  private onUpdate(): void {
    const nowMs = getTime() * 1000; // Lens Studio getTime() is seconds
    const debugDrop = this.debugDropObject !== null && this.debugDropObject.enabled;

    const frame = this.driver.update({
      nowMs,
      hit: this.lastHit,
      lastHitAtMs: this.lastHitAtMs,
      pinch: this.pinchQueued,
      unlock: this.unlockQueued,
      debugDrop,
      // Labels and the "aligned" beat belong to the step controller (01 Scan → 04 Hang).
      labels: [],
      aligned: false,
    });

    this.pinchQueued = false;
    this.unlockQueued = false;

    // Rule of One is validated by the driver every frame; log a violation once it can happen.
    if (!frame.ruleOfOne.ok) {
      print(`Eye Level Rule of One violation: ${frame.ruleOfOne.violations.join(", ")}`);
    }

    this.apply(frame);
  }

  private apply(frame: HudFrame): void {
    const { render } = frame;
    this.badgeText.text = render.badge; // Rule of One: exactly one badge
    this.messageText.text = render.message ?? "";
    for (const outline of this.frameOutline) outline.enabled = render.outlineVisible;
    this.eyeRail145.enabled = render.railVisible;
    this.nailDot.enabled = render.nailDotVisible; // true ONLY in CONFIRMED
  }
}
