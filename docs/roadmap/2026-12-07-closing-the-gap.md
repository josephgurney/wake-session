# Closing the gap on CABLED

Research, gap analysis and roadmap. Written 7 December 2026 against Thursday Yacht Club v0.9.0.

## The short version

CABLED is a PC cable-park game from a small team of riders in Italy, in closed beta soon, not playable yet. It beats us on five things you can see in any clip: how close and low the camera is, how loose the rider's body moves, how deep the controls go, how many things there are to ride, and how much the rider is yours. It does not beat us on the water, the wake, or the fact that ours runs today in a browser on a phone.

The plan is eight releases, v0.10 to v0.17, after one piece of groundwork: splitting the game script into several files so more than one change can be in flight at once. The first four are about feel (camera, body, board, controls) and need no new content. The next four add things to do and things to share (tricks, a park, your rider, clips). Camera goes first because it is the cheapest, it changes every screenshot, and it shows us honestly what the rider looks like up close before we spend weeks on body movement.

We should not try to out-render a PC game from one HTML file. We should close the feel gap and keep the three things they have ruled out or do not have: instant play from a link, tablets and phones, and a boat.

## What the research covered

| Source | What it gave |
|---|---|
| cabledgame.com (whole page) | Positioning, platform, control scheme, partners, beta status |
| The site's hero reel, 19 s at 720p, every frame | Riding, cuts, a kicker, two rails, an invert, a landing, the chase camera |
| YouTube channel CABLEDGAME: titles, descriptions, dates, view counts for all 14 videos | Timeline and what they say they are working on |
| Three full-size stills from each of the 14 videos (42 frames) | HUD, cameras, riders, clothing, boards, parks, lighting |
| Thursday Yacht Club itself, run headless: 17 stills from the three game cameras and from a close, low camera placed where CABLED puts theirs | A like-for-like look at our rider |

Not covered: YouTube would not serve the videos to this session (it asks for a sign-in), so beyond the hero reel the motion and all of the sound are unseen and unheard. Instagram and TikTok were not opened. Anything below about how their rider *moves* rests on 19 seconds of video plus stills; anything about how it *sounds* is from their own captions.

## Who they are

- "A physics-based cable wakeboarding game in development, built by a small team of riders." Based in Italy. Tagline: Find your line.
- PC first, "best played with a controller", "sticks for flicks, triggers for the cable". Consoles unconfirmed. No mobile version planned.
- Closed beta, invite only. In October they said November; the site now says "dates coming soon".
- Stated pillars: physics first ("carves, pops and landings come from the board, the water and the pull of the cable"), no rail locking ("balance, press and find your own line"), real parks, made by riders.
- Parks: PDT Extreme (their home park, a two-tower cable north of Rome) and Starwake (a full-size cable near Ravenna), with Turin Wake Park listed as a partner.
- Brand partners with gear in the game: Quantum boards, Fattitesi wakeskates, Heca.
- On 10 November they posted "New engine. New look. Full-size sessions." The new look has dense foliage, soft shadows, cloth and depth of field. It looks like a commercial 3D engine; they have not said which.
- Reach so far is small: 31 YouTube subscribers, about 9,100 views across 14 shorts since 13 October. Their best performer is "Air or jib? No rail locking" at 1,400.

Timeline of what they showed, which is also their own priority list:

| Date | Video | What it shows |
|---|---|---|
| 13 Oct | This is CABLED | Riding, a rail, live rotation counter |
| 14 Oct | Air or jib? No rail locking | Rails ridden on balance |
| 15 Oct | Air tricks built around stick flicks and cable tension | The control idea |
| 17 Oct | A fresh look at PDT Extreme | HUD, combo chain, in-game audio |
| 18 Oct | POV | First-person camera |
| 21 Oct | "Can you fall?" | Ragdoll falls |
| 24 Oct | Rider customisation | Clothing, fabric movement |
| 29 Oct | She's rippin' | A second rider; "fine-tuning the release off the water" |
| 10 Nov | New engine. New look. Full-size sessions | Starwake, new renderer |
| 11 Nov | Game vs reality | The same trick filmed and in game, side by side |
| 16 Nov | Big air. Hard landings | Air tricks, landings, crashes |
| 19 Nov | Wakeskate Wednesday | Wakeskating, first-person |
| 27 Nov | CABLED x Quantum | Real board graphics, fisheye camera |

