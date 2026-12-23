#!/bin/sh
# Does the app actually make sound on this device?
# Three device-level signals are captured before and after pressing play on one surah, so a player
# left running by an earlier step cannot be mistaken for one this press started. The app's own
# screen is recorded too, but it is not the verdict.
#
# Usage: sh scripts/audio-probe.sh [port] [outDir]
set -u
PORT="${1:-9223}"
OUT="${2:-artifacts}"
mkdir -p "$OUT"
V="$OUT/audio-verdict.txt"
: > "$V"
say() { echo "$@" | tee -a "$V"; }

snap() { # snap <tag>
  adb shell dumpsys audio               > "$OUT/audio-$1.txt" 2>&1 || true
  adb shell dumpsys media_session       > "$OUT/media-session-$1.txt" 2>&1 || true
  adb logcat -d -v brief                > "$OUT/logcat-$1.txt" 2>&1 || true
}

say "== audio probe $(date -u +%FT%TZ)"
say "-- device"
adb shell getprop ro.build.version.sdk 2>/dev/null | sed 's/^/sdk=/' | tee -a "$V"
adb shell getprop ro.product.model 2>/dev/null | sed 's/^/model=/' | tee -a "$V"

say "-- snapshot before"
snap before
say "players-before=$(grep -c 'AudioPlaybackConfiguration' "$OUT/audio-before.txt" 2>/dev/null || echo 0)"
say "sessions-before=$(grep -c 'MediaSession' "$OUT/media-session-before.txt" 2>/dev/null || echo 0)"

# The socket name carries the app's pid, and every restart before this step - the first-install
# launch, three cold-start runs - replaces it, so a forward made earlier can point at a socket that
# is gone. Establish it here and wait for /json to answer: an attach that never answers is a harness
# failure, not silence from the app.
attach() {
  i=0
  while [ "$i" -lt 30 ]; do
    S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o 'webview_devtools_remote_[0-9]*' | head -1 | tr -d '\r')
    if [ -n "$S" ]; then
      adb forward --remove "tcp:$PORT" >/dev/null 2>&1 || true
      adb forward "tcp:$PORT" "localabstract:$S" >/dev/null 2>&1 || true
      if curl -s --max-time 3 "http://127.0.0.1:$PORT/json" 2>/dev/null | grep -q webSocketDebuggerUrl; then
        echo "attach: socket=$S port=$PORT (attempt $((i+1)))" >> "$OUT/cdp.txt"
        return 0
      fi
    fi
    i=$((i+1)); sleep 2
  done
  return 1
}

if ! attach; then
  rm -f "$V"
  echo "HARNESS: devtools attach failed (no socket answered on port $PORT after 60s) - no verdict written"
  exit 3
fi

say "-- pressing play"
rm -f "$OUT/audio-press.txt"
node scripts/audio-probe.mjs "$PORT" "$OUT" > "$OUT/.press.out" 2>&1
PRESS=$?
cat "$OUT/.press.out" | tee -a "$V"
if [ "$PRESS" -ne 0 ]; then
  # The probe never drove the app, so it cannot say anything about the app. A SILENT verdict here
  # would be read later as evidence that the reader is mute, so no verdict is written at all and
  # the caller is told to fail.
  rm -f "$V"
  echo "HARNESS: devtools attach failed (audio-probe.mjs exit $PRESS) - no verdict written"
  exit "$PRESS"
fi

say "-- snapshot after"
snap after
say "players-after=$(grep -c 'AudioPlaybackConfiguration' "$OUT/audio-after.txt" 2>/dev/null || echo 0)"
say "sessions-after=$(grep -c 'MediaSession' "$OUT/media-session-after.txt" 2>/dev/null || echo 0)"

# logcat lines that only appear once audio is actually being decoded or mixed
grep -iE 'ExoPlayer|MediaCodec|AudioTrack|AudioFlinger|audioserver|OMX|audio_hw|MediaPlayer' "$OUT/logcat-after.txt" 2>/dev/null | tail -60 > "$OUT/logcat-audio-lines.txt" || true
grep -iE 'ExoPlayer|MediaCodec|AudioTrack|AudioFlinger|audioserver|OMX|audio_hw|MediaPlayer' "$OUT/logcat-before.txt" 2>/dev/null | tail -60 > "$OUT/logcat-audio-lines-before.txt" || true
sort -u "$OUT/logcat-audio-lines-before.txt" > "$OUT/.al-b.txt" 2>/dev/null || : > "$OUT/.al-b.txt"
sort -u "$OUT/logcat-audio-lines.txt" > "$OUT/.al-a.txt" 2>/dev/null || : > "$OUT/.al-a.txt"
comm -13 "$OUT/.al-b.txt" "$OUT/.al-a.txt" > "$OUT/logcat-audio-new.txt" 2>/dev/null || : > "$OUT/logcat-audio-new.txt"
NEW=$(wc -l < "$OUT/logcat-audio-new.txt" | tr -d ' ')
say "new-audio-log-lines=$NEW"
tail -25 "$OUT/logcat-audio-new.txt" | tee -a "$V"

# media_session: a new active session after the press
ACTIVE_AFTER=$(grep -c 'state=PlaybackState {state=3' "$OUT/media-session-after.txt" 2>/dev/null || echo 0)
say "active-playback-state-3-after=$ACTIVE_AFTER"

if [ "$NEW" -gt 0 ] || [ "$ACTIVE_AFTER" -gt 0 ]; then
  say "VERDICT: PLAYED - the device started decoding or mixing audio after the press"
else
  say "VERDICT: SILENT - no new audio log line, no active playback session"
  say "NOTE: before blaming the app, check the emulator was not started with -no-audio and that"
  say "      dumpsys audio lists an output device at all. A runner with no audio sink cannot prove"
  say "      either way; in that case the honest result is INCONCLUSIVE, not silent."
fi
