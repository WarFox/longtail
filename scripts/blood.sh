#!/bin/sh
# Runs Blood: the pinned copy in .toolchain if it is there, else the one on PATH.
root=$(cd "$(dirname "$0")/.." && pwd); t=$root/.toolchain
if [ -x "$t/blood/blood" ]; then
  export BLOOD_CC="${BLOOD_CC:-$t/bin/cc}" BLOOD_WASM_LD="${BLOOD_WASM_LD:-$t/bin/wasm-ld}"
  exec "$t/blood/blood" "$@"
fi
exec blood "$@"
