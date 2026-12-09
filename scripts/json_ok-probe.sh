#!/bin/sh
# Proves that json_ok is reachable from a child shell, the way the `sh -c` rows use it, and that it still
# says no to a file whose top-level ok is false.
#
# Run 48276026545: 26 rows went red with "sh: 1: json_ok: not found" because the PATH entry pointed at
# scripts/scripts. This row is the gate on that wiring, and it checks both answers so a json_ok that
# always says yes cannot pass it either.
set -u
here=$(dirname "$0")
tmp=${TMPDIR:-/tmp}/json-ok-probe-$$.json
printf '{"ok":true}' > "$tmp"
sh -c "json_ok '$tmp'" || { echo "a child shell cannot find json_ok (PATH=$PATH)"; rm -f "$tmp"; exit 1; }
printf '{"ok":false,"note":"a nested ok:true must not count"}' > "$tmp"
if sh -c "json_ok '$tmp'"; then
  echo 'json_ok accepted a file whose top-level ok is false'
  rm -f "$tmp"
  exit 1
fi
rm -f "$tmp"
echo 'json_ok: found from a child shell, true passes, false fails'
