#!/bin/sh
# Cold start and warm start, in milliseconds, measured on the device rather than guessed.
#
# What "usable" means here: the home screen has painted AND the first thing a person can tap is in the
# DOM. A launch that shows a blank WebView for two seconds and then the home screen is not a usable
# launch, so the clock stops at the first tappable element, not at the activity.
#
# Three numbers, all of them recorded whether the row passes or fails:
#   cold   force-stopped app, launched from nothing, to first tappable home element
#   warm   app in memory (home pressed), launched again, to the same element
#   am     the system's own TotalTime for the cold launch
#   app    cold minus am: the app's own share of the launch, which is what the cold budget checks
#
# The thresholds are generous on purpose: this runs on a CI emulator with a software renderer, so the
# number is for comparing build to build, not for a phone. A row that fails here means the app got
# slower in a way worth knowing about, not that it is over some budget a person would feel.
#
# Run 48916298515 measured app 12820 ms against the 12000 cap on 1.1.0 (1.0.61 measured 9867 on the
# same flow), and the row could say the launch was slow but not where the time went. So the row now
# also records the page's own timeline: when the devtools socket came up (native side), and inside the
# page when the document finished parsing and when the first frame was painted. That splits the launch
# into native, parse and render, which is the difference between a fix and a guess.
set -u
adb_bin=$(command -v adb)
adb() { timeout 60 "$adb_bin" "$@"; }
PKG=com.yaqeen.app
# What this row judges, and what it only records:
#   judged   the app's own time to a usable screen - the page's clock when the home screen first answers,
#            from document start to usable. That is the app's work, and it is what a person waits for once
#            the WebView exists. Cap 3000 ms.
#   judged   warm start, app in memory. Cap 6000 ms.
#   recorded the machine's share: the time from `am start` to the document starting at all. On this CI
#            emulator that is 11-13 seconds in both 1.0.61 and 1.1.0, so it is printed every run and never
#            turns the row red - a green here does not mean the emulator was fast, and a red does not mean
#            the app was slow.
APP_MAX=${APP_MAX:-3000}
WARM_MAX=${WARM_MAX:-6000}

sock() { # [pid] - the devtools socket of this app's WebView, for that pid when one is given
  P=${1:-$(adb shell pidof $PKG 2>/dev/null | tr -d '\r')}
  [ -z "$P" ] && return 1
  adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r'
}

# Wait until the home screen has painted and something is tappable, then print the elapsed ms.
wait_usable() { # start_ms port [require_new_document] [record_file]
  _t0=$1
  _port=$2
  # The cold launch must answer from a document created after it started. A warm launch is the same page
  # coming back, so its document is older than the launch by design and must not be required to be new:
  # asking for that made every warm measurement fail (run 48944351853, warm -1).
  _need_new=${3:-1}
  # The cold and the warm measurement each keep their own record. They shared one file until run
  # 48957760885, where the warm launch overwrote the cold record before it was read, and the cold row
  # reported the warm page's age as the app's cold time.
  _rec=${4:-artifacts/cold-first-contact.txt}
  for _i in $(seq 1 120); do
    _el=$(( $(date +%s%3N) - _t0 ))
    _r=$(node scripts/cdp-eval.mjs "$_port" "(() => {
      const MAXAGE = $_el + 600;
      const NEED_NEW = $_need_new === 1;
      const t = document.body.innerText || '';
      const home = /الصلاة القادمة|Next prayer/.test(t);
      const tap = [...document.querySelectorAll('button, [role=button], a')].some((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 24 && r.height > 24 && r.top >= 0;
      });
      // timeOrigin is an epoch timestamp, so the row can prove this document was created after the launch it
      // started. Run 48939024677 was answered by the previous app instance's page (page clock 5766 ms at a
      // wall clock of 1393 ms), which is a number from the wrong launch; that can never be accepted again.
      const origin = Math.round(performance.timeOrigin);
      const pn = Math.round(performance.now());
      // Judged on durations only. The page's own life cannot be longer than the time that has passed since
      // the launch, whatever either machine says about the epoch. Run 48949747829 was answered by the killed
      // previous instance's page - 5421 ms of page life 565 ms after a cold launch - and it passed an epoch
      // comparison because the emulator's clock runs about five seconds ahead of the runner's, so the stale
      // page's timeOrigin looked newer than the launch.
      const fresh = !NEED_NEW || pn <= MAXAGE;
      return { ok: home && tap && fresh, home, tap, fresh, origin, pn };
    })()" 2>/dev/null | tail -1)
    case "$_r" in
      *'"ok":true'*)
        _now=$(date +%s%3N)
        # The page's own clock at the first moment it answered: subtract it from the wall clock and the
        # answer is when this document started, which tells a page that started late apart from a page
        # that started early and was slow.
        _pn=$(printf '%s' "$_r" | sed -n 's/.*"pn":\([0-9]*\).*/\1/p')
        printf '%s %s\n' "$((_now - _t0))" "${_pn:-0}" > "$_rec"
        echo $((_now - _t0))
        return 0
        ;;
    esac
    sleep 0.25
  done
  echo -1
  return 1
}

