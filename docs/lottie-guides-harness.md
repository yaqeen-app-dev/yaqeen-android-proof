# The animated-guides check: what it proves and where it stops

`scripts/lottie-guides.sh` drives the app's two animated guides on the emulator. It steps through
every posture with التالي, screenshots the stage, holds each step alone and asserts it stops, then
times one run. One line per check lands in `artifacts/lottie-guides.txt`; the job fails when any
line is `FAIL`.

This note records the limits the check has, so the next person does not rediscover them with a
full run.

## What a green row means

A step passes when the stage has painted content, the painted box is a real box with width and
height inside the viewBox, and the drawing is still after three seconds. Counting paths alone is
not enough: an empty stage has a plausible path count once, and a blank picture passed as a
posture before the box assertion was added.

## The movement check reads SVG markup, so it cannot see a canvas

`drawing()` in `scripts/cdp-lottie-guide.js` hashes the stage's SVG markup to decide whether a step
moved. A canvas renderer has no such markup, so every step compares an empty string with an empty
string and reports `moved=no` - seventeen `FAIL` rows with nothing wrong in the app.

The pixel probe does work on both: it counts painted pixels and derives the box from them, so a
canvas figure's geometry is still checked. Only the still check is blind.

**If canvas is ever considered again, the harness needs pixel hashing for the still check before a
run means anything.** As it stands, a canvas run's rows are a harness result, not an app result.
This was found on run 51587289048 (`feat/lottie-guides-canvas`, sha `d1bbebed...`) and the decision
that came out of it was to stay on SVG.

## A row must not report less than the artefact holds

The timing row read `TIMING lottie:frames n=86` and nothing else on run 51587289048, while
`lottie-timing.json` held p50 16.7, p95 83.3, max 116.7, 12 intervals over 33 ms. Cause: the
check's output is the JSON object on its first line followed by a human line, so a per-line `sed`
matched twice and each variable carried two values separated by a newline. The row then split
across six log lines.

Fixed by `jfield()`, which parses the first line that is an object and prints one value. The row now
prints `frames`, `p50`, `p95`, `max`, `over33`, `over50` and the renderer on one line. If a future
check writes multi-line JSON, parse it - do not grep it.

## The numbers measure the emulator's rasteriser, not the phone

The emulator renders in software (swiftshader). Both renderers were measured under that handicap,
which is why the SVG-versus-canvas comparison was a like-for-like row rather than a verdict on a
weak phone: canvas came in at p95 83.3 ms against SVG's 66.7-100 ms, inside the noise, so neither
renderer's DOM cost was visible over the common rasterisation cost. Do not read these numbers as a
floor for a real device.

## Two open faults, both harness-side

- **First step of a guide: "no verdict".** A WebView restart between checks leaves the devtools
  forward pointing at a dead socket. `ensure_cdp` re-points before each check, but a restart
  inside a check still yields `fetch failed`. Rare, and it fails loudly rather than passing.
- **`wudu:4` (face) and `wudu:5` (arms) report `moved=no` on the shortest runs.** Their clips are
  short enough that the movement sample can close before the drawing has travelled. The fix is to
  sample movement on a replay of the range, not to widen the sampling threshold - a longer window
  brings the WebView's own dialogs back, and fewer steps per run is the right answer if they do.

## Screenshots are evidence only after they have been looked at

A wudu feet frame was called correct once while the image was blank. Every screenshot this check
writes must be opened and described before it is cited; a row that disagrees with its screenshot is
settled by the screenshot.
