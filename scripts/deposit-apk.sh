#!/bin/sh
# Deposit a signed APK into this repository, and refuse to do it if the build lost an asset.
#
# Why this exists: 1.1.12 shipped with no animation at all while 1.1.11 had it - both motion JSONs and the
# Lottie runtime were gone - and nothing caught it, because a still illustration and a paused animation look
# identical to every behavioural check we have. The manifest diff catches it; this script is what makes the
# diff part of the deposit rather than a report somebody has to remember to read.
#
# Usage: sh scripts/deposit-apk.sh <new.apk> "<commit subject>"
#   The APK currently at the root of the repository is the "last deposited build" - no version is hardcoded,
#   so the comparison is always against whatever was actually shipped last.
set -eu
NEW="${1:?usage: deposit-apk.sh <new.apk> \"<commit subject>\"}"
SUBJECT="${2:?usage: deposit-apk.sh <new.apk> \"<commit subject>\"}"
OLD_APK=app-release.apk

[ -f "$NEW" ] || { echo "no such file: $NEW" >&2; exit 2; }

echo "new: $NEW $(wc -c < "$NEW") bytes  sha256 $(sha256sum "$NEW" | cut -d' ' -f1)"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

if git cat-file -e "HEAD:$OLD_APK" 2>/dev/null; then
  git show "HEAD:$OLD_APK" > "$TMP/old.apk"
  echo "old: HEAD:$OLD_APK $(wc -c < "$TMP/old.apk") bytes  sha256 $(sha256sum "$TMP/old.apk" | cut -d' ' -f1)"
  echo
  echo "== manifest diff (fails on a lost asset unless docs/known-removals.txt excuses it) =="
  python3 scripts/apk-diff.py "$TMP/old.apk" "$NEW" --fail-on-removed --known-removals docs/known-removals.txt \
    || { echo; echo "REFUSING TO DEPOSIT: the new build lost an asset. Nothing has been committed." >&2; exit 1; }
else
  echo "no $OLD_APK in HEAD - this is the first deposit, nothing to compare against"
fi

cp "$NEW" "$OLD_APK"
echo
echo "== artifact facts, read from the APK being deposited, never from a variable =="
# version.txt and bundle.txt describe the APK they sit next to. Before 1.1.14 they were written by hand or by
# an earlier build, so the 1.1.14 deposit shipped version.txt saying 1.1.13 and a bundle.txt naming 1.1.13's
# chunk and source commit while the APK inside was 1.1.14 from ec1ef04. Generating them HERE means the local
# build route and the CI route cannot diverge: whoever deposits, the facts come from the artifact.
sh scripts/write-artifact-facts.sh "$OLD_APK"
sh scripts/apk-provenance.sh "$OLD_APK"
git add "$OLD_APK" version.txt bundle.txt PROVENANCE.txt
git commit -m "$SUBJECT"
echo
echo "deposited $OLD_APK as: $(git log --oneline -1)"
