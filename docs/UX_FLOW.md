# Eye Level — Spatial UX Flow

**Snap · Learn AR with SPECS — Round 3** · Concept + spatial interaction specification
**One-liner:** Hang a frame **once**, with both hands free, at true museum eye level (`145 cm`).

![01 Scan → 04 Hang: spatial UX flow board](images/03-spatial-ux-flow-board.png)

---

## 1. Design brief (six lines)

- **Problem** — Hanging a frame or mirror alone needs a tape measure, a spirit level, a pencil and a
  second person; once a hole is drilled, the mark cannot be undone.
- **Who / when** — Solo renters, first-time movers, one-room studio and home-café walls, gallery
  walls — the moment someone lines up a frame on a bare wall.
- **Why smart glasses (SPECS three principles)**
  1. **Shares your view** — look at the wall and the plane is read immediately.
  2. **Draws at real size (1:1)** — the `50 × 70 cm` outline sits on the wall, not on a small screen.
  3. **Hands free** — both hands hold the frame and the hammer; only the eyes look at the wall.
- **Design restraint** — warm-white translucent 1 px lines, numerals `14 px+`, **one status badge
  on screen at a time**.
- **Boundaries** — indoor vertical walls only; measurement tolerance is stated on screen.

---

## 2. Spatial Intent Engine

Eye Level does not only know *what* is being placed; it knows **which step of the job the wearer
is in**, and it stops guiding when that step can no longer be trusted.

| System | Role |
|---|---|
| **Spatial Task Memory** | Keeps the placement task alive — walk away for a tool, come back, and the outline, preset and step are still there. |
| **Object Calibration** | Calibrates real scale against a reference object before drawing 1:1. |
| **Intent-aware UI** | Shows only the controls of the current step (`01 Scan → 02 Fit → 03 Align → 04 Hang`). |
| **Mount Geometry** | Uses the frame's rear hanger position to compute the nail point. |
| **Tracking Confidence** | Makes wall-tracking confidence visible (and decides when to stop). |
| **Safe Guidance** | When accuracy is low, guidance **stops** instead of drawing a nail point that would be wrong. |
| **Spatial Recovery** | After moving away, re-aligns the task to the wall and lets the wearer confirm again. |
| **Final Alignment** | Checks the installed result (frame edges vs. the locked outline) and reports it in one badge. |

---

## 3. The flow: 01 Scan → 02 Fit → 03 Align → 04 Hang

No sidebar, no boxes, no dashboard — **the wall is the canvas.**

| Step | Wearer sees | Wearer does |
|---|---|---|
| **01 Scan** | A thin circular reticle fades in the centre of the wall (`Look at a flat wall`). | Look at a flat wall for 1–2 seconds. |
| **02 Fit** | A true-size (`1:1`) frame outline attaches to the wall; **one** level badge `0.0°` above it. | Look around the outline; preset `50 × 70 cm` is proposed. |
| **03 Align** | A bottom three-icon glass pill (`Size · Align · Lock`); the `145 cm` eye-level rail (measured floor → horizontal centre line) with automatic `8 cm` spacing snap when a second/third frame is added. | Switch preset (`A4 · 50 × 70 · 60 × 90`), adjust, and align to the rail. |
| **04 Hang** | After a pinch: `LOCKED` badge + one nail dot (`Nail 1`). | Pinch to lock, then hang the frame with both hands. |

![True-size 50×70 frame outline and 145 cm eye-level rail](images/01-ar-single-frame.png)
![Gallery wall: three frames with 8 cm auto snap](images/02-ar-gallery-grid.png)
![Pinch interaction and the three-icon glass pill](images/04-ar-pinch-interaction.png)

### State machine — Safe Guidance

`src/safe_guidance.ts` implements the stop/resume logic as a pure, tested state machine:

