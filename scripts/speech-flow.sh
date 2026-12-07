#!/bin/sh
# The microphone check on its own, for a run on an image that carries a speech service.
set -u
mkdir -p artifacts
ADB_BIN=$(command -v adb)
adb() { timeout 60 "$ADB_BIN" "$@"; }
PKG=com.yaqeen.app
OUT=artifacts/flow.txt; : > "$OUT"

adb shell pm grant $PKG android.permission.RECORD_AUDIO >/dev/null 2>&1
adb shell dumpsys package $PKG | grep -A3 RECORD_AUDIO > artifacts/speech-permission.txt 2>&1
# Does this image carry a recogniser at all? Record it, so a failure is readable.
adb shell pm list packages | grep -iE 'quicksearch|google' > artifacts/speech-packages.txt 2>&1
adb shell cmd package query-services -a android.speech.RecognitionService > artifacts/speech-services.txt 2>&1
adb shell dumpsys webviewupdate > artifacts/webview.txt 2>&1
adb logcat -c >/dev/null 2>&1

launch() {
  adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 12
}
# The devtools socket only exists once the WebView is up, and it can take a few seconds after the
# process appears. Look for it, and relaunch the app if it never shows.
sock() {
  for _try in 1 2 3 4 5 6 7 8; do
    P=$(adb shell pidof $PKG | tr -d '\r')
    if [ -n "$P" ]; then
      S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
      [ -n "$S" ] && { echo "$S"; return 0; }
    else
      launch
    fi
    sleep 4
  done
  return 1
}

P=""
S=""
launch
adb shell cat /proc/net/unix > artifacts/unix-sockets.txt 2>&1
S=$(sock)
P=$(adb shell pidof $PKG | tr -d "\r")
echo "pid=$P socket=$S" > artifacts/speech-setup.txt
if [ -z "$S" ]; then
  adb shell dumpsys activity processes > artifacts/speech-processes.txt 2>&1
  echo "FAIL speech_devtools_socket" >> "$OUT"
else
  adb forward tcp:9235 localabstract:$S >/dev/null 2>&1
  node scripts/cdp-eval.mjs 9235 @scripts/cdp-speech.js > artifacts/speech.txt 2>&1
  head -c 900 artifacts/speech.txt; echo
fi
adb logcat -d > artifacts/logcat-speech.txt 2>&1
grep -iE 'SpeechRecognizer|YaqeenSpeech|RecognitionService|quicksearch' artifacts/logcat-speech.txt | tail -20 > artifacts/speech-logcat-lines.txt

check() { if eval "$2"; then echo "PASS $1" >> "$OUT"; else echo "FAIL $1" >> "$OUT"; fi; }
check speech_plugin_present "grep -q '\"pluginPresent\":true' artifacts/speech.txt"
check speech_mic_button_on_search "grep -q '\"micButton\":true' artifacts/speech.txt"
check speech_recogniser_available "grep -q '\"available\":true' artifacts/speech.txt"
check speech_permission_granted "grep -q '\"permission\":\"granted\"' artifacts/speech.txt"
check speech_recogniser_listening "grep -qE '\"status\":\"(listening|results)\"' artifacts/speech.txt"
cat "$OUT"
! grep -q FAIL "$OUT"
