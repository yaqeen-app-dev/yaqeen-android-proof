#!/bin/sh
# Logcat and crash evidence for a shipped build, on a device.
#
# Why this exists: 1.1.12 went through the whole flow suite with no logcat and no crash evidence at all.
# The api34 flow's job died inside the unbounded adb call before it printed one, so the build that was
# about to be delivered had nothing to say about whether it had crashed anywhere. A release that has never
# had its crash buffer read is not a release with no crashes; it is a release nobody looked at.
#
# What it does: install the named build, clear the buffers so the log is this session's, launch, walk eight
# screens the way a person does, then print the full log, the crash buffer, the app's own pid log, and a
# verdict. A FATAL EXCEPTION, an ANR naming the app, or anything in the crash buffer fails the run.
#
# Usage: logcat-pass.sh <apk> [expected sha256]
#        logcat-pass.sh --selftest        prove the detector fires, with no device at all
set -u

PKG=com.yaqeen.app
OUT=artifacts
PORT=9223
BOOT_TIMEOUT="${BOOT_TIMEOUT:-600}"
CRASH_MARKERS='FATAL EXCEPTION|ANR in com\.yaqeen\.app|E AndroidRuntime.*com\.yaqeen\.app|am_anr.*com\.yaqeen\.app|lowmemorykiller.*com\.yaqeen\.app'

say() { echo "[logcat] $*"; }
rec() { echo "$*" >> "$OUT/logcat-pass.txt"; echo "[logcat] $*"; }

# ---------------------------------------------------------------- the detector
# verdict <full log> <crash buffer>: prints one line and returns 1 if this build crashed.
verdict() {
  full=$1; crash=$2
  hits=$(grep -nE "$CRASH_MARKERS" "$full" 2>/dev/null | head -5)
  # grep -c prints 0 and exits 1 when nothing matches; without this the || branch prints a second 0
  cb=$(grep -c . "$crash" 2>/dev/null); [ -z "$cb" ] && cb=0
  if [ -n "$hits" ]; then
    echo "FAIL crash evidence in the log:"
    echo "$hits"
    return 1
  fi
  if [ "$cb" -gt 0 ]; then
    echo "FAIL the crash buffer is not empty ($cb lines):"
    head -5 "$crash"
    return 1
  fi
  echo "PASS no crash evidence: no FATAL EXCEPTION, no ANR naming the app, empty crash buffer"
  return 0
}

# ---------------------------------------------------------------- selftest: prove the detector fires
if [ "${1:-}" = "--selftest" ]; then
  T=$(mktemp -d); rc=0
  printf '%s\n' '12-24 15:00:00.000 I/ActivityManager( 900): Start proc com.yaqeen.app' > "$T/clean.log"
  : > "$T/clean.crash"
  printf '%s\n' '12-24 15:00:00.000 I/ActivityManager( 900): Start proc com.yaqeen.app' \
                '12-24 15:00:01.000 E AndroidRuntime(1234): FATAL EXCEPTION: main' > "$T/fatal.log"
  : > "$T/fatal.crash"
  printf '%s\n' '12-24 15:00:00.000 I/ActivityManager( 900): Start proc com.yaqeen.app' > "$T/clean2.log"
  printf '%s\n' '12-24 15:00:02.000 E/AndroidRuntime(1234): Process: com.yaqeen.app, PID: 1234' > "$T/clean2.crash"
  printf '%s\n' '12-24 15:00:03.000 E/ActivityManager( 900): ANR in com.yaqeen.app (com.yaqeen.app/.MainActivity)' > "$T/anr.log"
  : > "$T/anr.crash"

  out=$(verdict "$T/clean.log" "$T/clean.crash"); [ $? -eq 0 ] && echo "ok   clean log passes: $out" || { echo "FAIL clean log did not pass: $out"; rc=1; }
  out=$(verdict "$T/fatal.log" "$T/fatal.crash"); [ $? -ne 0 ] && echo "ok   a FATAL EXCEPTION fails the pass" || { echo "FAIL a FATAL EXCEPTION passed"; rc=1; }
  out=$(verdict "$T/clean2.log" "$T/clean2.crash"); [ $? -ne 0 ] && echo "ok   a non-empty crash buffer fails the pass" || { echo "FAIL a non-empty crash buffer passed"; rc=1; }
  out=$(verdict "$T/anr.log" "$T/anr.crash"); [ $? -ne 0 ] && echo "ok   an ANR naming the app fails the pass" || { echo "FAIL an ANR passed"; rc=1; }
  rm -rf "$T"
  [ "$rc" -eq 0 ] && echo "SELFTEST OK: the detector fires on all three crash shapes and passes a clean log"
  exit "$rc"
