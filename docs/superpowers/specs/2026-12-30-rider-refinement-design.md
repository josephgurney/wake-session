# Rider refinement: skin, clothes, hair, faces, crew and movement

30 December 2026 · branch `rider-refinement` (off main at v0.17.3) · status: approved by Joseph, 30 December 2026

## Why

Joseph's words: "refine the riders and their clothes. Their hair and skin, facial features and body movements all need refinement." The Filmer camera, the close-up rider view and saved clips all put the rider large on screen, and up close they read as smooth plastic figures in painted-on clothes. The boat crew are always in shot from the stern and look like seated dummies.

Joseph supplied eight riding clips and 48 photos. They are in `tools/out/refs/` (ignored by git) on Joseph's Mac only.

## What's there now (v0.17.3)

Checked in the running game on 30 December, midday light, high quality.

- **Skin:** `complexion()` in the build script paints flushed cheeks and joints, shading and a five o'clock shadow (body A) into the vertex colours, but they are too coarse to show much. No texture maps, pores or fine muscle detail. Reads as plastic.
- **Faces:** eyes, brows and lips are vertex colours. Every figure with body A, crew included, has the same face. Nothing on the face moves.
- **Hair:** short hair is a smooth shell with a hard edge, like a swimming cap. Long hair is a smooth shell with thick rope-like strands hanging from it, rigid.
- **Clothes:** tee, hoodie and wetsuit are offsets of the body surface, so chest and stomach muscles show through. The tee and hoodie end in a leotard-like curve. No folds, hems or fabric weave. The hood is a small ruffle behind the neck. The wetsuit has a torn dark patch across the stomach where the shorts or skin show through. The vest has panels and a zip but is thin. The shorts are tight tubes that never move.
- **Crew:** three copies of body A in tees. The pose is solved once; only heads move. They wear wake boots in the boat. The spotter's hands hang in the air over the seat back.
- **Movement:** v0.11 "Loose" already did the big work (posture table, springs, five-beat jumps, landing quality, idle motion). In one popped jump the rider stood tall off the lip, tucked, and absorbed the landing. Against the footage, what's left is degree: the heelside is less seated, the board stays flatter in the air, the shoulders turn less, and an ordinary landing is shallower and over sooner.

An earlier comparison was made against v0.9.0 by mistake. Its findings about movement are void.

## What the footage shows

- **Heelside:** hips low and well back, near seated on a hard cut; chest up; handle in by the front hip; front leg longer than the back.
- **Relaxed riding:** often one hand on the handle, the other hanging loose, relaxed and open.
- **Air:** knees up toward the chest, board tilted and tweaked, shoulders turned against the hips, free arm out.
- **Landing:** deep knee bend with the chest folding over, the free hand reaching for the water, then an unhurried rise.
- **Vest:** thick foam in separate blocks with grooves between, a stiff edge that stands off the shoulder and waist, buckles or a zip.
- **Shorts:** loose to just above the knee. Wet fabric clings on the thigh and creases at the hip and crotch; the hem stands away from the leg.
- **Skin:** highlights broken up by pores and water drops; forearm, calf and shoulder definition; redder knees and elbows; stubble.
- **Hair:** wet hair clumps into locks with see-through ends, streams behind the head and lifts in the air.
- **Crew:** slouched, an arm along a seat back or braced on the screen, bare feet, one waving, heads and shoulders turned to the rider.

## Goals

1. **Skin that looks like skin** at the close-up view's distance: broken-up highlights, muscle definition, colour variation, brows, lips, stubble on body A, wet beading. All six tones look right, not just the medium one.
2. **Clothes that look worn over a body:** each garment has its own shape, thickness, hems and folds. No muscles printed through a tee, no leotard hem, no holes.
3. **Hair that looks like hair:** broken edges, visible strands, and movement for long hair.
4. **Faces with some life:** blinking, effort on a hard cut and landing, a grin after a landed trick, a wince in a fall. Crew members have visibly different faces.
5. **A crew that's in the boat with you:** relaxed poses, small constant movement, bracing, and reactions to what the rider does.
6. **Movement nudged to the footage** where it still differs.

## Non-goals

- Any change to physics, scoring, grab timing, bail rules or controls.
- New garments, bodies, headwear, Lobster styles or options on the Rider screen.
- Motion capture from the clips, or full cloth or strand simulation.
- New boat, board, water or lighting work.
- A realistic close-up of a mouth talking, tongue or teeth.

## Anti-goals

- **Real people.** No figure is modelled on anyone in the photos or clips. The references guide kit, posture and materials. They are never uploaded to Higgsfield or any other service, and never committed.
- **Other brands' logos** on kit. The Lobster mark is the only one.
- **Uncanny faces.** If an expression looks odd, make it smaller or leave it out.
- **A slower game on an iPad**, or a visibly longer wait to start.
- **Losing Lobster's look.** Kit stays bold and bright. Lobsters stay the clearest thing on the face.

## Constraints

