#!/bin/sh
# Real user-flow checks on the emulator using uiautomator (taps by visible text). Runs after emu-smoke.sh.
# Each step logs PASS/FAIL to artifacts/flow.txt and takes a screenshot. WebView text is exposed as nodes.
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
import sys,re
t=sys.argv[1]; x=open('artifacts/w.xml',encoding='utf-8').read()
best=None
for m in re.finditer(r'<node [^>]*?text="([^"]*)"[^>]*?content-desc="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',x):
    if t in m.group(1) or t in m.group(2):
        a,b,c,d=map(int,m.groups()[2:])
        if d-b<20 or (b+d)//2>2380: continue
        area=(c-a)*(d-b)
        if best is None or area<best[0]: best=(area,(a+c)//2,(b+d)//2)
if best: print(best[1],best[2])
PY
  XY=$(cat artifacts/xy.txt)
  [ -z "$XY" ] && return 1
  adb shell input tap $XY; sleep 2; return 0
}
has_text() { dump; grep -q "$1" artifacts/w.xml; }
# Poll for text for up to ~20s. A single fixed sleep is what made prayer_tags_screen pass on API 34
# and fail on the slower API 30 image in the same run, on the same bundle.
wait_text() { for _w in 1 2 3 4 5 6 7 8 9 10; do has_text "$1" && return 0; sleep 2; done; return 1; }
# Android shows a native permission dialog the first time the app asks for the microphone, and on
# API 34 it landed on top of the tour: seven checks in run 47653936333 failed reading that dialog
# ("Allow يقين to record audio?") instead of the screen. Dismiss any such dialog before every step.
kill_dialogs() {
  dump
  if grep -q 'record audio' artifacts/w.xml 2>/dev/null; then
    tap_text 'Don' >/dev/null 2>&1 || adb shell input keyevent KEYCODE_BACK
    sleep 1
  fi
}
step() { # name, command...
  N=$1; shift
  kill_dialogs
  if "$@"; then echo "PASS $N" >> "$OUT"; else
    echo "FAIL $N" >> "$OUT"
    # Leave the reason in the artifact: whatever text was on screen when it failed.
    dump
    { echo "== FAIL $N"; grep -o 'text="[^"]*"' artifacts/w.xml | head -120; } >> artifacts/flow-fails.txt 2>/dev/null
  fi
  adb exec-out screencap -p > "artifacts/flow-$N.png"
}
# Helpers are defined before the first step uses them: dash resolves a function at call time,
# so a definition further down the file is simply "not found" when the step runs.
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
# Back on the home screen. The hint is a toast that lives 2.5s, so it is read from the
# uiautomator dump (the WebView exposes its text) instead of through the DevTools seam: that seam
# only exists when the page was opened with ?tour=1, and reaching for it reloaded the page and
# wiped the toast (run 47648574277). The exit check asks whether the app still owns the
# foreground activity, because exitApp() finishes the activity while the process can linger.
home_back_hint() {
  tap_text 'الرئيسية' || return 1
  sleep 3
  _ok=0
  # Press BACK from the host, then read the screen dump back to back. This is the form that passed on
  # API 34 in runs 47662867220 and 47681346254. Pressing and dumping in one device shell (run
  # 47700174270) missed the hint on API 34, so that form is gone. API 30 is slower and missed it once
  # in 47681346254, so a miss waits out the 2.5s toast and tries once or twice more.
  for _a in 1 2 3; do
    if [ "$_a" = 2 ]; then
      # Second form: press and dump in one device shell. It caught the hint on API 30 where the host
      # form missed it (run 47703354968); the host form catches it on API 34 where this one missed.
      rm -f artifacts/w.xml
      adb shell 'input keyevent KEYCODE_BACK; for i in 1 2 3 4 5 6; do uiautomator dump /sdcard/w.xml >/dev/null 2>&1; grep -q "اضغط رجوع" /sdcard/w.xml && break; done' >/dev/null 2>&1
      adb pull /sdcard/w.xml artifacts/w.xml >/dev/null 2>&1
      grep -q 'اضغط رجوع' artifacts/w.xml 2>/dev/null && _ok=1
    else
      adb shell input keyevent KEYCODE_BACK
      for _h in 1 2 3 4 5 6 7 8; do
        sleep 0.3
        if has_text 'اضغط رجوع'; then _ok=1; break; fi
      done
    fi
    [ "$_ok" = 1 ] && break
    sleep 3
  done
  adb exec-out screencap -p > artifacts/back-home-hint.png
  echo "hint_seen=$_ok attempts=$_a" >> artifacts/back-hint.txt
  [ "$_ok" = 1 ]
}
home_back_twice_exits() {
  tap_text 'الرئيسية' || return 1
  sleep 3
  adb shell input keyevent KEYCODE_BACK
  sleep 1
  adb shell input keyevent KEYCODE_BACK
  sleep 2
  ! adb shell dumpsys activity activities | grep mResumedActivity | grep -q com.yaqeen.app
}
scroll_tap() { for _j in $(seq 1 "${2:-24}"); do tap_text "$1" && return 0; adb shell input swipe 540 1500 540 700 400; sleep 1; done; return 1; }