fi

APK="${1:?usage: logcat-pass.sh <apk> [expected sha256]}"
EXPECT="${2:-48450812574011ce8f495fd497ca3217b09c44db126e9e1180665c446cd5eec7}"
mkdir -p "$OUT"; : > "$OUT/logcat-pass.txt"

ADB_BIN=$(command -v adb)
adb() { timeout 90 "$ADB_BIN" "$@"; }

# ---------------------------------------------------------------- preflight
say "preflight"
if [ -x ./passpreflight.sh ]; then
  if ! ./passpreflight.sh "$APK" "$EXPECT" logcat; then
    rec "STOP preflight refused this artefact. Nothing was installed."
    exit 1
  fi
  rec "BUILD ok: preflight printed and passed for this artefact"
else
  rec "STOP no passpreflight.sh in this checkout: refusing to measure an unnamed artefact"
  exit 1
fi

# ---------------------------------------------------------------- boot
adb start-server >/dev/null 2>&1 || true
waited=0; last="(no answer yet)"
while [ "$waited" -lt "$BOOT_TIMEOUT" ]; do
  answer=$(adb shell getprop sys.boot_completed 2>&1 | tr -d '\r' | head -1)
  last="$answer"
  case "$answer" in 1) break ;; esac
  case "$answer" in *offline*|*"device not found"*|*"no devices"*|*error*) adb reconnect offline >/dev/null 2>&1 || true ;; esac
  sleep 5; waited=$((waited + 5))
done
[ "$last" = "1" ] || { rec "STOP device never booted in ${BOOT_TIMEOUT}s (last answer: $last)"; exit 1; }
rec "BOOT ok after ${waited}s"

# ---------------------------------------------------------------- install
adb uninstall "$PKG" >/dev/null 2>&1 || true
timeout 300 adb install "$APK" > "$OUT/install.txt" 2>&1
grep -q '^Success' "$OUT/install.txt" || { rec "STOP apk did not install: $(tr '\n' ' ' < "$OUT/install.txt" | tail -c 200)"; exit 1; }
PP=$(adb shell pm path "$PKG" 2>/dev/null | tr -d '\r')
[ -n "$PP" ] || { rec "INSTALL the package is not known to the framework after a successful install"; exit 1; }
rec "INSTALL ok ($PP)"

# ---------------------------------------------------------------- locale, on the running device
# The emulator boot props are not enough: the naive pass measured the welcome screen ten times in English on
# the same fault (51522547379), and the fix that worked was setting the locale on the running device. The
# gate side's D2 rows name Arabic screens, so a walk in English is measuring different text than the row
# describes. If it is still English after this, that is a finding about this workflow's environment and the
# pass stops rather than measuring something else.
if [ -f scripts/set-phone-locale.sh ]; then
  say "setting the phone locale to ar-EG"
  sh scripts/set-phone-locale.sh ar-EG >/dev/null 2>&1 || true
  rec "LOCALE set-phone-locale.sh ar-EG ran (exit $?)"
  i=0; OK=0
  while [ "$i" -lt 60 ]; do
    B=$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')
    P2=$(adb shell pm path android 2>/dev/null | tr -d '\r')
    if [ "$B" = "1" ] && [ -n "$P2" ]; then OK=$((OK + 1)); else OK=0; fi
    [ "$OK" -ge 3 ] && break
    sleep 5; i=$((i + 1))
  done
  rec "READY after locale: boot_completed=$B pm=$([ -n "$P2" ] && echo ok || echo no) stable=$OK waited=$((i * 5))s"
