## 1.1.13 (versionCode 123) - 2026-12-25

| | |
| --- | --- |
| Source | `yaqeen-app-dev/yaqeen` (private), branch `build/next-after-1.1.8` |
| Commit | `878cea5` - the fast-forward of `feat/lottie-guides` (958d06a) onto the delivery tip `f9b002d`, then `c6529b4` (version), `878cea5` (i18n status), `b1a2ac6` (lockfile only) |
| Built | 2026-12-25, 15:43 EET (Africa/Cairo) |
| Result | `app-release.apk`, 28,599,732 bytes, sha256 `124c73cf457e47792b63adb7520eaccb5410e3f654ccf629c6a44d4866b1f42f` |
| Package | `com.yaqeen.app`, versionName 1.1.13, versionCode 123, minSdk 23, targetSdk 36 |
| Web bundle | `assets/public/assets/index-bJS7cy5p.js`, built with `vite --base=/` |
| Signer | `CN=Yaqeen App, O=Yaqeen, L=Minya, C=EG`, SHA-256 `31:15:6B:63:...:FB:93` (the upload key) |

### What this build is

The animated prayer and wudu guides reach the delivery line. `feat/lottie-guides` sat directly on
the delivery tip, so the merge is a fast-forward, not a merge commit: the step picture is the
movement rather than an illustration. `lottie_light` ships at 169,045 B, `public/guides/salah-motion.json`
at 500,116 B and `wudu-motion.json` at 392,241 B, with `StepMotion.tsx`, `motionClip.ts` and a browser
check that every step draws a posture inside the frame. The seek fix at the end of a run and the
assistant-button overlap fix come with it.

The stills are unchanged and correct: all sixteen postures were read and every one is right, including
the bow that used to sit low and to the left. This build adds motion on top of drawings that were
already right.

### Why 1.1.12 shipped without it, and the two record corrections

1.1.12 carried no animation at all. The motion work existed only as a side build from `6c55673` and was
never merged into the 1.1.12 line. Nothing the gate owns could see it: the browser pass and the emulator
sweep both press and watch text change, and a still illustration and a paused animation are the same
picture to a click.

Two corrections to the record, both found while fixing it:

- **1.1.12 is not reproducible from this repository.** No commit anywhere sets `versionCode 122` or
  `versionName 1.1.12`; the delivery line still said 1.1.11/121. The version was changed in a working
  tree and never committed. 1.1.13 is the first build whose version is committed (`c6529b4`), and it is
  reproducible from `878cea5`.
- The branch swept in five unreferenced playwright scratch scripts and a 4.5 MB `test-results/trace.zip`.
  They are removed in `c6529b4`; a release branch is not a scratchpad.

### Manifest diff against the previous deposit

`scripts/apk-diff.py` 1.1.12 (48450812) -> 1.1.13 (124c73cf):

    LOST ASSETS (0)
    LOST CHUNKS (122)   JS/CSS rewritten this build
    NEW CONTENT (124)   including lottie_light-pPe4wqvY.js 169045,
                        guides/salah-motion.json 500116, guides/wudu-motion.json 392241

`--fail-on-removed` exits 0. The same diff run backwards, 1.1.11 (cba1dd09) -> 1.1.12, reports the
three files as lost at exactly those byte sizes: that is the check that would have caught 1.1.12.

### Known, not fixed in this build

Step 9 of the prayer guide shows only the right-hand salam while its line says right then left. The
second frame is authored next; the copy is not being shortened to match the picture, because the line
is the instruction.

## 1.1.12 (versionCode 122) - 2026-12-24

| | |
| --- | --- |
| Source | `yaqeen-app-dev/yaqeen` (private), branch `build/next-after-1.1.8` |
| Commit | `0003eca`, the merge of the human-look pass (`ui/human-pass-1-tokens-signin`, 57a8ba2, nine commits) into the 1.1.12 line at `ecc0c3a` |
| Built | 2026-12-24, 10:21-10:22 EET (Africa/Cairo) |
| Result | `app-release.apk`, 28,497,165 bytes, sha256 `48450812574011ce8f495fd497ca3217b09c44db126e9e1180665c446cd5eec7` |
| Package | `com.yaqeen.app`, versionName 1.1.12, versionCode 122, minSdk 23, targetSdk 36 |
| Web bundle | `assets/public/assets/index-mRIgpw2d.js`, built with `vite --base=/` |
| Signer | `CN=Yaqeen App, O=Yaqeen, L=Minya, C=EG`, SHA-256 `31:15:6B:63:...:FB:93` (the upload key) |