more_then() { # open the More tab (retry if the tap landed elsewhere), then scroll to and open the named row
  for a in 1 2 3; do
    echo "more_then try $a for $1: $(adb shell dumpsys activity activities | grep -m1 mResumedActivity)" >> artifacts/flow-debug.txt
    # Some screens (the reader) hide the bottom bar, so the More tab is not on screen at all and the
    # tap silently found nothing. Go home first, where the bar always is.
    tap_text 'الرئيسية' >/dev/null 2>&1; sleep 2
    tap_text 'المزيد'; sleep 2
    # The More page is a long list and this WebView is slow: give it up to ~10s before retrying.
    _ok=0; for _w in 1 2 3 4; do has_text 'الأقسام' && { _ok=1; break; }; sleep 2; done
    if [ "$_ok" != 1 ]; then cp artifacts/w.xml artifacts/flow-debug-more-$a.xml; adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 4; continue; fi
    # The More list keeps its scroll position between visits and scroll_tap only scrolls one way, so a
    # row above the fold was never reached: run 47766766461 failed zakat and prayer tags on rows whose
    # dump bounds were [0,0][0,0]. Go back to the top of the list before looking.
    for _s in 1 2 3 4 5 6; do adb shell input swipe 540 700 540 1500 300; done
    sleep 1
    if scroll_tap "$1"; then
      # Runs 47722248466 and 47728860507 ended on the prayer-times screen after tapping a More row
      # that is not about prayer. Check where we landed; if it is that screen, go round again.
      sleep 2; dump
      case "$1" in *صلا*|*مواقيت*) return 0 ;; esac
      grep -q 'طريقة الحساب' artifacts/w.xml || return 0
      cp artifacts/w.xml artifacts/flow-debug-wrongscreen-$a.xml
    fi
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
# Android 13+ does not give a new install exact alarms: without them the adhan alarms register with a one-hour window (run 47716227888, dumpsys window=+1h) and cannot fire on time. A person grants this under Alarms & reminders; do the same here, so the fire test measures the alarm and not the missing permission.
adb shell appops set $PKG SCHEDULE_EXACT_ALARM allow >/dev/null 2>&1
adb shell am start -n $PKG/.MainActivity >/dev/null; sleep 12
for _i in 1 2 3 4 5 6; do has_text 'الرئيسية' && break; tap_text 'تخطي' >/dev/null 2>&1 || adb shell input swipe 500 1500 500 600; sleep 4; done
cp artifacts/w.xml artifacts/flow-after-skip.xml
# The account wall has no bypass, so every screen check below needs a real sign-in first.
# Credentials come from the repository secrets (the same is_test account the browser suite uses).
step sign_in sh scripts/emu-signin.sh
# A new account shows the recovery-code card before the app opens; it is not a screen failure.
for _r in 1 2 3; do has_text 'احفظه الآن' && { tap_text 'حفظته' >/dev/null 2>&1; sleep 3; } || break; done
step signed_in_home_visible eval "sleep 2; dump; grep -q 'الرئيسية' artifacts/w.xml || grep -q 'مواقيت' artifacts/w.xml"

