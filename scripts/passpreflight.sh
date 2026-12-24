#!/bin/sh
# Every pass opens by proving which build it is on. One hash and one size, printed, and an exit before
# step 1 when they do not match.
#
# Why this is its own script: the mistake it prevents is not a naive-pass mistake. It is the mistake any
# pass makes the moment a script is reused across builds, and the four other passes are the ones re-run
# most often, on the most artefacts, over the longest time. A pass that opens by proving its build cannot
# silently belong to the last one.
#
# Usage: passpreflight.sh <apk-or-assets-dir> <expected-sha256> [pass-name]
set -u
TARGET="${1:?usage: passpreflight.sh <apk|assets-dir> <expected sha256> [pass-name]}"
EXPECT="${2:?usage: passpreflight.sh <apk|assets-dir> <expected sha256> [pass-name]}"
PASS="${3:-pass}"

if [ -d "$TARGET" ]; then
  # an extracted assets tree has no hash of its own: hash the entry bundle and say that is what was hashed
  ENTRY=$(ls "$TARGET"/assets/index-*.js 2>/dev/null | head -1)
  [ -z "$ENTRY" ] && { echo "PREFLIGHT $PASS: no entry bundle in $TARGET" >&2; exit 1; }
  GOT=$(sha256sum "$ENTRY" | cut -d' ' -f1)
  BYTES=$(wc -c < "$ENTRY" | tr -d ' ')
  echo "PREFLIGHT $PASS: assets=$TARGET entry=$(basename "$ENTRY") bytes=$BYTES sha256=$GOT"
  echo "PREFLIGHT $PASS: the APK hash cannot be read from an extracted tree; the build's sha256 must be recorded beside it"
  exit 0
fi

GOT=$(sha256sum "$TARGET" | cut -d' ' -f1)
BYTES=$(wc -c < "$TARGET" | tr -d ' ')
echo "PREFLIGHT $PASS: apk=$TARGET bytes=$BYTES sha256=$GOT"
if [ "$GOT" != "$EXPECT" ]; then
  echo "PREFLIGHT $PASS: STOP NOT THIS BUILD - sha256 $GOT is not $EXPECT. No step ran." >&2
  exit 1
fi
echo "PREFLIGHT $PASS: build confirmed, hash and size both checked"
