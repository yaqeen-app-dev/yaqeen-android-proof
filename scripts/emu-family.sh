#!/bin/sh
# The family-account rows, on the device, through the app's own buttons.
#
# Six things a person does with a family account, each one proved by pressing the app's controls and
# reading the screen back: the role chooser, a guardian linking a child by typing the child's code, the
# three summary numbers both sides see, the family board in both directions (a member can read it and has
# nothing to write with), a member seeing who added them and stopping the sharing, and the wrong-code
# lockout with its delay ramp.
#
# What is setup and not proof, said plainly: the child's account is created and its first code requested
# over the API before the guardian phase (scripts/family-child-setup.mjs). Every action the rows judge -
# the tab, the row, the role button, the code field, «اربط», the board textarea, «احفظ», «أنشئ رمزاً»,
# «إيقاف المشاركة» and its confirmation - is a press on a rendered control, and the evidence each row
# asserts is text the app put on screen.
#
# A row here is PASS only when its own step reports ok and the phrase that proves the screen is in the
# artifact. Any row whose step is missing from the artifact fails, so a script that dies early cannot
# leave green rows behind it.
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

famfield() { # file step phrase  -> prints that step and exits 0 only when ok and the phrase is in it
  node -e '
    const fs = require("fs");
    let j = {};
    // cdp-eval prints the value on the first line and, when that value says ok:false, a second
    // diagnostic line after it. Parse the first line so a red row is judged on its own step and not
    // on the harness note that follows it (run 48473559209 read every artifact as unreadable).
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

say "family rows: opening the devtools socket"
sock_family || { echo "family: no devtools socket, the family rows cannot run" >> artifacts/flow-debug.txt; }

# ---- setup: the second account (the child) and its first code, over the API ----
CHILD_JSON="${RUNNER_TEMP:-/tmp}/family-child.json"
node scripts/family-child-setup.mjs create --out "$CHILD_JSON" > artifacts/family-child.txt 2>&1
cat artifacts/family-child.txt
read_child() { node -e 'try{console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))[process.argv[2]]||"")}catch(e){console.log("")}' "$CHILD_JSON" "$1"; }
CHILD_CODE=$(read_child code)
CHILD_USER=$(read_child username)
CHILD_PASS=$(read_child password)
GUARD_USER=${YQ_E2E_USER:-}
GUARD_PASS=${YQ_E2E_PASS:-}
say "child account created: ${CHILD_USER:-none}; guardian is the run's own account: ${GUARD_USER:-none}"

# ---- phase 1: the guardian, already signed in by the flow ----
say "guardian phase"
subst scripts/cdp-family-guardian.js artifacts/family-guardian.js "__CHILD_CODE__=$CHILD_CODE"
node scripts/cdp-eval.mjs "$PORT" @artifacts/family-guardian.js > artifacts/family-guardian.json 2>&1
head -c 1600 artifacts/family-guardian.json; echo
row family_recovery_code_card_cleared artifacts/family-guardian.json recovery_code_gate ""
row family_screen_opens_from_the_more_list artifacts/family-guardian.json family_screen_opens "الطرفان يريان أرقاماً عامة فقط"
row family_role_choice_shows_the_guardian_half artifacts/family-guardian.json role_choice_shows_the_guardian_half "اربط"
row family_guardian_links_child_by_typing_the_code artifacts/family-guardian.json guardian_links_child "أيام مواظبة"
row family_guardian_sees_the_childs_three_numbers artifacts/family-guardian.json guardian_links_child "صلوات هذا الأسبوع"
row family_guardian_writes_board_line_and_reads_it artifacts/family-guardian.json guardian_writes_board "حُفظ. يراه كل من في العائلة"
row family_wrong_code_delay_ramp artifacts/family-guardian.json wrong_code_delay_ramp ":wrong"
row family_wrong_code_lockout_shows_and_disables artifacts/family-guardian.json wrong_code_lockout "محاولات كثيرة"

# ---- phase 2: the child signs in on the same device, through the app's form ----
say "switching to the child account"
subst scripts/cdp-family-switch.js artifacts/family-switch-child.js "__USER__=$CHILD_USER" "__PASS__=$CHILD_PASS"
node scripts/cdp-eval.mjs "$PORT" @artifacts/family-switch-child.js > artifacts/family-switch-child.json 2>&1
head -c 900 artifacts/family-switch-child.json; echo
row family_switch_account_through_the_app artifacts/family-switch-child.json signed_in "the session now belongs to the account that was typed"

say "member phase"
node scripts/cdp-eval.mjs "$PORT" @scripts/cdp-family-member.js > artifacts/family-member.json 2>&1
head -c 1600 artifacts/family-member.json; echo
row family_child_recovery_code_card_cleared artifacts/family-member.json recovery_code_gate ""
row family_child_makes_a_code_on_the_device artifacts/family-member.json child_makes_a_code "a code is on screen"
row family_member_sees_who_added_them artifacts/family-member.json member_sees_the_guardian "أولياء الأمر المرتبطون"
row family_member_sees_the_guardians_three_numbers artifacts/family-member.json member_sees_the_guardian "الختمة"
row family_member_reads_the_board_and_cannot_write artifacts/family-member.json member_reads_board_and_cannot_write "اللهم اجمعنا على طاعتك في هذه العائلة"
row family_member_stops_sharing_and_the_link_is_gone artifacts/family-member.json member_stops_sharing "يوقف الأرقام فوراً"

# ---- put the device back on the run's own account so nothing after this runs as the child ----
if [ -n "$GUARD_USER" ]; then
  say "switching back to the run's account"
  subst scripts/cdp-family-switch.js artifacts/family-switch-back.js "__USER__=$GUARD_USER" "__PASS__=$GUARD_PASS"
  node scripts/cdp-eval.mjs "$PORT" @artifacts/family-switch-back.js > artifacts/family-switch-back.json 2>&1
  head -c 900 artifacts/family-switch-back.json; echo
  row family_session_returns_to_the_runs_account artifacts/family-switch-back.json signed_in "the session now belongs to the account that was typed"
fi

# ---- take the child's account back down ----
node scripts/family-child-setup.mjs delete --in "$CHILD_JSON" > artifacts/family-child-delete.txt 2>&1 || true
cat artifacts/family-child-delete.txt
say "family rows done"
