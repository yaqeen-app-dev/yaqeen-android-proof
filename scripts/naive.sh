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
EXPECT="${2:-e1df842c4dbea286073775762340636ac1133858c8c61d518c818fed74617b9a}"
PKG=com.yaqeen.app
OUT=artifacts
PORT=9223
# Harness accounts carry the zz-ci- prefix, the same one scripts/ci-account.mjs generates and the
# sweep keys on. Step 5 creates its account through the app's own signup form, so the harness chooses
# this name; zz_naive_111 did not carry the prefix and the sweep would have had to guess about it.
USER_NAME="zz.ci.$(python3 -c 'import uuid;print(uuid.uuid4().hex[:10])')"  # dots and 10 chars: the app's pattern is [a-z0-9_.]{3,20} and refuses hyphens and 36-char uuids
USER_PASS=NaivePass12345
BOOT_TIMEOUT="${BOOT_TIMEOUT:-600}"

RUNNER_TEMP="${RUNNER_TEMP:-/tmp}"
FAILED=0

mkdir -p "$OUT"
LOG=$OUT/naive.txt
: > "$LOG"

say() { echo "[naive] $*"; }
rec() { echo "$*" >> "$LOG"; echo "[naive] $*"; }

ADB_BIN=$(command -v adb)
adb() { timeout 90 "$ADB_BIN" "$@"; }

# ---------------------------------------------------------------- preflight: is this the build?
say "apk $APK"
GOT=$(sha256sum "$APK" | cut -d' ' -f1)
rec "BUILD apk_sha256=$GOT expected=$EXPECT"
if [ "$GOT" != "$EXPECT" ]; then
  rec "STOP the APK is not the build under test: a naive pass on an unknown build measures nothing"
  echo "wrong APK: $GOT != $EXPECT" >&2
  exit 1
fi

# The nine moves are a written spec (passes/naive-steps-1.1.14.json) carrying its own build block.
if [ -f passes/naive-steps-1.1.14.json ]; then
  SPEC_SHA=$(python3 -c "import json;print(json.load(open('passes/naive-steps-1.1.14.json'))['build']['sha256'])" 2>/dev/null || echo "")
  rec "SPEC passes/naive-steps-1.1.14.json build.sha256=$SPEC_SHA"
  if [ -n "$SPEC_SHA" ] && [ "$SPEC_SHA" != "$GOT" ]; then
    rec "STOP the nine-move spec describes $SPEC_SHA, not this APK"
    exit 1
  fi
fi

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

# ---------------------------------------------------------------- phone language
# The app opens in the phone's own language, and every selector in this pass is Arabic. The emulator's
# `-prop persist.sys.locale=ar-EG` does not take on the CI images - run 51524691685 still opened in
# English with the prop set, and scripts/set-phone-locale.sh records the same finding from run
# 48066710406. Use the matrix's own helper rather than writing a second one: set it on the running
# device, let the framework restart, then wait for the device again.
say "phone language"
if [ -f scripts/set-phone-locale.sh ]; then
  sh scripts/set-phone-locale.sh 2>&1 | tee "$OUT/phone-locale.txt"
else
  rec "LOCALE scripts/set-phone-locale.sh is missing; the guest may stay in English and the pre-flight will say so"
  : > "$OUT/phone-locale.txt"
fi
adb wait-for-device >/dev/null 2>&1 || true
w=0
while [ "$w" -lt 180 ]; do
  b=$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')
  [ "$b" = "1" ] && break
  sleep 5; w=$((w + 5))
done
rec "LOCALE $(tail -1 "$OUT/phone-locale.txt" 2>/dev/null)"
# The framework restart takes the package manager down with it. Run 51525680829 installed into a system
# that was still coming back and then never got a WebView devtools socket: the launch gave up after 24s.
pm=0
for _i in $(seq 1 24); do
  if adb shell pm path android 2>/dev/null | tr -d '\r' | grep -q .; then pm=1; break; fi
  sleep 5
