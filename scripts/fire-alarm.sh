#!/bin/sh
# Fire a real adhan alarm on the emulator: move the device clock to just before the next alarm the
# app registered with AlarmManager, wait, and check that a notification from the app was posted.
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

WAIT=$(( EP / 1000 - GOT + 45 ))
[ "$WAIT" -lt 20 ] && WAIT=20
[ "$WAIT" -gt 240 ] && WAIT=240
sleep "$WAIT"

# Whether the app is still alive and whether its alarm is still pending decides what a missing
# notification means: a dead app has had its alarms cancelled by the system, a live app with the alarm
# still queued means the alarm simply did not fire. Without this the log cannot tell the two apart.
{
  echo "app pid: $(timeout 25 adb shell pidof com.yaqeen.app | tr -d '\r')"
  echo "device now: $(timeout 25 adb shell date -u +%s | tr -d '\r')"
  echo "alarms still registered for the app:"
  timeout 40 adb shell dumpsys alarm 2>/dev/null | grep -A3 "com.yaqeen.app" | head -20
} > artifacts/fire-alarm-after.txt 2>&1
timeout 40 adb shell dumpsys notification --noredact > artifacts/notif-after-fire.txt 2>/dev/null
timeout 25 adb shell settings put global auto_time 1 >/dev/null 2>&1
# grep -c prints 0 and exits 1 when it finds nothing, so "|| echo 0" appended a second line and the
# test below died with "Illegal number: 0". That alone failed this check in run 47862656675 and in
# 47816248599, where the notification had in fact been posted on the adhan channel.
POSTED=$(grep -c 'pkg=com.yaqeen.app' artifacts/notif-after-fire.txt 2>/dev/null)
POSTED=${POSTED:-0}
echo "notifications from the app after the clock shift: $POSTED"
grep -n 'pkg=com.yaqeen.app' artifacts/notif-after-fire.txt 2>/dev/null | head -3
[ "$POSTED" -gt 0 ]
