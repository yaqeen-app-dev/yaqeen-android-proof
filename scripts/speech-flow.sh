#!/bin/sh
# The microphone check on its own, for a run on an image that carries a speech service.
# It reads the app's own self-test from the device log instead of driving the WebView, because the
# Play-services image does not expose the WebView debug socket to the shell (see docs/SPEECH-PROOF.md).
set -u
mkdir -p artifacts
ADB_BIN=$(command -v adb)
adb() { timeout 60 "$ADB_BIN" "$@"; }
PKG=com.yaqeen.app
OUT=artifacts/flow.txt; : > "$OUT"

adb shell pm grant $PKG android.permission.RECORD_AUDIO >/dev/null 2>&1
adb shell dumpsys package $PKG | grep -A3 RECORD_AUDIO > artifacts/speech-permission.txt 2>&1
adb shell cmd package query-services -a android.speech.RecognitionService > artifacts/speech-services.txt 2>&1
adb shell pm list packages | grep -iE 'quicksearch|google' > artifacts/speech-packages.txt 2>&1
adb logcat -c >/dev/null 2>&1
adb shell am force-stop $PKG >/dev/null 2>&1
sleep 2
adb shell am start -n $PKG/.MainActivity --es yaqeen_selftest speech > artifacts/speech-launch.txt 2>&1
sleep 25
adb shell pidof $PKG > artifacts/speech-pid.txt 2>&1
adb logcat -d > artifacts/logcat-speech.txt 2>&1
grep "YaqeenSelfTest" artifacts/logcat-speech.txt > artifacts/selftest.txt 2>&1
cat artifacts/selftest.txt

check() { if eval "$2"; then echo "PASS $1" >> "$OUT"; else echo "FAIL $1" >> "$OUT"; fi; }
check speech_selftest_ran "test -s artifacts/selftest.txt"
check speech_recogniser_available "grep -q 'available=true' artifacts/selftest.txt"
check speech_permission_granted "grep -q 'permission=granted' artifacts/selftest.txt"
check speech_recogniser_listening "grep -qE 'status=(listening|results)' artifacts/selftest.txt"
cat "$OUT"
! grep -q FAIL "$OUT"
