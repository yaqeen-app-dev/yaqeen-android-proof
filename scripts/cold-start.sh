#!/bin/sh
# How long does the installed APK take to put a first frame on screen, and what does it cost in
# memory? Read-only: it force-stops the app between runs and measures, it changes nothing.
#
# The APK ships the same bundle as the web build, on worse hardware and a slower radio, so this is
# the number that matters for a phone in the hand - the web figure is the optimistic one.
#
# Usage: sh scripts/cold-start.sh [outDir]
#   writes <outDir>/cold-start.txt with three cold runs, each holding:
#     - am start -W's TotalTime and WaitTime (TotalTime is time to the first frame)
#     - the ActivityManager "Displayed" line, which is the system's own first-frame mark
#     - the memory dump head (TOTAL PSS in KB) taken once the app has settled
set -u

OUT="${1:-artifacts}"
PKG=com.yaqeen.app
ACT="$PKG/.MainActivity"
mkdir -p "$OUT"
LOG="$OUT/cold-start.txt"
: > "$LOG"

echo "== cold start: $PKG, three runs, force-stopped between each" >> "$LOG"
for run in 1 2 3; do
  adb shell am force-stop "$PKG" 2>/dev/null || true
  sleep 3
  adb logcat -c 2>/dev/null || true
  {
    echo
    echo "-- run $run"
    echo "start:"
    adb shell am start -W -n "$ACT" 2>&1 | tr -d '\r'
    echo "displayed:"
    adb logcat -d 2>/dev/null | grep -m1 "Displayed $PKG" | tr -d '\r' || echo "(no Displayed line)"
    sleep 10
    echo "memory (settled):"
    adb shell dumpsys meminfo "$PKG" 2>/dev/null | head -25 | tr -d '\r'
  } >> "$LOG"
done

cat "$LOG"
