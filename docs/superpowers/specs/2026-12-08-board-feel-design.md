# Board feel: board physics (v0.12)

8 December 2026 · branch `claude/determined-hawking-2w7832` · roadmap: `docs/roadmap/2026-12-07-closing-the-gap.md`

## Why

Between jumps there is nothing to do but cut. The board is a point that always faces where it is going, give or take 30 degrees of steer. Real riding and CABLED both fill the flats: surface 180s, butter slides, presses, riding away switch, working the handle. That is where style lives between the wakes, and it is the ground v0.14's lines and v0.15's rails are built on.

This is the first release since v0.9 that changes how the game plays. v0.10 and v0.11 only changed what you see.

## What's there now

- `stepRider` in `js/11-game.js`. Riding: `R.steer` follows the input at 3.6 a second; board heading is the travel direction plus `R.steer × 30°`; side grip is `GRIP × (0.3 + 0.7|steer|)` against the slip across that heading; drag along it; then the rope.
- The rope (`applyRope`) is a stiff spring of fixed length `ROPE_LEN` that only pulls. It already goes slack and snaps tight, and too much pull rips the handle (`HANDLE_MAX`).
- Switch is a flag flipped by landing an odd number of half turns. It mirrors the rider and changes nothing else.
- The board has no pitch.
- On the water the up/down, roll and grab inputs do nothing.

## Goals

1. **Progressive edge.** Edge is something you build. It comes on quickly to a working angle and takes most of a second more to reach full, faster with a proportional stick than with a key. It lets go fast. A tap is a small edge. The numbers a full cut reaches stay where they are.
2. **The board has its own heading.** A yaw offset between the board and the carve line, driven by a slide input (roll on the water: `Q`/`E`, right stick, the two roll buttons on touch). Turned across the flow the fins let go: grip falls, the board scrubs speed and slides. Held near 90 degrees it is a butter slide. Carried past 90 it comes round to 180 and you are riding switch; again and it is a surface 360. Let go short of 90 and it swings back. The rider's shoulders stay with the line while the board turns under them.
3. **Catching an edge is real, and avoidable.** Sliding with the downstream edge dug in throws you, with the bail named the way landings already name it (toe edge, heel edge). With no lean input the rider keeps the trailing edge weighted, so a slide on its own is safe; leaning the wrong way into it is not.
4. **Presses.** Up/down on the water shifts weight to the nose or tail. The board pitches (to about 15 degrees), the other end lifts clear, grip drops and the slide turns more easily about the end that is down. Costs a little speed. It is a state v0.14 will score; here it has to look and feel right.
5. **The handle is an input.** Pull in: the arms shorten the line by up to about 0.4 m. Against a loaded line that is work done on the rider: more line load, a tighter arc, more speed into the wake and more height off it. Pull against too much load and the arms lose (they are dragged back out), and past `HANDLE_MAX` the handle still goes. Let out: the arms go long and soft, which takes the sting out of a slack line snapping tight and softens a landing. Neutral is exactly today's line.
6. **Switch feels switch.** A little slower to build edge and a little less of it, so riding away switch is a choice with a cost. Small: it must not turn a landed 180 into a crash.
7. **The HUD says what the board is doing.** Line tight or slack, edge percent and which edge, switch, press, slide. Short words in the existing HUD; the slim HUD is v0.14.
8. **The body shows it.** The shown pose from v0.11 reads the new state: board turned under the body in a slide, weight over the pressed end, arms in or long with the handle. Spray follows: a sliding board throws a wide low sheet off its downstream side.
9. **Small callouts** for a surface 180, a surface 360 and a held butter slide, with small flat points, so the moves are discoverable. Proper names, values and lines are v0.14.
10. **`checkBoard()`**, headless, with scripted inputs. See below.

## Non-goals

- The new control layout (v0.13). This release maps the new verbs onto inputs that are free on the water and adds the fewest touch buttons it can; v0.13 redesigns the lot for an iPad.
- Naming, scoring and chaining surface tricks (v0.14).
- Obstacles (v0.15). But nothing here should assume the surface is water at the board: a rail will want the same yaw, pitch and slide.
- A rigid-body board. The rider stays a point mass with a board state on top. Yaw, pitch and edge are states with rates, not torques and inertia.

