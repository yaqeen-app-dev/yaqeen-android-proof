#!/bin/sh
# Runs inside the emulator. Installs the debug APK, launches it, runs the flow, fails on a crash.
# Every adb call has its own timeout: a bare adb command can block forever when the device goes
# offline, and a hung run used to eat the whole job with nothing in the log to show for it.
set -u
. "$(dirname "$0")/adb-bounded.sh"
mkdir -p artifacts
say() { echo "[smoke $(date -u +%H:%M:%S)] $*"; }
ADB="timeout 60 adb"
APK=${EMU_APK:-android/app/build/outputs/apk/debug/app-debug.apk}
say "installing $APK"
timeout 240 adb install -r "$APK" || { say "install failed"; exit 1; }
# Record which WebView the image ships: an old WebView is the difference between a clean run and a crash.
$ADB shell dumpsys webviewupdate > artifacts/webview.txt 2>&1
$ADB logcat -c
# The WebView command line is left alone by default: three runs that set
# --disable-gpu-rasterization all ended with the app process dying seconds after launch with no crash
# in logcat, so the flag is the suspect, not the fix. Set WEBVIEW_FLAGS=1 to try it again.
if [ "${WEBVIEW_FLAGS:-}" = 1 ]; then
  $ADB shell 'echo "_ --disable-gpu-rasterization --disable-gpu-compositing --disable-accelerated-2d-canvas" > /data/local/tmp/webview-command-line' 2>/dev/null
  $ADB shell chmod 644 /data/local/tmp/webview-command-line 2>/dev/null
fi
$ADB shell cat /data/local/tmp/webview-command-line > artifacts/webview-flags.txt 2>&1
$ADB shell pm grant com.yaqeen.app android.permission.POST_NOTIFICATIONS 2>/dev/null
PKG=$(aapt dump badging "$APK" 2>/dev/null | sed -n "s/^package: name='\([^']*\)'.*/\1/p")
[ -z "$PKG" ] && PKG=$(grep -o '"appId": *"[^"]*"' capacitor.config.* | head -1 | sed 's/.*"\([^"]*\)"$/\1/')
say "package: $PKG"

launch() {
  $ADB shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
  # Poll instead of one fixed sleep. On a cold emulator the first launch took sixteen seconds in run
  # 48138318440, the old fifteen-second sleep declared the app dead, and the relaunch is what actually
  # started it - so the gate failed a launch that was merely slow.
  for _i in $(seq 1 30); do
    $ADB shell pidof "$PKG" | grep -q . && break
    sleep 2
  done
  $ADB shell pidof "$PKG" | grep -q . || {
    say "app not running after 60 s; relaunching once"
    $ADB shell dumpsys activity exit-info "$PKG" >> artifacts/exit-info.txt 2>&1
    $ADB shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
    sleep 15
  }
  $ADB shell dumpsys activity exit-info "$PKG" > artifacts/exit-info.txt 2>&1
  $ADB shell pidof "$PKG" > /dev/null || { say "app not running"; head -20 artifacts/exit-info.txt 2>/dev/null; return 1; }
}

say "launching"
launch || exit 1

if [ "${EMU_ONLY:-}" = alarm ]; then
  # Alarm-only run: straight to the flow, no monkey, no extra taps.
  $ADB logcat -d > artifacts/launch-log.txt 2>&1
  $ADB shell dumpsys activity processes > artifacts/processes.txt 2>&1
  say "alarm-only: running the flow"
  sh scripts/emu-flow.sh || { say "flow checks failed"; exit 1; }
  say "emulator smoke ok"
  exit 0
fi

if [ "${EMU_ONLY:-}" = family ]; then
  # Family-only run: the flow's own install, launch, sign-in and language gate run first, then the
  # family block. No monkey, no extra taps: the family rows need the app on a screen they can drive.
  $ADB logcat -d > artifacts/launch-log.txt 2>&1
  say "family-only: running the flow"
  sh scripts/emu-flow.sh || { say "flow checks failed"; exit 1; }
  say "emulator smoke ok (family)"
  exit 0
