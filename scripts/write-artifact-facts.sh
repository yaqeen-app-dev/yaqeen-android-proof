#!/bin/sh
# Take bundle.txt and version.txt from the APK being published, never from a variable someone sets.
#
# Run 48224084070's licence audit found the proof repo's own provenance wrong: bundle.txt said
# index-B6ShYoCz.js (the web deploy) and version.txt said 1.0.20, while app-release.apk was 1.0.29 and
# carried index-Avzlocfz.js. That pair is the only thing tying an artifact to a build, and it tied it to
# the wrong one. The bundle name comes from the APK's own index.html and the version from its manifest.
#
# bundle.txt carries "app X.Y.Z, index-….js" because scripts/version-check.sh reads the version from
# exactly that line.
set -eu
APK=${1:-app-release.apk}
AAPT=${AAPT2:-$(command -v aapt2 2>/dev/null || echo /home/sandbox/tools/sdk/build-tools/35.0.0/aapt2)}
[ -f "$APK" ] || { echo "no APK at $APK"; exit 1; }
BUNDLE=$(unzip -p "$APK" assets/public/index.html 2>/dev/null | grep -o 'index-[A-Za-z0-9_-]*\.js' | head -1)
VER=$("$AAPT" dump badging "$APK" 2>/dev/null | sed -n "s/.*versionName='\([^']*\)'.*/\1/p" | head -1)
[ -n "$BUNDLE" ] || { echo "could not read the bundle name from $APK"; exit 1; }
[ -n "$VER" ] || { echo "could not read the version from $APK"; exit 1; }
printf 'app %s, %s\n' "$VER" "$BUNDLE" > bundle.txt
printf '%s\n' "$VER" > version.txt
echo "bundle.txt: $(cat bundle.txt)"
echo "version.txt: $(cat version.txt)"
