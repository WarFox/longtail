#!/bin/sh
# Installs the pinned Blood compiler into DIR (default .toolchain). Linux x86-64, no root needed.
# Blood also needs Clang and wasm-ld on PATH; Ubuntu 24.04's `clang` and `lld` packages will do.
# To move to a new Blood: change the version, take its hash from the release's SHA256SUMS.txt, then
# run the tests.
set -eu
BLOOD=0.0.22
BLOOD_SHA=f2189452575967f00d754e8a9c67dc6a915f9d8e8110b65514dcf52547e20b7b
dir=${1:-.toolchain}
[ "$(cat "$dir/installed" 2>/dev/null || true)" = "$BLOOD_SHA" ] && exit 0
rm -rf "$dir"; mkdir -p "$dir/blood"
curl -fsSL --retry 3 -o "$dir/blood.tgz" "https://github.com/anomalyco/blood/releases/download/v$BLOOD/blood-$BLOOD-linux-x86_64.tar.gz"
echo "$BLOOD_SHA  $dir/blood.tgz" | sha256sum -c - >/dev/null
tar -xzf "$dir/blood.tgz" -C "$dir/blood"
rm "$dir/blood.tgz"
echo "$BLOOD_SHA" > "$dir/installed"
