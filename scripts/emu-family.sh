#!/bin/sh
# The family-account rows, on the device, through the app's own buttons and its own forms.
#
# Six things a person does with a family account, each one proved by pressing the app's controls and
# reading the screen back: the role chooser, a guardian linking a child by typing the child's code, the
# three summary numbers both sides see, the family board in both directions (a member can read it and has
# nothing to write with), a member seeing who added them and stopping the sharing, and the wrong-code
# lockout with its delay ramp.
#
# Both accounts are created through the app's own sign-up form, with a first name typed into it, so the
# name on each card is the name that person typed and not the app's fallback. Each account also records
# five real prayers on the prayer screen and presses «زامن الآن», so the other side's card carries a
# number that is not zero. Nothing here writes progress or a session by hand: every figure and every name
# the rows judge came from a press on a rendered control.
#
# A row is PASS only when its own step reports ok and the phrase that proves the screen is in the
# artifact, so a script that dies early fails the rows after it instead of leaving green lines.
set -u
OUT=artifacts/flow.txt
PKG=com.yaqeen.app
PORT=9242
ADB_BIN=$(command -v adb)
adb() { timeout 60 "$ADB_BIN" "$@"; }
say() { echo "[family $(date -u +%H:%M:%S)] $*"; }

sock_family() {
  P=$(adb shell pidof $PKG | tr -d '\r')
  [ -z "$P" ] && return 1
  S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
  [ -n "$S" ] || return 1
  adb forward tcp:$PORT localabstract:$S >/dev/null 2>&1
}

subst() { # src dst KEY=VALUE...
  node -e 'const fs=require("fs");let s=fs.readFileSync(process.argv[1],"utf8");for(const kv of process.argv.slice(3)){const i=kv.indexOf("=");s=s.split(kv.slice(0,i)).join(kv.slice(i+1));}fs.writeFileSync(process.argv[2],s)' "$@"
}

srvmarks() { # file -> 0 when the account's server copy of prayerLog holds five or more marks
  node -e '
    const fs = require("fs");
    let j = {};
    try { j = JSON.parse(fs.readFileSync(process.argv[1], "utf8").split("\n")[0]); } catch (e) { console.log("the server artifact is unreadable"); process.exit(1); }
    const v = (j && j.value) || {};
    const n = Object.values(v).reduce((a, l) => a + (Array.isArray(l) ? l.length : 0), 0);
    console.log("the server copy holds " + n + " prayer marks: " + JSON.stringify(v).slice(0, 200));
    process.exit(n >= 5 ? 0 : 1);
  ' "$1"
}

rowsh() { # name command... -> PASS when the command exits 0
  _n=$1
  shift
  if "$@" > /tmp/family-rowsh.txt 2>&1; then
    cat /tmp/family-rowsh.txt
    echo "PASS $_n" >> "$OUT"
  else
    cat /tmp/family-rowsh.txt
    echo "FAIL $_n" >> "$OUT"
  fi
}

famfield() { # file step phrase -> prints that step, exits 0 only when ok and the phrase is in it
  node -e '
    const fs = require("fs");
    let j = {};
    // cdp-eval prints the value on the first line and a diagnostic line after it when that value says
    // ok:false; parse the first line so a red row is judged on its own step.
    const raw = fs.readFileSync(process.argv[1], "utf8").split("\n")[0];
    try { j = JSON.parse(raw); }
    catch (e) { console.log("the family artifact is unreadable: " + e.message); process.exit(1); }
    const s = (j.steps || {})[process.argv[2]];
    if (!s) { console.log("no step " + process.argv[2] + "; steps present: " + Object.keys(j.steps || {}).join(",")); process.exit(1); }
    const flat = JSON.stringify(s);
    console.log(process.argv[2] + ": " + flat.slice(0, 800));
    process.exit(s.ok === true && flat.includes(process.argv[3]) ? 0 : 1);
  ' "$1" "$2" "$3"
}

row() { # name artifact step phrase
  _n=$1
  if famfield "$2" "$3" "$4"; then
    echo "PASS $_n" >> "$OUT"
  else
    echo "FAIL $_n" >> "$OUT"
    { echo "== FAIL $_n"; famfield "$2" "$3" "$4" 2>&1 | tail -20; } >> artifacts/flow-fails.txt 2>/dev/null
  fi
  adb exec-out screencap -p > "artifacts/flow-$_n.png" 2>/dev/null || true
}

field() { # file step key -> prints one field of one step
  node -e '
    const fs = require("fs");
    let j = {};
    try { j = JSON.parse(fs.readFileSync(process.argv[1], "utf8").split("\n")[0]); } catch (e) { console.log(""); process.exit(0); }
    const s = (j.steps || {})[process.argv[2]] || {};
    console.log(s[process.argv[3]] == null ? "" : String(s[process.argv[3]]));
  ' "$1" "$2" "$3"
}

