#!/bin/sh
# The one place the device is prepared. Every job that measures the app calls this; no job installs,
# launches or sets the language anywhere else.
#
# ORDERING RULE, and it is not negotiable: ANYTHING THAT RESTARTS THE FRAMEWORK RUNS BEFORE THE INSTALL
# AND THE LAUNCH, NEVER AFTER. Setting the phone's locale does `adb shell stop` / `adb shell start`,
# which kills every app on the device. Run it after a launch and the app is gone while the measurement
# looks for it: run 51772323122 died with "FAIL row hub:setup no WebView devtools socket appeared within
# 60s" because the only process left was a notification-restore broadcast with no Activity and
# therefore no WebView. If you add a step that reboots, restarts, clears data or changes configuration,
# it belongs above the install in this file.
#
# The build assertion lives here too, for the same reason: a measurement against a different APK is not
# evidence, and the guard sat in the main job only for three dispatches.
#
# usage: device-setup.sh <artifacts-dir> [--no-launch] [--keep-locale]
#   --no-launch   install and prepare, but leave the launch to the caller. The main emulator job and the
#                 speech job use it: their own flows launch the app, and the main job's first-run rows
#                 have to see the first open rather than the second.
#   --keep-locale leave the phone in the image's own language. Only the speech job uses it: its rows are
#                 microphone rows on an image whose phone has always been English, and switching it to
#                 Arabic there would be a change nobody measured. Every job that sweeps the Arabic UI
#                 takes the locale.
set -u
. "$(dirname "$0")/adb-bounded.sh"
OUT=${1:-artifacts}
LAUNCH=1
SET_LOCALE=1
for _a in "$@"; do
  [ "$_a" = "--no-launch" ] && LAUNCH=0
  [ "$_a" = "--keep-locale" ] && SET_LOCALE=0
done
mkdir -p "$OUT"
APK=${EMU_APK:-app-release.apk}
PKG=com.yaqeen.app
say() { echo "[setup $(date -u +%H:%M:%S)] $*"; }
prop() { adb shell getprop "$1" 2>/dev/null | tr -d '\r'; }

# A failure that needs a second dispatch to explain itself is half a failure. Everything below is what
# the next reader would have asked for: was the device even up, which locale did it end with, is the
# process alive, is there a socket, what is on top, and what did it say before it stopped.
die() {
  {
    echo "== device-setup failed: $*"
    echo "-- boot: sys.boot_completed=$(prop sys.boot_completed) sdk=$(prop ro.build.version.sdk)"
    echo "-- locale: persist.sys.locale=$(prop persist.sys.locale) ro.product.locale=$(prop ro.product.locale)"
    echo "-- pid: $(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r')"
    echo "-- sockets: $(adb shell cat /proc/net/unix 2>/dev/null | grep -o 'webview_devtools_remote_[0-9]*' | head -3 | tr '\n' ' ')"
    echo "-- top activity: $(adb shell dumpsys activity activities 2>/dev/null | grep -m1 -E 'topResumedActivity|mResumedActivity')"
    echo "-- exit-info (why the app process last stopped):"
    adb shell dumpsys activity exit-info "$PKG" 2>&1 | head -25
    echo "-- the app's own lines in logcat, and AndroidRuntime:"
    adb logcat -d 2>/dev/null | grep -iE "yaqeen|AndroidRuntime|FATAL" | tail -30
    echo "-- crash buffer:"
    adb logcat -b crash -d 2>&1 | tail -30
    echo "-- last 40 logcat lines:"
    adb logcat -d -t 40 2>&1
  } | tee "$OUT/setup-failure.txt"
  echo "::error::device-setup: $*"
  exit 1
}

# ---- 1. the build must be the pinned one -------------------------------------------------------------
say "pinned build check: $APK"
[ -f "$APK" ] || die "no APK at $APK"
SIZE=$(stat -c %s "$APK")
SHA=$(sha256sum "$APK" | cut -d' ' -f1)
ENTRY=$(unzip -l "$APK" | grep -oE 'assets/public/assets/index-[A-Za-z0-9_-]+\.js' | head -1)
ENTRY_SIZE=$(unzip -l "$APK" | grep -E 'assets/public/assets/index-[A-Za-z0-9_-]+\.js' | head -1 | awk '{print $1}')
say "APK size=$SIZE sha256=$SHA entry=$ENTRY size=$ENTRY_SIZE"
[ "$SHA" = "124c73cf457e47792b63adb7520eaccb5410e3f654ccf629c6a44d4866b1f42f" ] || die "the APK is not the pinned 1.1.12 build (sha256 $SHA)"
[ "$SIZE" = "28599732" ] || die "the APK is not the pinned 1.1.12 build (size $SIZE)"
[ "$ENTRY" = "assets/public/assets/index-bJS7cy5p.js" ] || die "the entry bundle is $ENTRY, not the one 1.1.12 ships"
[ "$ENTRY_SIZE" = "947797" ] || die "the entry bundle is $ENTRY_SIZE bytes, not 947797"
printf 'APK size=%s sha256=%s\nENTRY BUNDLE=%s size=%s\n' "$SIZE" "$SHA" "$ENTRY" "$ENTRY_SIZE" > "$OUT/pinned-build.txt"