# The page's own account of the launch, read once the home screen is up: how long the page has been
# alive, when parsing finished, when load fired, when the first frame was painted, and the slowest
# resources it fetched (fonts and chunks are the two things that can sit in front of a first paint).
timeline() { # port
  node scripts/cdp-eval.mjs "$1" "(() => {
    const nav = performance.getEntriesByType('navigation')[0] || {};
    const paints = performance.getEntriesByType('paint').map((p) => [p.name, Math.round(p.startTime)]);
    const res = performance.getEntriesByType('resource')
      .map((r) => [String(r.name).split('/').pop().slice(0, 40), Math.round(r.duration), Math.round(r.transferSize || 0)])
      .sort((a, b) => b[1] - a[1]).slice(0, 5);
    return {
      page_ms: Math.round(performance.now()),
      ttfb_ms: Math.round(nav.responseStart || 0),
      dcl_ms: Math.round(nav.domContentLoadedEventEnd || 0),
      load_ms: Math.round(nav.loadEventEnd || 0),
      paints: paints,
      slowest: res,
      nodes: document.querySelectorAll('*').length,
      nav_count: performance.getEntriesByType('navigation').length,
      nav_type: (performance.getEntriesByType('navigation')[0] || {}).type || null,
    };
  })()" 2>/dev/null | tail -1
}

# ---- cold ----
# The flow's logcat ends before this row runs, so the launch being measured had no log of its own, and the
# one launch that did have one showed the app's main thread blocked in 1-3 s frames for eight seconds.
# Capture this launch itself, and stop capturing before the warm one so the two are never mixed.
adb logcat -c >/dev/null 2>&1
adb logcat -v time > artifacts/cold-logcat.txt 2>/dev/null &
LOGCAT_PID=$!
adb shell am force-stop $PKG >/dev/null 2>&1
# Wait until the process is really gone before the clock starts. Run 48935337379 answered from a page that
# predated the launch (page clock 5511 ms against a wall clock of 1144 ms), which can only happen if the old
# process was still there; the row now refuses to report a page that started before its own launch.
for _i in $(seq 1 40); do
  [ -z "$(adb shell pidof $PKG 2>/dev/null | tr -d '\r')" ] && break
  sleep 0.25
done
sleep 2
T0=$(date +%s%3N)
AM=$(adb shell am start -W -n $PKG/.MainActivity 2>&1 | tr -d '\r')
TOTAL=$(printf '%s' "$AM" | sed -n 's/^TotalTime: *\([0-9]*\).*/\1/p' | head -1)
T_AM=$(date +%s%3N)
SOCK_MS=$((T_AM - T0))
# The socket must belong to the process this launch started. A socket left over from the previous instance
# answers with a page that predates the launch, which is how run 48948207400 came back with a machine time of
# -4289 ms; matching the pid is what makes the socket provably this launch's.
PID=""
S=""
for _i in $(seq 1 40); do
  PID=$(adb shell pidof $PKG 2>/dev/null | tr -d '\r' | awk '{print $1}')
  if [ -n "$PID" ]; then
    S=$(sock "$PID") || S=""
    [ -n "$S" ] && break
  fi
  sleep 0.25
done
if [ -z "$S" ]; then echo "cold: no devtools socket for this launch's process"; exit 1; fi
echo "cold: socket $S for pid $PID"
T_SOCK=$(date +%s%3N)
SOCK_MS=$((T_SOCK - T0))
adb forward tcp:9250 localabstract:$S >/dev/null 2>&1
COLD=$(wait_usable "$T0" 9250 1 artifacts/cold-first-contact.txt) || COLD=-1
TL=$(timeline 9250)
printf '%s\n' "$AM" > artifacts/cold-start-am.txt
printf '%s\n' "$TL" > artifacts/cold-start-timeline.txt