## What they have, feature by feature

**Camera.** A chase camera that sits low and wide, and in most clips close: the rider fills 40 to 60 percent of the frame height. A fisheye "filmer" lens with a black vignette. A first-person view with hands on the handle. Spray hits the lens. Water streaks with motion blur at speed. Several times of day, including a golden-hour light.

**Body movement.** In the hero reel the rider compresses into a cut with the back hand trailing near the water, lays out flat off a kicker, tucks tight through an invert, lands and absorbs with the free arm out, and rides rails with the shoulders turned across the board. One hand comes off the handle a lot. Baggy clothing and hair move.

**Controls and mechanics.** Two sticks and two triggers. The HUD reads out the state the controls work on: speed in km/h, `RIDING` or `RIDING / SWITCH`, `LINE TIGHT` or `LINE SLACK`, `EDGE 91%`, `AIR TRICK`. Line tension is a thing you play with, not just a readout.

**Tricks and scoring.** Names carry the approach and direction: `HS CROW MOBE`, `TS FS 360`, `DOUBLE FRONTROLL`, roll to blind. Tricks chain: one frame shows `TS FS 360 > DOUBLE FRONTROLL > HS CROW MOBE` with an `x2` multiplier and a running best combo. A live degree counter floats by the rider in the air (867° in one frame). Scores run to six figures.

**Things to ride.** Kickers, flat rails, boxes, a rooftop, pipes, transfers between them. Two craft: wakeboard and wakeskate.

**Rider and gear.** At least four riders including a woman. Tees, a shirt, boardshorts, cargo trousers, wetsuit, impact vest, helmet, cap, bucket hat, loose hair. Branded boards with real graphics, and a board picker.

**Water and spray.** Flat lake water with soft ripples and a sun path. Rooster tails as tall as the rider on a hard cut. A wide crown on landing. A foam trail behind the board. No wake, because there is no boat.

**Falls.** Ragdoll, shown in "Can you fall?". They asked viewers what to fix first: the rider's movement, the splash or the impact sounds.

## Where we stand

What Thursday Yacht Club v0.9.0 already does well, some of it better than CABLED:

- It runs now, from a link, on a phone, with touch, keyboard or gamepad. They have no build anyone outside can play, and no phone plans.
- The boat wake is shaped from measured data and the same formula drives the shader and the physics. They have no boat.
- Rotation is physical: angular momentum set at the lip, then tuck or open to change the rate. Landings are judged on slope, speed and board angle, and failures are named (toe edge, heel edge, cased it).
- Grabs have a catch, a hold and a tweak, with late-release penalties.
- A ragdoll takes every bail with the rider's real speed and spin.
- Whitewater, planar reflections, GPU spray, a shoreline with five tree species.
- A boat with a crew, a DJ and a soundtrack. A brand with a voice.
- A headless bench (`tools/jump_bench.py`) and in-page probes (`tools/probe.js`) that hold the physics and the look to numbers.

## The gap

Ranked by how much of the "steez" each one accounts for. Size is the work to close it: S is a few days, M is one release like v0.9, L is two or three of those.

