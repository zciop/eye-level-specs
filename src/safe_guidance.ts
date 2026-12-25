/**
 * Eye Level — Safe Guidance state machine.
 *
 * A pure TypeScript module with no runtime dependencies, written so it can be
 * dropped into a Lens Studio Script component (or driven from a preview
 * harness / tests) unchanged.
 *
 * The rule the machine enforces:
 *
 *   Guidance is shown only while wall tracking is trustworthy. When tracking
 *   confidence drops, the machine stops drawing the outline and the nail dot
 *   (`PAUSED_LOW_CONFIDENCE`). When tracking returns, it re-acquires the wall
 *   (`RECOVERING`) and always asks the wearer to pinch again before a new
 *   placement can be locked. It never jumps back to CONFIRMED on its own.
 *
 * States: ALIGNING · CONFIRMED · PAUSED_LOW_CONFIDENCE · RECOVERING
 *
 *   ALIGNING ──pinch at ≥ confirmAt──▶ CONFIRMED
 *   ALIGNING / CONFIRMED ──confidence < pauseBelow | surface lost──▶ PAUSED_LOW_CONFIDENCE
 *   PAUSED_LOW_CONFIDENCE ──confidence ≥ resumeAt & surface found──▶ RECOVERING
 *   RECOVERING ──≥ confirmAt held for settleMs──▶ ALIGNING (needs a fresh pinch)
 *   RECOVERING ──confidence < pauseBelow | surface lost──▶ PAUSED_LOW_CONFIDENCE
 *   CONFIRMED ──unlock──▶ ALIGNING
 *
 * Two thresholds give hysteresis (`pauseBelow` < `resumeAt`) so a noisy
 * confidence value cannot flap the UI between paused and visible.
 */

export type GuidanceState = "ALIGNING" | "CONFIRMED" | "PAUSED_LOW_CONFIDENCE" | "RECOVERING";

export type ResumeTarget = "ALIGNING" | "CONFIRMED";

export type TransitionReason =
  | "confidence_below_pause"
  | "surface_lost"
  | "pinch_confirmed"
  | "tracking_restored"
  | "recovered"
  | "unlock";

export interface SafeGuidanceConfig {
  /** Below this tracking confidence, all guidance stops. */
  pauseBelow: number;
  /** Confidence required before recovery may start (hysteresis: > pauseBelow). */
  resumeAt: number;
  /** Confidence required for a pinch to lock, and for recovery to finish. */
  confirmAt: number;
  /** How long confidence must stay ≥ confirmAt in RECOVERING before returning to ALIGNING. */
  settleMs: number;
  /** A gap between samples longer than this breaks any "hold steady" streak. */
  maxSampleGapMs: number;
}

export interface TrackingSample {
  /** Monotonic time in milliseconds (Lens Studio: getTime() * 1000). */
  nowMs: number;
  /** Wall-plane tracking confidence, 0..1. */
  confidence: number;
  /** True while a flat wall surface is detected. */
  surfaceFound: boolean;
  /** True on the frame the wearer pinches (selects / locks). */
  pinch?: boolean;
  /** True when the wearer unlocks / restarts placement. */
  unlock?: boolean;
}

export interface GuidanceSnapshot {
  state: GuidanceState;
  /** Rule of One: at most one status badge is ever shown. */
  badge: string;
  /** Safe Guidance: false whenever tracking is not trustworthy. */
  guidanceVisible: boolean;
  /** The nail dot is allowed only in CONFIRMED (after an explicit pinch). */
  nailDotAllowed: boolean;
  /** True in ALIGNING, CONFIRMED and RECOVERING; false while paused. */
  outlineVisible: boolean;
  /** One short line for the wearer. */
  message: string;
  /** True after an interruption of a CONFIRMED placement: pinch again to re-lock. */
  requiresReconfirm: boolean;
  /** Which step the task should return to once tracking recovers. */
  resumeTo: ResumeTarget;
}

export interface TransitionEntry {
  from: GuidanceState;
  to: GuidanceState;
  reason: TransitionReason;
  atMs: number;
}

