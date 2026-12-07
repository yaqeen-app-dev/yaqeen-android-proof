#!/bin/sh
# Reads the Settings screen and checks it names the version in package.json.
# Run from emu-flow.sh after opening حجم الخط والإعدادات.
#
# This uses the same uiautomator dump the rest of the flow uses, not the WebView devtools socket:
# the first version of this check read the DOM over CDP on port 9223 and came back empty on run
# 47894817218 while the screen plainly showed "الإصدار: 1.0.6" in the dump taken at the same moment.
# The forward goes stale when the app restarts mid-flow, and the dump cannot.
set -e
cd "$(dirname "$0")/.."
V=$(node -p 'require("./package.json").version')
for _i in 1 2 3; do
  rm -f artifacts/version.xml
  adb shell uiautomator dump /sdcard/ver.xml >/dev/null 2>&1
  adb pull /sdcard/ver.xml artifacts/version.xml >/dev/null 2>&1 || true
  [ -s artifacts/version.xml ] && break
  sleep 2
done
if grep -q "الإصدار: $V" artifacts/version.xml 2>/dev/null; then
  echo "settings shows $V"
  exit 0
fi
echo "the Settings screen does not name version $V"
grep -o 'الإصدار[^"]*' artifacts/version.xml 2>/dev/null | head -3
exit 1
