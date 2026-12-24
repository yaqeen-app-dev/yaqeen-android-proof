#!/bin/sh
# Naive-user pass on 1.1.11: a genuine first install, driven through the wrong moves a person who has
# never seen the app actually makes. The script this implements is written down, before running, in
# passes/naive-script-1.1.11.md. Read that for what each step is for; this file is the mechanism.
#
# Usage: naive.sh <apk> [expected sha256]
#
# This is a script and not an inline emulator-runner `script:` block for a reason learned the hard way
# (run 51512395972): the runner executes each line of `script:` as its own `sh -c`, so shell variables do
# not survive from one line to the next. Everything that needs a variable lives here, in one shell.
#
# It records facts, not verdicts. Whether a screen is a dead end or just unclear is judged when the
# artifacts are read, by the agent writing the pass - a shell script cannot read Arabic copy.
set -u

APK="${1:?usage: naive.sh <apk> [expected sha256]}"
EXPECT="${2:-48450812574011ce8f495fd497ca3217b09c44db126e9e1180665c446cd5eec7}"
PKG=com.yaqeen.app
OUT=artifacts
PORT=9223
# The account name is per run. Two concurrent runs sharing zz_naive_111 would sign up as each other, and
# each run's exit trap would delete the account the other was using - a mysterious red in whichever
# run finished second. zz_naive_<run_id> is the same shape the sweep's pattern already matches.
USER_NAME="${NAIVE_USER:-zz_naive_111}"
USER_PASS=NaivePass12345
# The account is deleted on any exit, including failure and SIGTERM, from its credentials rather than
# through the app: the run that leaves an account behind is the one whose app never signed in.
trap 'sh scripts/ci-delete-account.sh "$USER_NAME" "$USER_PASS" || echo "naive cleanup: ${USER_NAME} not deleted"' EXIT INT TERM
BOOT_TIMEOUT="${BOOT_TIMEOUT:-600}"

mkdir -p "$OUT"
LOG=$OUT/naive.txt
: > "$LOG"

say() { echo "[naive] $*"; }
rec() { echo "$*" >> "$LOG"; echo "[naive] $*"; }

ADB_BIN=$(command -v adb)
adb() { timeout 90 "$ADB_BIN" "$@"; }

# ---------------------------------------------------------------- preflight: is this the build?
# The first line of the pass is the preflight script, and a run that cannot print its PREFLIGHT line does not
# continue. This was missing until 24 Dec: the pass printed its own BUILD line and passpreflight.sh sat in the
# repository never called, which is the same shape as the client's unwired progress cleaner and the smoke
# step whose exit status was empty. A check that is not called from the thing it guards is documentation.
say "preflight"
if ! ./passpreflight.sh "$APK" "$EXPECT" naive; then
  rec "STOP preflight refused this artefact. No step ran."
  echo "preflight failed" >&2
  exit 1
fi
rec "BUILD ok: preflight printed and passed for this artefact"

# ---------------------------------------------------------------- boot gate
adb start-server >/dev/null 2>&1 || true
booted=0; waited=0; last="(no answer yet)"
while [ "$waited" -lt "$BOOT_TIMEOUT" ]; do
  answer=$(adb shell getprop sys.boot_completed 2>&1 | tr -d '\r' | head -1)
  last="$answer"
  case "$answer" in 1) booted=1; break ;; esac
  case "$answer" in
    *offline*|*"device not found"*|*"no devices"*|*error*)
      adb reconnect offline >/dev/null 2>&1 || true; adb start-server >/dev/null 2>&1 || true ;;
  esac
  sleep 5; waited=$((waited + 5))
done
if [ "$booted" != "1" ]; then
  rec "STOP device never booted in ${BOOT_TIMEOUT}s (last answer: $last)"
  echo "device never booted in ${BOOT_TIMEOUT} seconds" >&2
  exit 1
fi
rec "BOOT ok after ${waited}s"

