#!/bin/sh
# net-hosts.sh - every host the app asks for on a guest cold start, captured on the host side.
#
# The promise is no ads, no tracking, no account. The gate proved the SDK half and the no-account half from
# the browser; the network half needs the real WebView, so it is measured here: the emulator is pointed at a
# logging proxy on the host, the app is cold-started with no account, and the proxy log is the evidence.
#
# The capture is proved before it is trusted. A proxy log with no hosts in it is worth nothing unless the same
# run shows the capture seeing a request it was told to make, and the local Capacitor origin is the one request
# a cold start must make. Loopback and the local origin are excluded from the verdict and named in it, not
# silently dropped.
#
# Usage: net-hosts.sh [devtools-port]
set -u
PORT="${1:-9223}"
OUT=artifacts
M=$OUT/net-hosts.txt
PROXY_LOG=$OUT/net-hosts-proxy.log
PROXY_PORT=8899
PKG=com.yaqeen.app
mkdir -p "$OUT"; : > "$M"; : > "$PROXY_LOG"

row() { echo "$*" | tee -a "$M"; }
evaljs() { node scripts/cdp-eval.mjs "$PORT" "$1" 2>/dev/null; }

# The classifier, in one place, so the row and the selftest exercise the same code.
# EXCLUDED  loopback and the local origin: named in the row, never counted as external
# OWN       the app's own backend
# UNEXPECTED anything else, which is the finding
classify() { # classify <host>
  h=$(printf '%s' "$1" | tr 'A-Z' 'a-z')
  case "$h" in
    localhost|127.0.0.1|::1|0.0.0.0|10.0.2.2|10.0.2.3) echo EXCLUDED ;;
    *.supabase.co|supabase.co) echo OWN ;;
    '') echo EXCLUDED ;;
    *) echo UNEXPECTED ;;
  esac
}

if [ "${1:-}" = "--selftest" ]; then
  bad=0
  [ "$(classify localhost)" = EXCLUDED ] && echo "ok   the local Capacitor origin is excluded, not counted" || { echo "FAIL the local origin was not excluded"; bad=1; }
  [ "$(classify hyzpqafzqhnabddbpsuh.supabase.co)" = OWN ] && echo "ok   the app's own backend is allowed" || { echo "FAIL the app's own backend was not allowed"; bad=1; }
  [ "$(classify ads.doubleclick.net)" = UNEXPECTED ] && echo "ok   an ad host is a finding" || { echo "FAIL an ad host was not a finding"; bad=1; }
  [ "$(classify FONTS.GOOGLEAPIS.COM)" = UNEXPECTED ] && echo "ok   a font CDN is a finding, case-insensitively" || { echo "FAIL a font CDN was not a finding"; bad=1; }
  # the parser, on a log shaped like the proxy's own output
  T=$(mktemp -d)
  printf 'CONNECT localhost:443\nCONNECT hyzpqafzqhnabddbpsuh.supabase.co:443\nCONNECT pagead2.googlesyndication.com:443\nFAILED ads.example.com:443 ConnectionRefusedError\n# listening on 8899\n' > "$T/log"
  H=$(sed -n 's/^CONNECT \([^:]*\):.*/\1/p;s/^[A-Z]* \([^:]*\):.*/\1/p' "$T/log" | sort -u)
  echo "$H" | grep -qx "pagead2.googlesyndication.com" && echo "ok   the parser reads hosts out of the proxy log" || { echo "FAIL the parser found no hosts"; bad=1; }
  echo "$H" | grep -qx "hyzpqafzqhnabddbpsuh.supabase.co" && echo "ok   the parser keeps the app's own backend" || { echo "FAIL the parser dropped the backend"; bad=1; }
  echo "$H" | grep -q "listening" && { echo "FAIL the parser read a comment line as a host"; bad=1; } || echo "ok   the parser ignores the proxy's own comment lines"
  # a proxy that never starts must not read as an empty host list
  python3 scripts/net-hosts-proxy.py 18899 "$T/live.log" & PP=$!
  sleep 1
  python3 - "$T/live.log" <<'PY' || { echo "FAIL the proxy did not log a request it was given"; bad=1; }
