# The account chain, performed on a device — 1.1.20

**Run** `51981708028` (account-proofs, commit `c8ea596`)
**APK** 1.1.20, versionCode 130, commit `a62358c`, bundle `index-CDUQawpg.js`
**Signed sha256** `e3b28d981493afbfb4ba11e5a3559daec4bc841d2685defb79c38c204bec1b2b`
**Unsigned sha256** `9f0c9c97f6a2f711647a400c123affb4544477b5548f00a446db9fc28aa18ec1`
**Device** Pixel 5, API 34, google_apis, x86_64, fresh AVD, locale set to `ar-EG` before install, `CAMERA` granted and
`RECORD_AUDIO` refused by `pm` so the two media rows test the split rather than a prompt.

## What was performed, in order

| # | Performed | Verdict | The sentence that decided it |
|---|-----------|---------|------------------------------|
| 1 | sign in with a throwaway account through the app's own form | PASS | `signed-in` — decided by the account screen, not by a tab label |
| 2 | change the password in the account screen (current, new, again) | PASS | `press=pressed` |
| 3 | sign in again with the new password | PASS | `signed-in` |
| 4 | sign in with the OLD password (must be refused) | cannot tell | `already-signed-in` — the sign-out before it did not take, so no password was tested. Gated from `e4440ad` |
| 5 | copy the refresh token out of `yaqeen.auth` before ending sessions | PASS | a refresh token was in `yaqeen.auth` |
| 6 | «أنهِ الجلسات على كل الأجهزة» | PASS | this device is signed out |
| 7 | replay the copied refresh token against the auth endpoint | PASS | `status=400 {"code":400,"error_code":"refresh_token_not_found"}` |
| 8 | sign in again after ending every session | PASS | `signed-in` |

Seven rows earned, one refused for want of a precondition. The chain is the claim: a person signs in, changes their
password, proves the new one works, ends every session everywhere, is signed out of this device, and the session token
they held is refused by the server — with the account intact afterwards.

Row 7 is the only row here that could not have been produced by a convincing screen: it is the server answering.

## What this run also proves by accident

The account screen was unreachable in every run from 18:43 until this one, because signing in sent the app back to the
onboarding carousel (`App.tsx:754` + `storage.ts:seedForNewAccount` forcing `onboarded: false`). Rows 2, 3 and 8 were
impossible for three builds. They are now possible, which is the only proof of that fix worth having.

## Still open, each with what would settle it

- `old_password_fails` — sign out, confirm the sign-in panel is on screen, then try the old password. Settled when the
  row says `refused` after an earned sign-in and an earned password change.
- `export_runs` — the press lands and nothing appears within 2.5s. Live hypotheses: too short a wait, a confirmation
  toast already gone, or a native share sheet (a different surface, not the app). Settled by polling and printing every
  visible string after the press, and by detecting a non-app surface explicitly.
- `delete_leaves_a_receipt` — `receipt card present: false` after four seconds. Same three hypotheses, same settling.
- `barcode_camera_granted`, `assistant_mic_refused_says_so` — `press=missing`: the driver's labels do not match this
  build's controls. Settled by printing the visible buttons on the screen it lands on.