# ---------------------------------------------------------------- helpers
fresh_install() {
  # uninstall removes the app's data with it: this is what makes the next launch a genuine first launch
  adb uninstall "$PKG" >/dev/null 2>&1 || true
  timeout 300 adb install "$APK" > "$OUT/install.txt" 2>&1
  grep -q '^Success' "$OUT/install.txt" || { rec "STOP apk did not install: $(tr '\n' ' ' < "$OUT/install.txt" | tail -c 200)"; return 1; }
  # A first install has not been asked for notifications yet: leave POST_NOTIFICATIONS unset so the app
  # has to ask, which is exactly the moment step 4 is about.
  adb shell pm revoke "$PKG" android.permission.POST_NOTIFICATIONS >/dev/null 2>&1 || true
  # An install that says Success and a package the framework cannot find are two different things: run
  # 51571458533 installed into the framework restart that follows the locale change, install said Success,
  # and am start then reported "Activity class ... does not exist" because the package-manager state it had
  # written was gone. Check the package the launch is about to name, before the launch can fail obscurely.
  PP=$(adb shell pm path "$PKG" 2>/dev/null | tr -d '\r')
  if [ -z "$PP" ]; then rec "INSTALL the package is not known to the framework after a successful install"; return 1; fi
  rec "INSTALL fresh: uninstalled, installed, notification permission not granted ($PP)"
  return 0
}

sock_now() {
  P=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r')
  [ -z "$P" ] && return 1
  adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r'
}

launch() {
  # Keep the answer: a launch that fails silently is indistinguishable from a socket that never appears,
  # and run 51570832737 left three artifact files and no reason in any of them.
  adb shell am start -n "$PKG/.MainActivity" > "$OUT/launch-am.txt" 2>&1 || true
  i=0
  while [ "$i" -lt 12 ]; do
    sleep 2
    S=$(sock_now) && [ -n "$S" ] && adb forward tcp:$PORT localabstract:"$S" >/dev/null 2>&1 && return 0
    i=$((i + 1))
  done
  adb shell pidof "$PKG" > "$OUT/launch-pid.txt" 2>&1 || true
  adb shell dumpsys window 2>/dev/null | grep -iE 'mCurrentFocus|mFocusedApp' > "$OUT/launch-focus.txt" 2>&1 || true
  adb shell cat /proc/net/unix 2>/dev/null | grep -i devtools > "$OUT/launch-sockets.txt" 2>&1 || true
  adb logcat -d > "$OUT/launch-logcat.txt" 2>&1 || true
  rec "LAUNCH no devtools socket after 24s (pid=$(cat "$OUT/launch-pid.txt" 2>/dev/null | tr -d '\r'), sockets=$(wc -l < "$OUT/launch-sockets.txt" 2>/dev/null), logcat=$OUT/launch-logcat.txt)"
  return 1
}

shot() { adb exec-out screencap -p > "$OUT/naive-$1-$2.png" 2>/dev/null; }

# ==== selftest-extract begin: permission verdicts
# The verdict is here, not in the page: the notification permission belongs to Android, the bridge cannot tap
# a system dialog, so the answer is set with pm and the assertion is made against dumpsys plus what the app
# claims. These live in functions, between markers, so scripts/pass-selftest.sh can extract the shipped text
# and drive it with stubbed inputs. An assertion nobody has seen fail is not evidence, and a copy of an
# assertion in a test proves only that the copy works.
permission_line() {
  adb shell dumpsys package "$PKG" 2>/dev/null | tr -d '\r' | grep -i "POST_NOTIFICATIONS" | head -2 | tr '\n' ' '
}

verdict_refused() { # verdict_refused <step json> <dumpsys line>
  case "$2" in
    *"granted=true"*)
      rec "FAIL 4c the permission is granted, but this half of the step is the refusal"
      FAILED=$((FAILED+1)) ;;
    *)
      rec "PERMISSION 4c confirmed refused by the device"
      if grep -q '"claimsOn":true' "$1" 2>/dev/null; then
        rec "FAIL 4c the permission is refused and the app still says notifications are on"
        FAILED=$((FAILED+1))
      else
        rec "PASS 4c the permission is refused and the app does not claim it is on"
      fi ;;
  esac
}