say "family rows: opening the devtools socket"
sock_family || { echo "family: no devtools socket, the family rows cannot run" >> artifacts/flow-debug.txt; }

# The two accounts are made here and typed into the app, never created over the API: an account made over
# the API has an empty profile name, which is exactly the fallback these rows exist to rule out.
STAMP=$(date +%s)
CHILD_USER="fam.kid.$STAMP"
CHILD_PASS="Fk${STAMP}yaq9!"
GUARD_USER="fam.dad.$STAMP"
GUARD_PASS="Fd${STAMP}yaq9!"
CHILD_NAME="سارة"
GUARD_NAME="حمد"
RUN_USER=${YQ_E2E_USER:-}
RUN_PASS=${YQ_E2E_PASS:-}
say "child ${CHILD_USER}, guardian ${GUARD_USER}, run account ${RUN_USER:-none}"

# This script makes two accounts every run and, until now, deleted neither: that is where the
# fam.dad/fam.kid rows in production came from. The cleanup runs on any exit, not on the happy path,
# because a failing run is exactly the one that leaves an account behind.
cleanup_family() {
  sh scripts/ci-delete-account.sh "$CHILD_USER" "$CHILD_PASS" || echo "family cleanup: child ${CHILD_USER} not deleted"
  sh scripts/ci-delete-account.sh "$GUARD_USER" "$GUARD_PASS" || echo "family cleanup: guardian ${GUARD_USER} not deleted"
}
trap cleanup_family EXIT INT TERM

# ---- the child: sign up through the app's own form ----
say "session before the family rows"
node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-session.js > artifacts/family-session-before.json 2>&1
head -c 400 artifacts/family-session-before.json; echo
say "child sign-up"
subst scripts/cdp-family-signup.js artifacts/family-signup-child.js \
  "__FIRST__=$CHILD_NAME" "__FAMILY__=تجربة" "__USER__=$CHILD_USER" "__PASS__=$CHILD_PASS" "__AGE__=minor"
node scripts/cdp-eval.mjs "$PORT" @artifacts/family-signup-child.js > artifacts/family-signup-child.json 2>&1
head -c 900 artifacts/family-signup-child.json; echo
row family_child_signs_up_through_the_app artifacts/family-signup-child.json account_created "the session belongs to the account that was just typed"
row family_child_recovery_code_saved artifacts/family-signup-child.json recovery_saved "the recovery card is gone"
node scripts/mark-test-account.mjs --user "$CHILD_USER" --pass "$CHILD_PASS" > artifacts/family-child-istest.txt 2>&1 || true
cat artifacts/family-child-istest.txt

# ---- the child makes the code on the device ----
say "child makes a code"
node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-family-code.js > artifacts/family-code.json 2>&1
head -c 900 artifacts/family-code.json; echo
row family_screen_opens_from_the_more_list artifacts/family-code.json family_screen_opens "الطرفان يريان أرقاماً عامة فقط"
row family_role_choice_shows_the_child_half artifacts/family-code.json role_choice_shows_the_child_half "أنشئ رمزاً"
row family_child_makes_a_code_on_the_device artifacts/family-code.json child_makes_a_code "a code is on screen"
CHILD_CODE=$(field artifacts/family-code.json child_makes_a_code code)
say "child code read from the screen: ${#CHILD_CODE} characters"

# ---- the child records five real prayers and syncs ----
say "child prays and syncs"
node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-family-pray.js > artifacts/family-pray-child.json 2>&1
head -c 900 artifacts/family-pray-child.json; echo
row family_child_prays_five_times artifacts/family-pray-child.json prayers_marked "سلسلة"
row family_child_syncs_the_prayers artifacts/family-pray-child.json synced '"synced":true'
# The button a person presses must not take the prayers away again: the same Account screen is read before
# and after it, and the count has to be the same and not zero.
row family_child_prayers_survive_the_sync_button artifacts/family-pray-child.json synced '"survived":true'
# And the account's own copy has to hold them, read from outside the app.
sleep 8
YQ_E2E_USER="$CHILD_USER" YQ_E2E_PASS="$CHILD_PASS" node scripts/sync-server.mjs get prayerLog > artifacts/family-child-server-prayerLog.txt 2>&1
cat artifacts/family-child-server-prayerLog.txt
rowsh family_child_prayers_reach_the_server srvmarks artifacts/family-child-server-prayerLog.txt

# ---- the guardian: sign up through the app's own form ----
say "guardian sign-up"
subst scripts/cdp-family-signup.js artifacts/family-signup-guardian.js \
  "__FIRST__=$GUARD_NAME" "__FAMILY__=تجربة" "__USER__=$GUARD_USER" "__PASS__=$GUARD_PASS" "__AGE__=adult"
