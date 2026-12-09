# Filmer: camera, lens and light (v0.10)

7 December 2026 · branch `claude/determined-hawking-2w7832` · roadmap: `docs/roadmap/2026-12-07-closing-the-gap.md`

## Why

Wake films are shot by a mate on a board or a chase boat, three metres off the rider, low, on a wide lens. CABLED's footage looks like that and ours does not. Our default camera sits 7.8 m back and nearly 2 m up, so the rider is under a fifth of the frame height and the style we do have is too small to read. This is the biggest gap and the cheapest to close: the rider and board already hold up from 3 m, as the stills in the roadmap showed.

## What's there now

- `updateCamera(dt,snap)` with three modes cycled by `cycleCam()`: follow (7.8 m back, 1.95 m up, 52° vertical), long lens (24 m back, 19°), boat tower (34°).
- One post pass at the end (`post.finalMat`): slight chromatic aberration, bloom add, ACES, vignette, grain.
- One fixed light: `SUN` at about 30° elevation, a blue midday sky written as constants inside `SKY_GLSL`, `FOG_COLOR`, an environment map baked once from the sky.
- Spray and whitewater tuned to be seen from 8 m and more.

## Goals

1. **Filmer camera, the new default.** 3.2 to 3.8 m from the rider, lens 0.5 to 0.9 m above the water under it, 58° to 64° vertical field of view. Behind the rider and a little to the outside, so the boat and the wake sit behind them in frame.
   - **Leads the line.** The look target runs ahead of the rider along their velocity, so on a cut you see the wake coming, and the camera slides to the side the rider is heading for.
   - **Swings out for airs.** Off the wake the camera drops and swings to the landing side, so the trick reads against the sky, then settles back after the landing.
   - **Handheld.** Damped follow with a little lag and a small low-frequency sway. Sway and shake are off under `prefers-reduced-motion`.
   - **Stays dry and sane.** Always at least 0.3 m above `waterAt` under the lens, including on the wake. Never closer than 2 m to the rider. On a bail it eases back and up and keeps the rider in frame.
2. **Helmet camera.** From the rider's eyes, looking where they are heading, with the hands, handle, rope and board nose in view. The head is hidden in this mode so it does not clip.
3. **Keep the old ones.** Order on the camera button and `C`: Filmer, Classic (today's follow), Long lens, Tower, Helmet. A short name tag shows on change. The choice is remembered.
4. **Lens, in the existing final pass, no new passes.**
   - Fisheye: barrel distortion, strong on Filmer and Helmet, off on Long lens and Tower, light on Classic. Corners stay filled.
   - Speed blur: radial, grows with speed over boat speed and in the air, zero in the middle third so the rider stays sharp.
   - Lens drops: a few drops land on the glass when spray is thrown at the camera (a landing close by, a hard cut toward it), bend the picture behind them, slide down and clear in two or three seconds.
   - Taps are budgeted by quality tier: low has fisheye only; medium and high add blur and drops.
   - A "Lens effects" switch in settings turns blur and drops off. Fisheye belongs to the camera.
5. **Golden hour, the new default light, with midday kept.** A look is one table: sun direction, sun colour and strength, sky zenith and horizon, cloud colours, fog colour, fill light. `setLook(name)` applies it live (uniforms, lights, shadow, a re-baked environment map). Golden hour puts the sun low and ahead of the rider so spray is backlit from the filmer's side. A touch of Lobster pink in the horizon band is welcome; it should still read as a real evening. A "Light" choice in settings, remembered.
6. **Spray and whitewater that stand up at 3 m.** With the filmer in, retune drop size, sheet length and count for the near view, and stop the whitewater pattern smearing when the camera is low and close. (Second step, after the camera lands.)
7. **Checks that run headless.** `checkCamera()` in `tools/probe.js`, run by `tools/check.mjs`: per mode, through ride, cut each way, wake jump and landing, a bail: rider share of frame height (Filmer at least 35% riding upright; squatting through a hard cut or a landing the rider is about a metre tall and can drop to a quarter of the frame, which the check reports by phase), head and board inside the frame, lens above water, distance in range, no NaN in the camera matrix. `checkLook()`: every look applies without a shader recompile error and gives finite, different sky and fog colours.

## Non-goals

- Replay, photo mode, clip export (v0.17).
- Changes to physics, pose or scoring. The jump bench must not move.
- New HUD beyond the camera name tag (v0.14).
- Depth of field. Not worth a depth pass on a tablet.

## Anti-goals

- No extra full-screen passes and no bigger render targets. iPad first: medium must cost about what it does now.
- No camera that cuts through the rider, the boat, the rope's line of pull or the water.
- No lens effect that hides the landing. The middle of the frame stays clean.
- No `step()`-multiplied terms and no `sin()` of raw world position in shaders (see README: the NaN trap).

## Approach

**Camera.** Each mode is a small function that returns a target position, look point and field of view from the rider state; `updateCamera` damps toward it, clamps height against `waterAt`, applies roll and shake. Filmer works in the rider's frame: back along travel (boat axis, +z is forward), out by a side offset that follows the smoothed sign of lateral velocity, and blends to an "air" pose driven by `R.state==='air'` and height. The look target is the rider's hips plus velocity times a short lead time, limited so the rider stays inside the middle 60% of the frame.

**Lens.** `post.finalMat` gets `uFish`, `uBlur`, `uLensFx` and a small fixed array of drops (centre, radius, age). Distortion is applied to the uv first and every later lookup uses the distorted uv. Blur taps step toward the frame centre from the distorted uv. Drops offset the uv inside their radius by a lens-like normal. Tier variants are chosen by `#define` at material build, one material per tier, built up front so changing quality compiles nothing mid-ride.

**Light.** `LOOKS={golden:{...},midday:{...}}`. Sky colours move from GLSL constants to uniforms shared by the sky and the environment bake. `SUN` and `FOG_COLOR` are already shared by reference with the water, spray and fog, so they are mutated in place. `setLook` re-bakes the PMREM map, updates the lights and asks for a shadow update. Anything else that hard-codes a sky or haze colour (water shader, far shore, trees) is found and fed from the look.

**Order of work.** Camera and lens in one piece of work, light in another, in parallel. Spray and whitewater retune follows, judged through the new camera. Then settings wiring, README, version to v0.10.0.

## How we will know

- `node tools/check.mjs` passes, with the bench unchanged from v0.9.0.
- Stills at 16:9 and 4:3 (iPad) for each camera in both lights, looked at by eye for framing, clipping and white patches.
- Jo rides it on an iPad. Feel and frame rate on a real device are not something the headless checks can prove.
