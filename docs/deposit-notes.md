# Deposit notes: what a green deposit does and does not mean

Written 26 Dec 2026, after the 1.1.14 deposit (main `a5c1815`).

## What a deposit carries

Every deposit commit holds four things, all generated from the APK itself at deposit time:

| File | What it is |
| --- | --- |
| `app-release.apk` | the signed artifact |
| `version.txt` | the versionName, read from the APK's manifest by `scripts/write-artifact-facts.sh` |
| `bundle.txt` | `app X.Y.Z, index-<hash>.js` - the version and the entry chunk, both read from the APK |
| `PROVENANCE.txt` | raw `aapt dump badging` and `apksigner verify --print-certs` output, plus the APK's own `build-info.json` (version, source commit, branch, build time) and its sha256 |

`scripts/deposit-apk.sh` runs the two generators, so the facts cannot be typed by hand or carried over from a
previous build. They were, once: the 1.1.14 deposit first went in with `version.txt` reading 1.1.13 and
`bundle.txt` naming 1.1.13's chunk and source commit `878cea5`, because a CI step used to write them and the
local-build route skipped it. The APK was correct and the paperwork described the build before it - the worse
direction, since the paperwork is what a person reads first. Fixed in the script, not in the files.

## What the manifest diff covers

`scripts/apk-diff.py` compares this deposit against the previous one (`HEAD:app-release.apk`), and
`--fail-on-removed` makes a disappeared asset stop the deposit. It answers one question: **did any file that
existed before vanish from this build?** It prints sha256 for both sides, so the baseline is identified by
content and not by a byte count - 1.1.13 and 1.1.14 are both 28,599,732 bytes, and a size cannot tell them
apart.

## The blind spot, with its number

**Green means no file disappeared. It does not mean the build is good.**

The diff cannot see behaviour that vanished inside a chunk that was rewritten. On the 1.1.13 -> 1.1.14 deposit
**122 JS/CSS chunks were rewritten** - the "motion value has one home" refactor touched `App.tsx`,
`motionPref.ts`, `StepMotion.tsx` and the styles, and Vite content-hashes every dependent chunk - so 122 chunks
appear under LOST CHUNKS and 122 under NEW CONTENT. A feature deleted from any of them would pass this gate
green, exactly as the 1.1.12 animation loss passed every behavioural check.

What covers that gap is the seven-condition gate, not this file. Keep the two claims separate: this check is
about presence, the gate is about behaviour.

Reading the chunk lists: a stem is not an identity. This repo ships two chunks called `web` (761 and 3380 bytes,
unchanged between 1.1.13 and 1.1.14), and pairing the lost and new lists by position once read as a 4.4x growth
that never happened. The script now prints an AMBIGUOUS STEMS section for any stem naming more than one chunk.

## Size moves in the 1.1.13 -> 1.1.14 diff

Asked for and answered, so the next reader does not have to re-derive them: Ramadan -2, RugAlarmScreen -2,
WorldKhatma -2, HowToPray -154, HadithLib +10 are all minifier churn. None of those five source files changed
between `878cea5` and `ec1ef04` (`git diff` empty for each), and each chunk's set of string literals is
identical on both sides; only the terser-assigned identifiers and the content-hashed filenames differ, because
the entry chunk's export table shifted.

## Who reads bundle.txt (audited 26 Dec 2026, when the prose block was removed)

`bundle.txt` used to carry a hand-written block under its first line. It is now the machine line only, and its
content lives in `PROVENANCE.txt`. Every mention of `bundle.txt` in the repository, the workflows and the
scripts was checked, because a file that quietly lost a block breaks any reader that was parsing the part that
went away:

| Reader | What it does | Affected? |
| --- | --- | --- |
| `scripts/version-check.sh:30` | `sed -n 's/^app \([0-9][0-9.]*\),.*/\1/p' bundle.txt \| head -1` - the only parser | No: anchored at `^app `, takes the first match, reads nothing past line 1 |
| `.github/workflows/android-emulator.yml:63` | `cat bundle.txt` in a "show what will be installed" step | Display only, no assertion; prints one line now instead of nineteen |
| `.github/workflows/android-emulator.yml:308` | `head -3 bundle.txt` in the same kind of display step | Display only; used to show the app line plus two prose lines, now shows the app line |
| `README.md:11` | a table describing the file | No |

So nothing parses past line 1, and `sh scripts/version-check.sh` on the 1.1.14 deposit prints
"expected version 1.1.14 (from bundle.txt)". One consequence worth knowing when reading old run logs: the two
display steps above print less than they did before 1.1.14, so a shorter emulator log is expected, not a loss.