done
[ "$pm" = "1" ] || rec "LOCALE the package manager did not answer after 120s; continuing anyway"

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
  # A cold guest that has just had its framework restarted can take most of a minute to give the app a
  # WebView devtools socket, and one `am start` fired into a system that is not ready does nothing. Try
  # again while waiting, and say what the pid was when giving up.
  i=0
  while [ "$i" -lt 30 ]; do
    [ $((i % 3)) -eq 0 ] && adb shell am start -n "$PKG/.MainActivity" >/dev/null 2>&1
    sleep 2
    S=$(sock_now) && [ -n "$S" ] && adb forward tcp:$PORT localabstract:"$S" >/dev/null 2>&1 && return 0
    i=$((i + 1))
  done
  rec "LAUNCH no devtools socket after 60s (pid: $(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r'))"
  return 1
}

shot() { adb exec-out screencap -p > "$OUT/naive-$1-$2.png" 2>/dev/null; }

# The gate's condition-6 rules ask for two things this script did not do: every screen captured at two
# densities, and a HOLLOW guard that fails a step whose before and after screen text are identical.
body() { CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs $PORT "(()=>((document.body.innerText||'').replace(/\\s+/g,' ').trim()))()" 2>/dev/null | tr -d '\r'; }

shot2() { # shot2 <step> <name>: 762x1508 and 1081x2209, then the device is put back
  adb shell wm size 762x1508 >/dev/null 2>&1 && adb shell wm density 320 >/dev/null 2>&1 && sleep 2
  adb exec-out screencap -p > "$OUT/naive-$1-$2-762x1508.png" 2>/dev/null
  adb shell wm size 1081x2209 >/dev/null 2>&1 && adb shell wm density 440 >/dev/null 2>&1 && sleep 2
  adb exec-out screencap -p > "$OUT/naive-$1-$2-1081x2209.png" 2>/dev/null
  adb shell wm size reset >/dev/null 2>&1; adb shell wm density reset >/dev/null 2>&1; sleep 1
  if [ ! -s "$OUT/naive-$1-$2-762x1508.png" ] || [ ! -s "$OUT/naive-$1-$2-1081x2209.png" ]; then
    rec "CAPTURE $1 $2 one of the two density captures is missing"
  fi
}

perm_reset() { # step 4 needs the Android dialog; an already-granted app never shows it
  adb shell pm revoke "$PKG" android.permission.POST_NOTIFICATIONS >/dev/null 2>&1 || true
  adb shell pm clear-permission-flags "$PKG" android.permission.POST_NOTIFICATIONS user-set user-fixed >/dev/null 2>&1 || true
  rec "PERMISSION reset before step 4: $(adb shell dumpsys package "$PKG" 2>/dev/null | grep -m1 POST_NOTIFICATIONS | tr -d '\r')"
}

net_on() { # a later step must never inherit airplane mode from an earlier one
  adb shell cmd connectivity airplane-mode disable >/dev/null 2>&1 || true
  adb shell settings put global airplane_mode_on 0 >/dev/null 2>&1 || true
  rec "NETWORK forced on (airplane mode disabled) before this step"
}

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

mark() { adb logcat -d 2>/dev/null | wc -l | tr -d ' '; }
slice_log() { # slice_log <n> <from-line>
  adb logcat -d 2>/dev/null | tail -n +"$2" > "$OUT/logcat-$1.txt" 2>/dev/null || true
}

