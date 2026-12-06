# yaqeen-android-proof

The release APK of the Yaqeen Android build, plus the emulator test flow that exercises it on a
real Android runtime. **This repository contains no app source code and no credentials.**

## What is here

| Path | What it is |
|---|---|
| `app-release.apk` | The release build under test. **Test-only build:** signed with the project's upload key (SHA-256 `31:15:6B:63:E1:2A:09:4D:C3:41:16:C4:63:D5:44:6F:3F:B6:2A:17:95:A9:82:6F:92:4F:A1:0E:C5:22:FB:93`, documented in `docs/signing.md` in the source repo), so it installs over an earlier build signed with the same key. That is what the `update-in-place` run tests. It is NOT the family build and must never be handed to a user. |
| `bundle.txt` | The web bundle hash inside that APK, tying it to the build it came from. |
| `scripts/emu-smoke.sh` | Entry point. Installs the APK, launches it, checks for crashes and ANRs, then runs the flow. |
| `scripts/emu-flow.sh` | The screen-by-screen checks. Writes one verdict per row. |
| `scripts/emu-signin.sh`, `scripts/cdp-*.{js,mjs}` | Sign-in and in-app inspection over the WebView devtools socket. Node built-ins only, no npm install. |
| `.github/workflows/android-emulator.yml` | Runs all of it on free runners for API 34 and API 30. |

## Run it

GitHub: Actions -> `android-emulator` -> Run workflow. Both API levels run in parallel.

Locally, with an emulator booted and `adb` on PATH:

```sh
EMU_APK=app-release.apk sh scripts/emu-smoke.sh
```

## What it produces

Everything lands in `artifacts/` and is uploaded as a workflow artifact:

- `flow.txt` - one line per check, `PASS`/`FAIL` with the row id. The job fails when any line is `FAIL`.
- `01-launch.png`, `02-after-tap.png`, `03-resume.png`, `04-after-monkey.png` - screenshots per stage.
- `ui1.xml`, `logcat.txt`, `exit-info.txt`, `processes.txt` - the device's own account of the run.
- the per-row screenshots and dumps the flow writes.

A row that was never reached does not appear as `PASS`. A missing line is not a pass.

## Sign-in

The app has no bypass of its account wall, so the flow signs in through the app's own form using
`YQ_E2E_USER` and `YQ_E2E_PASS` from the environment. No credential is stored in this repository.

## Update in place (signature and data proof)

`update-A.apk` and `update-B.apk` are the same app at two different commits, both signed with the
project's single stable key. `.github/workflows/update-in-place.yml` installs A, signs in through the
app's own form, writes a marker into the app's storage, installs B over A with `adb install -r`, and
then checks that the app still opens signed in, the marker is still there, and the running bundle is
the new one. Android refuses `install -r` across different signers, so a green run is the proof that
the family's installed app can be updated without uninstalling it.