fi

$ADB exec-out screencap -p > artifacts/01-launch.png
$ADB shell uiautomator dump /sdcard/ui1.xml > /dev/null 2>&1 && $ADB pull /sdcard/ui1.xml artifacts/ui1.xml > /dev/null 2>&1
$ADB shell input tap 540 1200; sleep 3
$ADB exec-out screencap -p > artifacts/02-after-tap.png
$ADB shell input keyevent KEYCODE_BACK; sleep 2
$ADB shell input keyevent KEYCODE_HOME; sleep 2
launch || exit 1
$ADB exec-out screencap -p > artifacts/03-resume.png
if [ "${EMU_QUICK:-}" = 1 ]; then
  say "quick mode: skipping the monkey run"
  $ADB shell input keyevent KEYCODE_BACK; sleep 2
  $ADB exec-out screencap -p > artifacts/03b-after-back.png
  launch || exit 1
  $ADB logcat -d > artifacts/logcat.txt
  if grep -q "FATAL EXCEPTION" artifacts/logcat.txt || grep -qE "Fatal signal .*$PKG" artifacts/logcat.txt; then say "CRASH found"; exit 1; fi
  say "running the flow (quick)"
  sh scripts/emu-flow.sh || { say "flow checks failed"; exit 1; }
  say "emulator smoke ok (quick)"
  exit 0
fi
$ADB shell monkey -p "$PKG" --throttle 300 -s 42 300 > artifacts/monkey.txt 2>&1
$ADB exec-out screencap -p > artifacts/04-after-monkey.png
$ADB logcat -d > artifacts/logcat.txt
if grep -q "js.error" artifacts/logcat.txt; then say "JS error in the app"; grep "js.error" artifacts/logcat.txt | head -3; exit 1; fi
if grep -A6 "FATAL EXCEPTION" artifacts/logcat.txt | grep -q "Process: $PKG" || grep -q "ANR in $PKG" artifacts/logcat.txt || grep -qE "Fatal signal .*$PKG" artifacts/logcat.txt; then say "CRASH or ANR found (Java or native)"; exit 1; fi
# The app can be killed by the system instead of crashing. On run 47988901202 the emulator's Google Play
# Services processes died at 04:47:58 and the platform killed the app 34ms later ("depends on provider
# com.google.android.gms/.fonts.provider.FontsProvider in dying proc com.google.android.gms.persistent"),
# with no FATAL EXCEPTION from our package anywhere in logcat. That says nothing about the app, so it is
# recorded and the app is launched once more; a real crash or ANR in our package still fails right here.
if ! $ADB shell pidof "$PKG" > /dev/null; then
  say "app not running after the monkey run; reading why"
  KILL=$(grep -E "Killing .*$PKG|Force removing ActivityRecord.*$PKG" artifacts/logcat.txt 2>/dev/null | tail -3)
  echo "$KILL" > artifacts/after-monkey-kill.txt
  echo "$KILL"
  if grep -A6 "FATAL EXCEPTION" artifacts/logcat.txt | grep -q "Process: $PKG" || grep -q "ANR in $PKG" artifacts/logcat.txt || grep -qE "Fatal signal .*$PKG" artifacts/logcat.txt; then
    say "CRASH or ANR found after the monkey run"; exit 1
  fi
  case "$KILL" in
    *"depends on provider"*|*"has died"*|*"lowmemorykiller"*)
      say "the system killed the app, no crash in our package; launching it again"
      launch || exit 1
      $ADB shell pidof "$PKG" > /dev/null || { say "app still not running after a relaunch"; exit 1; }
      ;;
    *)
      say "app not running after the monkey run and the kill reason is not in logcat"; exit 1
      ;;
  esac
fi
say "running the flow"
sh scripts/emu-flow.sh || { say "flow checks failed"; exit 1; }
say "emulator smoke ok"