import socket, sys, time
try:
    s = socket.create_connection(("127.0.0.1", 18899), timeout=5)
    s.sendall(b"CONNECT sentinel.invalid:443 HTTP/1.1\r\nHost: sentinel.invalid\r\n\r\n")
    s.recv(1024); s.close()
except Exception as e:
    print("proxy unreachable:", e); sys.exit(1)
for _ in range(20):
    if "sentinel.invalid" in open(sys.argv[1]).read():
        print("ok   the proxy logged a CONNECT it was given"); sys.exit(0)
    time.sleep(0.2)
print("the proxy did not log the CONNECT"); sys.exit(1)
PY
  kill $PP 2>/dev/null
  rm -rf "$T"
  [ "$bad" -eq 0 ] && echo "SELFTEST OK: the proxy logs, the parser reads, and the classifier calls an ad host a finding"
  exit "$bad"
fi

row "# ---- N the network half: which hosts the app contacts on a guest cold start"
row "# loopback and the local Capacitor origin are excluded and named, not silently dropped"
row "# what this method cannot see, stated with every result: it sees host:port, not traffic, and it cannot see"
row "# a host reached by IP literal or through DNS-over-HTTPS. An empty list is an honest measurement only with"
row "# that attached; without it, it would be a claim the method cannot support."

# 1. point the device at the proxy, and read the setting back
adb shell settings put global http_proxy "10.0.2.2:$PROXY_PORT" >/dev/null 2>&1
SET=$(adb shell settings get global http_proxy 2>/dev/null | tr -d '\r')
row "# proxy setting read back from the device: ${SET:-empty}"

python3 scripts/net-hosts-proxy.py "$PROXY_PORT" "$PROXY_LOG" & PROXY_PID=$!
sleep 2
if ! kill -0 "$PROXY_PID" 2>/dev/null; then
  row "N0 UNMEASURED the logging proxy did not start; nothing below is evidence"
  adb shell settings put global http_proxy :0 >/dev/null 2>&1
  exit 0
fi
row "# proxy pid $PROXY_PID on the host, port $PROXY_PORT"

