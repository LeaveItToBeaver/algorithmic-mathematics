#!/bin/sh
# Seed a Linux SDK from the checked-in compiler. All subsequent compiler
# generations run natively, with no assembler or external linker in PATH.
set -eu
[ "$(uname -s)-$(uname -m)" = Linux-x86_64 ] || { echo 'Requires Linux x86-64' >&2; exit 1; }
[ "$#" = 1 ] || { echo 'Usage: ./am standalone <new-sdk-directory>' >&2; exit 1; }
root=$(cd "$(dirname "$0")/../.." && pwd)
src="$root/runtime/linux"
dest=$1
[ ! -e "$dest" ] && [ ! -L "$dest" ] || { echo "Destination exists: $dest" >&2; exit 1; }
tmp=$(mktemp -d "$(dirname "$dest")/.am-build.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
sdk="$tmp/sdk"
mkdir "$sdk"
cp -R "$root/std" "$sdk/std"
cp "$root/LICENSE" "$root/VERSION" "$sdk/"
export LC_ALL=C
cxx=${CXX:-g++}
# Static non-PIE linking fixes runtime addresses for direct relative calls.
set -- -std=c++17 -O2 -Wall -Wextra -static -no-pie -Wl,--build-id=none
"$cxx" "$@" -s "-DAMLANG_VERSION=\"$(cat "$root/VERSION")\"" "$src/driver.cpp" -o "$sdk/am"
"$cxx" "$@" "$src/runtime.cpp" "-Wl,-T,$src/code.ld" -o "$sdk/runtime.elf"
nm "$sdk/runtime.elf" > "$tmp/syms"
strip -s "$sdk/runtime.elf"
objdump -h "$sdk/runtime.elf" > "$tmp/sections"
awk '$2==".amtext" {print $4,$6,$3}' "$tmp/sections" > "$sdk/runtime.map"
awk '($2=="T" || $3=="rt_slots") && $3 ~ /^rt_/ {print $1,$3}' "$tmp/syms" >> "$sdk/runtime.map"

source="$root/compiler/compiler.am"
if [ -n "${AMLANG_SEED:-}" ]; then
    "$AMLANG_SEED" "$source" x64 "$root/std/index" > "$tmp/seed.obj"
else
    node "$root/compiler/out/amc.cjs" "$source" x64 "$root/std/index" > "$tmp/seed.obj"
fi
"$sdk/am" --link "$tmp/seed.obj" "$sdk/amc"
env -i PATH=/nonexistent "$sdk/am" rebuild "$source" "$tmp/amc"
cmp "$sdk/amc" "$tmp/amc"
mv "$tmp/amc" "$sdk/amc"
env -i PATH=/nonexistent "$sdk/am" test "$root/examples/search.am"
mv -Tn -- "$sdk" "$dest"
[ ! -d "$sdk" ] || exit 1
echo "Ready: $dest/am --help"