export const DEFAULT_CONFIG: SafeGuidanceConfig = {
  pauseBelow: 0.55,
  resumeAt: 0.7,
  confirmAt: 0.85,
  settleMs: 400,
  maxSampleGapMs: 500,
};

/** Rule of One — exactly one badge per state, never more. */
export const BADGES: Record<GuidanceState, string> = {
  ALIGNING: "0.0°",
  CONFIRMED: "LOCKED",
  PAUSED_LOW_CONFIDENCE: "Tracking paused",
  RECOVERING: "Re-aligning",
};

export const MESSAGES: Record<GuidanceState, string> = {
  ALIGNING: "Look at a flat wall",
  CONFIRMED: "Locked — hang the frame with both hands",
  PAUSED_LOW_CONFIDENCE: "Hold still or look back at the wall",
  RECOVERING: "Re-aligning to the wall",
};

/** The only state changes this machine may make. */
export const ALLOWED_TRANSITIONS: Record<GuidanceState, readonly GuidanceState[]> = {
  ALIGNING: ["CONFIRMED", "PAUSED_LOW_CONFIDENCE"],
  CONFIRMED: ["ALIGNING", "PAUSED_LOW_CONFIDENCE"],
  PAUSED_LOW_CONFIDENCE: ["RECOVERING"],
  RECOVERING: ["ALIGNING", "PAUSED_LOW_CONFIDENCE"],
};

/** Maximum number of transition entries kept in memory (ring buffer). */
export const HISTORY_LIMIT = 64;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function validateConfig(config: SafeGuidanceConfig): void {
  const { pauseBelow, resumeAt, confirmAt, settleMs, maxSampleGapMs } = config;
  for (const [name, value] of Object.entries({ pauseBelow, resumeAt, confirmAt })) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError(`${name} must be within 0..1`);
    }
  }
  if (!(pauseBelow < resumeAt)) {
    throw new RangeError("pauseBelow must be lower than resumeAt (hysteresis)");
  }
  if (!(resumeAt <= confirmAt)) {
    throw new RangeError("resumeAt must be lower than or equal to confirmAt");
  }
  if (!Number.isFinite(settleMs) || settleMs < 0) {
    throw new RangeError("settleMs must be >= 0");
  }
  if (!Number.isFinite(maxSampleGapMs) || maxSampleGapMs <= 0) {
    throw new RangeError("maxSampleGapMs must be > 0");
  }
}

/**
 * Deterministic Safe Guidance state machine.
 *
 * Feed it one :class:`TrackingSample` per tracked frame; read the returned
 * :class:`GuidanceSnapshot` to drive the spatial UI.
 */
export class SafeGuidanceMachine {
  private readonly config: SafeGuidanceConfig;
  private state: GuidanceState = "ALIGNING";
  private stableSinceMs: number | null = null;
  private resumeTo: ResumeTarget = "ALIGNING";
  private needsReconfirm = false;
  private lastSampleMs: number | null = null;
  private readonly entries: TransitionEntry[] = [];

  constructor(config: Partial<SafeGuidanceConfig> = {}) {
    const merged: SafeGuidanceConfig = { ...DEFAULT_CONFIG, ...config };
    validateConfig(merged);
    this.config = merged;
  }

  get currentState(): GuidanceState {
    return this.state;
  }

  get requiresReconfirm(): boolean {
    return this.needsReconfirm;
  }

  get history(): ReadonlyArray<TransitionEntry> {
    return this.entries;
  }

  get settings(): Readonly<SafeGuidanceConfig> {
    return this.config;
  }

  /** Current UI state without feeding a new sample. */
  snapshot(): GuidanceSnapshot {
    return {
      state: this.state,
      badge: BADGES[this.state],
      guidanceVisible: this.state !== "PAUSED_LOW_CONFIDENCE",
      nailDotAllowed: this.state === "CONFIRMED",
      outlineVisible: this.state !== "PAUSED_LOW_CONFIDENCE",
      message: MESSAGES[this.state],
      requiresReconfirm: this.needsReconfirm,
      resumeTo: this.resumeTo,
    };
  }

