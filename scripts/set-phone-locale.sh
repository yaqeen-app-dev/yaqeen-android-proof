#!/bin/sh
# The app opens in the phone's own language (24de9f2), and the Arabic tour below needs an Arabic phone.
# The emulator's `-prop persist.sys.locale=ar-EG` did not take on the CI images: run 48066710406 came back
# with persist.sys.locale empty and ro.product.locale still en-US, so the tour's language check failed
# even though every other check passed on the forced-Arabic page. Set it on the running device instead and
# restart the framework, which is what the locale change needs anyway.
#
# Best effort by design: if adb root is refused on this image, the harness still sets the language inside
# the page, and app_opens_in_the_phones_language reports the truth rather than being papered over.
set -u
. "$(dirname "$0")/adb-bounded.sh"
adb root >/dev/null 2>&1 || true
sleep 3
adb shell setprop persist.sys.locale ar-EG >/dev/null 2>&1 || true
adb shell setprop persist.sys.language ar >/dev/null 2>&1 || true
adb shell setprop persist.sys.country EG >/dev/null 2>&1 || true
adb shell stop >/dev/null 2>&1 || true
sleep 2
adb shell start >/dev/null 2>&1 || true
# The framework comes back slowly on a cold emulator; the first getprop answers before the locale is read.
for _i in 1 2 3 4 5 6 7 8 9 10; do
  sleep 8
  L=$(adb shell getprop persist.sys.locale 2>/dev/null | tr -d '\r')
  [ "$L" = "ar-EG" ] && break
done
echo "phone locale: persist.sys.locale=${L:-none} ro.product.locale=$(adb shell getprop ro.product.locale 2>/dev/null | tr -d '\r')"
