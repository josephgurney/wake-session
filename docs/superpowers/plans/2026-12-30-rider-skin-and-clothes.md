# Rider Skin and Clothes (v0.18) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the rider and crew skin that looks like skin, and clothes that hang on a body instead of being painted on it.

**Architecture:** `tools/build_rider.py` keeps the MakeHuman texture coordinates, reshapes the garments with a "hanging cloth" step and stores normals as bytes to free space. A new `tools/rider_textures.py` paints the maps into `assets/rider-tex.js`, which the game fetches after it is ready to play. A new `js/08a-rider-tex.js` gives every rider and crew material one-pixel stand-ins and swaps the real maps in without compiling a shader.

**Tech Stack:** three.js r186 (no build step, plain scripts), Python 3 with NumPy and Pillow through `uv`, Playwright 1.52 for `tools/check.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-30-rider-refinement-design.md` (sections Skin, Clothes, Quality levels, Budgets, Loading). Hair, faces, crew and movement are later plans.

## Global Constraints

- No change to physics, scoring, grab timing, bail rules or controls. The jump bench tables do not change by one value.
- Body A's and B's bone lengths and foot measurements stay exactly as they are (`RIDER_A` in `tools/probe.js`, compared to 1e-9).
- MPFB2 is pinned to commit `33c2ef9af463d4e3c245026dfb5e27902584102c`. Checked 30 December: it rebuilds all four of today's rider files byte for byte.
- `rider.js` and `rider-b.js` at most 1.6 MB each; aim for 1.35 MB or less, to leave room for v0.19. First load at most 2,233,624 bytes, as `checkRider` counts it. `rider-tex.js` at most 1,000,000 bytes.
- Triangles: 47,500 on the default rider, 47,495 on any other look. The 55,000 allowance is for v0.19's long hair, not this release.
- The game must run by opening `index.html` from disk. Every image ships as a data URL inside a `.js` file.
- Changing quality must not compile a shader. Nothing new is allocated per frame.
- Saved riders (`tyc-rider`) keep working; no id changes meaning.
- No figure is modelled on a real person. Reference photos in `tools/out/refs/` are never uploaded or committed. The Lobster mark is the only logo.
- Medium quality must meet every visual goal; touch devices start there. Frame time at the Filmer camera, on medium and high, grows no more than 10% on the same Mac.
- `prefers-reduced-motion` switches hem movement off.
- Commit messages end `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Nothing is pushed or merged without Joseph's yes.

**Commands used throughout**

```bash
export MPFB=/path/to/mpfb2   # a clone at the pinned commit, outside the repo
export PW=/path/to/node_modules/playwright   # version 1.52
alias rpy='uv run --no-project --with numpy==2.3.5 --with pillow==12.0.0 python'
rpy tools/build_rider.py --mpfb "$MPFB" & rpy tools/build_rider.py --mpfb "$MPFB" --body B & wait
rpy tools/test_rider_build.py --mpfb "$MPFB"
node tools/check.mjs
```

If a pinned package version is not available, pick the nearest one, confirm the unmodified script still rebuilds today's files exactly, and write that version in the README.

## Review Focus

1. **The texture file never arrives** (offline, blocked, 404): the game still starts and the rider still has brows, lips and shading. Test in Task 5.
2. **The player changes body or look while the textures are loading:** the new body gets the maps too. Test in Task 5.
3. **Auto quality steps up or down mid-ride:** no shader compiles and no stutter. Test in Task 5.
4. **Loose tops in tight poses:** no skin through the hoodie or tee on body B in a grab. Scratch trials reached 38 skin points through, against a limit of 8. Test in Task 4.
5. **The deepest skin tones, wet:** detail stays warm, not grey or chalky. Test in Task 6.

## File Structure

| File | Responsibility |
|---|---|
| `tools/build_rider.py` (modify) | Geometry: texture coordinates, byte normals, hanging cloth, garment shapes, hem weights |
| `tools/rider_textures.py` (create) | Paints the maps, writes `assets/rider-tex.js` |
| `tools/test_rider_build.py` (create) | Fast tests of both Python tools, plain `unittest` |
| `js/08a-rider-tex.js` (create) | `RTEX`: stand-ins, loading, swapping, quality; the skin and fabric shader pieces |
| `js/08-rider.js`, `js/18-rider-look.js`, `js/07-boat.js` (modify) | Use `RTEX` for rider and crew materials |
| `js/12-visuals.js`, `js/19-replay.js` (modify) | Step and record the hems |
| `tools/probe.js` (modify) | New `checkRider` rows, `riderSheet()` |
| `index.html`, `README.md` (modify) | Script tag, version, notes, credits |

---

### Task 1: Baseline and comparison sheets

**Files:** Modify `tools/probe.js` (beside `checkRider`), `tools/build_rider.py` (header comment only). Output to `tools/out/v0.17.3/` (ignored by git).

**Interfaces:**
- Produces: `riderSheet(kind, { light = 'midday', quality = 2 } = {}) -> { canvas, labels }`, exported from `tools/probe.js`. `kind` is one of `'faces' | 'tops' | 'tones' | 'bodies' | 'crew' | 'moves'`. It restores the camera, look, quality and light it found.

- [ ] **Step 1: Get a clean baseline.** On 30 December the full check failed twice on unmodified v0.17.3. Two failures start it; both also happen with the check run on its own:
  - `checkRider`: in the Simple scheme, the gamepad's B does not register as shutting the Rider screen. If that leaves the screen open and the game paused, it explains the failures that follow in `checkRider`, `checkFlick` and `checkTricks`: `checkFlick 844x390` passes on its own and fails after `checkRider`.
  - `checkClips`: no clip comes back although the encoder gave 105 frames of 105.

  Find each cause with superpowers:systematic-debugging, in the real browser as well as headless, to tell a fault in the game from a fault in the check or the old Chromium. Fix a check or a small game fault in its own commit; tell Joseph about any fault a player would meet. Do not loosen a check to make it pass. Then run `node tools/check.mjs --json tools/out/v0.17.3/check.json`. Any failure left must be listed here with its cause.
- [ ] **Step 2:** Add `riderSheet`. Cells are 500 px square, four across, labelled. Cameras:
  - `faces`: head from (-0.5, 0.1, 0.75) at 30°, with and without shades, short and long hair, plus both from behind.
  - `tops`: the four tops, front from (-1, 0.1, 1.5) and back from (1, 0.1, -1.5) at 46°.
  - `tones`: the six skin tones, dry then wet (`R.wet = 1`), tee, same front camera.
  - `bodies`: A and B in the default look and the hoodie, front and back.
  - `crew`: each `CREW` member from 1.35 m in front.
  - `moves`: `poseRider` frames for cruise, hard heelside, pop at 0.17, 0.5 and 0.83 s, touchdown and 0.3 s after, plus the melon grab.
- [ ] **Step 3:** Save all six sheets at medium and at high into `tools/out/v0.17.3/`, and the result of `bestGpu()` at the Filmer camera on medium and high.
- [ ] **Step 4:** Write the pinned MPFB2 commit into the `git clone` instructions at the top of `build_rider.py` and in the README's rider section.
- [ ] **Step 5:** Commit: `Rider: comparison sheets and a pinned body source`.

### Task 2: Texture coordinates and smaller normals

**Files:** Modify `tools/build_rider.py` (`load_obj`, `subdivide`, `shell`, `submesh`, `add_part`, `write_glb`). Create `tools/test_rider_build.py`.

**Interfaces:**
- Produces: `load_obj(path) -> (verts, faces, groups, uv, uv_faces)`; `split_seams(pos, nrm, col, w, tris, corner_uv) -> (pos, nrm, col, w, tris, uv)`, where `corner_uv` has shape `(len(tris), 3, 2)`. Parts carry a sixth item, `uv` (float array or `None`). Shipped `uv` is the MakeHuman atlas on `skin`, `shorts`, `vest`, `tee`, `wetsuit`, `hoodie`, with V flipped to glTF's convention. The eyewear's own coordinates are unchanged.

- [ ] **Step 1: Write the failing tests**

```python
def test_split_seams_keeps_the_surface(self):
    # two triangles share an edge, and the atlas cuts along it
    out = split_seams(P4, N4, C4, W4, np.array([[0, 1, 2], [0, 2, 3]]), CUT_UV)
    self.assertEqual(len(out[0]), 6)                       # only the two seam vertices double
    np.testing.assert_allclose(out[0][out[4]], P4[[[0, 1, 2], [0, 2, 3]]])
    np.testing.assert_allclose(out[5][out[4]], CUT_UV)

