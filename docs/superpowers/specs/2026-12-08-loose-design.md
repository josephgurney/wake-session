# Loose: body movement (v0.11)

8 December 2026 · branch `claude/determined-hawking-2w7832` · roadmap: `docs/roadmap/2026-12-07-closing-the-gap.md`

## Why

The Filmer camera puts the rider at half the frame height, so now you can see how they move, and they move like a mannequin. Style in wakeboarding is the body: how a rider sits on a heelside edge, stands tall through the flats, winds up into the wake, spots a landing and rides away. CABLED has it. We have a correct pose and no life in it.

## What's there now

- `updateRiderVisual` (`js/12-visuals.js`) turns game state into a handful of pose numbers: a sprung body line (`axis`), `crouch`, `twist`, `pull`, a look point and the grab clock.
- `solvePose` (`js/08-rider.js`) places joints from those: hips on the body line, one straight torso segment, two-bone IK for legs and arms, hands on the handle, head toward the look point. `driveRig` bends the skinned model's spine between hips and shoulders.
- What makes it stiff:
  1. Heelside and toeside are the same pose leaned the other way. Real riders sit back on their heels with arms long, and drive hips forward over their toes with the handle at the back hip.
  2. Nothing lags or overshoots except the body line and the crouch. Head, shoulders, arms and knees are placed fresh every frame.
  3. Both knees do the same thing, pointing the same way. The legs never work separately over the wake.
  4. Both hands are always on the handle at the same distance, whatever the line is doing.
  5. In the air the only change is how tucked the knees are. No extension off the lip, no spotting the landing, no reaching for the water.
  6. A landing is a deeper crouch and nothing else. A sketchy one looks the same as a clean one.
  7. Standing still on the board, nothing moves at all.
- The bail ragdoll (`js/09-ragdoll.js`) is a particle body with distance constraints. It is good and it only runs after a bail.

## Goals

1. **Two real edges and the change between them.** Heelside: hips back and low over the heel edge, chest open to the boat, arms long, handle low by the lead hip, shoulders level. Toeside: hips forward over the toes, back straighter, chest turned across the board, handle pulled to the back hip, back hand free to come off on a relaxed toeside, head over the lead shoulder. Flat: tall and easy. Changing edge passes through tall, with the knees leading and the shoulders following a beat later. Switch stance mirrors properly.
2. **Weight you can see.** A layer of springs between the game and the pose, driven by what the physics already knows (acceleration, line tension, the surface under each foot, landing impact): the head stays level and looks ahead while the body moves under it; the chest and hips lag a direction change and settle; each knee soaks up its own end of the board over the wake; elbows give when the line snatches; the handle comes in to the hip under load and drifts out when the line goes soft.
3. **A jump in five beats.** Load (sink, shoulders wind against the line), pop (legs and hips extend through the lip), float (tuck or lay out by the stick, legs able to bone out, free arm for balance when a hand is off), spot (head turns to the landing ahead of the body, legs reach for the water on the way down), land (absorb, chest comes forward, arms dip, then rise and settle over half a second or so).
4. **Landings that tell the truth.** The quality the game already scores shows in the body: stomped is quiet, heavy is a deep squat and a hand toward the water, off-axis is a wobble with the arms out. Rules and scores do not change.
5. **Never still.** Small weight shifts, breathing, the handle and shoulders working the chop. Little enough that it reads as a relaxed rider, not a twitch. Off under `prefers-reduced-motion`.
6. **Fix the toeside fold** at the waist if it shows in motion from the Filmer.
7. **`checkPose()`**, headless: bones keep their length, feet stay in the bindings, hands stay on the handle unless a hand is deliberately off or grabbing, knees and elbows stay inside human ranges, no joint jumps between frames, the head never enters the chest; heelside and toeside differ by a measured margin; a landing produces follow-through that settles in 0.3 to 1.0 s; the idle motion is non-zero and small.

## Non-goals

- New tricks, handle passes as scored moves, trick names (v0.14).
- Board physics: free board yaw and pitch (v0.12).
- A full-time powered ragdoll. The spring layer gets the look for a fraction of the risk on a tablet. The ragdoll stays for bails; a later release can blend it in if this is not loose enough.
- New rider model or clothes (v0.16).

## Anti-goals

- No change to physics, scoring, grab timing or bail rules. The jump bench does not move by one value.
- No floaty mush. A rider under load is strong: springs are stiff where the body is braced and loose where it is not.
- No motion that fights the player: the board and the edge respond exactly as now; only the body above them changes.
- No per-frame allocations in the pose path, and no meaningful cost: this is arithmetic on a few dozen numbers.

## Approach

**Posture table.** A small table of postures (heelside, toeside, flat, each for riding and loaded) holding the offsets the solver needs: hip offset from the body line, pelvis tilt, chest turn, shoulder drop, knee directions for each leg, handle position relative to the hips, how much the back hand holds. `updateRiderVisual` blends them from the signed edge, the load and the line tension. `solvePose` takes them as extra pose numbers, so its structure stays.

**Spring layer.** One helper, a second-order follower (frequency, damping, response) per channel, stable at any frame time like `easeTo`. Channels: head orientation, chest offset, hip offset, each knee's extra bend, handle distance, free arm. Inputs are filtered physics signals: rider acceleration in the rider's frame, `R.tension`, surface height and slope under each binding, landing impact and quality from `R.lastLanding`.

**Air beats.** Phase from the state the game already has (time since takeoff, vertical speed, time to land as `updateRiderVisual` already estimates for the look point, rotation left to go). Each beat sets posture targets; the springs join them up.

**Order of work.** Probe first (`checkPose` and a baseline strip), then postures, then springs, then air beats and landings, then idle. Stills and strips from the Filmer at every step, before and after.

## How we will know

- `node tools/check.mjs` passes with the bench unchanged, `checkPose` included.
- Before and after strips from the Filmer: heel to toe to heel, a hard cut each way, a wake jump with a spin and one with a grab, a heavy landing, an invert, cruising.
- Jo watches it move on an iPad. Stills can show posture; only a moving picture shows weight.
