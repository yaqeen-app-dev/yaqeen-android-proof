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
  if [ "$_rc" -eq 124 ]; then
    echo "::error::BOUND HIT: adb $* exceeded ${_b}s (bounded out, not an app result)"
  elif [ "$_rc" -ne 0 ]; then
    echo "adb returned $_rc: adb $*"
  fi
  return $_rc
}