def test_every_mapped_part_has_uv_in_range(self):          # both bodies
    for name in ("skin", "shorts", "vest", "tee", "wetsuit", "hoodie"):
        uv = self.parts[name][5]
        self.assertTrue(((uv >= 0) & (uv <= 1)).all(), name)

def test_measurements_are_unchanged(self):                 # both bodies, against assets/*.glb at v0.17.3
    self.assertEqual(self.extras, KNOWN_EXTRAS[self.body])
```

- [ ] **Step 2:** Run the tests. Expected: fail, `split_seams` not defined.
- [ ] **Step 3:** Implement. Carry texture coordinates per quad corner through `subdivide` (midpoints average the corner values within that quad) and split only at the end, after smoothing and normals, so a seam never opens or shades differently.
- [ ] **Step 4:** In `write_glb`, store `NORMAL` as normalised signed bytes with a 4-byte stride and `TEXCOORD_0` on the mapped parts as normalised unsigned shorts. Declare `KHR_mesh_quantization` in `extensionsUsed` and `extensionsRequired`. Scratch trial: this cut `rider.js` from 1,342,274 to about 1,132,000 bytes before texture coordinates, and three.js loaded it as is.
- [ ] **Step 5:** Run the tests, rebuild both bodies, run `node tools/check.mjs`. Expected: same results as Task 1. The stills must look the same as the baseline.
- [ ] **Step 6:** Commit: `Rider model: texture coordinates, and normals in a third of the space`.

### Task 3: Shorts, tee and wetsuit that hang properly

**Files:** Modify `tools/build_rider.py`; test in `tools/test_rider_build.py`.

**Interfaces:**
- Produces: `hull_reach(xz, angles) -> distances` (from the origin to the convex hull of 2D points along each angle, `angle = atan2(x, z)`); `hang(cloud, axis, top, bottom, taper, step=0.01, spokes=72) -> rho_at(points) -> (centres, offsets, radii, cloth_radii)`; `shell(..., hung=None)` where `hung(base, normal, pos) -> pos` runs after the shrink-wrap and before `detail`.

- [ ] **Step 1: Write the failing tests**

```python
def test_hull_reach_bridges_a_hollow(self):                # a square with a dent in its front
    self.assertAlmostEqual(hull_reach(DENTED_SQUARE, np.array([0.0]))[0], 1.0, places=6)