# run_step <name> <n> [user] [pass]
run_step() {
  name="$1"; n="$2"
  from=$(mark)
  before=$(body)
  CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs $PORT "window.__naiveStep='$name';window.__naiveUser='${3:-$USER_NAME}';window.__naivePass='${4:-$USER_PASS}';'set'" >/dev/null 2>&1
  res=$(CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs $PORT @scripts/naive-drive.js 2>&1)
  code=$?
  rec "STEP $n $name exit=$code :: $(echo "$res" | head -c 4000)"
  # A step that matched nothing still prints ok:true and a pile of nulls - run 51522547379 came back
  # green that way, having measured the welcome screen ten times. Each step names the evidence it has
  # to produce; if none of it is there, the step did not run, and it fails with what was missing.
  case "$name" in
    onboard) need="pastOnboarding taps" ;;
    wall) need="guestExit" ;;
    blind) need="welcomeShown tapNext1 tapNext2 tapSkipOnCity" ;;
    cityskip) need="offersSkip offersNext tapSkip" ;;
    method) need="tapStart defaultMethod" ;;
    notify) need="tapped alertsAfter copy" ;;
    notify-after) need="permissionNow text" ;;
    signup) need="registerTab submitFull submitIncomplete codeModal" ;;
    codedismiss) need="modalPresent modalAfterTap saveButtonDisabled" ;;
    codedismiss-after-back) need="modalAfterBack" ;;
    where) need="stepGuess onOnboard signedIn" ;;
    signout) need="tapSignOut signedOut" ;;
    typo) need="submitGood submitTypo formPresent typoMessage" ;;
    recovery) need="tapLink submit codeFieldFound cardText" ;;
    offline) need="hasShell spinnerOnly" ;;
    *) need="" ;;
  esac
  hollow=$(printf '%s' "$res" | NEED="$need" python3 -c '
import json, os, sys
need = os.environ.get("NEED", "").split()
try:
    d = json.load(sys.stdin)
except Exception:
    print("UNPARSEABLE-RESULT")
    raise SystemExit(0)
if not isinstance(d, dict) or not need:
    raise SystemExit(0)
have = [k for k in need if d.get(k) not in (None, "", False, [], {})]
if not have:
    print("looked for " + ", ".join(need))
' 2>/dev/null)
  if [ -n "$hollow" ]; then
    rec "STEP $n $name HOLLOW no evidence: $hollow"
    code=1
  fi
  after=$(body)
  if [ -n "$before" ] && [ "$before" = "$after" ]; then
    rec "STEP $n $name HOLLOW the screen text is identical before and after (${#before} chars): the step did not change what a person would see"
    code=1
  fi
  rec "STEP $n $name text before/after: ${#before} -> ${#after} chars"
  echo "$res" > "$OUT/step-$n-$name.json"
  printf '%s' "$before" > "$OUT/text-$n-$name-before.txt"
  printf '%s' "$after"  > "$OUT/text-$n-$name-after.txt"
  shot "$n" "$name"
  shot2 "$n" "$name"
  slice_log "$n" "$from"
  sleep 1
  [ "$code" -ne 0 ] && FAILED=$((FAILED + 1))
  return $code
}

# ---------------------------------------------------------------- pre-flight: is the app in Arabic?
# Every selector in the pass is Arabic copy. A guest without the Arabic locale props opens the app in
# English, nothing matches, and the pass still reports ok - which is how run 51522547379 finished
# green in four minutes without leaving the welcome screen. Check the language before judging a step.
say "pre-flight: language"
fresh_install || exit 1
launch || exit 1
first=$(CDP_KEEP_INTRO=1 node scripts/cdp-eval.mjs $PORT "(()=>((document.body.innerText||'').replace(/\\s+/g,' ').trim()))()" 2>&1)
case "$first" in
  *"التالي"*|*"تخطي"*|*"متابعة"*) rec "PREFLIGHT the app is in Arabic" ;;
  *)
    rec "STOP the app is not in Arabic. The pass is written against Arabic copy, so every selector would miss and every step would report success having done nothing. First screen said: $(echo "$first" | head -c 300)"
    exit 1
    ;;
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

