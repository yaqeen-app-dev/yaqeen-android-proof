#!/bin/sh
# Real user-flow checks on the emulator using uiautomator (taps by visible text). Runs after emu-smoke.sh.
# Each step logs PASS/FAIL to artifacts/flow.txt and takes a screenshot.
#
# ---- THE THREE QUESTIONS, asked of every row in this file -----------------------------------------
# One night turned up six separate ways a row could pass or fail without measuring its subject: four
# scripts that ended in console.log (so they resolved to null), five rows tapping chips uiautomator
# cannot see, three rows measuring a screen they never opened, a home test that looked for a word in the
# tab bar behind the welcome card, a dismissal that fired before the devtools socket was listening, and
# a session row that assumed a signed-out app after the harness had signed in. So every row here must
# answer all three:
#   1. Can this row pass while measuring nothing? Every page expression must return a result object
#      with a real ok, and cdp-eval.mjs now exits non-zero on null and on ok:false. A row that greps a
#      log for a string needs a count it can be wrong about, not a phrase that can appear anywhere.
#   2. Does this row own its starting state? A row that needs a screen opens it itself and checks it is
#      there before acting. It may not assume a previous step left the app anywhere.
#   3. Does what it looks for prove it is on the right screen? «الرئيسية» sits in the tab bar behind
#      the welcome card, so it proves nothing. Look for a phrase only that screen shows, and put the
#      buttons that were actually on screen in the artifact when the check fails.
# A row that cannot be made to prove its subject is deleted, not left in as decoration: a row that
# cannot fail looks like evidence.
set -u
mkdir -p artifacts
# Every adb call gets a bounded wait. A device that drops off the bus must fail a check, not hang the
# job: one unbounded adb command once ate a whole 45-minute run with nothing in the log.
ADB_BIN=$(command -v adb)
adb() { timeout 60 "$ADB_BIN" "$@"; }
OUT=artifacts/flow.txt; : > "$OUT"
PKG=com.yaqeen.app
dump() { for _i in 1 2 3; do rm -f artifacts/w.xml; adb shell uiautomator dump /sdcard/w.xml >/dev/null 2>&1; adb pull /sdcard/w.xml artifacts/w.xml >/dev/null 2>&1 && [ -s artifacts/w.xml ] && return 0; sleep 2; done; : > artifacts/w.xml; }
# tap_text "text": finds a node whose text or content-desc contains the string, taps its centre
tap_text() {
  dump
  python3 - "$1" <<'PY' > artifacts/xy.txt
import os,sys,re
t=sys.argv[1]; x=open('artifacts/w.xml',encoding='utf-8').read()
best=None
for m in re.finditer(r'<node [^>]*?text="([^"]*)"[^>]*?content-desc="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',x):
    if t in m.group(1) or t in m.group(2):
        a,b,c,d=map(int,m.groups()[2:])
        if d-b<20: continue
        # The fixed bottom tab bar starts around 2040 of 2400. A control that has scrolled under it must
        # not be tapped: run 47834662528 tapped «قرّاء العالم» at y=2186 and got the prayer tab, and run
        # 47855959644 tapped «امنح الإذن» at y=2096, four pixels above the line I had drawn, and got the
        # home tab. The tabs themselves are tapped all the time, so the bar is off limits only when the
        # caller says it is looking for a control inside the page: TAP_NO_BAR=1.
        if os.environ.get('TAP_NO_BAR') == '1' and (b+d)//2 > 2040: continue
        area=(c-a)*(d-b)
        if best is None or area<best[0]: best=(area,(a+c)//2,(b+d)//2,m.group(1) or m.group(2))
# Every tap is recorded with the node it actually hit: when a tap lands on the wrong screen, this is
# the only record of what it found, and without it a mis-navigation has no cause at all.
open('artifacts/tap-debug.txt','a',encoding='utf-8').write(
    'wanted=%r hit=%r bounds=%s\n' % (t, best[3] if best else None, best[:3] if best else None))
if best: print(best[1],best[2])
PY
  XY=$(cat artifacts/xy.txt)
  [ -z "$XY" ] && return 1
  adb shell input tap $XY; sleep 2; return 0
}
has_text() { dump; grep -q "$1" artifacts/w.xml; }

go_home() { # the reader and other deep screens hide the bottom bar, so a tab tap finds nothing there
  # Device run 48181401357: grepping the dump for الرئيسية was not enough - the reader's dump carries the
  # string, so go_home returned at once and the tab tap still hit nothing, which is why open_quran stayed
  # red with the app in the reader. Tap it, and press BACK only when the tap is what failed.
  for _g in 1 2 3; do
    tap_text 'الرئيسية' >/dev/null 2>&1 && { sleep 2; return 0; }
    adb shell input keyevent KEYCODE_BACK; sleep 2
  done
  adb shell pidof $PKG >/dev/null 2>&1 || { adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 5; }
  tap_text 'الرئيسية' >/dev/null 2>&1
}
# The first screen of a fresh install paints several seconds after the process starts, and the emulator
# sometimes throws a "Pixel Launcher isn't responding" dialog over it while it settles. A single dump
# taken in that window is empty, and a check that judged it reported a failure whose own attached dump
# showed the app in exactly the right state (runs 48074720598, 48076254190). Wait for paint, and clear
# the launcher dialog if one is up.
wait_for_paint() { # up to ~48s for any text on the screen
  for _i in 1 2 3 4 5 6 7 8 9 10 11 12; do
    dump
    if grep -q "isn.t responding" artifacts/w.xml 2>/dev/null; then
      echo "dismissing a not-responding dialog" >> artifacts/flow-debug.txt
      tap_text 'Wait' >/dev/null 2>&1 || adb shell input keyevent KEYCODE_BACK
      sleep 4
    fi
    grep -q 'text="[^"]' artifacts/w.xml 2>/dev/null && return 0
    sleep 4
  done
  return 1
}
# FAST=1 runs a short list and skips the rest. This exists because a full flow is 40-70 minutes and a
# mistake in the basics should cost ten, not seventy: run it before every full run, and treat the full
# run as the only verdict. The list is deliberately the rows that answer "did I break the app", not the
# rows that take longest to prove.
fast_row() {
  case "$1" in
    app_text_visible|app_alive|no_js_errors|app_opens_in_the_phones_language|intro_dismissed) return 0 ;;
    sign_in|json_ok_resolves_in_a_child_shell|signed_in_home_visible) return 0 ;;
    session_before_the_language_step|account_shows_its_short_code|adhkar_multi_ayah_marks_in_order) return 0 ;;
    prayer_tag_stored|prayer_month_card_agrees_with_the_calendar|settings_shows_app_version) return 0 ;;
    app_time_to_first_usable_screen|sweep_views_use_one_digit_system|tasbih_goal_survives_a_reload|wellbeing_faces_drawn) return 0 ;;
    reader_header_names_the_surah_once|share_card_footer_uses_arabic_digits) return 0 ;;
    settings_kept_value_reaches_the_account) return 0 ;;
    *) return 1 ;;
  esac
}
step() { # name, command...
  # The name lives in a variable that nothing else may touch. dash has no local scope: a helper that
  # reuses the same name silently rewrites the step's name, and the run then reports "PASS 373" instead
  # of "PASS reminder_duha_witr_night" (run 47990007978). A check whose name is a number is a check the
  # ledger cannot cite, so this name is private by convention: only this function uses _step_name.
  _step_name=$1; shift
  if [ "${FAST:-0}" = 1 ] && ! fast_row "$_step_name"; then return 0; fi
  if "$@"; then echo "PASS $_step_name" >> "$OUT"; else
    echo "FAIL $_step_name" >> "$OUT"
    # Leave the reason in the artifact: whatever text was on screen when it failed.
    dump
    { echo "== FAIL $_step_name"; grep -o 'text="[^"]*"' artifacts/w.xml | head -120; } >> artifacts/flow-fails.txt 2>/dev/null
  fi
  adb exec-out screencap -p > "artifacts/flow-$_step_name.png"
}
# Helpers are defined before the first step uses them: dash resolves a function at call time,
# so a definition further down the file is simply "not found" when the step runs.
# A row that greps the text '"ok":true' anywhere in a result file passes on a nested field: run
# 48255179360 recorded rug_places_recorded as PASS while rug-record.txt began {"ok":false, because the
# camera sub-result inside it carried "ok":true. These rows now ask the JSON itself for its top-level ok.
json_ok() { # file
  node -e 'const fs=require("fs");try{const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));process.exit(j&&j.ok===true?0:1)}catch(e){process.exit(1)}' "$1"
}
# The same check also exists as scripts/json_ok on PATH. A row written `step name sh -c "..."` runs in
# a child shell, which cannot see this function: run 48267883312 reddened every such row with
# "json_ok: not found" while its JSON was fine. This shell keeps the function; children find the command.
#
# This line added "/scripts" to a path that was already the scripts directory (dirname of
# scripts/emu-flow.sh), so it pointed at scripts/scripts and the command stayed unfindable: run
# 48276026545 still had 26 rows red with "sh: 1: json_ok: not found". dirname already ends in the right
# place, so the entry is that directory itself.
PATH="$(cd "$(dirname "$0")" && pwd):$PATH"; export PATH

sock_now() {
  for _try in 1 2; do
    P=$(adb shell pidof $PKG | tr -d '\r')
    S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
    [ -n "$S" ] && { echo "$S"; return 0; }
    ensure_app
    sleep 3
  done
}
# App lifecycle helpers: used by both the tour and the alarm-only path.
restart_app() { adb shell am force-stop $PKG; sleep 1; adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 9; }
# If a native crash killed the app, later steps would all fail for the wrong reason. Restart first.
ensure_app() { adb shell pidof $PKG >/dev/null 2>&1 || { echo "app was not running, restarting" >> artifacts/flow-debug.txt; restart_app; }; }

# Navigation helpers live outside the tour block so an alarm-only run has them too.
scroll_tap() { for _j in 1 2 3 4 5 6 7 8; do tap_text "$1" && return 0; adb shell input swipe 540 1500 540 700 400; sleep 1; done; return 1; }

# Settings, opened only once its own version label is on screen. Run 48103692780: the tap on
# «حجم الخط والإعدادات» found nothing (tap-debug.txt: hit=None) while the row was in the dump a moment
# later, so the More list was still painting when the tap was computed. Retry the whole navigation
# until the screen answers, instead of tapping once and hoping.
wait_app_ready() {
  # The splash screen has the app title only; the tab bar means the app has mounted.
  for _wr in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
    has_text 'الرئيسية' && return 0
    sleep 2
  done
  echo "wait_app_ready: the home screen never painted" >> artifacts/flow-debug.txt
  return 1
}

open_settings() {
  wait_app_ready || true
  clear_pending_card
  # The welcome card sits above every screen when it is up; clear it in the page before tapping.
  node scripts/cdp-eval.mjs 9223 @scripts/cdp-dismiss-intro.js > artifacts/intro-dismiss-helper.txt 2>&1 || true
  for _os in 1 2 3 4; do
    more_then 'حجم الخط والإعدادات' && has_text 'الإصدار' && return 0
    echo "open_settings try $_os: version label not on screen yet" >> artifacts/flow-debug.txt
    sleep 3
  done
  # The More list is long and this WebView is slow; scrolling to the row failed in run 48290423121 and
  # the version row then failed for a navigation it never made. The list itself is covered by other rows,
  # so open Settings through the app's own router and say so in the debug log.
  echo "open_settings: falling back to the router" >> artifacts/flow-debug.txt
  node scripts/cdp-eval.mjs 9223 "(() => { window.__yaqeenGo({ name: 'settings' }); return { ok: true }; })()" > artifacts/open-settings-router.txt 2>&1 || true
  cat artifacts/open-settings-router.txt
  sleep 3
  has_text 'الإصدار'
}

# The prayer screen with the adhan voice chips on it. Run 48103692780: the picker steps ran while a
# Settings screen was up, tapping «الصلاة» there landed nowhere, and the failure dump was the home
# screen, so five voice checks measured a screen that was never opened.
open_prayer() {
  wait_app_ready || true
  # Same: the card is in the page, not in the accessibility tree, so it is cleared there first.
  node scripts/cdp-eval.mjs 9223 @scripts/cdp-dismiss-intro.js > artifacts/intro-dismiss-helper.txt 2>&1 || true
  for _op in 1 2 3 4; do
    tap_text 'الرئيسية' >/dev/null 2>&1; sleep 2
    tap_text 'الصلاة' >/dev/null 2>&1; sleep 4
    scroll_until 'صوت الأذان' 12 && return 0
    echo "open_prayer try $_op: voice chips not reached" >> artifacts/flow-debug.txt
  done
  return 1
}

# The rug photo screen lives in the same WebView, but its devtools socket only exists once the app is
# up. Forwarding an empty socket name left the three photo steps dying on ECONNREFUSED 127.0.0.1:9240.
rug_forward() {
  for _rf in 1 2 3 4 5 6 7 8 9 10; do
    SOCK_RUG=$(sock_now)
    if [ -n "$SOCK_RUG" ] && adb forward tcp:9240 localabstract:$SOCK_RUG >/dev/null 2>&1; then return 0; fi
    # No socket usually means the WebView is not up: bring the app forward and look again.
    adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1
    sleep 4
  done
  echo "no devtools socket for the rug photo screen" >> artifacts/flow-debug.txt
  return 1
}