Changed since 1.1.11: the human-look pass - the sign-in and token screens now match the rest of the
app - merged on top of the whole 1.1.11 line, which is kept intact (the merge is 0003eca on ecc0c3a,
716 commits of history, not a replace). The two merge conflicts were resolved by keeping the line and
putting the look on top: Mushaf3D keeps the human-pass spread counter, the "whole surah fits on this
spread" case and the corrected label, with the page-turn chevrons as icons inside that structure;
QiblaScreen keeps both imports, so it has the new compass and the icon needle with its +45 bearing.

Also in this build, in the client only: `is_app_admin` is asked only when there is a session (it was
the one non-2xx call on a signed-out walk), and sign-in answers a 429 with its own Arabic line that
promises no time the server does not keep.

NOT in this build, and it is the other half of the recovery fix: the database migrations
`0027_recovery_cooldown.sql` and `0028_recovery_timing_and_family_revoke.sql` are committed in the
source tree but not applied to production. Until they are, a locked account still cannot say how long
the lock lasts - the client can only speak once the server tells it. This build alone does not end
that silence, and the record should not call it fixed.

## 1.1.11 (versionCode 121) - 2026-12-23

| | |
| --- | --- |
| Source | `yaqeen-app-dev/yaqeen` (private), branch `build/next-after-1.1.8` |
| Commit | `05d87a2` on top of `c89331b` (the 0026 anonymous-count change stays unapplied) |
| Built | 2026-12-23, 21:57-21:58 EET (Africa/Cairo) |
| Result | `app-release.apk`, 28,497,165 bytes, sha256 `e1df842c4dbea286073775762340636ac1133858c8c61d518c818fed74617b9a` |
| Package | `com.yaqeen.app`, versionName 1.1.11, versionCode 121, minSdk 23, targetSdk 36 |
| Web bundle | `assets/public/assets/index-CT5TOWNX.js`, built with `vite --base=/` |
| Signer | `CN=Yaqeen App, O=Yaqeen, L=Minya, C=EG`, SHA-256 `31:15:6B:63:...:FB:93` (the upload key) |

Changed since 1.1.10: the reader header names the surah once (the Arabic line carries the counts, not
a second copy of the name), and the qibla instrument's readout goes through the app's number
formatter, so the bearing is no longer printed in Latin digits beside its Arabic-Indic twin.

## 1.1.10 (versionCode 120) - 2026-12-23

| | |
| --- | --- |
| Source | `yaqeen-app-dev/yaqeen` (private), branch `build/next-after-1.1.8` |
| Commit | `1f11e3b` on top of `c89331b` (the 0026 anonymous-count change stays unapplied) |
| Built | 2026-12-23, 20:31-20:32 EET (Africa/Cairo) |
| Result | `app-release.apk`, 28,497,165 bytes, sha256 `715bdc3f28cced225dc05533003d303dd5014416223786b8fd1585d8b37418fc` |
| Package | `com.yaqeen.app`, versionName 1.1.10, versionCode 120, minSdk 23, targetSdk 36 |
| Web bundle | `assets/public/assets/index-_a-MkbGK.js`, built with `vite --base=/` |
| Signer | `CN=Yaqeen App, O=Yaqeen, L=Minya, C=EG`, SHA-256 `31:15:6B:63:...:FB:93` (the upload key) |

Changed since 1.1.9: the Arabic reader header names the surah in Arabic instead of printing its
English title inside an Arabic line; the share card caption prints the ayah number in Arabic-Indic
digits. 1.1.9 also carried the Quran credit as a real link on the reader, the mushaf, the Peace
screen and the kids stories, the 3D mushaf spread counter, the assistant microphone, the reciters
licence wording, the shipped `quran-NOTICE.txt` and its settings row, and fr/tr/ur/id strings.

## 1.1.9 (versionCode 119) - 2026-12-23

| | |
| --- | --- |
| Source | `yaqeen-app-dev/yaqeen` (private), branch `build/next-after-1.1.8` |
| Commit | `26f6c46` on top of `c89331b` (the 0026 anonymous-count change stays unapplied) |
| Built | 2026-12-23, 18:00-18:01 EET (Africa/Cairo) |
| Result | `app-release.apk`, 28,497,165 bytes, sha256 `514f6e63d5617ee14a576bc42e1082ddc2a37f3ef84e5b5ac7498889e9cedcda` |
| Package | `com.yaqeen.app`, versionName 1.1.9, versionCode 119, minSdk 23, targetSdk 36 |
| Web bundle | `assets/public/assets/index-DczjQuIn.js`, built with `vite --base=/` |
| Signer | `CN=Yaqeen App, O=Yaqeen, L=Minya, C=EG`, SHA-256 `31:15:6B:63:...:FB:93` (the upload key) |

