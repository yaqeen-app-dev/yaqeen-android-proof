#!/bin/sh
# Does this emulator image have an Arabic voice at all?
# Read-only: package inventory, the default synth, the engine dump, and any ar-* voices.
set -u
OUT="${1:-artifacts}"
mkdir -p "$OUT"
{
  echo "== packages matching tts/speech"
  adb shell pm list packages 2>/dev/null | grep -iE 'tts|speech' || echo "none"
  echo
  echo "== default synth"
  adb shell settings get secure tts_default_synth 2>/dev/null
  echo
  echo "== dumpsys texttospeech (head)"
  adb shell dumpsys texttospeech 2>/dev/null | head -60
  echo
  echo "== voices the engine lists (ar only)"
  adb shell dumpsys texttospeech 2>/dev/null | grep -iE 'ar[-_]|ara' | head -20 || true
  echo
  echo "== device locale"
  adb shell getprop persist.sys.locale 2>/dev/null
  adb shell getprop ro.product.locale 2>/dev/null
  echo
  echo "== speech-rate / tts settings"
  adb shell settings get secure tts_default_rate 2>/dev/null
  adb shell settings get secure tts_default_pitch 2>/dev/null
} > "$OUT/tts-device.txt" 2>&1
cat "$OUT/tts-device.txt"
