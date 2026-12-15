# Your rider (v0.16): design

Date: 15 December 2026. Follows the roadmap (`docs/roadmap/2026-12-07-closing-the-gap.md`, v0.16).

## Why

Everybody rides the same rider today: one body, one red vest, one white helmet, one pair of pink Lobsters. The rival lets you dress a character. We can do that and one thing they cannot: let you pick your Lobsters. Identity is what makes a clip worth sharing (v0.17), so it goes first.

## What the player gets

A **Rider** screen, opened from a "Rider" button beside "Tricks" and from settings. The game pauses, the camera orbits the rider standing on the board on the water, and a panel lets you choose. Every choice shows on the rider at once. Close it and ride as that rider. It is saved in the browser and comes back next time.

Choices, in this order on the panel:

1. **Body:** two builds from the existing build script, A (the current one) and B (a second, clearly different build: female, lighter frame).
2. **Skin:** six tones, light to dark.
3. **Top:** impact vest (today's), tee, long-sleeve wetsuit top, hoodie. Each in six colours.
4. **Shorts:** boardshorts in six colours (the stripe follows a matching accent).
5. **Head:** helmet, cap, bucket hat, short hair, long hair. Helmet, cap and hat in six colours; hair in five.
6. **Lobsters:** frame colour (six) and lens colour (six), or none. This row is first-class: it has the Lobster logo on it and the biggest swatches.
7. **Board:** five graphics, drawn in code on the board's deck and base.
8. **Surprise me:** a random rider. **Back to the crew look:** today's default.

The default rider is exactly today's rider. A player who never opens the screen sees no change.

## How it is built

- **Model.** `tools/build_rider.py` learns to write named, switchable parts instead of one fixed outfit. Each top and each headwear is its own primitive (its own material name), grown from the body surface as the vest and helmet are now. Skin that only some outfits hide becomes its own skin part, shown when the outfit over it does not cover it. Colour that the player chooses is no longer baked: vertex colours carry only shading detail and trim in neutral tones, and the game sets each material's colour at run time. Fixed trim (waistband, seams, boot soles) stays baked.
- **Two bodies, one loaded.** One asset per body (`assets/rider.js` stays body A; body B is a second file). Only the chosen body is fetched, by adding its script tag at start-up, so the first load does not grow by more than 10%. Both bodies share the bone names and the pose code; foot measurements still come from each GLB's extras.
- **Look data.** One table in a new `js/18-rider-look.js`: the lists above, each entry with an id, a label and its colours, plus `LOOK` (the current choice), `lookApply()`, `lookSave()`, `lookLoad()`. Saved under `tyc-rider` as ids, not colours, so a later change to a colour reaches saved riders. An unknown id falls back to the default for that row.
- **Lobsters.** Frame and lens colours are a data table with plain colour names. The real range's names and colours can be dropped into that table later without touching code. Do not invent product names.
- **Board graphics.** The board is already built in code. A graphic is a function of position on the deck and base that returns a colour; five of them, navy, yellow and pink led, one of them today's.
- **Cheap cloth.** Long hair and the hoodie's hood get one or two sprung bones each, driven by the head's and chest's movement, settled when still, and never through the body. If this cannot be made to look right in the time, ship long hair and the hood rigid and say so.
- **Wet look, ragdoll, helmet camera, wake and spray** all carry on working for every part. The helmet camera with no helmet sits where the forehead is.

## iPad first

The panel is a sheet on the right third at 1024x768, rider on the left two thirds. On a phone in landscape (844x390) the panel is the right half and scrolls; rows are swatches at least 44 px across. Thumb reachable close button. No text entry anywhere.

## Out of scope

Wakeskate, a second lake, names or accounts, anything that costs money, real product names, uploading images.

## Check: `checkRider()`

Added to `tools/probe.js` and run by `tools/check.mjs` at both sizes where it is about the panel.

- The default look is today's rider: every existing check's numbers are unchanged, and a still of the default from four cameras matches v0.15 within noise.
- Every entry of every row applies without an error, on both bodies (each row walked once per body, plus 40 random riders).
- Save, reload, and the same rider comes back. A junk or old saved value falls back to the default without an error.
- Parts: with any top and any headwear, exactly one top and at most one headwear are visible, and the right skin parts are.
- Skin does not poke through: for each top on each body, in the riding pose, a deep tuck, a grab and a raley stretch, no skin vertex under a garment lies outside that garment's surface.
- Bone lengths and foot measurements: body A's are today's exactly. Body B rides, edges, jumps and lands (one bench jump within the existing ranges).
- Size: first load grows by no more than 10%; each rider asset is no more than 1.6 MB as `.js`; the rider's triangle count with any outfit is no more than 1.25 times today's.
- Panel: opens and closes from the button, by `R`-free key (pick one that is not taken) and on a gamepad; every swatch is at least 44 px; nothing off screen at either size; the game is paused while it is open and nothing scores.
- No per-frame allocation from the look code or the sprung bones.

## Pictures to hand back

A sheet of twelve riders (six per body) covering every top and every headwear, front three-quarter view; the panel open at 1024x768 and 844x390; body B riding, in a grab and in a fall; long hair and the hood in a hard cut (two frames each).