verdict_granted() { # verdict_granted <step json> <dumpsys line>
  case "$2" in
    *"granted=true"*)
      rec "PERMISSION 4e confirmed granted by the device"
      if grep -q '"claimsOn":true' "$1" 2>/dev/null; then
        rec "PASS 4e the permission is granted and the app says so"
      else
        rec "NOTE 4e the permission is granted and the app does not say so on this screen"
      fi ;;
    *)
      rec "FAIL 4e pm grant did not take; the granted half was not measured"
      FAILED=$((FAILED+1)) ;;
  esac
}
# ==== selftest-extract end

# assert_ok <n> <name> <what the step claims>: a step that reports its own verdict is only measured if
# something reads that verdict. Before this, 5b and 5c wrote "ok" into their JSON and no line in the pass
# ever looked at it, which is the same shape as a check that is never called.
# ==== selftest-extract begin: assert_ok
assert_ok() {
  f=$OUT/step-$1-$2.json
  if grep -q '"ok":true' "$f" 2>/dev/null; then
    rec "PASS $1 $2: $3"
  else
    rec "FAIL $1 $2: $3 -- the step's own assertion did not hold: $(head -c 500 "$f" 2>/dev/null)"
    FAILED=$((FAILED+1))
  fi
}
# ==== selftest-extract end

dump() {
  for _i in 1 2 3; do
    rm -f "$OUT/w.xml"
    adb shell uiautomator dump /sdcard/w.xml >/dev/null 2>&1
    adb pull /sdcard/w.xml "$OUT/w.xml" >/dev/null 2>&1 && [ -s "$OUT/w.xml" ] && return 0
    sleep 2
  done
  : > "$OUT/w.xml"
}