# ---- 2. the framework restart comes first (see the ordering rule at the top) --------------------------
say "webview state"
adb shell dumpsys webviewupdate > "$OUT/webview.txt" 2>&1
if [ "$SET_LOCALE" = 1 ]; then
  say "locale (this restarts the framework)"
  sh "$(dirname "$0")/set-phone-locale.sh" 2>&1 | tee "$OUT/phone-locale.txt"
  L=$(prop persist.sys.locale)
  [ "$L" = "ar-EG" ] || die "the phone did not take the Arabic locale (persist.sys.locale=${L:-empty}); a sweep in English reports ok for every entry and measures nothing"
else
  L=$(prop persist.sys.locale)
  say "locale left as the image ships it: ${L:-unset}"
  echo "phone locale: persist.sys.locale=${L:-none} (left alone: this job does not measure the language)" > "$OUT/phone-locale.txt"
fi
# sys.boot_completed does NOT go back to 0 when the framework restarts, so waiting on it returns at once
# and the install and launch happen while system_server is still coming up: run 51776050900 installed and
# launched at 11:15:10 while the device was still answering "Can't find service: activity" (11:15:03),
# the app never started, and the only trace was a launcher on top and no socket. Wait for the framework
# to actually answer: the activity service, the boot property, and the package manager.
say "waiting for the framework to come back"
_i=0; READY=0; A=""; B=""; C=""
_MAX=${SETUP_READY_TRIES:-60}
while [ "$_i" -lt "$_MAX" ]; do
  _i=$((_i + 1))
  adb wait-for-device >/dev/null 2>&1 || true
  A=$(adb shell service check activity 2>/dev/null | tr -d '\r')
  B=$(prop sys.boot_completed)
  C=$(adb shell pm path android 2>/dev/null | tr -d '\r')
  if echo "$A" | grep -q "Service activity: found" && [ "$B" = "1" ] && echo "$C" | grep -q "^package:"; then READY=1; break; fi
  sleep 3
done
[ "$READY" = "1" ] || die "the framework never came back after the locale restart (activity=${A:-none} boot=${B:-none} pm=${C:-none})"
say "framework is up: activity=found boot=1 package manager answering"

# ---- 3. install, from nothing ---------------------------------------------------------------
say "uninstall any previous copy, then install"
adb uninstall "$PKG" > "$OUT/first-install.txt" 2>&1 || true
timeout 300 adb install "$APK" 2>&1 | tee -a "$OUT/install.txt" "$OUT/first-install.txt"
grep -q "Success" "$OUT/install.txt" || die "install did not report Success"
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS 2>/dev/null || true

# ---- 4. launch, and prove the WebView socket before anything is measured -----------------------
if [ "$LAUNCH" = 1 ]; then
  adb logcat -c >/dev/null 2>&1 || true
  say "launch"
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 > "$OUT/launch.txt" 2>&1
  # The pid is taken by pattern, never by "is there output": the bounded adb wrapper echoes its own
  # failures into stdout, so `pidof | grep -q .` matched the echo "adb returned 1: adb shell pidof ..."
  # and reported a running app that did not exist (run 51776050900, and cdp.txt's "pid=adb" before it).
  running() { adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' | grep -Eqo '^[0-9]+'; }
  _i=0
  while [ "$_i" -lt 30 ]; do
    running && break
    _i=$((_i + 1)); sleep 2
  done
  if ! running; then
    say "not up after the monkey launch; starting the activity directly"
    adb shell am start -W -n "$PKG/.MainActivity" >> "$OUT/launch.txt" 2>&1 || true
    _i=0
    while [ "$_i" -lt 15 ]; do
      running && break
      _i=$((_i + 1)); sleep 2
    done
  fi
  adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' | grep -Eo '^[0-9]+' > "$OUT/pid.txt" 2>&1 || true
  running || die "the app is not running after the launch (see artifacts/launch.txt)"
  say "app pid=$(cat "$OUT/pid.txt" 2>/dev/null)"
  say "waiting for the WebView devtools socket"
  S=""
  _i=0
  while [ "$_i" -lt 45 ]; do
    _i=$((_i + 1))
    # The bounded adb wrapper echoes its own failures into stdout, so the pid is taken by pattern:
    # reading it raw is what made every cdp.txt open with the nonsense line "pid=adb".
    P=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r' | grep -Eo '[0-9]+' | head -1)
    S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o 'webview_devtools_remote_[0-9]*' | head -1 | tr -d '\r')
    echo "try $_i: pid=${P:-none} socket=${S:-none}" >> "$OUT/cdp.txt"
    [ -n "$S" ] && break
    sleep 2
  done
  [ -n "$S" ] || die "no WebView devtools socket appeared within 90s; the app is running but its WebView never became debuggable"
  echo "socket=$S" >> "$OUT/cdp.txt"
  say "socket=$S"
fi

printf 'pinned=%s\nlocale=%s\nsocket=%s\n' "$SHA" "$L" "${S:-not launched}" > "$OUT/device-setup.txt"
say "device ready: locale=$L${S:+ socket=$S}"
