#!/usr/bin/env bash
# Hold the app open on the emulator and sample memory until the run is over.
#
# Why this is a script and not an inline `script:` block: the emulator runner executes
# each line of its `script:` input as a separate `sh -c`, so shell variables do not
# survive from one line to the next. Run 51512395972 died on exactly that - `PKG` was
# empty by the time `adb shell monkey -p $PKG` ran, monkey exited 255, and the job
# reported a failure that had nothing to do with the build. Everything that needs a
# variable lives here, inside one shell.
#
# Usage: soak.sh <hours> <apk> [interval_minutes]
# Fails loudly with a one-line reason when the guest never boots, the APK does not
# install, or the app never comes up - an empty CSV must never look like a quiet run.

set -u

HOURS="${1:?usage: soak.sh <hours> <apk> [interval_minutes]}"
APK="${2:?usage: soak.sh <hours> <apk> [interval_minutes]}"
INTERVAL="${3:-10}"
PKG=com.yaqeen.app
BOOT_TIMEOUT="${BOOT_TIMEOUT:-600}"
OUT=artifacts

mkdir -p "$OUT"

say() { echo "[soak] $*"; }
die() { echo "[soak] FAILED: $*" >&2; exit 1; }

# ---------------------------------------------------------------- boot gate
# The runner boots the guest itself, but its wait can end on an offline device and
# leave the script running against nothing. Ask the device directly, reconnect when
# adb says it is offline, and refuse to go on until it answers with 1.
adb start-server >/dev/null 2>&1 || true
say "waiting for the device to answer sys.boot_completed (up to ${BOOT_TIMEOUT}s)"
booted=0
waited=0
last="(no answer yet)"
while [ "$waited" -lt "$BOOT_TIMEOUT" ]; do
  answer=$(adb shell getprop sys.boot_completed 2>&1 | tr -d '\r' | head -1)
  last="$answer"
  case "$answer" in
    1) booted=1; break ;;
  esac
  case "$answer" in
    *offline*|*"device not found"*|*"no devices"*|*"error"*)
      say "adb reports '$answer' at ${waited}s - reconnecting"
      adb reconnect offline >/dev/null 2>&1 || true
      adb start-server >/dev/null 2>&1 || true
      ;;
  esac
  sleep 5
  waited=$((waited + 5))
done
if [ "$booted" != "1" ]; then
  echo "device never booted in ${BOOT_TIMEOUT} seconds (last getprop answer: '${last}')" >&2
  die "device never booted in ${BOOT_TIMEOUT} seconds (last getprop answer: '${last}')"
fi
say "device booted after ${waited}s"

# ---------------------------------------------------------------- install
say "installing $APK"
timeout 300 adb install -r "$APK" 2>&1 | tee "$OUT/install.txt"
if ! grep -q '^Success' "$OUT/install.txt"; then
  die "apk did not install: $(tr '\n' ' ' < "$OUT/install.txt" | tail -c 300)"
fi

adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS 2>/dev/null || true
adb shell input keyevent 82 >/dev/null 2>&1 || true

# ---------------------------------------------------------------- launch
say "launching $PKG"
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 > "$OUT/launch.txt" 2>&1 || true
launched=0
for _i in $(seq 1 45); do
  if adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' | grep -q .; then launched=1; break; fi
  sleep 2
done
if [ "$launched" != "1" ]; then
  cat "$OUT/launch.txt" >&2 || true
  adb logcat -d 2>/dev/null | tail -100 >&2 || true
  die "$PKG never started (no pid after 90s); launch output and logcat tail above"
fi
say "pid $(adb shell pidof "$PKG" | tr -d '\r')"

adb logcat -c || true

# ---------------------------------------------------------------- sample loop
MINUTES=$(python3 -c "print(int(float('${HOURS}') * 60))")
say "sampling every ${INTERVAL} minutes for ${MINUTES} minutes"
echo "sample,elapsed_min,alive,pss_kb,java_heap_kb,screen,lmgk_since,anr_since" | tee "$OUT/soak-samples.csv"

n=0
while [ "$n" -lt "$MINUTES" ]; do
  sleep $((INTERVAL * 60))
  n=$((n + INTERVAL))
  f="$OUT/meminfo-$n.txt"
  adb shell dumpsys meminfo "$PKG" > "$f" 2>&1 || true
  # App Summary "TOTAL:" is the app's own Pss; the meminfo table row is the fallback.
  pss=$(awk '/^[[:space:]]+TOTAL:/{print $2; exit}' "$f" | tr -d ' \r')
  [ -n "$pss" ] || pss=$(awk '/^[[:space:]]*TOTAL[[:space:]]+[0-9]/{print $2; exit}' "$f" | tr -d ' \r')
  heap=$(awk '/Java Heap:/{print $3; exit}' "$f" | tr -d ' \r')
  alive=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' | head -c 40)
  [ -n "$alive" ] && alive=yes || alive=no
  screen=$(adb shell dumpsys activity activities 2>/dev/null | grep -m1 -o "$PKG/[A-Za-z0-9_.]*" | head -1)
  lmgk=$(adb logcat -d 2>/dev/null | grep -c -i "lowmemorykiller\|onTrimMemory" || true)
  anr=$(adb logcat -d 2>/dev/null | grep -c -i "ANR in $PKG" || true)
  echo "$n,$n,$alive,${pss:-?},${heap:-?},${screen:-?},$lmgk,$anr" | tee -a "$OUT/soak-samples.csv"
  echo "[soak] meminfo: $(grep -m1 'TOTAL' "$f" || echo 'no TOTAL line')"
done

# ---------------------------------------------------------------- close out
adb logcat -d > "$OUT/logcat.txt" 2>&1 || true
say "logcat tail"
tail -200 "$OUT/logcat.txt" || true
say "crash buffer"
adb logcat -b crash -d 2>&1 | tail -100 || true
say "ANR traces"
adb shell ls -l /data/anr 2>&1 | head -50 || true

samples=$(($(wc -l < "$OUT/soak-samples.csv") - 1))
say "done: ${samples} samples over ${MINUTES} minutes"
[ "$samples" -ge 1 ] || die "no samples were written"
