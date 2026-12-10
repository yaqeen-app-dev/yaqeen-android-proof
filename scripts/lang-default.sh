#!/bin/sh
# The app opens in the phone's own language (24de9f2: deviceLang() ?? browserLang() ?? Arabic).
# The two emulator jobs run on a phone set to Arabic; this one leaves the phone in its default English
# and checks the other direction on the same APK, so "opens in the phone's language" is proven both
# ways instead of assumed from the Arabic side. Run 48056193342 is why it exists: the release APK went
# on an en-US phone, opened on the English welcome screen, and the Arabic-only tour reported 96 FAILs
# that were all one fact.
set -u
mkdir -p artifacts
OUT=artifacts/lang.txt; : > "$OUT"
ADB_BIN=$(command -v adb)
adb() { timeout 60 "$ADB_BIN" "$@"; }
PKG=com.yaqeen.app
APK=${EMU_APK:-app-release.apk}
dump() { for _i in 1 2 3; do rm -f artifacts/w.xml; adb shell uiautomator dump /sdcard/w.xml >/dev/null 2>&1; adb pull /sdcard/w.xml artifacts/w.xml >/dev/null 2>&1 && [ -s artifacts/w.xml ] && return 0; sleep 2; done; : > artifacts/w.xml; }
has_text() { dump; grep -q "$1" artifacts/w.xml; }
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
step() { # name, command...
  _n=$1; shift
  if "$@"; then echo "PASS $_n" >> "$OUT"; else
    echo "FAIL $_n" >> "$OUT"
    dump
    { echo "== FAIL $_n"; grep -o 'text="[^"]*"' artifacts/w.xml | head -80; } >> artifacts/lang-fails.txt 2>/dev/null
  fi
  adb exec-out screencap -p > "artifacts/lang-$_n.png"
}
# The WebView's own text, so the check reads what a person reads, not the accessibility tree.
# cdp-eval clears the welcome carousel before it runs an expression, by clicking Skip/Next, unless
# CDP_KEEP_INTRO=1. That click is what set onboarded=true on every earlier run of this job: the flags
# read dismissed the welcome screen and then reported the app had skipped it. Run 48382764198's artifact
# proves it: the store was empty before launch (no leveldb on disk), the app was on the home screen in
# English, and onboarded was true with defaultSettings plus firstUse - the shape a Skip click leaves.
# Every read in this script therefore keeps the intro, and this row is the one that dismisses it.
cdp_text() {
  P=$(adb shell pidof $PKG | tr -d '\r')
  S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
  [ -n "$S" ] || return 1
  adb forward tcp:9224 localabstract:$S >/dev/null 2>&1 || return 1
  # Quran text is Arabic in every language, so it is not "untranslated chrome": the verse of the day is
  # marked data-quran and left out of the text this check judges (run 48084740767 failed on the verse).
  # Reading the page text needs no test seam, so it must not ask for one: cdp-eval exits with "test seam
  # did not appear" when it cannot install ?tour=1, and that line landed in lang-text.txt where the check
  # then looked for English words in it. Run 48140271184's language-default job failed for exactly that.
  CDP_NO_SEAM=1 CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs 9224 "(() => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const n = w.currentNode; if (n.parentElement && n.parentElement.closest('[data-quran]')) continue; out.push(n.textContent); } return out.join('\n').slice(0, 4000); })()" > artifacts/lang-text.txt 2>&1
}

# A row named "fresh install" has to own that starting state. install -r over an app that is already
# there keeps its data, and pm clear's output was thrown away, so a run where the phone arrived
# already onboarded looked exactly like an app that skips its own welcome screen. Uninstall, install,
# and keep every line of output. Run 48290423121: the row failed on the home screen with no record of
# what state the phone was in, which is the one thing that decides whose fault it is.
# Run 48326689837: the uninstall came back DELETE_FAILED_INTERNAL_ERROR, the install over the surviving
# app kept its data, and the pm clear that followed ran against a process that was still alive and wrote
# its in-memory settings back over the wiped store. The row then read onboarded=true and blamed the app
# for skipping a welcome screen it never had a chance to show. Stop the app first, and say in the
# artifact when the removal failed instead of letting it pass silently.
adb shell am force-stop $PKG >/dev/null 2>&1
sleep 2
adb uninstall $PKG > artifacts/uninstall.txt 2>&1 || true
cat artifacts/uninstall.txt
if grep -qi failure artifacts/uninstall.txt; then
  adb shell am force-stop $PKG >/dev/null 2>&1
  sleep 2
  adb uninstall $PKG > artifacts/uninstall-retry.txt 2>&1 || true
  cat artifacts/uninstall-retry.txt
  echo "UNINSTALL: the app could not be removed, so the install below keeps its data; the pm clear is what makes this a fresh start" >> artifacts/uninstall.txt
