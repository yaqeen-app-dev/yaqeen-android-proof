#!/bin/sh
# mergecheck-emu.sh - the device rows the debugging pass named, on the build under test.
#
# The gate side's file (passes/debugging-1.1.12-device-half.md) closes D3 and D4 with "mergecheck-emu.sh
# rows 1 to 1d" and "rows 2 and 2b". This script did not exist in either repository when that file arrived,
# so it is written here, and it writes artifacts/mergecheck.txt in the shape that file asks for.
#
# Every row prints what it saw, not what it expected. A row that cannot be driven from the DOM says so and
# is counted as UNMEASURED, never as a pass: "the button is missing" is a finding, and "I could not reach
# the control" is not the same sentence.
#
# Two pieces are lifted from the gate side's own driver (mergecheck-emu.js, handed over unrun): finding the
# smallest visible element that carries a label, so a coordinate tap has a target and a rectangle rather than
# a guess; and inventorying the assistant's controls with their <use href> icon names and aria labels, because
# that is what tells a missing microphone apart from an icon-only button - two different findings, only one of
# them a defect. Its driver never ran and its parser was never shown to work; these two pieces are the part
# worth keeping, and everything below was proved to fire before it was trusted.
#
# Usage: mergecheck-emu.sh [port]     (expects the app running with a forwarded devtools socket)
set -u
PORT="${1:-9223}"
OUT=artifacts
M=$OUT/mergecheck.txt
mkdir -p "$OUT"; : > "$M"

row() { echo "$*" | tee -a "$M"; }
evaljs() { node scripts/cdp-eval.mjs "$PORT" "$1" 2>/dev/null; }
# The bridge stringifies the value once more on its way back, so a JSON answer arrives with its quotes
# escaped as \"key\":value and every pattern looking for "key":value misses. That false-STOP cost the naive
# pass two runs (51572886711, 51581471718) and cost this pass five rows in run 51600893402, where the sheet
# DID open and the answer said so in escaped quotes. Flatten before matching, always.
flat() { printf '%s' "$1" | tr -d '\\'; }
shot() { adb exec-out screencap -p > "$OUT/mergecheck-$1.png" 2>/dev/null; }
# The counter, read as the label the app prints for it. One read serves rows 1, 1a, 1b, 1d and 1e, and it does
# not depend on the label's word: it finds the leaf element whose whole text is a number pair.
counter() {
  evaljs "(()=>{const re=/([٠-٩0-9]+)\s*(?:من|of|\/)\s*([٠-٩0-9]+)/;const els=[...document.querySelectorAll('span,div')].filter(e=>e.children.length===0);const hit=els.map(e=>(e.textContent||'').replace(/\s+/g,' ').trim()).filter(t=>re.test(t)&&t.length<24);return hit.length?hit[0]:''})()" | tr -d '"' | tr -d '\n'
}
# The turn control as a coordinate target, found by the words it carries rather than by its class.
# The rectangle is in CSS pixels and adb taps in device pixels, and the two are not related by
# devicePixelRatio: this build renders a layout viewport narrower than the visual one, so the ratio that maps
# CSS to device is device_width / window.innerWidth. Run 51607188587 tapped CSS pixels unscaled and opened the
# surah picker; run 51608094146 multiplied by devicePixelRatio (2.75) and tapped 869,1867 on a 728x1578 screen,
# off the glass. The scale is computed from both ends and printed with the row.
turnbtn() {
  evaljs "(()=>{const b=[...document.querySelectorAll('button')].find(x=>/اقلب الصفحة|Turn page/.test(x.textContent||''));if(!b)return 'none';const r=b.getBoundingClientRect();return Math.round(r.left+r.width/2)+' '+Math.round(r.top+r.height/2)})()" | tr -d '"' | tr -d '\n'
}
viewport() { evaljs "(()=>String(window.innerWidth||0)+' '+String(window.innerHeight||0))()" | tr -d '"' | tr -d '\n'; }
# The override, when there is one, is the display; the physical line is not. Run 51608094146 and 51609172964 both
# tapped 868,1866 because this returned the physical 1080 while the screen was 728 wide.
devicesize() {
  adb shell wm size 2>/dev/null | tr -d '\r' | awk '
    /Override size:/ { split($3, a, "x"); ow=a[1]; oh=a[2] }
    /Physical size:/ { split($3, a, "x"); pw=a[1]; ph=a[2] }
    END { if (ow) print ow, oh; else print pw, ph }'
}
fitsentence() {
  evaljs "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');return /السورة كاملة في هاتين الصفحتين|whole surah fits/i.test(t)?'yes':'no'})()" | tr -d '"' | tr -d '\n'
}
setsurah() {
  evaljs "(()=>{const s=document.querySelector('select[aria-label*=\"السورة\"]')||document.querySelector('select');if(!s)return 'no-select';s.value='$1';s.dispatchEvent(new Event('change',{bubbles:true}));return 'selected-$1'})()" | tr -d '"' | tr -d '\n'
}
# tr is byte-oriented and the Arabic-Indic digits are two bytes each, so the conversion is done where it is
# character-aware. The selftest caught that on its first run: the digits row failed, the row was the bug.
nums() { printf '%s' "$1" | python3 -c "
import sys,re
t=sys.stdin.read().translate(str.maketrans('٠١٢٣٤٥٦٧٨٩','0123456789'))
n=re.findall(r'[0-9]+',t)
print(n[0] if n else '-', n[1] if len(n)>1 else '-')"; }
num1() { nums "$1" | cut -d' ' -f1; }
num2() { nums "$1" | cut -d' ' -f2; }
# The label's own verdict, in one place, so the row and the selftest exercise the same code: a numbers-only
# label passes, the word this build prints today fails, and any other word is neither (a label nobody has
# vouched for is not a pass).
labelverdict() {
  case "$1" in
    *الفتحة*) echo FAIL; return ;;
  esac
  # The digits are tested where the character set is known. Under the runner's C locale grep rejects a
  # bracket range of Arabic-Indic digits with "Invalid collation character", which made a numbers-only label
  # read as UNMEASURED and stopped the selftest - run 51606565251 wrote no rows for exactly that reason.
  printf '%s' "$1" | python3 -c "
import sys,re
t=sys.stdin.read().strip()
print('PASS' if re.fullmatch(r'[٠-٩0-9]+ ?/ ?[٠-٩0-9]+', t) else 'UNMEASURED')"
}


