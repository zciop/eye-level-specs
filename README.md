# Eye Level

**See it. Place it. Get it right.**

**Snap · Learn AR with SPECS — Round 3** · AR Lens for Snap Spectacles (SPECS), built and verified in **Lens Studio preview**
**Deadline:** 2027-01-26 07:00 KST (2027-01-25 17:00 EST) · **Prize pool:** $2,500 — 1st $1,250 / 2nd $750 / 3rd $500
**License:** [MIT](./LICENSE) · **Status:** concept, spatial UX flow, Safe Guidance state machine (28 tests) — Lens Studio 5.25 / CLAD build **not started yet**

> **Hang a frame once, with both hands free, at true museum eye level (145 cm).**
>
> Almost everyone has measured twice — and still drilled in the wrong place. For renters and solo
> movers hanging art is a two-person job. Eye Level is an AR lens for smart glasses that shares
> your view, draws a **true 1:1 frame outline** straight on the wall, aligns it to a **145 cm
> eye-level rail** with automatic **8 cm** gaps, and keeps **both hands free**.
> And when wall tracking is not trustworthy, **Safe Guidance stops guiding** instead of showing a
> nail point that could be wrong.

![Eye Level — true-size 50×70 frame outline and 145 cm eye-level rail](docs/images/01-ar-single-frame.png)

---

## 1. What Eye Level is — a Spatial Intent Engine

Eye Level does not only know *what* is being placed; it knows **which step of the job the wearer is
in**, and it stops guiding when that step can no longer be trusted.

| Step | On the wall | Wearer |
|---|---|---|
| **01 Scan** | A thin circular reticle fades in (`Look at a flat wall`) | looks at a flat wall for 1–2 s |
| **02 Fit** | a 1:1 frame outline attaches to the wall with **one** level badge `0.0°` | checks the outline |
| **03 Align** | `145 cm` eye-level rail (floor → horizontal centre line) + `8 cm` auto spacing snap; bottom glass pill `Size · Align · Lock`; presets `A4 · 50 × 70 · 60 × 90` | switches preset, adjusts, aligns |
| **04 Hang** | pinch → `LOCKED` badge + one nail dot (`Nail 1`) | hangs the frame with both hands |

**Why smart glasses (the SPECS three principles):** *Shares your view* · *Draws at real size (1:1)*
· *Hands free*.

**Design restraint — Rule of One:** warm-white translucent `1 px` lines, numerals `14 px+`, at most
three text labels, and **exactly one status badge on screen at a time** (`0.0°` / `LOCKED` /
`Tracking paused` / `Re-aligning`).

| | |
|---|---|
| ![Gallery wall with 8 cm auto snap](docs/images/02-ar-gallery-grid.png) | ![Pinch interaction and three-icon glass pill](docs/images/04-ar-pinch-interaction.png) |

The full spatial UX specification is in [`docs/UX_FLOW.md`](./docs/UX_FLOW.md).

---

## 2. Safe Guidance — stop guiding when tracking is not trustworthy

A wrong nail point cannot be undone. So the lens has one hard rule:

> **Guidance is shown only while wall tracking is trustworthy.** When confidence drops, the outline
> and the nail dot disappear (`PAUSED_LOW_CONFIDENCE`). When tracking returns, the lens re-acquires
> the wall (`RECOVERING`) and **always asks the wearer to pinch again** — it never jumps back into
> `CONFIRMED` on its own.

Implemented as a pure, dependency-free TypeScript state machine in
[`src/safe_guidance.ts`](./src/safe_guidance.ts), ready to drop into a Lens Studio script:

| State | Badge (only one) | Guidance visible | Nail dot | Meaning |
|---|---|---|---|---|
| `ALIGNING` | `0.0°` | ✅ | ❌ | Wall tracked, outline + level badge shown, waiting for the wearer's pinch |
| `CONFIRMED` | `LOCKED` | ✅ | ✅ | Wearer pinched at trustworthy confidence — nail dot shown |
| `PAUSED_LOW_CONFIDENCE` | `Tracking paused` | ❌ | ❌ | **Safe Guidance:** tracking unreliable — nothing is drawn that could mislead a drill |
| `RECOVERING` | `Re-aligning` | ✅ | ❌ | Tracking is back; re-acquiring the wall and re-projecting the task (**Spatial Recovery**) |

```
ALIGNING ──pinch at confidence ≥ confirmAt──▶ CONFIRMED
ALIGNING / CONFIRMED ──confidence < pauseBelow | surface lost──▶ PAUSED_LOW_CONFIDENCE
PAUSED_LOW_CONFIDENCE ──confidence ≥ resumeAt & surface found──▶ RECOVERING
RECOVERING ──≥ confirmAt held for settleMs──▶ ALIGNING  (requires a fresh pinch)
RECOVERING ──confidence < pauseBelow | surface lost──▶ PAUSED_LOW_CONFIDENCE
CONFIRMED ──unlock──▶ ALIGNING
```

Default thresholds: `pauseBelow 0.55` · `resumeAt 0.70` · `confirmAt 0.85` · `settleMs 400 ms` ·
`maxSampleGapMs 500 ms`. Two thresholds (`pauseBelow < resumeAt`) give hysteresis so noisy
confidence values cannot flap the UI. After interrupting a `CONFIRMED` placement the snapshot keeps
`requiresReconfirm = true` and `resumeTo = "CONFIRMED"` (Spatial Task Memory) — the outline is
re-projected, and one fresh pinch re-locks it.

```ts
import { SafeGuidanceMachine } from "./src/safe_guidance.ts";

const guidance = new SafeGuidanceMachine(); // optional config override

// once per tracked frame
const snap = guidance.update({
  nowMs,            // monotonic milliseconds
  confidence,       // wall-plane tracking confidence 0..1
  surfaceFound,     // is a flat wall surface detected?
  pinch,            // true on the frame the wearer pinches
  unlock,           // true when the wearer unlocks / restarts placement
});

// snap.state             "ALIGNING" | "CONFIRMED" | "PAUSED_LOW_CONFIDENCE" | "RECOVERING"
// snap.badge             the single status badge to show
// snap.guidanceVisible   false ⇒ draw nothing (Safe Guidance)
// snap.nailDotAllowed    true only in CONFIRMED
// snap.requiresReconfirm pinch again after a pause
```

---

## 3. Repository layout & quick start

```
eye-level-specs/
├─ README.md
├─ LICENSE                        ← MIT
├─ package.json                   ← no dependencies; Node 24 native TypeScript
├─ src/
│  └─ safe_guidance.ts            ← Safe Guidance state machine (ALIGNING · CONFIRMED · PAUSED_LOW_CONFIDENCE · RECOVERING)
├─ tests/
│  └─ safe_guidance.test.ts       ← 28 tests (node:test) incl. a 20,000-step random-walk invariant check
├─ docs/
│  ├─ UX_FLOW.md                  ← spatial UX flow, design system, baseline plan
│  ├─ DEMO_SCRIPT_2MIN.md         ← 1:55 English demo script + recording checklist
│  └─ images/                     ← 4 concept frames (01–04)
└─ .github/workflows/ci.yml       ← `npm test` on Node 24
```

```bash
npm test        # Node 24 (runs the .ts tests natively) → 28 passing
```

No dependencies, no API keys. `src/safe_guidance.ts` is plain TypeScript with zero imports, so the
same file runs in Node's test runner and inside a Lens Studio script component.

---

## 4. Lens Studio 5.25 / CLAD build structure (planned — not built yet)

All submission materials are in English. The Lens Studio project and the `devpost/` planning folder
are added as the build starts; today this repository holds everything that comes before them.

