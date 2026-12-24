#!/bin/sh
# Builds the Blood module and embeds it for the page.
set -e
cd "$(dirname "$0")/.."
scripts/blood.sh build lt.root --target wasm32-unknown-unknown --emit cdylib -o longtail.wasm
printf '// Built from src/*.blood by scripts/build.sh. Do not edit.\nexport const LONGTAIL_WASM = "%s";\n' "$(base64 < longtail.wasm | tr -d '\n')" > web/longtail-wasm.js