  /** Advance the machine by one tracked frame. */
  update(sample: TrackingSample): GuidanceSnapshot {
    const nowMs = Number.isFinite(sample.nowMs) ? sample.nowMs : 0;
    const confidence = clamp01(sample.confidence);
    const surfaceFound = sample.surfaceFound === true;

    // A long gap between frames (or a clock jump backwards) breaks any hold-steady streak.
    if (this.lastSampleMs !== null && (nowMs < this.lastSampleMs || nowMs - this.lastSampleMs > this.config.maxSampleGapMs)) {
      this.stableSinceMs = null;
    }
    this.lastSampleMs = nowMs;

    switch (this.state) {
      case "ALIGNING": {
        if (!surfaceFound || confidence < this.config.pauseBelow) {
          this.enter("PAUSED_LOW_CONFIDENCE", nowMs, surfaceFound ? "confidence_below_pause" : "surface_lost", "ALIGNING");
          break;
        }
        if (sample.pinch === true && confidence >= this.config.confirmAt) {
          this.enter("CONFIRMED", nowMs, "pinch_confirmed");
          this.needsReconfirm = false;
          this.resumeTo = "ALIGNING";
        }
        break;
      }

      case "CONFIRMED": {
        if (sample.unlock === true) {
          this.enter("ALIGNING", nowMs, "unlock");
          this.needsReconfirm = false;
          this.resumeTo = "ALIGNING";
          break;
        }
        if (!surfaceFound || confidence < this.config.pauseBelow) {
          this.enter("PAUSED_LOW_CONFIDENCE", nowMs, surfaceFound ? "confidence_below_pause" : "surface_lost", "CONFIRMED");
          this.needsReconfirm = true;
        }
        break;
      }

      case "PAUSED_LOW_CONFIDENCE": {
        if (surfaceFound && confidence >= this.config.resumeAt) {
          this.stableSinceMs = null;
          this.enter("RECOVERING", nowMs, "tracking_restored");
        }
        break;
      }

      case "RECOVERING": {
        if (!surfaceFound || confidence < this.config.pauseBelow) {
          this.enter(
            "PAUSED_LOW_CONFIDENCE",
            nowMs,
            surfaceFound ? "confidence_below_pause" : "surface_lost",
            this.resumeTo,
          );
          if (this.resumeTo === "CONFIRMED") this.needsReconfirm = true;
          this.stableSinceMs = null;
          break;
        }
        if (confidence < this.config.confirmAt) {
          // Not trustworthy enough to finish recovery: restart the hold timer.
          this.stableSinceMs = null;
          break;
        }
        if (this.stableSinceMs === null) this.stableSinceMs = nowMs;
        if (nowMs - this.stableSinceMs >= this.config.settleMs) {
          const wasConfirmed = this.resumeTo === "CONFIRMED";
          this.enter("ALIGNING", nowMs, "recovered");
          this.stableSinceMs = null;
          // Safe Guidance: after a pause the placement is never re-locked automatically —
          // the wearer pinches again, so a recovered outline can be checked first.
          this.needsReconfirm = this.needsReconfirm || wasConfirmed;
          this.resumeTo = "ALIGNING";
        }
        break;
      }
    }

    return this.snapshot();
  }

  /** Back to the initial state, e.g. when the wearer starts a new frame. */
  reset(): void {
    this.state = "ALIGNING";
    this.stableSinceMs = null;
    this.resumeTo = "ALIGNING";
    this.needsReconfirm = false;
    this.lastSampleMs = null;
    this.entries.length = 0;
  }

  private enter(
    to: GuidanceState,
    atMs: number,
    reason: TransitionReason,
    resumeToAfterPause?: ResumeTarget,
  ): void {
    const from = this.state;
    if (from === to) return;
    if (!ALLOWED_TRANSITIONS[from].includes(to)) {
      throw new Error(`illegal Safe Guidance transition: ${from} -> ${to}`);
    }
    if (resumeToAfterPause) this.resumeTo = resumeToAfterPause;
    this.state = to;
    this.entries.push({ from, to, reason, atMs });
    if (this.entries.length > HISTORY_LIMIT) this.entries.shift();
  }
}

