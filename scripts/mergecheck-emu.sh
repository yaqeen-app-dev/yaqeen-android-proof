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
m=re.search(r'الفتحة\s*([٠-٩0-9]+)\s*من\s*([٠-٩0-9]+)',t) or re.search(r'Spread\s*([0-9]+)\s*of\s*([0-9]+)',t,re.I)
print('found' if m else 'missing')"; }
  [ "$(cnt 'الفتحة ٣ من ٧')" = found ] && echo "ok   the counter parses Arabic" || { echo "FAIL the counter does not parse Arabic"; bad=1; }
  [ "$(cnt 'Spread 1 of 7')" = found ] && echo "ok   the counter parses English (run 51600893402 ran in English)" || { echo "FAIL the counter does not parse English"; bad=1; }
  [ "$(cnt '3D Mushaf An open book')" = missing ] && echo "ok   the counter finds nothing on a screen without one" || { echo "FAIL the counter invented a counter"; bad=1; }
  # 3. the microphone, by what this build actually calls it
  mic() { printf '%s' "$1" | grep -qiE 'ميكروفون|mic|record|تسجيل|صوت|out loud|voice|speak|listen' && echo mic || echo other; }
  [ "$(mic 'Say the feature out loud')" = mic ] && echo "ok   the control labelled 'Say the feature out loud' is found as a microphone" || { echo "FAIL the microphone label this build uses is not recognised"; bad=1; }
  [ "$(mic 'Your question')" = other ] && echo "ok   a text field is not mistaken for a microphone" || { echo "FAIL a text field was read as a microphone"; bad=1; }
  [ "$(mic 'ميكروفون')" = mic ] && echo "ok   the Arabic microphone label is still recognised" || { echo "FAIL the Arabic microphone label was lost"; bad=1; }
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
row "# ---- D3 the 3D mushaf"
evaljs "(()=>{window.__yaqeenGo&&window.__yaqeenGo({name:'mushaf3d'});return 'went'})()" >/dev/null 2>&1
sleep 8
S1=$(evaljs "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');const m=t.match(/الفتحة\s*([٠-٩0-9]+)\s*من\s*([٠-٩0-9]+)/)||t.match(/Spread\s*([0-9]+)\s*of\s*([0-9]+)/i);return JSON.stringify({found:!!m, raw:m?m[0]:'', body:t.slice(0,140)})})()")
shot 1-before
F1=$(flat "$S1")
case "$F1" in
  *'"found":true'*) verdict "1" PASS "a spread opens and its counter reads: $S1" ;;
  *) verdict "1" UNMEASURED "no counter on screen after opening the mushaf: $S1" ;;
esac

# 1a: move one spread. A coordinate tap is allowed and must be recorded as one.
XY=$(evaljs "(()=>{const b=[...document.querySelectorAll('button')].find(x=>/اقلب الصفحة|Turn page/.test(x.textContent||''));if(!b)return 'none';const r=b.getBoundingClientRect();return Math.round(r.left+r.width/2)+' '+Math.round(r.top+r.height/2)})()" | tr -d '"')
if [ "$XY" != "none" ] && [ -n "$XY" ]; then
  row "# 1a the move is a COORDINATE TAP at $XY on the turn button, with a screenshot either side"
  adb shell input tap $XY >/dev/null 2>&1
  sleep 3
  S2=$(evaljs "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');const m=t.match(/الفتحة\s*([٠-٩0-9]+)\s*من\s*([٠-٩0-9]+)/)||t.match(/Spread\s*([0-9]+)\s*of\s*([0-9]+)/i);return JSON.stringify({raw:m?m[0]:'', body:t.slice(0,140)})})()")
  shot 1a-after
  if [ "$S2" != "$S1" ]; then verdict "1a" PASS "the counter changed after the tap: $S2" ; else verdict "1a" FAIL "the counter did not change after a coordinate tap at $XY: $S2" ; fi
else
  verdict "1a" UNMEASURED "no turn button in the DOM, so no spread could be moved"
fi

