#!/bin/sh
# Everything the account-proofs job does on the device, in one file.
#
# NOT INLINE IN THE WORKFLOW, and this is the second time the reason has bitten: the emulator runner executes each
# line of `script:` as its own `sh -c`, so a multi-line `{ ... } > file` block is a syntax error on its own and the
# job dies before it installs anything. Run 51966860131 failed exactly there, one line after the locale echo:
# «/usr/bin/sh: 1: Syntax error: end of file unexpected (expecting "}")».
set -u
OUT="${1:-artifacts}"
APK="${EMU_APK:-app-release.apk}"
PORT="${PORT:-9223}"
mkdir -p "$OUT"

echo "== locale first: this app is Arabic-first and the proofs read Arabic labels"
printf 'before: persist.sys.locale=%s ro.product.locale=%s\n' \
  "$(adb shell getprop persist.sys.locale 2>/dev/null | tr -d '\r')" \
  "$(adb shell getprop ro.product.locale 2>/dev/null | tr -d '\r')" > "$OUT/device-locale.txt"
sh scripts/set-phone-locale.sh >> "$OUT/device-locale.txt" 2>&1
printf 'after: persist.sys.locale=%s\n' "$(adb shell getprop persist.sys.locale 2>/dev/null | tr -d '\r')" >> "$OUT/device-locale.txt"
cat "$OUT/device-locale.txt"

echo "== install"
timeout 240 adb install "$APK" 2>&1 | tee "$OUT/install.txt"

echo "== permissions, deliberately split: the camera GRANTED, the microphone REFUSED"
adb shell pm grant com.yaqeen.app android.permission.CAMERA >> "$OUT/permissions.txt" 2>&1 || true
adb shell pm revoke com.yaqeen.app android.permission.RECORD_AUDIO >> "$OUT/permissions.txt" 2>&1 || true
adb shell pm grant com.yaqeen.app android.permission.POST_NOTIFICATIONS >> "$OUT/permissions.txt" 2>&1 || true
adb shell dumpsys package com.yaqeen.app 2>/dev/null | grep -E "android.permission.(CAMERA|RECORD_AUDIO)" | head -6 >> "$OUT/permissions.txt" 2>&1 || true
cat "$OUT/permissions.txt"

echo "== launch and attach"
adb shell am force-stop com.yaqeen.app >/dev/null 2>&1 || true
adb shell monkey -p com.yaqeen.app -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
i=1
while [ "$i" -le 30 ]; do
  adb shell pidof com.yaqeen.app | grep -q . && break
  sleep 2
  i=$((i + 1))
done
sleep 12
S=""
i=1
while [ "$i" -le 45 ]; do
  S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o 'webview_devtools_remote_[0-9]*' | head -1 | tr -d '\r')
  [ -n "$S" ] && break
  if [ -z "$S" ] && [ "$i" = "15" ]; then
    adb shell am force-stop com.yaqeen.app >/dev/null 2>&1 || true
    sleep 2
    adb shell monkey -p com.yaqeen.app -c android.intent.category.LAUNCHER 1 >> "$OUT/cdp.txt" 2>&1
    echo "no devtools socket after 30s: force-stopped and relaunched the app" >> "$OUT/relaunch.txt"
  fi
  sleep 2
  i=$((i + 1))
done
echo "socket=${S:-none}" | tee "$OUT/cdp.txt"
if [ -z "$S" ]; then
  echo "FAIL row proofs:setup no WebView devtools socket appeared within 90s | see relaunch.txt and the logcat" >> "$OUT/account-proofs.txt"
  adb logcat -d -t 60 > "$OUT/no-socket-logcat.txt" 2>&1 || true
  exit 0
fi
adb forward "tcp:$PORT" "localabstract:$S" >> "$OUT/cdp.txt" 2>&1
i=1
while [ "$i" -le 20 ]; do
  curl -sf "http://127.0.0.1:$PORT/json/version" >> "$OUT/cdp.txt" 2>&1 && break
  sleep 2
  i=$((i + 1))
done

echo "== the six proofs"
node scripts/cdp-account-proofs.mjs "$PORT" "$OUT"
RC=$?
# THE EXIT CODE IS A FACT, AND IT BELONGS IN THE RECORD. "at least one row failed" was written by a crashed driver that
# had attempted no row at all (run 51967650263). Say what happened, in the words that happened.
if [ "$RC" -ne 0 ]; then
  if [ -s "$OUT/account-proofs.txt" ]; then
    echo "the driver exited $RC after writing $(wc -l < "$OUT/account-proofs.txt" | tr -d ' ') row(s); any row not listed is UNRUN" >> "$OUT/harness-failed.txt"
  else
    printf 'FAIL proof:driver | why: the driver exited %s and wrote no row at all - all six proofs are UNRUN\n' "$RC" >> "$OUT/account-proofs.txt"
    echo "the driver exited $RC and wrote no row: the six proofs are UNRUN, not failed and not passed" >> "$OUT/harness-failed.txt"
  fi
fi
adb logcat -d > "$OUT/logcat.txt" 2>&1 || true
exit 0
