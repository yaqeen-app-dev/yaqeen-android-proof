# Bound every adb call so a wedged adb server cannot hold a job open forever.
#
# One number is wrong for this: `adb install` of a 28 MB APK on a software-rendered emulator can take
# well over a minute, and a short bound there would look exactly like a broken build. So the bound is
# per call class, and every bounded-out call says so in its own words, because "bounded out, rc=124"
# and "adb returned N" are different worlds and only one of them is about the app.
#
# Sourced by the scripts that call adb: the emulator runner gives each line of an inline `script:` its
# own sh -c, so a function defined there does not survive to the next line.
adb() {
  case "$1" in
    install|install-multiple|install-abd) _b="${ADB_INSTALL_BOUND:-300}" ;;
    pull|push)                            _b="${ADB_TRANSFER_BOUND:-300}" ;;
    wait-for-device|wait-for-*)           _b="${ADB_WAIT_BOUND:-900}" ;;
    *)                                    _b="${ADB_BOUND:-60}" ;;
  esac
  if [ -z "${_ADB_BIN:-}" ]; then
    _ADB_BIN=$(command -v adb) || { echo "::error::adb is not on PATH"; return 127; }
  fi
  timeout "$_b" "$_ADB_BIN" "$@"
  _rc=$?
  # Diagnostics go to STDERR, never to stdout. Three faults in one day had the same shape: a parser
  # downstream read this wrapper's own error text as if it were the answer. "pid=adb" in cdp.txt, the
  # unanchored pattern reading the 1 out of "adb returned 1: adb shell pidof ...", and any script that
  # greps for content in `$(adb ...)` output. Anchoring each pattern fixes one line; keeping stdout
  # clean fixes the class, because then there is nothing in the stream to match by accident.
  # GitHub still renders these: workflow commands on stderr are parsed the same way as on stdout.
  if [ "$_rc" -eq 124 ]; then
    echo "::error::BOUND HIT: adb $* exceeded ${_b}s (bounded out, not an app result)" >&2
  elif [ "$_rc" -ne 0 ]; then
    echo "adb returned $_rc: adb $*" >&2
  fi
  return $_rc
}