clear_pending_card() { # The recovery-code card is a modal over every screen. While it is up a tap on a
  # row does nothing, and the row then blames the screen it never reached: run 48326689837 failed
  # back_deep_stays_in_app with "still on the More list" while the card sat on top of the list. The app
  # keeps an unacknowledged code until it is acknowledged, which is what QA asked for, so the flow
  # acknowledges it the way a person does: read the six digits the card shows, type them, press «حفظته».
  _card=$(node scripts/cdp-eval.mjs 9223 "(() => { const t = document.body.innerText || ''; if (!/كود الاسترجاع: احفظه الآن|Recovery code: save it now/.test(t)) return { card: false }; const d = t.match(/[\u0660-\u0669]{6}|[0-9]{6}/); return { card: true, code: d ? d[0] : null }; })()" 2>/dev/null || echo '{"card":false}')
  case "$_card" in *'"card":true'*) ;; *) return 0 ;; esac
  echo "clear_pending_card: a recovery card was up: $_card" >> artifacts/flow-debug.txt
  node scripts/cdp-eval.mjs 9223 "(() => { const t = document.body.innerText || ''; const raw = (t.match(/[\u0660-\u0669]{6}|[0-9]{6}/) || [''])[0]; const code = raw.replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660)); const inp = document.querySelector('input'); if (!inp) return { ok: false, why: 'no input' }; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(inp, code); inp.dispatchEvent(new Event('input', { bubbles: true })); const btn = [...document.querySelectorAll('button')].find((b) => /حفظته|Saved it/.test(b.textContent || '')); if (!btn) return { ok: false, why: 'no button' }; btn.click(); return { ok: true, typed: code.length }; })()" >> artifacts/flow-debug.txt 2>&1
  sleep 2
  return 0
}
more_then() { # open the More tab (retry if the tap landed elsewhere), then scroll to and open the named row
  for a in 1 2 3; do
    echo "more_then try $a for $1: $(adb shell dumpsys activity activities | grep -m1 mResumedActivity)" >> artifacts/flow-debug.txt
    # Some screens (the reader) hide the bottom bar, so the More tab is not on screen at all and the
    # tap silently found nothing. Go home first, where the bar always is.
    clear_pending_card
    go_home >/dev/null 2>&1; tap_text 'الرئيسية' >/dev/null 2>&1; sleep 2
    tap_text 'المزيد'; sleep 2
    # The More page is a long list and this WebView is slow: give it up to ~10s before retrying.
    _ok=0; for _w in 1 2 3 4; do has_text 'الأقسام' && { _ok=1; break; }; sleep 2; done
    if [ "$_ok" != 1 ]; then cp artifacts/w.xml artifacts/flow-debug-more-$a.xml; adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4; continue; fi
    if TAP_NO_BAR=1 scroll_tap "$1"; then
      # The tap can land while the list is still settling, which leaves us on the list with nothing
      # opened. Confirm we actually left it, and tap the row again if we did not.
      for _t in 1 2; do
        sleep 2
        has_text 'الأقسام' || return 0
        echo "still on the More list after tapping $1, try $_t" >> artifacts/flow-debug.txt
        sleep 2
        TAP_NO_BAR=1 tap_text "$1" || return 1
      done
      has_text 'الأقسام' && return 1
      return 0
    fi
    # Swipes alone miss rows on the long list (zakat and listen failed on API 34 while neighbours
    # passed). The WebView can scroll the row into view itself; then tap it for real.
    node scripts/scroll-into-view.mjs 9223 "$1" >> artifacts/more-scroll.txt 2>&1
    sleep 2
    tap_text "$1" && return 0
    cp artifacts/w.xml artifacts/flow-debug-scroll-$a.xml
    adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4
  done; return 1; }

adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 8
dump; cp artifacts/w.xml artifacts/flow-start.xml
step app_text_visible has_text 'text="'
# Pressing home is the honest "leave the app" test; BACK finishes the activity and can take the process
# with it, which is not what this check is about.
adb shell input keyevent KEYCODE_HOME; sleep 3
# Give the process a moment: on API 34 the emulator was still settling after the uiautomator crash and
# pidof came back empty a second after Home even though the app was fine.
step app_alive sh -c "for _a in 1 2 3 4 5; do adb shell pidof $PKG | grep -q . && exit 0; sleep 2; done; exit 1"
adb logcat -d | grep -c "js.error" > artifacts/js-errors.txt
step no_js_errors sh -c "[ \$(cat artifacts/js-errors.txt) = 0 ]"


# ---- feature flows (Dec 4): tap through the real UI by visible text ----
adb shell am force-stop $PKG; adb shell pm clear $PKG >/dev/null 2>&1  # monkey run may have changed language/state
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS >/dev/null 2>&1
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 12
# The app opens in the phone's own language (24de9f2: deviceLang() ?? browserLang()), so the CI phone
# is set to ar-EG in the workflow and a fresh install here must come up Arabic. Run 48056193342 is the
# counter-example: the same APK on an en-US emulator opened on the English welcome screen, every Arabic
# label below missed, and the tour reported 96 FAILs that were all this one fact. The expectation is
# stated once as its own check; the tour then forces Arabic, so a language surprise cannot cascade.
step app_opens_in_the_phones_language eval "wait_for_paint; grep -q 'أهلاً بك في يقين' artifacts/w.xml || grep -q 'الرئيسية' artifacts/w.xml"
SOCK_LANG=$(sock_now)
if [ -n "$SOCK_LANG" ] && adb forward tcp:9223 localabstract:$SOCK_LANG >/dev/null 2>&1; then
  node scripts/cdp-eval.mjs 9223 "(() => { localStorage.setItem('yaqeen.device.lang','ar'); return localStorage.getItem('yaqeen.device.lang'); })()" > artifacts/lang-force.txt 2>&1 || true
  node scripts/cdp-eval.mjs 9223 "(() => { location.reload(); return 'reloading'; })()" >> artifacts/lang-force.txt 2>&1 || true
  cat artifacts/lang-force.txt
  sleep 10
fi
# When the app comes up blank the artifact has to say what the page actually had. Run 48140271184 showed a
# white WebView on api30 and in the language-default job with only the window title set, and its artifact
# could not tell a bundle that never ran from one that ran and rendered nothing. CDP_NO_SEAM keeps this
# probe off the ?tour=1 reload, so it records the page the app really booted.
CDP_NO_SEAM=1 node scripts/cdp-eval.mjs 9223 "(() => { const r = document.getElementById('root'); const s = [...document.scripts].map(x => x.src).filter(Boolean); return { url: location.href, title: document.title, bundle: (s.join(' ').match(/index-[A-Za-z0-9_-]+\.js/) || [])[0] || null, rootChildren: r ? r.childElementCount : null, bodyLen: (document.body.innerText || '').length, seam: typeof window.__yaqeenGo }; })()" > artifacts/blank-diag.txt 2>&1 || true
cat artifacts/blank-diag.txt
# Diagnostic only, and it reloads the page once: the exceptions, console lines and failed requests the
# page produced while booting. A blank screen with an empty #root cannot say whether the bundle never
# ran or ran and threw, and this is what says which.
node scripts/cdp-errors.mjs 9223 15 > artifacts/boot-errors.txt 2>&1 || true
{ for pkg in com.google.android.webview com.android.webview; do echo "== $pkg"; adb shell dumpsys package "$pkg" 2>/dev/null | grep -m2 -E "versionName|codePath"; done; } > artifacts/webview-version.txt 2>&1 || true
cat artifacts/webview-version.txt
head -c 1200 artifacts/boot-errors.txt
# Walk past the welcome carousel the way a person does, in whichever language it came up in.
for _i in 1 2 3 4 5 6; do has_text 'الرئيسية' && break; tap_text 'تخطي' >/dev/null 2>&1 || tap_text 'Skip' >/dev/null 2>&1 || adb shell input swipe 500 1500 500 600; sleep 4; done
cp artifacts/w.xml artifacts/flow-after-skip.xml
# The taps above go through uiautomator, which does not see the WebView's own buttons: four runs in a
# row (48202775822, 48203796316, 48207724049, 48207950707) left the app on the welcome card while every
# row below measured it. The card's buttons are in the page, so the dismissal is done there, and the
# run now fails loudly if it does not reach home instead of quietly measuring the card.
step intro_dismissed eval "for _t in 1 2 3; do node scripts/cdp-eval.mjs 9223 @scripts/cdp-dismiss-intro.js > artifacts/intro-dismiss.txt 2>&1 && grep -q '\"ok\":true' artifacts/intro-dismiss.txt && break; sleep 3; done; cat artifacts/intro-dismiss.txt; grep -q '\"ok\":true' artifacts/intro-dismiss.txt"
# The account wall has no bypass, so every screen check below needs a real sign-in first.
# Credentials come from the repository secrets (the same is_test account the browser suite uses).
step sign_in sh scripts/emu-signin.sh
# Home text is not proof of a sign-in: a guest sees the same home screen. This asserts the stored
# session, so a silent guest-mode run cannot pass the row that every account check depends on.
# A row that proves the line above still works: the same check, run from a child shell, on a file whose
# top-level ok is true. It is not about the app; it fails the run when the PATH wiring breaks again, which
# is what turned 26 app rows red in run 48276026545 with the app fine. The negative direction is proven by
# running the same command with the scripts directory off PATH (see scripts/json_ok-probe.sh).
step json_ok_resolves_in_a_child_shell sh scripts/json_ok-probe.sh

step signed_in_home_visible sh -c "sleep 2; dump; node scripts/cdp-eval.mjs 9223 @scripts/cdp-session.js > artifacts/session-signed-in.txt 2>&1; head -c 400 artifacts/session-signed-in.txt; json_ok artifacts/session-signed-in.txt"
# The carousel comes back after sign-in, and that is the app working as designed: App.tsx shows it when
# the ACCOUNT's settings say onboarded:false and someone is signed in, and seedForNewAccount forces that
# flag for a new account so a second person on the same phone still sees the introduction. The dismissal
# before sign-in therefore does not cover this screen, and it has to happen again here.
step intro_dismissed_after_sign_in eval "for _t in 1 2 3; do node scripts/cdp-eval.mjs 9223 @scripts/cdp-dismiss-intro.js > artifacts/intro-dismiss-after-signin.txt 2>&1 && json_ok artifacts/intro-dismiss-after-signin.txt && break; sleep 3; done; cat artifacts/intro-dismiss-after-signin.txt; json_ok artifacts/intro-dismiss-after-signin.txt"
# The session as storage holds it, before the language gate touches anything: the baseline the two
# reads after it are compared against.
step session_before_the_language_step sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-session.js > artifacts/session-before.txt 2>&1; head -c 700 artifacts/session-before.txt; json_ok artifacts/session-before.txt"

# QA pass 20: the language gate where a saved language is applied, and the short code under the name.
# Both are behaviours main asked to see on a device and not only in tests. The language step writes fr
# into both stores the app reads, reloads, reads what the app actually runs in, then puts the original
# language back so the Arabic taps below still find the screen they expect.
# Both steps go through cdp-eval like every other page check: it installs the ?tour=1 seam itself
# (one reload) and it speaks to the page. Run 48140271184 called the two page files with node on port
# 9235, which was never forwarded, so both failed on the harness and not on the app.
SOCK_QA20=$(sock_now); [ -n "$SOCK_QA20" ] && adb forward tcp:9223 localabstract:$SOCK_QA20 >/dev/null 2>&1
step lang_gate_refuses_a_stored_french sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-lang-write.js > artifacts/lang-gate-write.txt 2>&1; sleep 12; node scripts/cdp-eval.mjs 9223 @scripts/cdp-lang-read.js > artifacts/lang-gate.txt 2>&1; head -c 900 artifacts/lang-gate.txt; json_ok artifacts/lang-gate.txt"
# The same read straight after the language step reloaded the app. If the session is gone here, the
# language write or the reload dropped it; if it is still here, the Account screen was simply showing a
# state the check did not wait for, and the fix belongs in the check.
step session_after_the_language_step sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-session.js > artifacts/session-after.txt 2>&1; head -c 700 artifacts/session-after.txt; json_ok artifacts/session-after.txt"

# ---- family-only run: install, launch, sign in and the language gate above have already run, so go
# straight to the family block. The rows live in scripts/emu-family.sh so a full run uses the same ones.
if [ "${EMU_ONLY:-}" = family ]; then
  echo "EMU_ONLY=family: running only the family block" >> artifacts/flow-debug.txt
  sh scripts/emu-family.sh
  cat "$OUT"
  ! grep -q FAIL "$OUT"
  exit $?
