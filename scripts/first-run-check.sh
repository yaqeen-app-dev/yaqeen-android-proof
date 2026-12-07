#!/bin/sh
# Row 241: the first-run setup, on a device that has never opened the app. Wipes the app's data,
# launches, and reads the setup screen through the WebView.
set -u
adb_bin=$(command -v adb)
adb() { timeout 60 "$adb_bin" "$@"; }
PKG=com.yaqeen.app
adb shell pm clear $PKG >/dev/null 2>&1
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
node scripts/cdp-eval.mjs 9237 @scripts/cdp-firstrun.js > artifacts/first-run.txt 2>&1
head -c 800 artifacts/first-run.txt
grep -q '"ok":true' artifacts/first-run.txt
