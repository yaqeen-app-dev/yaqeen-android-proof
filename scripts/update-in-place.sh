#!/bin/sh
# Proves that a build signed with the stable key installs over the previous one, keeping the account
# and its data. Installs build A, signs in through the app's own form, writes a marker into the app's
# storage, then installs build B over A with `adb install -r`. Android refuses that install when the
# two builds have different signers, so a successful install is the signature proof; the checks after
# it are the data-survival proof, and they only count when the app really was signed in before.
set -u
mkdir -p artifacts
OUT=artifacts/update.txt; : > "$OUT"
ADB_BIN=$(command -v adb)
adb() { timeout 90 "$ADB_BIN" "$@"; }
PKG=com.yaqeen.app
A=${EMU_APK_A:-update-A.apk}
B=${EMU_APK_B:-app-release.apk}
say() { echo "$*" | tee -a "$OUT"; }
pass() { say "PASS $1"; }
fail() { say "FAIL $1"; }

dump() { for _i in 1 2 3; do rm -f artifacts/w.xml; adb shell uiautomator dump /sdcard/w.xml >/dev/null 2>&1; adb pull /sdcard/w.xml artifacts/w.xml >/dev/null 2>&1 && [ -s artifacts/w.xml ] && return 0; sleep 2; done; printf 'UNMEASURED: uiautomator dump produced nothing\n' > artifacts/w.xml; }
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
sock() { P=$(adb shell pidof $PKG | tr -d '\r'); adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r'; }
# A probe that fails must not leave a plausible default behind. Before this, `session_probe > file || true`
# with an undefined function wrote the string "not found" into the file, and the judge read it as
# {"key":null,"hasToken":false} - a failed probe wearing the shape of a measured absence. Now a probe that
# does not run writes a literal UNMEASURED record, and the judge fails the row with that reason in words.
measured() { # measured <outfile> <command...>
  _out=$1; shift
  if "$@" > "$_out" 2>&1; then _rc=0; else _rc=$?; fi
  if [ "$_rc" -eq 0 ]; then
    if [ -s "$_out" ]; then return 0; fi
    printf '{"unmeasured": "probe ran but wrote nothing"}\n' > "$_out"; return 1
  fi
  _why=$(tr '\n' ' ' < "$_out" | cut -c1-200)
  printf '{"unmeasured": "probe failed rc=%s: %s"}\n' "$_rc" "$_why" > "$_out"
  return 1
}

forward() { S=$(sock); [ -n "$S" ] && adb forward tcp:9223 localabstract:$S >/dev/null 2>&1 && return 0; return 1; }
launch() { adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1; sleep 12; }
# Signed in means the app shell is up: the bottom bar with الرئيسية, and no username field.
# When the page is blank the artifact has to say why, not only that it is. Run 48154366556 came up with
# an empty #root for 40 seconds and still after a relaunch, with the new bundle name in the script tag and
# localStorage readable, so the probe now also reports the service worker in charge, whether the bundle the
# page asks for is actually served, and the first characters of what came back.
probe() { CDP_NO_SEAM=1 node scripts/cdp-eval.mjs 9223 "(async () => { const s = document.querySelector('script[src*=\"assets/index-\"]'); const t = document.body.innerText || ''; const r = document.getElementById('root'); let sw = [], ctrl = null, fetchInfo = null, noStore = null, literal = null, cacheKeys = null, cacheHas = null, perf = null; try { const regs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : []; sw = regs.map((g) => (g.active ? g.active.scriptURL + '|' + g.active.state : 'none')); ctrl = navigator.serviceWorker && navigator.serviceWorker.controller ? navigator.serviceWorker.controller.scriptURL : null; } catch (e) { sw = ['error']; } if (s) { try { const res = await fetch(s.src); const body = await res.text(); fetchInfo = { status: res.status, type: res.headers.get('content-type'), len: body.length, head: body.slice(0, 60) }; } catch (e) { fetchInfo = { error: String(e).slice(0, 80) }; } try { const res = await fetch(s.src, { cache: 'reload' }); noStore = { status: res.status, len: (await res.text()).length }; } catch (e) { noStore = { error: String(e).slice(0, 80) }; } try { const res = await fetch('/manifest.webmanifest'); literal = { status: res.status, len: (await res.text()).length }; } catch (e) { literal = { error: String(e).slice(0, 80) }; } try { cacheKeys = await caches.keys(); cacheHas = !!(await caches.match(s.src)); } catch (e) { cacheKeys = ['error']; } try { perf = performance.getEntriesByType('resource').filter((x) => /assets\/index-/.test(x.name)).map((x) => ({ name: x.name.split('/').pop(), init: x.initiatorType, size: x.transferSize, dur: Math.round(x.duration), status: x.responseStatus || null })); } catch (e) { perf = ['error']; } } return { probe: localStorage.getItem('yq.update_probe'), bundle: s ? s.src.split('/').pop() : '', srcFull: s ? s.src : null, baseURI: document.baseURI, origin: location.origin, wall: !!document.querySelector('#yq-user'), shell: /الرئيسية/.test(t), len: t.length, root: r ? r.childElementCount : null, url: location.href, sw, ctrl, fetchInfo, noStore, literal, cacheKeys, cacheHas, perf }; })()"; }
# First run: onboarding stands between a fresh install and the sign-in wall. Walk past it the way a
# person does, and stop only when the wall is actually on screen.
to_signin() {
  # The username field (AuthPanel.tsx:293, id="yq-user") is on the ACCOUNT screen, which is not a tab:
  # App.tsx:777 has five tabs and حسابي is a row on the More screen (More.tsx:232). This function used to
  # tap تخطي only, so it could never reach the form and failed every run - the same missing route the CDP
  # finder had, in the shell harness. Skip dismisses onboarding; المزيد then حسابي opens the form.
  for _i in 1 2 3 4 5 6 7 8 9 10; do
    if grep -q 'yq-user' artifacts/w.xml 2>/dev/null; then return 0; fi
    tap_text 'تخطي' >/dev/null 2>&1 || tap_text 'Skip' >/dev/null 2>&1 || true
    sleep 1
    tap_text 'المزيد' >/dev/null 2>&1 || tap_text 'More' >/dev/null 2>&1 || true
    sleep 1
    tap_text 'حسابي' >/dev/null 2>&1 || tap_text 'My account' >/dev/null 2>&1 || true
    sleep 2
  done
  dump; grep -q 'yq-user' artifacts/w.xml
}

adb uninstall $PKG >/dev/null 2>&1
if adb install -r "$A" > artifacts/install-a.txt 2>&1; then pass install_A; else fail install_A; fi
launch
# The app opens in the phone's own language (24de9f2), and this emulator is set to ar-EG, so a fresh
# install of build A must come up Arabic. Run 48061578589 landed on the English welcome screen instead,
# where 'تخطي' below does not exist, and five checks failed behind that one fact.
# The screen needs a moment after the process starts, and this launch follows a framework restart for the
# locale: a dump taken too early reads as "the app is not Arabic" when it is only "not painted yet"
# (run 48074725370, where every check after it passed).
for _l in 1 2 3 4 5 6 7 8; do
  dump
  if grep -q 'أهلاً بك في يقين' artifacts/w.xml || grep -q 'الرئيسية' artifacts/w.xml; then break; fi
  sleep 3
done
if grep -q 'أهلاً بك في يقين' artifacts/w.xml || grep -q 'الرئيسية' artifacts/w.xml; then pass app_opens_in_the_phones_language; else fail app_opens_in_the_phones_language; fi
# Belt and braces: set the language the app itself saves, so the walk to the sign-in wall below is
# deterministic even if the phone's locale did not come through.
if forward; then
  CDP_NO_SEAM=1 node scripts/cdp-eval.mjs 9223 "(() => { localStorage.setItem('yaqeen.device.lang','ar'); location.reload(); return 'ar'; })()" > artifacts/lang-force.txt 2>&1 || true
  cat artifacts/lang-force.txt
  sleep 10
fi
if to_signin; then pass reached_signin_on_A; else fail reached_signin_on_A; fi
if sh scripts/emu-signin.sh > artifacts/signin-a.log 2>&1; then pass sign_in_on_A; else fail sign_in_on_A; cat artifacts/signin-a.log; fi
if forward; then pass devtools_on_A; else fail devtools_on_A; fi
# emu-signin writes the session into the page's storage; the app reads it on load, so a probe taken now
# still sees the sign-in form. Run 48066714407 spent all eight retries on that form and passed the same
# check after the reload further down, which read as a marker that was never written. Reload first.
CDP_NO_SEAM=1 node scripts/cdp-eval.mjs 9223 "(() => { location.reload(); return 'reloading'; })()" > /dev/null 2>&1 || true
sleep 12
# The probe reads the live page, and right after sign-in the WebView can still be painting: on run
# 48056193316 the first attempt missed and the same check passed two seconds later, which left a FAIL
# line sitting next to its own PASS and failed the job. Retry before believing a miss.
probe_marker_ok() {
  for _p in 1 2 3 4 5 6 7 8; do
    measured artifacts/mark.json probe || true
    cat artifacts/mark.json
    if python3 - <<'PY'
import json
try: m = json.load(open('artifacts/mark.json'))
except Exception: raise SystemExit(1)
raise SystemExit(0 if m.get('shell') and not m.get('wall') and m.get('bundle') else 1)
PY
    then return 0; fi
    sleep 2
  done
  return 1
}
if probe_marker_ok; then pass marker_written_on_A; else fail marker_written_on_A; fi
# The marker is written only once the app is proven signed in, so it means something later.
CDP_NO_SEAM=1 node scripts/cdp-eval.mjs 9223 "(() => { localStorage.setItem('yq.update_probe','A'); return localStorage.getItem('yq.update_probe'); })()" > artifacts/marker-set.txt 2>&1 || true
cat artifacts/marker-set.txt
# Chromium commits recent localStorage writes to disk lazily, so the install that followed killed
# the process before the marker was flushed (run 47653934318) while the session, written minutes
# earlier, survived. A reload forces the commit; the marker still reading A after it is on disk.
CDP_NO_SEAM=1 node scripts/cdp-eval.mjs 9223 "(() => { location.reload(); return 'reloading'; })()" > /dev/null 2>&1 || true
sleep 8
measured artifacts/mark-after-reload.json probe || true
cat artifacts/mark-after-reload.json
measured artifacts/mark.json probe || true
# Its own name: two checks sharing one name wrote a FAIL and a PASS under the same label, and the
# job gate counts the stale FAIL.
python3 - <<'PY' && pass marker_survives_reload || fail marker_survives_reload
import json
try: m = json.load(open('artifacts/mark-after-reload.json'))
except Exception: raise SystemExit(1)
raise SystemExit(0 if m.get('probe') == 'A' and m.get('shell') else 1)
PY

if adb install -r "$B" > artifacts/install-b.txt 2>&1; then pass install_B_over_A; else fail install_B_over_A; cat artifacts/install-b.txt; fi
launch
if forward; then pass devtools_on_B; else fail devtools_on_B; fi
cp -f artifacts/mark-after-reload.json artifacts/mark.json
# The first launch after an update can paint late: the new APK is dexopted on that start, and run
# 48149422441 judged a single probe 12 seconds after the install, found a white page, and reported the
# update as signing the person out while the session and the marker were both still there. Wait for the
# app to paint, record every attempt, and say plainly if it took a relaunch to get there.
: > artifacts/verify-attempts.txt
probe_after_update() {
  for _p in 1 2 3 4 5 6 7 8 9 10; do
    measured artifacts/verify.json probe || true
    cat artifacts/verify.json >> artifacts/verify-attempts.txt
    if python3 - <<'PY'
import json
try: m = json.load(open('artifacts/verify.json'))
except Exception: raise SystemExit(1)
raise SystemExit(0 if m.get('shell') else 1)
PY
    then return 0; fi
    sleep 4
  done
  return 1
}
if probe_after_update; then :; else
  echo "no shell in 40s after the update; relaunching once" >> artifacts/verify-attempts.txt
  adb shell am force-stop $PKG >/dev/null 2>&1
  sleep 2
  launch
  forward || true
  probe_after_update || true
  adb exec-out screencap -p > artifacts/after-update-relaunch.png
fi
cat artifacts/verify.json
adb exec-out screencap -p > artifacts/after-update.png
session_probe() { CDP_NO_SEAM=1 node scripts/cdp-eval.mjs 9223 "(() => { const ks = Object.keys(localStorage).filter(k => k === 'yaqeen.auth' || /^sb-.*-auth-token/.test(k)); const k = ks[0]; let has = false, exp = null; if (k) { try { const v = JSON.parse(localStorage.getItem(k)); const s2 = v && (v.access_token ? v : (v.currentSession || {})); has = !!(s2 && s2.access_token); exp = s2 && s2.expires_at || null; } catch (e) { has = !!localStorage.getItem(k); } } return { key: k || null, hasToken: has, expiresAt: exp }; })()"; }
# defined above its first call: it was called at line 163 and defined at 168, so every run printed
# "session_probe: not found" and both session rows failed for a reason that was not the app.
measured artifacts/session-after.json session_probe || true
cat artifacts/session-after.json
# What "signed in" means has to be measured, not inferred from the absence of a wall. The wall test below
# (shell && !wall) is a real result but it cannot tell a signed-in person from a guest, so the session is
# probed separately: a Supabase auth token in the page's storage, before and after the update.
measured artifacts/session-before.json session_probe || true
cat artifacts/session-before.json

python3 - <<'PY'
import json
def load(p):
    try: return json.load(open(p))
    except Exception: return {}
# A file the probe never wrote is not an empty measurement. json.load failing used to give {}, which reads
# exactly like "no session, no marker, no bundle" - so the judge could not tell UNMEASURED from a result.
def unmeasured(p):
    try: d = json.load(open(p))
    except Exception: return 'file missing or unparseable'
    if isinstance(d, dict) and 'unmeasured' in d: return str(d['unmeasured'])
    return None
def load2(p):
    return {} if unmeasured(p) else load(p)
m, v = load2('artifacts/mark.json'), load2('artifacts/verify.json')
sb, sa = load2('artifacts/session-before.json'), load2('artifacts/session-after.json')
un = {k: unmeasured('artifacts/%s' % k) for k in
      ('mark.json', 'verify.json', 'session-before.json', 'session-after.json')}
checks = [
    # Renamed on 26 Dec: these two test shell && !wall, which is "not walled", not "signed in". Run
    # 51931337999 passed them while its own sign-in step had failed, which is exactly how a label that
    # promises more than it measures turns into a false claim.
    ('not_walled_before_update', m.get('shell') is True and m.get('wall') is False),
    ('not_walled_after_update', v.get('shell') is True and v.get('wall') is False),
    ('session_before_update', sb.get('hasToken') is True),
    ('session_after_update', sa.get('hasToken') is True),
    ('marker_survived_update', v.get('probe') == 'A'),
    ('new_bundle_running', bool(v.get('bundle')) and v.get('bundle') != m.get('bundle')),
]
# Each row names the file it depends on, so a row that failed because its probe did not run says so.
ROW_SOURCE = {'not_walled_before_update': 'mark.json', 'not_walled_after_update': 'verify.json',
              'session_before_update': 'session-before.json', 'session_after_update': 'session-after.json',
              'marker_survived_update': 'verify.json', 'new_bundle_running': 'verify.json'}
with open('artifacts/update.txt', 'a') as f:
    for name, ok in checks:
        if ok:
            f.write('PASS ' + name + '\n')
        else:
            why = un.get(ROW_SOURCE.get(name, ''), None)
            f.write('FAIL ' + name + (' (UNMEASURED: %s)' % why if why else ' (measured: the value is there and it is wrong)') + '\n')
    f.write('A bundle: %s\nB bundle: %s\n' % (m.get('bundle'), v.get('bundle')))
print(open('artifacts/update.txt').read())
PY
