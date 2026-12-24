#!/bin/sh
# The animated guides on a device: open both, step through every posture with التالي, screenshot
# each one, time a run, and prove a step left alone stops instead of looping.
#
# Usage: sh scripts/lottie-guides.sh [port] [outDir]
# Needs: the app installed, launched and signed in, and the devtools port already forwarded.
# The frame table below is the app's own map (src/lib/motionClip.ts in the source repo); a step that
# plays a different range fails here rather than looking plausible.
set -u
PORT="${1:-9223}"
OUT="${2:-artifacts}"
mkdir -p "$OUT"
ROWS="$OUT/lottie-guides.txt"
: > "$ROWS"

say() { echo "[lottie $(date -u +%H:%M:%S)] $*"; }

# The devtools socket is named after the app's pid, so a WebView restart (the emulator killed the
# window once mid-run) leaves the old forward pointing at a dead socket and every later check fails
# with "fetch failed". Re-point it before each check instead of trusting the one made at sign-in.
ensure_cdp() {
  P=$(timeout 30 adb shell pidof com.yaqeen.app 2>/dev/null | tr -d '\r')
  if [ -z "$P" ]; then
    timeout 30 adb shell monkey -p com.yaqeen.app -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1 || true
    sleep 8
    P=$(timeout 30 adb shell pidof com.yaqeen.app 2>/dev/null | tr -d '\r')
  fi
  [ -z "$P" ] && return 1
  S=$(timeout 30 adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
  [ -z "$S" ] && return 1
  timeout 20 adb forward --remove "tcp:$PORT" > /dev/null 2>&1 || true
  timeout 20 adb forward "tcp:$PORT" "localabstract:$S" > /dev/null 2>&1
  return 0
}
row() { echo "$*" >> "$ROWS"; }
shot() { timeout 40 adb exec-out screencap -p > "$OUT/$1" 2>/dev/null; }

# seq:step:from:to  (one per guide step, in the app's order)
SALAH="1:takbir:0:22 2:qiyam:22:100 3:ruku:100:162 4:rise:162:210 5:sujud:210:292 6:julus:292:338 7:sujud2:318:292 8:tashahhud:338:398 9:salam:398:450"
WUDU="1:niyyah:0:10 2:hands:10:46 3:mouth-nose:46:94 4:face:94:128 5:arms:128:168 6:head:168:228 7:feet:228:322"

run_step() {
  seq="$1"; spec="$2"; mode="$3"
  n=$(echo "$spec" | cut -d: -f1)
  id=$(echo "$spec" | cut -d: -f2)
  from=$(echo "$spec" | cut -d: -f3)
  to=$(echo "$spec" | cut -d: -f4)
  ensure_cdp || say "no devtools socket for $seq step $n"
  # The opening step of each sequence rests on its own hold: nothing travels into it.
  if [ "$n" = "1" ]; then expectmove=false; else expectmove=true; fi
  node scripts/cdp-eval.mjs "$PORT" "(() => { window.__lottieMode = { seq: '$seq', index: $((n - 1)), mode: '$mode', expectMove: $expectmove, expect: { from: $from, to: $to } }; return { ok: true }; })()" > "$OUT/lottie-setup.txt" 2>&1
  res=$(node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-lottie-guide.js 2>&1)
  # One retry when the check came back as anything but a verdict: the socket can go between the
  # forward and the evaluation, and a retry is cheaper than a false FAIL.
  case "$res" in
    *'"ok"'*) : ;;
    *) say "no verdict for $seq step $n; retrying once"
       ensure_cdp || true
       node scripts/cdp-eval.mjs "$PORT" "(() => { window.__lottieMode = { seq: '$seq', index: $((n - 1)), mode: '$mode', expectMove: $expectmove, expect: { from: $from, to: $to } }; return { ok: true }; })()" > /dev/null 2>&1
       res=$(node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-lottie-guide.js 2>&1) ;;
  esac
  echo "$res" > "$OUT/lottie-$seq-$n-$id.json"
  shot "lottie-$seq-$n-$id.png"
  ok=$(printf '%s' "$res" | grep -o '"ok":true' | head -1)
  fr=$(printf '%s' "$res" | grep -o '"from":[0-9]*,"to":[0-9]*' | head -1)
  mv=$(printf '%s' "$res" | grep -o '"moved":true' | head -1)
  moved=no; [ -n "$mv" ] && moved=yes
  if [ -n "$ok" ]; then
    row "PASS lottie:$seq:$n:$id $fr still3s=yes moved=$moved"
  elif printf '%s' "$res" | grep -q '"ok":false'; then
    # A verdict of false is a FAIL with its reason, not a missing answer: the check ran and the
    # step did not do what it should.
    why=$(printf '%s' "$res" | sed -n 's/.*"why":"\([^"]*\)".*/\1/p' | head -1)
    st=$(printf '%s' "$res" | grep -o '"stillFor3s":[a-z]*' | head -1)
    row "FAIL lottie:$seq:$n:$id $fr moved=$moved $st ${why:-}"
  else
    row "FAIL lottie:$seq:$n:$id no verdict from the check"
  fi
}

say "prayer guide"
for spec in $SALAH; do run_step salah "$spec" settle; done

say "wudu guide"
for spec in $WUDU; do run_step wudu "$spec" settle; done

say "frame timing on a step that moves (ruku, prayer step 3)"
ensure_cdp || say "no devtools socket for the timing run"
node scripts/cdp-eval.mjs "$PORT" "(() => { window.__lottieMode = { seq: 'salah', index: 2, mode: 'timing' }; return { ok: true }; })()" > /dev/null 2>&1
timing=$(node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-lottie-guide.js 2>&1)
echo "$timing" > "$OUT/lottie-timing.json"
p50=$(printf '%s' "$timing" | sed -n 's/.*"p50":\([0-9.]*\).*/\1/p')
p95=$(printf '%s' "$timing" | sed -n 's/.*"p95":\([0-9.]*\).*/\1/p')
mx=$(printf '%s' "$timing" | sed -n 's/.*"max":\([0-9.]*\).*/\1/p')
o33=$(printf '%s' "$timing" | sed -n 's/.*"over33":\([0-9]*\).*/\1/p')
nf=$(printf '%s' "$timing" | sed -n 's/.*"frames":\([0-9]*\).*/\1/p')
row "TIMING lottie:frames n=${nf:-0} p50=${p50:-?}ms p95=${p95:-?}ms max=${mx:-?}ms over33=${o33:-?}"

say "motion off keeps the illustration"
ensure_cdp || say "no devtools socket for the motion-off check"
node scripts/cdp-eval.mjs "$PORT" "(() => { window.__lottieMode = { seq: 'salah', index: 2, mode: 'off' }; return { ok: true }; })()" > /dev/null 2>&1
off=$(node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-lottie-guide.js 2>&1)
echo "$off" > "$OUT/lottie-motion-off.json"
if printf '%s' "$off" | grep -q '"ok":true'; then
  row "PASS lottie:motion-off still=yes clip=no"
else
  row "FAIL lottie:motion-off $(printf '%s' "$off" | sed -n 's/.*"why":"\([^"]*\)".*/\1/p' | head -1)"
fi

# A run that never reached the rows must not look like a clean one.
fails=$(grep -c '^FAIL' "$ROWS" || true)
passes=$(grep -c '^PASS' "$ROWS" || true)
row "SUMMARY lottie pass=$passes fail=$fails"
say "done: $passes passed, $fails failed"
cat "$ROWS"
[ "$fails" -eq 0 ] || exit 1