What changed since 1.1.8: the 3D mushaf counts spreads instead of pages, so a surah that fits on
one spread no longer shows a dead forward button; the assistant sheet has a microphone that feeds
the same search as typing; the reciters licence line says «لم نتأكد بعد من إذن استخدام تسجيل»;
`assets/public/quran-NOTICE.txt` ships and the settings screen opens it; the Quran credit is a real
link to tanzil.net on the reader, the mushaf, the Peace screen and the kids stories; fr/tr/ur/id carry the
strings this branch added.

# How app-release.apk was built

| | |
| --- | --- |
| Source | `yaqeen-app-dev/yaqeen` (private), branch `release/1.1.1` |
| Commit | `c7afdd352337f987ab582cd531dc2b33f48d5071` (on top of `main` @ `6cf707e`, on branch `release/1.1.1`) |
| Built | 2026-12-22, 13:17-13:19 EET (Africa/Cairo) |
| Result | `app-release.apk`, 28,379,296 bytes, sha256 read from the file below |
| Package | `com.yaqeen.app`, versionName 1.1.5, versionCode 115, minSdk 23, targetSdk 36 |
| Web bundle | `assets/public/assets/index-*.js` - read from the APK by `scripts/write-artifact-facts.sh` |
| Signer | `CN=Yaqeen App, O=Yaqeen, L=Minya, C=EG`, SHA-256 `31:15:6B:63:...:93` (the upload key) |

## 1.1.8 (versionCode 118)

| | |
| --- | --- |
| Source | `yaqeen-app-dev/yaqeen`, branch `release/1.1.1` |
| Commit | `c89331b3f255c4055d25fa01de9cc7539178cb88` |
| Built | 2026-12-23, 11:31-11:36 EET (Africa/Cairo) |
| Result | `app-release.apk`, 28,492,993 bytes, sha256 `8605ddedd1729087ebed23b4e935fb65f97a4c731d1d5bdcfb8df91b63ee347d` |
| Package | `com.yaqeen.app`, versionName 1.1.8, versionCode 118, minSdk 23, targetSdk 36 |
| Web bundle | read from the APK by `scripts/write-artifact-facts.sh` |
| Signer | the upload key, SHA-256 `31:15:6B:63:...:93`, `apksigner verify` passes |

Exact steps, on a Linux box with JDK 21 (Temurin) and Android SDK platform 36 + build-tools 35.0.0
and 36.0.0:

```bash
git clone https://github.com/yaqeen-app-dev/yaqeen.git && cd yaqeen
git checkout release/1.1.1                 # c89331b
npm ci
node scripts/set-version.mjs 1.1.8 118     # package.json, build.gradle, config.xml together
npm run build                              # prebuild guards, tsc -b, vite build
npx cap sync android
cd android && ./gradlew assembleRelease --no-daemon
# -> app/build/outputs/apk/release/app-release-unsigned.apk
```

Signing: the unsigned APK is pushed to a `build/unsigned-118` branch of this repository and signed
on a GitHub runner by `.github/workflows/sign-apk.yml`, which decodes the sealed keystore from this
repository's Actions secrets, zipaligns, signs with alias `yaqeen`, checks the certificate digest
against the expected upload-key fingerprint, and commits the signed APK back to the branch. The
keystore never leaves the runner and never reaches an agent's filesystem. The signed file was then
fetched from the branch, verified with `apksigner verify --print-certs` and `aapt2 dump badging`, and
committed here as `app-release.apk`.

What 1.1.8 changes, all from the gate's passes on 1.1.7: a TTS fallback at the point of use when a
device has no Arabic voice; a city search box and a Skip on the location step; the calculation method
named in words as recommended for the chosen city, with the country-to-method table in
`src/lib/prayer.ts` (standard practice, his to change); `aria-pressed` on the language, city and
method pills; route-level splitting so the welcome screen and the app shell no longer wait on the
whole product, with the two 298 KB font preloads removed from the critical path; `noteActivity`
returning early without a session, so a signed-out view costs no failed requests; a static boot shell
in `index.html` for the case where the bundle never arrives; and `p_ver` carrying the real version and
commit in client error reports instead of the literal "web".