# ---------------------------------------------------------------- selftest: the instrument, before it measures
# Two bugs have already made this pass report a missing control that was on screen. Both were the instrument,
# not the app: the bridge escaping its own JSON, and a screen-text reader written in one language while the
# app rendered in the other. A check that cannot match looks exactly like a check that found nothing, so the
# instrument is tested against the exact strings the failing runs recorded, before any row is written.
if [ "${1:-}" = "--selftest" ]; then
  T=$(mktemp -d); bad=0
  # 1. the bridge escapes its answer once more: {"sheet":true} must still be readable as "sheet":true
  RAW='{"sheet":true,"count":2}'
  ESCAPED=$(printf '%s' "$RAW" | sed 's/"/\\"/g')
  F=$(printf '%s' "$ESCAPED" | tr -d '\\')
  case "$F" in *'"sheet":true'*) echo "ok   the bridge's escaped answer is readable after flat(): $F" ;; *) echo "FAIL flat() did not unescape the bridge's answer: $F"; bad=1 ;; esac
  # 2. the counter, in both locales, from the strings the app actually renders
  cnt() { printf '%s' "$1" | python3 -c "
import sys,re
t=sys.stdin.read()
m=re.search(r'([٠-٩0-9]+)\s*(?:من|of|/)\s*([٠-٩0-9]+)',t)
print('found' if m else 'missing')"; }
  [ "$(cnt 'الفتحة ٣ من ٧')" = found ] && echo "ok   the counter parses Arabic" || { echo "FAIL the counter does not parse Arabic"; bad=1; }
  [ "$(cnt 'Spread 1 of 7')" = found ] && echo "ok   the counter parses English (run 51600893402 ran in English)" || { echo "FAIL the counter does not parse English"; bad=1; }
  [ "$(cnt '3D Mushaf An open book')" = missing ] && echo "ok   the counter finds nothing on a screen without one" || { echo "FAIL the counter invented a counter"; bad=1; }
  # 3. the microphone, by what this build actually calls it
  mic() { printf '%s' "$1" | grep -qiE 'ميكروفون|mic|record|تسجيل|صوت|out loud|voice|speak|listen' && echo mic || echo other; }
  [ "$(mic 'Say the feature out loud')" = mic ] && echo "ok   the control labelled 'Say the feature out loud' is found as a microphone" || { echo "FAIL the microphone label this build uses is not recognised"; bad=1; }
  [ "$(mic 'Your question')" = other ] && echo "ok   a text field is not mistaken for a microphone" || { echo "FAIL a text field was read as a microphone"; bad=1; }
  [ "$(mic 'ميكروفون')" = mic ] && echo "ok   the Arabic microphone label is still recognised" || { echo "FAIL the Arabic microphone label was lost"; bad=1; }
  # 4. the spread counter's digits, and the label row: the string this build prints today must fail 1e
  [ "$(num1 'الفتحة ١ من ١٠٧')" = 1 ] && [ "$(num2 'الفتحة ١ من ١٠٧')" = 107 ] && echo "ok   the counter's Arabic-Indic digits parse to 1 and 107" || { echo "FAIL the counter's digits did not parse"; bad=1; }
  [ "$(labelverdict 'الفتحة ١ من ١٠٧')" = FAIL ] && echo "ok   row 1e fails on the label the build prints today" || { echo "FAIL row 1e does not fail on الفتحة - it is not a check"; bad=1; }
  [ "$(labelverdict '١ / ١٠٧')" = PASS ] && echo "ok   row 1e passes a numbers-only label" || { echo "FAIL row 1e does not pass a numbers-only label"; bad=1; }
  [ "$(labelverdict 'الصفحة ١ من ١٠٧')" = UNMEASURED ] && echo "ok   row 1e neither passes nor fails a word it cannot vouch for" || { echo "FAIL row 1e vouched for a word nobody checked"; bad=1; }
  [ "$(labelverdict '')" = UNMEASURED ] && echo "ok   an empty read is not a pass" || { echo "FAIL an empty read passed row 1e"; bad=1; }
  rm -rf "$T"
  [ "$bad" -eq 0 ] && echo "SELFTEST OK: the instrument reads the bridge, both locales, and the real microphone label"
  exit "$bad"
fi

PASS=0; FAIL=0; UNM=0
verdict() { # verdict <row> <PASS|FAIL|UNMEASURED> <text>
  case "$2" in
    PASS) PASS=$((PASS+1)) ;;
    FAIL) FAIL=$((FAIL+1)) ;;
    *)    UNM=$((UNM+1)) ;;
  esac
  row "$1 $2 $3"
}

