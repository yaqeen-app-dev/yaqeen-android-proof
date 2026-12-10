#!/bin/sh
# Row 241: the first-run setup, on a device that has never opened the app.
#
# Run 48290423121 read the home screen after the wipe and the row went red with "no next button on the
# first screen". Two things were wrong with the row and neither is the app until proven: the wipe was
# never checked, and the app was judged the instant the socket appeared rather than after it had
# painted. This version proves the wipe, then waits for a screen, then judges.
set -u
adb_bin=$(command -v adb)
adb() { timeout 60 "$adb_bin" "$@"; }
PKG=com.yaqeen.app

# A row named "first run" has to own that state. Stop the app first so no flush can land after the wipe,
# keep the clear's own answer, and read the store back before judging anything.
adb shell am force-stop $PKG >/dev/null 2>&1
sleep 2
adb shell pm clear $PKG > artifacts/first-run-clear.txt 2>&1 || true
cat artifacts/first-run-clear.txt
adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1
sleep 12

S=""
for _i in 1 2 3 4 5 6; do
  P=$(adb shell pidof $PKG | tr -d '\r')
  if [ -n "$P" ]; then
    S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
  fi
  [ -n "$S" ] && break
  adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1
  sleep 3
done
if [ -z "$S" ]; then echo "no devtools socket after the data wipe"; exit 1; fi
adb forward tcp:9237 localabstract:$S >/dev/null 2>&1

# 1. Did the wipe take? The answer is the OS's own, not a store read: run 48316670450 read
#    yaqeen.settings.v1 back after a pm clear that printed Success and called the wipe failed, but the app
#    writes that key itself on the first boot (it is the settings object, with defaults), so the probe
#    could never come back empty and the row was red on its own precondition. What proves the wipe is
#    pm clear's Success on a stopped process; what proves the first run is the screen, which step 2 judges.
if ! grep -qi success artifacts/first-run-clear.txt; then
  echo "pm clear did not report success: $(cat artifacts/first-run-clear.txt), so this row cannot judge the first run"
  exit 1
fi
# CDP_KEEP_INTRO=1 and CDP_NO_SEAM=1: cdp-eval dismisses the welcome carousel before every expression
# unless it is told not to, and that dismissal IS the first-run setup. Run 48524440245 read this row as
# "no next button on the first screen" while the flags read afterwards said onboarded:true and
# device_onboarded:1 - the helper had clicked the setup away and then judged the screen it landed on.
CDP_KEEP_INTRO=1 CDP_NO_SEAM=1 node scripts/cdp-eval.mjs 9237 "(() => {
  const s = localStorage.getItem('yaqeen.settings.v1');
  const dev = localStorage.getItem('yaqeen.device.onboarded');
  let onboarded = null;
  try { onboarded = s ? JSON.parse(s).onboarded : null; } catch (e) { onboarded = 'unreadable'; }
  return { note: 'context only: the app writes these keys itself on boot, so their presence is not a failed wipe', settings_key: s ? 'present' : 'absent', device_onboarded: dev, onboarded };
})()" > artifacts/first-run-flags.txt 2>&1 || true
cat artifacts/first-run-flags.txt

# 2. Judge the screen, after it has painted. The app is allowed a few seconds; the body text goes into
#    the artifact either way so a red row says which screen it actually saw.
CDP_KEEP_INTRO=1 CDP_NO_SEAM=1 node scripts/cdp-eval.mjs 9237 @scripts/cdp-firstrun.js > artifacts/first-run.txt 2>&1 || true
head -c 800 artifacts/first-run.txt
node -e 'const fs=require("fs");try{const j=JSON.parse(fs.readFileSync("artifacts/first-run.txt","utf8"));process.exit(j&&j.ok===true?0:1)}catch(e){process.exit(1)}'