# ---------------------------------------------------------------- guest choice, before anything is judged
# Until the guest choice is made the app renders AuthGate for EVERY route (App.tsx:647,
# needsAuth = !guest && session.status !== 'in'), so a pass that never chooses it measures the account
# wall for every remaining step - run 51528819089 did exactly that from step 4 onward.
say "guest choice"
run_step wall 3b
grep -q 'wall-with-no-guest-exit' "$OUT/step-3b-wall.json" 2>/dev/null && { rec "STEP 3b the account wall offered no guest exit"; FAILED=$((FAILED + 1)); }

# ---------------------------------------------------------------- step 4: deny notifications
say "step 4: deny the notification permission"
perm_reset
run_step notify 4
# The WebView has no Notification API, so the page cannot say whether Android granted the permission:
# ask the device. A dialog nobody can see is not a dialog that did not appear.
perm=$(adb shell dumpsys package "$PKG" 2>/dev/null | grep -A2 -i 'POST_NOTIFICATIONS' | tr -d '\r' | tr '\n' ' ')
rec "PERMISSION after the enable tap: ${perm:-no POST_NOTIFICATIONS line in dumpsys package}"
deny_dialog
run_step notify-after 4b
perm2=$(adb shell dumpsys package "$PKG" 2>/dev/null | grep -A2 -i 'POST_NOTIFICATIONS' | tr -d '\r' | tr '\n' ' ')
rec "PERMISSION after the deny: ${perm2:-no POST_NOTIFICATIONS line in dumpsys package}"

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
# Step 6 reinstalls, which drops the app back at onboarding and back to the account wall: take the
# guest path again before step 7, or every step after this one measures the wrong screen.
run_step onboard 6d
grep -qE '"pastOnboarding": ?false' "$OUT/step-6d-onboard.json" 2>/dev/null && { rec "STEP 6d onboarding was not completed: the app is still on the welcome card"; FAILED=$((FAILED + 1)); }
run_step wall 6e
grep -q 'wall-with-no-guest-exit' "$OUT/step-6e-wall.json" 2>/dev/null && { rec "STEP 6d the account wall offered no guest exit"; FAILED=$((FAILED + 1)); }

# ---------------------------------------------------------------- step 7: sign out, then a typo
net_on
say "step 7: sign out and mistype the password"
if ! grep -q '"signedIn":true' "$OUT/step-5-signup.json" 2>/dev/null; then
  rec "STEP 7 setup: the UI signup did not leave a session; provisioning a throwaway account instead"
  if node scripts/ci-account.mjs create --out "$RUNNER_TEMP/naive-account.json" > "$OUT/ci-account.txt" 2>&1; then
    ACCOUNT_JSON="$RUNNER_TEMP/naive-account.json"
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

# ---------------------------------------------------------------- cleanup
# The app's own delete screen is NOT exercised in this pass, and pretending otherwise made a good run
# read as a failure: step 6 reinstalls, which wipes the session step 5 created, so by this point the app
# is a guest with no account and no delete entry to find (run 51534157198, step 10 HOLLOW). That screen
# needs a run of its own - sign up, then delete, with no reinstall in between.
# What this run must still do is leave nothing behind, so it deletes the account the signup created
# through the RPC, with the credentials the pass itself knows, and then proves it with a sign-in.
say "cleanup: delete the account the signup created"
rec "CLEANUP the app's own delete screen is not exercised here: step 6's reinstall removes the session, so that screen needs a run of its own"
del=$(python3 - "$USER_NAME" "$USER_PASS" <<'DELACCOUNT'
import json, os, sys, urllib.request
u, p = sys.argv[1], sys.argv[2]
URL = os.environ.get("YQ_SUPABASE_URL", "https://hyzpqafzqhnabddbpsuh.supabase.co")
KEY = os.environ.get("YQ_SUPABASE_KEY", "sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy")

def post(path, body, tok=None):
    h = {"apikey": KEY, "content-type": "application/json"}
    if tok:
        h["authorization"] = "Bearer " + tok
    req = urllib.request.Request(URL + path, data=json.dumps(body).encode(), headers=h)
    try:
        return json.loads(urllib.request.urlopen(req).read().decode())
    except Exception as e:
        return {"error": str(e)}

def signin():
    return post("/auth/v1/token?grant_type=password", {"email": u + "@users.yaqeen.app", "password": p}).get("access_token")

tok = signin()
if not tok:
    print("no-session (the signup left no account to delete)")
else:
    print("delete returned " + json.dumps(post("/rest/v1/rpc/delete_my_account", {"p_confirm": "DELETE"}, tok)))
    print("verify: " + ("STILL EXISTS" if signin() else "GONE"))
DELACCOUNT
)
rec "CLEANUP $del"

