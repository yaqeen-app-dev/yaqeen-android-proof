#!/bin/sh
# Usage: adhan-post-check.sh <post-json> <dumpsys-notification-file>
#
# Proves that the notification the harness posted through the app's own plugin was delivered on the channel
# the app actually created for the adhan voice. The channel id is taken from the post's own output, never
# hardcoded: the app names the channel per voice (yaqeen_adhan_v1 only for the default recording), and run
# 48274539592 posted to yaqeen_adhan_v1 on a device whose only adhan channel was yaqeen_adhan_v1_madinah, so
# Android refused it ("NotificationService: No Channel found ... channelId=yaqeen_adhan_v1") and the row went
# red while the app was right.
set -u
post=$1
dump=$2
here=$(dirname "$0")
CH=$(sh "$here/adhan-channel.sh" "$post")
if [ -z "$CH" ]; then
  echo "the post recorded no channel:"
  cat "$post" 2>/dev/null
  exit 1
fi
echo "channel=$CH"
i=1
while [ "$i" -le 8 ]; do
  if grep -q "channel=$CH" "$dump" 2>/dev/null; then
    echo "delivered on channel=$CH"
    exit 0
  fi
  sleep 3
  adb shell dumpsys notification --noredact > "$dump" 2>/dev/null
  i=$((i + 1))
done
echo "no notification on channel=$CH; channels in the dump:"
grep -o 'channel=[^ ]*' "$dump" 2>/dev/null | sort -u
exit 1