else
  rec "LOCALE no scripts/set-phone-locale.sh in this checkout: the device keeps whatever locale it booted with"
fi

# ---------------------------------------------------------------- clear, then launch
# Cleared BEFORE the launch, so what is captured is this session and not the boot chatter of the image.
adb logcat -c >/dev/null 2>&1 || true
adb logcat -b crash -c >/dev/null 2>&1 || true
adb shell am start -n "$PKG/.MainActivity" > "$OUT/launch-am.txt" 2>&1 || true
i=0; SOCK=""
while [ "$i" -lt 20 ]; do
  sleep 2
  P=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r')
  if [ -n "$P" ]; then
    SOCK=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
    [ -n "$SOCK" ] && adb forward tcp:$PORT localabstract:"$SOCK" >/dev/null 2>&1 && break
  fi
  i=$((i + 1))
done
if [ -z "$SOCK" ]; then
  adb shell pidof "$PKG" > "$OUT/launch-pid.txt" 2>&1 || true
  adb shell dumpsys window 2>/dev/null | grep -iE 'mCurrentFocus|mFocusedApp' > "$OUT/launch-focus.txt" 2>&1 || true
  adb logcat -d > "$OUT/logcat-full.txt" 2>&1 || true
  adb logcat -b crash -d > "$OUT/logcat-crash.txt" 2>&1 || true
  rec "LAUNCH no devtools socket after 40s (pid=$(cat "$OUT/launch-pid.txt" 2>/dev/null | tr -d '\r'), focus=$(head -1 "$OUT/launch-focus.txt" 2>/dev/null))"
  rec "STOP the app never came up, so the walk measured nothing; the log is still captured above"
  exit 1
fi
rec "LAUNCH ok: devtools socket on port $PORT"

# The Arabic assertion, before anything is measured. The bridge stringifies the value once more, so the
# quotes arrive escaped and the pattern has to strip that first - the same false STOP that cost two runs on
# the naive pass (51572886711, 51581471718).
LANGCHECK=$(node scripts/cdp-eval.mjs $PORT "(()=>{const t=(document.body.innerText||'');return JSON.stringify({arabic:/[\u0600-\u06FF]/.test(t),len:t.length,head:t.replace(/\s+/g,' ').slice(0,80)})})()" 2>/dev/null)
rec "LOCALE check: $LANGCHECK"
LANGFLAT=$(printf '%s' "$LANGCHECK" | tr -d '\\')
case "$LANGFLAT" in
  *'"arabic":true'*) rec "LOCALE ok: the app is rendering in Arabic" ;;
  *) rec "FINDING the app is not in Arabic after set-phone-locale.sh: the eight-screen rows would measure different text than the gate side's rows name. head: $LANGCHECK"
     echo "app is not in Arabic" >&2
     exit 1 ;;
esac

# ---------------------------------------------------------------- D2: eight screens with the radio off
# The browser half aborted Supabase at the proxy. That is a simulation; on a device the WebView's own stack,
# the service worker and Android's connectivity callbacks are all in the way, so this walks the eight screens
# with airplane mode actually on and records each screen's own text, its length, whether it differs from the
# one before it, and whether it carries a page error. Then the radio comes back and the app has to recover
# without a reload - checked by the pid, which a reload would not change, and by the screen, which has to
# stop carrying an error.
PID0=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r')
adb shell cmd connectivity airplane-mode enable >/dev/null 2>&1 || { adb shell svc wifi disable >/dev/null 2>&1; adb shell svc data disable >/dev/null 2>&1; }
rec "NETWORK airplane mode on (pid before the walk: ${PID0:-none})"
sleep 3
PREV=""
ERRS=0
for ROUTE in quran prayer adhkar more tasbih reciters kids-stories kaaba; do
  node scripts/cdp-eval.mjs $PORT "(()=>{window.__yaqeenGo&&window.__yaqeenGo({name:'$ROUTE'});return 'went'})()" >/dev/null 2>&1
  sleep 3
  B=$(node scripts/cdp-eval.mjs $PORT "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ').trim();return t})()" 2>/dev/null)
  LEN=$(printf '%s' "$B" | wc -c | tr -d ' ')
  ERR=$(printf '%s' "$B" | grep -ciE 'حدث خطأ|تعذر التحميل|failed to fetch|something went wrong|خطأ في' || true)
  [ -z "$ERR" ] && ERR=0
  ERRS=$((ERRS + ERR))
  if [ -z "$B" ]; then
    rec "D2 $ROUTE len=0 empty=yes errors=$ERR :: (no text at all)"
  elif [ "$B" = "$PREV" ]; then
    rec "D2 $ROUTE len=$LEN same_as_previous=yes errors=$ERR :: $(printf '%s' "$B" | head -c 140)"
  else
    rec "D2 $ROUTE len=$LEN same_as_previous=no errors=$ERR :: $(printf '%s' "$B" | head -c 140)"
  fi
  adb exec-out screencap -p > "$OUT/d2-$ROUTE.png" 2>/dev/null
  PREV="$B"
