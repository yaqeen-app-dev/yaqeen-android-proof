#!/bin/sh
# The twelve-hour clock must write 12 at noon, never 00.
# Device run 48103692780: the English home screen read "Asr 00:36 pm" because the Android WebView
# resolved the requested 12-hour clock to the h11 hour cycle. formatTime pins hourCycle now, and this
# reads every time with a meridiem off the home screen and refuses a zero hour.
set -u
cd "$(dirname "$0")/.." || exit 1

for _i in 1 2 3 4 5; do
  rm -f artifacts/noon.xml
  adb shell uiautomator dump /sdcard/noon.xml >/dev/null 2>&1 || true
  adb pull /sdcard/noon.xml artifacts/noon.xml >/dev/null 2>&1 || true
  [ -s artifacts/noon.xml ] && break
  sleep 2
done
[ -s artifacts/noon.xml ] || { echo "could not read the screen at all"; exit 1; }

python3 - artifacts/noon.xml <<'PY'
import re
import sys

x = open(sys.argv[1], encoding='utf-8').read()
# Latin or Arabic-Indic digits, then a meridiem in either language.
times = re.findall(r'([0-9\u0660-\u0669]{2}):([0-9\u0660-\u0669]{2})\s*(?:am|pm|AM|PM|\u0635|\u0645)', x)
zero = [h + ':' + m for h, m in times if h in ('00', '\u0660\u0660')]
print('%d times with a meridiem read; zero-hour: %s' % (len(times), zero))
sys.exit(1 if zero or len(times) < 4 else 0)
PY
