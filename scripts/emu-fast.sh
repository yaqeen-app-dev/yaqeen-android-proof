#!/bin/sh
# The ten-minute version of the run: the rows that answer "did I break the app", then stop.
#
# A full flow is 40-70 minutes on the CI emulator, so a mistake in the basics used to cost an hour
# before anyone heard about it. This runs the same scripts with FAST=1, which makes emu-flow.sh skip
# every row not on its short list. The full run is still the only verdict: this only decides whether it
# is worth starting.
#
# On CI: dispatch android-emulator.yml with fast=1.
FAST=1 exec sh "$(dirname "$0")/emu-smoke.sh"