## Anti-goals

- No change to the air: rotation, grabs, landing rules, bail reasons and scoring stay as they are. A slide or a press at the lip may change the takeoff state the air starts from, nothing else.
- With no new input touched, the game plays as v0.11 except for the progressive edge and the switch cost.
- No widening a bench range to get a pass. A range moves only with a real-world reason written beside it.
- No frame-rate dependence: every new state integrates inside the existing 120 Hz substeps and the checks pass at 60, 30 and 20 frames a second.
- No new way to fall that the player cannot see coming.

## Approach

**State.** New on `R`: `edge` (the built edge, -1 to 1; `R.steer` stays as the name the rest of the code reads, or is replaced everywhere, implementer's call), `slide` (board yaw offset, radians, wrapped so that passing ±π toggles `switchStance` and continues from 0), `slideVel`, `press` (-1 tail to 1 nose), `reach` (handle, -1 let out to 1 pulled in) and the inputs `slideIn`, `pressIn`, `handleIn`.

**Edge.** `edge` moves toward `steerIn` at a rate that falls as it builds (about 3 a second from flat, about 1 a second near full, release about 5 a second), scaled down in switch.

**Grip and drag with a turned board.** The side force acts across the board's real heading (carve heading plus `slide`). Its strength falls with how far the board is turned across the flow and with press; the lost grip becomes scrub drag. Sideways at speed the board slows toward the boat's speed and the rope does the towing.

**Slide.** `slideIn` drives `slideVel` toward a top rate (about one turn a second, quicker when pressed). With no input a spring returns `slide` to the nearest of 0 and ±π, strong when on edge (fins bite), weak when flat or pressed.

**Catch.** While `|sin(slide)|` is large and the board has speed across itself, compare the lean (`edge`) with the downstream side. Past a threshold for a short time: `bail()` with the existing edge reasons and a fall direction downstream.

**Handle.** `reach` follows `handleIn`, rate-limited, and is pushed back out when line load passes what arms can hold (about 1.3 body weights). `applyRope` uses `ROPE_LEN - reachMetres(reach)`. The rope's own spring then does the physics: no special cases for speed or height.

**Inputs for now.** Riding only: up/down = press, roll = slide. Handle: `Shift` or `F` pulls, `X` lets out; gamepad X pulls, B lets out; touch gets two small buttons by Pop. In the air all of these mean what they mean today. The start card, the help strip and the README say so.

**Order of work.** Probe first (`checkBoard` failing on today's code for the right reasons), then progressive edge with the bench back in range, then slide and catch, then press, then handle, then pose, spray and HUD, then callouts.

## How we will know

`checkBoard()` reports, and fails outside these:

- Edge: time from flat to 60 percent and to full on a held key; a 0.15 s tap peaks below half; release under 0.3 s; switch builds measurably slower.
- A full cut from 6 m: speed at the wake, line load and air time inside the existing bench ranges.
- Surface 180 from a held slide input: ends riding, stance flipped, speed lost inside a range, no bail. Surface 360 the same with stance unchanged.
- Butter slide held one second: board within 20 degrees of square, rider still up, speed scrub inside a range; released, back in line inside a second.
- Released at 60 degrees it swings back; at 120 it goes on round.
- Leaning onto the downstream edge in a slide bails with an edge reason; no lean does not.
- Press: pitch reaches its angle, grip falls by a measured share, speed cost inside a range, rides on.
- Handle pulled through a cut: line load, wake speed and height all up by measured margins and still inside the real-world ranges; pulled into an overloaded line the reach is forced back out; let out before a slack-line snap, the peak load is lower than neutral.
- All of it again at 30 and 20 frames a second inside a tolerance.

And:

- `benchAll` has no misses: the trick, crash and grab tables pass, and the targets hold with their ranges untouched.
- `checkPose`, `checkCamera` and the rest still pass.
- Strips from the Filmer of each new move.
- Jo rides it on an iPad. Feel is the one thing no check here can judge, and this release is all feel: expect a tuning round after hands have been on it.