row "# mergecheck on the build under test, $(date -u +%Y-%m-%dT%H:%M:%SZ)"
row "# every line is a row with its verdict and the text it was read from"

# ---------------------------------------------------------------- D3 rows: the 3D mushaf
# The shape of this screen, read from src/screens/Mushaf3D.tsx at the commit under test (0003eca): the turn
# button is rendered only when there is more than one spread, and on a one-spread surah the app says so in a
# sentence instead. The counter counts SPREADS, not pages. Rows written before that was read called the absent
# button a missing control and expected a disabled one; both were the instrument's assumption, not the app.
row "# ---- D3 the 3D mushaf"
evaljs "(()=>{window.__yaqeenGo&&window.__yaqeenGo({name:'mushaf3d'});return 'went'})()" >/dev/null 2>&1
sleep 8
C0=$(counter)
shot 1-before
if [ -n "$C0" ]; then
  verdict "1" PASS "a spread opens and its counter reads: $C0"
else
  verdict "1" UNMEASURED "no counter on screen after opening the mushaf"
fi

# 1b and 1c: al-Kawthar is surah 108 and fits one spread. The counter must read one of one, the app must say
# the whole surah fits, and it must not offer a turn there is nothing to turn.
row "# 1b/1c surah select -> 108: $(setsurah 108)"
sleep 4
C1=$(counter)
FIT=$(fitsentence)
XY0=$(turnbtn)
shot 1b-kawthar
N1=$(num1 "$C1"); N2=$(num2 "$C1")
if [ "$N1" = "1" ] && [ "$N2" = "1" ]; then
  verdict "1b" PASS "a short surah fits one spread: $C1"
