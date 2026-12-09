# Board Feel Implementation Plan

**Goal:** A board you ride, not a point you steer: an edge you build, a heading of its own for slides and surface spins, presses, a handle you can pull and let out, and switch that costs something. Ships as v0.12.0.

**Architecture:** The rider stays a point mass on a rope. New board states (`edge`, `slide`, `press`, `reach`) live on `R` and integrate inside the existing 120 Hz substeps in `stepRider`. Grip and drag are taken across the board's real heading; the rope's length takes the handle. The air is untouched. The shown pose, spray and HUD read the new states. Checks are probe functions run by `tools/check.mjs`.

**Tech Stack:** three.js r186, plain scripts under `js/`, no build step, `tools/probe.js`, `tools/check.mjs`, `tools/jump_bench.py` (its tables are read by `benchAll` in the page).

**Spec:** `docs/superpowers/specs/2026-12-08-board-feel-design.md`

## Global Constraints

- The air does not change: rotation, grabs, landing rules, bail reasons, scoring.
- With no new input touched, only the progressive edge and the switch cost differ from v0.11.
- Bench ranges in `tools/jump_bench.py` are not widened to pass. The trick, crash and grab tables pass.
- Frame-rate independent: checks pass stepped at 60, 30 and 20 frames a second.
- iPad first: every new verb reachable on touch, with the fewest new buttons. v0.13 redoes the layout.
- No allocations per frame in the physics or pose path.
- No build step, no new downloads, no `package.json`.

## Review Focus

1. Speed and energy: nothing that pumps speed out of nowhere (slide in and out, handle in and out, press on and off, repeated).
2. Bails the player cannot read: an edge catch must follow a visible lean the wrong way.
3. State changes: takeoff from a slide or a press, landing switch, reset, bail, the wrap at 180 degrees. No snap in the board or the body.
4. The bench: a cut from 6 m still makes a real jump, by the same numbers.
5. Old controls: someone who only knows left, right and pop notices the edge and nothing else.

---

### Task 1: Probe and baseline

- [ ] `checkBoard()` in `tools/probe.js`, wired into `tools/check.mjs`, with the scripted moves and ranges in the spec. It fails on today's code, and the report says why.
- [ ] Baseline numbers for the full cut and the bench, kept for comparison.

### Task 2: Progressive edge and switch

- [ ] `edge` builds toward the input at a falling rate, releases fast; slower and a little less in switch.
- [ ] Bench targets and tables back inside their ranges by tuning the edge, not the ranges.

### Task 3: Slide, surface spins and the catch

- [ ] `slideIn` from the roll input while riding; `slide` and `slideVel`; the wrap at ±π flips `switchStance`.
- [ ] Grip and scrub from the board's real heading. Return spring to the nearest stable heading.
- [ ] Edge catch with the existing bail reasons; safe with no lean.
- [ ] Takeoff and landing take and leave a sane `slide`.

### Task 4: Press

- [ ] `pressIn` from up/down while riding; pitch on the board; grip, drag and slide rate follow.

### Task 5: Handle

- [ ] `handleIn`: `Shift`/`F` and `X`, gamepad X and B, two touch buttons. `reach` with arm strength; `applyRope` uses it.
- [ ] Pull and let out do what the spec measures, and cannot be pumped for free speed.

### Task 6: Body, spray and HUD

- [ ] The shown pose reads `slide`, `press` and `reach`; the board model takes yaw and pitch.
- [ ] Slide spray off the downstream side.
- [ ] HUD state words: line, edge percent and side, switch, press, slide.
- [ ] Callouts with small flat points for surface 180, surface 360 and a held butter slide.

### Task 7: Release

- [ ] Start card, help strip and README cover the new verbs on keys, pad and touch.
- [ ] Strips from the Filmer of each move. Version to v0.12.0.
