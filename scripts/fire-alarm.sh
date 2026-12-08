#!/bin/sh
# Fire the alarm the app itself registered: read the earliest future alarm epoch the app holds with
# AlarmManager, wait until it is due, then check that a notification from the app was posted.
#
# No device clock is moved any more. The old version jumped the clock to just before the alarm, but the
# app re-registers its daily reminder for the next occurrence in the new timeline, so after the jump the
# alarm sat eleven hours out (run 47914338005: RTC_WAKEUP whenElapsed=+11h3m58s) and could never fire
# inside the check. The reminders screen now takes a time two minutes out (scripts/cdp-reminder-time.js),
# so the alarm is genuinely due in real time and nothing has to be shifted.
#
# Every adb call is wrapped in a timeout: a bare `adb shell` can block forever and eat the whole job.
set -u
mkdir -p artifacts
EP=$(cat artifacts/alarm-when.txt 2>/dev/null | tr -d '\r\n ')
case "$EP" in
  ''|*[!0-9]*) echo "no alarm epoch to fire"; exit 1 ;;
esac
NOW=$(timeout 25 adb shell date +%s 2>/dev/null | tr -d '\r')
case "$NOW" in
  ''|*[!0-9]*) echo "could not read the device clock"; exit 1 ;;
esac
LEAD=$(( EP / 1000 - NOW + 8 ))
echo "alarm_epoch_ms=$EP device_now=$NOW wait_s=$LEAD"
if [ "$LEAD" -lt 0 ]; then
  echo "the app's earliest alarm is already $(( -LEAD ))s in the past; polling in case it has fired"
fi
if [ "$LEAD" -gt 300 ]; then
  echo "the app's earliest alarm is $LEAD s away, further than this check waits; the reminder time was not set close enough"
  exit 1
fi
[ "$LEAD" -gt 0 ] && sleep "$LEAD"

# Liveness first, so a red line can say whether the app was alive when the alarm was due. A dead app has
# had its alarms cancelled by the system; a live app with the alarm still queued means it did not fire.
{
  echo "app pid: $(timeout 25 adb shell pidof com.yaqeen.app | tr -d '\r')"
  echo "device now: $(timeout 25 adb shell date +%s | tr -d '\r')"
  echo "alarms still registered for the app:"
  timeout 40 adb shell dumpsys alarm 2>/dev/null | grep -A3 "com.yaqeen.app" | head -20
} > artifacts/fire-alarm-after.txt 2>&1

POSTED=0
TRIES=0
while [ "$TRIES" -lt 24 ]; do
  TRIES=$(( TRIES + 1 ))
  timeout 40 adb shell dumpsys notification --noredact > artifacts/notif-after-fire.txt 2>/dev/null
  POSTED=$(grep -c 'pkg=com.yaqeen.app' artifacts/notif-after-fire.txt 2>/dev/null)
  POSTED=${POSTED:-0}
  [ "$POSTED" -gt 0 ] && break
  sleep 5
done

echo "notifications from the app after the alarm was due: $POSTED (looked $TRIES times over $(( TRIES * 5 ))s)"
grep -n 'pkg=com.yaqeen.app' artifacts/notif-after-fire.txt 2>/dev/null | head -3
if [ "$POSTED" -eq 0 ]; then
  echo "what the app did have registered at the end:"
  timeout 40 adb shell dumpsys alarm 2>/dev/null | grep -A3 "com.yaqeen.app" | head -12
  exit 1
fi
exit 0
