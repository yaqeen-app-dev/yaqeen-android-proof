# Bound every adb call so a wedged adb server cannot hold a job open forever.
# A bound that fires silently is the same as no bound, so a timeout is reported as an error line.
ADB_BOUND="${ADB_BOUND:-60}"
adb() {
  timeout "$ADB_BOUND" command adb "$@"
  _rc=$?
  if [ "$_rc" -eq 124 ]; then
    echo "::error::BOUND HIT: adb $* exceeded ${ADB_BOUND}s"
  fi
  return $_rc
}
