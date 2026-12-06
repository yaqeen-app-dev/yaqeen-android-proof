#!/bin/sh
# Proves that a build signed with the stable key installs over the previous one, keeping the
# account and its data. Installs build A, signs in through the app's own form, writes a marker into
# the app's own storage, then installs build B over A with `adb install -r`. Android refuses that
# install outright if the two builds have different signers, so a successful install is the
# signature proof; the checks after it are the data-survival proof.
set -u
mkdir -p artifacts
OUT=artifacts/update.txt; : > "$OUT"
ADB_BIN=$(command -v adb)
adb() { timeout 90 "$ADB_BIN" "$@"; }
PKG=com.yaqeen.app
A=${EMU_APK_A:-update-A.apk}
B=${EMU_APK_B:-update-B.apk}
say() { echo "$*" | tee -a "$OUT"; }
pass() { say "PASS $1"; }
fail() { say "FAIL $1"; }

sock() { P=$(adb shell pidof $PKG | tr -d '\r'); adb shell cat /proc/net/unix 2>/dev/null | grep -o "webview_devtools_remote_$P" | head -1 | tr -d '\r'; }
forward() { S=$(sock); [ -n "$S" ] && adb forward tcp:9223 localabstract:$S >/dev/null 2>&1 && return 0; return 1; }
launch() { adb shell am start -n $PKG/.MainActivity >/dev/null 2>&1; sleep 12; }
probe() { CDP_NO_SEAM=1 node scripts/cdp-eval.mjs 9223 "(() => { const s = document.querySelector('script[src*=\"assets/index-\"]'); return { probe: localStorage.getItem('yq.update_probe'), bundle: s ? s.src.split('/').pop() : '', wall: !!document.querySelector('#yq-user') }; })()"; }

adb uninstall $PKG >/dev/null 2>&1
if adb install -r "$A" > artifacts/install-a.txt 2>&1; then pass install_A; else fail install_A; fi
launch
# onboarding, if it shows
for _i in 1 2 3 4 5 6; do
  adb shell uiautomator dump /sdcard/w.xml >/dev/null 2>&1
  adb pull /sdcard/w.xml artifacts/onboard.xml >/dev/null 2>&1
  grep -q 'تخطي' artifacts/onboard.xml 2>/dev/null || break
  adb shell input swipe 500 1500 500 600; sleep 3
done
if sh scripts/emu-signin.sh > artifacts/signin-a.log 2>&1; then pass sign_in_on_A; else fail sign_in_on_A; cat artifacts/signin-a.log; fi
if forward; then pass devtools_on_A; else fail devtools_on_A; fi
probe > artifacts/mark.json 2>&1 || true
cat artifacts/mark.json
python3 - <<'PY' && pass marker_written_on_A || fail marker_written_on_A
import json
try:
    m = json.load(open('artifacts/mark.json'))
except Exception:
    raise SystemExit(1)
raise SystemExit(0 if m.get('probe') == 'A' and not m.get('wall') and m.get('bundle') else 1)
PY

# The install that only works with the same signer.
if adb install -r "$B" > artifacts/install-b.txt 2>&1; then pass install_B_over_A; else fail install_B_over_A; cat artifacts/install-b.txt; fi
launch
if forward; then pass devtools_on_B; else fail devtools_on_B; fi
probe > artifacts/verify.json 2>&1 || true
cat artifacts/verify.json
adb exec-out screencap -p > artifacts/after-update.png
python3 - <<'PY'
import json
def load(p):
    try:
        return json.load(open(p))
    except Exception:
        return {}
m, v = load('artifacts/mark.json'), load('artifacts/verify.json')
checks = [
    ('still_signed_in_after_update', v.get('wall') is False),
    ('marker_survived_update', v.get('probe') == 'A'),
    ('new_bundle_running', bool(v.get('bundle')) and v.get('bundle') != m.get('bundle')),
    ('bundle_changed_from_A', v.get('bundle') != m.get('bundle')),
]
with open('artifacts/update.txt', 'a') as f:
    for name, ok in checks:
        f.write(('PASS ' if ok else 'FAIL ') + name + '\n')
    f.write('A bundle: %s\nB bundle: %s\n' % (m.get('bundle'), v.get('bundle')))
print(open('artifacts/update.txt').read())
PY
