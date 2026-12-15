# Trick book (v0.14): names, lines, a raley, a slimmer HUD and a sound pass

Roadmap: `docs/roadmap/2026-12-07-closing-the-gap.md`, v0.14. Follows v0.13 Flick. The game can now do a lot more than
it can name or reward: a trick is called by its rotation only, every trick scores alone, and the HUD reads like a
dashboard. This release is two pieces of work that do not share files: the trick book, and the sound pass.

## A. Trick book

### Goals

1. **Names that say how it was done.** A callout carries, where it applies and in the order riders say it:
   switch, the approach edge (heelside or toeside, from the edge held at the lip; said only when it is not the
   trick's usual one), the trick, frontside or backside, and "to blind" for a landing that ends backside with the
   handle behind. Real names replace built ones where wakeboarding has one (the table lives in one place in
   `js/11-game.js`, each name with the rotation it means). No name is invented.
2. **The raley family.** Off a hard heelside cut with a loaded line, letting the handle out at the lip (the v0.12
   handle verb) lets the board swing up behind: body laid out, board above the head, then pulled back under before the
   water. Laid out with no spin it is a Raley; with a full spin, an S-Bend; landed switch after a half, a Krypt.
   Still laid out at the water is a fall with its own reason. It is a pose and a timing, not new forces, except
   whatever the landing needs to judge it.
3. **Surface moves in the book.** v0.12's surface 180, 360 and butter keep their flat points and join lines (below).
4. **Lines.** Tricks landed within a few seconds of each other chain: each link raises a multiplier, shown while it
   is alive, banked when it lapses, lost on a fall. The same trick again inside a line pays less each time. A surface
   move keeps a line alive but cannot carry it alone.
5. **A live degree counter** while a rotation turns in the air: the turn so far, snapping to the name it would land
   as. Small, near the callout, never over the rider.
6. **The trick list.** Opened from the HUD or with a key, it pauses the ride: every named trick by family, ticked
   when landed on this device (kept in the browser), each with how to do it in one line for the input in use.
7. **Session goals.** Three at a time from a fixed list (land a named trick, hold a grab a second, a three-trick line,
   a wake-to-wake, ride switch for a while), ticked off with a small callout and replaced. No timers, no fail.
8. **A slimmer HUD.** While riding: score, the live line, speed, and one state line. The read-outs v0.12 added (line
   load, edge percent, rope length, boat speed, quality) move behind a "numbers" switch in settings, off by default.
   The DJ panel keeps its place and rolls up to one line after a few seconds on every screen, as it does on a phone.
9. **`checkTricks()`** in `tools/probe.js`, and the same table added to `tools/jump_bench.py`.

### Anti-goals

- No change to how any existing jump flies: `benchAll`'s runs, crashes and grabs, `checkBoard`, `checkPose` and
  `checkFlick` keep their numbers. Trick names and points in the bench's trick table change on purpose; each change is
  listed.
- No name that a wakeboarder would not recognise, and none that needs a move the game cannot do (wrapped starts and
  handle passes wait for a later release, and the spec says so in the README).
- A line must not make falling cheap or grinding one trick pay.
- Nothing new over the rider on an iPad or a phone.

### What checkTricks measures

- One row per named trick: the scripted inputs that should produce it, the name called, the points, on real physics.
  Every name in the table is produced by at least one row, in regular and switch where the name differs.
- Raley, S-Bend and Krypt land from a 6 m heelside cut; laid out at the water falls with the right reason; the handle
  left alone on the same cut is a plain jump.
- Lines: three different tricks inside the window multiply as the table says; the same trick three times pays less
  each time; a fall loses the line; the window lapsing banks it; surface moves alone do not build one.
- Goals tick once each and are replaced. The trick list remembers a landed trick across a reload.
- The HUD with numbers off shows only the four things, at 1024x768 and 844x390, clear of the rider on the Filmer.

## B. Sound pass

### Goals

1. **Edge hiss that follows load:** the water off the edge, louder and brighter with edge and line load, on the side
   the spray is on.
2. **Board slap** on a landing, by how hard it came down, and a softer one for an ollie.
3. **Rope twang** when the line snaps tight from slack, by how hard, and a creak near the top of a hard cut.
4. **Landing weight:** a low thump under a heavy landing, and the splash of a fall scaled by its speed.
5. **Slide scrub** for a butter, and a short whip of wind at the top of a big air.

All synthesised in WebAudio on the existing effects bus, under the existing sliders and mute, nothing loaded from the
network. All of it in `js/14-audio.js`, reading game state each frame; no edits to the game's physics files.

### Anti-goals

- Nothing clips: the limiter's reduction stays under a few dB with everything at 100.
- No sound that plays every frame as a click (no voice started per frame; continuous sounds are gains on running
  sources).
- Quiet riding stays quiet.

### What checkSound measures

- With an `OfflineAudioContext` or the live graph's analyser: each of the sounds above produces energy in its band
  when its event is scripted and none when it is not; levels rise with what they follow (hiss with load, slap with
  landing speed, twang with the snap); peak after the limiter stays under full scale with all sliders at 100; the
  number of live nodes does not grow over a minute of riding and jumping.
