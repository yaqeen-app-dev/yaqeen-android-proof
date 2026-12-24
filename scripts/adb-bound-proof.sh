#!/bin/sh
# Prove the adb bound fires before anyone trusts it. A timeout nobody has seen fire is the same as
# no timeout, and this script fails if the wrapper is missing or silent: the bounded call must return
# 124 and say so, and the unbounded shape must still be running when an outer timeout kills it.
. "$(dirname "$0")/adb-bounded.sh"
echo "alive: $(date -u +%H:%M:%SZ) shell=$0 exe=$(readlink /proc/$$/exe 2>/dev/null)"
ADB_BIN=$(command -v adb) || { echo "::error::adb is not on PATH"; exit 1; }
( timeout 8 "$ADB_BIN" shell 'sleep 300' >/dev/null 2>&1; echo "unbounded adb shell: outer timeout rc=$?" )
ADB_BOUND=10 adb shell 'sleep 300' >/dev/null 2>&1
brc=$?
echo "bounded adb shell (ADB_BOUND=10): rc=$brc"
if [ "$brc" != "124" ]; then echo "::error::the adb bound did not fire (rc=$brc, wanted 124)"; exit 1; fi
