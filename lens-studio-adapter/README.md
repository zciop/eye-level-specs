# Eye Level — Lens Studio 5.25 adapter (scaffold)

**Status: scaffold — never compiled in Lens Studio 5.25.**
The pure driver in `src/` is real code: strict TypeScript, no Lens Studio imports, and
**17 Node tests** (part of the repository's 70). The `lens-studio/` files are the glue that
would bind it to SceneObjects — written against the public Lens Studio docs and the design
pack, **not yet opened by Lens Studio**.

## What is here

| Path | What it is | Verified? |
|---|---|---|
| `src/types.ts` | SDK-agnostic ports: `Vec3`, `WallHit`, `RenderModel` | ✅ `tsc --strict` + Node tests |
| `src/confidence.ts` | Tracking-confidence heuristic (ours — not an SDK value) | ✅ tested |
| `src/guidance_driver.ts` | `GuidanceDriver`: confidence → `SafeGuidanceMachine.update()` → `RenderModel` + Rule of One check every frame | ✅ 17 Node tests |
| `lens-studio/SafeGuidanceController.ts` | `@component` scaffold that writes the render model to SceneObjects | ❌ never compiled by Lens Studio 5.25 |
| `lens-studio/lens_studio_ambient.d.ts` | Minimal ambient declarations — our reading of the docs, **not** the official Lens Studio typings | ❌ unverified |

## Data flow

```
World Query hit (~5 Hz) ─┐
pinch / unlock events  ──┤  TrackingInput
"Simulate tracking drop" ┘        │
                                  ▼
                    estimateConfidence()      0.35 · recency + 0.65 · upright
                                  │           debug drop → confidence 0.40, no surface
                                  ▼
                  SafeGuidanceMachine.update()  →  GuidanceSnapshot
                                  │
                                  ▼
        RenderModel (badge · message · outline · rail · nail dot)
        + validateRuleOfOne(surface, snapshot)  — every frame
```

- `GuidanceDriver.update()` takes one `TrackingInput` per frame and returns a `HudFrame`:
  the snapshot, the confidence that was fed, the Rule of One surface, the Rule of One verdict,
  and the `RenderModel` the controller applies.
- `render.nailDotVisible` is true only in `CONFIRMED`; `render.outlineVisible` and
  `render.railVisible` are false while paused (`PAUSED_LOW_CONFIDENCE`).
- `surface.labels` counts **every** text item except the badge — the one-line message included.
  When `aligned: true`, labels and message are dropped and only the one badge stays.

## Confidence is ours, not an SDK value

The World Query Module returns a hit **position** and **normal**; it does not document a
0..1 confidence field. So "trustworthy" is defined here from three things the adapter can
observe:

1. **Is there a hit at all?** (`hit !== null`)
2. **How fresh is it?** depth refreshes at roughly 5 Hz — a hit older than `maxSampleGapMs`
   (500 ms) is treated as surface lost;
3. **Is the surface a vertical wall?** `upright = 1 − |n̂ · up|` (1 for a vertical wall,
   0 for a floor or ceiling); the normal must be at least `0.5` perpendicular to up
   (within 30° of horizontal).

```
confidence = clamp01(0.35 · recency + 0.65 · upright)      debug drop → 0.40
```

The **weights are a heuristic** (starting values from the design pack) and are meant to be
tuned in preview. The state machine's **thresholds are not touched**:
`pauseBelow 0.55` · `resumeAt 0.70` · `confirmAt 0.85` · `settleMs 400 ms` · `maxSampleGapMs 500 ms`.

**Preview stand-in.** The preview room is virtual, so real tracking never drops. The
"Simulate tracking drop" toggle (`debugDrop: true`) forces confidence `0.40` and
`surfaceFound: false` → the next frame is `PAUSED_LOW_CONFIDENCE`. The state machine's
reaction is real; the input is scripted. Label it on screen:
`preview stand-in: scripted tracking drop`.

## Copying into a Lens Studio project

| From this repository | To the Lens Studio project |
|---|---|
| `src/safe_guidance.ts` | `Assets/Scripts/SafeGuidance.ts` (logic unchanged — the tests are the reference) |
| `lens-studio-adapter/src/guidance_driver.ts` | `Assets/Scripts/guidance_driver.ts` |
| `lens-studio-adapter/src/confidence.ts` | `Assets/Scripts/confidence.ts` |
| `lens-studio-adapter/src/types.ts` | `Assets/Scripts/types.ts` |
| `lens-studio-adapter/lens-studio/SafeGuidanceController.ts` | `Assets/Scripts/SafeGuidanceController.ts` |

Import rewrites after copying (everything sits in one folder there):

- `SafeGuidanceController.ts`: `"../src/guidance_driver.ts"` → `"./guidance_driver"`
- `guidance_driver.ts`: `"../../src/safe_guidance.ts"` → `"./SafeGuidance"`,
  `"./confidence.ts"` → `"./confidence"`, `"./types.ts"` → `"./types"`
- `confidence.ts`: `"./types.ts"` → `"./types"`

Wiring that is still to be built in Lens Studio:

- World Query Module hit-test callback (`session.hitTest(rayStart, rayEnd, cb)`, ~5 Hz,
  SPECS only) → `controller.onWallHit(hit, getTime() * 1000)`
- Interaction Kit trigger end / the Lock control → `controller.onPinch()`
- Unlock / restart control → `controller.onUnlock()`
- "Simulate tracking drop" SIK toggle → `debugDropObject.enabled`

## Unknown SDK constraints (stated plainly)

| # | Unknown / constraint | Why it is still unknown | What we do about it |
|---|---|---|---|
| 1 | Does a World Query hit-test return hits in the Interactive Preview virtual room? | Docs say "SPECS fully supported"; examples assume Interactive Preview; the preview return values are unverified | First 30-minute experiment: log hits. If it fails, use an analytic preview stand-in (camera forward ∩ virtual wall plane) and disclose it |
| 2 | Surface classification `Wall` | Experimental API (may need Experimental APIs enabled) | Not required — the wall test uses `normal ⟂ up` only |
| 3 | Lens Studio 5.25 exact API signatures; TypeScript compiler vs decorators, imports, ambient types | Never compiled in Lens Studio; the ambient declarations are our own sketch | First build fixes signatures; `safe_guidance.ts` logic stays untouched (tests are the reference) |
| 4 | True 1:1 scale in the preview room | World units are cm by convention; the preview room's real scale is unverified | Debug ruler object + log in the capture |
| 5 | 145 cm measured from the floor in the preview room | The preview floor height is unverified | Rail parented to a world-floor anchor; log `1.45 m` |
| 6 | Spectacles tracking accuracy | No Spectacles hardware was used | Stated as a limit; no millimetre figure is claimed |
| 7 | Depth refresh ~5 Hz → latency | Documented | Recency term in the heuristic; fast motion becomes `Tracking paused` |
| 8 | Lens Studio sign-in issues | Reported by the contest | 5.25; fall back to 5.23.2 if sign-in is blocked |
| 9 | Confidence weights | Our design, not an SDK number | Tune in preview; thresholds fixed; "heuristic, not an SDK value" is stated in the README |
| 10 | Object Calibration in preview | Preview cannot reliably recognise a real reference object | P2; the preview trusts the room scale and says so |

## Not built yet

- The Lens Studio project itself (`.esproj`, `Assets/`, `Packages/`, `ProjectSettings/`) and `devpost/`
- World Query session wiring, Interaction Kit pinch wiring
- The preview recording, preview screenshots, and the baseline measurements
