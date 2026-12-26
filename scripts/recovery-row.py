#!/usr/bin/env python3
"""One row for the recovery-code away-test, and the verdict that goes with it.

Three different failures hide in one question, and they are not the same:
  - the card came back            -> the person can still save the code, nothing is lost;
  - the card is gone but the account still signs in and حسابي can issue a code -> recoverable, annoying;
  - the card is gone and the account cannot be used -> an account nobody can recover, which is the bug.
A run that never reached the card has nothing to say and says so.
"""
import json, sys

def load(p):
    try:
        return json.load(open(p))
    except Exception:
        return None

before, after = load(sys.argv[1]), load(sys.argv[2])
if not before:
    print('::error::no before.json: the signup never reached a code card, so nothing was measured')
    sys.exit(1)
if not after:
    print('::error::no after.json: the relaunch phase wrote no result')
    sys.exit(1)

print(f"ROW how={sys.argv[2].split('/')[-2] if '/' in sys.argv[2] else '?'} "
      f"code_shown_before={before.get('cardShown')} card_returned={after.get('cardReturned')} "
      f"session_after={after.get('hasSession')} signin_attempt={after.get('signInAttempt')} "
      f"code_issuable_from_account={after.get('canCreateCodeFromAccount')}")
print('before: ' + str(before.get('bodyStart'))[:160])
print('after:  ' + str(after.get('bodyStart'))[:160])

bad = []
if not before.get('cardShown'):
    bad.append('no recovery code was on screen before the app was taken away')
if not after.get('cardReturned') and not after.get('hasSession'):
    bad.append('the card did not return AND no session came back: the account exists with a code nobody saw')
for b in bad:
    print('::error::' + b)
sys.exit(1 if bad else 0)