# tap the "don't allow" side of the Android permission dialog, if one is on screen
deny_dialog() {
  dump
  XY=$(python3 - "$OUT/w.xml" <<'PY'
import re, sys
x = open(sys.argv[1], encoding='utf-8', errors='ignore').read()
want = ["don't allow", 'dont allow', 'deny', 'لا تسمح', 'رفض']
best = None
for m in re.finditer(r'<node [^>]*?text="([^"]*)"[^>]*?content-desc="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', x):
    t = ((m.group(1) or '') + ' ' + (m.group(2) or '')).lower()
    if any(w in t for w in want):
        a, b, c, d = map(int, m.groups()[2:])
        best = ((a + c) // 2, (b + d) // 2)
        break
print('%d %d' % best if best else '')
PY
)
  if [ -n "$XY" ]; then
    adb shell input tap $XY
    rec "DIALOG denied with a tap at $XY"
    sleep 2
    return 0
  fi
  rec "DIALOG no permission dialog found on screen"
  return 1
}

# The notification permission lives on the device, not in the page. A page-level check printed the
# permission's name and no state (run 51534157198) and looked like a measurement; this reads the fact.
perm_state() {
  line=$(adb shell dumpsys package "$PKG" 2>/dev/null | tr -d '\r' | grep -i "POST_NOTIFICATIONS" | head -2 | tr '\n' ' ')
  [ -z "$line" ] && line="(dumpsys reported no POST_NOTIFICATIONS entry)"
  rec "PERMISSION $1: $line"
}

mark() { adb logcat -d 2>/dev/null | wc -l | tr -d ' '; }
slice_log() { # slice_log <n> <from-line>
  adb logcat -d 2>/dev/null | tail -n +"$2" > "$OUT/logcat-$1.txt" 2>/dev/null || true
}

# run_step <name> <n> [user] [pass]
# Steps whose screen is deliberately unchanged, measured by their own assertion instead of by the screen.
ASSERTED="4c 4e 5b 5c"
HOLLOW=0
FAILED=0
LAST_BODY=""
run_step() {
  name="$1"; n="$2"
  from=$(mark)
  CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs $PORT "window.__naiveStep='$name';window.__naiveUser='${3:-$USER_NAME}';window.__naivePass='${4:-$USER_PASS}';'set'" >/dev/null 2>&1
  res=$(CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs $PORT @scripts/naive-drive.js 2>&1)
  code=$?
  rec "STEP $n $name exit=$code :: $(echo "$res" | head -c 4000)"
  # A step that returns the same screen as the step before it, or that says the app never mounted, is not a
  # measurement. Run 51534157198's successor reported twenty steps over one unchanged English body and still
  # exited 0; this makes that a failed run rather than a hollow pass.
  body=$(echo "$res" | python3 -c "import sys,json
try:
    d=json.loads(sys.stdin.read())
except Exception:
    print(''); raise SystemExit
sc=d.get('screens') or []
print((d.get('body') or (sc[-1].get('body') if sc else '') or '')[:120])" 2>/dev/null)
  mounted=$(echo "$res" | python3 -c "import sys,json
try:
    d=json.loads(sys.stdin.read())
except Exception:
    print('unknown'); raise SystemExit
print('no' if d.get('mounted') is False else 'yes')" 2>/dev/null)
  if [ "$mounted" = "no" ]; then rec "HOLLOW $n $name: the app never mounted in that WebView"; HOLLOW=$((HOLLOW+1)); fi
  # Compare the step's EXIT screen with the previous step's EXIT. Comparing the entry screens marked a step
  # hollow for starting where the last one finished, which is the one thing a step is entitled to do: replayed
  # over run 51579821898's own artifacts, the entry comparison flags 3 method and 7b typo as hollow and the
  # exit comparison does not, and both of those steps had changed the screen.
  # A step listed in ASSERTED is measured by its own assertion instead (4c/4e by the permission check below,
  # 5b/5c by their own ok): the screen is meant not to change there, so counting it here would fail the pass
  # for the app doing the right thing. The line is still recorded, so the exemption is visible in the log.
  case " $ASSERTED " in
    *" $n "*) rec "STATIC $n $name: the screen is meant not to change; this step's own assertion is the measurement" ;;
    *) if [ -n "$body" ] && [ "$body" = "$LAST_BODY" ]; then rec "HOLLOW $n $name: the screen after the step is the screen after the one before it"; HOLLOW=$((HOLLOW+1)); fi ;;
  esac
  LAST_BODY="$body"
  echo "$res" > "$OUT/step-$n-$name.json"
  shot "$n" "$name"
  slice_log "$n" "$from"
  sleep 1
  return $code
}

# ---------------------------------------------------------------- locale gate
# An app rendering in English makes every Arabic selector miss, and the run then reports twenty steps over
# one unchanged screen. That is what happened on 1.1.11 (run 51522547379) and it is the cheapest failure to
# prevent: set the phone's locale if the harness script is present, then prove the app is in Arabic before
# step 1 and stop if it is not.
if [ -f scripts/set-phone-locale.sh ]; then
  say "setting the phone locale to ar-EG"
  sh scripts/set-phone-locale.sh ar-EG >/dev/null 2>&1 || true
  rec "LOCALE set-phone-locale.sh ar-EG ran (exit $?)"
  # That script restarts the framework, and the restart does not begin until the script returns, so a single
  # "is it up?" check answers for the system that is about to go down. Require the framework to answer three
  # times in a row before anything is installed (runs 51570832737, 51571458533).
  i=0; OK=0
  while [ "$i" -lt 60 ]; do
    B=$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')
    P=$(adb shell pm path android 2>/dev/null | tr -d '\r')
    if [ "$B" = "1" ] && [ -n "$P" ]; then OK=$((OK + 1)); else OK=0; fi
    [ "$OK" -ge 3 ] && break
    sleep 5; i=$((i + 1))
  done
  rec "READY after locale: boot_completed=$B pm=$([ -n "$P" ] && echo ok || echo no) stable=$OK waited=$((i * 5))s"
fi
fresh_install || exit 1
launch || exit 1
LANGCHECK=$(node scripts/cdp-eval.mjs $PORT "(()=>{const t=(document.body.innerText||'');return JSON.stringify({arabic:/[\u0600-\u06FF]/.test(t),len:t.length,head:t.replace(/\s+/g,' ').slice(0,80)})})()" 2>/dev/null)
rec "LOCALE check: $LANGCHECK"
# The value has been stringified once more on its way back through the bridge, so its quotes arrive escaped
# as \"arabic\":true and a pattern looking for "arabic":true never matches. That is a false STOP on an app
# rendering Arabic perfectly: run 51572886711, and again on 24 Dec at 14:08 (run 51581471718), where the
# recorded line said arabic:true with Arabic head text and the pass still refused to start. Strip the
# escaping before matching, and keep the raw line for the record.
LANGFLAT=$(printf '%s' "$LANGCHECK" | tr -d '\\')
case "$LANGFLAT" in
  *'"arabic":true'*) rec "LOCALE ok: the app is rendering in Arabic" ;;
  *) rec "STOP the app is not in Arabic; every selector would miss and the run would measure nothing. $LANGCHECK"
     echo "app is not in Arabic" >&2; exit 1 ;;
