#!/bin/sh
# Row adhan_audio_bundled_in_apk: the installed APK carries the four adhan recordings and no mp3.
#
# Why this is a script and not a one-line eval in emu-flow.sh: run 48267883312 (8ea54f9, app 1.0.34)
# died on that row. It read P=$(adb shell pm path ...) inside a double-quoted eval string, so the
# outer shell expanded $P while the string was being parsed, set -u aborted the whole flow with
# "P: parameter not set", and every row after it (the camera rows, the three rug photo rows and the
# no-references row) never ran. The row was the last thing the run measured.
set -u
PKG=com.yaqeen.app
mkdir -p artifacts

P=$(timeout 60 adb shell pm path "$PKG" | sed -n 's/^package://p' | tr -d '\r' | head -1)
{
  echo "installed apk: $P"
  timeout 180 adb pull "$P" artifacts/installed.apk
} > artifacts/apk-path.txt 2>&1
if [ -z "$P" ]; then
  echo "pm path returned nothing for $PKG" >> artifacts/apk-path.txt
  exit 1
fi

unzip -l artifacts/installed.apk > artifacts/apk-list.txt 2>&1
grep -E 'assets/public/adhan/' artifacts/apk-list.txt >> artifacts/apk-path.txt
unzip -p artifacts/installed.apk 'assets/public/assets/*.js' > artifacts/bundle-in-apk.js 2>/dev/null

# The bundle has to name every voice the picker offers, or a voice chip is wired to nothing.
: > artifacts/apk-missing.txt
for s in adhan_default adhan_andrewler adhan_madinah adhan_malmo; do
  grep -q "$s" artifacts/bundle-in-apk.js || echo "bundle does not name $s" >> artifacts/apk-missing.txt
done
cat artifacts/apk-missing.txt

N=$(awk '/assets\/public\/adhan\/adhan_/ && $1 >= 1000000 {n++} END {print n+0}' artifacts/apk-list.txt)
echo "adhan recordings over 1MB in the installed apk: $N" >> artifacts/apk-path.txt

[ "$N" -ge 4 ] && [ ! -s artifacts/apk-missing.txt ] && ! grep -qiE '\.mp3$' artifacts/apk-list.txt
