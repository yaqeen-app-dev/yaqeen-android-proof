#!/bin/sh
# Prints the channel id that cdp-adhan.js or cdp-post-control.js recorded in the JSON it wrote, so a row
# asserts the channel the app actually created instead of a hardcoded id.
#
# Why this exists: the app names the adhan channel per voice (src/lib/notify.ts adhanChannelFor): the plain
# id yaqeen_adhan_v1 only for the default recording, yaqeen_adhan_v1_<voice> for every other voice. The rows
# used to post to yaqeen_adhan_v1 whatever voice the device had. On run 48274539592 the voice was madinah, so
# the only channel on the device was yaqeen_adhan_v1_madinah and Android refused the notification outright:
# "NotificationService: No Channel found for pkg=com.yaqeen.app, channelId=yaqeen_adhan_v1, id=1991".
# Two rows went red for that, and the app was right both times.
sed -n 's/.*"channel":"\([^"]*\)".*/\1/p' "$1" 2>/dev/null | head -1
