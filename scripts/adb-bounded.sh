# Bound every adb call so a wedged adb server cannot hold a job open forever.
# A bound that fires silently is the same as no bound, so a timeout is reported as an error line.
# The bound is read at call time so a single step can tighten it for a proof.
adb() {
  _b="${ADB_BOUND:-60}"
  timeout "$_b" command adb "$@"
  _rc=$?
  if [ "$_rc" -eq 124 ]; then
    echo "::error::BOUND HIT: adb $* exceeded ${_b}s"
  fi
  return $_rc
}