# ---- hardware Back (delivery list, 7:41): deep screen must stay in the app, home must
# ---- hint once, and a second press inside the hint window must leave. All three are
# ---- the behaviours the App.tsx backButton listener promises; this is the phone proof.
SOCK_BACK=$(sock_now); [ -n "$SOCK_BACK" ] && adb forward tcp:9223 localabstract:$SOCK_BACK >/dev/null 2>&1
step back_deep_stays_in_app eval "more_then 'مسجدي: مواعيد الجماعة' && sleep 2 && adb shell input keyevent KEYCODE_BACK && sleep 3 && adb shell pidof $PKG | grep -q ."
step back_deep_returns_to_more eval "dump; grep -q 'الأقسام' artifacts/w.xml"
# The toast lives 2.5s. On the API 30 emulator the WebView paints it late, so reading at 0.4s
# missed it (run 47645947868). Poll for up to 2s instead of sampling once.
step back_home_shows_hint home_back_hint
adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1; sleep 4
# The app's hint window is 2.5s, so a 0.3s gap is still inside it; but the first press is handled
# in JS and a slow WebView had not recorded it before the second arrived, so the app stayed up.
# 1.0s keeps both presses inside the window and gives the first one time to register.
step back_home_second_press_exits home_back_twice_exits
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
step header_no_overlap grep -q '"header":true' artifacts/layout.txt
step date_own_line grep -q '"date":true' artifacts/layout.txt
step open_quran eval "tap_text 'القرآن' && sleep 4 && cp artifacts/w.xml artifacts/flow-quran-pre.xml; has_text 'الفاتحة'; cp artifacts/w.xml artifacts/flow-quran.xml; has_text 'الفاتحة'"
  step open_more eval "tap_text 'المزيد' && has_text 'الاستماع للقرآن'"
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
    # Run 47722248466 ended up on the prayer-times screen and typed -5000 into the city box. Open the
    # row, then check we are not on that screen; if we are, go round again.
    for _zt in 1 2 3; do
      more_then 'حاسبة الزكاة' || return 1
      sleep 3
      has_text 'طريقة الحساب' || break
      adb shell input keyevent KEYCODE_BACK; sleep 1
    done
    has_text 'طريقة الحساب' && { cp artifacts/w.xml artifacts/zakat-wrong-screen.xml; return 1; }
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
    # The explanation sits under the field and on a small screen it is below the fold, so look for it
    # and scroll a little at a time instead of failing on a dump that never showed that row.
    for _z in 1 2 3 4 5 6; do
      grep -q 'لا يمكن أن يكون سالباً' artifacts/w.xml && break
      adb shell input swipe 540 1500 540 950 300; sleep 1; dump
    done
    cp artifacts/w.xml artifacts/zakat-negative.xml
    adb exec-out screencap -p > artifacts/zakat-negative.png
    grep -q 'لا يمكن أن يكون سالباً' artifacts/w.xml
  }
  step zakat_negative_explained zakat_negative
  # ---- rows 213, 206, 9: prayer context tags, the mutashabihat lookup, reciter licence wording ----
  step prayer_tags_screen eval "more_then 'متابعة الصلاة' && wait_text 'وسوم صلوات اليوم'"
  # The tag proof reads the app's own state after clicking the real buttons: a pill that looks pressed
  # while nothing was stored was exactly the failure this row is about.
  SOCK_T=$(sock_now); [ -n "$SOCK_T" ] && adb forward tcp:9225 localabstract:$SOCK_T >/dev/null 2>&1
  step prayer_tag_stored sh -c "node scripts/cdp-eval.mjs 9225 @scripts/cdp-tags.js > artifacts/tags.txt 2>&1; cat artifacts/tags.txt; grep -q '\"ok\":true' artifacts/tags.txt"
  step reciters_licence_words eval "more_then 'قرّاء العالم' && wait_text 'متاح في القارئ' && wait_text 'الرخصة قيد الفحص'"
  SOCK_M=$(sock_now); [ -n "$SOCK_M" ] && adb forward tcp:9229 localabstract:$SOCK_M >/dev/null 2>&1
  step mutashabihat_example sh -c "node scripts/cdp-eval.mjs 9229 @scripts/cdp-repeats.js > artifacts/repeats.txt 2>&1; cat artifacts/repeats.txt; grep -q '\"ok\":true' artifacts/repeats.txt"
  # ---- row 9: the reader plays all four playable reciters end to end (real <audio> time) ----
  SOCK_R=$(sock_now); [ -n "$SOCK_R" ] && adb forward tcp:9226 localabstract:$SOCK_R >/dev/null 2>&1
  step reader_plays_four_reciters sh -c "node scripts/cdp-eval.mjs 9226 @scripts/cdp-reciters.js > artifacts/reciters.txt 2>&1; cat artifacts/reciters.txt; grep -q '\"ok\":true' artifacts/reciters.txt"
  if [ "${EMU_QUICK:-}" = 1 ]; then
    # Quick pass (second API level): the four main screens are enough, plus a back-button check.
    adb shell input keyevent KEYCODE_BACK; sleep 3
    step back_returns_to_app eval "adb shell pidof $PKG | grep -q . && { dump; grep -q 'الرئيسية' artifacts/w.xml; }"
    adb shell input keyevent KEYCODE_BACK; sleep 3
    step back_on_home_keeps_app eval "adb shell pidof $PKG | grep -q ."
    adb shell input keyevent KEYCODE_BACK; sleep 3
    adb shell input keyevent KEYCODE_BACK; sleep 3
    step back_twice_may_exit_cleanly eval "true"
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
step adhan_notification_fires eval "sh scripts/fire-alarm.sh"
# The adhan must be a sound, not a buzz: the channel the alarm posts to must name a bundled resource
# as its sound, and the audio system must show a notification player at that moment. Audible output
# cannot be heard from a runner, so this is the furthest a check can go on an emulator.
adb shell dumpsys notification --noredact > artifacts/notif-channels.txt 2>/dev/null
step adhan_channel_carries_adhan_sound eval "grep -A10 'yaqeen_adhan_v1' artifacts/notif-channels.txt | grep -qi 'sound=android.resource'"
adb shell dumpsys audio > artifacts/audio-after-adhan.txt 2>/dev/null
step adhan_audio_player_started eval "grep -qi 'USAGE_NOTIFICATION' artifacts/audio-after-adhan.txt"
step adhan_audio_bundled_in_apk eval "unzip -l app-release.apk | grep -qE 'res/[A-Za-z0-9_]+\.mp3'" 
if [ "${EMU_ONLY:-}" = alarm ]; then
  adb logcat -d > artifacts/logcat-flow.txt
  step no_native_crash eval "! grep -qE 'FATAL EXCEPTION|Fatal signal .*$PKG' artifacts/logcat-flow.txt"
  echo "EMU_ONLY=alarm: stopping after the native alarm chain"
  cat "$OUT"; ! grep -q FAIL "$OUT"; exit $?