/** Convenience factory. */
export function createSafeGuidance(config: Partial<SafeGuidanceConfig> = {}): SafeGuidanceMachine {
  return new SafeGuidanceMachine(config);
}

// ---------------------------------------------------------------------------
// Rule of One — the render-surface contract
//
// The state machine decides WHAT belongs on the wall. Rule of One decides HOW
// MUCH may be drawn: exactly one status badge, at most three text labels beside
// it, and — once alignment is complete — silence (no labels, no toast, no
// confirmation dialog; the one badge stays).
//
// Feed validateRuleOfOne() the surface the HUD actually drew this frame (not
// the surface you meant to draw). It returns every violation it finds instead
// of throwing, so a preview harness or a Lens Studio controller can log it.
// ---------------------------------------------------------------------------

/** Rule of One limits. The badge is counted separately from the text labels. */
export const RULE_OF_ONE = Object.freeze({
  /** Exactly one status badge per frame. */
  badges: 1,
  /** At most three text labels beside the badge (size, eye level, hint). */
  maxLabels: 3,
  /** Toasts allowed once alignment is complete. */
  toastsWhenAligned: 0,
  /** Confirmation dialogs allowed once alignment is complete. */
  dialogsWhenAligned: 0,
});

/** Everything text-like the HUD drew in one frame. */
export interface GuidanceSurface {
  /** Status badges drawn this frame, e.g. ["0.0°"]. */
  badges: ReadonlyArray<string>;
  /** Text labels drawn this frame (presets, eye level, hint). The badge is not a label. */
  labels: ReadonlyArray<string>;
  /** Toast notifications visible this frame. */
  toasts?: number;
  /** Modal confirmation dialogs visible this frame. */
  dialogs?: number;
  /** True once alignment is complete: the lens must go quiet. */
  aligned?: boolean;
}

export type RuleOfOneViolation =
  | "missing_badge"
  | "too_many_badges"
  | "badge_mismatch"
  | "too_many_labels"
  | "label_duplicates_badge"
  | "not_silent_when_aligned";

export interface RuleOfOneResult {
  ok: boolean;
  violations: RuleOfOneViolation[];
}

/** Every status badge text this build can show — a text label may never repeat one. */
const STATUS_BADGES: ReadonlySet<string> = new Set(Object.values(BADGES));

/**
 * Check one rendered frame against Rule of One.
 *
 * @param surface  what the HUD actually drew this frame
 * @param snapshot optional machine snapshot for the frame: when given, the single
 *                 badge must be the snapshot's badge
 */
export function validateRuleOfOne(surface: GuidanceSurface, snapshot?: GuidanceSnapshot): RuleOfOneResult {
  const violations: RuleOfOneViolation[] = [];
  const badges = surface.badges;
  const labels = surface.labels;
  const toasts = Math.max(0, surface.toasts ?? 0);
  const dialogs = Math.max(0, surface.dialogs ?? 0);

  if (badges.length === 0) violations.push("missing_badge");
  if (badges.length > RULE_OF_ONE.badges) violations.push("too_many_badges");
  if (snapshot !== undefined && badges.length === 1 && badges[0] !== snapshot.badge) {
    violations.push("badge_mismatch");
  }
  if (labels.length > RULE_OF_ONE.maxLabels) violations.push("too_many_labels");
  if (labels.some((label) => STATUS_BADGES.has(label))) violations.push("label_duplicates_badge");
  if (
    surface.aligned === true &&
    (labels.length > 0 || toasts > RULE_OF_ONE.toastsWhenAligned || dialogs > RULE_OF_ONE.dialogsWhenAligned)
  ) {
    violations.push("not_silent_when_aligned");
  }

  return { ok: violations.length === 0, violations };
}

/** Same check, but throws on violation — for tests and preview harnesses. */
export function assertRuleOfOne(surface: GuidanceSurface, snapshot?: GuidanceSnapshot): GuidanceSurface {
  const result = validateRuleOfOne(surface, snapshot);
  if (!result.ok) {
    throw new Error(`Rule of One violated: ${result.violations.join(", ")}`);
  }
  return surface;
}