# A provisioned account is deleted by the tool that made it, not by the app's UI: the app was not even
# signed in when the fallback fired in run 51522547379, and the account survived the run.
if [ -n "${ACCOUNT_JSON:-}" ] && [ -f "$ACCOUNT_JSON" ]; then
  if node scripts/ci-account.mjs delete --in "$ACCOUNT_JSON" >> "$OUT/ci-account.txt" 2>&1; then
    rec "CLEANUP ci-account deleted $USER_NAME"
  else
    rec "CLEANUP ci-account could NOT delete $USER_NAME - see artifacts/ci-account.txt"
    FAILED=$((FAILED + 1))
  fi
fi
# The verdict is about the accounts' state AFTER every delete, and it covers both accounts this pass can
# create: the one the signup made and, if it fired, the one ci-account provisioned. Run 51528819089 was
# marked red by a grep over a verify that ran before the delete, and a check that cannot reach the server
# must say so rather than count as gone.
# One unreachable moment is not proof an account is gone: the check is retried four times, five
# seconds apart, before it is reported as unverified.
final=""
attempt=1
while [ "$attempt" -le 4 ]; do
  final=$(python3 - "$USER_NAME" "$USER_PASS" "${ACCOUNT_JSON:-}" <<'FINALCHECK'
import json, os, sys, urllib.request
URL = os.environ.get("YQ_SUPABASE_URL", "https://hyzpqafzqhnabddbpsuh.supabase.co")
KEY = os.environ.get("YQ_SUPABASE_KEY", "sb_publishable_xDPoBNzljXcavPzX6Cwxhg_klUiT3uy")
accts = [(sys.argv[1], sys.argv[2])]
extra = sys.argv[3] if len(sys.argv) > 3 else ""
if extra and os.path.exists(extra):
    a = json.load(open(extra))
    accts.append((a["username"], a["password"]))

def state(u, pw):
    req = urllib.request.Request(URL + "/auth/v1/token?grant_type=password",
        data=json.dumps({"email": u + "@users.yaqeen.app", "password": pw}).encode(),
        headers={"apikey": KEY, "content-type": "application/json"})
    try:
        body = json.loads(urllib.request.urlopen(req).read().decode())
    except Exception:
        return "UNVERIFIED"
    return "STILL EXISTS" if body.get("access_token") else "GONE"

for u, pw in accts:
    print(u + ": " + state(u, pw))
FINALCHECK
)
  case "$final" in
    *"UNVERIFIED"*) rec "CLEANUP final check attempt $attempt could not reach the server"; sleep 5; attempt=$((attempt + 1)) ;;
    *) break ;;
  esac
done
rec "CLEANUP final check: $(echo "$final" | tr '\n' ' ')"
case "$final" in
  *"STILL EXISTS"*) rec "CLEANUP an account survives its own deletion"; FAILED=$((FAILED + 1)) ;;
  *"UNVERIFIED"*)   rec "CLEANUP the final check could not reach the server, so no account is proven gone"; FAILED=$((FAILED + 1)) ;;
esac

adb logcat -d > "$OUT/logcat-full.txt" 2>/dev/null || true
if [ "$FAILED" -gt 0 ]; then
  rec "FAIL $FAILED step(s) came back with no evidence or could not be cleaned up"
  say "done with failures"
  exit 1
fi
rec "DONE artifacts: $OUT"
say "done"