Recorded honestly, not fixed here: signed-out errors do not reach the error log (the table has no
anonymous write grant, and granting one without a rate limit would be a spam surface); the
`supabase/migrations/0026_anon_activity.sql` file present at the commit above is NOT applied, and
1.1.8 does not depend on it.

## Why 1.1.1 exists

The 1.1.0 (110) APK that was on main came from source commit `514e5e5`, which does not exist in
`yaqeen-app-dev/yaqeen` - GitHub answers "No commit found" for it, and for `0dadaec`, `4457c06`,
`7c9485a` and `dac8777`, the other commits the 1.1.0 and 1.2.2 builds name. The APK itself carries
the stamp: `assets/public/sw.js` inside it reads `yaqeen-514e5e5-e48fed55`.

So the artifact is the only surviving copy of that work. This build puts it back on top of `main`:

- the 64 CSS rules the 1.1.0 build carries and `main` lacks - qibla compass, mushaf flow, ayah
  sheet, assistant fab, library rows, toggle, credit link, step figure - recovered verbatim from
  `index-BjytbR34.css` and pasted into `src/styles.css`
- 118 citation fields reworded as 1.1.0 has them (bilingual source lines to Arabic-only)
- section order from 1.1.0: Account and settings first
- an assistant button wired to the app's own `navmap` search, offering `انتقل إليها`, never
  answering from outside the app's content
- motion on the current prayer row and the next-prayer time (`ds-now`, `ds-breath`) with a
  `prefers-reduced-motion` guard
- version 1.1.1 / versionCode 111, so it installs over 110

## Steps

Toolchain: Node 22.24.0, npm 10.9.9, Temurin JDK 21.0.13.1+2, Gradle 8.11.1 (repo wrapper),
Android Gradle Plugin 8.9.2, Android SDK platform 36, build-tools 35.0.0, Capacitor 7.6.11.

```sh
git clone https://github.com/yaqeen-app-dev/yaqeen.git src
cd src && git checkout f86bef781445c4787f042a7b96c166e95ea4b4e5

npm ci
npm run build            # prebuild guards, tsc -b, vite build, postbuild asset checks
npx cap sync android
cd android && ./gradlew assembleRelease --no-daemon
```

The release `signingConfig` is removed for the build step because the keystore is not on the build
machine; the APK is signed afterwards, on a runner, exactly as in the previous build (see below).
The source tree is otherwise untouched.

## Signing

The upload keystore is not in either repository. It exists as the sealed Actions secrets
`YAQEEN_KEYSTORE_B64` and `YAQEEN_KEYSTORE_PASS` in this repository. The unsigned APK was pushed to
a temporary branch, the workflow `sign-apk` decoded the keystore on a throwaway runner, ran
`zipalign -p -f 4` and `apksigner sign --ks-type PKCS12 --ks-key-alias yaqeen`, verified the signing
certificate against the expected fingerprint, and committed the signed APK back to that branch. The
keystore, its password and the base64 never reached a log, an artifact or this repository. The
temporary branch and the workflow were removed after the deposit.

Verified on the downloaded file:

```
apksigner verify -v app-release.apk        Verifies; v1 true, v2 true, v3 true
apksigner verify --print-certs app-release.apk
  Signer #1 certificate SHA-256 digest: 31156b63e12a094dc34116c463d5446f3fb62a1795a9826f924fa10ec522fb93
aapt2 dump badging app-release.apk
  package name='com.yaqeen.app' versionCode='111' versionName='1.1.1', targetSdkVersion 36
```

The signer matches the certificate the 1.0.59 and 1.1.0 artifacts carry, and versionCode 111 is
higher than both, so it installs over either.

## What 1.1.2 adds over 1.1.1

The components that 1.1.1 could not carry, written against the recovered styles:

- `src/ui/QiblaCompass.tsx` - dial, rim, ticks (major and mid), cardinal labels, the kaaba mark with
  its band, arrow and tail, hub, degrees readout and the `facing` state, turned by the phone's
  heading, from main's own `qiblaBearing`. Mounted on the qibla screen above the plain needle.
- `src/ui/StepFigure.tsx` - pose interpolation with smoothstep easing, the hand's own path resampled
  at equal arc length for the dashed trail, a requestAnimationFrame loop, and a `still` fallback for
  both `prefers-reduced-motion` and the app's `data-motion` switch. Mounted on the how-to-pray step
  screen, drawing the movement from the pose before the step to the step itself.
- the reader's verses now carry the mushaf flow classes, and tapping a verse opens an ayah sheet with
  play, tafsir, copy, bookmark and highlight.

