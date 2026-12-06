#!/bin/sh
# Sign in on the emulator before any screen check. The account wall has no bypass, so the
# harness signs in through the app's own form with the test account (is_test on the server).
set -u
adb_bin=$(command -v adb)
adb() { timeout 60 "$adb_bin" "$@"; }
PKG=com.yaqeen.app
sock() {
  P=$(adb shell pidof $PKG | tr -d '\r')
  adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r'
}
S=""
for _i in 1 2 3 4 5 6; do
  S=$(sock)
  [ -n "$S" ] && break
  adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1
  sleep 3
done
[ -z "$S" ] && { echo "no devtools socket for sign-in"; exit 1; }
adb forward tcp:9223 localabstract:$S >/dev/null 2>&1
node scripts/cdp-signin.mjs 9223