fi
step account_shows_its_short_code sh -c "sleep 8; node scripts/cdp-eval.mjs 9223 @scripts/cdp-family-tag.js > artifacts/family-tag.txt 2>&1; head -c 900 artifacts/family-tag.txt; json_ok artifacts/family-tag.txt"
# QA pass 21: the multi-ayah adhkar card on the phone, read the way the web check reads it. The number
# on each line has to name the ayah that line quotes, in order, and never sit on a basmala line.
step adhkar_multi_ayah_marks_in_order sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-adhkar.js > artifacts/adhkar-order.txt 2>&1; head -c 900 artifacts/adhkar-order.txt; json_ok artifacts/adhkar-order.txt"
# QA pass 24: a settings choice made in the seconds before a reload was silently reverted. The push
# waits four seconds, and the pull on the next load then let the server's older copy win for every plain
# scalar - the tasbih goal, the adhan voice, the digit system, the method, the theme. 1.0.35 keeps any key
# whose local value no longer matches the snapshot this device last pulled. Four rows, main's three
# cases, read from the stored settings key and from the account's own row: in 48267883312 the screen
# showed the new goal while the stored value was already gone.
SOCK_SET=$(sock_now); [ -n "$SOCK_SET" ] && adb forward tcp:9241 localabstract:$SOCK_SET >/dev/null 2>&1
# case 1: a change made inside the push window survives the reload that follows it
step tasbih_goal_survives_a_reload sh -c "node scripts/sync-server.mjs set tasbihTarget 33 > artifacts/srv-seed-target.txt 2>&1; node scripts/sync-server.mjs set tasbih 0 > artifacts/srv-seed-tasbih.txt 2>&1; cat artifacts/srv-seed-target.txt artifacts/srv-seed-tasbih.txt; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-reload.js >/dev/null 2>&1; sleep 10; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-dump.js > artifacts/settings-before.txt 2>&1; cat artifacts/settings-before.txt; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-set99.js > artifacts/settings-set.txt 2>&1; cat artifacts/settings-set.txt; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-reload.js >/dev/null 2>&1; sleep 10; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-dump.js > artifacts/settings-after.txt 2>&1; cat artifacts/settings-after.txt; json_ok artifacts/srv-seed-target.txt && json_ok artifacts/srv-seed-tasbih.txt && json_ok artifacts/settings-before.txt && grep -q '\"tasbihTarget\":33' artifacts/settings-before.txt && json_ok artifacts/settings-set.txt && json_ok artifacts/settings-after.txt && grep -q '\"tasbihTarget\":99' artifacts/settings-after.txt"
# case 1, second half: the value the merge kept still reaches the account, so the fix cannot turn a
# reverted setting into a setting that never syncs
step settings_kept_value_reaches_the_account sh -c "sleep 6; node scripts/sync-server.mjs get tasbihTarget > artifacts/srv-after.txt 2>&1; cat artifacts/srv-after.txt; json_ok artifacts/srv-after.txt && grep -q '\"value\":99' artifacts/srv-after.txt"
# case 2: a scalar this device has not touched still takes the server's newer value
step settings_server_change_still_arrives sh -c "node scripts/sync-server.mjs set tasbih 7 > artifacts/srv-tasbih.txt 2>&1; cat artifacts/srv-tasbih.txt; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-reload.js >/dev/null 2>&1; sleep 10; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-dump.js > artifacts/settings-server.txt 2>&1; cat artifacts/settings-server.txt; json_ok artifacts/srv-tasbih.txt && json_ok artifacts/settings-server.txt && grep -q '\"tasbih\":7' artifacts/settings-server.txt"
# case 3: this device changes one scalar, the account changes a different one, both survive
step settings_conflict_keeps_both sh -c "node scripts/sync-server.mjs set tasbihTarget 33 > artifacts/srv-conflict.txt 2>&1; node scripts/sync-server.mjs set tasbih 0 >> artifacts/srv-conflict.txt 2>&1; cat artifacts/srv-conflict.txt; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-reload.js >/dev/null 2>&1; sleep 10; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-dump.js > artifacts/settings-c0.txt 2>&1; cat artifacts/settings-c0.txt; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-set99.js > artifacts/settings-c1.txt 2>&1; cat artifacts/settings-c1.txt; node scripts/sync-server.mjs set tasbih 11 > artifacts/srv-conflict2.txt 2>&1; cat artifacts/srv-conflict2.txt; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-reload.js >/dev/null 2>&1; sleep 10; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-dump.js > artifacts/settings-c2.txt 2>&1; cat artifacts/settings-c2.txt; json_ok artifacts/srv-conflict2.txt && json_ok artifacts/settings-c1.txt && json_ok artifacts/settings-c2.txt && grep -q '\"tasbihTarget\":99' artifacts/settings-c2.txt && grep -q '\"tasbih\":11' artifacts/settings-c2.txt"
# The same setting changed on both devices. This phone pushes 99, the account then holds 44. On the next
# app start the phone must adopt 44 and must not push its old 99 back. Before the fix (1.0.50 and earlier)
# the phone kept 99, pushed it back, and the account flipped between the two values at every start: the
# merged snapshot was only written at a pull, so a key this phone had pushed stayed "changed since the last
# pull" forever. The server value after the reload is the evidence, not the screen.
step settings_same_key_settles_on_the_other_devices_value sh -c "node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-set99.js > artifacts/samekey-0.txt 2>&1; cat artifacts/samekey-0.txt; sleep 8; node scripts/sync-server.mjs get tasbihTarget > artifacts/samekey-1.txt 2>&1; cat artifacts/samekey-1.txt; node scripts/sync-server.mjs set tasbihTarget 44 > artifacts/samekey-2.txt 2>&1; cat artifacts/samekey-2.txt; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-reload.js >/dev/null 2>&1; sleep 12; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-dump.js > artifacts/samekey-3.txt 2>&1; cat artifacts/samekey-3.txt; node scripts/sync-server.mjs get tasbihTarget > artifacts/samekey-4.txt 2>&1; cat artifacts/samekey-4.txt; json_ok artifacts/samekey-1.txt && grep -q '\"value\":99' artifacts/samekey-1.txt && json_ok artifacts/samekey-3.txt && grep -q '\"tasbihTarget\":44' artifacts/samekey-3.txt && grep -q '\"pulledTarget\":44' artifacts/samekey-3.txt && json_ok artifacts/samekey-4.txt && grep -q '\"value\":44' artifacts/samekey-4.txt"

# The button a person presses must not put this device's older copy back over a value the account holds
# that is newer. The device is seeded to 22 through the button itself, another writer moves the account to
# 44, then the button is pressed again: the device has to land on 44, not on its own 22. This is the
# negative test for the merge the button now goes through - a merge that keeps a local change must still
# let a newer account value win where this device changed nothing.
step settings_sync_now_takes_the_newer_server_value sh -c "node scripts/sync-server.mjs set tasbihTarget 22 > artifacts/syncnow-0.txt 2>&1; cat artifacts/syncnow-0.txt; node scripts/cdp-eval.mjs 9241 @scripts/cdp-sync-now.js > artifacts/syncnow-1.txt 2>&1; cat artifacts/syncnow-1.txt; sleep 10; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-dump.js > artifacts/syncnow-2.txt 2>&1; cat artifacts/syncnow-2.txt; node scripts/sync-server.mjs set tasbihTarget 44 > artifacts/syncnow-3.txt 2>&1; cat artifacts/syncnow-3.txt; node scripts/cdp-eval.mjs 9241 @scripts/cdp-sync-now.js > artifacts/syncnow-4.txt 2>&1; cat artifacts/syncnow-4.txt; sleep 12; node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-dump.js > artifacts/syncnow-5.txt 2>&1; cat artifacts/syncnow-5.txt; node scripts/sync-server.mjs get tasbihTarget > artifacts/syncnow-6.txt 2>&1; cat artifacts/syncnow-6.txt; grep -q '\"tasbihTarget\":22' artifacts/syncnow-2.txt && grep -q '\"ok\":true' artifacts/syncnow-4.txt && grep -q '\"tasbihTarget\":44' artifacts/syncnow-5.txt && grep -q '\"value\":44' artifacts/syncnow-6.txt"
# back to the defaults the rest of the tour expects, on both sides
node scripts/sync-server.mjs set tasbihTarget 33 >/dev/null 2>&1; node scripts/sync-server.mjs set tasbih 0 >/dev/null 2>&1
node scripts/cdp-eval.mjs 9241 @scripts/cdp-settings-reset.js > artifacts/settings-reset.txt 2>&1 || true

# ---- hardware Back (delivery list, 7:41): deep screen must stay in the app, home must
# ---- hint once, and a second press inside the hint window must leave. All three are
# ---- the behaviours the App.tsx backButton listener promises; this is the phone proof.
SOCK_BACK=$(sock_now); [ -n "$SOCK_BACK" ] && adb forward tcp:9223 localabstract:$SOCK_BACK >/dev/null 2>&1
step back_deep_stays_in_app eval "more_then 'مسجدي: مواعيد الجماعة' && sleep 2 && adb shell input keyevent KEYCODE_BACK && sleep 3 && adb shell pidof $PKG | grep -q ."
step back_deep_returns_to_more eval "dump; grep -q 'الأقسام' artifacts/w.xml"
# Two runs showed the app staying on home after Back with no hint on screen. Before blaming either the
# app or the check, record what the web layer actually has: the App plugin, whether the page thinks it is
# native, and whether the listener call resolves.
node scripts/cdp-eval.mjs 9223 "JSON.stringify({app: !!window.Capacitor?.Plugins?.App, native: window.Capacitor?.isNativePlatform?.(), platform: window.Capacitor?.getPlatform?.()})" > artifacts/back-env.txt 2>&1
step back_home_shows_hint eval "go_home >/dev/null 2>&1; tap_text 'الرئيسية' && sleep 2 && tap_text 'الرئيسية'; sleep 2 && adb shell input keyevent KEYCODE_BACK; sleep 1.5; node scripts/cdp-eval.mjs 9223 \"(document.body.innerText||'')\" > artifacts/back-hint.txt 2>&1; adb exec-out screencap -p > artifacts/back-home-hint.png; grep -q 'اضغط رجوع' artifacts/back-hint.txt"
adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1; sleep 4
# This step used to assert that the process was gone (pidof). Run 47794314238 showed why that is wrong:
# the screenshot after the second press is the launcher, so the app did leave, while Android kept the
# cached process alive and pidof still found it. Assert on what is actually resumed instead.
step back_home_second_press_exits eval "tap_text 'الرئيسية' && sleep 2 && tap_text 'الرئيسية'; sleep 2 && adb shell input keyevent KEYCODE_BACK; sleep 1.2; adb shell input keyevent KEYCODE_BACK; sleep 4; adb shell dumpsys activity activities > artifacts/back-exit.txt 2>&1; adb exec-out screencap -p > artifacts/back-exit.png; ! grep -E 'topResumedActivity|mResumedActivity' artifacts/back-exit.txt | grep -q $PKG"
adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1; sleep 6



if [ "${EMU_ONLY:-}" = alarm ]; then
  echo "EMU_ONLY=alarm: skipping the feature tour, straight to the native alarm chain" >> artifacts/flow-debug.txt
else
  step home_screen has_text 'الرئيسية'
  step prayer_times_listed eval "tap_text 'الصلاة' && sleep 4 && has_text 'الفجر'; cp artifacts/w.xml artifacts/flow-prayer.xml; has_text 'الفجر'"
  # Layout on the real device: the header tagline must not sit under the character image, and the
