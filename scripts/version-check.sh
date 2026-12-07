#!/bin/sh
# Reads the Settings screen's text out of the running WebView and checks it names the version in
# package.json. Run from emu-flow.sh after opening حجم الخط والإعدادات.
set -e
cd "$(dirname "$0")/.."
V=$(node -p 'require("./package.json").version')
node scripts/cdp-eval.mjs 9223 "(document.body.innerText||'')" > artifacts/version.txt 2>&1
node scripts/version-text.mjs artifacts/version.txt "$V"
