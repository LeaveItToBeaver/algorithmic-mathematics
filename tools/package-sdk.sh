#!/usr/bin/env bash
# Package a just-built Linux SDK from a Git checkout. Refuse stale inputs
# and publish only after testing the actual archive in a clean directory.
set -euo pipefail
export LC_ALL=C
if [[ $# != 2 ]]; then echo "usage: tools/package-sdk.sh SDK NEW-DIRECTORY" >&2; exit 1; fi
sdk=$(cd "$1" && pwd)
dest=$2
if [[ -e $dest || -L $dest ]]; then echo "Destination exists: $dest" >&2; exit 1; fi
tmp=$(mktemp -d "$(dirname "$dest")/.am-package.XXXXXXXX")
tmp=$(cd "$tmp" && pwd)
trap 'rm -rf -- "$tmp"' EXIT
root=$(cd "$(dirname "$0")/.." && pwd)
name=amlang-linux-x86_64
stage="$tmp/$name"
mkdir "$stage" "$tmp/unpacked" "$tmp/dist"

(
    cd "$root"
    cp "$sdk"/{am,amc,runtime.elf,runtime.map,LICENSE,VERSION} "$stage/"
    # Keep build outputs, credentials, and untracked local examples out.
    git ls-files -z -- compiler/compiler.am compiler/frontend compiler/analysis compiler/lowering compiler/backend \
        std examples 'tests/*.am' | xargs -0 -r cp --parents -t "$stage" --
    cmp VERSION "$stage/VERSION"
    diff -qr "$stage/std" "$sdk/std"
    cp docs/sdk.md "$stage/README.md"
    git rev-parse HEAD > "$stage/REVISION"
)
(
    cd "$stage"
    find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS
)
tar -C "$tmp" --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -cf - "$name" \
    | gzip -n > "$tmp/dist/$name.tar.gz"
(
    cd "$tmp/dist"
    sha256sum "$name.tar.gz" > SHA256SUMS
    tar -xzf "$name.tar.gz" -C "$tmp/unpacked"
    cd "$tmp/unpacked/$name"
    sha256sum --quiet -c SHA256SUMS
    am() { env -i PATH=/nonexistent ./am "$@"; }
    [[ $(am --version) == "AMLang $(cat VERSION)" ]]
    am rebuild compiler/compiler.am next-amc
    cmp amc next-amc
    am test examples/frames.am
    am test tests/standard.am
    am test tests/buffer-loops.am
    am test examples/arena/lantern.am
    am test examples/arena/collide.am
    am build examples/arena/simulate.am simulation
    [[ $(env -i PATH=/nonexistent ./simulation) == '4096 bodies, 144 ticks, checksum 3224072085804' ]]
    printf 'dddwwddddssssddddwwwwdddss\n' | am run examples/arena/lantern.am > game.log
    grep -F 'Gate reached!' game.log
)
mv -Tn -- "$tmp/dist" "$dest"
[[ ! -d "$tmp/dist" ]]
echo "Verified $dest/$name.tar.gz"