- No build step for the game. It must still run by opening `index.html` from disk. Browsers block images loaded from disk from being used as textures, so every image ships as a data URL inside a `.js` file, as `assets/lobster-wordmark.js` does.
- `tools/build_rider.py` stays plain Python and NumPy, and deterministic. Texture painting may add Pillow at build time. Pin the MPFB2 clone to a commit that rebuilds today's bodies to the same measurements, and write that commit in the script and README (my call).
- Everything shipped must be CC0, made here, or generated on Joseph's own account. Check the licence of every outside source before using it and record it in the README's credits.
- Saved riders (`tyc-rider`) keep working. No id changes meaning.
- Replays (`js/19-replay.js`) rebuild a ride from recorded state. Anything new that moves (hair, hems, expressions, crew) must be recorded or worked out from what is recorded, and restored exactly on the way out. Nothing new is allocated per frame.
- Rider tints still work: garments take two colours at run time, and skin tone is a run-time choice.
- `prefers-reduced-motion` calms idle movement, as now.

## Approaches

1. **Refine our rider (Joseph's pick).** Keep the MakeHuman body, skeleton, wardrobe system and pose code. Add texture maps, reshape garments, rebuild hair, add face shapes, bring the crew to life and tune posture. Most hand work and a bigger download; every grab, spin, fall and saved look carries on working.
2. **Movement first, look later.** Rejected by Joseph's pick. The v0.17.3 comparison supports that: the look is now further behind than the movement.
3. **New characters** from Higgsfield or a library. Faces could improve faster, but clothes come fused to bodies, the wardrobe would be lost, and every pose and grab would need re-fitting.

Joseph picked 1 on 30 December, from a description that used the v0.9.0 comparison. The approach is unchanged; the order now puts the look first and movement last.

## Design

### Skin

- `load_obj` keeps the MakeHuman base mesh's own texture coordinates, and the skin part exports them. Both bodies share the mesh, so one set of maps serves both bodies and all the crew.
- Maps, authored in neutral tones so the six run-time tones multiply through:
  - **Colour detail:** redness at knees, elbows, knuckles, ears and nose; paler palms and soles; brows, lips, and light tan variation.
  - **Normal:** muscle and tendon definition, collarbones, knee creases, knuckles, pores.
  - **Roughness:** oilier nose and forehead, duller elbows, and beads of water that show with the existing wet value.
- Everything `complexion()` paints (brows, lips, flush, shading, beard shadow) moves to the maps. As built, the vertex colours keep it too, as the face shown until the maps arrive or if they never do; the shader reads one or the other, so nothing is drawn twice.
- Stubble is a separate mask, on for body A and chosen per crew member. It is not a new option on the Rider screen.
- The two deepest tones need their own check: detail must not turn grey, and highlights should carry the form.

### Clothes

All garments get texture coordinates, a shared tileable fabric detail (one knit, one woven, one neoprene) and thickness at every visible edge. Folds are modelled where they change the outline and put in a normal map where they don't.

- **Vest:** foam in separate raised blocks with deep grooves, about 2 to 3 cm proud of the body, a stiff rolled edge at arm, neck and waist, a zip and two webbing straps with buckles.
- **Tee:** a smooth surface bridging chest and stomach hollows, sleeves standing off the arm, a straight hem falling below the waistband, drape folds from chest and shoulder.
- **Hoodie:** as loose as the tee (as built: any fuller and the front and sleeves went through each other in a crouch), ribbed cuffs and hem, a front pocket, a proper hood lying on the upper back. The Lobster print on the back moves down to sit clear below the hood, same size (my call).
- **Wetsuit top:** close-fitting on purpose, but smoothed, with panel seams and no hole at the stomach.
- **Shorts:** hanging off the thigh, with only a slight flare (as built: more, and the legs met in a tuck), to a loose hem above the knee, creases at hip and crotch, waistband and drawcord. The coloured panel keeps its two tints.
- **Boots:** laces or closure straps, a padded cuff and a tongue.
- **Hem movement:** the hems of the shorts, tee and hoodie swing by a small sprung offset, strongest at the hem and zero at the body. Never enough to show skin or pass through a leg. The rider's only: the crew's hems hold still for now.

### Hair

- Short hair: a scalp-hugging base with layers of alpha-tested strand cards over it, so the edge at forehead, ear and nape is broken.
- Long hair: cards grouped into locks with ragged ends. The locks sway with a sprung offset driven by the head's movement and the wind of riding, more toward the tips, and are kept outside the neck, shoulders and helmet.
- One strand texture, tinted by the five hair colours. Wet hair is darker and glossier.
- Hair under a cap or bucket hat and the hair showing below a helmet use the same cards.

### Faces

- A small set of face shapes built from MakeHuman's own expression targets, which are in the MPFB2 repo the build already uses (`src/mpfb/data/targets/expression/units/`) and are CC0 under its `LICENSE.md`: blink, effort (brows down, mouth tight), grin, wince (eyes shut, mouth open).
- Driven only by existing game state: blinks at irregular intervals; effort from edge and line load and at landing; grin for a second or two after a clean trick; wince during a fall.
- Each crew member has a different head shape from the same library, baked so it costs nothing per frame.
- With shades on, most of the effect is mouth and brow. That is fine and expected.

### Crew

- **Poses:** DJ Poorly P slouches at the helm with one hand on the wheel and the other free; the spotter kneels with forearms actually resting on the seat back; the mate sits back with an arm along the seat. Bare feet for all three. The model has no feet under the boots today, so these are new parts (see Loading).
- **Always moving a little:** breathing, weight shifts, and a sway against the boat's own motion. Heads track as now, with chest and shoulders following part of the way.
- **Reactions:** a cheer with an arm up from the spotter and mate after a clean trick, bigger for a bigger score; a flinch at a fall, then looking back; the DJ glances round. Reactions are staggered, vary, and don't fire on every small hop.
- The DJ still nods to the music when it plays.
- Crew choices are otherwise the same: same shades, colours and headgear.

### Movement

Compare the existing scripted moves in `tools/probe.js` (`POSE_MOVES`) with matched frames from the footage, then tune the posture table and spring settings in `js/08-rider.js` and `js/12-visuals.js`:

- hard heelside sits lower and further back, handle at the front hip;
- a held grab-free air shows more board tilt and shoulder turn;
- an ordinary landing goes deeper and takes longer to rise, inside the existing 0.3 to 1.0 s settle range;
- hands are relaxed and open when off the handle.

**One-handed spells (Joseph's choice, 30 December: "now and then").** On easy water the back hand drops off the handle for a spell and hangs loose, then takes hold again unhurried. Both hands are on for any real edge, a loaded line, a jump or a landing (bar the heavy or crooked ones that already throw a hand off), and the hand is back before the rider needs it. Two hands stays the usual pose. Spells come at irregular intervals, on flat riding as well as the long toeside glide that does this today, and keep `checkPose`'s 0.8 s minimum off the handle. How long and how often is the builder's to tune by eye. It is shown pose only: line pull and control don't change.

Only the shown pose changes. The physics pose stays as it is.

### Quality levels

- **High:** everything.
- **Medium:** smaller maps, no fabric detail beyond a set distance. This is where touch devices start, so **medium must meet every visual goal**; high is a bonus (my call).
- **Low:** colour map only, no normal maps, no hem movement.

The project's rule stands: changing quality must not compile new shaders.

### Budgets

| | Now | Limit |
|---|---|---|
| `rider.js`, `rider-b.js`, each | 1.34 MB, 1.33 MB | 1.6 MB (existing limit) |
| First load, as `checkRider` counts it | 1.95 MB | 2.23 MB (existing limit) |
| New shared texture file, loaded late | none | 1.0 MB |
| New crew file (feet, head shapes), loaded late | none | 0.4 MB |
| Triangles on the default rider | 39,304 | 47,500 (existing limit) |
| Triangles on any look | up to 47,495 allowed | 55,000, only if long hair needs it |
| Frame time at the Filmer camera, medium and high, on Joseph's Mac | measure before starting | no more than 10% over |
| Joseph's iPad | note the quality it settles on before starting | settles on the same level or better |

The two late files and the 55,000 figure are new allowances. `checkRider`'s fixed triangle counts change with them, on purpose and in the same commit.

### Loading

My call: the first-load limit stays, and the new files load after it.

- The texture file and crew file are fetched once the game is ready to play, normally while the start card is still up. The start card never waits for them.
- Until they arrive, materials use plain one-pixel stand-ins, so the rider is complete but smoother, and no shader compiles when the real maps drop in. The crew keep their boots and present heads.
- If either file fails to load, the game carries on with the stand-ins.
- `checkRider` keeps its first-load row and gains a row for each late file, so neither goes uncounted.

### Higgsfield

Optional, for tileable fabric and hair-strand source images only. The balance was 19.3 credits when last checked; images cost about 2 each. Spend no more than 12 credits without asking. If the results don't tile or look right, paint them in the build script instead. Never upload the reference photos.

## Order of work

Each step lands on main by itself, with its own version number, and is shown to Joseph before the next starts.

1. **v0.18 Skin and clothes:** texture coordinates, maps, garments. The biggest visible change.
2. **v0.19 Hair and faces.**
3. **v0.20 Crew.**
4. **v0.21 Movement.**

## Left to the builder

Map sizes and formats, how maps are painted, card counts, exact fold shapes, spring values, how expression state is recorded, the timing and variety of crew reactions, and how the parts are split between files.

## How we will know

- `node tools/check.mjs` passes. The jump bench tables do not change by one value.
- `checkRider` still finds no skin through any top on either body in its four poses, and every saved look still loads. It gains rows for the texture file's size, the new triangle limits, and that hair and hems stay outside the body in a hard cut, a grab and a fall.
- `checkPose` passes with its limits unchanged. It gains a row: over a long flat ride the back hand comes off at least once but for less than half the time, and both hands are on through every cut, jump and landing, apart from the heavy or crooked landings that already throw a hand off.
- `checkClips` passes: a replay matches the live ride with hair, hems, faces and crew included.
- The game opens and runs from disk as well as from a server.
- Before and after pictures from the same cameras: face with and without shades, both hair styles front and back, all four tops, all six skin tones, both bodies, each crew member, and the movement strip from cruise to landing.
- Joseph looks at each step in motion on an iPad and says yes before the next begins.