| # | Gap | Theirs | Ours today | Size |
|---|---|---|---|---|
| 1 | Camera and lens | Close, low, wide; fisheye; first person; lens spray; motion blur; golden hour | Follow camera 7.8 m back and 2 m up with a 52° lens. The rider is under a fifth of the frame height. Long lens and tower as alternatives | M |
| 2 | Body movement | Loads, extends, trails a hand, rides one-handed, turns the shoulders, cloth and hair move | A procedural pose leaning along the water's force, sprung. Both hands on the handle at a fixed reach. Up close it reads upright and stiff, and one toeside still shows the rider folded forward at the waist | L |
| 3 | Board on the water | Board state is rich enough for presses, slides, switch and slack-line riding | A point mass. Board yaw is travel direction plus up to 30° of steer. No surface spins, no slides, no press, no pitch | L |
| 4 | Controls | Twin stick flicks, triggers for the cable | Edge left/right, hold and release to pop, rotation wound in during the first 0.45 s of air, grabs on four buttons | M |
| 5 | Tricks and scoring | Approach and direction in the name, combo chains with multipliers, live degree counter, raley and blind families, rail tricks | One jump scored at a time. Spins, two roll axes, their combinations, four grabs, wake to wake. No combos, no heelside/toeside in the name, no raleys, no surface tricks | M |
| 6 | Things to ride | Two real parks, kickers, rails, boxes, pipes | One endless lake. The wake is the only feature | L |
| 7 | Rider and gear | Several riders, clothing, hats, hair, real boards, wakeskate | One rider in one kit on one board | L |
| 8 | Spray at close range | Rooster tails, landing crowns, droplets on the lens | A three-kind GPU spray system tuned for a camera 8 m away. From 3 m the whitewater pattern smears into broad white streaks | S, inside 1 |
| 9 | HUD and sound | Slim HUD with state words; in-game audio they are proud of | Card HUD with speed and line load; engine, wind, spray and splash synths | S, spread across |
| 10 | Clips | Their whole marketing is vertical clips | No replay, no export, no share | M |

Two findings from putting our own camera where theirs sits:

1. The rider holds up. The model, materials and board look fine from 3 m. The camera is hiding work we have already done.
2. The pose does not hold up as well as the model. Standing neutral, the rider is bolt upright with locked arms. That is gap 2, and gap 1 will make it obvious, which is the reason to do them in that order.

## Roadmap

Each release is one pull request with its own spec and plan, like v0.7 to v0.9. Each has a check that goes into the bench or the probes, so the feel does not drift once we have it.

### v0.10 Filmer (camera and lens) · M

The cheapest change with the biggest effect on every clip.

- A filmer camera as the default: 3 to 4 m from the rider, under a metre off the water, about 80° wide. It leads the rider through a cut, drops and swings outside in the air, and holds the landing in frame.
- Lens options in the post pass: fisheye distortion with a vignette, speed blur on the water, water drops on the lens after spray or a landing.
- A first-person camera.
- Spray and whitewater retuned for 3 m: a rooster tail that reaches the rider's hips at full edge, a finer foam octave close to the camera.
- A golden-hour light preset beside the midday one.
- Keep the long lens and tower. Keep the old follow camera as "classic".
- Check: rider height on screen at least 35 percent in the filmer camera while riding; frame time on medium no worse than today.

### v0.11 Loose (body movement) · L

- Riding stance with life: ankles, knees and hips work the chop; the handle comes in to the lead hip under load and drifts out when the line goes soft; the back hand comes off on a toeside cut and when cruising; the head leads the turn.
- Anticipation and follow-through: loading sinks and winds the shoulders, the pop extends and pulls, the landing absorbs and overshoots.
- Air style: arm positions, counter-rotation, more than one tuck, a proper handle pass for blind landings.
- A powered ragdoll: run the bail ragdoll's solver all the time with the pose as soft targets. Stiff while riding, softer on impact. A sketchy landing becomes a wobble, a hand drag or a butt check before it becomes a bail.
- Look at the toeside cut from close up and fix the fold at the waist if it is there in motion.
- Check: the existing jump, trick, crash and grab tables still pass; new pose checks (hand off on toeside, handle distance tracks line load).

### v0.12 Board feel (board physics) · L

- The board gets its own heading and pitch, separate from the direction of travel. That gives surface 180s and 360s, butter slides, nose and tail presses, and switch riding that feels different.
- Edge angle becomes progressive: you build it through a cut rather than switching it on.
- The handle becomes an input: pull in to tighten and send, let out to soften. The rope already goes slack and snaps tight; this makes it something you do.
- HUD shows the same states CABLED does: line tight or slack, edge percent, switch.
- Check: bench targets for cut speed, air time and line load stay inside their real-world ranges.