def test_cloth_never_pulls_in_faster_than_its_taper(self):
    r = [rho(np.array([[0.2, y, 0.0]]))[3][0] for y in (1.3, 1.2, 1.1)]
    self.assertGreaterEqual(r[1], r[0] - 0.1 * taper - 1e-9)

def test_tee_hem_is_level(self):                           # both bodies: the lowest opening of the tee
    self.assertLess(np.ptp(hem_loop(self.parts["tee"])[:, 1]), 0.012)

def test_tee_clears_the_stomach(self):                     # bridged, not shrink-wrapped
    self.assertGreater(median_gap("tee", y=(0.98, 1.12)), 0.012)

def test_wetsuit_stays_under_the_shorts(self):
    self.assertEqual(points_outside("wetsuit", "shorts", y=(0.96, 1.05)), 0)
```

- [ ] **Step 2:** Run them. Expected: fail.
- [ ] **Step 3:** Implement `hull_reach` and `hang`. Each 1 cm slice takes the convex hull of the body there, and no slice is tighter than the one above less `taper * step`. **Leave out fingers as well as arms** from the body points: the hands rest beside the hips, and counting them turns the tee into a tutu.
- [ ] **Step 4:** Tops: drop the `thighs < 0.3` test from `top_region`, which is what cuts the leotard curve. The hem sits about 8 cm above the crotch, so it can go straight round. Settle the hem loop onto one height, and move part of its thigh weight onto the pelvis so a raised knee does not drag a corner up. The tee stands 1 cm off the hull, growing to 2.2 cm at the hem, with a few shallow folds.
- [ ] **Step 5:** Shorts: `subdiv=1`, hung from each leg's own axis below the crotch, flaring to a loose hem at the present height above the knee. Keep the coloured panel and its two tints. Add a waistband and a drawcord. At most 7,800 triangles.
- [ ] **Step 6:** Wetsuit: 5.5 mm everywhere, so it tucks inside the shorts. The present flare at the waist is what causes the dark patch on the stomach. Smooth out the abdominal muscles and keep the panel seams.
- [ ] **Step 7:** Run the Python tests, rebuild, then `checkRider`. Expected: `no skin through any top` passes for the tee and wetsuit in all four poses on both bodies.
- [ ] **Step 8:** Commit: `Rider clothes: shorts, tee and wetsuit that hang instead of cling`.

### Task 4: Hoodie, vest and boots

**Files:** Modify `tools/build_rider.py`, `js/18-rider-look.js:81-88` (print position); test in `tools/test_rider_build.py`, `tools/probe.js`.

**Interfaces:**
- Consumes: `hang`, `shell(hung=...)` from Task 3.
- Produces: extras `hoodPrintDrop` (metres the hoodie's back print sits below the other tops'), passed to `lookTintMat(m, neckY, { print = true, printDrop = 0 } = {})`.

- [ ] **Step 1: Write the failing tests**

```python
def test_vest_foam_depth(self):
    self.assertTrue(0.020 <= median_gap("vest", y=(1.10, 1.30)) <= 0.030)
    self.assertGreaterEqual(groove_depth("vest"), 0.010)

