# Clips (v0.17): design

Date: 15 December 2026. Follows the roadmap (`docs/roadmap/2026-12-07-closing-the-gap.md`, v0.17).

## Why

The game now has things worth showing: named tricks, a park, your own rider in your own Lobsters. Nothing leaves the game. A clip that looks good on a phone, with the Lobster end card on it, is the marketing.

## What the player gets

1. **Replay.** The last 20 seconds are always kept. After a landing, a fall, or any time from a "Replay" button (and a key, and a pad button), the game pauses and plays those seconds back. In the replay you can scrub a timeline, play, pause, step, pick any camera, and set speed to 1x, 0.5x or 0.25x. "Back to the water" carries on exactly where the ride was.
2. **Trim.** Two handles on the timeline choose the part to keep, 2 to 15 seconds. It starts on the last trick or line, with a second before and after.
3. **Save a clip.** "Make a clip" renders the trimmed part as a vertical 9:16 video, 720x1280 at 30 fps, with the trick names and score as they happened, then a 1.5 second end card: Lobster logo, "Thursday Yacht Club", the trick or line name and its points. Then "Share" (the device's share sheet where it has one) and "Save" (a download). A progress bar while it renders; it can be cancelled.
4. **A photo.** In the replay, "Photo" saves the current frame as a 1080x1350 still with a small logo in the corner.
5. **Today's challenge.** One challenge a day, the same for everyone, picked from the date: for example "Land a line of three with a grab in it" or "Boardslide the box, then a Front Roll". It shows on the start screen and in the trick list, ticks when done, and keeps a streak. Stored in the browser.

## How it is built

- **Recording as state, not video.** A fixed ring buffer, written once per physics step at 60 Hz: everything the picture needs to be drawn again (rider pose `J`/`JD` inputs or the solved bone transforms, board, boat, rope, ragdoll bodies when in a fall, water time, park lap, look time, and the events of that step: trick call-outs, points, splashes, sound cues). Typed arrays allocated once. No per-step allocation. 20 s at 60 Hz is 1200 frames; budget 4 MB.
- **Playback** sets that state back and runs the normal draw: the same rider, water, spray, cameras. Particles and spray are re-simulated from the recorded events from the start of the buffer, so scrubbing backwards replays forward from the nearest second mark kept for that purpose. Physics does not run during a replay, and leaving the replay restores the live state exactly.
- **Cameras** in a replay are the existing ones, driven by replayed state, plus a free orbit by drag.
- **Rendering a clip.** A second, off-screen render at 720x1280 with a vertical framing of the chosen camera (the rider kept in the middle third), stepped frame by frame, not in real time, so a slow device still makes a smooth clip. Encode with WebCodecs (`VideoEncoder`, H.264) into an MP4 written by a small muxer in the repo (no dependencies, no build step); where WebCodecs is missing, fall back to `MediaRecorder` on a canvas stream in real time (WebM), and say which was used. Sound: the game's own audio graph rendered for the same span through an `OfflineAudioContext` (the graph is built by `buildAudio(ctx,dest)` already) and muxed in as AAC where `AudioEncoder` supports it; if not, the clip is silent and the screen says so. No music from the DJ panel in clips (it is not ours to publish).
- **Share** uses `navigator.share` with the file where `navigator.canShare` allows it, else only Save shows.
- **Today's challenge** is a pure function of the date (UTC day number through a small hash into a table of at least 30 challenges, each a test over the trick and line events the game already produces). No server.
- New files: `js/19-replay.js` (buffer, playback, screen), `js/20-clip.js` (render, encode, mux, share), `js/21-daily.js`.

## iPad first

The replay screen is a bottom bar: timeline full width, transport in the middle, cameras and speed on the left, Photo, Make a clip and Back to the water on the right. All targets at least 44 px. On a phone (844x390) the bar is two rows. The picture stays clear above it.

## Out of scope

An online leaderboard (it needs a server and accounts; the roadmap's leaderboard waits for that decision), uploading anywhere ourselves, music in clips, editing beyond trim, speed and camera.

## Check: `checkClips()`

- Recording: after 30 s of scripted riding with a jump, a rail slide and a fall, the buffer holds the last 20 s, is under 4 MB, and writing it allocates nothing (source scan and heap row, as `checkPark` does).
- Fidelity: at 10 sample times, the replayed rider's hip, head, hands and board positions are within 1 mm of what was live, in a jump, on a feature and in a fall.
- Leaving a replay: live state is identical afterwards (positions, speed, score, line), and the next 2 s of riding match a run that never opened the replay.
- Existing checks unchanged with recording on.
- Frame cost of recording under 0.2 ms a step.
- Replay screen at both sizes: opens three ways, scrub, step, speeds, every camera, trim limits, targets at least 44 px, nothing off screen, game paused and nothing scores.
- Clip: a 3 s trim renders to a file that is a valid MP4 (or WebM in fallback), 720x1280, 30 fps, right frame count for the trim plus end card, bigger than 100 kB, and the first, middle and end-card frames decode and are not blank (end card contains yellow and navy). Cancel leaves nothing running.
- Photo: 1080x1350 PNG or JPEG, not blank.
- Daily: the same date gives the same challenge, 30 consecutive dates give at least 20 different ones, each challenge in the table can be completed by a scripted run, streak counts and resets.

## Pictures to hand back

The replay bar at both sizes; three frames from a rendered clip (action, slow-motion peak, end card) at 720x1280; a photo; the challenge on the start screen and ticked in the trick list.
