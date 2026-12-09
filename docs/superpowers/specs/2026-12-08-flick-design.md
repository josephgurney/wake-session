# Flick (v0.13): controls, designed on an iPad

Roadmap: `docs/roadmap/2026-12-07-closing-the-gap.md`, v0.13. Follows v0.12 Board feel, which gave the game more verbs
than its buttons can hold: edge, press, slide, load, pop, three rotations, four grabs and the handle. On an iPad today
that is a stick and eleven buttons, and the right thumb cannot hold Pop and reach anything else.

## The idea

Two thumbs, no buttons to find. The left thumb is the board. The right thumb is the line and the body: it loads, it
pops, and the way it leaves the glass says what the rider throws.

## Goals

1. **Touch, Flick scheme (the default on touch).**
   - **Left thumb**, anywhere on the left half, a floating stick as now. On the water: left and right edge, up and down
     press. In the air: left and right carry on a spin (as now), up tucks and down opens whichever invert is turning.
   - **Right thumb**, anywhere on the right half below the HUD, a pad:
     - On the water, thumb down and held: load the line. Lift: pop. As Pop is today.
     - While loading, dragging the thumb down the screen (toward you) pulls the handle in, by how far it is dragged;
       dragging up lets it out. Slow movement is the handle.
     - Lifting with a fast movement is a **flick**: it pops and throws a rotation. Seen from behind the rider: flick up
       is a front flip, flick down a tantrum, flick left or right a roll that way (a backroll or a front roll, by which
       way the rider faces; the callout names it). A harder flick winds in more, between a floor that still gets most
       of the way round with a tuck and all of it.
     - A quick sideways swipe (thumb down and straight across, inside the first moments of the touch) is a **slide**
       that way instead of a load: the board comes round for as long as the thumb stays down. Let go and it is let go.
       So swipe and hold is a butter, swipe and lift a surface 180, swipe again a 360.
     - In the air, thumb down is a **grab**, and the way it is dragged from where it landed picks which: up Nose, down
       Tail, left Melon, right Indy, no drag Indy. Held as long as the thumb is. Lift to let go.
   - Cam and Reset stay as small buttons. Nothing else is on the glass.
2. **An input overlay.** Where the right thumb lands, a faint ring with what each direction does right now (on the
   water: the four flicks and "pull"; in the air: the four grabs), and a mark that follows the thumb. The left stick
   keeps its base and knob. Quiet enough to ignore once learned, and off in settings.
3. **Gamepad, Flick scheme.** Left stick edges and presses. Right stick pulled down or pushed up loads; letting it go
   to centre pops; sweeping it fast through centre to the other side, or out sideways, is the flick (down to up: front
   flip; up to down: tantrum; out to a side: a roll that way). Right stick left or right on the water without loading
   slides, as v0.12. In the air the right stick picks a grab the way the thumb does. Right trigger pulls the handle
   in and left trigger lets it out, by how far they are squeezed. Bumpers stay as Melon and Indy. A still loads too.
4. **Keyboard gets the same verbs and stays as it is**: it already has a key for each. The help strip and README name
   them the same way as touch and pad.
5. **Simple stays.** Settings gets "Controls: Flick / Simple". Simple is today's layout exactly: the stick, Pop, the
   grab buttons, Tantrum and Front flip, Pull and Out, and today's gamepad map. Saved in the browser. Flick is the
   default.
6. **A first ride.** The first session on a device walks through five things, one line each, and each is done by
   doing it: edge both ways; load and pop; cut at the wake and let go at the top; flick as you let go; grab in the
   air. Worded for the input in use (touch, pad or keys). A Skip button, and "Replay the first ride" in settings.
   Short, cheeky, UK English, no em dashes. It never blocks riding and never pauses the game.
7. **`checkFlick()`** in `tools/probe.js`, driven by real DOM events (pointer events on the touch layer, a stubbed
   `navigator.getGamepads`, key events), not by setting `R` fields.

## Approach

- All of it is in `js/15-input.js`, `index.html` (markup and CSS for the pad, overlay, tutorial, settings row) and
  `js/14-audio.js` only for the settings row if that is where settings live. The gesture reader turns thumb movement
  into the inputs the game already has: `R.loading`, `R.popRequest`, `R.steerIn`, `R.flipIn`, `R.rollIn`,
  `R.slideIn`, `R.pressIn`, `R.handleIn`, `R.grabHeld`. A flick is delivered as the rotation input held through the
  game's own wind-up at the lip (`TAKEOFF_WINDOW`, `CHARGE_TIME` in `js/11-game.js`), for a time set by how hard the
  flick was. `js/11-game.js` and `js/01-core.js` are not changed, apart from a constant block for the gesture numbers
  if `js/15-input.js` is the wrong home for it.
- A flick is read from the thumb's speed over the last tenth of a second before it lifts, not from how far it is
  from where it landed, so a thumb dragged down to pull the handle and then simply lifted is a plain pop.
- A swipe is read in the first sixth of a second of a touch: mostly sideways and far enough. A load that turns out to
  be a swipe is dropped without a pop.
- Sizes in CSS pixels scaled to the short side of the screen, so the same gestures work on an iPad and a phone.
  Safe areas respected. The pad sits under the HUD cards and the DJ panel, which keep their taps.
- The first ride keeps one flag in `localStorage` and reads game state to tick each step off.

## Anti-goals

- No physics, scoring or pose change. `benchAll`, `checkBoard`, `checkPose` and the rest give exactly the numbers
  v0.12 gives.
- Simple must behave exactly as v0.12 does, input for input.
- No gesture that needs a third finger, a long press timer, or a double tap.
- No per-frame allocations in the gesture reader.
- The overlay and tutorial must not cover the rider on an iPad or a phone in landscape.

## What checkFlick measures

- Gestures, on the touch layer at 1024x768 and at 844x390:
  - hold and lift with no movement: a pop, no rotation, no slide, no handle.
  - hold, drag down slowly, lift: handle in while held (and by how much), a plain pop on the lift.
  - a flick in each of the four directions: the right rotation input, the right sign for both stances, wound in by
    more for a harder flick.
  - a swipe each way: a slide that way, no load, no pop; held for a butter, lifted for a 180.
  - in the air, thumb down and dragged each way: the right grab held, let go on the lift.
  - left stick: edge, press, and in the air tuck and open.
- **Every trick is reachable on every input.** For touch, gamepad and keyboard in turn, with scripted events on a
  real cut at the wake: each rotation in the bench's trick table lands and is called what the bench calls it; each of
  the four grabs is caught and called; a surface 180, a 360 and a butter slide are called; a nose and a tail press go
  on; the handle goes in and out.
- Simple: the same scripted v0.12 inputs give the same `R` inputs frame for frame as v0.12.
- The first ride: each step ticks when done, in order, Skip ends it, and it does not come back on a second visit.
- The overlay's ring and the tutorial card stay clear of the rider's box on the Filmer at both sizes.