### v0.13 Flick (controls) · M

- Designed on an iPad first: left thumb edges and presses, right thumb loads and flicks (the flick direction at the lip picks the axis), with the handle and the grabs under the right thumb. Then checked on a phone.
- Gamepad: left stick edges and presses, right stick loads and flicks, triggers work the handle, bumpers grab.
- Keyboard gets the same verbs.
- An input overlay and a short first-ride tutorial.
- The current scheme stays as "simple".
- Check: every trick in the trick table reachable on all three inputs.

### v0.14 Trick book (tricks and scoring) · M

- Names with approach and direction: heelside and toeside, frontside and backside, switch, blind and wrapped.
- New families: raley, S-bend and krypt; surface tricks from v0.12; off-axis spins.
- Lines: tricks linked inside a few seconds chain with a rising multiplier, repeats pay less.
- A live degree counter, a trick list with what you have landed, session goals.
- A slimmer HUD, and a sound pass: edge hiss that follows load, board slap, rope twang, landing weight.
- Check: a scoring table in the bench, one row per named trick.

### v0.15 Park (things to ride) · L

- Obstacles with real contact and friction and no locking: a kicker, a box, a flat rail, a pipe.
- They go on the boat lake first: floating features set down the course that the boat tows you past, the way boat parks and slider sessions are set up.
- More boat lakes after that, each with its own layout and light.
- Rail tricks: boardslide, lipslide, 50-50, presses, transfers, gaps.
- Later, as spot 2: a two-tower cable over a small lake, flat water, out and back. The rope physics already takes a high tow point; a carrier on a cable replaces the boat.
- Check: obstacle contact tests in the bench (ride on, slide, fall off the side, case the kicker).

### v0.16 Your rider (identity) · L

- A rider creator: two or three bodies from the existing build script, outfits (tee, hoodie, wetsuit top, boardshorts, vest on or off), headwear (helmet, cap, bucket hat, hair), board graphics.
- Pick your Lobsters: real frames and lens colours from the range. Nobody else can do this one.
- Cheap cloth: a few sprung bones on hems and hair.
- Saved in the browser.
- Wakeskate as a second craft, if v0.12 makes it natural.

### v0.17 Clips (replay and share) · M

- The last 20 seconds always recorded as state, replayed from any camera with slow motion.
- Export a vertical clip with an end card, and a share button.
- Daily challenge and a leaderboard.
- This one is independent of the rest and can move earlier if we want footage for marketing sooner.

### Order and dependencies

```
v0.10 Filmer ──► v0.11 Loose ──► v0.12 Board feel ──► v0.13 Flick ──► v0.14 Trick book ──► v0.15 Park
                                                                                              │
v0.17 Clips (any time after v0.10)                              v0.16 Your rider (any time after v0.11)
```

## Decisions

Jo's calls, 7 December 2026.

1. **The boat is home.** The boat lake comes first. More boat lakes can follow, each with its own obstacles. A cable park is a later feature, as spot 2.
2. **Several files.** The game script is split into plain scripts under `js/`, loaded in order, still with no build step.
3. **iPad first, phone good too.** Every mechanic is designed for touch on a tablet, then checked on a phone, then mapped to keys and a gamepad.
4. **Real, real style, real steez, but keep it Lobster.** Honest physics and real riding style. The boat, the DJ, the crew and the jokes stay.

## Sources

- https://www.cabledgame.com
- https://www.youtube.com/channel/UC_hss6_kBRs1Hh_lufYbFlw
- https://wakesquare.com/en/directory/park-card/parco-del-tevere-extreme/ (PDT Extreme is a two-tower park)
- https://www.tripadvisor.com/Attraction_Review-g187806-d9997055-Reviews-Starwake_Cable_Park-Ravenna_Province_of_Ravenna_Emilia_Romagna.html (Starwake)
