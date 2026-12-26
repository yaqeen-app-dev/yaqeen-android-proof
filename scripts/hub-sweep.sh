#!/bin/sh
# Sweep the app's own feature hub inside an already-running emulator, through the WebView devtools
# socket. Kept in a file because the workflow runners that call it execute each line of an inline
# script as its own `sh -c`, so shell variables do not survive from one line to the next and any
# multi-line if/for construct is a syntax error on its own.
#
# Usage: HUB_MODE=auto|guest sh scripts/hub-sweep.sh [port] [outDir]
#   auto   use whatever state the app is in (a signed-in session gives the account set)
#   guest  clear the app's data first, so the sweep enters through the app's own no-account path
set -u

PORT="${1:-9223}"
OUT="${2:-artifacts}"
MODE="${HUB_MODE:-auto}"
mkdir -p "$OUT"

# THE LOCALE IS SET HERE, IN THE DRIVER, AND MEASURED RATHER THAN ASSUMED.
# The emulator's own `-prop persist.sys.locale=ar-EG` does not take on the CI images: it prints a warning
# that only qemu.* properties are supported, and the device comes up en-US anyway. Run 51951752507 is the
# proof - its whole 140-entry sweep ran in English while the job's options said Arabic, and the only reason
# anyone noticed is that the device locale was printed. So the properties are gone from the job and the
# locale is set on the running device here, before the app is touched, and read back afterwards.
# The emulator's own words are in $OUT/locale-why.txt for the next person who writes an emulator job.
cat > "$OUT/locale-why.txt" <<'WHY'
Why this script sets the phone's language instead of trusting the emulator's options.
The CI emulator rejects -prop persist.sys.locale=ar-EG (and persist.sys.language / persist.sys.country with
it) with a warning that only qemu.* properties are supported, then boots in en-US. Observed in run
51951752507: the emulator's own output carried that warning, persist.sys.locale read empty and
ro.product.locale read en-US, so the hub sweep ran entirely in English while the job options asked for Arabic.
scripts/set-phone-locale.sh sets the locale on the running device and restarts the framework instead.
WHY
{
  echo "before: persist.sys.locale=$(adb shell getprop persist.sys.locale 2>/dev/null | tr -d '\r') ro.product.locale=$(adb shell getprop ro.product.locale 2>/dev/null | tr -d '\r')"
} > "$OUT/device-locale.txt"
sh scripts/set-phone-locale.sh >> "$OUT/device-locale.txt" 2>&1
{
  echo "after: persist.sys.locale=$(adb shell getprop persist.sys.locale 2>/dev/null | tr -d '\r') ro.product.locale=$(adb shell getprop ro.product.locale 2>/dev/null | tr -d '\r')"
} >> "$OUT/device-locale.txt"
cat "$OUT/device-locale.txt"
# The locale the sweep is about to assert against. Exported so scripts/emu-hub.mjs compares the app's
# rendered language with the device's own, instead of accepting either language as a pass.
# The locale change restarts the framework (set-phone-locale.sh runs adb stop/start), so whatever was
# running before it is not what we are about to drive: on run 51955061827 the app came back as a process
# with no WebView and the sweep waited 60s for a devtools socket that could not appear. Wait until the
# activity manager answers, then start the app from a known state.
i=1
while [ "$i" -le 40 ]; do
  AM=$(adb shell service check activity 2>/dev/null | tr -d '\r')
  echo "framework wait $i: ${AM:-no answer}" >> "$OUT/framework-wait.txt"
  case "$AM" in *found*) break;; esac
  sleep 3
  i=$((i + 1))
done
adb shell am force-stop com.yaqeen.app >/dev/null 2>&1 || true
sleep 3
HUB_LOCALE=$(adb shell getprop persist.sys.locale 2>/dev/null | tr -d '\r')
export HUB_LOCALE
# The locale this sweep is for. The driver fails its own language row when the phone did not take it,
# rather than sweeping in whatever language the device happened to have.
HUB_WANT_LOCALE="${HUB_WANT_LOCALE:-ar-EG}"
export HUB_WANT_LOCALE
echo "hub locale for the sweep: ${HUB_LOCALE:-unread} (asked for ${HUB_WANT_LOCALE})"

