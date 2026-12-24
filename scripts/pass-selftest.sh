#!/bin/sh
# Self-test for the naive pass itself.
#
# Why this exists: the pass has two authors now, and a good-faith rewrite on 24 Dec (49b2e32) silently
# dropped six fixes that had each cost a run to find - the escaping strip, the exit-screen comparison, the
# framework-ready wait, the package check, the launch diagnostics, and the session-based signedIn. The next
# run then died in two minutes on the first of them, on an app that was rendering Arabic perfectly. A grep
# per invariant would have caught that before the emulator booted.
#
# Two jobs:
#   1. invariants - one distinctive line per thing the pass must keep. Missing means the pass is not the pass.
#   2. negatives  - the assertions the pass trusts are extracted from the shipped file and driven with
#                   inputs that must make them fail. An assertion nobody has seen fail is not evidence, and
#                   an assertion that cannot fail is the place a broken gate hides.
#
# Usage: pass-selftest.sh [--prove]
#   --prove  remove each invariant from a copy, one at a time, and require the check to notice. This is the
#            proof that the self-test can fail; without it a green self-test means nothing.
set -u

SELFTEST_FAIL=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; SELFTEST_FAIL=$((SELFTEST_FAIL+1)); }

# ---------------------------------------------------------------- invariants
# file ~ present|absent ~ literal text ~ what it protects
invariants() {
  cat <<'EOF'
scripts/naive.sh~present~LANGFLAT=$(printf '%s' "$LANGCHECK" | tr -d '\\')~the locale gate strips the bridge's escaping before matching (false STOP in 51572886711 and 51581471718)
scripts/naive.sh~present~sc[-1].get('body')~the hollow check compares exit screens, not entry screens (933f91f)
scripts/naive.sh~present~READY after locale:~the framework-ready wait after the locale restart (51570832737, 51571458533)
scripts/naive.sh~present~INSTALL the package is not known to the framework~the package check after a successful install (51571458533)
scripts/naive.sh~present~launch-focus.txt~the launch diagnostics written when no devtools socket appears (51570832737)
scripts/naive.sh~present~./passpreflight.sh "$APK" "$EXPECT" naive~the preflight is actually called from the pass
scripts/naive.sh~present~trap 'sh scripts/ci-delete-account.sh~the account is deleted on any exit, including failure and SIGTERM
scripts/naive.sh~present~FAILED=$((FAILED+1))~an assertion failure is counted as a failure, not as a hollow step
scripts/naive.sh~present~FAIL $FAILED assertion(s)~the final line reports hollow steps and failed assertions separately
scripts/ci-account.mjs~present~('zz-ci-' + Date.now()~the account generator mints the reserved prefix
scripts/ci-account.mjs~absent~is_test: true~no is_test write the guard forbids anyway (403 in 51583278523)
scripts/naive.sh~present~ASSERTED="4c 4e 5b 5c"~the steps measured by their own assertion are declared
scripts/naive.sh~present~assert_ok 5b~5b's own verdict is read by the shell
scripts/naive.sh~present~assert_ok 5c~5c's own verdict is read by the shell
scripts/naive.sh~present~verdict_refused "$OUT/step-4c-notify-after.json"~4c's verdict comes from the device plus the app's claim
scripts/naive.sh~present~verdict_granted "$OUT/step-4e-notify-after.json"~4e's verdict comes from the device plus the app's claim
scripts/naive.sh~present~USER_NAME="${NAIVE_USER:-zz_naive_111}"~the account name is per run, not a shared constant
scripts/naive.sh~absent~USER_NAME=zz_naive_111~no bare constant account name (two runs would share one account)
scripts/naive.sh~present~localStorage.getItem('yaqeen.auth')~signedIn reads the stored token
scripts/naive-drive.js~present~localStorage.getItem('yaqeen.auth')~signedIn reads the stored token
scripts/naive-drive.js~present~out.messageAfterFull~the signup step records what the app said after the full submit
scripts/naive-drive.js~present~out.filledValues~the signup step records what the fields hold before submitting
scripts/naive-drive.js~absent~out.signedIn = /~signedIn is not decided by the screen (7b typo and 9b where read signed in with no account copy on screen)
.github/workflows/naive.yml~present~          NAIVE_USER: zz_naive_${{ github.run_id }}~the workflow gives each run its own account name, on the pass step
.github/workflows/naive.yml~present~mkdir -p artifacts~artifacts/ exists before the console is teed into it (51581471718 lost its console)
EOF
}

check_one() { # check_one <file> <present|absent> <literal> <desc>
  f=$1; mode=$2; pat=$3; desc=$4
  if [ ! -f "$f" ]; then bad "$desc [$f does not exist]"; return; fi
  if [ "$mode" = present ]; then
    if grep -qF -- "$pat" "$f"; then ok "$desc"; else bad "$desc [missing from $f: $pat]"; fi
  else
    if grep -qF -- "$pat" "$f"; then bad "$desc [forbidden text present in $f: $pat]"; else ok "$desc"; fi
  fi
}

check_all() { # check_all <root>
  root=$1
  invariants | while IFS='~' read -r f mode pat desc; do
    [ -z "$f" ] && continue
    check_one "$root/$f" "$mode" "$pat" "$desc"
  done
}

# the mkdir has to come BEFORE the tee, not merely exist
check_order() { # check_order <root>
  y=$1/.github/workflows/naive.yml
  a=$(grep -n 'mkdir -p artifacts' "$y" 2>/dev/null | head -1 | cut -d: -f1)
  b=$(grep -n 'tee artifacts/naive-console.txt' "$y" 2>/dev/null | head -1 | cut -d: -f1)
  if [ -z "$a" ]; then bad "the workflow makes artifacts/ before the tee [no mkdir line]"; return; fi
  if [ -z "$b" ]; then bad "the workflow makes artifacts/ before the tee [no tee line]"; return; fi
  if [ "$a" -lt "$b" ]; then ok "the workflow makes artifacts/ before the tee (line $a before $b)"
  else bad "the workflow makes artifacts/ before the tee [mkdir on line $a, tee on line $b]"; fi
}

# ---------------------------------------------------------------- negatives
# The verdict functions are extracted from the shipped pass and driven here, so what is tested is the text
# that will run on the device, not a copy of it.
extract() { # extract <root> <marker> <out>
  sed -n "/selftest-extract begin: $2/,/selftest-extract end/p" "$1/scripts/naive.sh" > "$3"
  if ! grep -q "$2" "$3" 2>/dev/null && ! grep -q '()' "$3"; then
    bad "could not extract the $2 block from scripts/naive.sh"
    return 1
  fi
  return 0
}

run_negatives() { # run_negatives <root>
  T=$(mktemp -d)
  HOLLOW=0
  FAILED=0
  OUT=$T
  rec() { echo "     pass said: $*"; }
  if ! extract "$1" 'permission verdicts' "$T/verdicts.sh"; then rm -rf "$T"; return; fi
  if ! extract "$1" 'assert_ok' "$T/assert.sh"; then rm -rf "$T"; return; fi
  if ! grep -q 'verdict_refused()' "$T/verdicts.sh" || ! grep -q 'verdict_granted()' "$T/verdicts.sh"; then
    bad "the extracted permission block does not define both verdict functions"; rm -rf "$T"; return
  fi
  if ! grep -q 'assert_ok()' "$T/assert.sh"; then bad "the extracted block does not define assert_ok"; rm -rf "$T"; return; fi
  . "$T/verdicts.sh"
  . "$T/assert.sh"

  # 4c, refused: the app claiming notifications are on while the device says they are not must FAIL
  echo '{"claimsOn":true}' > "$T/claims.json"
  echo '{"claimsOn":false}' > "$T/noclaims.json"
  HOLLOW=0; FAILED=0; verdict_refused "$T/claims.json" 'POST_NOTIFICATIONS: granted=false' > "$T/o1" 2>&1
  grep -q 'FAIL 4c' "$T/o1" && [ "$FAILED" -eq 1 ] && ok "4c fails when the app claims notifications on with the permission refused" || bad "4c did not fail on a false claim (hollow=$HOLLOW)"
  HOLLOW=0; FAILED=0; verdict_refused "$T/noclaims.json" 'POST_NOTIFICATIONS: granted=false' > "$T/o2" 2>&1
  grep -q 'PASS 4c' "$T/o2" && [ "$FAILED" -eq 0 ] && [ "$HOLLOW" -eq 0 ] && ok "4c passes when the app does not claim it" || bad "4c did not pass on the honest case"
  HOLLOW=0; FAILED=0; verdict_refused "$T/noclaims.json" 'POST_NOTIFICATIONS: granted=true' > "$T/o3" 2>&1
  grep -q 'FAIL 4c' "$T/o3" && [ "$FAILED" -eq 1 ] && ok "4c fails when the permission reads granted in the refusal half" || bad "4c did not fail when the permission was granted (hollow=$HOLLOW)"

  # 4e, granted: a pm grant that did not take must FAIL
  HOLLOW=0; FAILED=0; verdict_granted "$T/claims.json" 'POST_NOTIFICATIONS: granted=false' > "$T/o4" 2>&1
  grep -q 'FAIL 4e' "$T/o4" && [ "$FAILED" -eq 1 ] && ok "4e fails when pm grant did not take" || bad "4e did not fail when the grant did not take (hollow=$HOLLOW)"
  HOLLOW=0; FAILED=0; verdict_granted "$T/claims.json" 'POST_NOTIFICATIONS: granted=true' > "$T/o5" 2>&1
  grep -q 'PASS 4e' "$T/o5" && [ "$FAILED" -eq 0 ] && [ "$HOLLOW" -eq 0 ] && ok "4e passes when the device granted it and the app says so" || bad "4e did not pass on the honest case"
  HOLLOW=0; FAILED=0; verdict_granted "$T/noclaims.json" 'POST_NOTIFICATIONS: granted=true' > "$T/o6" 2>&1
  grep -q 'NOTE 4e' "$T/o6" && [ "$FAILED" -eq 0 ] && [ "$HOLLOW" -eq 0 ] && ok "4e records a NOTE, not a pass, when the app does not say so on that screen" || bad "4e did not record the note case"

  # 5b: the card absent, or the confirm field missing, must FAIL
  echo '{"ok":false,"cardPresent":false}' > "$T/step-5b-codedismiss.json"
  echo '{"ok":true,"cardPresent":true}' > "$T/step-5c-codedismiss-after-back.json"
  HOLLOW=0; FAILED=0; assert_ok 5b codedismiss "the card holds" > "$T/o7" 2>&1
  grep -q 'FAIL 5b' "$T/o7" && [ "$FAILED" -eq 1 ] && ok "5b fails when the card is not there" || bad "5b did not fail with the card absent (hollow=$HOLLOW)"
  # 5c: the confirm field gone after the back key must FAIL
  HOLLOW=0; FAILED=0; assert_ok 5c codedismiss-after-back "the card holds after back" > "$T/o8" 2>&1
  grep -q 'PASS 5c' "$T/o8" && [ "$FAILED" -eq 0 ] && [ "$HOLLOW" -eq 0 ] && ok "5c passes when the card and its field are still up" || bad "5c did not pass on the honest case"
  echo '{"ok":false,"cardPresentAfterBack":true,"confirmFieldAfterBack":false}' > "$T/step-5c-codedismiss-after-back.json"
  HOLLOW=0; FAILED=0; assert_ok 5c codedismiss-after-back "the card holds after back" > "$T/o9" 2>&1
  grep -q 'FAIL 5c' "$T/o9" && [ "$FAILED" -eq 1 ] && ok "5c fails when the confirm field is gone after the back key" || bad "5c did not fail with the field gone (hollow=$HOLLOW)"

  rm -rf "$T"
}

# ---------------------------------------------------------------- prove the self-test can fail
prove() { # prove <root>
  T=$(mktemp -d)
  mkdir -p "$T/scripts" "$T/.github/workflows"
  invariants | while IFS='~' read -r f mode pat desc; do
    [ -z "$f" ] && continue
    rm -rf "$T/scripts" "$T/.github/workflows"; mkdir -p "$T/scripts" "$T/.github/workflows"
    cp "$1/$f" "$T/$f" 2>/dev/null || { echo "FAIL prove: cannot copy $f"; continue; }
    if [ "$mode" = present ]; then
      grep -vF -- "$pat" "$1/$f" > "$T/$f"
    else
      printf '%s\n' "$pat" >> "$T/$f"
    fi
    n=$(check_one "$T/$f" "$mode" "$pat" "$desc" 2>&1 | grep -c '^FAIL')
    if [ "$n" -ge 1 ]; then echo "proved: the check fails when the invariant is gone -> $desc"
    else echo "FAIL prove: the check stayed green with the invariant gone -> $desc"; fi
  done
  # and the ordering check
  rm -rf "$T/.github/workflows"; mkdir -p "$T/.github/workflows"
  python3 - "$1/.github/workflows/naive.yml" "$T/.github/workflows/naive.yml" <<'PY'
import sys
src,dst=sys.argv[1],sys.argv[2]
lines=open(src,encoding='utf-8').read().splitlines()
out=[l for l in lines if 'mkdir -p artifacts' not in l]
open(dst,'w',encoding='utf-8').write('\n'.join(out)+'\n')
PY
  out=$(check_order "$T")
  case "$out" in *FAIL*) echo "proved: the check fails when mkdir is gone -> $out" ;; *) echo "FAIL prove: the order check stayed green with mkdir gone" ;; esac
  rm -rf "$T"
}

# ---------------------------------------------------------------- main
ROOT=$(cd "$(dirname "$0")/.." && pwd)
if [ "${1:-}" = "--prove" ]; then
  echo "== proving the self-test can fail"
  prove "$ROOT"
  exit 0
fi

echo "== invariants"
OUT=$(check_all "$ROOT"); echo "$OUT"
SELFTEST_FAIL=$(echo "$OUT" | grep -c '^FAIL')
OUT2=$(check_order "$ROOT"); echo "$OUT2"
SELFTEST_FAIL=$((SELFTEST_FAIL + $(echo "$OUT2" | grep -c '^FAIL')))

echo "== negatives (the shipped assertions, driven with inputs that must fail)"
run_negatives_out=$(run_negatives "$ROOT" 2>&1); echo "$run_negatives_out"
SELFTEST_FAIL=$((SELFTEST_FAIL + $(echo "$run_negatives_out" | grep -c '^FAIL')))

if [ "$SELFTEST_FAIL" -gt 0 ]; then
  echo "SELFTEST FAILED: $SELFTEST_FAIL problem(s). The pass is not the pass; do not run it."
  exit 1
fi
echo "SELFTEST OK: every invariant present and every assertion proved able to fail"
