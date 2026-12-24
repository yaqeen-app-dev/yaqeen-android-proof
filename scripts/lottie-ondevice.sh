#!/bin/sh
# Everything the lottie-guides run does on the device, in a file rather than inline: the workflow
# runner executes each line of an inline script as its own `sh -c`, so a loop or a `for` there is a
# syntax error and a non-zero exit from a harmless command ends the job (monkey exits 252 when it
# cannot find the activity, which is exactly what happens on a cold emulator before the app settles).
#
# Usage: sh scripts/lottie-ondevice.sh <apk> <outDir>
set -u
APK="${1:-app-release.apk}"
OUT="${2:-artifacts}"
mkdir -p "$OUT"

say() { echo "[ondevice $(date -u +%H:%M:%S)] $*"; }
adb_() { timeout 90 adb "$@"; }

sha256sum "$APK" | tee "$OUT/apk-sha256.txt"
say "installing $APK"
timeout 300 adb install -r "$APK" > "$OUT/install.txt" 2>&1 || { say "install failed"; cat "$OUT/install.txt"; exit 1; }

adb_ shell pm grant com.yaqeen.app android.permission.POST_NOTIFICATIONS > /dev/null 2>&1 || true
adb_ logcat -c > /dev/null 2>&1 || true

say "launching"
adb_ shell monkey -p com.yaqeen.app -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1 || true
i=1
while [ "$i" -le 30 ]; do
  if adb_ shell pidof com.yaqeen.app | grep -q .; then break; fi
  sleep 2
  i=$((i + 1))
done
adb_ shell pidof com.yaqeen.app > "$OUT/pid.txt" 2>&1 || true
if ! adb_ shell pidof com.yaqeen.app | grep -q .; then
  say "app not running after 60s; relaunching once"
  adb_ shell monkey -p com.yaqeen.app -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1 || true
  sleep 15
fi
adb_ shell dumpsys webviewupdate > "$OUT/webview.txt" 2>&1 || true
adb_ shell dumpsys activity exit-info com.yaqeen.app > "$OUT/exit-info.txt" 2>&1 || true

say "signing in"
sh scripts/emu-signin.sh > "$OUT/signin.txt" 2>&1 || say "sign-in returned non-zero; see signin.txt"
node scripts/cdp-eval.mjs 9223 @scripts/cdp-dismiss-intro.js > "$OUT/intro.txt" 2>&1 || true

say "running the guide proof"
sh scripts/lottie-guides.sh 9223 "$OUT" > "$OUT/lottie-log.txt" 2>&1
rc=$?
cat "$OUT/lottie-log.txt"
adb_ logcat -d > "$OUT/logcat.txt" 2>&1 || true
say "exit $rc"
exit $rc
