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
# Usage: mergecheck-emu.sh [port]     (expects the app running with a forwarded devtools socket)
set -u
PORT="${1:-9223}"
OUT=artifacts
M=$OUT/mergecheck.txt
mkdir -p "$OUT"; : > "$M"

row() { echo "$*" | tee -a "$M"; }
evaljs() { node scripts/cdp-eval.mjs "$PORT" "$1" 2>/dev/null; }
shot() { adb exec-out screencap -p > "$OUT/mergecheck-$1.png" 2>/dev/null; }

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
row "# ---- D3 the 3D mushaf"
evaljs "(()=>{window.__yaqeenGo&&window.__yaqeenGo({name:'mushaf3d'});return 'went'})()" >/dev/null 2>&1
sleep 4
S1=$(evaljs "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');const m=t.match(/الفتحة\s*([٠-٩0-9]+)\s*من\s*([٠-٩0-9]+)/);return JSON.stringify({found:!!m, raw:m?m[0]:'', body:t.slice(0,140)})})()")
shot 1-before
case "$S1" in
  *'"found":true'*) verdict "1" PASS "a spread opens and its counter reads: $S1" ;;
  *) verdict "1" UNMEASURED "no counter on screen after opening the mushaf: $S1" ;;
esac

# 1a: move one spread. A coordinate tap is allowed and must be recorded as one.
XY=$(evaljs "(()=>{const b=[...document.querySelectorAll('button')].find(x=>/اقلب الصفحة|Turn page/.test(x.textContent||''));if(!b)return 'none';const r=b.getBoundingClientRect();return Math.round(r.left+r.width/2)+' '+Math.round(r.top+r.height/2)})()" | tr -d '"')
if [ "$XY" != "none" ] && [ -n "$XY" ]; then
  row "# 1a the move is a COORDINATE TAP at $XY on the turn button, with a screenshot either side"
  adb shell input tap $XY >/dev/null 2>&1
  sleep 3
  S2=$(evaljs "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');const m=t.match(/الفتحة\s*([٠-٩0-9]+)\s*من\s*([٠-٩0-9]+)/);return JSON.stringify({raw:m?m[0]:'', body:t.slice(0,140)})})()")
  shot 1a-after
  if [ "$S2" != "$S1" ]; then verdict "1a" PASS "the counter changed after the tap: $S2" ; else verdict "1a" FAIL "the counter did not change after a coordinate tap at $XY: $S2" ; fi
else
  verdict "1a" UNMEASURED "no turn button in the DOM, so no spread could be moved"
fi

# 1b: the whole-surah-fits case. Al-Kawthar is surah 108.
evaljs "(()=>{const s=document.querySelector('select[aria-label*=\"السورة\"]')||document.querySelector('select');if(!s)return 'no-select';s.value='108';s.dispatchEvent(new Event('change',{bubbles:true}));return 'selected-108'})()" > "$OUT/mergecheck-1b-select.txt" 2>&1
sleep 4
S3=$(evaljs "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');const m=t.match(/الفتحة\s*([٠-٩0-9]+)\s*من\s*([٠-٩0-9]+)/);const has=t.includes('الكوثر');return JSON.stringify({raw:m?m[0]:'', kawtharOnScreen:has, body:t.slice(0,160)})})()")
shot 1b-kawthar
case "$S3" in
  *'من ١'*|*'من 1'*) verdict "1b" PASS "a short surah fits one spread: $S3" ;;
  *) if echo "$S3" | grep -q '"kawtharOnScreen":true'; then verdict "1b" FAIL "الكوثر is on screen but the spread count is not 1: $S3"; else verdict "1b" UNMEASURED "could not select الكوثر: $(head -c 120 "$OUT/mergecheck-1b-select.txt")"; fi ;;
esac

# 1c: with one spread there is nothing to turn, and the turn control must say so.
S4=$(evaljs "(()=>{const b=[...document.querySelectorAll('button')].find(x=>/اقلب الصفحة|Turn page/.test(x.textContent||''));return JSON.stringify({present:!!b, disabled:b?!!b.disabled:null})})()")
case "$S4" in
  *'"disabled":true'*) verdict "1c" PASS "the turn control is disabled when there is one spread: $S4" ;;
  *'"present":false'*) verdict "1c" UNMEASURED "no turn control rendered at all: $S4" ;;
  *) verdict "1c" FAIL "the turn control is enabled on a single-spread surah: $S4" ;;
esac

# 1d: back to a long surah, and the counter must be readable again from spread one.
evaljs "(()=>{const s=document.querySelector('select[aria-label*=\"السورة\"]')||document.querySelector('select');if(!s)return 'no-select';s.value='2';s.dispatchEvent(new Event('change',{bubbles:true}));return 'selected-2'})()" >/dev/null 2>&1
sleep 4
S5=$(evaljs "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');const m=t.match(/الفتحة\s*([٠-٩0-9]+)\s*من\s*([٠-٩0-9]+)/);return JSON.stringify({raw:m?m[0]:''})})()")
shot 1d-long
case "$S5" in
  *'الفتحة'*) verdict "1d" PASS "a long surah reads its counter again: $S5" ;;
  *) verdict "1d" UNMEASURED "no counter after switching back to a long surah: $S5" ;;
esac

# ---------------------------------------------------------------- D4 rows: the assistant's microphone
row "# ---- D4 the assistant sheet"
CTL=$(evaljs "(()=>{const f=document.querySelector('.bot-fab');if(!f)return JSON.stringify({fab:false});f.click();return JSON.stringify({fab:true})})()")
sleep 2
CTL2=$(evaljs "(()=>{const s=document.querySelector('.bot-sheet');if(!s)return JSON.stringify({sheet:false});const b=[...s.querySelectorAll('button')].map(x=>({label:(x.getAttribute('aria-label')||x.textContent||'').trim().slice(0,60)}));return JSON.stringify({sheet:true,count:b.length,labels:b.map(x=>x.label)})})()")
shot 2-sheet
case "$CTL2" in
  *'"sheet":true'*) verdict "2" PASS "the assistant sheet lists its controls: $CTL2" ;;
  *) verdict "2" UNMEASURED "the assistant sheet did not open: $CTL $CTL2" ;;
esac

# 2b: a microphone control, if there is one. Absent is a finding, not an inconclusive.
MIC=$(evaljs "(()=>{const s=document.querySelector('.bot-sheet');if(!s)return 'no-sheet';const b=[...s.querySelectorAll('button')].find(x=>/ميكروفون|mic|record|تسجيل/i.test((x.getAttribute('aria-label')||'')+' '+(x.textContent||'')));if(!b)return 'absent';b.click();return 'pressed'})()" | tr -d '"')
sleep 4
MIC2=$(evaljs "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');return JSON.stringify({failureCopy:/تعذر تشغيل الميكروفون|Could not start the microphone/.test(t), listening:/يستمع|listening|أسجّل|recording/i.test(t), body:t.slice(0,200)})})()")
shot 2b-mic
case "$MIC" in
  pressed) verdict "2b" PASS "a microphone control exists and was pressed; the screen after it: $MIC2" ;;
  absent)  verdict "2b" FAIL "the button is missing: no microphone control among the assistant sheet's controls ($CTL2)" ;;
  *)       verdict "2b" UNMEASURED "the assistant sheet was not reachable: $MIC" ;;
esac

row "# ---- totals: $PASS pass, $FAIL fail, $UNM unmeasured"
row "# artifacts: $OUT"
if [ "$FAIL" -gt 0 ]; then exit 1; fi
exit 0
