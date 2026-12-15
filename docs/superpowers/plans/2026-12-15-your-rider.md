# Your rider (v0.16): plan

Spec: `docs/superpowers/specs/2026-12-15-your-rider-design.md`. One task, one commit. Run the full check after tasks 3, 6 and 9.

1. **Probe first.** Add `checkRider()` to `tools/probe.js` (one appended block) and its run line to `tools/check.mjs`. It fails on v0.15.
2. **Build script, parts.** Clone mpfb2 next to the repo as the script's header says. Rebuild body A unchanged first and confirm the GLB matches today's in bone lengths, foot extras and looks. Then split the outfit into named switchable parts with neutral vertex colours, add tee, wetsuit top, hoodie, cap, bucket hat, short hair, long hair, and the skin parts they uncover.
3. **Game reads parts.** `js/18-rider-look.js` with the tables, `LOOK`, `lookApply()`; `js/08-rider.js` builds a material per part and shows or hides parts. Default look equals today's. Full check: existing numbers unchanged.
4. **Body B.** Second set of body constants, second asset, loaded only when chosen. Bench one jump.
5. **Lobsters and board graphics.** Frame and lens colours at run time; five board graphics in code.
6. **Save and load.** `tyc-rider`, ids only, safe fallbacks. Full check.
7. **Rider screen.** Button, key, gamepad; orbiting camera; panel at both sizes; Surprise me; Back to the crew look; pauses the game.
8. **Sprung bones** for long hair and the hood, or rigid with a note.
9. **Words and stills.** README section, trick-list style copy in the game's voice; the pictures the spec lists. Full check, wake check.