```
ALIGNING ──pinch at confidence ≥ confirmAt──▶ CONFIRMED
ALIGNING / CONFIRMED ──confidence < pauseBelow | surface lost──▶ PAUSED_LOW_CONFIDENCE
PAUSED_LOW_CONFIDENCE ──confidence ≥ resumeAt & surface found──▶ RECOVERING
RECOVERING ──≥ confirmAt held for settleMs──▶ ALIGNING  (a fresh pinch is required)
RECOVERING ──confidence < pauseBelow | surface lost──▶ PAUSED_LOW_CONFIDENCE
CONFIRMED ──unlock──▶ ALIGNING
```

| State | Badge (only one) | Guidance visible | Nail dot | Meaning |
|---|---|---|---|---|
| `ALIGNING` | `0.0°` | ✅ | ❌ | Wall is tracked; outline and level badge shown; waiting for the wearer's pinch. |
| `CONFIRMED` | `LOCKED` | ✅ | ✅ | Wearer pinched at trustworthy confidence: nail dot shown, hands free to hang. |
| `PAUSED_LOW_CONFIDENCE` | `Tracking paused` | ❌ | ❌ | **Safe Guidance:** tracking is not trustworthy — nothing is drawn that could mislead a drill. |
| `RECOVERING` | `Re-aligning` | ✅ | ❌ | Tracking is back; re-acquiring the wall and re-projecting the task (Spatial Recovery). |

Default thresholds (configurable, validated): `pauseBelow 0.55`, `resumeAt 0.70`, `confirmAt 0.85`,
`settleMs 400 ms`, `maxSampleGapMs 500 ms`. Two thresholds give **hysteresis** so noisy confidence
cannot flap the UI. After any pause, the machine **never returns straight to `CONFIRMED`**: it
returns to `ALIGNING` with `requiresReconfirm = true`, and the wearer pinches again.

**The decisive demo (Spatial Recovery):** mid-placement the wearer walks away to fetch a tool →
tracking drops → `Tracking paused`, guidance disappears → back at the wall, tracking returns →
`Re-aligning` → `0.0°` again → one pinch → `LOCKED`. The previous placement is remembered; a wrong
nail point is never shown.

The Lens Studio 5.25 adapter scaffold (`lens-studio-adapter/`) wires tracking hits into this
machine and validates Rule of One on every frame; it has never been compiled by Lens Studio yet.

---

## 4. Spatial UI rules (design system)

- **Colour** — Warm White `#FAF7F2` for lines and guides (≈85 % translucent); Soft Amber `#E5A93C`
  for 0.4 s only at the instant a snap completes; Muted Slate for secondary numbers.
- **Typography** — sans-serif numerals with `tabular-nums`, sized to stay readable at 1.5–2 m.
- **Rule of One** — at most **three** text labels on screen (`size`, `eye-level 145 cm`, one status
  badge). Adding a second badge is a bug. `validateRuleOfOne()` in `src/safe_guidance.ts` checks
  the surface the HUD actually drew: exactly one badge (the snapshot's), ≤ 3 labels, and silence
  (no labels, no toast, no dialog) once alignment is complete.
- **One action per step** — the bottom pill shows only the controls that belong to the current step.
- **Silence by default** — when everything is aligned, the screen stays calm: one badge, no toast,
  no confirmation dialog.

---

## 5. What is measured and what is not (baseline plan)

| To measure (Lens Studio preview captures) | Baseline: preset outline only, no snap | Eye Level | Status |
|---|---|---|---|
| Alignment error vs. the 145 cm rail | _to be measured_ | _to be measured_ | ⏳ not measured yet |
| Manipulation steps to place 3 frames | _to be measured_ | _to be measured_ | ⏳ not measured yet |
| Wrong nail point shown during tracking loss | _to be measured_ | **0 (guidance stops)** | state machine unit-tested (70 tests, incl. Rule of One and regression) |

Numbers for the first two rows are filled only from real preview captures, with sample size and
environment noted. Device-free verification is **Lens Studio preview** — no Spectacles hardware
was used, and no millimetre accuracy figure is claimed.
