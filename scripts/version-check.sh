#!/bin/sh
# Reads the Settings screen and checks it names the version of the build under test.
# Run from emu-flow.sh after open_settings.
#
# Two reads, because one of them has failed before: the page itself through the DevTools socket (the
# rendered text, scrolled to the bottom, which is where the version line sits), and a uiautomator dump
# as the second opinion. Run 48290423121 produced no dump at all and the row went red on a screen that
# was plainly drawn, so the page read decides and the dump is recorded beside it.
set -u
cd "$(dirname "$0")/.." || exit 1

# The expected version comes from the build being tested, never from a source file: the public proof
# repo holds no app source. Order of truth: the APK's own versionName, then bundle.txt, then package.json.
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

# The page read. The socket is found here rather than taken from the flow, so this script works on its
# own and cannot inherit a forward left pointing at a dead process.
PKG=com.yaqeen.app
P=$(adb shell pidof $PKG 2>/dev/null | tr -d '\r')
S=""
if [ -n "$P" ]; then
  S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
fi
if [ -z "$S" ]; then
  echo "no devtools socket: the app is not running"
  exit 1
fi
adb forward tcp:9242 localabstract:$S >/dev/null 2>&1

node scripts/cdp-eval.mjs 9242 "(() => {
  window.scrollTo(0, document.body.scrollHeight);
  const t = document.body.innerText || '';
  const line = (t.match(/الإصدار[^\n]*/) || [''])[0].trim();
  return { ok: line.indexOf('الإصدار: $V') === 0, want: '$V', line, scrolled: window.scrollY };
})()" > artifacts/version-cdp.txt 2>&1 || true
cat artifacts/version-cdp.txt

# The second opinion, recorded whether or not it works.
rm -f artifacts/version.xml
adb shell uiautomator dump /sdcard/ver.xml >/dev/null 2>&1 || true
adb pull /sdcard/ver.xml artifacts/version.xml >/dev/null 2>&1 || true
if [ -s artifacts/version.xml ]; then
  grep -o 'الإصدار[^"]*' artifacts/version.xml | head -3
fi

node -e 'const fs=require("fs");try{const j=JSON.parse(fs.readFileSync("artifacts/version-cdp.txt","utf8"));process.exit(j&&j.ok===true?0:1)}catch(e){process.exit(1)}'
