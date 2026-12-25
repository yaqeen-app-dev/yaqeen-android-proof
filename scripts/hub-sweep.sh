#!/bin/sh
# Sweep the app's own feature hub inside an already-running emulator, through the WebView devtools
# socket. Kept in a file because the workflow runners that call it execute each line of an inline
# script as its own `sh -c`, so shell variables do not survive from one line to the next and any
# multi-line if/for construct is a syntax error on its own.
#
# Usage: HUB_MODE=auto|guest sh scripts/hub-sweep.sh [port] [outDir]
#   auto   use whatever state the app is in (a signed-in session gives the account set)
#   guest  clear the app's data first, so the sweep enters through the app's own no-account path
set -u
. "$(dirname "$0")/adb-bounded.sh"

PORT="${1:-9223}"
OUT="${2:-artifacts}"
MODE="${HUB_MODE:-auto}"
mkdir -p "$OUT"

if [ "$MODE" = "guest" ]; then
  adb shell pm clear com.yaqeen.app > "$OUT/hub-clear.txt" 2>&1 || true
  adb shell monkey -p com.yaqeen.app -c android.intent.category.LAUNCHER 1 >> "$OUT/hub-clear.txt" 2>&1
  sleep 8
fi

S=""
i=1
# 45 tries at 2s: a first start after `pm clear` is a cold start with an empty WebView cache, and 60s
# was not enough for it on run 51800989303.
while [ "$i" -le 45 ]; do
  S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o 'webview_devtools_remote_[0-9]*' | head -1 | tr -d '\r')
  # Anchored: the bounded adb wrapper echoes "adb returned 1: adb shell pidof ..." into stdout, and an
  # unanchored pattern reads the 1 out of that sentence as a pid. Run 51800989303 recorded "pid=1" for
  # sixty seconds, believed the app was alive, never relaunched it, and failed with the socket message.
  P=$(adb shell pidof com.yaqeen.app 2>/dev/null | tr -d '\r' | grep -Eo '^[0-9]+' | head -1)
  echo "try $i: pid=${P:-none} socket=${S:-none}" >> "$OUT/cdp.txt"
  if [ -n "$S" ]; then break; fi
  if [ -z "$P" ] && { [ "$i" = "6" ] || [ "$i" = "20" ]; }; then
    adb shell monkey -p com.yaqeen.app -c android.intent.category.LAUNCHER 1 >> "$OUT/cdp.txt" 2>&1
    echo "the app process was gone and had to be relaunched before the sweep could attach" > "$OUT/relaunch.txt"
  fi
  sleep 2
  i=$((i + 1))
done

if [ -z "$S" ]; then
  echo "FAIL row hub:setup no WebView devtools socket appeared within 90s" >> "$OUT/hub-flow.txt"
  timeout 25 adb logcat -d -t 40 > "$OUT/hub-logcat.txt" 2>&1 || true
  exit 0
fi

echo "socket=$S" >> "$OUT/cdp.txt"
adb forward "tcp:$PORT" "localabstract:$S" >> "$OUT/cdp.txt" 2>&1

j=1
while [ "$j" -le 30 ]; do
  if curl -sf "http://127.0.0.1:$PORT/json/version" >> "$OUT/cdp.txt" 2>&1; then break; fi
  sleep 2
  j=$((j + 1))
done

timeout 1500 node scripts/emu-hub.mjs "$PORT" "$OUT" 2>&1 | tee "$OUT/hub.log"
exit 0