# 1b: the whole-surah-fits case. Al-Kawthar is surah 108. The surah list in this build is a <select>, so the
# select is driven first; the smallest visible element carrying the label is recorded either way, with its
# rectangle, so the row has a coordinate target if the select ever stops being one.
TARGET=$(evaljs "(()=>{const vis=e=>{const r=e.getBoundingClientRect();const s=getComputedStyle(e);return r.width>4&&r.height>4&&s.display!=='none'&&s.visibility!=='hidden'};const c=[...document.querySelectorAll('*')].filter(vis).filter(e=>/الكوثر/.test((e.innerText||'').replace(/\s+/g,' ').trim())).sort((a,b)=>(a.innerText||'').length-(b.innerText||'').length)[0];if(!c)return 'none';const r=c.getBoundingClientRect();return JSON.stringify({text:(c.innerText||'').replace(/\s+/g,' ').trim().slice(0,40),x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),w:Math.round(r.width),h:Math.round(r.height)})})()")
row "# 1b surah label target (smallest element carrying it, with its rectangle): $TARGET"
evaljs "(()=>{const s=document.querySelector('select[aria-label*=\"السورة\"]')||document.querySelector('select');if(!s)return 'no-select';s.value='108';s.dispatchEvent(new Event('change',{bubbles:true}));return 'selected-108'})()" > "$OUT/mergecheck-1b-select.txt" 2>&1
sleep 4
S3=$(evaljs "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');const m=t.match(/الفتحة\s*([٠-٩0-9]+)\s*من\s*([٠-٩0-9]+)/)||t.match(/Spread\s*([0-9]+)\s*of\s*([0-9]+)/i);const has=/الكوثر|Kawthar|Al-Kawthar/i.test(t);return JSON.stringify({raw:m?m[0]:'', kawtharOnScreen:has, body:t.slice(0,160)})})()")
shot 1b-kawthar
F3=$(flat "$S3")
case "$F3" in
  *'من ١'*|*'من 1'*|*'of 1'*) verdict "1b" PASS "a short surah fits one spread: $S3" ;;
  *) if echo "$F3" | grep -q '"kawtharOnScreen":true'; then verdict "1b" FAIL "الكوثر is on screen but the spread count is not 1: $S3"; else verdict "1b" UNMEASURED "could not select الكوثر: $(head -c 120 "$OUT/mergecheck-1b-select.txt")"; fi ;;
esac

# 1c: with one spread there is nothing to turn, and the turn control must say so.
S4=$(evaljs "(()=>{const b=[...document.querySelectorAll('button')].find(x=>/اقلب الصفحة|Turn page/.test(x.textContent||''));return JSON.stringify({present:!!b, disabled:b?!!b.disabled:null})})()")
F4=$(flat "$S4")
case "$F4" in
  *'"disabled":true'*) verdict "1c" PASS "the turn control is disabled when there is one spread: $S4" ;;
  *'"present":false'*) verdict "1c" UNMEASURED "no turn control rendered at all: $S4" ;;
  *) verdict "1c" FAIL "the turn control is enabled on a single-spread surah: $S4" ;;
esac

# 1d: back to a long surah, and the counter must be readable again from spread one.
evaljs "(()=>{const s=document.querySelector('select[aria-label*=\"السورة\"]')||document.querySelector('select');if(!s)return 'no-select';s.value='2';s.dispatchEvent(new Event('change',{bubbles:true}));return 'selected-2'})()" >/dev/null 2>&1
sleep 4
S5=$(evaljs "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');const m=t.match(/الفتحة\s*([٠-٩0-9]+)\s*من\s*([٠-٩0-9]+)/)||t.match(/Spread\s*([0-9]+)\s*of\s*([0-9]+)/i);return JSON.stringify({raw:m?m[0]:''})})()")
shot 1d-long
F5=$(flat "$S5")
case "$F5" in
  *'الفتحة'*|*'Spread'*) verdict "1d" PASS "a long surah reads its counter again: $S5" ;;
  *) verdict "1d" UNMEASURED "no counter after switching back to a long surah: $S5" ;;
esac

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