# 2. cold start with no account. The app is a new process, so its devtools socket is new too: the forward is
# re-established or the sentinel below has no way to reach the page, which is what made run 51607188587's
# sentinel read "none" and left the whole row UNMEASURED.
forward_devtools() {
  i=0
  while [ "$i" -lt 15 ]; do
    P=$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r')
    if [ -n "$P" ]; then
      SOCK=$(adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r')
      if [ -n "$SOCK" ]; then
        adb forward --remove tcp:$PORT >/dev/null 2>&1
        adb forward tcp:$PORT localabstract:"$SOCK" >/dev/null 2>&1 && return 0
      fi
    fi
    sleep 2; i=$((i+1))
  done
  return 1
}
adb shell pm clear "$PKG" >/dev/null 2>&1
sleep 2
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
sleep 12
if forward_devtools; then row "# devtools socket re-forwarded to tcp:$PORT after the cold start"; else row "# the devtools socket could not be re-forwarded; the sentinel below will say so"; fi
SKIP=$(evaljs "(()=>{const b=[...document.querySelectorAll('button,a,[role=button]')].find(x=>/^(تخطي|Skip|استخدم التطبيق بلا حساب|Use without an account)$/.test((x.textContent||'').trim()));if(!b)return 'none';b.click();return 'tapped '+((b.textContent||'').trim().slice(0,24))})()" | tr -d '"')
row "# guest entry: $SKIP"
sleep 6
adb exec-out screencap -p > "$OUT/net-hosts-screen.png" 2>/dev/null
# the prayer screen is up and settled: give the app its own time to finish whatever it starts
sleep 25

# 3. prove the capture saw a request, then stop it. Two sentinels, because one of them can be blocked by the
# page's own CSP and a blocked sentinel looks exactly like a blind capture: a host that cannot exist, and the
# app's own backend, which its CSP does allow. The proof is that a line appears in the log after this marker.
BEFORE=$(wc -l < "$PROXY_LOG" 2>/dev/null || echo 0)
SENT=$(evaljs "(()=>{const r=[];try{fetch('http://sentinel-net-hosts.invalid/').then(()=>r.push('invalid-ok')).catch(()=>r.push('invalid-blocked'))}catch(e){r.push('invalid-threw')}try{fetch('https://hyzpqafzqhnabddbpsuh.supabase.co/rest/v1/').then(()=>r.push('backend-ok')).catch(()=>r.push('backend-blocked'))}catch(e){r.push('backend-threw')}return r.join(',')})()" | tr -d '"')
sleep 6
adb shell settings put global http_proxy :0 >/dev/null 2>&1
SET2=$(adb shell settings get global http_proxy 2>/dev/null | tr -d '\r')
kill "$PROXY_PID" 2>/dev/null
row "# proxy setting cleared: ${SET2:-empty}"
row "# the sentinel request from the app's own WebView: ${SENT:-none}"

HOSTS=$(sed -n 's/^CONNECT \([^:]*\):.*/\1/p;s/^[A-Z]* \([^:]*\):[0-9]*.*/\1/p' "$PROXY_LOG" 2>/dev/null | grep -v '^$' | sort -u)
RAWS=$(grep -cE '^(CONNECT|[A-Z]+) ' "$PROXY_LOG" 2>/dev/null || echo 0)
row "# proxy log lines: $RAWS; distinct hosts: $(printf '%s\n' "$HOSTS" | grep -c . || echo 0)"

# 4. the capture is only trusted once it has been seen to see something
NEW=$(tail -n +"$((BEFORE + 1))" "$PROXY_LOG" 2>/dev/null | grep -E '^(CONNECT|[A-Z]+) ' | head -5)
SEEN_LOCAL=$(printf '%s\n' "$HOSTS" | grep -cE '^(localhost|127\.0\.0\.1)$' || true)
if [ -n "$NEW" ]; then
  row "N0 PASS the capture saw a request it was told to make, after the settle: $(echo $NEW | cut -c1-200)"
elif [ "${SEEN_LOCAL:-0}" -gt 0 ]; then
  row "N0 PASS the capture saw the app's own local origin: localhost"
else
  row "N0 UNMEASURED the capture never saw a request it was told to make, so an empty list below is not evidence"
fi
row "# sentinel results from the page: ${SENT:-none}"
if [ -z "$NEW" ]; then
  # the page may be unreachable; a device-side request still proves the proxy is in the path
  adb shell am start -a android.intent.action.VIEW -d "http://sentinel-net-hosts.invalid/" >/dev/null 2>&1
  sleep 5
  NEW=$(tail -n +"$((BEFORE + 1))" "$PROXY_LOG" 2>/dev/null | grep -E '^(CONNECT|[A-Z]+) ' | head -5)
  [ -n "$NEW" ] && row "# N0 the page was unreachable, but a device-side request proved the proxy is in the path: $(echo $NEW | cut -c1-160)"
fi

# 5. the full list, either way, then the verdict
row "# ---- every host the proxy recorded, with its classification"
if [ -z "$HOSTS" ]; then
  row "# (none)"
else
  for h in $HOSTS; do row "#   $h  $(classify "$h")"; done
fi
UNEXP=$(for h in $HOSTS; do [ "$(classify "$h")" = UNEXPECTED ] && echo "$h"; done)
OWNED=$(for h in $HOSTS; do [ "$(classify "$h")" = OWN ] && echo "$h"; done)
EXCL=$(for h in $HOSTS; do [ "$(classify "$h")" = EXCLUDED ] && echo "$h"; done)
row "# excluded (loopback/local origin): $(echo ${EXCL:-none} | tr '\n' ' ')"
row "# the app's own backend: $(echo ${OWNED:-none} | tr '\n' ' ')"
if [ -z "$NEW" ] && [ "${SEEN_LOCAL:-0}" -eq 0 ]; then
  row "N1 UNMEASURED no guest-start host list, because the capture was never proved to see one"
elif [ -z "$UNEXP" ] && [ -z "$HOSTS" ]; then
  row "N1 PASS a guest cold start contacted nothing at all, which is what the promise wants - and it is not proof against a host reached by IP literal or over DNS-over-HTTPS, neither of which this method can see"
elif [ -z "$UNEXP" ]; then
  row "N1 PASS a guest cold start contacted nothing outside the app's own backend"
else
  row "N1 FAIL a guest cold start contacted hosts the promise does not cover: $(echo $UNEXP | tr '\n' ' ')"
fi