done
rec "D2 TOTAL screens=8 errors=$ERRS"
adb shell cmd connectivity airplane-mode disable >/dev/null 2>&1 || { adb shell svc wifi enable >/dev/null 2>&1; adb shell svc data enable >/dev/null 2>&1; }
rec "NETWORK airplane mode off"
sleep 8
PID1=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r')
REC=$(node scripts/cdp-eval.mjs $PORT "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ').trim();return JSON.stringify({len:t.length, error:/حدث خطأ|تعذر التحميل|failed to fetch/i.test(t), head:t.slice(0,120)})})()" 2>/dev/null)
rec "D2 RECOVERY pid_before=${PID0:-none} pid_after=${PID1:-none} reloaded=$([ "${PID0:-x}" = "${PID1:-y}" ] && echo no || echo yes) $REC"

# ---------------------------------------------------------------- walk eight screens
# Each screen: record what it says, then take the most likely next step. The labels are the app's Arabic
# copy; a miss is recorded, not guessed at, so a stalled walk is visible in the artifact.
N=0
while [ "$N" -lt 8 ]; do
  N=$((N + 1))
  BODY=$(node scripts/cdp-eval.mjs $PORT "(()=>{const t=(document.body.innerText||'').replace(/\s+/g,' ');return t.slice(0,160)})()" 2>/dev/null | head -c 400)
  rec "SCREEN $N :: $BODY"
  node scripts/cdp-eval.mjs $PORT "(()=>{const want=['التالي','متابعة','تخطي','استخدم التطبيق بلا حساب','حسناً','تم','إغلاق','القرآن','الأذكار','المزيد','القبلة'];const b=[...document.querySelectorAll('button,a,[role=button]')];for(const w of want){const el=b.find(x=>((x.textContent||'').trim())===w);if(el){el.click();return 'tapped '+w}}const any=b.find(x=>x.offsetParent&&(x.textContent||'').trim()&&!/^(Back|رجوع|السابق)$/.test((x.textContent||'').trim()));if(any){any.click();return 'tapped fallback '+((any.textContent||'').trim().slice(0,20))}return 'nothing to tap'})()" > "$OUT/walk-$N.txt" 2>&1
  rec "STEP $N :: $(head -c 120 "$OUT/walk-$N.txt")"
  adb exec-out screencap -p > "$OUT/screen-$N.png" 2>/dev/null
  sleep 2
done

# ---------------------------------------------------------------- capture and judge
adb logcat -d > "$OUT/logcat-full.txt" 2>&1 || true
adb logcat -b crash -d > "$OUT/logcat-crash.txt" 2>&1 || true
PID=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r')
if [ -n "$PID" ]; then adb logcat -d --pid="$PID" > "$OUT/logcat-app.txt" 2>&1 || true; fi
adb shell dumpsys activity processes 2>/dev/null | grep -iE "com.yaqeen.app" | head -5 > "$OUT/process.txt" 2>&1 || true
rec "LOGCAT full=$(wc -l < "$OUT/logcat-full.txt" 2>/dev/null) lines, crash=$(grep -c . "$OUT/logcat-crash.txt" 2>/dev/null || true) lines, app pid=${PID:-none}"