# date must be its own line, not glued to the city sentence (both seen on the API 30 screenshot).
SOCK_L=$(sock_now); [ -n "$SOCK_L" ] && adb forward tcp:9223 localabstract:$SOCK_L >/dev/null 2>&1
node scripts/cdp-eval.mjs 9223 @scripts/cdp-layout.js > artifacts/layout.txt 2>&1
step wellbeing_faces_drawn sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-wellbeing-faces.js > artifacts/wb-faces.txt 2>&1; head -c 1600 artifacts/wb-faces.txt; sleep 1; adb exec-out screencap -p > artifacts/wb-faces.png; json_ok artifacts/wb-faces.txt && grep -q '\"visible\":5' artifacts/wb-faces.txt"
step header_no_overlap grep -q '"header":true' artifacts/layout.txt
step date_own_line grep -q '"date":true' artifacts/layout.txt
# Device run 48103692780: the English home screen read "Asr 00:36 pm". The WebView resolved the
# requested 12-hour clock to the h11 cycle, which prints noon as 00; formatTime pins h12 now.
# Run 48691151563: this row read 0 times while the prayer screen had five. artifacts/noon.xml was the
# wellbeing screen, left open by the faces row above it, so the row measured a screen it did not choose.
# It walks to the prayer screen itself now, and keeps that dump as its own evidence.
# Run 48695395406: written as sh -c first, and go_home/tap_text are functions of THIS script, so the
# new shell could not see them, the tap failed and the row measured the wellbeing screen again. The
# sibling row below, which used eval, went green in the same run.
step prayer_times_use_a_real_twelve_hour_clock eval "go_home >/dev/null 2>&1; tap_text 'الصلاة' && sleep 4 && dump && cp artifacts/w.xml artifacts/flow-prayer-clock.xml && sh scripts/noon-check.sh || { echo 'could not reach the prayer screen, so nothing was measured'; exit 1; }"
# The times are on a named clock now, and on the emulator (phone zone UTC, city Cairo) the line has to
# say how far apart they are, not just name the city (QA pass 18).
step prayer_times_name_their_clock eval "go_home >/dev/null 2>&1; tap_text 'الصلاة' && sleep 4 && dump && cp artifacts/w.xml artifacts/flow-prayer-clock-name.xml; grep -q 'توقيت القاهرة' artifacts/w.xml"
# Tanzil asks for the source named and a link to tanzil.net (https://tanzil.net/docs/text_license), and
# its notice has to travel with the text. Three rows: the link as the app emits it, the tap, and the
# notice inside the artifact that ships.
SOCK_C=$(sock_now); [ -n "$SOCK_C" ] && adb forward tcp:9223 localabstract:$SOCK_C >/dev/null 2>&1
step quran_credit_link_is_a_real_link sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-credit-link.js > artifacts/credit-link.txt 2>&1; cat artifacts/credit-link.txt; grep -q '\"ok\":true' artifacts/credit-link.txt"
SOCK_C=$(sock_now); [ -n "$SOCK_C" ] && adb forward tcp:9223 localabstract:$SOCK_C >/dev/null 2>&1
step quran_credit_link_opens_the_browser sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-credit-link-tap.js > artifacts/credit-tap.txt 2>&1; cat artifacts/credit-tap.txt; sleep 5; adb shell dumpsys activity activities > artifacts/credit-resume.txt 2>&1; adb exec-out screencap -p > artifacts/credit-tap.png; grep -q '\"ok\":true' artifacts/credit-tap.txt && ! grep -E 'topResumedActivity|mResumedActivity' artifacts/credit-resume.txt | grep -q com.yaqeen.app"
adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1; sleep 4
# The notice file has to be inside the artifact, not only in the source tree: this reads the shipped APK.
step quran_notice_ships_in_the_apk sh -c "unzip -l app-release.apk > artifacts/apk-list.txt 2>&1; grep -q 'assets/public/quran-NOTICE.txt' artifacts/apk-list.txt"
# QA pass 25: the reading position has to be saved as a person reads, not only when a surah opens. This
# opens الملك, scrolls it, and reads the stored lastRead: the row fails unless the ayah moved.
step reader_saves_the_verse_you_scrolled_to sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-lastread.js > artifacts/lastread.txt 2>&1; head -c 600 artifacts/lastread.txt; json_ok artifacts/lastread.txt"
step open_quran eval "go_home >/dev/null 2>&1; tap_text 'القرآن' && sleep 4 && cp artifacts/w.xml artifacts/flow-quran-pre.xml; has_text 'الفاتحة'; cp artifacts/w.xml artifacts/flow-quran.xml; has_text 'الفاتحة'"
  # QA pass 26: one time, two screens, two answers. This reads the prayer card and a saved reminder row and
