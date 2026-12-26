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

# One integer, always. `grep -c ... || echo 0` prints "0\n0" when grep finds nothing, and `[ "0\n0" -gt 0 ]`
# then fails with an integer-expression error and the verdict falls to SILENT - a check that cannot run
# looking exactly like a check that found nothing.
# /bin/sh, not bash: ${v//[^0-9]/} is a bash-ism and dash answers "Bad substitution", which left the
# counter empty and the verdict reading SILENT on a row whose own evidence said the audio was playing.
cnt() { local v; v=$(grep -c "$@" 2>/dev/null | head -1); v=$(printf '%s' "$v" | tr -dc '0-9'); printf '%s\n' "${v:-0}"; }
# Prove the counter can run before it decides anything. A substitution that cannot run must never read as zero.
case "$(cnt -iE 'x' /dev/null)" in ''|*[!0-9]*) echo "HARNESS: cnt() is broken in this shell - no verdict written" >&2; exit 4 ;; esac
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
NEW=$(wc -l < "$OUT/logcat-audio-new.txt" 2>/dev/null | tr -dc '0-9'); NEW=${NEW:-0}
say "new-audio-log-lines=$NEW"
tail -25 "$OUT/logcat-audio-new.txt" | tee -a "$V"

# media_session: a new active session after the press
ACTIVE_AFTER=$(cnt 'state=PlaybackState {state=3' "$OUT/media-session-after.txt")
say "active-playback-state-3-after=$ACTIVE_AFTER"

# A new log line is not evidence of a new stream. The probes run back to back, so the previous stream's
# own `AudioTrack stop(15)` falls inside the window and counted as a start: run 51809161652 printed
# "PLAYED" for قرّاء العالم and حكايات صوتية للصغار while both rows showed `audioEls: 0` and their only
# new line was a stop. PLAYED now needs one of: a line that says a stream STARTED, the app's own audio
# element in a playing state, or an active playback session - and the verdict says which one decided it.
STARTS=$(cnt -iE 'createTrack_l|AudioTrack.*(start|create)|MediaCodec.*(configure|start)|ExoPlayer.*(Preparing|playWhenReady)|audioserver.*(start|create)' "$OUT/logcat-audio-new.txt")
# tail, not head: .press.out carries "app state before press" and "app state after press", and head read
# the state before the press - which is how the listening row printed paused:[true] beside its own line
# saying paused:[false].
ELS=$(grep -o '"audioEls":[0-9]*' "$OUT/.press.out" 2>/dev/null | tail -1 | cut -d: -f2)
PAUSED=$(grep -o '"paused":\[[^]]*\]' "$OUT/.press.out" 2>/dev/null | tail -1 | sed 's/^"paused"://')
# The same rule as the counter, for every derived value: if the app's own state did not parse, PLAYED and
# SILENT are equally meaningless, so no verdict is written. An empty paused array is not [false] - it means
# there is no audio element to ask about, and reading it as "not playing" would turn a missing fact into a
# quiet SILENT.
if [ -z "${ELS:-}" ]; then
  rm -f "$V"
  echo "HARNESS: audioEls did not parse out of the app state - no verdict written" >&2
  exit 5
fi
if [ -z "${PAUSED:-}" ] && [ "${ELS:-0}" -gt 0 ]; then
  rm -f "$V"
  echo "HARNESS: audioEls=$ELS but no paused state was read - no verdict written" >&2
  exit 5
fi
PLAYING_ELEMENT=0
case "${ELS:-0}" in ''|0) ;; *) case "$PAUSED" in *false*) PLAYING_ELEMENT=1 ;; esac ;; esac
# speechSynthesis is evidence in its own right, and a device without a speech engine cannot answer a
# question about a TTS feature at all - that is INCONCLUSIVE, never SILENT.
TTS_SPEAKING=$(grep -c '"ttsSpeaking":true' "$OUT/.press.out" 2>/dev/null | head -1); TTS_SPEAKING=${TTS_SPEAKING:-0}
TTS_SUPPORTED=$(grep -o '"ttsSupported":[a-z]*' "$OUT/.press.out" 2>/dev/null | tail -1 | cut -d: -f2)
NOTICE=$(grep '^notice: ' "$OUT/.press.out" 2>/dev/null | tail -1 | sed 's/^notice: //')
AGAIN=$(grep -c '^pressed again: ' "$OUT/.press.out" 2>/dev/null | head -1); AGAIN=${AGAIN:-0}
# Whether the press we made was itself a play control. If it was, the row was asked to play and UNEXERCISED
# would be a lie about the probe: the probe asked, and the app did not answer.
PRESSED_LABEL=$(grep '^pressed: ' "$OUT/.press.out" 2>/dev/null | tail -1 | sed 's/^pressed: //')
PLAY_PRESSED=$(printf '%s' "$PRESSED_LABEL" | grep -cE 'استمع|تشغيل|Play|Listen'); PLAY_PRESSED=${PLAY_PRESSED:-0}
say "start-class-new-lines=$STARTS audioEls=${ELS:-unknown} paused=${PAUSED:-unknown} ttsSpeaking=${TTS_SPEAKING} ttsSupported=${TTS_SUPPORTED:-unknown} pressed-again=${AGAIN} notice=\"${NOTICE:-none}\""
if [ "${TTS_SPEAKING:-0}" -gt 0 ]; then
  say "VERDICT: PLAYED - the device's speech engine is speaking (tts=1 element=$PLAYING_ELEMENT start-lines=$STARTS)"
elif [ "${STARTS:-0}" -gt 0 ] || [ "$PLAYING_ELEMENT" -eq 1 ] || [ "${ACTIVE_AFTER:-0}" -gt 0 ]; then
  if [ "${STARTS:-0}" -gt 0 ]; then WHY="a new line says a stream started"; elif [ "$PLAYING_ELEMENT" -eq 1 ]; then WHY="the app's audio element is playing"; else WHY="an active playback session appeared"; fi
  say "VERDICT: PLAYED - $WHY (start-lines=$STARTS element=$PLAYING_ELEMENT active=$ACTIVE_AFTER)"
elif printf '%s' "${NOTICE:-}" | grep -qE 'لا يقرأ|لا ينطق|لا يدعم القراءة|no voice|cannot read|does not support'; then
  say "VERDICT: INCONCLUSIVE - the app itself says this device cannot speak, so a text-to-speech feature"
  say "         can be neither proved nor disproved here. Not a pass, not a failure."
  say "         the app said: ${NOTICE}"
elif [ "${AGAIN:-0}" -eq 0 ] && [ "${PLAY_PRESSED:-0}" -eq 0 ] && [ "${ELS:-0}" -eq 0 ] && [ "${STARTS:-0}" -eq 0 ]; then
  say "VERDICT: UNEXERCISED - nothing was ever asked to play: the press reached a control that selects"
  say "         rather than plays, and no play control appeared afterwards. This is a claim about the"
  say "         probe, not about the app, and it is not a failure of the feature."
else
  say "VERDICT: SILENT - no line says a stream started, no audio element is playing, no speech is being made"
  say "NOTE: before blaming the app, check the emulator was not started with -no-audio and that"
  say "      dumpsys audio lists an output device at all. A runner with no audio sink cannot prove"
  say "      either way; in that case the honest result is INCONCLUSIVE, not silent."
fi