# The cold launch is over: keep its log, and stop writing before the warm launch starts.
[ -n "${LOGCAT_PID:-}" ] && { kill "$LOGCAT_PID" >/dev/null 2>&1 || true; wait "$LOGCAT_PID" 2>/dev/null || true; }
wc -l artifacts/cold-logcat.txt 2>/dev/null | head -1

# ---- warm: home button, then launch again from memory ----
adb shell input keyevent KEYCODE_HOME >/dev/null 2>&1
sleep 2
T1=$(date +%s%3N)
adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1
# The relaunch gives the WebView a new devtools socket, and the forward made for the cold launch is dead by
# now. Runs 48940801112 and 48942548923 both came back warm -1 for that reason, which turned the row red
# for the harness and hid the cold result. Look for the socket again, a few times, before giving up.
WARM=-1
WARM_REASON="no devtools socket after the warm launch"
S=""
# Only the socket is retried: each wait_usable call can spend 30 s waiting for a page, so calling it inside
# the retry loop would make a failed warm launch cost twelve minutes of the flow.
for _i in $(seq 1 12); do
  S=$(sock) || S=""
  [ -n "$S" ] && break
  sleep 0.5
done
if [ -n "$S" ]; then
  adb forward tcp:9251 localabstract:$S >/dev/null 2>&1
  WARM=$(wait_usable "$T1" 9251 0 artifacts/warm-first-contact.txt) || WARM=-1
  if [ "$WARM" -gt 0 ]; then WARM_REASON=""; else WARM_REASON="the socket was found but the page never answered"; fi
fi

# When the document that answered actually started. A negative number means the page predates this launch,
# so the measurement is void and the row says so instead of reporting a launch it did not see.
FIRST=$(head -1 artifacts/cold-first-contact.txt 2>/dev/null)
FIRST_WALL=${FIRST%% *}
FIRST_PAGE=${FIRST##* }
PAGE_START=$( [ -n "${FIRST_WALL:-}" ] && [ -n "${FIRST_PAGE:-}" ] && echo $((FIRST_WALL - FIRST_PAGE)) || echo -1 )
APP_PAGE_MS=${FIRST_PAGE:--1}
# cold_ms is kept for the record only: it carries the emulator's WebView startup as well as the app's work.
APP_MS=$( [ "${COLD:--1}" -gt 0 ] && [ -n "${TOTAL:-}" ] && echo $((COLD - TOTAL)) || echo -1 )
OK=false
[ "$PAGE_START" -ge 0 ] && [ "$APP_PAGE_MS" -gt 0 ] && [ "$APP_PAGE_MS" -le "$APP_MAX" ] && [ "$WARM" -gt 0 ] && [ "$WARM" -le "$WARM_MAX" ] && OK=true
printf '{"ok":%s,"app_page_ms":%s,"app_max":%s,"machine_page_start_ms":%s,"warm_ms":%s,"warm_max":%s,"warm_reason":"%s","cold_ms_record_only":%s,"app_ms_record_only":%s,"am_total_ms":%s,"socket_ms":%s}\n' \
  "$OK" "$APP_PAGE_MS" "$APP_MAX" "$PAGE_START" "${WARM:--1}" "$WARM_MAX" "$WARM_REASON" "${COLD:--1}" "$APP_MS" "${TOTAL:-null}" "$SOCK_MS" > artifacts/cold-start.txt
# Printed every run, in plain words, so the machine's share stays visible even though it is not judged.
echo "app: ${APP_PAGE_MS} ms to a usable screen (cap ${APP_MAX}) | machine: ${PAGE_START} ms from launch to the page starting (recorded, not judged) | warm: ${WARM:--1} ms ${WARM_REASON}"
cat artifacts/cold-start.txt
cat artifacts/cold-start-timeline.txt
node -e 'const fs=require("fs");try{const j=JSON.parse(fs.readFileSync("artifacts/cold-start.txt","utf8"));if(j.machine_page_start_ms<0){console.log("cold: the page that answered started before this launch, so the row cannot report a launch it did not measure");process.exit(1)}if(j.warm_ms<0){console.log("warm: "+j.warm_reason+" (the app time above is still the cold result and stands)")}process.exit(j&&j.ok===true?0:1)}catch(e){process.exit(1)}'
