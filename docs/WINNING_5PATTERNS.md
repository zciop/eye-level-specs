# Eye Level — winning-pack check: five principles × judging criteria × baseline

**Snap · Learn AR with SPECS — Round 3** · written 2026-12-26 KST

This file checks Eye Level against the five winning practices from our hackathon playbook and
against the contest's official Stage Two criteria. It never dresses a plan up as a result:

- ✅ **verified** — covered by the unit tests in this repository (`npm test`)
- ⬜ **not built** — a Lens Studio 5.25 project does not exist yet
- 🎯 **to be measured** — filled only from real Lens Studio preview captures (with sample size,
  environment and date)
- ❓ **unverified** — an SDK behaviour we have not observed (see `lens-studio-adapter/README.md`)

## 1. Official Stage Two criteria (equal weight)

> **Design** — “Does the project deliver a complete, coherent product experience, not just a
> technical proof of concept?”
> **Innovation/Idea** — “How creative and novel is the concept and does the project differ from
> existing concepts?”
> **Presentation** — “Does the video clearly demonstrate the project working end-to-end? Does the
> pitch communicate what problem is solved, who it's for, and why it matters? Is the overall
> presentation easy to follow?”

## 2. Five principles → what Eye Level shows → evidence today

| # | Principle | Judging criterion | What Eye Level shows | Evidence today |
|---|---|---|---|---|
| ① | **One sharp pain, in one line** | Design · Presentation | “Almost everyone has measured twice — and still drilled in the wrong place.” (alone · both hands busy · a hole you cannot undo) — opening 0:00–0:04 | script ✅ (`docs/DEMO_SCRIPT_2MIN.md`) · preview recording ⬜ |
| ② | **Automatic · human approval · silence** | Design | **Automatic:** wall detection → 1:1 outline → 145 cm rail → 8 cm snap. **Human approval:** no nail dot until the pinch (`LOCKED`). **Silence:** one badge only; when aligned, nothing else. **Low-confidence simplification:** `Tracking paused` hides the outline and the nail dot on that frame | state machine + Rule of One ✅ 70 tests · preview capture ⬜ |
| ③ | **Failure → rule, remembered** | Innovation/Idea | Every stop records its cause (`confidence_below_pause` / `surface_lost`) in a 64-entry transition history; an interrupted placement is remembered (`requiresReconfirm = true`, `resumeTo = "CONFIRMED"`) → after recovery the lens **never auto re-locks**; one fresh pinch is required | ✅ implemented + regression tests (`tests/safe_guidance_regression.test.ts`) |
| ④ | **Baseline comparison + limits disclosed** | Innovation/Idea · Design | Baseline = “preset outline only, no snap, never stops” (phone screen) vs Eye Level — tables below; numbers are 🎯 until a preview capture exists; limits stated in the README | tables ✅ · measured numbers ⬜ |
| ⑤ | **Proof by trace, log, first 15 seconds** | Presentation | First 10 s: wall → 1:1 outline → 145 cm rail → `LOCKED` → `Tracking paused` (nail dot gone). Every transition is left in `SafeGuidanceMachine.history` with its reason and timestamp | script ✅ · preview recording ⬜ |

## 3. Baseline vs Eye Level

**Baseline definition:** a plain-screen guide — preset outlines only, no 8 cm snapping, and it
never stops guiding (a phone AR screen or a simple placement overlay).

| What is compared | Baseline: plain screen guide | Eye Level | Status |
|---|---|---|---|
| Where it draws | phone screen · one hand on the phone | 1:1 on the wall · both hands free | design |
| Eye-level reference | none (wearer's guess) | `145 cm` rail (floor → horizontal centre line) | design |
| Gap between frames | manual | `8 cm` auto snap | P1 design |
| Confirm | tap on the phone | pinch → `LOCKED` · nail dot only after | design · state machine ✅ |
| When tracking wobbles | outline stays / may show a wrong spot | **guidance stops** · `Tracking paused` · no nail dot | state machine ✅ (70 tests) · preview capture ⬜ |
| After tracking returns | — | never auto re-locks · fresh pinch required (`requiresReconfirm`) | ✅ tested |
| Alignment error vs the 145 cm rail | 🎯 to be measured | 🎯 to be measured | ⬜ |
| Manipulation steps to place 3 frames | 🎯 to be measured | 🎯 to be measured | ⬜ |
| Wrong nail point shown during tracking loss | 🎯 to be measured | **0 (guidance stops)** — state-machine invariant | ✅ unit tests · preview capture ⬜ |

**Measurement rule.** Rows marked 🎯 are filled only from real Lens Studio preview captures, with
sample size `n`, environment (Lens Studio 5.25 Interactive Preview, virtual room) and run date
recorded beside the number. No millimetre accuracy or “X % faster” claim is made before that.

## 4. Where the rule actually lives

- `src/safe_guidance.ts` — the state machine (`ALIGNING · CONFIRMED · PAUSED_LOW_CONFIDENCE · RECOVERING`),
  default thresholds `0.55 / 0.70 / 0.85 / 400 ms / 500 ms`, and **Rule of One**:
  `RULE_OF_ONE`, `validateRuleOfOne()`, `assertRuleOfOne()` — one badge, at most three labels,
  silence when aligned.
- `lens-studio-adapter/src/guidance_driver.ts` — turns tracking hits into confidence, runs the
  machine, builds the render model, and validates Rule of One on the surface that will actually
  be drawn (every frame).
- `tests/` — 70 tests: 28 original + 14 Rule of One + 11 Safe Guidance regression + 17 adapter.
