# Eye Level

**The AR guide that knows when not to draw a nail.**

Hang a frame once, with both hands free, at true museum eye level — **145 cm**. Eye Level draws
the frame at **1:1 on the wall**. When wall tracking is not trustworthy it **stops guiding**
instead of showing a nail point that could be wrong.

**Snap · Learn AR with SPECS — Round 3** · AR Lens for Snap Spectacles (SPECS), verified in **Lens Studio preview**
**Deadline:** 2027-01-26 07:00 KST (2027-01-25 17:00 EST) · **Prize pool:** $2,500 — 1st $1,250 / 2nd $750 / 3rd $500
**License:** [MIT](./LICENSE)

| ✅ Built and verified today (`npm test` → 70 passing) | ⬜ Not built yet |
|---|---|
| Safe Guidance state machine (`src/safe_guidance.ts`) | Lens Studio 5.25 project (`.esproj`, `Assets/`, `Packages/`) |
| Rule of One validator — one badge · ≤ 3 labels · silence when aligned | `devpost/` planning docs (plan-lens skill) |
| Lens Studio adapter driver (confidence heuristic → state machine → render model) | World Query / Interaction Kit wiring |
| 70 Node tests, incl. a 20,000-step random walk and a pinch-spam walk | Preview recording, preview screenshots, baseline numbers |
| 1:55 English script + 20-cue `.srt` | Spectacles hardware (never used — see [Limits](#8-limits-stated-plainly)) |

![Eye Level — true-size 50×70 frame outline and 145 cm eye-level rail](docs/images/01-ar-single-frame.png)

> **Concept mockup — not a Lens Studio capture.** `docs/images/01–04` are AI-generated design
> mockups. Preview screenshots replace them after the Lens Studio build.

---

## 1. The 10-second version

| Seconds | What you see |
|---|---|
| 0–2 | Look at a flat wall. A thin circular reticle fades in. |
| 2–4 | A **1:1 `50 × 70 cm` outline** attaches to the wall with **one** level badge `0.0°`. |
| 4–6 | A **`145 cm` eye-level rail** (floor → horizontal centre line). A second and third frame snap to an even **`8 cm`** gap. |
| 6–8 | Aligned: the labels fade. One badge, nothing else. |
| 8–10 | One pinch → `LOCKED`, one nail dot. Tracking slips → `Tracking paused`, **everything drawn disappears**. It comes back as `Re-aligning` → `0.0°` — and waits for **one fresh pinch**. |

**Who it is for:** solo renters and first-time movers hanging a frame alone, with both hands free.
**Why smart glasses:** *Shares your view* · *Draws at real size (1:1)* · *Hands free*.

---

## 2. Five principles × baseline

**Baseline definition:** a plain screen guide — preset outlines only, no `8 cm` snapping, and it
never stops guiding (a phone AR screen or a simple placement overlay).

| # | Principle | Baseline: plain screen guide | Eye Level | Evidence today |
|---|---|---|---|---|
| ① | **One sharp pain, in one line** | “Use AR to preview a frame on your wall” — a feature, not a pain | “Almost everyone has measured twice — and still drilled in the wrong place.” (alone · both hands busy · a hole you cannot undo) | script ✅ · recording ⬜ |
| ② | **Automatic · human approval · silence** | Always-on overlay, tap to confirm, labels everywhere | **Auto:** wall → 1:1 outline → `145 cm` rail → `8 cm` snap. **Human:** pinch before any nail dot. **Silence:** one badge; labels fade when aligned. **Low confidence:** nothing is drawn | 70 tests ✅ · preview capture ⬜ |
| ③ | **Failure → rule, remembered** | Tracking lost → the outline stays or guesses | The cause is recorded (`confidence_below_pause` / `surface_lost`); an interrupted placement is remembered → **never auto re-locks**; one fresh pinch is required | ✅ regression tests |
| ④ | **Baseline comparison + limits disclosed** | The benchmark itself | Compared row by row in the table below; numbers only from preview captures; limits in §8 | table ✅ · numbers 🎯 |
| ⑤ | **Proof by trace, log, first 15 seconds** | — | First 10 s: wall → 1:1 outline → `145 cm` rail → `LOCKED` → `Tracking paused` (nail dot gone). Every transition is left in `SafeGuidanceMachine.history` with its reason and time | script ✅ · recording ⬜ |

| What is compared | Baseline: plain screen guide | Eye Level | Status |
|---|---|---|---|
| Where it draws | phone screen · one hand on the phone | 1:1 on the wall · both hands free | design |
| Eye-level reference | none (wearer's guess) | `145 cm` rail (floor → horizontal centre line) | design |
| Gap between frames | manual | `8 cm` auto snap | P1 design |
| Confirm | tap on the phone | pinch → `LOCKED` · nail dot only after | design · state machine ✅ |
| When tracking wobbles | outline stays / may show a wrong spot | **guidance stops** · `Tracking paused` · no nail dot | state machine ✅ · preview capture ⬜ |
| After tracking returns | — | never auto re-locks · fresh pinch required (`requiresReconfirm`) | ✅ tested |
| Alignment error vs the `145 cm` rail | 🎯 to be measured | 🎯 to be measured | ⬜ |
| Manipulation steps to place 3 frames | 🎯 to be measured | 🎯 to be measured | ⬜ |
| Wrong nail point shown during tracking loss | 🎯 to be measured | **0 (guidance stops)** — state-machine invariant | ✅ unit tests · preview capture ⬜ |

**Measurement rule.** Rows marked 🎯 are filled only from real Lens Studio preview captures, with
sample size `n`, environment (Lens Studio 5.25 Interactive Preview, virtual room) and run date
recorded beside the number. No millimetre accuracy or “X % faster” claim is made before that.
The full check sheet is in [`docs/WINNING_5PATTERNS.md`](./docs/WINNING_5PATTERNS.md).

---

## 3. Safe Guidance — stop guiding when tracking is not trustworthy

A wrong nail point cannot be undone. So the lens has one hard rule:

> **Guidance is shown only while wall tracking is trustworthy.** When confidence drops, the outline
> and the nail dot disappear (`PAUSED_LOW_CONFIDENCE`) on that frame. When tracking returns, the
> lens re-acquires the wall (`RECOVERING`) and **always asks the wearer to pinch again** — it
> never jumps back into `CONFIRMED` on its own.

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
confidence values cannot flap the UI. After interrupting a `CONFIRMED` placement the snapshot
keeps `requiresReconfirm = true` and `resumeTo = "CONFIRMED"` (Spatial Task Memory) — the outline
is re-projected, and one fresh pinch re-locks it.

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

## 4. Rule of One — the render-surface contract

The state machine decides **what** belongs on the wall. Rule of One decides **how much** may be
drawn: **exactly one** status badge, at most **three** text labels beside it, and — once
alignment is complete — **silence** (no labels, no toast, no dialog; the one badge stays).

`validateRuleOfOne(surface, snapshot?)` checks the surface the HUD actually drew this frame and
returns every violation instead of throwing:

```ts
import { validateRuleOfOne } from "./src/safe_guidance.ts";

const result = validateRuleOfOne(
  { badges: [snap.badge], labels: ["50 × 70 cm", "145 cm"], toasts: 0, dialogs: 0, aligned: false },
  snap,
);
// { ok: true, violations: [] }

// violations: "missing_badge" | "too_many_badges" | "badge_mismatch"
//           | "too_many_labels" | "label_duplicates_badge" | "not_silent_when_aligned"
```

- `RULE_OF_ONE` = `{ badges: 1, maxLabels: 3, toastsWhenAligned: 0, dialogsWhenAligned: 0 }`.
- `assertRuleOfOne()` is the throwing variant for tests and preview harnesses.
- A label that repeats **any** status badge text (`0.0°`, `LOCKED`, `Tracking paused`,
  `Re-aligning`) is a second badge in disguise and is rejected.

---

## 5. Repository layout & quick start

```
eye-level-specs/
├─ README.md
├─ LICENSE                          ← MIT
├─ package.json                     ← no dependencies; Node 24 native TypeScript
├─ src/
│  └─ safe_guidance.ts              ← Safe Guidance state machine + Rule of One validator (no dependencies)
├─ lens-studio-adapter/             ← Lens Studio 5.25 adapter — SCAFFOLD, never compiled in Lens Studio
│  ├─ README.md                     ← data flow, confidence heuristic, unknown SDK constraints, copy map
│  ├─ src/                          ← pure TypeScript, Node-tested
│  │  ├─ types.ts                   ← Vec3 · WallHit · RenderModel
│  │  ├─ confidence.ts              ← tracking-confidence heuristic (ours, not an SDK value)
│  │  └─ guidance_driver.ts         ← GuidanceDriver: confidence → machine → RenderModel + Rule of One
│  └─ lens-studio/                  ← scaffold only
│     ├─ SafeGuidanceController.ts  ← @component glue (⚠ not compiled)
│     └─ lens_studio_ambient.d.ts   ← minimal ambient declarations — our reading of the docs
├─ tests/
│  ├─ safe_guidance.test.ts            ← 28 tests — original invariants + 20,000-step random walk
│  ├─ rule_of_one.test.ts              ← 14 tests — one badge · ≤ 3 labels · silence when aligned
│  ├─ safe_guidance_regression.test.ts ← 11 tests — immediate Tracking paused · never auto re-locks · fresh pinch
│  └─ lens_studio_adapter.test.ts      ← 17 tests — heuristic · driver · Rule of One every frame
├─ docs/
│  ├─ UX_FLOW.md                    ← spatial UX flow, design system, baseline plan
│  ├─ WINNING_5PATTERNS.md          ← five principles × judging criteria × baseline check sheet
│  ├─ DEMO_SCRIPT_2MIN.md           ← 1:55 English script + recording checklist
│  ├─ eye-level-demo-1m55-en.srt    ← 20-cue English captions
│  └─ images/                       ← 4 concept mockups (01–04) — not Lens Studio captures
└─ .github/workflows/ci.yml         ← `npm test` on Node 24 (push to main + every pull request)
```

```bash
npm test        # Node 24 (runs the .ts tests natively) → 70 passing
```

No dependencies, no API keys. `src/safe_guidance.ts` is plain TypeScript with zero imports, so the
same file runs in Node's test runner and inside a Lens Studio script component. The pure adapter
modules were also checked with `tsc --strict --erasableSyntaxOnly` (TypeScript 5.9) during this
change — that check is not part of CI.

---

## 6. Lens Studio 5.25 adapter — scaffold, not compiled

[`lens-studio-adapter/`](./lens-studio-adapter/README.md) is the bridge to a Lens Studio 5.25 SPECS
project. **The `lens-studio/` files have never been opened by Lens Studio, and no Lens Studio
project exists in this repository yet.**

What is real today:

- `GuidanceDriver` — takes one `TrackingInput` per frame (hit, age, pinch, unlock, debug drop),
  runs `estimateConfidence()`, calls `SafeGuidanceMachine.update()`, builds the `RenderModel`
  (badge · message · outline · rail · nail dot) and validates Rule of One on the surface that will
  actually be drawn. Tested in Node (17 tests).
- **Confidence is ours, not an SDK value.** The World Query Module returns a hit position and a
  normal, not a 0..1 confidence field. The adapter derives one from hit presence, hit age
  (depth refreshes at ~5 Hz; a hit older than `maxSampleGapMs` = surface lost) and surface normal
  (`upright = 1 − |n̂ · up|`, must be ≥ 0.5): `clamp01(0.35 · recency + 0.65 · upright)`. The
  weights are a heuristic to tune in preview; the machine's thresholds are not touched.
- **Preview stand-in.** The preview room is virtual, so real tracking never drops. The
  “Simulate tracking drop” toggle forces confidence `0.40` → `Tracking paused` on the next frame.
  The state machine's reaction is real; the input is scripted. Label it on screen:
  `preview stand-in: scripted tracking drop`.

Unknown SDK constraints are listed honestly in
[`lens-studio-adapter/README.md`](./lens-studio-adapter/README.md#unknown-sdk-constraints-stated-plainly):
World Query hits in the Interactive Preview virtual room ❓, the Experimental `Wall` surface
classification ❓, Lens Studio 5.25's exact API signatures and TypeScript compiler ❓, 1:1 scale and
floor height in the preview room ❓. None of them is claimed as working.

Build pipeline once the Lens Studio build starts (from the Learn AR with SPECS rules and skill pack):

1. **Learn skill pack** — `npx skills add challengepost/learn-specs --all -y`
2. **Plan** — in a skills-capable coding agent: `"Run the plan-lens skill."` → writes the planning
   documents into the repository root `devpost/` folder.
3. **Lens Studio** — install **Lens Studio 5.25** (fall back to 5.23.2 if sign-in is blocked), create
   the Lens project at the repository root, and copy the adapter files into `Assets/Scripts/`
   (copy map in the adapter README).
4. **CLAD + Lens Studio MCP** — wire the World Query hit-test (~5 Hz) and Interaction Kit pinch to
   `SafeGuidanceController`, and build the scene: surface → 1:1 outline (`A4 · 50×70 · 60×90`) →
   `145 cm` rail + `8 cm` snap → pinch `LOCKED` → nail dot.
5. **Verify in Lens Studio Preview** — record the preview (glasses not required) and capture the
   baseline numbers in §2, with sample and environment stated.
6. **Submit** — public YouTube video (< 2:00, English) + this repository (Lens Studio project +
   root `devpost/` folder) + a short description (what · for whom · what was learned) on Devpost,
   before **2027-01-26 07:00 KST**.

Judging (equal weight): **Design · Innovation-Idea · Presentation**.

---

## 7. Demo video — 1:55 script and captions

- Script + shot list + checklists: [`docs/DEMO_SCRIPT_2MIN.md`](./docs/DEMO_SCRIPT_2MIN.md)
- Captions: [`docs/eye-level-demo-1m55-en.srt`](./docs/eye-level-demo-1m55-en.srt) — 20 cues
- **1:55**, English narration + English captions, public on YouTube.
- Must include a **Lens Studio Preview screen recording**: wall scan → 1:1 `50 × 70` outline →
  `145 cm` rail → `8 cm` auto snap → `LOCKED` nail dot → `Tracking paused` → `Re-aligning` →
  one fresh pinch.
- The recording has not been made yet — the script exists, the Lens Studio project does not.
- YouTube link and the final description are added here when the video is uploaded.

> **Excluded from the English submission:** the v4 friendly mockup
> (`04-eye-level-v4-friendly.png`, kept outside this repository) has **Korean labels** and **two
> badges** (a level badge plus an “aligned” badge), so it breaks both the English-only rule and
> Rule of One. Do not use it in the video, the Devpost page, or this README. Use the English
> concept mockups (`docs/images/01–04`) only as concepts — never as if they were Lens Studio
> captures.

---

## 8. Limits (stated plainly)

1. **No Spectacles hardware was used.** Verification is (and will be) **Lens Studio preview**;
   real-device tracking accuracy on Spectacles is unverified.
2. **No millimetre-accuracy or “X % faster” figure is claimed.** The baseline table in §2 is filled
   only from real preview captures, with sample size and environment noted.
3. **In the preview, tracking confidence is a scripted input** (a debug toggle) because the preview
   uses a virtual wall; the state machine's reaction is real, the on-device confidence signal is
   unverified. Confidence is our heuristic, not an SDK value.
4. **Indoor vertical walls only**, and real scale depends on **Object Calibration** — when
   calibration is uncertain, the lens pauses guidance rather than guessing.
5. **Concept images are not captures.** `docs/images/01–04` are AI-generated design mockups; preview
   screenshots replace them in the final repository.
6. **Not built yet:** the Lens Studio 5.25 project (`.esproj`, `Assets/`, `Packages/`,
   `ProjectSettings/`), the `devpost/` planning docs, World Query / Interaction Kit wiring, and the
   preview recording. The adapter scaffold has never been compiled by Lens Studio 5.25.

---

## 9. Docs & license

- [`docs/UX_FLOW.md`](./docs/UX_FLOW.md) — spatial UX flow, Safe Guidance states, design system, baseline plan
- [`docs/WINNING_5PATTERNS.md`](./docs/WINNING_5PATTERNS.md) — five principles × judging criteria × baseline check sheet
- [`docs/DEMO_SCRIPT_2MIN.md`](./docs/DEMO_SCRIPT_2MIN.md) — 1:55 English script, preview recording checklist
- [`docs/eye-level-demo-1m55-en.srt`](./docs/eye-level-demo-1m55-en.srt) — English captions (20 cues)
- [`lens-studio-adapter/README.md`](./lens-studio-adapter/README.md) — adapter scaffold, confidence heuristic, unknown SDK constraints
- [`src/safe_guidance.ts`](./src/safe_guidance.ts) · [`tests/`](./tests/)
- **License:** [MIT](./LICENSE) — the license file sits at the top of this repository.