else
  verdict "1b" FAIL "al-Kawthar should be one spread; the counter reads: ${C1:-nothing}"
fi
if [ "$FIT" = "yes" ] && [ "$XY0" = "none" ]; then
  verdict "1c" PASS "one spread: the app says the whole surah fits and offers no turn control"
elif [ "$XY0" != "none" ]; then
  verdict "1c" FAIL "one spread, and a turn control is offered at $XY0"
else
  verdict "1c" UNMEASURED "no turn control and no whole-surah sentence either"
fi

# 1d and 1e: back to al-Baqarah, the longest surah, before anything is turned.
row "# 1d/1e surah select -> 2: $(setsurah 2)"
sleep 4
C2=$(counter)
shot 1d-long
D1=$(num1 "$C2"); D2=$(num2 "$C2")
if [ "$D1" = "1" ] && [ "${D2:-0}" -gt 1 ]; then
  verdict "1d" PASS "a long surah reads its counter from spread one: $C2"
else
  verdict "1d" FAIL "the long surah's counter should start at 1 of many: ${C2:-nothing}"
fi
case "$(labelverdict "$C2")" in
  FAIL) verdict "1e" FAIL "the Arabic label says الفتحة, which is neither a spread nor a page: $C2" ;;
  PASS) verdict "1e" PASS "the label carries numbers only, so it needs no noun in either language: $C2" ;;
  *)    verdict "1e" UNMEASURED "the label uses a word this row cannot vouch for: ${C2:-nothing}" ;;
esac

# 1a: the turn itself, on a surah with 107 spreads. This is the row the feature lives or dies on.
XY=$(turnbtn)
if [ "$XY" != "none" ] && [ -n "$XY" ]; then
  CSSX=$(echo "$XY" | cut -d' ' -f1); CSSY=$(echo "$XY" | cut -d' ' -f2)
  DS=$(devicesize); DEVW=$(echo "$DS" | cut -d' ' -f1); DEVH=$(echo "$DS" | cut -d' ' -f2)
  VP=$(viewport); VW=$(echo "$VP" | cut -d' ' -f1); VH=$(echo "$VP" | cut -d' ' -f2)
  # The WebView does not start at the top of the display: the status bar sits above it. Its offset is what is
  # left of the display height once the viewport has been scaled, so the tap is offset + css*scale.
  TAP=$(python3 -c "
try:
    x,y = $CSSX, $CSSY
    w,h,vw,vh = int('$DEVW'), int('$DEVH'), int('$VW'), int('$VH')
    s = w/vw
    top = h - vh*s
    print(int(round(x*s)), int(round(top + y*s)), round(s,3), int(round(top)))
except Exception:
    print('', '', '', '')
" 2>/dev/null)
  TX=$(echo "$TAP" | cut -d' ' -f1); TY=$(echo "$TAP" | cut -d' ' -f2); TS=$(echo "$TAP" | cut -d' ' -f3); TT=$(echo "$TAP" | cut -d' ' -f4)
  # The tap goes through the protocol, in the same CSS pixels the rectangle is in. The device-pixel route is
  # kept only as a fallback, with its arithmetic printed, because every conversion attempt so far has been wrong
  # in a new way and the protocol needs no conversion at all.
  CDPTAP=$(node scripts/cdp-tap.mjs "$PORT" "$CSSX" "$CSSY" 2>&1 | tail -1)
  case "$CDPTAP" in
    *'"tapped":true'*) row "# 1a the move is a TAP through the devtools protocol at css $CSSX,$CSSY: $CDPTAP (device pixels would have been $TX,$TY = css x $TS plus $TT of status-bar offset on a ${DEVW}x${DEVH} display with a ${VW}x${VH} viewport), with a screenshot either side" ;;
    *) row "# 1a the protocol tap failed (${CDPTAP:-nothing}); falling back to adb at $TX,$TY (css $CSSX,$CSSY x $TS plus $TT) and recording that the route changed"
       adb shell input tap "$TX" "$TY" >/dev/null 2>&1 ;;
  esac
  sleep 3
  C3=$(counter)
  shot 1a-after
  T2=$(num1 "$C2"); T3=$(num1 "$C3")
  if [ -n "$T3" ] && [ "$T3" = "$((T2+1))" ]; then
    verdict "1a" PASS "the counter moved from $C2 to $C3 after the tap at $XY"
  elif [ "$C3" = "$C2" ]; then
    verdict "1a" FAIL "the counter did not change after a coordinate tap at $XY: $C3"
  else
    verdict "1a" UNMEASURED "the counter changed, but not by one spread: $C2 -> ${C3:-nothing}"
  fi