# ---------------------------------------------------------------- D3 and D4: the device rows
# Existence, not the executable bit: the file was committed 644, so an -x test skipped D3 and D4 in run
# 51598087933 while the pass went green. A check that cannot run because of a file mode is the same shape as
# a check nobody called, and the log said "not measured" only because it was written to say so.
if [ -f ./scripts/mergecheck-emu.sh ]; then
  # The instrument is tested before it measures: the escaped-bridge and one-language readers have each already
  # produced a row that said "missing" about something on screen. A failing selftest stops the rows from being
  # written at all, because a wrong row is worse than no row.
  sh scripts/mergecheck-emu.sh --selftest > "$OUT/mergecheck-selftest.txt" 2>&1
  ST=$?
  rec "MERGECHECK selftest exit=$ST"
  grep -E '^(ok|FAIL|SELFTEST)' "$OUT/mergecheck-selftest.txt" 2>/dev/null | while read -r l; do rec "MERGECHECK $l"; done
  if [ "$ST" -ne 0 ]; then
    rec "STOP the mergecheck instrument failed its own selftest; no D3 or D4 row was written"
    echo "mergecheck instrument failed its selftest" >&2
    exit 1
  fi
  sh scripts/mergecheck-emu.sh "$PORT" > "$OUT/mergecheck-console.txt" 2>&1
  MC=$?
  rec "MERGECHECK exit=$MC"
  grep -E '^(1|1a|1b|1c|1d|1e|2|2b) ' "$OUT/mergecheck.txt" 2>/dev/null | while read -r l; do rec "MERGECHECK $l"; done
  grep -E '^# ---- totals' "$OUT/mergecheck.txt" 2>/dev/null | while read -r l; do rec "$l"; done
else
  rec "MERGECHECK no scripts/mergecheck-emu.sh in this checkout: D3 and D4 were not measured"
fi

# ---------------------------------------------------------------- N: the network half of the promise
# The gate proved the SDK half and the no-account half from the browser. The network half needs the real
# WebView, so it runs here, last, because it clears the app's data and cold-starts it with no account.
if [ -f ./scripts/net-hosts.sh ]; then
  sh scripts/net-hosts.sh --selftest > "$OUT/net-hosts-selftest.txt" 2>&1
  NS=$?
  rec "NETHOSTS selftest exit=$NS"
  grep -E '^(ok|FAIL|SELFTEST)' "$OUT/net-hosts-selftest.txt" 2>/dev/null | while read -r l; do rec "NETHOSTS $l"; done
  if [ "$NS" -ne 0 ]; then
    rec "STOP the net-hosts instrument failed its own selftest; no host list was written"
  else
    if [ "${NETHOSTS_SIGNUP:-0}" = "1" ]; then
      sh scripts/net-hosts.sh --signup "$PORT" > "$OUT/net-hosts-console.txt" 2>&1
    else
      sh scripts/net-hosts.sh "$PORT" > "$OUT/net-hosts-console.txt" 2>&1
    fi
    grep -E '^(N0|N1) |^# ' "$OUT/net-hosts.txt" 2>/dev/null | while read -r l; do rec "NETHOSTS $l"; done
    adb logcat -b crash -d > "$OUT/logcat-crash-after-net.txt" 2>&1 || true
    rec "NETHOSTS crash buffer after the guest cold start: $(grep -c . "$OUT/logcat-crash-after-net.txt" 2>/dev/null || echo 0) lines"
  fi
else
  rec "NETHOSTS no scripts/net-hosts.sh in this checkout: the network half was not measured"
fi

RES=$(verdict "$OUT/logcat-full.txt" "$OUT/logcat-crash.txt")
case "$RES" in
  PASS*) rec "$RES"; rec "DONE artifacts: $OUT"; say "done"; exit 0 ;;
  *)     rec "$RES"; rec "DONE WITH FAILURES artifacts: $OUT"; say "crash evidence found"; exit 1 ;;
esac
