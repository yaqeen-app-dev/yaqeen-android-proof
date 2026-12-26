#!/bin/sh
# Drive one door out of first-run setup and report where it landed.
#
# This lives in a file rather than inline in the workflow because reactivecircus/android-emulator-runner
# executes the `script:` block ONE LINE AT A TIME with `sh -c`, so a `for` loop written inline dies with
# "Syntax error: end of file unexpected (expecting \"done\")" - which is what happened to the first run of
# onboarding-doors (both jobs failed at the socket wait, not at the app).
# Usage: sh scripts/doors-run.sh <apk> <start|skip> [artifacts-dir]
set -u
APK=${1:?usage: doors-run.sh <apk> <start|skip> [artifacts-dir]}
MODE=${2:?usage: doors-run.sh <apk> <start|skip> [artifacts-dir]}
OUT=${3:-artifacts}
PORT=9225
mkdir -p "$OUT"
# THE LOCALE IS MEASURED, NOT ASSUMED. The emulator's `-prop persist.sys.locale=ar-EG` does not take on the
# CI images - scripts/set-phone-locale.sh has carried that note since run 48066710406 - so a job that trusts
# the props opens an English app on an "Arabic" phone and then blames its driver for not seeing Arabic.
# Record what the device actually says, set it properly, record it again, and let the row carry both.
{
  echo "before: persist.sys.locale=$(adb shell getprop persist.sys.locale 2>/dev/null | tr -d '\r') ro.product.locale=$(adb shell getprop ro.product.locale 2>/dev/null | tr -d '\r')"
  echo "before: am get-config locale: $(adb shell am get-config 2>/dev/null | grep -m1 -i locale | tr -d '\r')"
} > "$OUT/device-locale.txt"
sh scripts/set-phone-locale.sh >> "$OUT/device-locale.txt" 2>&1
{
  echo "after: persist.sys.locale=$(adb shell getprop persist.sys.locale 2>/dev/null | tr -d '\r') ro.product.locale=$(adb shell getprop ro.product.locale 2>/dev/null | tr -d '\r')"
  echo "after: am get-config locale: $(adb shell am get-config 2>/dev/null | grep -m1 -i locale | tr -d '\r')"
} >> "$OUT/device-locale.txt"
cat "$OUT/device-locale.txt"

adb install -r "$APK" > "$OUT/install.txt" 2>&1; echo "install rc=$?"
adb shell pm clear com.yaqeen.app > /dev/null 2>&1
adb shell am start -n com.yaqeen.app/.MainActivity > /dev/null 2>&1
sleep 18
S=""
i=0
while [ $i -lt 8 ]; do
  P=$(adb shell pidof com.yaqeen.app | tr -d '\r')
  S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
  [ -n "$S" ] && break
  adb shell am start -n com.yaqeen.app/.MainActivity > /dev/null 2>&1
  sleep 4
  i=$((i + 1))
done
if [ -z "$S" ]; then echo "no devtools socket after 8 tries: the app never exposed a WebView" > "$OUT/door.err"; exit 1; fi
adb forward tcp:$PORT "localabstract:$S" > /dev/null 2>&1
DEVICE_LOCALE=$(adb shell getprop persist.sys.locale 2>/dev/null | tr -d '\r')
[ -n "$DEVICE_LOCALE" ] || DEVICE_LOCALE=unknown
node scripts/cdp-doors.mjs $PORT "$MODE" "$DEVICE_LOCALE" > "$OUT/door.json" 2> "$OUT/door.err"
RC=$?
cat "$OUT/door.json"; cat "$OUT/door.err"
exit $RC
