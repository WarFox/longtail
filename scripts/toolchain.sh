#!/bin/sh
# Installs the pinned toolchain into DIR (default .toolchain): Blood, plus Zig's bundled Clang and
# wasm-ld, because Ubuntu 24.04's Clang 18 rejects Blood's wasm output. Linux x86-64, no root needed.
# To move to a new Blood: change the version and take its hash from the release's SHA256SUMS.txt.
set -eu
BLOOD=0.0.19
BLOOD_SHA=1ed9c1a22f26a5de04901a0cd2ac4e5dc86fc74dc1151231d30cc01f88a1b9c8
ZIG_URL=https://files.pythonhosted.org/packages/59/e3/2a34676370a11c36b7cd04ffb2439c1089c0530cf4b01408c77cf7f8d9c3/ziglang-0.17.1-py3-none-manylinux_2_12_x86_64.manylinux2010_x86_64.musllinux_1_1_x86_64.whl
ZIG_SHA=ea6cc5d87b033cf0aedfbc8f9549a908cae6c50ac31f1698188fa48a74524b54
dir=${1:-.toolchain}
want="$BLOOD_SHA $ZIG_SHA"
[ "$(cat "$dir/installed" 2>/dev/null || true)" = "$want" ] && exit 0
rm -rf "$dir"; mkdir -p "$dir/blood" "$dir/bin"
dir=$(cd "$dir" && pwd)
fetch() { curl -fsSL --retry 3 -o "$2" "$1"; echo "$3  $2" | sha256sum -c - >/dev/null; }
fetch "https://github.com/anomalyco/blood/releases/download/v$BLOOD/blood-$BLOOD-linux-x86_64.tar.gz" "$dir/blood.tgz" "$BLOOD_SHA"
tar -xzf "$dir/blood.tgz" -C "$dir/blood"
fetch "$ZIG_URL" "$dir/zig.zip" "$ZIG_SHA"
unzip -q "$dir/zig.zip" -d "$dir/zig"
chmod +x "$dir/zig/ziglang/zig"
rm "$dir/blood.tgz" "$dir/zig.zip"
# Wrappers find Zig next to themselves, so a cached copy works from any path.
for t in cc:clang wasm-ld:wasm-ld; do
  printf '#!/bin/sh\nexec "$(dirname "$0")/../zig/ziglang/zig" %s "$@"\n' "${t#*:}" > "$dir/bin/${t%:*}"
done
chmod +x "$dir/bin/cc" "$dir/bin/wasm-ld"
echo "$want" > "$dir/installed"
