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

. "$(dirname "$0")/adb-bounded.sh"

APK="${1:?usage: naive.sh <apk> [expected sha256]}"
EXPECT="${2:-48450812574011ce8f495fd497ca3217b09c44db126e9e1180665c446cd5eec7}"

# The pass opens by proving which build it is on: a script that exists to be run is called by the
# thing that must run it. A run with no PREFLIGHT line has not preflighted. This sits after the two
# arguments are bound, because with set -u an unbound $APK here would abort the pass before it began.
. "$(dirname "$0")/passpreflight.sh" "$APK" "$EXPECT" naive || exit 1
PKG=com.yaqeen.app
OUT=artifacts
PORT=9223
USER_NAME=zz_naive_111
USER_PASS=NaivePass12345
BOOT_TIMEOUT="${BOOT_TIMEOUT:-600}"

mkdir -p "$OUT"
LOG=$OUT/naive.txt
: > "$LOG"

say() { echo "[naive] $*"; }
rec() { echo "$*" >> "$LOG"; echo "[naive] $*"; }

ADB_BIN=$(command -v adb)
adb() { timeout 90 "$ADB_BIN" "$@"; }

# ---------------------------------------------------------------- preflight: is this the build?
# The first assertion of the pass is which build it is on. A naive pass that does not open by proving that
# cannot silently belong to the last build: run 51534157198 was written up as a 1.1.11 pass and its own
# first line was the only thing that said so.
say "build under test: $APK"
GOT=$(sha256sum "$APK" | cut -d' ' -f1)
BYTES=$(wc -c < "$APK" | tr -d ' ')
rec "BUILD apk_sha256=$GOT expected=$EXPECT bytes=$BYTES"
if [ "$GOT" != "$EXPECT" ]; then
  rec "STOP NOT THIS BUILD: apk_sha256=$GOT is not $EXPECT. Nothing was installed and no step ran."
  echo "wrong APK: $GOT != $EXPECT" >&2
  exit 1
fi
rec "BUILD ok: this is the artefact under test, hash and size both checked"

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
  rec "INSTALL fresh: uninstalled, installed, notification permission not granted"
  return 0
}

sock_now() {
  P=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r')
  [ -z "$P" ] && return 1
  adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r'
}

launch() {
  adb shell am start -n "$PKG/.MainActivity" >/dev/null 2>&1
  i=0
  while [ "$i" -lt 12 ]; do
    sleep 2
    S=$(sock_now) && [ -n "$S" ] && adb forward tcp:$PORT localabstract:"$S" >/dev/null 2>&1 && return 0
    i=$((i + 1))
  done
  rec "LAUNCH no devtools socket after 24s"
  return 1
}

shot() { adb exec-out screencap -p > "$OUT/naive-$1-$2.png" 2>/dev/null; }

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
run_step() {
  name="$1"; n="$2"
  from=$(mark)
  CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs $PORT "window.__naiveStep='$name';window.__naiveUser='${3:-$USER_NAME}';window.__naivePass='${4:-$USER_PASS}';'set'" >/dev/null 2>&1
  res=$(CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs $PORT @scripts/naive-drive.js 2>&1)
  code=$?
  rec "STEP $n $name exit=$code :: $(echo "$res" | head -c 4000)"
  echo "$res" > "$OUT/step-$n-$name.json"
  shot "$n" "$name"
  slice_log "$n" "$from"
  sleep 1
  return $code
}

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
say "step 4b: deny the notification permission where it is actually asked for"
perm_state before
run_step notify 4b
deny_dialog
perm_state after-the-deny
run_step notify-after 4c

# ---------------------------------------------------------------- step 5: sign up in a hurry
say "step 5: sign up in a hurry"
run_step signup 5
# try to leave the recovery-code modal without typing the code back
run_step codedismiss 5b
adb shell input keyevent KEYCODE_BACK >/dev/null 2>&1
sleep 2
run_step codedismiss-after-back 5c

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
rec "DONE artifacts: $OUT"
say "done"