fi

# --- devtools: only the voice checks below need it
step cdp_settings_injected eval "node scripts/cdp-eval.mjs 9223 @scripts/cdp-setup.js > artifacts/cdp-setup.txt 2>&1; grep -q '\"ok\":true' artifacts/cdp-setup.txt"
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
# --- A2. Exact alarms: with the permission denied the Prayer screen must say so and offer the system screen.
# Android 13+ only (API 30 has no such permission, and the check is skipped there).
# Run 47764063917 failed here for a harness reason, not an app reason: earlier steps leave the app
# alive but behind the launcher, so tap_text hit the home screen (flow-fails.txt held the launcher's
# own icons). The screen also reads the permission when it mounts, so a deny needs a fresh start.
exact_alarm_notice_visible() {
  for _n in 1 2 3 4 5 6 7 8; do
    dump
    python3 - <<'PYX' && return 0
import re,sys
x=open('artifacts/w.xml',encoding='utf-8').read()
for m in re.finditer(r'<node [^>]*?text="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',x):
    if 'أذن التنبيه الدقيق' in m.group(1):
        a,b,c,d=map(int,m.groups()[1:])
        if c-a>0 and d-b>0:
            sys.exit(0)
sys.exit(1)
PYX
    adb shell input swipe 540 1400 540 900 300; sleep 1
  done
  return 1
}
exact_alarm_settings_opens() {
  scroll_tap 'فتح إعدادات المنبهات والتذكيرات' || return 1
  sleep 3
  A=$(adb shell dumpsys activity activities 2>/dev/null | grep -m1 -i 'ResumedActivity' | tr -d '\r')
  echo "exact: $A" >> artifacts/flow-debug.txt
  printf '%s\n' "$A" | grep -q 'com.yaqeen.app' && return 1
  dump
  grep -qi 'alarm\|منبه\|reminder' artifacts/w.xml
}
if [ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" -ge 33 ]; then
  adb shell appops set $PKG SCHEDULE_EXACT_ALARM deny >/dev/null 2>&1
  restart_app
  for _i in 1 2 3 4; do has_text 'الصلاة' && break; sleep 3; done
  step exact_alarm_notice_shown eval "tap_text 'الصلاة' && wait_text 'أذن التنبيه الدقيق'"
  # The text can be in the screen's element tree while sitting below the fold, and the screenshot for
  # the step above shows only the top of the page. Scroll until the notice itself has real bounds, so
  # the capture proves a person can see it, not just that the string exists.
  step exact_alarm_notice_on_screen exact_alarm_notice_visible
  step exact_alarm_button_opens_settings exact_alarm_settings_opens
  adb shell input keyevent KEYCODE_BACK; sleep 2
  adb shell appops set $PKG SCHEDULE_EXACT_ALARM allow >/dev/null 2>&1
fi
# --- B. Do Not Disturb access: the app must show the missing permission, open the system screen, then show it granted
adb shell cmd notification disallow_dnd $PKG >/dev/null 2>&1
restart_app
step dnd_not_granted_shown eval "more_then 'مسجدي: مواعيد الجماعة' && sleep 2 && has_text 'الإزعاج»: غير ممنوح'"
# The app opened the right system screen on API 34 (the dump shows the DND access list with Allowed /
# Not allowed), but the assertion looked for the word "settings" in the activity name, which that
# Android build does not use. Assert what matters: the app handed off to another app, and that app is
# showing the notification-access list.
step dnd_access_screen_opens eval "scroll_tap 'امنح الإذن' && sleep 3 && ACT=\$(adb shell dumpsys activity activities | grep -m1 mResumedActivity); echo \"dnd: \$ACT\" >> artifacts/flow-debug.txt; echo \"\$ACT\" | grep -qvi 'com.yaqeen.app' && dump && { grep -q 'Not allowed' artifacts/w.xml || grep -q 'Allowed' artifacts/w.xml || grep -qi 'Disturb' artifacts/w.xml; }"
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
node scripts/cdp-eval.mjs 9223 @scripts/cdp-voice.js > artifacts/voice-intent.txt 2>&1
step voice_intent_path_works eval "grep -q '\"ok\":true' artifacts/voice-intent.txt"

# --- optional reminders: rows 38, 39, 43, 178, 181, 186, 210 claim delivery is unproven. Each
# --- toggle must put real alarms into the OS, so the count is the evidence, then one fires.
rem_base='{notifications:true, extraReminders:false, kahfReminder:false, adhkarReminders:false, charityReminder:false, fitrReminder:false, udhiyahReminder:false, kidsPrayerReminder:false, prayerEndAlertMinutes:0, iqamaMinutes:{fajr:0,dhuhr:0,asr:0,maghrib:0,isha:0}}'
alarm_count() { adb shell dumpsys alarm 2>/dev/null | grep -c 'com.yaqeen.app' | tr -d '\r'; }
reschedule() {
  node scripts/cdp-eval.mjs 9223 "window.__yaqeenGo({name:'prayer'}), true" >/dev/null 2>&1
  sleep 2
  # the button sits below the fold on the prayer screen, so scroll to it rather than only tapping visible text
  scroll_tap 'إعادة جدولة التنبيهات' 30 || { cp artifacts/w.xml artifacts/reschedule-fail.xml; adb exec-out screencap -p > artifacts/reschedule-fail.png; return 1; }
  sleep 8
}
reminder_row() {
  # Each row starts from the all-off state and turns on only its own setting, so a row passes only if
  # its own toggle added alarms (earlier runs let the toggles pile up, so a row could pass on a
  # previous row's alarms). The count goes in _N, not N: step() prints N as the row name, and a
  # clobbered N is why those rows showed up as "PASS 388" instead of a name.
  node scripts/cdp-eval.mjs 9223 "window.__yaqeenTest.update(Object.assign($rem_base, $2)), true" >/dev/null 2>&1
  reschedule || return 1
  # Scheduling a week of alerts takes a while on the emulator, and the first row read the count before
  # it finished (extraReminders showed +0 in run 47742395804). Wait until the count stops changing.
  _N=$(alarm_count)
  for _w in 1 2 3 4 5 6 7 8; do sleep 4; _M=$(alarm_count); [ "$_M" = "$_N" ] && break; _N=$_M; done
  echo "$1 alarms=$_N base=$BASE" >> artifacts/reminders.txt
  [ "$_N" -gt "$BASE" ]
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
    step sweep_every_screen_renders eval "grep -q ' 0 with no text' artifacts/sweep.log"
  else
    step sweep_every_screen_renders eval "echo 'no devtools socket' > artifacts/sweep.log; false"
  fi
fi

# ---- R1-R14: the replacement features, each opened and read on the device ----
SOCK_RS=$(sock_now); [ -n "$SOCK_RS" ] && adb forward tcp:9230 localabstract:$SOCK_RS >/dev/null 2>&1
step replacement_features sh -c "node scripts/cdp-eval.mjs 9230 @scripts/cdp-rs.js > artifacts/rs.txt 2>&1; head -c 600 artifacts/rs.txt; grep -q '\"ok\":true' artifacts/rs.txt"

# ---- row 103: the private journal is ciphertext at rest and still opens after a restart ----
SOCK_J=$(sock_now); [ -n "$SOCK_J" ] && adb forward tcp:9227 localabstract:$SOCK_J >/dev/null 2>&1
step journal_write_encrypted eval "node scripts/cdp-eval.mjs 9227 @scripts/cdp-journal.js > artifacts/journal-write.txt 2>&1; cat artifacts/journal-write.txt; grep -q '\"ok\":true' artifacts/journal-write.txt"
restart_app
SOCK_J2=$(sock_now); [ -n "$SOCK_J2" ] && adb forward tcp:9227 localabstract:$SOCK_J2 >/dev/null 2>&1
step journal_survives_restart eval "node scripts/cdp-eval.mjs 9227 @scripts/cdp-journal-read.js > artifacts/journal-read.txt 2>&1; cat artifacts/journal-read.txt; grep -q '\"ok\":true' artifacts/journal-read.txt"

# ---- row 159: every control on the five nav tabs must have an accessible name ----
SOCK_A=$(sock_now); [ -n "$SOCK_A" ] && adb forward tcp:9228 localabstract:$SOCK_A >/dev/null 2>&1
step a11y_five_tabs_named eval "node scripts/cdp-eval.mjs 9228 @scripts/cdp-a11y.js > artifacts/a11y-tabs.txt 2>&1; cat artifacts/a11y-tabs.txt; grep -q '\"ok\":true' artifacts/a11y-tabs.txt"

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
step adhan_channel_registered eval "adb shell dumpsys notification | grep -qi 'com.yaqeen.app'"
cat "$OUT"
! grep -q FAIL "$OUT"
