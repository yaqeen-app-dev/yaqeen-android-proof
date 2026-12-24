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
# One field out of a check's JSON, parsed rather than grepped. The check's output is the JSON object
# on its first line followed by a human line, so a per-line sed matches twice and the value lands in
# the row with a newline inside it - which split the TIMING row across six lines on the canvas run.
# This takes the first line that is an object, parses it, and prints one value.
jfield() {
  printf '%s' "$1" | node -e '
    let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{
      const line=s.split("\n").find(l=>l.trim().charAt(0)==="{");
      let o={}; try{o=JSON.parse(line)}catch(e){}
      const v=process.argv[1].split(".").reduce((a,k)=>(a==null?a:a[k]),o);
      process.stdout.write(v===undefined||v===null?"":String(v));
    });' "$2"
}
shot() { timeout 40 adb exec-out screencap -p > "$OUT/$1" 2>/dev/null; }

# seq:step:from:to  (one per guide step, in the app's order)
SALAH="1:takbir:0:22 2:qiyam:22:100 3:ruku:100:162 4:rise:162:210 5:sujud:210:292 6:julus:292:338 7:sujud2:318:292 8:tashahhud:338:398 9:salam:398:450"
WUDU="1:niyyah:0:10 2:hands:10:46 3:mouth-nose:46:94 4:face:94:128 5:arms:128:168 6:head:168:228 7:feet:228:322"

LANG_CODE="${LOTTIE_LANG:-en}"
setmode() {
  node scripts/cdp-eval.mjs "$PORT" "(() => { window.__lottieMode = { seq: '$1', index: $2, mode: '$3', expectMove: $4, lang: '$LANG_CODE', expect: { from: $5, to: $6 } }; return { ok: true }; })()" > "$OUT/lottie-setup.txt" 2>&1
}

run_step() {
  seq="$1"; spec="$2"
  n=$(echo "$spec" | cut -d: -f1)
  id=$(echo "$spec" | cut -d: -f2)
  from=$(echo "$spec" | cut -d: -f3)
  to=$(echo "$spec" | cut -d: -f4)
  # The opening step of each sequence rests on its own hold: nothing travels into it.
  if [ "$n" = "1" ]; then expectmove=false; else expectmove=true; fi

  ensure_cdp || say "no devtools socket for $seq step $n"

  # 1. step to the step and wait for the drawing to stop; then look at the stage at once.
  setmode "$seq" $((n - 1)) rest "$expectmove" "$from" "$to"
  res=$(node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-lottie-guide.js 2>&1)
  echo "$res" > "$OUT/lottie-$seq-$n-$id.json"
  shot "lottie-$LANG_CODE-$seq-$n-$id.png"

  # 2. the drawing's own markup, so the picture on the device can be rendered off-device and
  #    compared with the reference render of the same hold frame.
  setmode "$seq" $((n - 1)) dump "$expectmove" "$from" "$to"
  node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-lottie-guide.js > "$OUT/lottie-$seq-$n-$id.dump.json" 2>&1

  # 3. hold the step and prove it stops.
  setmode "$seq" $((n - 1)) verify "$expectmove" "$from" "$to"
  ver=$(node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-lottie-guide.js 2>&1)
  echo "$ver" > "$OUT/lottie-$seq-$n-$id.verify.json"
  shot "lottie-$LANG_CODE-$seq-$n-$id-after.png"

  mv=$(printf '%s' "$res" | grep -o '"moved":true' | head -1); moved=no; [ -n "$mv" ] && moved=yes
  fr=$(printf '%s' "$res" | grep -o '"from":[0-9]*,"to":[0-9]*' | head -1)
  dom=$(printf '%s' "$res" | grep -o '"painted":[0-9]*' | head -1)
  box=$(printf '%s' "$res" | grep -o '"bbox":\[[^]]*\]' | head -1 | sed 's/"bbox"://')
  st=$(printf '%s' "$ver" | grep -o '"stillFor3s":true' | head -1)
  okr=$(printf '%s' "$res" | grep -o '"ok":true' | head -1)

  if [ -n "$okr" ] && [ -n "$st" ]; then
    row "PASS lottie:$seq:$n:$id $fr moved=$moved still3s=yes $dom box=$box"
  elif printf '%s' "$res" | grep -q '"ok":false'; then
    why=$(printf '%s' "$res" | sed -n 's/.*"why":"\([^"]*\)".*/\1/p' | head -1)
    row "FAIL lottie:$seq:$n:$id $fr moved=$moved $dom box=$box still3s=$( [ -n "$st" ] && echo yes || echo no ) ${why:-}"
  else
    row "FAIL lottie:$seq:$n:$id no verdict from the check"
  fi
}

say "prayer guide"
for spec in $SALAH; do run_step salah "$spec"; done

say "wudu guide"
for spec in $WUDU; do run_step wudu "$spec"; done

say "frame timing on a step that moves (ruku, prayer step 3)"
ensure_cdp || say "no devtools socket for the timing run"
setmode salah 2 timing true 100 162
timing=$(node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-lottie-guide.js 2>&1)
echo "$timing" > "$OUT/lottie-timing.json"
nf=$(jfield "$timing" frames)
p50=$(jfield "$timing" p50)
p95=$(jfield "$timing" p95)
mx=$(jfield "$timing" max)
o33=$(jfield "$timing" over33)
o50=$(jfield "$timing" over50)
rend=$(jfield "$timing" dom.renderer)
row "TIMING lottie:frames n=${nf:-0} p50=${p50:-?}ms p95=${p95:-?}ms max=${mx:-?}ms over33=${o33:-?} over50=${o50:-?} renderer=${rend:-?}"

say "motion off keeps the illustration"
ensure_cdp || say "no devtools socket for the motion-off check"
setmode salah 2 off true 100 162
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