node scripts/cdp-eval.mjs "$PORT" @artifacts/family-signup-guardian.js > artifacts/family-signup-guardian.json 2>&1
head -c 900 artifacts/family-signup-guardian.json; echo
row family_guardian_signs_up_through_the_app artifacts/family-signup-guardian.json account_created "the session belongs to the account that was just typed"
row family_guardian_recovery_code_saved artifacts/family-signup-guardian.json recovery_saved "the recovery card is gone"
node scripts/mark-test-account.mjs --user "$GUARD_USER" --pass "$GUARD_PASS" > artifacts/family-guardian-istest.txt 2>&1 || true
cat artifacts/family-guardian-istest.txt

# ---- the guardian records five real prayers and syncs ----
say "guardian prays and syncs"
node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-family-pray.js > artifacts/family-pray-guardian.json 2>&1
head -c 900 artifacts/family-pray-guardian.json; echo
row family_guardian_prays_five_times artifacts/family-pray-guardian.json prayers_marked "سلسلة"
row family_guardian_syncs_the_prayers artifacts/family-pray-guardian.json synced '"synced":true'
row family_guardian_prayers_survive_the_sync_button artifacts/family-pray-guardian.json synced '"survived":true'
sleep 8
YQ_E2E_USER="$GUARD_USER" YQ_E2E_PASS="$GUARD_PASS" node scripts/sync-server.mjs get prayerLog > artifacts/family-guardian-server-prayerLog.txt 2>&1
cat artifacts/family-guardian-server-prayerLog.txt
rowsh family_guardian_prayers_reach_the_server srvmarks artifacts/family-guardian-server-prayerLog.txt

# ---- the guardian half: role, the child's code, the child's name and numbers, the board, the lockout ----
say "guardian phase"
subst scripts/cdp-family-guardian.js artifacts/family-guardian.js "__CHILD_CODE__=$CHILD_CODE" "__CHILD_NAME__=$CHILD_NAME"
node scripts/cdp-eval.mjs "$PORT" @artifacts/family-guardian.js > artifacts/family-guardian.json 2>&1
head -c 1600 artifacts/family-guardian.json; echo
row family_role_choice_shows_the_guardian_half artifacts/family-guardian.json role_choice_shows_the_guardian_half "اربط"
row family_guardian_links_child_by_typing_the_code artifacts/family-guardian.json guardian_links_child "أيام مواظبة"
row family_guardian_sees_the_childs_real_name artifacts/family-guardian.json guardian_links_child "$CHILD_NAME"
row family_guardian_sees_the_childs_real_numbers artifacts/family-guardian.json guardian_links_child "/٣٥"
row family_guardian_writes_board_line_and_reads_it artifacts/family-guardian.json guardian_writes_board "حُفظ. يراه كل من في العائلة"
row family_wrong_code_delay_ramp artifacts/family-guardian.json wrong_code_delay_ramp ":wrong"
row family_wrong_code_lockout_shows_and_disables artifacts/family-guardian.json wrong_code_lockout "محاولات كثيرة"

# ---- the child's own session: who added them, the board, no write control, and leaving ----
say "switching to the child account"
subst scripts/cdp-family-switch.js artifacts/family-switch-child.js "__USER__=$CHILD_USER" "__PASS__=$CHILD_PASS"
node scripts/cdp-eval.mjs "$PORT" @artifacts/family-switch-child.js > artifacts/family-switch-child.json 2>&1
head -c 900 artifacts/family-switch-child.json; echo
row family_switch_account_through_the_app artifacts/family-switch-child.json signed_in "the session now belongs to the account that was typed"

say "member phase"
subst scripts/cdp-family-member.js artifacts/family-member.js "__GUARD_NAME__=$GUARD_NAME"
node scripts/cdp-eval.mjs "$PORT" @artifacts/family-member.js > artifacts/family-member.json 2>&1
head -c 1600 artifacts/family-member.json; echo
row family_member_sees_who_added_them artifacts/family-member.json member_sees_the_guardian "$GUARD_NAME"
row family_member_sees_the_guardians_real_numbers artifacts/family-member.json member_sees_the_guardian "/٣٥"
row family_member_reads_the_board_and_cannot_write artifacts/family-member.json member_reads_board_and_cannot_write "اللهم اجمعنا على طاعتك في هذه العائلة"
row family_member_stops_sharing_and_the_link_is_gone artifacts/family-member.json member_stops_sharing "يوقف الأرقام فوراً"

# ---- put the device back on the run's own account so nothing after this runs as a family account ----
if [ -n "$RUN_USER" ]; then
  say "switching back to the run's account"
  subst scripts/cdp-family-switch.js artifacts/family-switch-back.js "__USER__=$RUN_USER" "__PASS__=$RUN_PASS"
  node scripts/cdp-eval.mjs "$PORT" @artifacts/family-switch-back.js > artifacts/family-switch-back.json 2>&1
  head -c 900 artifacts/family-switch-back.json; echo
  row family_session_returns_to_the_runs_account artifacts/family-switch-back.json signed_in "the session now belongs to the account that was typed"
fi

say "family rows done"
