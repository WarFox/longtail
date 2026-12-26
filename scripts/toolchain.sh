#!/bin/sh
# Installs the pinned Blood compiler into DIR (default .toolchain). Linux x86-64, no root needed.
# Blood also needs Clang and wasm-ld on PATH; Ubuntu 24.04's `clang` and `lld` packages will do.
# To move to a new Blood: change the version, take its hash from the release's SHA256SUMS.txt, then
# run the tests.
set -eu
BLOOD=0.0.23
BLOOD_SHA=22bc7b4896607dfc0d69dab91db54416b94367b81646e77d12054f682866ec9a
dir=${1:-.toolchain}
[ "$(cat "$dir/installed" 2>/dev/null || true)" = "$BLOOD_SHA" ] && exit 0
rm -rf "$dir"; mkdir -p "$dir/blood"
curl -fsSL --retry 3 -o "$dir/blood.tgz" "https://github.com/anomalyco/blood/releases/download/v$BLOOD/blood-$BLOOD-linux-x86_64.tar.gz"
echo "$BLOOD_SHA  $dir/blood.tgz" | sha256sum -c - >/dev/null
tar -xzf "$dir/blood.tgz" -C "$dir/blood"
rm "$dir/blood.tgz"
echo "$BLOOD_SHA" > "$dir/installed"
