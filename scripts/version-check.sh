#!/bin/sh
# Reads the Settings screen and checks it names the version of the build under test.
# Run from emu-flow.sh after opening حجم الخط والإعدادات.
#
# No `set -e` on purpose. `uiautomator dump` returns non-zero on a busy device, and under set -e that
# killed the script on its first attempt, which is exactly what happened in runs 47902092792 and
# 47902225108: the screen was showing "الإصدار: 1.0.6" in the dump taken at the same moment, and this
# check had produced no dump of its own at all. Every step below handles its own failure.
set -u
cd "$(dirname "$0")/.." || exit 1

# The expected version comes from the build being tested, never from a source file: the public proof
# repo holds no app source (no package.json), so reading it there is what made this check red three
# times in a row while the screen itself read 1.0.6. Order of truth: the APK's own versionName, then
# bundle.txt's "app X.Y.Z" line, then package.json when a full source checkout has one.
APK=${EMU_APK:-app-release.apk}
AAPT=$(command -v aapt 2>/dev/null || true)
if [ -z "$AAPT" ]; then
  for d in "${ANDROID_HOME:-}/build-tools" "${ANDROID_SDK_ROOT:-}/build-tools" /home/sandbox/tools/sdk/build-tools; do
    [ -d "$d" ] || continue
    c=$(ls -d "$d"/*/ 2>/dev/null | sort -V | tail -1)
    if [ -n "$c" ] && [ -x "${c}aapt" ]; then AAPT="${c}aapt"; break; fi
  done
fi
V=""
SRC=""
if [ -n "$AAPT" ] && [ -f "$APK" ]; then
  V=$("$AAPT" dump badging "$APK" 2>/dev/null | sed -n "s/^package:.*versionName='\([^']*\)'.*/\1/p" | head -1)
  [ -n "$V" ] && SRC="$APK"
fi
if [ -z "$V" ] && [ -f bundle.txt ]; then
  V=$(sed -n 's/^app \([0-9][0-9.]*\),.*/\1/p' bundle.txt | head -1)
  [ -n "$V" ] && SRC="bundle.txt"
fi
if [ -z "$V" ] && [ -f package.json ]; then
  V=$(node -p 'require("./package.json").version' 2>/dev/null || true)
  [ -n "$V" ] && SRC="package.json"
fi
if [ -z "$V" ]; then
  echo "could not work out the expected version: no aapt+$APK, no bundle.txt, no package.json"
  exit 1
fi
echo "expected version $V (from $SRC)"

READ=0
for _i in 1 2 3 4 5; do
  rm -f artifacts/version.xml
  adb shell uiautomator dump /sdcard/ver.xml >/dev/null 2>&1 || true
  adb pull /sdcard/ver.xml artifacts/version.xml >/dev/null 2>&1 || true
  if [ -s artifacts/version.xml ]; then READ=1; break; fi
  sleep 2
done

if [ "$READ" != 1 ]; then
  echo "could not read the screen at all after 5 tries"
  exit 1
fi
if grep -q "الإصدار: $V" artifacts/version.xml; then
  echo "settings shows $V"
  exit 0
fi
echo "the Settings screen does not name version $V"
grep -o 'الإصدار[^"]*' artifacts/version.xml 2>/dev/null | head -3
exit 1