def test_print_clears_the_hood(self):
    self.assertLess(self.neck_y - 0.112 - self.extras["hoodPrintDrop"] + PRINT_HALF_HEIGHT, hood_bottom_y(self.parts))

def test_triangle_budgets(self):
    self.assertLessEqual(default_look_triangles(self.parts), 47500)
    self.assertLessEqual(len(self.parts["hoodie"][4]), 9000)
```

- [ ] **Step 2:** Run them. Expected: fail.
- [ ] **Step 3:** Hoodie: hung 1.8 cm off the hull; ribbed cuffs and hem that draw in; a raised front pocket; a real hood lying as an open, folded pouch on the upper back, replacing the ruffle.
- [ ] **Step 4:** Fix the hoodie's skin points. The ones found on body B are on the side of the chest and upper arm, where the arm presses the trunk. Fade the hanging step out over 4 cm at the arm's root and thin the cloth under the arm. **Do not raise the check's limit of 8 or change what it counts.**
- [ ] **Step 5:** Vest: separate raised foam blocks with grooves at least 1 cm deep, a rolled edge at the neck, arms and waist, a zip, and two webbing straps with buckles (at most 1,200 new triangles). It keeps its yoke, side panels and tints.
- [ ] **Step 6:** Boots: tongue, padded cuff and two closure straps (at most 900 new triangles). The sole does not move: `soleDepth` stays exact.
- [ ] **Step 7:** Move the hoodie's back print down by `hoodPrintDrop`, same size.
- [ ] **Step 8:** Rebuild, run the Python tests and `checkRider`. Update the row for the default rider's triangle count to the new number, with the 47,500 limit beside it. Expected: all pass, on both bodies.
- [ ] **Step 9:** Commit: `Rider clothes: a proper hood, foam vest blocks and strapped boots`.

### Task 5: Load and swap the textures

**Files:** Create `js/08a-rider-tex.js`. Modify `index.html` (script before `08-rider.js`), `js/08-rider.js` (`riderMaterial`), `js/18-rider-look.js` (`lookTintMat`), `js/07-boat.js` (`dressCrew`), `js/05-water.js` (`setQuality`), `js/16-main.js` (after `bootDone`), `tools/probe.js`.

**Interfaces:**
- Consumes: `window.WAKE_RIDER_TEX = { skinC, skinN, skinM, fold, fabric, pore }`, data URLs, from Task 6. Until then, use a test file of flat 4 px images.
- Produces:
  - `RTEX = { state: 'waiting' | 'ready' | 'failed', tex: {…}, mats: Set, uBaked: { value: 1 } }`
  - `rtexBind(material, kind, { stubble = 0 } = {})`, `kind` in `'skin' | 'knit' | 'woven' | 'neoprene'`; `rtexRelease(material)`
  - `rtexLoad() -> Promise<boolean>`; `rtexQuality(q)`
  - `riderMaterial(o, neckY, { wet = true, print = true, stubble = 0 } = {})`

What each image holds: `skinC` colour (sRGB, a multiplier stored at 0.8 so it can also brighten); `skinN` normal; `skinM` red = stubble, green = roughness, blue = where water beads; `fold` cloth normal in the body atlas; `fabric` three tiling heights, red knit, green woven, blue neoprene; `pore` one tiling height.

- [ ] **Step 1: Write the failing `checkRider` rows**

```js
row('the textures are not part of the first load', !firstLoadList.includes('assets/rider-tex.js') && texRequestedAfterBoot, ...);
row('rider-tex.js is at most 1.0 MB', texBytes <= 1e6, ...);
row('swapping the maps in compiles no shader', programsAfter === programsBefore, ...);
row('every quality level uses the same shaders', new Set(programsAt012).size === 1, ...);
row('with no texture file the rider keeps the painted face', RTEX.state === 'failed' && RTEX.uBaked.value === 1 && R.state === 'riding', ...);
row('a body chosen while the textures load gets them too', LOOKP.skin.material.map === RTEX.tex.skinC, ...);
row('the crew share the rider\'s textures', CREW.every(F => F.mesh.skin.material.map === RTEX.tex.skinC), ...);
```

- [ ] **Step 2:** Run `checkRider`. Expected: these fail.
- [ ] **Step 3:** Implement `RTEX`. Every bound material gets its map slots filled with one-pixel stand-ins when it is made, so the shader is complete from the first frame. Swapping only replaces texture objects; never set `needsUpdate` on a material. (Checked in scratch: 45 programs before and after.)
- [ ] **Step 4:** Skin: `complexion()` stays in the vertex colours as the stand-in, faded out by `uBaked` going from 1 to 0 in the frame the maps arrive. Nothing is ever drawn twice, and a failed download keeps a full face. Pores come from `pore` in rest-pose coordinates; water beads use the present wet value; stubble is 1 on body A and 0 on body B.
- [ ] **Step 5:** Fabric: read the weave from the height tile in rest-pose metres, using the dominant axis of the rest normal, and bend the normal from screen-space slopes, so it needs no second set of coordinates. Fade it out with distance.
- [ ] **Step 6:** Crew: replace `dressCrew`'s own `cloth()` materials with `riderMaterial(..., { wet: false, print: false })` and the same tints. Stubble: DJ Poorly P 1, spotter 0.4, mate 0. Colours, shades and headgear stay as they are.
- [ ] **Step 7:** `rtexLoad()` runs once after `bootDone()` through `lookLoadScript`, decodes the images off the main path, uploads one a frame and then swaps them all in the same frame. `rtexQuality`: high uses full maps; medium uses half-size maps and a shorter fabric fade; low uses the colour map only, with the others back on stand-ins.
- [ ] **Step 8:** Add `js/08a-rider-tex.js` to `checkRider`'s first-load list. Run the check, then open `index.html` straight from disk and confirm `RTEX.state` is `'ready'` with no tainted-image error.
- [ ] **Step 9:** Commit: `Rider textures load after the game is ready, with stand-ins until then`.

### Task 6: Paint the skin, folds and fabric

**Files:** Create `tools/rider_textures.py`, `assets/rider-tex.js` (generated). Test in `tools/test_rider_build.py`, `tools/probe.js`.

**Interfaces:**
- Consumes: `load_obj`, `macro_targets`, `load_target`, `complexion`, `BODIES` from `build_rider.py`; the image layout from Task 5.
- Produces: `atlas(size, uv, uv_faces, values) -> (image, covered)`, which draws per-vertex values into the body atlas; `paint_all(mpfb) -> dict[str, PIL.Image]`; `write_js(path, images)`.

- [ ] **Step 1: Write the failing tests**

```python
def test_atlas_interpolates(self):                         # a triangle with values 0, 1, 1
    self.assertAlmostEqual(image_at_centroid, 2 / 3, delta=0.02)

