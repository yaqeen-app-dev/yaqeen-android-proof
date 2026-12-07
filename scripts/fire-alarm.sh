#!/bin/sh
# Fire a real adhan alarm on the emulator: move the device clock to just before the next alarm the
# app registered with AlarmManager, then check that a notification from the app was posted.
#
# Why this polls instead of checking once: with a single check at a fixed moment this step failed on
# 47862656675, 47872252675 and 47894817218 while passing on 47881330091 with the same APK. A
# notification that arrives a few seconds after the moment the script happened to look is not a
# failure of the app, and one fixed look cannot tell the two apart. The post is now polled for up to
# two minutes, and the app's liveness and its remaining alarms are recorded either way, so a red line
# still says which of the two happened.
#
# Every adb call is wrapped in a timeout: after `adb root` the daemon restarts, and a bare `adb shell`
# can then block forever and eat the whole job.
set -u
mkdir -p artifacts
EP=$(cat artifacts/alarm-when.txt 2>/dev/null | tr -d '\r\n ')
case "$EP" in
  ''|*[!0-9]*) echo "no alarm epoch to fire"; exit 1 ;;
esac
TARGET=$(( EP / 1000 - 40 ))
NOW=$(date +%s)
[ "$TARGET" -le "$NOW" ] && TARGET=$(( NOW + 5 ))
TS=$(python3 -c "import datetime;print(datetime.datetime.utcfromtimestamp($TARGET).strftime('%m%d%H%M%Y.%S'))")

setclock() {
  timeout 25 adb shell settings put global auto_time 0 >/dev/null 2>&1
  timeout 25 adb shell date -u "$TS" >/dev/null 2>&1 && return 0
  timeout 25 adb shell su 0 date -u "$TS" >/dev/null 2>&1 && return 0
  return 1
}

setclock || {
  echo "trying adb root to set the clock"
  timeout 30 adb root >/dev/null 2>&1
  sleep 3
  timeout 60 adb wait-for-device
  for i in 1 2 3; do setclock && break; sleep 3; done
}
GOT=$(timeout 25 adb shell date -u +%s 2>/dev/null | tr -d '\r')
echo "wanted=$TARGET device_now=$GOT set_to=$TS alarm_epoch_ms=$EP"
[ -z "$GOT" ] && { echo "clock could not be read back"; exit 1; }

# Sleep to just past the moment the alarm is due, then poll for the post.
LEAD=$(( EP / 1000 - GOT + 10 ))
[ "$LEAD" -lt 15 ] && LEAD=15
[ "$LEAD" -gt 240 ] && LEAD=240
sleep "$LEAD"

# Liveness first, so a red line can say whether the app was alive when the alarm was due. A dead app
# has had its alarms cancelled by the system; a live app with the alarm still queued means the alarm
# did not fire.
{
  echo "app pid: $(timeout 25 adb shell pidof com.yaqeen.app | tr -d '\r')"
  echo "device now: $(timeout 25 adb shell date -u +%s | tr -d '\r')"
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

timeout 25 adb shell settings put global auto_time 1 >/dev/null 2>&1
echo "notifications from the app after the clock shift: $POSTED (looked $TRIES times over $(( TRIES * 5 ))s)"
grep -n 'pkg=com.yaqeen.app' artifacts/notif-after-fire.txt 2>/dev/null | head -3
if [ "$POSTED" -eq 0 ]; then
  echo "what the app did have registered at the end:"
  timeout 40 adb shell dumpsys alarm 2>/dev/null | grep -A3 "com.yaqeen.app" | head -12
fi
[ "$POSTED" -gt 0 ]
