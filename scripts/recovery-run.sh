#!/bin/sh
# Take the app away at the moment the recovery code is on screen, then come back and report what is left.
# In a file, not inline: the emulator runner executes `script:` one line at a time with `sh -c`, so functions
# and loops written inline do not survive.
# Usage: sh scripts/recovery-run.sh <apk> <kill|background> [artifacts-dir]
set -u
APK=${1:?usage: recovery-run.sh <apk> <kill|background> [artifacts-dir]}
HOW=${2:?usage: recovery-run.sh <apk> <kill|background> [artifacts-dir]}
OUT=${3:-artifacts}
PORT=9226
mkdir -p "$OUT"
forward() {
  P=$(adb shell pidof com.yaqeen.app | tr -d '\r')
  S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
  [ -n "$S" ] && adb forward tcp:$PORT "localabstract:$S" > /dev/null 2>&1
}
wait_socket() {
  i=0
  while [ $i -lt 8 ]; do
    forward && return 0
    adb shell am start -n com.yaqeen.app/.MainActivity > /dev/null 2>&1
    sleep 4
    i=$((i + 1))
  done
  return 1
}
adb install -r "$APK" > "$OUT/install.txt" 2>&1
adb shell pm clear com.yaqeen.app > /dev/null 2>&1
adb shell am start -n com.yaqeen.app/.MainActivity > /dev/null 2>&1
sleep 18
wait_socket || { echo "no devtools socket before signup" > "$OUT/before.err"; exit 1; }
node scripts/cdp-signup-kill.mjs $PORT before > "$OUT/before.json" 2> "$OUT/before.err"
RC=$?
cat "$OUT/before.json"; cat "$OUT/before.err"
if [ $RC -ne 0 ]; then echo "the signup never reached a visible recovery code, so the away-test has nothing to measure"; exit 1; fi
if [ "$HOW" = "kill" ]; then
  adb shell am force-stop com.yaqeen.app
  echo "killed the process (force-stop): the WebView and its sessionStorage are gone"
else
  adb shell input keyevent KEYCODE_HOME
  echo "sent the app to the background: the process and its sessionStorage survive"
fi
sleep 5
adb shell am start -n com.yaqeen.app/.MainActivity > /dev/null 2>&1
sleep 15
wait_socket || echo "no devtools socket after relaunch (the app may not have come back)" >> "$OUT/after.err"
node scripts/cdp-signup-kill.mjs $PORT after > "$OUT/after.json" 2> "$OUT/after.err"
cat "$OUT/after.json"; cat "$OUT/after.err"
python3 -c "import json;d=json.load(open('/tmp/signup-kill-state.json'));json.dump({'username':d['user'],'password':d['pass'],'email':d['user']+'@users.yaqeen.app'},open('/tmp/kill-account.json','w'))" 2>/dev/null
if [ -f /tmp/kill-account.json ]; then
  node scripts/ci-account.mjs delete --in /tmp/kill-account.json > "$OUT/delete.txt" 2>&1
  cat "$OUT/delete.txt"
fi