def test_no_seam_shows(self):                              # colours either side of every cut agree
    self.assertLess(max_seam_step(images["skinC"]), 4)     # of 255

def test_tiles_wrap(self):
    for name in ("fabric", "pore"):
        self.assertLess(edge_step(images[name]), 1.5 * inner_step(images[name]))

def test_size_and_repeatability(self):
    self.assertLessEqual(len(js), 1_000_000)
    self.assertEqual(js, build_again)
```

- [ ] **Step 2:** Run them. Expected: fail, module not found.
- [ ] **Step 3:** Implement `atlas`: draw each body triangle in texture space, then grow the colours 8 px past every island's edge so small mip levels do not bleed. Give every texel its rest position and normal; all painting is a function of those.
- [ ] **Step 4:** `skinC`, 1024 px: `complexion()`'s flush at finer detail, soft mottling, sharp brows made of short strokes, lips with a defined edge, paler palms and soles, redder knuckles. `skinM`, 1024 px: stubble follicles on the jaw and upper lip; oilier nose and forehead; duller elbows and knees.
- [ ] **Step 5:** `skinN`, 1024 px: take height from the difference between MakeHuman's most muscular body and ours, along the skin's normal, with the broad shape filtered out. Add collarbones, knee and elbow creases and knuckles. Body B uses the same map at 0.6 strength.
- [ ] **Step 6:** `fold`, 1024 px: creases at the hip and crotch for the shorts, drape from chest and shoulder for the tops; shorts own the atlas below the waist and tops above it. `fabric` and `pore`, 256 px, tiling.
- [ ] **Step 7:** Save as WebP. Scratch estimate at quality 60 to 80: about 230 kB colour, 300 to 450 kB normal, 170 kB for `skinM`, all as data URLs. If the file goes over the limit, drop `fold` to 512 px first, then lower quality. Never drop `skinN`'s size.
- [ ] **Step 8:** Add a `checkRider` row for the deep tones: for `brown` and `deep`, dry and wet, average lit cheek colour keeps red > green > blue, and saturation is no lower than 85% of the same tone's in v0.17.3.
- [ ] **Step 9:** Compare the `faces`, `tones`, `tops` and `crew` sheets with the baseline on medium. Tune until all six tones read as skin at the close-up camera. If painted fabric does not convince, Higgsfield may supply tiling source images: at most 12 credits in total, no reference photos uploaded.
- [ ] **Step 10:** Commit: `Rider skin, cloth folds and fabric, painted at build time`.

### Task 7: Hems that move

**Files:** Modify `tools/build_rider.py`, `js/08-rider.js`, `js/12-visuals.js:115`, `js/18-rider-look.js`, `js/19-replay.js`; test in `tools/probe.js`.

**Interfaces:**
- Produces: `TEXCOORD_1` on `shorts`, `tee`, `hoodie`: x = hem weight, 0 at the body to 1 at the hem (0 on the hoodie's ribbed hem), y = 0 trunk, 0.5 left leg, 1 right leg. `HEM = { x: Float32Array(9), v: Float32Array(9) }`; `hemStep(dt, snap)`; shared uniform `uHem` (three vectors, metres, in the bone's own rest frame).

- [ ] **Step 1: Write the failing rows**

```js
row('the hems move in a hard cut and settle when still', cutPeak > 0.004 && restAfter2s < 0.0005, ...);
row('a hem never moves more than 2 cm', maxOffset <= 0.02, ...);
row('no thigh comes through the shorts in a cut, a grab or a fall', legPokes <= 8, ...);
row('low quality and reduced motion hold the hems still', lowPeak === 0 && reducedPeak === 0, ...);
```

Add to `checkClips`: a replayed frame's nine hem values match the live ones within 1e-4 m, and leaving the replay restores them exactly.

- [ ] **Step 2:** Run both checks. Expected: the new rows fail.
- [ ] **Step 3:** Implement `hemStep`: one damped spring each for the trunk and the two legs, driven by the change in speed of the pelvis and thigh bones plus the riding wind, clamped to 2 cm. It snaps on a reset or a cut, and sub-steps long frames. No objects made per frame.
- [ ] **Step 4:** Move vertices by `uHem` times the hem weight before skinning. The shadow does not follow; at 2 cm it is not visible.
- [ ] **Step 5:** Replay: add nine floats to the frame layout in `replayLayout`, `replayRecord` and `replayPose`, and to the snapshot restored on closing. The recording stays under its 4 MB limit.
- [ ] **Step 6:** Run `checkRider`, `checkPose` and `checkClips`. Expected: pass, with `checkPose`'s limits unchanged.
- [ ] **Step 7:** Commit: `Rider hems swing, and replays show it`.

### Task 8: Full check, words and handover

**Files:** Modify `index.html` (`.ver` and the `rider.js?v=` tag), `README.md`, `docs/rider-comparison.png`, `docs/superpowers/specs/2026-12-30-rider-refinement-design.md` if anything built differs from it.

- [ ] **Step 1:** Run `node tools/check.mjs` in full. Expected: no failure that was not in Task 1's baseline, no page errors, bench tables identical.
- [ ] **Step 2:** Measure `bestGpu()` at the Filmer camera on medium and high, on the same Mac with nothing else running. Expected: within 10% of Task 1. If over, shorten the fabric fade, then halve the `fold` map.
- [ ] **Step 3:** Play it for real: from a server and from disk, both bodies, every top, a fall, a replay and a saved clip.
- [ ] **Step 4:** Make before-and-after sheets for all six kinds on medium, and replace `docs/rider-comparison.png`.
- [ ] **Step 5:** Set the version to `v0.18.0` in both places in `index.html` and in the README's "Run it" section. Update the README's rider, materials, file table and credits sections, including the `uv` commands and the pinned commit.
- [ ] **Step 6:** Commit: `Rider skin and clothes (v0.18.0)`. Show Joseph the sheets and ask before pushing or opening a pull request.
- [ ] **Step 7:** Joseph plays it on the iPad. The quality level it settles on must be the same as, or better than, the one v0.17.3 settled on. v0.19 does not start until Joseph says yes.
