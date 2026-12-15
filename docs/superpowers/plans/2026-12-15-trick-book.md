# Trick book (v0.14): plan

Spec: `docs/superpowers/specs/2026-12-15-trick-book-design.md`. Baseline: v0.13.0. Two workers, separate files.

## A. Trick book (js/11-game.js scoring and names, js/08-rider.js and js/12-visuals.js for the raley pose,
js/16-main.js and index.html for HUD, list and goals, js/15-input.js only for the list's key)

1. Probe first: `checkTricks()` and its table, failing on v0.13 for the right reasons.
2. Names: the table, approach edge, switch, blind.
3. Raley family: trigger, pose, landing judgement, fall reason.
4. Lines and repeats.
5. Degree counter.
6. Trick list and session goals.
7. Slim HUD and the numbers switch.
8. Words: help, README, the bench table in `tools/jump_bench.py` (add only).
9. Stills at 1024x768 and 844x390: the slim HUD riding and in the air with the counter, a live line, the trick list,
   a goal ticking, and a raley strip from the Filmer and side on.

## B. Sound pass (js/14-audio.js only, plus one appended block in tools/probe.js and one line in tools/check.mjs)

1. Probe first: `checkSound()`.
2. Edge hiss and slide scrub (continuous).
3. Slap, thump and splash scaling (landings and falls).
4. Rope twang and creak.
5. Wind whip.
6. Levels against the limiter; README sound paragraph.

## Review will look for

- A name a rider would wince at.
- A raley that triggers by accident on an ordinary cut, or cannot be landed.
- Lines that reward spamming.
- Anything over the rider; a HUD that lost something a player needs.
- Sounds that click, drone or mask the music.
- Bench flight numbers moving at all.
