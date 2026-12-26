#!/bin/sh
# Three memory samples two minutes apart, in a file because the emulator runner executes `script:` one line
# at a time with `sh -c`: a multi-line for loop written inline dies with «Syntax error: end of file
# unexpected (expecting "done")» and takes the rest of the job with it - which is exactly what happened to
# the hub sweep on 1.1.16 (run 51949507449): the loop was before the sweep, so the sweep never ran.
# Usage: sh scripts/mem-samples.sh [artifacts-dir] [samples] [seconds-between]
set -u
OUT=${1:-artifacts}
N=${2:-3}
GAP=${3:-120}
mkdir -p "$OUT"
i=1
while [ "$i" -le "$N" ]; do
  sleep "$GAP"
  adb shell dumpsys meminfo com.yaqeen.app > "$OUT/meminfo-$i.txt" 2>&1 || true
  echo "sample $i: $(grep -m1 'TOTAL' "$OUT/meminfo-$i.txt" || echo 'no TOTAL line')"
  i=$((i + 1))
done