```
eye-level-specs/
├─ devpost/                       ← created by the plan-lens skill ("Run the plan-lens skill.")
├─ Assets/
│  └─ Scripts/
│     └─ SafeGuidance.ts          ← copy of src/safe_guidance.ts
├─ Packages/ · ProjectSettings/   ← Lens Studio 5.25 project files
└─ …                              ← (existing docs/src/tests above stay in place)
```

Build pipeline (from the Learn AR with SPECS rules and skill pack):

1. **Learn skill pack** — `npx skills add challengepost/learn-specs --all -y`
2. **Plan** — in a skills-capable coding agent: `"Run the plan-lens skill."` → writes the planning
   documents into the repository root `devpost/` folder.
3. **Lens Studio** — install **Lens Studio 5.25** (fall back to 5.23.2 if sign-in is blocked), create
   the Lens project at the repository root, and put `src/safe_guidance.ts` at
   `Assets/Scripts/SafeGuidance.ts`.
4. **CLAD + Lens Studio MCP** — build the 5-state prototype in Lens Studio:
   surface tracking → 1:1 frame outline (`A4 · 50×70 · 60×90`) → `145 cm` eye-level rail + `8 cm`
   auto snap → pinch `LOCKED` → nail dot; a thin `SafeGuidance` controller maps a tracking
   confidence value and pinch events onto `SafeGuidanceMachine.update(...)`.
5. **Verify in Lens Studio Preview** — record the preview (glasses not required) and capture the
   baseline numbers described in `docs/UX_FLOW.md` §5, with sample and environment stated.
6. **Submit** — public YouTube video (< 2:00, English) + this repository (Lens Studio project +
   root `devpost/` folder) + a short description (what · for whom · what was learned) on Devpost,
   before **2027-01-26 07:00 KST**.

Judging (equal weight): **Design · Innovation-Idea · Presentation**.

**What is verified today:** the Safe Guidance state machine (28 unit tests, Node 24) — including
the invariants that the nail dot is only allowed in `CONFIRMED`, that no guidance is visible while
paused, and that an untrustworthy sample can never leave the lens in `CONFIRMED`.
**What is not built yet:** the Lens Studio scene, wall-plane tracking integration, and the demo
video recording.

---

## 5. Demo video

- Script + shot list + checklists: [`docs/DEMO_SCRIPT_2MIN.md`](./docs/DEMO_SCRIPT_2MIN.md)
- **1:55**, English narration + English captions, public on YouTube.
- Must include a **Lens Studio Preview screen recording**: wall scan → 1:1 `50 × 70` outline →
  `145 cm` rail → `8 cm` auto snap → `LOCKED` nail dot (optionally the `Tracking paused` →
  `Re-aligning` → fresh pinch beat).
- YouTube link and the final description are added here when the video is uploaded.

---

## 6. Limits (stated plainly)

1. **No Spectacles hardware was used.** Verification is (and will be) **Lens Studio preview**;
   real-device tracking accuracy on Spectacles is unverified.
2. **No millimetre-accuracy or “X % faster” figure is claimed.** The baseline table in
   `docs/UX_FLOW.md` §5 is a plan; rows are filled only from real preview captures with sample size
   and environment noted.
3. **Indoor vertical walls only**, and real scale depends on **Object Calibration** — when
   calibration is uncertain, the lens pauses guidance rather than guessing.

---

## 7. Docs & license

- [`docs/UX_FLOW.md`](./docs/UX_FLOW.md) — spatial UX flow, Safe Guidance states, design system, baseline plan
- [`docs/DEMO_SCRIPT_2MIN.md`](./docs/DEMO_SCRIPT_2MIN.md) — 1:55 English script, preview recording checklist
- [`src/safe_guidance.ts`](./src/safe_guidance.ts) · [`tests/safe_guidance.test.ts`](./tests/safe_guidance.test.ts)
- **License:** [MIT](./LICENSE) — the license file sits at the top of this repository.
