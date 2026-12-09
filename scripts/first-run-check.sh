#!/bin/sh
# Row 241: the first-run setup, on a device that has never opened the app. Wipes the app's data,
# launches, and reads the setup screen through the WebView.
set -u
adb_bin=$(command -v adb)
adb() { timeout 60 "$adb_bin" "$@"; }
PKG=com.yaqeen.app
# A row named "first run" has to own that state. pm clear on a running app is a race: the process is
# killed while the WebView is still flushing its store, and the flush can land after the wipe. Stop the
# app first, keep the clear's own answer, and read the store back before judging the screen. Run
# 48290423121: this row and the language job both opened on the home screen with no record of the state.
adb shell am force-stop $PKG >/dev/null 2>&1
sleep 2
adb shell pm clear $PKG > artifacts/first-run-clear.txt 2>&1 || true
cat artifacts/first-run-clear.txt
adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1
sleep 12
S=""
for _i in 1 2 3 4 5 6; do
  P=$(adb shell pidof $PKG | tr -d '\r')
  S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
  [ -n "$S" ] && break
  adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1
  sleep 3
done
if [ -z "$S" ]; then echo "no devtools socket after the data wipe"; exit 1; fi
adb forward tcp:9237 localabstract:$S >/dev/null 2>&1
# What the app believes about its own first run, before the screen is judged.
CDP_NO_SEAM=1 node scripts/cdp-eval.mjs 9237 "(() => { const o = {}; const s = localStorage.getItem('yaqeen.settings.v1'); o.settings_onboarded = s ? JSON.parse(s).onboarded : 'no-store'; o.guest = s ? JSON.parse(s).guest : 'no-store'; o.device_onboarded = localStorage.getItem('yaqeen.device.onboarded'); return JSON.stringify(o); })()" > artifacts/first-run-flags.txt 2>&1 || true
cat artifacts/first-run-flags.txt
node scripts/cdp-eval.mjs 9237 @scripts/cdp-firstrun.js > artifacts/first-run.txt 2>&1
head -c 800 artifacts/first-run.txt
grep -q '"ok":true' artifacts/first-run.txt