fi
# The uninstall keeps coming back DELETE_FAILED_INTERNAL_ERROR on this image, and pm clear has left the
# WebView store behind often enough that the row could not tell an app that skips its welcome from a phone
# that was already past it. Take the app's data directory away as root before installing, and record it.
{ adb root 2>&1; sleep 3; adb shell rm -rf "/data/data/$PKG" 2>&1; adb shell ls "/data/data/$PKG" 2>&1; echo "-- any yaqeen dir left:"; adb shell ls -d /data/data/*yaqeen* 2>&1; } > artifacts/root-wipe.txt 2>&1 || true
cat artifacts/root-wipe.txt
adb install "$APK" > artifacts/install.txt 2>&1 || true
cat artifacts/install.txt
# The phone's language is the input to the whole check, so record it before touching the app.
{ echo "persist.sys.locale=$(adb shell getprop persist.sys.locale | tr -d '\r')"; echo "ro.product.locale=$(adb shell getprop ro.product.locale | tr -d '\r')"; } > artifacts/phone-locale.txt 2>&1
cat artifacts/phone-locale.txt
adb shell am force-stop $PKG >/dev/null 2>&1
sleep 1
adb shell pm clear $PKG > artifacts/pmclear.txt 2>&1 || true
cat artifacts/pmclear.txt
# Own the starting state before the app can touch it. Every earlier version of this row judged the
# store only AFTER the app had been running, so a flag that read true could mean the app wrote it or
# that the wipe never happened, and the row had no way to tell. Run 48375316312 read onboarded=true
# 14 s after launch and called the store "survived" on that alone. Read the WebView's own leveldb on
# the filesystem first: files there before launch mean the wipe failed; none mean the store was empty
# and anything the app reports afterwards it wrote itself.
STORE_FRESH=0
LDB="/data/data/$PKG/app_webview/Default/Local Storage/leveldb"
{
  echo "-- data dir after pm clear:"
  adb shell ls -la "/data/data/$PKG" 2>&1 | head -20
  echo "-- webview local storage before launch:"
  adb shell "ls -la '$LDB' 2>&1 | head -10"
  echo "-- data files before launch:"
  adb shell "ls '$LDB' 2>/dev/null | grep -E '[.](log|ldb)$' | head -5"
  echo "-- onboarded in those files before launch:"
  adb shell "grep -ac onboarded '$LDB'/*.log 2>/dev/null | head -5"
} > artifacts/store-before-launch.txt 2>&1 || true
if adb shell "ls '$LDB' 2>/dev/null | grep -qE '[.](log|ldb)$'"; then
  echo "STORE HAD FILES BEFORE LAUNCH: the wipe left a webview store behind" >> artifacts/store-before-launch.txt
else
  STORE_FRESH=1
  echo "STORE WAS EMPTY BEFORE LAUNCH" >> artifacts/store-before-launch.txt
fi
cat artifacts/store-before-launch.txt
adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1
sleep 14
# What the app believes about its own first run, in the app's own store: a red row now says whether
# the app skipped the welcome or the phone was already past it. The debug socket has to be forwarded
# here, because the first screen_text call is the one that used to do it and this read comes first.
flags() {
  P=$(adb shell pidof $PKG | tr -d '\r')
  S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
  [ -n "$S" ] || { echo "no webview debug socket"; return 1; }
  adb forward tcp:9224 localabstract:$S >/dev/null 2>&1 || return 1
  CDP_NO_SEAM=1 CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs 9224 "(() => { const o = {}; const s = localStorage.getItem('yaqeen.settings.v1'); o.settings_onboarded = s ? JSON.parse(s).onboarded : 'no-store'; o.device_onboarded = localStorage.getItem('yaqeen.device.onboarded'); o.settings_head = s ? s.slice(0, 300) : null; return JSON.stringify(o); })()" > artifacts/lang-flags.txt 2>&1 || true
  cat artifacts/lang-flags.txt
  # cdp-eval prints the value JSON-encoded, so the file holds \"settings_onboarded\":true with the quotes
  # escaped. The old pattern looked for bare quotes and never matched, so the guard that says "this run
  # cannot judge a fresh install" stayed silent on 1.0.50's run 48357586145 while the flag read true -
  # the row then judged a fresh install it had not established, and the wipe branch below never ran.
  # Which store the flag was read from. If the key carries an account scope the app is signed in and the
  # value came from the account, not from this install; an unscoped key means the app itself wrote it.
  CDP_NO_SEAM=1 CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs 9224 "JSON.stringify(Object.keys(localStorage).filter((k) => k.indexOf('yaqeen') === 0))" > artifacts/lang-keys.txt 2>&1 || true
  cat artifacts/lang-keys.txt
  # Two very different facts used to produce the same line. With the pre-launch read in hand they are
  # separable: an empty store plus onboarded=true afterwards is the app skipping its own welcome screen,
  # and a store that already had data is a phone the row cannot judge.
  if grep -qE 'onboarded.{0,6}true' artifacts/lang-flags.txt; then
    if [ "$STORE_FRESH" = 1 ]; then
      echo "THE APP WROTE onboarded=true ITSELF: the store was empty before launch and the app reported onboarded=true after it, so the app skipped its own welcome screen" >> artifacts/lang-flags.txt
    else
      echo "STORE SURVIVED THE WIPE: the app reports onboarded=true before any screen was tapped, so this run cannot judge a fresh install" >> artifacts/lang-flags.txt
    fi
  fi
}
flags || true
cp -f artifacts/lang-flags.txt artifacts/lang-flags-after.txt 2>/dev/null || true

# pm clear can report Success and the WebView store still come back. Run 48337829122: the uninstall failed
# twice, the install over the surviving app kept its data, and the flags read onboarded=true before any
# screen was tapped, so the row below judged the language of a phone it had not reset. A row named "fresh
# install" cannot own its starting state that way. When the store survives, empty it through the app
# itself and record that this is what the fresh start rests on.
if grep -q 'STORE SURVIVED THE WIPE' artifacts/lang-flags.txt 2>/dev/null; then
  P=$(adb shell pidof $PKG | tr -d '\r')
  S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
  if [ -n "$S" ]; then
    adb forward tcp:9224 localabstract:$S >/dev/null 2>&1 || true
    CDP_NO_SEAM=1 CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs 9224 "(() => { localStorage.clear(); sessionStorage.clear(); location.reload(); return 'cleared'; })()" > artifacts/lang-wipe.txt 2>&1 || true
    cat artifacts/lang-wipe.txt
    sleep 12
    flags > artifacts/lang-flags-after.txt 2>&1 || true
    cat artifacts/lang-flags-after.txt
  else
    echo "WIPE: the store survived and there was no debug socket to empty it through" > artifacts/lang-wipe.txt
    cat artifacts/lang-wipe.txt
  fi
fi

# A fresh install paints several seconds after the process starts, and the emulator sometimes throws a
# "Pixel Launcher isn't responding" dialog over it while it settles. Run 48076254190 judged a single
# dump taken in that window: it reported the English check failed while the WebView text captured by the
# very next check was the English welcome screen. Wait for paint, clear the dialog, and judge the text a
# person reads (the WebView's own), falling back to the accessibility tree only if CDP is unavailable.
wait_for_paint() {
  for _i in 1 2 3 4 5 6 7 8 9 10 11 12; do
    dump
    if grep -q "isn.t responding" artifacts/w.xml 2>/dev/null; then
      tap_text 'Wait' >/dev/null 2>&1 || adb shell input keyevent KEYCODE_BACK
      sleep 4
    fi
    grep -q 'text="[^"]' artifacts/w.xml 2>/dev/null && return 0
    sleep 4
  done
  return 1
}
screen_text() { # what a person reads, from the WebView itself when its debug socket is up
  rm -f artifacts/lang-text.txt
  cdp_text >/dev/null 2>&1 || true
  if [ -s artifacts/lang-text.txt ] && grep -q . artifacts/lang-text.txt; then cat artifacts/lang-text.txt
  else dump; grep -o 'text="[^"]*"' artifacts/w.xml; fi
}
# A fresh install on an English phone: the first screen is English.
# Three Arabic letters in a row means a word a person reads (the logo is the single letter ي). Node runs
# the test because `grep -P '[\x{0600}-\x{06FF}]'` depends on the runner's PCRE build and locale: run
# 48181401357 failed this step on a file that held nothing but English ("Welcome to Yaqeen ... Next Skip").
no_arabic_word() {
  node -e '
    const t = require("fs").readFileSync(process.argv[1], "utf8");
    const m = t.match(/[\u0600-\u06FF]{3,}/);
    if (m) { console.error("arabic word on the screen: " + m[0]); process.exit(1); }
  ' "$1"
}

# A row named "fresh install" has to own a fresh install. Run 48352027789 (1.0.49) failed here while the
# app's own store already said onboarded=true before any screen was tapped: the phone was past the welcome
# screen, so the row was judging the language of a phone it had not reset and blaming the app for a screen
# it never had a chance to show. When the wipe cannot be trusted, say UNPROVEN, loudly, and do not call it
# an app defect. When the store really was empty, the row still has to see the welcome screen or fail.
fresh_lang_check() {
  # The app's own doing, on a store this row watched being empty: a welcome screen that never showed.
  if grep -q 'THE APP WROTE onboarded=true ITSELF' artifacts/lang-flags-after.txt 2>/dev/null; then
    echo "the store was empty before launch and the app reported onboarded=true after it, so the app skipped its own welcome screen"
    echo "APP SKIPPED THE WELCOME: store empty before launch, onboarded=true after launch" >> artifacts/lang-fails.txt
    return 1
  fi
  if grep -q 'STORE SURVIVED THE WIPE' artifacts/lang-flags-after.txt 2>/dev/null; then
    echo "UNPROVEN fresh_install_opens_in_english_on_an_english_phone: the app store survived every wipe on this phone (uninstall failed, pm clear and the in-app wipe left onboarded=true), so this run cannot judge a fresh install" >> "$OUT"
    echo "UNPROVEN fresh_install_opens_in_english_on_an_english_phone :: store survived" >> artifacts/lang-unproven.txt
    return 0
  fi
  for _i in 1 2 3 4 5 6 7 8 9 10; do screen_text > artifacts/lang-screen.txt; grep -q "Welcome to Yaqeen" artifacts/lang-screen.txt && break; wait_for_paint; sleep 4; done
  head -c 400 artifacts/lang-screen.txt
  grep -q "Welcome to Yaqeen" artifacts/lang-screen.txt && no_arabic_word artifacts/lang-screen.txt
}
step fresh_install_opens_in_english_on_an_english_phone fresh_lang_check
# Run 48561155706 failed the next row with the phone's launcher in the dump and nothing in the artifact
# to say whether the app had crashed or the taps had taken it off screen: the row then failed inside
# cdp_text because there was no WebView socket to read. So record the app's state here, and put it back
# in front once if it is gone. A crash in our own package still fails the row; a row that cannot tell a
# dead app from a dismissed one is worse than no row.
{ echo "== resumed:"; adb shell dumpsys activity activities 2>/dev/null | grep -m2 mResumedActivity; echo "== pid: $(adb shell pidof $PKG | tr -d '\r')"; } > artifacts/lang-app-state.txt 2>&1
adb shell dumpsys activity exit-info $PKG > artifacts/lang-exit-info.txt 2>&1
adb logcat -d > artifacts/lang-logcat.txt 2>&1
if ! adb shell dumpsys activity activities 2>/dev/null | grep -m1 mResumedActivity | grep -q $PKG; then
  echo "-- the app was not in front after the carousel; relaunching once" >> artifacts/lang-app-state.txt
  adb shell monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 8
fi
# Only a crash in our own package counts. Run 48570111155's logcat carried two ANRs from
# com.google.android.apps.nexuslauncher and none from the app, and a package-blind pattern would have
# written "the app crashed" into the artifact for it.
if grep -qE "FATAL EXCEPTION|Fatal signal" artifacts/lang-logcat.txt 2>/dev/null && grep -qE "Process: $PKG|>>> $PKG" artifacts/lang-logcat.txt 2>/dev/null; then
  echo "-- the app crashed while the carousel was being dismissed" >> artifacts/lang-app-state.txt
elif grep -qE "ANR in $PKG" artifacts/lang-logcat.txt 2>/dev/null; then
  echo "-- the app ANR'd while the carousel was being dismissed" >> artifacts/lang-app-state.txt
fi
# Past the carousel, nothing on the screen is Arabic. The app is bilingual, so an Arabic string here
# would mean it fell back to Arabic on an English phone.
for _i in 1 2 3 4 5 6; do has_text 'Skip' || has_text 'Next' || break; tap_text 'Skip' >/dev/null 2>&1 || tap_text 'Next' >/dev/null 2>&1; sleep 3; done
# A word, not a glyph: the app's logo is the single Arabic letter ي by design, so a check on any Arabic
# codepoint failed on the brand mark alone (run 48066710406) while every sentence on the screen was
# English. Three Arabic letters in a row is a word a person reads.
step english_phone_shows_no_arabic_text eval "cdp_text && head -c 400 artifacts/lang-text.txt && no_arabic_word artifacts/lang-text.txt"

echo "== artifacts/lang.txt"; cat "$OUT"
if grep -q '^UNPROVEN' "$OUT" 2>/dev/null; then
  echo "== rows this phone could not judge:"; grep '^UNPROVEN' "$OUT"
fi
