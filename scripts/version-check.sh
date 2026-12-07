#!/bin/sh
# Reads the Settings screen and checks it names the version in package.json.
# Run from emu-flow.sh after opening حجم الخط والإعدادات.
#
# No `set -e` on purpose. `uiautomator dump` returns non-zero on a busy device, and under set -e that
# killed the script on its first attempt, which is exactly what happened in runs 47902092792 and
# 47902225108: the screen was showing "الإصدار: 1.0.6" in the dump taken at the same moment, and this
# check had produced no dump of its own at all. Every step below handles its own failure.
set -u
cd "$(dirname "$0")/.." || exit 1
V=$(node -p 'require("./package.json").version') || { echo "could not read the version from package.json"; exit 1; }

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