esac

# ---------------------------------------------------------------- step 1: tap through without reading
say "step 1: blind taps"
fresh_install || exit 1
launch || exit 1
run_step blind 1

# ---------------------------------------------------------------- step 2: skip the city
say "step 2: skip the city"
fresh_install || exit 1
launch || exit 1
run_step cityskip 2

# ---------------------------------------------------------------- step 3: take the default method
say "step 3: default calculation method"
fresh_install || exit 1
launch || exit 1
run_step method 3

# ---------------------------------------------------------------- step 4: deny notifications
say "step 4: the account wall a guest meets"
run_step wall 4
say "step 4b: the notification permission, refused"
adb shell pm revoke "$PKG" android.permission.POST_NOTIFICATIONS >/dev/null 2>&1 || true
perm_state before-the-refused-run
run_step notify 4b
run_step notify-after 4c
verdict_refused "$OUT/step-4c-notify-after.json" "$(permission_line)"

say "step 4d: the notification permission, granted"
adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS >/dev/null 2>&1 || true
perm_state before-the-granted-run
run_step notify 4d
run_step notify-after 4e
verdict_granted "$OUT/step-4e-notify-after.json" "$(permission_line)"

# ---------------------------------------------------------------- step 5: sign up in a hurry
say "step 5: sign up in a hurry"
run_step signup 5
# try to leave the recovery-code modal without typing the code back
run_step codedismiss 5b
assert_ok 5b codedismiss "the recovery-code card is still up, its confirm field is there, and a tap outside did not close it"
adb shell input keyevent KEYCODE_BACK >/dev/null 2>&1
sleep 2
run_step codedismiss-after-back 5c
assert_ok 5c codedismiss-after-back "the card and its confirm field are still up after the back key"

# ---------------------------------------------------------------- step 6: background mid-setup
say "step 6: background the app mid-setup"
fresh_install || exit 1
launch || exit 1
CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs $PORT "(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^التالي$/.test((x.textContent||'').trim()));if(b)b.click();return 'tapped'})()" >/dev/null 2>&1
sleep 2
shot 6 mid-setup
adb shell input keyevent KEYCODE_HOME >/dev/null 2>&1
rec "STEP 6a home pressed mid-setup; waiting 60s"
sleep 60
launch || true
run_step where 6b
say "step 6c: force-stop mid-setup"
adb shell am force-stop "$PKG" >/dev/null 2>&1
sleep 2
launch || true
run_step where 6c

# ---------------------------------------------------------------- step 7: sign out, then a typo
say "step 7: sign out and mistype the password"
if ! grep -q '"signedIn":true' "$OUT/step-5-signup.json" 2>/dev/null; then
  rec "STEP 7 setup: the UI signup did not leave a session; provisioning a throwaway account instead"
  if node scripts/ci-account.mjs create --out "$RUNNER_TEMP/naive-account.json" > "$OUT/ci-account.txt" 2>&1; then
    USER_NAME=$(python3 -c "import json;print(json.load(open('$RUNNER_TEMP/naive-account.json'))['username'])")
    USER_PASS=$(python3 -c "import json;print(json.load(open('$RUNNER_TEMP/naive-account.json'))['password'])")
    rec "STEP 7 account=$USER_NAME (created by ci-account, deleted at the end)"
  else
    rec "STEP 7 no account could be provisioned; steps 7 and 8 cannot run"
  fi