if [ "$MODE" = "guest" ]; then
  adb shell pm clear com.yaqeen.app > "$OUT/hub-clear.txt" 2>&1 || true
  adb shell monkey -p com.yaqeen.app -c android.intent.category.LAUNCHER 1 >> "$OUT/hub-clear.txt" 2>&1
  sleep 8
fi

S=""
i=1
while [ "$i" -le 45 ]; do
  S=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o 'webview_devtools_remote_[0-9]*' | head -1 | tr -d '\r')
  P=$(adb shell pidof com.yaqeen.app | tr -d '\r')
  echo "try $i: pid=${P:-none} socket=${S:-none}" >> "$OUT/cdp.txt"
  if [ -n "$S" ]; then break; fi
  if [ -z "$P" ] && [ "$i" = "6" ]; then
    adb shell monkey -p com.yaqeen.app -c android.intent.category.LAUNCHER 1 >> "$OUT/cdp.txt" 2>&1
    echo "the app process was gone and had to be relaunched before the sweep could attach" > "$OUT/relaunch.txt"
  fi
  # A process with no devtools socket is not a running app we can drive: after a framework restart the old
  # process can survive with no WebView in it. Force-stop and launch once, rather than waiting out the loop.
  if [ -z "$S" ] && [ "$i" = "15" ]; then
    adb shell am force-stop com.yaqeen.app >> "$OUT/cdp.txt" 2>&1 || true
    sleep 2
    adb shell monkey -p com.yaqeen.app -c android.intent.category.LAUNCHER 1 >> "$OUT/cdp.txt" 2>&1
    echo "no devtools socket after 30s while a process was alive: force-stopped and relaunched the app" >> "$OUT/relaunch.txt"
  fi
  sleep 2
  i=$((i + 1))
done

if [ -z "$S" ]; then
  # Say what the device was doing, not only that the socket was missing: a FAIL with no state beside it is
  # the kind of row that costs another run to explain.
  adb shell dumpsys activity activities 2>/dev/null | head -30 > "$OUT/no-socket-activities.txt" || true
  adb shell dumpsys activity exit-info com.yaqeen.app 2>/dev/null | head -40 > "$OUT/no-socket-exit-info.txt" || true
  adb shell cat /proc/net/unix 2>/dev/null | grep -c . > "$OUT/no-socket-unix-count.txt" || true
  echo "FAIL row hub:setup no WebView devtools socket appeared within 90s, after a framework wait, a force-stop and one relaunch | see no-socket-activities.txt, no-socket-exit-info.txt, framework-wait.txt" >> "$OUT/hub-flow.txt"
  timeout 25 adb logcat -d -t 40 > "$OUT/hub-logcat.txt" 2>&1 || true
  exit 0
fi

echo "socket=$S" >> "$OUT/cdp.txt"
adb forward "tcp:$PORT" "localabstract:$S" >> "$OUT/cdp.txt" 2>&1

j=1
while [ "$j" -le 30 ]; do
  if curl -sf "http://127.0.0.1:$PORT/json/version" >> "$OUT/cdp.txt" 2>&1; then break; fi
  sleep 2
  j=$((j + 1))
done

# The classifier is proved before it is trusted with 136 screens: the assistant button and the tab bar must not
# be controls in either language, and a screen that never settles must not be called stable. If this fails the
# sweep does not run at all, because a sweep with a broken classifier is worse than no sweep - run 51957332137
# came back 135 of 136 exercised on the strength of one global button.
if ! node scripts/emu-hub.mjs --classifier-self-test > "$OUT/classifier-selftest.txt" 2>&1; then
  cat "$OUT/classifier-selftest.txt"
  echo "FAIL row hub:selftest the classifier self-test failed, so the sweep was not run | see classifier-selftest.txt" >> "$OUT/hub-flow.txt"
  exit 0
fi
cat "$OUT/classifier-selftest.txt"
timeout 1500 node scripts/emu-hub.mjs "$PORT" "$OUT" 2>&1 | tee "$OUT/hub.log"
exit 0