The figure's maths is checked before it is looked at: `scripts/check-step-figure.mjs` fails if a hand
crosses the torso axis during a transition, if any joint jumps between samples, or if the trail's
dashes are uneven. It passes on all 9 poses and 8 transitions.

## 1.1.3: the qibla as a 3D instrument

The plate lies at an angle (rotateX 58), its rim, ticks and cardinal marks stand on it, the needle is
drawn in the plate's own plane and the kaaba is a small raised box with its gold band. CSS 3D only:
no WebGL, no new dependency, and it falls back to the flat dial on prefers-reduced-motion or the
app's motion switch. The markup was rendered at phone size in headless Chromium and looked at; the
first attempt projected the needle outside the rim through its translateZ and left the kaaba flat at
the hub, and both are fixed. It has still not been seen on a real phone.

## 1.1.4: the 3D mushaf

The screen already existed (`Mushaf3D.tsx`, a CSS 3D open book with a leaf that flips around the
spine). This adds the curl - two shade layers riding the leaf's own angle - and a chip in the reader
so the page-turn is one tap from the verses. The book's flex items also gained `minWidth: 0`: a
headless render at phone size showed long verses pushing the left page's text past the card.

## 1.1.5: the tawaf is walked

The circuit counter used to be a timer beside a separate CSS animation, so the number and the walker
could disagree. One angle now drives both: the walker rides the floor plane (the same 72 degree tilt
as the ring), anticlockwise so the Kaaba stays on its left, and a circuit is counted when that angle
passes the start line. The current circuit's progress shows as a meter and a faint wedge on the
floor, and add-circuit and reset move the same angle.

## What is still not judged

Whether the figure reads as real prayer movement, whether the compass's proportions look right on a
phone, and whether the sheet feels right are taste, and this machine cannot see the app: no emulator,
no KVM. Those three judgements belong to the emulator screenshots.

## Not verified here

The APK was not installed or launched on an emulator by this build: the machine that built it has
no KVM and no emulator image. Install, launch, screenshots and the screen-by-screen flow are what
`android-emulator` in this repository runs, against this file.

## 1.1.6: the label matches the manifest

No feature. 1.1.5 was built before its version bump, so the web bundle it shipped had been compiled
while package.json still said 1.1.4: the manifest installed 115/1.1.5 and the Settings screen printed
1.1.4. A build whose own label is wrong makes every later check that trusts it worthless.

This build is made from the committed tree after the bump, and the pipeline now enforces the order:
the build writes `dist/build-info.json` with the version it inlined, and `postbuild` runs
`scripts/assert-bundle-version.mjs`, which fails if that version, package.json and build.gradle's
versionName disagree, or if the version never reached the shipped javascript. That file also ships
inside the APK at `assets/public/build-info.json`, so the artifact carries the number it was built
with.

The version number is a release number, not a feature slot: 1.1.6 is this correction, and the figure
work that was rejected at 13:20 is not in it.

## 1.1.7: the walk survives the phone

Four changes, all on the tawaf screen and one on every screen.

The circuit counter was component state, so a phone that locked or an app the system killed came back
to zero in the middle of the walk. Progress is now saved to the same per-account settings store as the
reading position - the angle the walker stands at and when the walk started, written once per pause in
the movement and flushed on pagehide and visibilitychange. A record from today resumes and the screen
says so; a record from an earlier day is cleared and the screen says that too, because a count that
silently reappears is more alarming than one that starts at 1. Start over clears the record.

The circuit meter filled by the angle inside the current circuit, which is zero at every start line, so
three circuits of walking looked like nothing had happened. It now fills across the whole walk and
carries six hairlines for the seven circuits. The view slider is the app's own gold control instead of
the browser's blue one, in both engines and in every theme. Seven pips sit on the floor ring and light
as each circuit completes - a completed-circuit marker, not a second position indicator, so the walker
stays the only thing that moves.

The assistant button sat at the middle of the screen edge, where on this screen it covered the counter's
button row: a tap target on top of a tap target. It is a round button in the bottom inline-end corner
now, above the tab bar, with the screen's bottom padding grown from 84px to 160px so a page scrolled to
its end clears it. In Arabic that is the bottom-left corner, because at bottom-right it still clipped the
right-aligned button row; it is still the thumb corner for a right-handed grip. The voice button, when
that is switched on, moves above it rather than sharing the spot, and the assistant sheet opens above the
button instead of over it.

Not verified here, and not claimed: the locked-screen and process-kill paths need a device. The reload
test and the pagehide/visibilitychange flush are what this build can show; whether Android's WebView
fires them before it kills the process is the emulator's question.
