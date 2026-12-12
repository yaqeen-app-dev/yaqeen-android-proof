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
COLD_MAX=${COLD_MAX:-12000}
WARM_MAX=${WARM_MAX:-6000}

sock() {
  P=$(adb shell pidof $PKG 2>/dev/null | tr -d '\r')
  [ -z "$P" ] && return 1
  adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r'
}

# Wait until the home screen has painted and something is tappable, then print the elapsed ms.
wait_usable() { # start_ms port
  _t0=$1
  _port=$2
  for _i in $(seq 1 120); do
    _r=$(node scripts/cdp-eval.mjs "$_port" "(() => {
      const LAUNCH_AT = $_t0;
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
      const fresh = origin >= LAUNCH_AT;
      return { ok: home && tap && fresh, home, tap, fresh, origin, pn: Math.round(performance.now()) };
    })()" 2>/dev/null | tail -1)
    case "$_r" in
      *'"ok":true'*)
        _now=$(date +%s%3N)
        # The page's own clock at the first moment it answered: subtract it from the wall clock and the
        # answer is when this document started, which tells a page that started late apart from a page
        # that started early and was slow.
        _pn=$(printf '%s' "$_r" | sed -n 's/.*"pn":\([0-9]*\).*/\1/p')
        printf '%s %s\n' "$((_now - _t0))" "${_pn:-0}" > artifacts/cold-first-contact.txt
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
S=$(sock) || S=""
if [ -z "$S" ]; then echo "cold: no devtools socket after launch"; exit 1; fi
T_SOCK=$(date +%s%3N)
SOCK_MS=$((T_SOCK - T0))
adb forward tcp:9250 localabstract:$S >/dev/null 2>&1
COLD=$(wait_usable "$T0" 9250) || COLD=-1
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
S=$(sock) || S=""
if [ -n "$S" ]; then
  adb forward tcp:9251 localabstract:$S >/dev/null 2>&1
  WARM=$(wait_usable "$T1" 9251) || WARM=-1
else
  WARM=-1
fi

# The budget applies to the app's own share of the launch. cold_ms starts before `am start`, so it
# carries the system's own activity launch too, and that part belongs to the runner, not to the app:
# run 48544045590 measured am_total 1058ms against 580ms in run 48524440245 on the same app build
# (1.0.55), which is the machine being slower, and the row went red for it. The system number is still
# recorded, and the app's share (cold minus am) is what the cap is checked against.
APP_MS=$( [ "${COLD:--1}" -gt 0 ] && [ -n "${TOTAL:-}" ] && echo $((COLD - TOTAL)) || echo -1 )
# When the document that answered actually started. A negative number means the page predates this launch,
# so the measurement is void and the row says so instead of reporting a launch it did not see.
FIRST=$(head -1 artifacts/cold-first-contact.txt 2>/dev/null)
FIRST_WALL=${FIRST%% *}
FIRST_PAGE=${FIRST##* }
PAGE_START=$( [ -n "${FIRST_WALL:-}" ] && [ -n "${FIRST_PAGE:-}" ] && echo $((FIRST_WALL - FIRST_PAGE)) || echo -1 )
printf '{"ok":%s,"cold_ms":%s,"warm_ms":%s,"am_total_ms":%s,"app_ms":%s,"cold_max":%s,"warm_max":%s,"socket_ms":%s,"page_start_ms":%s,"first_answer_ms":%s,"page_ms_at_answer":%s}\n' \
  "$( [ "$APP_MS" -gt 0 ] && [ "$APP_MS" -le "$COLD_MAX" ] && [ "$WARM" -gt 0 ] && [ "$WARM" -le "$WARM_MAX" ] && echo true || echo false )" \
  "${COLD:--1}" "${WARM:--1}" "${TOTAL:-null}" "$APP_MS" "$COLD_MAX" "$WARM_MAX" "$SOCK_MS" "$PAGE_START" "${FIRST_WALL:--1}" "${FIRST_PAGE:--1}" > artifacts/cold-start.txt
cat artifacts/cold-start.txt
cat artifacts/cold-start-timeline.txt
node -e 'const fs=require("fs");try{const j=JSON.parse(fs.readFileSync("artifacts/cold-start.txt","utf8"));if(j.page_start_ms<0){console.log("cold: the page that answered started before this launch, so the row cannot report a launch it did not measure");process.exit(1)}process.exit(j&&j.ok===true?0:1)}catch(e){process.exit(1)}'
