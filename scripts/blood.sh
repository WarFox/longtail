#!/bin/sh
# Runs Blood: the pinned copy in .toolchain if it is there, else the one on PATH.
own=$(cd "$(dirname "$0")/.." && pwd)/.toolchain/blood/blood
if [ -x "$own" ]; then exec "$own" "$@"; fi
exec blood "$@"