fi
run_step signout 7
run_step typo 7b "$USER_NAME" "$USER_PASS"

# ---------------------------------------------------------------- step 8: recovery without a code
say "step 8: recovery link with no code saved"
run_step recovery 8

# ---------------------------------------------------------------- step 9: cold start with no network
say "step 9: cold start offline"
adb shell cmd connectivity airplane-mode enable >/dev/null 2>&1 || { adb shell svc wifi disable; adb shell svc data disable; }
rec "NETWORK airplane mode on"
sleep 3
adb shell am force-stop "$PKG" >/dev/null 2>&1
sleep 2
launch || rec "STEP 9 the app did not come up offline"
run_step offline 9
adb shell cmd connectivity airplane-mode disable >/dev/null 2>&1 || { adb shell svc wifi enable; adb shell svc data enable; }
rec "NETWORK airplane mode off"
sleep 4
run_step where 9b

# ---------------------------------------------------------------- cleanup: delete the account
say "cleanup: delete the throwaway account through the app"
run_step cleanup 10
if grep -q '"deletedCopy":"تم حذف حسابك"' "$OUT/step-10-cleanup.json" 2>/dev/null; then
  rec "CLEANUP the app reported the account deleted"
else
  rec "CLEANUP the app did not report a deletion; falling back to the delete RPC with the session the app holds"
  CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs $PORT "(()=>{const a=JSON.parse(localStorage.getItem('yaqeen.auth')||'{}');const t=a.access_token||a.token||'';if(!t)return 'no-token';return fetch('https://hyzpqafzqhnabddbpsuh.supabase.co/rest/v1/rpc/delete_my_account',{method:'POST',headers:{apikey:'sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy',authorization:'Bearer '+t,'content-type':'application/json'},body:JSON.stringify({p_confirm:'DELETE'})}).then(r=>r.text()).then(x=>{let b=x;try{b=JSON.parse(x)}catch{};return b===true?'rpc:true':'rpc:NOT DELETED '+x.slice(0,60)})})()" 2>&1 | tee -a "$LOG"
fi
# verify the row is gone rather than trusting the RPC
CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs $PORT "(()=>{const u='$USER_NAME';const p='$USER_PASS';return fetch('https://hyzpqafzqhnabddbpsuh.supabase.co/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:'sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy','content-type':'application/json'},body:JSON.stringify({email:u+'@users.yaqeen.app',password:p})}).then(r=>r.text()).then(x=>{let d={};try{d=JSON.parse(x)}catch{};return 'verify:'+(d.access_token?'STILL EXISTS':(d.error_code||d.code||x.slice(0,60)))})})()" 2>&1 | tee -a "$LOG"

adb logcat -d > "$OUT/logcat-full.txt" 2>/dev/null || true
# Two kinds of failure, reported separately: a hollow step measured nothing, an assertion that failed
# measured something and did not like it. Run 51583278523 printed "FAIL 3 hollow step(s)" over 4d (a screen
# that did not change) and 5b/5c (assertions that failed because there was no card to assert on), which
# explained one of the three and mislabelled the other two.
if [ "$HOLLOW" -gt 0 ]; then
  rec "FAIL $HOLLOW hollow step(s): screens that did not change, or an app that never mounted"
fi
if [ "$FAILED" -gt 0 ]; then
  rec "FAIL $FAILED assertion(s): a step's own verdict did not hold"
fi
if [ "$HOLLOW" -gt 0 ] || [ "$FAILED" -gt 0 ]; then
  rec "DONE WITH FAILURES artifacts: $OUT (hollow=$HOLLOW failed_assertions=$FAILED)"
  exit 1
fi
rec "DONE artifacts: $OUT"
say "done"
