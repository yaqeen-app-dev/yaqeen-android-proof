# Bound every adb call so a wedged adb server cannot hold a job open forever.
# A bound that fires silently is the same as no bound, so a timeout is reported as an error line.
# Sourced by the scripts that call adb: the emulator runner gives each line of an inline `script:`
# its own sh -c, so a function defined there does not survive to the next line, and only a script
# that sources this keeps the wrapper for all of its calls.
adb() {
  _b="${ADB_BOUND:-60}"
  case "$1" in
    wait-for-device|wait-for-*) _b="${ADB_WAIT_BOUND:-900}" ;;
  esac
  timeout "$_b" command adb "$@"
  _rc=$?
  if [ "$_rc" -eq 124 ]; then
    echo "::error::BOUND HIT: adb $* exceeded ${_b}s"
  fi
  return $_rc
}
