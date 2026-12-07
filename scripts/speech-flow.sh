#!/bin/sh
# The microphone check on its own, for a run on an image that carries a speech service.
set -u
mkdir -p artifacts
ADB_BIN=$(command -v adb)
adb() { timeout 60 "$ADB_BIN" "$@"; }
PKG=com.yaqeen.app
OUT=artifacts/flow.txt; : > "$OUT"
adb shell pm grant $PKG android.permission.RECORD_AUDIO >/dev/null 2>&1
adb logcat -c >/dev/null 2>&1
P=$(adb shell pidof $PKG | tr -d '\r')
if [ -z "$P" ]; then
  adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1
  sleep 12
  P=$(adb shell pidof $PKG | tr -d '\r')
fi
S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
echo "pid=$P socket=$S" > artifacts/speech-setup.txt
[ -n "$S" ] && adb forward tcp:9235 localabstract:$S >/dev/null 2>&1
node scripts/cdp-eval.mjs 9235 @scripts/cdp-speech.js > artifacts/speech.txt 2>&1
head -c 900 artifacts/speech.txt; echo
adb logcat -d > artifacts/logcat-speech.txt 2>&1
grep -iE 'SpeechRecognizer|YaqeenSpeech|RecognitionService' artifacts/logcat-speech.txt | tail -20 > artifacts/speech-logcat-lines.txt
adb shell dumpsys package $PKG | grep -A3 RECORD_AUDIO > artifacts/speech-permission.txt 2>&1
check() { if eval "$2"; then echo "PASS $1" >> "$OUT"; else echo "FAIL $1" >> "$OUT"; fi; }
check speech_plugin_present "grep -q '\"pluginPresent\":true' artifacts/speech.txt"
check speech_mic_button_on_search "grep -q '\"micButton\":true' artifacts/speech.txt"
check speech_recogniser_available "grep -q '\"available\":true' artifacts/speech.txt"
check speech_permission_granted "grep -q '\"permission\":\"granted\"' artifacts/speech.txt"
check speech_recogniser_listening "grep -qE '\"status\":\"(listening|results)\"' artifacts/speech.txt"
cat "$OUT"
! grep -q FAIL "$OUT"