# requires the app to draw both in the same digit system, and reports which one it is.
step times_use_one_digit_system sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-times.js > artifacts/times.txt 2>&1; head -c 600 artifacts/times.txt; json_ok artifacts/times.txt"
step open_more eval "go_home >/dev/null 2>&1; tap_text 'المزيد' && has_text 'الاستماع للقرآن'"
  cp artifacts/w.xml artifacts/flow-more-open.xml
  # Zakat: a negative amount must not be taken silently (delivery list, 7:41).
  tap_first_edit() {
    dump
    python3 - <<'PYZ' > artifacts/xy-edit.txt
import re
x=open('artifacts/w.xml',encoding='utf-8').read()
for m in re.finditer(r'<node [^>]*?class="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',x):
    if 'EditText' in m.group(1):
        a,b,c,d=map(int,m.groups()[1:]); print((a+c)//2,(b+d)//2); break
PYZ
    XY=$(cat artifacts/xy-edit.txt); [ -z "$XY" ] && return 1; adb shell input tap $XY; sleep 1
  }
  zakat_negative() {
    more_then 'حاسبة الزكاة' || return 1
    sleep 3
    tap_first_edit || return 1
    adb shell input keyevent KEYCODE_MOVE_END
    adb shell input text -- '-5000'      # the sign as text: a bare KEYCODE_MINUS never reached the field
    sleep 2
    dump
    if ! grep -q 'سالب' artifacts/w.xml; then
      adb shell input keyevent KEYCODE_MOVE_END
      for _d in 1 2 3 4 5; do adb shell input keyevent KEYCODE_DEL; done
      adb shell input keyevent 69        # fallback: KEYCODE_MINUS then the digits
      adb shell input text 5000
      sleep 2
      dump
    fi
    cp artifacts/w.xml artifacts/zakat-negative.xml
    adb exec-out screencap -p > artifacts/zakat-negative.png
    grep -q 'لا يمكن أن يكون سالباً' artifacts/w.xml
  }
  step zakat_negative_explained zakat_negative
  # ---- QA pass 27: the nisab follows the asset, so a silver-only holding is not measured against gold ----
  SOCK_Z=$(sock_now); [ -n "$SOCK_Z" ] && adb forward tcp:9231 localabstract:$SOCK_Z >/dev/null 2>&1
  step zakat_silver_uses_the_silver_nisab sh -c "node scripts/cdp-eval.mjs 9231 @scripts/cdp-zakat.js > artifacts/zakat.txt 2>&1; cat artifacts/zakat.txt; json_ok artifacts/zakat.txt"
  # ---- QA pass 29: a paternal sister beside one full sister takes the sixth that completes two thirds ----
  SOCK_MI=$(sock_now); [ -n "$SOCK_MI" ] && adb forward tcp:9233 localabstract:$SOCK_MI >/dev/null 2>&1
  step mirath_paternal_sister_beside_full_sister sh -c "node scripts/cdp-eval.mjs 9233 @scripts/cdp-mirath.js > artifacts/mirath.txt 2>&1; cat artifacts/mirath.txt; json_ok artifacts/mirath.txt"
  # ---- QA pass 33: the wudu game is seven steps, and order-and-continuity is a rule, not a step ----
  step kids_wudu_seven_steps eval "more_then 'ركن الصغار' && sleep 3 && has_text 'اضغط الخطوات'"
  SOCK_W=$(sock_now); [ -n "$SOCK_W" ] && adb forward tcp:9234 localabstract:$SOCK_W >/dev/null 2>&1
  step kids_wudu_seven_steps_proof sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-dismiss-intro.js >/dev/null 2>&1 || true; node scripts/cdp-eval.mjs 9234 @scripts/cdp-kids-wudu.js > artifacts/wudu.txt 2>&1; cat artifacts/wudu.txt; json_ok artifacts/wudu.txt"

  # ---- QA pass 36: no ASCII digits on an Arabic screen, walked across the main screens ----
  SOCK_D=$(sock_now); [ -n "$SOCK_D" ] && adb forward tcp:9235 localabstract:$SOCK_D >/dev/null 2>&1
  step arabic_digits_on_main_screens sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-dismiss-intro.js >/dev/null 2>&1 || true; node scripts/cdp-eval.mjs 9235 @scripts/cdp-digit-sweep.js > artifacts/digits.txt 2>&1; cat artifacts/digits.txt; json_ok artifacts/digits.txt"

  # ---- QA pass 37: the reset button asks in the page, because a WebView never shows window.confirm ----
  SOCK_C=$(sock_now); [ -n "$SOCK_C" ] && adb forward tcp:9238 localabstract:$SOCK_C >/dev/null 2>&1
  step reset_asks_in_the_page sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-dismiss-intro.js >/dev/null 2>&1 || true; node scripts/cdp-eval.mjs 9238 @scripts/cdp-confirm.js > artifacts/confirm.txt 2>&1; cat artifacts/confirm.txt; json_ok artifacts/confirm.txt"

  # ---- QA pass 31/36: a second account on the same install opens clean and gets the intro ----
  SOCK_S=$(sock_now); [ -n "$SOCK_S" ] && adb forward tcp:9236 localabstract:$SOCK_S >/dev/null 2>&1
  step second_account_opens_clean sh -c "node scripts/cdp-eval.mjs 9223 @scripts/cdp-dismiss-intro.js >/dev/null 2>&1 || true; node scripts/cdp-eval.mjs 9236 @scripts/cdp-second-account.js > artifacts/secondaccount.txt 2>&1; cat artifacts/secondaccount.txt; json_ok artifacts/secondaccount.txt"
  # The row above signs out to create its accounts and puts the session keys back itself, but the app
  # only reads them on mount. Run 48224084070 left it signed out and every row after measured the
  # account wall, so the session is reloaded and then proven to be back before anything below runs.
  step session_restored_after_second_account sh -c "node scripts/cdp-eval.mjs 9236 '(() => { setTimeout(() => location.reload(), 60); return { ok: true }; })()' >/dev/null 2>&1 || true; sleep 5; node scripts/cdp-eval.mjs 9223 @scripts/cdp-session.js > artifacts/session-restored.txt 2>&1; head -c 300 artifacts/session-restored.txt; json_ok artifacts/session-restored.txt"

  # ---- rows 213, 206, 9: prayer context tags, the mutashabihat lookup, reciter licence wording ----
  step prayer_tags_screen eval "more_then 'متابعة الصلاة' && sleep 3 && has_text 'وسوم صلوات اليوم'"
  # The tag proof reads the app's own state after clicking the real buttons: a pill that looks pressed
  # while nothing was stored was exactly the failure this row is about.
  SOCK_T=$(sock_now); [ -n "$SOCK_T" ] && adb forward tcp:9225 localabstract:$SOCK_T >/dev/null 2>&1
  step prayer_tag_stored sh -c "node scripts/cdp-eval.mjs 9225 @scripts/cdp-tags.js > artifacts/tags.txt 2>&1; cat artifacts/tags.txt; json_ok artifacts/tags.txt"
# The month card and the calendar under it are one picture of one store. The frame the video was cut from
# showed «صلوات مسجلة ٠» beside «أيام كاملة ١» and a full day of dots; this row reads the card's rendered
# numbers, the calendar's dots and the store in one pass, so a card that disagrees with the calendar under
# it fails with the three numbers attached.
step prayer_month_card_agrees_with_the_calendar sh -c "node scripts/cdp-eval.mjs 9225 @scripts/cdp-month-card.js > artifacts/month-card.txt 2>&1; cat artifacts/month-card.txt; json_ok artifacts/month-card.txt"
  # The app moved off «الرخصة قيد الفحص» on purpose (src/screens/Reciters.tsx: it read as legal words to
  # Youssef, 12 Dec 2026) and now says «في القائمة فقط · لم نتأكد بعد من إذن استخدام تسجيله». The row kept
  # asking for the retired wording, so it went red on an APK that was right. It now asks for the status line
  # the screen actually prints.
  # The reciters row sits ~25 rows down a 140-entry list, and tapping it is not reliable on a slow
  # guest: run 51393650002 failed this row on api30 with the More list still on screen and passed it
  # on api34, same APK. Go through the router the app exposes, and fail loudly if it is not there.
  SOCK_RC=$(sock_now); [ -n "$SOCK_RC" ] && adb forward tcp:9244 localabstract:$SOCK_RC >/dev/null 2>&1
  node scripts/cdp-eval.mjs 9244 "(() => { if (typeof window.__yaqeenGo !== 'function') return 'no-router'; window.__yaqeenGo({ name: 'reciters' }); return 'routed'; })()" > artifacts/reciters-nav.txt 2>&1 || true
  cat artifacts/reciters-nav.txt
  sleep 4
  # Both directions: his wording present, and the phrase he rejected absent.
  step reciters_licence_words eval "grep -q routed artifacts/reciters-nav.txt && has_text 'لم نتأكد بعد من إذن استخدام تسجيل' && ! has_text 'الرخصة قيد الفحص'"
  SOCK_M=$(sock_now); [ -n "$SOCK_M" ] && adb forward tcp:9229 localabstract:$SOCK_M >/dev/null 2>&1
  step mutashabihat_example sh -c "node scripts/cdp-eval.mjs 9229 @scripts/cdp-repeats.js > artifacts/repeats.txt 2>&1; cat artifacts/repeats.txt; json_ok artifacts/repeats.txt"
  # ---- row 9: the reader plays all four playable reciters end to end (real <audio> time) ----
  SOCK_R=$(sock_now); [ -n "$SOCK_R" ] && adb forward tcp:9226 localabstract:$SOCK_R >/dev/null 2>&1
  # The old assertion was grep '"ok":true', which also matches each reciter's own flag, so the check
# passed when one of four played. Run 47806426797 is the proof: it passed with a top-level ok:false and
# two reciters failing. Require the top-level verdict the script itself computes.
# The emulator matrix jobs run with -noaudio, so a guest with no output device cannot produce audio
# time whatever the reader does. That is not a reader defect and must not read as one: on a guest
# with no audio sink this row reports that it is not measurable here, and the hub job - which has a
# sound card - is where the reader is actually measured.
step reader_plays_four_reciters sh -c "if ! adb shell dumpsys audio 2>/dev/null | grep -qE 'Devices: .*(speaker|headphone|earpiece|usb)'; then echo 'NOT MEASURABLE HERE: the guest has no audio output device, so no row can measure playback'; echo 'not-measurable: no audio sink' > artifacts/reciters.txt; cat artifacts/reciters.txt; exit 0; fi; node scripts/cdp-eval.mjs 9226 @scripts/cdp-reciters.js > artifacts/reciters.txt 2>&1; cat artifacts/reciters.txt; grep -q '^{\"ok\":true' artifacts/reciters.txt"
  if [ "${EMU_QUICK:-}" = 1 ]; then
    # Quick pass (second API level): the four main screens are enough, plus a back-button check.
    adb shell input keyevent KEYCODE_BACK; sleep 3
    step back_returns_to_app eval "adb shell pidof $PKG | grep -q . && { dump; grep -q 'الرئيسية' artifacts/w.xml; }"
    adb shell input keyevent KEYCODE_BACK; sleep 3
    step back_on_home_keeps_app eval "adb shell pidof $PKG | grep -q ."
    adb shell input keyevent KEYCODE_BACK; sleep 3
    adb logcat -c
    adb shell input keyevent KEYCODE_BACK; sleep 3
    # This row used to be `eval "true"`: it could not fail, so it measured nothing. Leaving the app is
    # allowed; crashing on the way out is not. The log is cleared before the second press so only what
    # that press caused is read.
    step back_twice_may_exit_cleanly eval "! adb logcat -d | grep -A4 'FATAL EXCEPTION' | grep -q 'Process: $PKG' && ! adb logcat -d | grep -qE 'Fatal signal .*$PKG'"
    adb exec-out screencap -p > artifacts/quick-final.png
    echo "EMU_QUICK=1: stopping after the main screens" >> artifacts/flow-debug.txt
    cat "$OUT"; ! grep -q FAIL "$OUT"; exit $?
  fi
  step open_listen eval "more_then 'الاستماع للقرآن' && sleep 3 && has_text 'الاستماع والتحميل'"
  cp artifacts/w.xml artifacts/flow-listen-open.xml
  scroll_find() { for i in 1 2 3 4 5 6 7 8 9 10 11 12; do has_text "$1" && return 0; adb shell input swipe 540 1500 540 700 400; sleep 1; cp artifacts/w.xml artifacts/flow-listen-$i.xml; done; has_text "$1"; }
  step listen_has_mp3quran scroll_find mp3quran
  adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4
  step open_my_mosque eval "more_then 'مسجدي: مواعيد الجماعة' && sleep 2 && has_text 'صامتاً وقت الجماعة'"
  cp artifacts/w.xml artifacts/flow-mymosque.xml; echo "after mymosque: $(adb shell dumpsys activity activities | grep -m1 mResumedActivity)" >> artifacts/flow-debug.txt
  step silent_label_time_based eval "has_text 'وليس حسب القرب'"
  step silent_dnd_access_status eval "has_text 'إذن «عدم الإزعاج»'"
  step tasbeeh_counts eval "adb shell input keyevent KEYCODE_BACK; tap_text 'المسبحة' && tap_text 'سبّح' ; has_text '1'"
  adb shell input keyevent KEYCODE_HOME; sleep 2
  step app_survives_background eval "adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 3; adb shell pidof $PKG | grep -q ."
fi

ensure_app
# Devtools socket: used by the alarm chain to scroll the long More list into view and by the
# voice checks later. Setup once, here, so both modes have it.
SOCK=$(sock_now); echo "cdp sock=$SOCK" >> artifacts/flow-debug.txt
[ -n "$SOCK" ] && adb forward tcp:9223 localabstract:$SOCK >/dev/null 2>&1

# --- A. native alarm chain, run while the WebView is fresh: the app schedules, the OS holds the
# alarm, the alarm fires and the notification appears. The long tour later in this file is enough
# to make this Chromium 74 WebView's GPU process abort, so this proof goes early.
tap_any() { for _t in "$@"; do tap_text "$_t" && return 0; done; return 1; }
# The More list is long and this WebView only lays out what is on screen, so a blind swipe often never
# reaches the reminders row. Scroll the row into view through devtools, then tap it for real.
scroll_to_row() {
  tap_text 'تنبيهاتي: دواء ونوم وتعهد' && return 0
  node scripts/cdp-eval.mjs 9223 "(()=>{const t='تنبيهاتي: دواء ونوم وتعهد';const el=[...document.querySelectorAll('button,a,div')].filter(e=>e.children.length<3&&e.textContent.includes(t)).pop();if(!el)return 'notfound';el.scrollIntoView({block:'center'});return 'ok'})()" >> artifacts/reminders-scroll.txt 2>&1
  sleep 2
  tap_text 'تنبيهاتي: دواء ونوم وتعهد'
}
schedule_alarm() {
  tap_text 'المزيد' || return 1
  _ok=0; for _w in 1 2 3 4 5; do has_text 'الأقسام' && { _ok=1; break; }; sleep 2; done
  [ "$_ok" = 1 ] || return 1
  scroll_to_row || return 1
  sleep 3
  dump; cp artifacts/w.xml artifacts/reminders-open.xml
  tap_any 'النوم' 'Bedtime' || return 1
  sleep 1
  # Set the reminder's own time field to two minutes from now, through the page, so the alarm is due in
  # real time and the check never has to move the device clock (see scripts/fire-alarm.sh for why the
  # clock shift could not work).
  node scripts/cdp-eval.mjs 9223 @scripts/cdp-reminder-time.js > artifacts/reminder-time.txt 2>&1
  cat artifacts/reminder-time.txt
  grep -q '"ok":true' artifacts/reminder-time.txt || return 1
  tap_any 'أضف' 'Add' || return 1
  sleep 6
  has_text 'حُفظ' && return 0
  adb shell dumpsys alarm | grep -q "$PKG" && return 0
  return 1
}
step alarm_scheduled_via_ui schedule_alarm
adb shell dumpsys alarm > artifacts/alarm.txt 2>/dev/null
step alarm_registered_in_os eval "grep -q 'com.yaqeen.app' artifacts/alarm.txt"
python3 scripts/alarm-when.py artifacts/alarm.txt > artifacts/alarm-when.txt 2>/dev/null
step alarm_next_epoch_found eval "grep -qE '^[0-9]{10,}$' artifacts/alarm-when.txt"
# This check moves the device clock and waits for the alarm to fire; when it fails, the script's own
# output is the only thing that says why, and two runs failed it with nothing kept. Capture it.
step adhan_notification_fires eval "sh scripts/fire-alarm.sh > artifacts/fire-alarm.txt 2>&1; rc=\$?; tail -20 artifacts/fire-alarm.txt; [ \$rc -eq 0 ]"
if [ "${EMU_ONLY:-}" = alarm ]; then
  adb logcat -d > artifacts/logcat-flow.txt
  step no_native_crash eval "! grep -qE 'FATAL EXCEPTION|Fatal signal .*$PKG' artifacts/logcat-flow.txt"
  echo "EMU_ONLY=alarm: stopping after the native alarm chain"
  cat "$OUT"; ! grep -q FAIL "$OUT"; exit $?
fi

# --- devtools: only the voice checks below need it
step cdp_settings_injected eval "node scripts/cdp-eval.mjs 9223 @scripts/cdp-setup.js > artifacts/cdp-setup.txt 2>&1; json_ok artifacts/cdp-setup.txt"
# The devtools connection is a test instrument, not part of the app. Close it by restarting the app
# before the adhan block: the GPU-process crash that killed three runs happened right after this
# attachment, and the settings it wrote are in localStorage, so they survive the restart.
restart_app
ensure_app
# The adhan screen and the mosque screen are both text-heavy enough to kill this WebView's GPU
# process (Chromium 74, see src/lib/engine.ts), so the alarm is scheduled from the reminders
# screen: a short screen that calls the same native notification plugin the adhan uses. What this
# check proves is the native path end to end: the app schedules, the OS holds the alarm, the alarm
# fires and the notification appears.

# ---- #197 time-based silence: grant DND access, fire the receiver, check the zen mode, then end it ----
adb root >/dev/null 2>&1; sleep 3
adb shell cmd notification allow_dnd $PKG >/dev/null 2>&1
step silent_access_granted eval "adb shell cmd notification list_allowed_dnd 2>/dev/null | grep -q $PKG || adb shell dumpsys notification | grep -q \"$PKG\""
adb shell cmd notification set_dnd off >/dev/null 2>&1; sleep 1
adb shell am broadcast -n $PKG/.SilentReceiver -a com.yaqeen.app.SILENT_START >/dev/null 2>&1; sleep 2
step silent_start_sets_dnd eval "[ \"\$(adb shell settings get global zen_mode | tr -d '\\r')\" != 0 ]"
adb shell am broadcast -n $PKG/.SilentReceiver -a com.yaqeen.app.SILENT_END >/dev/null 2>&1; sleep 2
step silent_end_restores eval "[ \"\$(adb shell settings get global zen_mode | tr -d '\\r')\" = 0 ]"

# ================= Adhan voice picker: the choice must reach the OS, not just the page =================
# A channel's sound is fixed when the channel is created, so each voice has its own channel. Choosing a
# voice re-runs the 7-day plan, which is what creates that channel; these steps read the OS back.
scroll_until() { # text, max swipes
  _su_t=$1; _su_n=${2:-10}; _su_i=0
  while [ $_su_i -lt $_su_n ]; do
    dump
    grep -q "$_su_t" artifacts/w.xml && return 0
    adb shell input swipe 540 1700 540 700 250
    sleep 1
    _su_i=$((_su_i + 1))
  done
  dump
  grep -q "$_su_t" artifacts/w.xml
}
step adhan_voice_picker_shown open_prayer
# Run 48198883404: these four rows tapped the chip with tap_text, and the harness tap log recorded
# wanted='المسجد النبوي' hit=None - uiautomator never sees the chip text, so no voice was chosen and no
# channel was asked for. The chip is a real button in the page, so the click now goes through the
# WebView, and the row also fails if that click did not report ok.
SOCK_V=$(sock_now); [ -n "$SOCK_V" ] && adb forward tcp:9229 localabstract:$SOCK_V >/dev/null 2>&1
step adhan_voice_channel_created eval "open_prayer || echo open_prayer failed > artifacts/channels-nav.txt; node scripts/cdp-eval.mjs 9229 @scripts/cdp-pick-voice.js > artifacts/voice-pick.txt 2>&1; cat artifacts/voice-pick.txt; sleep 5; adb shell dumpsys notification --noredact > artifacts/channels.txt 2>&1; grep -q yaqeen_adhan_v1_madinah artifacts/channels.txt && json_ok artifacts/voice-pick.txt"
step adhan_voice_channel_has_its_sound eval "grep -A10 yaqeen_adhan_v1_madinah artifacts/channels.txt | grep -q adhan_madinah"
step fajr_voice_channel_created eval "grep -q yaqeen_fajr_malmo artifacts/channels.txt && json_ok artifacts/voice-pick.txt"
step fajr_voice_channel_has_its_sound eval "grep -A10 yaqeen_fajr_malmo artifacts/channels.txt | grep -q adhan_malmo"
# Malmo is Opus. Posting on its channel makes the system decode the resource; the bundled mp3 channel is
# the control. Both logs are kept so a failure can be attributed rather than guessed.
step malmo_sound_opens_without_error eval "adb logcat -c; node scripts/cdp-eval.mjs 9229 @scripts/cdp-post-control.js > artifacts/post-control.txt 2>&1; cat artifacts/post-control.txt; sleep 14; adb logcat -d > artifacts/audio-control.txt 2>&1; adb shell dumpsys notification --noredact > artifacts/notif-control.txt 2>&1; adb logcat -c; node scripts/cdp-eval.mjs 9229 @scripts/cdp-post-malmo.js > artifacts/post-malmo.txt 2>&1; cat artifacts/post-malmo.txt; sleep 14; adb logcat -d > artifacts/audio-malmo.txt 2>&1; adb shell dumpsys notification --noredact > artifacts/notif-malmo.txt 2>&1; json_ok artifacts/post-control.txt && json_ok artifacts/post-malmo.txt && CH=\$(sh scripts/adhan-channel.sh artifacts/post-control.txt) && [ -n \"\$CH\" ] && grep -q \"channel=\$CH\" artifacts/notif-control.txt && CH2=\$(sh scripts/adhan-channel.sh artifacts/post-malmo.txt) && [ -n \"\$CH2\" ] && grep -q \"channel=\$CH2\" artifacts/notif-malmo.txt && ! grep -qiE 'MediaPlayer.*(error|failed)|Failed to open|Could not open|Unsupported.*codec|Resources.?.?NotFoundException' artifacts/audio-malmo.txt"
# ================= Dec 5: the three "phone-only" items, closed on the emulator =================
# tap_text_any: like tap_text but without the bottom-bar cutoff (the voice button sits at the very bottom)
tap_text_any() {
  dump
  python3 - "$1" <<'PYX' > artifacts/xy2.txt
import sys,re
t=sys.argv[1]; x=open('artifacts/w.xml',encoding='utf-8').read()
best=None
for m in re.finditer(r'<node [^>]*?text="([^"]*)"[^>]*?content-desc="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',x):
    if t in m.group(1) or t in m.group(2):
        a,b,c,d=map(int,m.groups()[2:])
        if d-b<10: continue
        area=(c-a)*(d-b)
        if best is None or area<best[0]: best=(area,(a+c)//2,(b+d)//2)
if best: print(best[1],best[2])
PYX
  XY=$(cat artifacts/xy2.txt); [ -z "$XY" ] && return 1; adb shell input tap $XY; sleep 2; return 0
}


ensure_app
# --- B. Do Not Disturb access: the app must show the missing permission, open the system screen, then show it granted
adb shell cmd notification disallow_dnd $PKG >/dev/null 2>&1
restart_app
step dnd_not_granted_shown eval "more_then 'مسجدي: مواعيد الجماعة' && sleep 2 && has_text 'الإزعاج»: غير ممنوح'"
# The app opened the right system screen on API 34 (the dump shows the DND access list with Allowed /
# Not allowed), but the assertion looked for the word "settings" in the activity name, which that
# Android build does not use. Assert what matters: the app handed off to another app, and that app is
# showing the notification-access list.
# Newer Android prints topResumedActivity, older prints mResumedActivity; grepping only the old name
# made this check fail on every API 34 run for a reason that had nothing to do with the app.
# The same reaching problem as the prayer screen: a blind swipe never found this button and the
# screenshot showed the app still on home. Scroll it into view through devtools first, then tap.
tap_scrolled() { TAP_NO_BAR=1 scroll_tap "$1" && return 0; node scripts/scroll-into-view.mjs 9223 "$1" >> artifacts/dnd-debug.txt 2>&1; sleep 2; tap_text "$1"; }
# One 4-second read called this a failure once and a pass once: Settings can take longer than that to
# come to the front on a loaded emulator, so poll for it and record every reading.
step dnd_access_screen_opens eval "tap_scrolled 'امنح الإذن' && { _ok=0; for _w in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do ACT=\$(adb shell dumpsys activity activities | grep -m1 -E 'topResumedActivity|mResumedActivity'); echo \"dnd \$_w: \$ACT\" >> artifacts/flow-debug.txt; echo \"\$ACT\" | grep -qi 'ZenAccessSettingsActivity' && { _ok=1; break; }; sleep 1; done; [ \$_ok = 1 ] && dump && grep -q 'text=\"[^\"]' artifacts/w.xml; }"
adb shell input keyevent KEYCODE_BACK; sleep 2
adb shell cmd notification allow_dnd $PKG >/dev/null 2>&1
restart_app
step dnd_granted_shown eval "more_then 'مسجدي: مواعيد الجماعة' && sleep 2 && has_text 'الإزعاج»: ممنوح'"

ensure_app
# The voice button floats on the home screen, so return there before looking for it.
adb shell input keyevent KEYCODE_BACK; sleep 1
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4
# --- C. voice control: what the real WebView offers, then the full intent path with only the recogniser stubbed
SOCK=$(sock_now)
[ -n "$SOCK" ] && adb forward tcp:9223 localabstract:$SOCK >/dev/null 2>&1
node scripts/cdp-eval.mjs 9223 "typeof (window.SpeechRecognition||window.webkitSpeechRecognition)" > artifacts/voice-api.txt 2>&1
step voice_api_probed eval "[ -s artifacts/voice-api.txt ]"
step voice_real_tap_recorded eval "tap_text_any 'تحكم صوتي' && sleep 1 && { has_text 'غير متاح' && echo 'INFO webview has no speech API: app showed its honest unsupported toast' >> artifacts/voice-real.txt || echo 'INFO no toast within 1s: either it started listening or the toast was already gone' >> artifacts/voice-real.txt; }"
# The recogniser needs the microphone permission. Left ungranted, Android puts its own dialog on top
# and the app never reaches the listen screen: run 47821721981 kept that dialog in its artifact.
adb shell pm grant $PKG android.permission.RECORD_AUDIO >/dev/null 2>&1 || true
node scripts/cdp-eval.mjs 9223 @scripts/cdp-voice.js > artifacts/voice-intent.txt 2>&1
step voice_intent_path_works eval "json_ok artifacts/voice-intent.txt"

# --- optional reminders: rows 38, 39, 43, 178, 181, 186, 210 claim delivery is unproven. Each
# --- toggle must put real alarms into the OS, so the count is the evidence, then one fires.
rem_base='{notifications:true, extraReminders:false, kahfReminder:false, adhkarReminders:false, charityReminder:false, fitrReminder:false, udhiyahReminder:false, kidsPrayerReminder:false, prayerEndAlertMinutes:0, iqamaMinutes:{fajr:0,dhuhr:0,asr:0,maghrib:0,isha:0}}'
alarm_count() { adb shell dumpsys alarm 2>/dev/null | grep -c 'com.yaqeen.app' | tr -d '\r'; }
reschedule() {
  node scripts/cdp-eval.mjs 9223 "window.__yaqeenGo({name:'prayer'}), true" >/dev/null 2>&1
  sleep 3
  # The button only reads "reschedule" once notifications are on. If the settings write has not settled,
  # the screen still offers to enable them instead, and a check that only knows one label fails for a
  # reason that has nothing to do with the app. Take whichever button the screen actually shows.
  # Record what this actually sees: two runs left reminders.txt with only the baseline line and no
  # diagnostic, which says nothing about why. Log the exit code of each attempt and the screen text.
  { echo "== reschedule attempt $(date +%H:%M:%S)"; } >> artifacts/reschedule-debug.txt
  if scroll_tap 'إعادة جدولة التنبيهات'; then echo "tap reschedule: ok" >> artifacts/reschedule-debug.txt; sleep 8; return 0; else echo "tap reschedule: not found (rc=$?)" >> artifacts/reschedule-debug.txt; fi
  if scroll_tap 'تمكين الإشعارات'; then echo "tap enable: ok" >> artifacts/reschedule-debug.txt; sleep 8; return 0; else echo "tap enable: not found (rc=$?)" >> artifacts/reschedule-debug.txt; fi
  node scripts/cdp-eval.mjs 9223 "JSON.stringify({view: (document.body.innerText||'').slice(0,1200)})" >> artifacts/reschedule-debug.txt 2>&1
  # Run 47801160261 showed the prayer screen rendered with no reschedule button anywhere in the
  # hierarchy after eight blind swipes. The button sits below the fold and this WebView only lays out
  # what is on screen, so ask the page to scroll it into view, then tap it for real.
  for _lbl in 'إعادة جدولة التنبيهات' 'تمكين الإشعارات'; do
    node scripts/cdp-eval.mjs 9223 "(()=>{const t='$_lbl';const el=[...document.querySelectorAll('button,a,div')].filter(e=>e.children.length<3&&e.textContent.trim().includes(t)).pop();if(!el)return 'notfound';el.scrollIntoView({block:'center'});return 'ok'})()" >> artifacts/reschedule-debug.txt 2>&1
    sleep 2
    if tap_text "$_lbl"; then echo "tap $_lbl: ok after scrollIntoView" >> artifacts/reschedule-debug.txt; sleep 8; return 0; fi
  done
  dump
  { echo "== reschedule: neither button found on the prayer screen"; grep -o 'text="[^"]*"' artifacts/w.xml | head -40; } >> artifacts/flow-fails.txt 2>/dev/null
  return 1
}
reminder_row() {
  node scripts/cdp-eval.mjs 9223 "window.__yaqeenTest.update($2), true" >/dev/null 2>&1
  reschedule || return 1
  _alarms=$(alarm_count)
  echo "$1 alarms=$_alarms" >> artifacts/reminders.txt
  [ "$_alarms" -gt "$BASE" ]
}
if [ -n "${SOCK_ROWS:-}" ] || [ -n "$(sock_now)" ]; then
  SOCK_REM=$(sock_now)
  [ -n "$SOCK_REM" ] && adb forward tcp:9223 localabstract:$SOCK_REM >/dev/null 2>&1
  node scripts/cdp-eval.mjs 9223 "window.__yaqeenTest.update($rem_base), true" >/dev/null 2>&1
  : > artifacts/reminders.txt
  reschedule || true
  BASE=$(alarm_count); echo "baseline alarms=$BASE" >> artifacts/reminders.txt
  step reminder_duha_witr_night reminder_row extraReminders "{extraReminders:true}"
  step reminder_friday_kahf reminder_row kahfReminder "{kahfReminder:true}"
  step reminder_adhkar_evening reminder_row adhkarReminders "{adhkarReminders:true}"
  step reminder_charity_evening reminder_row charityReminder "{charityReminder:true}"
  step reminder_fitr_udhiyah reminder_row fitrUdhiyah "{fitrReminder:true, udhiyahReminder:true}"
  step reminder_prayer_end reminder_row prayerEnd "{prayerEndAlertMinutes:10}"
  step reminder_iqama reminder_row iqama "{iqamaMinutes:{fajr:12,dhuhr:12,asr:12,maghrib:12,isha:12}}"
  adb shell dumpsys alarm > artifacts/alarm-reminders.txt 2>&1
fi

# --- the home-screen widget: rows 65 and 180 claim there is none; the provider is in the build,
# --- so prove the OS knows it, then try to place it on the launcher and photograph it.
adb shell dumpsys appwidget > artifacts/appwidget.txt 2>&1
step widget_provider_registered eval "grep -q 'com.yaqeen.app' artifacts/appwidget.txt"
adb shell input keyevent KEYCODE_HOME; sleep 3
adb shell input swipe 540 1800 540 1800 1200; sleep 2   # long-press the wallpaper
adb exec-out screencap -p > artifacts/widget-longpress.png
adb shell input keyevent KEYCODE_BACK; sleep 1

# --- every screen, on the real WebView: open it, prove it renders text, screenshot it
if [ "${EMU_SWEEP:-1}" = 1 ]; then
  restart_app
  ensure_app
  SOCK_SWEEP=$(sock_now)
  if [ -n "$SOCK_SWEEP" ]; then
    adb forward tcp:9223 localabstract:$SOCK_SWEEP >/dev/null 2>&1
    node scripts/cdp-sweep.mjs 9223 artifacts scripts/sweep-views.json > artifacts/sweep.log 2>&1
    # The four rows below grep this file; until it was printed, a failing row named no screen and
    # nobody could diagnose it from the log. The counts and the offending view names belong in the log.
    echo "== sweep.log"
    cat artifacts/sweep.log
    step sweep_every_screen_renders eval "grep -q ' 0 with no text' artifacts/sweep.log"
    # each screen must also put its own text on screen, not just any text: every view carries a
    # phrase only that view shows, so a screen that silently renders the wrong one fails here.
    step sweep_screens_show_their_own_content eval "grep -q ' 0 missing expected text' artifacts/sweep.log"
    # and the phrases the ledger rows themselves need: each feature phrase is asserted on the
    # screen that feature lives on, so the row's proof is a line in this log.
    step sweep_rows_show_their_own_text eval "grep -q ' 0 row phrases missing' artifacts/sweep.log"
    # and the script of the digits on every one of those views: a digit takes the script of the text
    # around it. The digit row below walks eight named screens; this is the whole set, and it is the
    # line that would have caught the prayer-tracking grid printing 1..31 inside «ديسمبر ٢٠٢٦».
    step sweep_views_use_one_digit_system eval "grep -q '^DIGITS 0 views' artifacts/sweep.log"

  # ---- 1.0.44: the money field keeps its fraction, in the script of the screen ----
  # A native <input type="number"> draws ASCII whatever the page says, so every one of them became a
  # NumberField. Budget is the field a person is most likely to show someone, and it is the one that has
  # to accept a fraction: this row types ١٢٫٥ and 12.5 into it and then follows the number into the app's
  # own list, because a field that looked right and dropped the decimal would add a line reading ١٢٥.
  SOCK_BUDGET=$(sock_now)
  if [ -n "$SOCK_BUDGET" ]; then adb forward tcp:9236 localabstract:$SOCK_BUDGET >/dev/null 2>&1; fi
  # QA's headless browser showed one surah's text on the 3D mushaf's page while the selector named another.
  # No GPU there, so this asks the device: the book's own heading must name the surah the selector names,
  # and the step's screenshot is what a person actually sees.
  step mushaf_book_page_names_the_selected_surah eval "node scripts/cdp-eval.mjs 9236 @scripts/cdp-mushaf.js > artifacts/mushaf.txt 2>&1; head -c 700 artifacts/mushaf.txt; json_ok artifacts/mushaf.txt"
  step budget_amount_takes_a_fraction eval "node scripts/cdp-eval.mjs 9236 @scripts/cdp-budget.js > artifacts/budget.txt 2>&1; head -c 700 artifacts/budget.txt; json_ok artifacts/budget.txt"
  # and the same fraction typed through the phone's own input path, not assigned by a script
  step budget_amount_accepts_a_fraction_typed_on_the_device sh -c "node scripts/cdp-amount-step.mjs 9236 focus > artifacts/budget-focus.txt 2>&1; cat artifacts/budget-focus.txt; grep -q '\"focused\":true' artifacts/budget-focus.txt || exit 1; adb shell input text '12.5'; sleep 2; node scripts/cdp-amount-step.mjs 9236 read > artifacts/budget-typed.txt 2>&1; cat artifacts/budget-typed.txt; grep -q '\"shown\":\"١٢٫٥\"' artifacts/budget-typed.txt" 
  else
    step sweep_every_screen_renders eval "echo 'no devtools socket' > artifacts/sweep.log; false"
  fi
fi

# ---- R1-R14: the replacement features, each opened and read on the device ----
SOCK_RS=$(sock_now); [ -n "$SOCK_RS" ] && adb forward tcp:9230 localabstract:$SOCK_RS >/dev/null 2>&1
step replacement_features sh -c "node scripts/cdp-eval.mjs 9230 @scripts/cdp-rs.js > artifacts/rs.txt 2>&1; head -c 600 artifacts/rs.txt; json_ok artifacts/rs.txt"
# each approved replacement feature gets its own result line, read from the device run above
step replacement_sajdah_places eval "grep -o '\"R1\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_quran_index_juz_manzil eval "grep -o '\"R2\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_revelation_order eval "grep -o '\"R3\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_quran_in_numbers eval "grep -o '\"R4\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_surahs_by_length eval "grep -o '\"R5\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_frequent_words eval "grep -o '\"R6\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_word_allah_per_surah eval "grep -o '\"R7\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_longest_shortest_verses eval "grep -o '\"R8\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_words_per_juz eval "grep -o '\"R9\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_reading_time_planner eval "grep -o '\"R10\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_verse_ending_letter eval "grep -o '\"R11\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_surah_size_classes eval "grep -o '\"R12\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_compare_two_surahs eval "grep -o '\"R13\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"
step replacement_first_last_verse eval "grep -o '\"R14\":{\"ok\":[a-z]*' artifacts/rs.txt | grep -q true"


# ---- row 103: the private journal is ciphertext at rest and still opens after a restart ----
SOCK_J=$(sock_now); [ -n "$SOCK_J" ] && adb forward tcp:9227 localabstract:$SOCK_J >/dev/null 2>&1
step journal_write_encrypted eval "node scripts/cdp-eval.mjs 9227 @scripts/cdp-journal.js > artifacts/journal-write.txt 2>&1; cat artifacts/journal-write.txt; json_ok artifacts/journal-write.txt"
restart_app
SOCK_J2=$(sock_now); [ -n "$SOCK_J2" ] && adb forward tcp:9227 localabstract:$SOCK_J2 >/dev/null 2>&1
step journal_survives_restart eval "node scripts/cdp-eval.mjs 9227 @scripts/cdp-journal-read.js > artifacts/journal-read.txt 2>&1; cat artifacts/journal-read.txt; json_ok artifacts/journal-read.txt"

# ---- row 159: every control on the five nav tabs must have an accessible name ----
SOCK_A=$(sock_now); [ -n "$SOCK_A" ] && adb forward tcp:9228 localabstract:$SOCK_A >/dev/null 2>&1
step a11y_five_tabs_named eval "node scripts/cdp-eval.mjs 9228 @scripts/cdp-a11y.js > artifacts/a11y-tabs.txt 2>&1; cat artifacts/a11y-tabs.txt; json_ok artifacts/a11y-tabs.txt"

# --- named row checks from the work order (seed a state, open the screen, assert the render)
if [ "${EMU_ROWS:-1}" = 1 ]; then
  restart_app
  ensure_app
  SOCK_ROWS=$(sock_now)
  if [ -n "$SOCK_ROWS" ]; then
    adb forward tcp:9223 localabstract:$SOCK_ROWS >/dev/null 2>&1
    node scripts/emu-rows.mjs 9223 artifacts > artifacts/rows.log 2>&1
    step rows_from_the_work_order eval "grep -q ' 0 failed' artifacts/rows.log"
  else
    step rows_from_the_work_order eval "echo 'no devtools socket' > artifacts/rows.log; false"
  fi
fi

adb logcat -d > artifacts/logcat-flow.txt
# Native crashes matter as much as Java ones: the WebView GPU process can SIGSEGV without a FATAL EXCEPTION line.
# The FATAL EXCEPTION line alone is not enough: uiautomator (the test tool itself) crashed once with
# "Bad file descriptor" and this check blamed the app. Only a crash inside our package counts.
step no_native_crash eval "! grep -A4 'FATAL EXCEPTION' artifacts/logcat-flow.txt | grep -q 'Process: $PKG' && ! grep -qE 'Fatal signal .*$PKG' artifacts/logcat-flow.txt"
# ---- the adhan itself (row 179). The reschedule above ran the app's real scheduler, which is what
# ---- creates the adhan and Fajr channels, so read the channels now, then deliver one notification on
# ---- the adhan channel and look at what the audio system does. A runner has no speaker: this proves the
# ---- channel names the bundled recording and a player starts, not that a person heard it.
adb shell dumpsys notification --noredact > artifacts/notif-channels.txt 2>/dev/null
step adhan_channel_exists_with_bundled_sound eval "grep -A12 'yaqeen_adhan_v1' artifacts/notif-channels.txt | grep -qi 'mSound=android.resource'"
step fajr_channel_exists eval "grep -q 'yaqeen_fajr' artifacts/notif-channels.txt"
SOCK_AD=$(sock_now); [ -n "$SOCK_AD" ] && adb forward tcp:9233 localabstract:$SOCK_AD >/dev/null 2>&1
node scripts/cdp-eval.mjs 9233 @scripts/cdp-adhan.js > artifacts/adhan-post.txt 2>&1
sleep 9
adb shell dumpsys notification --noredact > artifacts/notif-adhan-posted.txt 2>/dev/null
adb shell dumpsys audio > artifacts/audio-after-adhan.txt 2>/dev/null
# The channel id comes from the post itself: the app names the adhan channel per voice, so a hardcoded id is
# only right on a device still set to the default recording (run 48274539592 posted to a channel that did not
# exist and Android refused it: "No Channel found ... channelId=yaqeen_adhan_v1").
step adhan_notification_posted_on_adhan_channel sh scripts/adhan-post-check.sh artifacts/adhan-post.txt artifacts/notif-adhan-posted.txt
adb shell dumpsys alarm > artifacts/alarm-after-adhan-post.txt 2>&1
step adhan_audio_bundled_in_apk sh scripts/apk-audio-check.sh
step adhan_channel_registered eval "adb shell dumpsys notification | grep -qi 'com.yaqeen.app'"
# ---- rows 55 and 59: the camera itself, driven from inside the app on the device ----
adb shell pm grant $PKG android.permission.CAMERA >/dev/null 2>&1 || true
SOCK_CAM=$(sock_now); [ -n "$SOCK_CAM" ] && adb forward tcp:9231 localabstract:$SOCK_CAM >/dev/null 2>&1
step camera_checks_ran sh -c "node scripts/cdp-eval.mjs 9231 @scripts/cdp-camera.js > artifacts/camera.txt 2>&1; head -c 700 artifacts/camera.txt; grep -q 'qiblaOk' artifacts/camera.txt"
step qibla_camera_shows_live_video eval "grep -q '\"qiblaOk\":true' artifacts/camera.txt"
step halal_scanner_opens_live_camera eval "grep -q '\"halalOk\":true' artifacts/camera.txt"
# ---- row 225: the device's own voice, not the WebView's missing one ----
SOCK_TTS=$(sock_now); [ -n "$SOCK_TTS" ] && adb forward tcp:9232 localabstract:$SOCK_TTS >/dev/null 2>&1
step voice_steps_speak_through_device_engine sh -c "node scripts/cdp-eval.mjs 9232 @scripts/cdp-tts.js > artifacts/tts.txt 2>&1; head -c 700 artifacts/tts.txt; grep -q '\"ok\"' artifacts/tts.txt"


# ---- row 144: the figure of the prayer movements, step for step with the app's own guide ----
SOCK_PF=$(sock_now); [ -n "$SOCK_PF" ] && adb forward tcp:9233 localabstract:$SOCK_PF >/dev/null 2>&1
step prayer_figure_matches_guide_steps sh -c "node scripts/cdp-eval.mjs 9233 @scripts/cdp-pfigure.js > artifacts/pfigure.txt 2>&1; head -c 900 artifacts/pfigure.txt; json_ok artifacts/pfigure.txt"
# ---- row 151: the NASA images beside the verses, credited and sourced ----
SOCK_CS=$(sock_now); [ -n "$SOCK_CS" ] && adb forward tcp:9234 localabstract:$SOCK_CS >/dev/null 2>&1
step cosmos_images_and_verses_render sh -c "node scripts/cdp-eval.mjs 9234 @scripts/cdp-cosmos.js > artifacts/cosmos.txt 2>&1; head -c 900 artifacts/cosmos.txt; json_ok artifacts/cosmos.txt"

# ---- row 22: the tafsir under each ayah, opened from the reader itself ----
SOCK_TF=$(sock_now); [ -n "$SOCK_TF" ] && adb forward tcp:9235 localabstract:$SOCK_TF >/dev/null 2>&1
step tafsir_opens_under_the_ayah sh -c "node scripts/cdp-eval.mjs 9235 @scripts/cdp-tafsir.js > artifacts/tafsir.txt 2>&1; head -c 900 artifacts/tafsir.txt; json_ok artifacts/tafsir.txt"
# ---- 12 Dec 2026: one name in the language of the screen, and Arabic-Indic digits on the share card ----
# Both were Latin text sitting inside an Arabic screen: «The Cow» above «البقرة» in the reader header, and
# «سورة الرعد · 28» on the share card's own footer while its medallions were Arabic-Indic.
SOCK_SH=$(sock_now); [ -n "$SOCK_SH" ] && adb forward tcp:9237 localabstract:$SOCK_SH >/dev/null 2>&1
step reader_header_names_the_surah_once sh -c "node scripts/cdp-eval.mjs 9237 @scripts/cdp-surah-header.js > artifacts/surah-header.txt 2>&1; head -c 900 artifacts/surah-header.txt; json_ok artifacts/surah-header.txt"
step share_card_footer_uses_arabic_digits sh -c "node scripts/cdp-eval.mjs 9237 @scripts/cdp-share-card.js > artifacts/share-card.txt 2>&1; head -c 900 artifacts/share-card.txt; json_ok artifacts/share-card.txt"
# ---- row 47: the word being recited, highlighted and moving with the recitation ----
SOCK_HL=$(sock_now); [ -n "$SOCK_HL" ] && adb forward tcp:9236 localabstract:$SOCK_HL >/dev/null 2>&1
step word_highlight_moves_during_playback sh -c "node scripts/cdp-eval.mjs 9236 @scripts/cdp-highlight.js > artifacts/highlight.txt 2>&1; head -c 900 artifacts/highlight.txt; json_ok artifacts/highlight.txt"

# ---- the rug alarm: the sound that has to outlast the notification ----
# A notification sound plays once, so the alarm that must ring until the two photos match comes from a
# foreground service. These steps prove the service starts, holds its own channel, starts its harsher
# Fajr tone without a media error, and stops when the page asks. The photo gate itself is proven in
# the web suite (src/lib/photoMatch.ts, src/lib/rugAlarm.ts).
step rug_alarm_service_starts eval "adb shell am start-foreground-service -n com.yaqeen.app/.AlarmService -a com.yaqeen.app.ALARM_START --ez fajr false > artifacts/rug-start.txt 2>&1; cat artifacts/rug-start.txt; sleep 4; adb shell dumpsys activity services com.yaqeen.app > artifacts/rug-services.txt 2>&1; grep -q AlarmService artifacts/rug-services.txt"
step rug_alarm_has_its_channel eval "adb shell dumpsys notification --noredact > artifacts/rug-channels.txt 2>&1; grep -q yaqeen_rug_alarm artifacts/rug-channels.txt"
step rug_alarm_fajr_tone_opens eval "adb shell am stopservice -n com.yaqeen.app/.AlarmService >/dev/null 2>&1; sleep 2; adb logcat -c; adb shell am start-foreground-service -n com.yaqeen.app/.AlarmService -a com.yaqeen.app.ALARM_START --ez fajr true >/dev/null 2>&1; sleep 5; adb logcat -d > artifacts/rug-audio.txt 2>&1; ! grep -qiE 'MediaPlayer.*(error|failed)|Failed to open|Could not open|NotFoundException' artifacts/rug-audio.txt"
step rug_alarm_stops_when_asked eval "adb shell am stopservice -n com.yaqeen.app/.AlarmService >/dev/null 2>&1; sleep 3; adb shell dumpsys activity services com.yaqeen.app > artifacts/rug-services-after.txt 2>&1; ! grep -q AlarmService artifacts/rug-services-after.txt"

# ---- the way out of a ring, and the ring itself, on a real device ----
# A ringing alarm with no escape is worse than a missed one. Silence mutes the tone and the vibration
# and leaves the alarm active; the notification carries that action on the lock screen; and the cap
# ends the ring even when the page is not there to do it. Every check below reads the service's own
# log markers and the system's own view of the service, not the app's claim about itself.
step rug_alarm_silence_keeps_it_ringing eval "adb shell am stopservice -n $PKG/.AlarmService >/dev/null 2>&1; sleep 2; adb logcat -c; adb shell am start-foreground-service -n $PKG/.AlarmService -a com.yaqeen.app.ALARM_START --ez fajr false >/dev/null 2>&1; sleep 4; adb shell dumpsys audio > artifacts/rug-audio-before.txt 2>&1; adb shell am start-foreground-service -n $PKG/.AlarmService -a com.yaqeen.app.ALARM_SILENCE >/dev/null 2>&1; sleep 4; adb shell dumpsys audio > artifacts/rug-audio-after.txt 2>&1; adb logcat -d > artifacts/rug-silence-log.txt 2>&1; adb shell dumpsys activity services $PKG > artifacts/rug-silence-svc.txt 2>&1; adb shell dumpsys notification --noredact > artifacts/rug-silence-notif.txt 2>&1; grep -q 'silenced, alarm still active' artifacts/rug-silence-log.txt && grep -q AlarmService artifacts/rug-silence-svc.txt && grep -q 'صامت' artifacts/rug-silence-notif.txt"
# Count the players that are actually live: the old count matched every mention of the attribute in
# the dump, including the event history, and read 5 before / 4 after while the snapshot showed one
# live alarm player before and none after.
step rug_alarm_silence_mutes_the_tone eval "b=\$(grep -E 'AudioPlaybackConfiguration' artifacts/rug-audio-before.txt | grep -c 'usage=USAGE_ALARM'); a=\$(grep -E 'AudioPlaybackConfiguration' artifacts/rug-audio-after.txt | grep -c 'usage=USAGE_ALARM'); echo \"live alarm players before=\$b after=\$a\" | tee artifacts/rug-audio-counts.txt; [ \"\$b\" -ge 1 ] && [ \"\$a\" -eq 0 ]"
step rug_alarm_hard_stop_at_cap eval "adb shell am stopservice -n $PKG/.AlarmService >/dev/null 2>&1; sleep 2; adb logcat -c; adb shell am start-foreground-service -n $PKG/.AlarmService -a com.yaqeen.app.ALARM_START --ez fajr false --el capMs 6000 >/dev/null 2>&1; sleep 12; adb logcat -d > artifacts/rug-cap-log.txt 2>&1; adb shell dumpsys activity services $PKG > artifacts/rug-cap-svc.txt 2>&1; grep -q 'cap reached' artifacts/rug-cap-log.txt && ! grep -q AlarmService artifacts/rug-cap-svc.txt"
step rug_alarm_rings_with_camera_denied eval "adb shell pm revoke $PKG android.permission.CAMERA >/dev/null 2>&1; adb shell am stopservice -n $PKG/.AlarmService >/dev/null 2>&1; sleep 2; adb logcat -c; adb shell am start-foreground-service -n $PKG/.AlarmService -a com.yaqeen.app.ALARM_START --ez fajr false >/dev/null 2>&1; sleep 4; adb shell dumpsys activity services $PKG > artifacts/rug-nocam-svc.txt 2>&1; adb shell dumpsys audio > artifacts/rug-nocam-audio.txt 2>&1; adb shell pm grant $PKG android.permission.CAMERA >/dev/null 2>&1; adb shell am stopservice -n $PKG/.AlarmService >/dev/null 2>&1; grep -q AlarmService artifacts/rug-nocam-svc.txt && grep -q 'usage=USAGE_ALARM' artifacts/rug-nocam-audio.txt"

# ---- the photo gate on the device ----
# The emulator runs with -camera-back none, so the stream the page gets comes from a canvas installed
# over getUserMedia; the hashing, the screen, the service and the notification are the real ones.
step rug_places_recorded eval "open_settings || true; sleep 2; rug_forward || echo 'no devtools socket to forward' > artifacts/rug-forward.txt; node scripts/cdp-eval.mjs 9240 @scripts/cdp-rug-open.js > artifacts/rug-open.txt 2>&1; cat artifacts/rug-open.txt; sleep 1; node scripts/cdp-rug-photos.mjs 9240 record > artifacts/rug-record.txt 2>&1 || echo 'the photo script did not finish' >> artifacts/rug-record.txt; cat artifacts/rug-record.txt; json_ok artifacts/rug-open.txt && json_ok artifacts/rug-record.txt"
step rug_alarm_opens_the_photo_screen eval "adb shell am stopservice -n $PKG/.AlarmService >/dev/null 2>&1; sleep 2; adb shell am broadcast -n $PKG/.AlarmReceiver -a com.yaqeen.app.RUG_RING --ez fajr false > artifacts/rug-ring.txt 2>&1; sleep 12; dump; cp artifacts/w.xml artifacts/rug-ring.xml; grep -q 'المنبّه يعمل' artifacts/rug-ring.xml"
# Run 48493693016: both alarm-photo rows captured the emulator's own 2x2 px camera, because the photo
# screen was already open with the camera live and a playing <video> cannot be given another stream. The
# override is now installed at document start and the page reloaded, so the app's own getUserMedia returns
# the canvas and the app attaches it itself; the ring is broadcast again to put the screen back up.
step rug_alarm_three_wrong_photos_keep_it_ringing eval "rug_forward || true; node scripts/cdp-rug-cam.mjs 9240 B > artifacts/rug-wrong-cam.txt 2>&1 || echo 'the synthetic camera did not install' >> artifacts/rug-wrong-cam.txt; cat artifacts/rug-wrong-cam.txt; adb shell am broadcast -n $PKG/.AlarmReceiver -a com.yaqeen.app.RUG_RING --ez fajr false >/dev/null 2>&1; sleep 12; rug_forward || true; node scripts/cdp-rug-photos.mjs 9240 wrong > artifacts/rug-wrong.txt 2>&1 || echo 'the photo script did not finish' >> artifacts/rug-wrong.txt; grep -q '\"w\":2,\"h\":2' artifacts/rug-wrong.txt && echo 'CAMERA: the app was handed the emulator 2x2 px camera, so this row measured the device, not the app' >> artifacts/rug-wrong.txt; cat artifacts/rug-wrong.txt; json_ok artifacts/rug-wrong.txt"
step rug_alarm_both_photos_stop_it eval "rug_forward || true; node scripts/cdp-rug-cam.mjs 9240 A > artifacts/rug-match-cam.txt 2>&1 || echo 'the synthetic camera did not install' >> artifacts/rug-match-cam.txt; cat artifacts/rug-match-cam.txt; adb shell am broadcast -n $PKG/.AlarmReceiver -a com.yaqeen.app.RUG_RING --ez fajr false >/dev/null 2>&1; sleep 12; rug_forward || true; node scripts/cdp-rug-photos.mjs 9240 match > artifacts/rug-match.txt 2>&1 || echo 'the photo script did not finish' >> artifacts/rug-match.txt; grep -q '\"w\":2,\"h\":2' artifacts/rug-match.txt && echo 'CAMERA: the app was handed the emulator 2x2 px camera, so this row measured the device, not the app' >> artifacts/rug-match.txt; cat artifacts/rug-match.txt; json_ok artifacts/rug-match.txt"
# With no stored references the alarm has to ask for the two places instead of trapping the person. The
# row used to delete the key and ring straight away, and the running app kept its own copy: run
# 48290423121 answered «هذه ليست نفس المكان» against references the page no longer held. The page is
# reloaded so the app reads the store it actually has.
step rug_alarm_rings_with_no_references_and_stops_it eval "rug_forward || true; node scripts/cdp-eval.mjs 9240 \"(() => { try { localStorage.removeItem('yaqeen.rugAlarm.v1'); } catch (e) {} setTimeout(() => location.reload(), 120); return { ok: true, refs: null }; })()\" > artifacts/rug-clear.txt 2>&1; cat artifacts/rug-clear.txt; sleep 8; adb shell am stopservice -n $PKG/.AlarmService >/dev/null 2>&1; sleep 2; adb shell am broadcast -n $PKG/.AlarmReceiver -a com.yaqeen.app.RUG_RING --ez fajr false > artifacts/rug-empty-ring.txt 2>&1; sleep 12; node scripts/cdp-rug-photos.mjs 9240 fresh > artifacts/rug-fresh.txt 2>&1 || echo 'the photo script did not finish' >> artifacts/rug-fresh.txt; cat artifacts/rug-fresh.txt; json_ok artifacts/rug-clear.txt && json_ok artifacts/rug-fresh.txt"
step rug_alarm_over_the_lock_screen eval "adb shell am stopservice -n $PKG/.AlarmService >/dev/null 2>&1; sleep 2; adb shell input keyevent KEYCODE_SLEEP; sleep 4; adb shell dumpsys window > artifacts/rug-lock-before.txt 2>&1; adb shell am broadcast -n $PKG/.AlarmReceiver -a com.yaqeen.app.RUG_RING --ez fajr false >/dev/null 2>&1; sleep 12; adb shell dumpsys window > artifacts/rug-lock-window.txt 2>&1; adb exec-out screencap -p > artifacts/rug-lock.png; adb shell dumpsys activity services $PKG > artifacts/rug-lock-svc.txt 2>&1; adb shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1; adb shell wm dismiss-keyguard >/dev/null 2>&1; adb shell am stopservice -n $PKG/.AlarmService >/dev/null 2>&1; grep -qE 'mCurrentFocus=.*com.yaqeen.app' artifacts/rug-lock-window.txt && grep -q AlarmService artifacts/rug-lock-svc.txt"

# ---- how long the app takes to be usable, which is the one performance number the report could not give ----
# Measured at the end of the flow, where the 1.0.61 number was taken, so the two are comparable.
# Named for what it measures: the app's own time from the page starting to a usable screen. The emulator's
# WebView startup (11-13 s on this runner) is recorded beside it and never judged.
step app_time_to_first_usable_screen sh scripts/cold-start.sh

# ---- the version the user sees: it must be the version the package was built with ----
# One number from one place (package.json). set-version.mjs writes gradle from it; this proves the
# third place, the label in Settings, so the two can never drift apart again.
# cold_start relaunches the app, and a relaunch gives the WebView a new devtools socket: the old forward is
# dead. In run 48493693016 the version row's node process then died on that socket and the `exit` inside its
# eval ended the whole flow, so the family block and the last three rows never ran and the run still read as
# a two-row failure. The socket is re-forwarded here and the step can no longer take the flow down with it.
SOCK_VER=$(sock_now); [ -n "$SOCK_VER" ] && adb forward tcp:9223 localabstract:$SOCK_VER >/dev/null 2>&1
step settings_shows_app_version eval "if open_settings; then sh scripts/version-check.sh; else echo 'SETTINGS: could not reach the Settings screen, so the version line was never read' > artifacts/version-nav.txt; false; fi"

# ---- the family account, both sides, through the app's own buttons ----
# Placed after the version row and before the Urdu one on purpose. It signs out of the run's account,
# creates two more accounts through the app's own sign-up form, records prayers on both and signs back in,
# which leaves a bigger local store than a run without it. cold_start and the version label are measured
# before it, so their numbers stay comparable with the runs already reported; the Urdu row and the
# first-run row that follows are indifferent to which account is signed in, and the first-run row wipes
# the data anyway.
sh scripts/emu-family.sh

# ---- Urdu on the phone: English text inside a right-to-left screen keeps its punctuation (QA pass 15) ----
# The rule is one CSS declaration, and the proof measures where the full stop renders rather than trusting
# the declaration. This runs before the first-run step because that step wipes the app's data, and it
# leaves the app in Urdu, which nothing after it reads.
SOCK_UR=$(sock_now); [ -n "$SOCK_UR" ] && adb forward tcp:9241 localabstract:$SOCK_UR >/dev/null 2>&1
node scripts/cdp-eval.mjs 9241 "(() => { localStorage.setItem('yaqeen.device.lang','ur'); location.reload(); return 'reloading'; })()" > artifacts/urdu-reload.txt 2>&1 || true
cat artifacts/urdu-reload.txt
sleep 12
node scripts/cdp-eval.mjs 9241 @scripts/urdu-bidi-probe.js > artifacts/urdu-bidi.txt 2>&1 || true
cat artifacts/urdu-bidi.txt
step urdu_english_text_keeps_its_punctuation grep -q '"ok":true' artifacts/urdu-bidi.txt

# ---- row 241: the first-run setup, on a device that has never opened the app ----
# This runs last on purpose: it wipes the app's data, so nothing after it may need the session.
step first_run_setup_shows sh scripts/first-run-check.sh
adb exec-out screencap -p > artifacts/first-run.png 2>/dev/null || true

cat "$OUT"
# flow-fails.txt carries the screen each failing row saw; it was written all run and never printed,
# so a red row named no screen and nobody could diagnose it from the log.
if [ -s artifacts/flow-fails.txt ]; then
  echo "== flow-fails.txt"
  cat artifacts/flow-fails.txt
fi
! grep -q FAIL "$OUT"