else
  verdict "1a" UNMEASURED "no turn button on al-Baqarah, where there are 107 spreads to turn"
fi

# ---------------------------------------------------------------- D4 rows: the assistant's microphone
row "# ---- D4 the assistant sheet"
CTL=$(evaljs "(()=>{const f=document.querySelector('.bot-fab');if(!f)return JSON.stringify({fab:false});f.click();return JSON.stringify({fab:true})})()")
sleep 2
CTL2=$(evaljs "(()=>{const s=document.querySelector('.bot-sheet');if(!s)return JSON.stringify({sheet:false});const vis=e=>{const r=e.getBoundingClientRect();return r.width>4&&r.height>4};const b=[...s.querySelectorAll('button,[role=button],input,[aria-label]')].filter(vis).map(x=>{const icons=[...x.querySelectorAll('use')].map(u=>u.getAttribute('href')||u.getAttribute('xlink:href')||'');return {aria:(x.getAttribute('aria-label')||'').slice(0,40),text:(x.textContent||'').replace(/\s+/g,' ').trim().slice(0,30),icons:icons.slice(0,3)}});const wiring=/تعذر تشغيل الميكروفون|Could not start the microphone|speechResult/.test(document.documentElement.innerHTML);return JSON.stringify({sheet:true,count:b.length,controls:b,wiringInPage:wiring})})()")
shot 2-sheet
F2=$(flat "$CTL2")
case "$F2" in
  *'"sheet":true'*) verdict "2" PASS "the assistant sheet lists its controls: $CTL2" ;;
  *) verdict "2" UNMEASURED "the assistant sheet did not open: $CTL $CTL2" ;;
esac

# 2b: a microphone control, if there is one. Absent is a finding, not an inconclusive.
MIC=$(evaljs "(()=>{const s=document.querySelector('.bot-sheet');if(!s)return 'no-sheet';const b=[...s.querySelectorAll('button,[role=button],[aria-label]')].find(x=>{const icons=[...x.querySelectorAll('use')].map(u=>u.getAttribute('href')||u.getAttribute('xlink:href')||'').join(' ');return /ميكروفون|mic|record|تسجيل|صوت|out loud|voice|speak|listen/i.test((x.getAttribute('aria-label')||'')+' '+(x.textContent||'')+' '+icons)});if(!b)return 'absent';b.click();return 'pressed'})()" | tr -d '"')
sleep 4
MIC2=$(evaljs "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');return JSON.stringify({failureCopy:/تعذر تشغيل الميكروفون|Could not start the microphone/.test(t), listening:/يستمع|listening|أسجّل|recording/i.test(t), body:t.slice(0,200)})})()")
shot 2b-mic
case "$MIC" in
  pressed) verdict "2b" PASS "a microphone control exists and was pressed; the screen after it: $MIC2" ;;
  absent)  case "$F2" in
             *'"wiringInPage":true'*) verdict "2b" FAIL "the button is missing while the wiring is still in the page (the failure copy or speechResult is present), so the merge kept the wiring and lost the control: $CTL2" ;;
             *) verdict "2b" FAIL "the button is missing and the page carries no microphone wiring either: $CTL2" ;;
           esac ;;
  *)       verdict "2b" UNMEASURED "the assistant sheet was not reachable: $MIC" ;;
esac

row "# ---- totals: $PASS pass, $FAIL fail, $UNM unmeasured"
row "# artifacts: $OUT"
if [ "$FAIL" -gt 0 ]; then exit 1; fi
exit 0
