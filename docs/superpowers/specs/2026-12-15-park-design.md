# Park (v0.15): things to ride on the boat lake

Roadmap: `docs/roadmap/2026-12-07-closing-the-gap.md`, v0.15, and its decision 1: the boat lake is home, features go
on it first; a cable park is a later spot. Follows v0.14 Trick book.

## Goals

1. **Four floating features**, set down the course outside the wake so the boat tows the rider past them, the way boat
   parks and slider sessions are set up: a **kicker** (a ramp), a **box** (wide and flat, forgiving), a **flat rail**
   (narrow) and a **pipe** (round, the hardest to stay on). Built in three.js from simple shapes in the Lobster
   colours, with floats, a waterline and a shadow, and visible from far enough off to line up.
2. **A course.** Features repeat down the lake in a fixed, readable order on both sides, far enough apart to set up
   for each, with clear water between for wake tricks. The first one a new player meets is the box.
3. **Real contact, no locking.** The board rides the feature's surface because it is on it, not because it snapped to
   it: a surface height and normal under the board, friction along it (low, like wet plastic), and the rider's own
   speed and the line carrying them along. Drift off the side and you drop off the side. Nothing pulls the board to
   the centre line.
   - **Kicker:** ride up it and leave from its lip with the speed and angle you arrived with; pop adds as it does on
     a wake. Too slow or off the side is a small drop, not a fall.
   - **Box, rail, pipe:** ride on from the end (or ollie on from the side), slide along, ride or ollie off the end
     or the side. The board's v0.12 heading matters: in line is a 50-50, square is a boardslide, and it can be
     turned and pressed while on. The pipe is round: off centre, the board slides off sideways.
4. **Honest falls.** Hitting the end or side of a feature with the board below its top is a fall with its own reason
   ("Cased the kicker", "Clipped the rail"). Landing on a feature with a rotation unfinished, or sliding square with
   the weight on the leading edge (v0.12's catch), falls as it would on water.
5. **Rail tricks in the trick book.** 50-50, boardslide, lipslide (a boardslide got onto from the far side), nose
   and tail press on a feature, and the spin on and the spin off, named the way v0.14 names things and scored by
   feature, length slid and how it was left. They join lines. A **transfer** (off one feature onto the next without
   touching water) and a **gap** (clearing one) are named.
6. **The body and the sound.** The shown pose for a slide (knees soft, arms out, eyes on the end), the board flat on
   the feature, a slide sound and a knock on and off, spray stopping while on a feature and a splash coming off.
7. **`checkPark()`** in `tools/probe.js`, with the contact tests the roadmap asks for mirrored as a table in
   `tools/jump_bench.py`.

## Approach

- A feature is a small record: type, position, heading, length, width, a height profile along it and across it, and
  a friction number. One function gives the surface under a point (height, normal, which feature) so the game asks
  "what is under the board" the way it asks the water. The riding step uses it; a new `R.on` says which feature.
- The line stays the line: the rope spring is unchanged. Features sit where a normal cut reaches.
- Features are static objects: built once, no per-frame allocation, and drawn in every quality level and both lights.
- The wake and water simulation are not changed; features do not make waves.

## Anti-goals

- No magnetism, no auto-align, no invisible walls.
- With no feature under or near the rider, every existing check gives exactly the numbers it gives now: features
  must be placed so `benchAll`, `checkBoard`, `checkTricks` and `checkFlick` runs never touch one, or those checks
  run with the course moved away, and the spec for that is stated.
- No frame-rate dependence at 60, 30 and 20 fps; no tunnelling through a feature at 20 fps.
- No feature in the camera's way: the Filmer must not pass through one.

## What checkPark measures

- Ride on: for each of box, rail and pipe, a rider cut onto it rides its length and comes off the end riding; speed
  lost matches friction times length within a tolerance; height stays on the surface; at 60, 30 and 20 fps.
- Slide: a boardslide on each (square, weight back) holds; with the weight on the leading edge it catches and falls.
- Fall off the side: drifting 0.5 m off line leaves the feature by its side, with no force having pulled back
  (lateral speed never reverses toward the centre while on).
- The pipe is harder than the rail is harder than the box: the widest starting offset that still rides the length.
- Case the kicker: too low a hit on its end is the named fall; a clean hit leaves the lip at the arrival speed and
  ramp angle within tolerance, and pop adds to it; the air and landing then score as a jump.
- Names: 50-50, boardslide, lipslide, a press, a spin on and off, a transfer and a gap are each produced by scripted
  inputs and called what the table says, and join a line.
- No tunnelling: a rider driven at each feature's end and side at 20 fps never ends up inside it.
- Every existing check's numbers unchanged.
