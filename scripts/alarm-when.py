#!/usr/bin/env python3
"""Print the earliest future alarm epoch (ms) the app has registered, from `adb shell dumpsys alarm`.
Usage: python3 scripts/alarm-when.py artifacts/alarm.txt"""
import re
import sys
import time

path = sys.argv[1]
text = open(path, encoding='utf-8', errors='replace').read()
now_ms = int(time.time() * 1000)
stamps = set()
for line in text.splitlines():
    if 'com.yaqeen.app' not in line:
        continue
    for m in re.finditer(r'(?:when |origWhen=)(\d{13})', line):
        stamps.add(int(m.group(1)))
future = sorted(s for s in stamps if s > now_ms)
if future:
    print(future[0])
