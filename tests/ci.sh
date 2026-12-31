#!/bin/sh
# Run the same checks and measurements in CI and in a clean local checkout.
# A wrong answer fails the job. Elapsed times are data, never pass criteria.
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
reports=${1:-"$tmp/reports"}
mkdir "$reports"
sdk="$tmp/sdk"

./am verify-compiler
./am test
./am rebuild
./am verify-compiler
./am standalone "$sdk"
tests/native.sh "$sdk"
AMLANG_SDK="$sdk" node --test tests/stdlib.test.cjs tests/language.test.cjs
# 500 random programs and 60 random algorithms under a step limit must behave
# the same on Node and the SDK.
if command -v python3 >/dev/null; then
    python3 tests/fuzz-regions.py "$sdk/am" 0 20 "$tmp/fuzz"
    python3 tests/fuzz-methods.py "$sdk/am" 0 6 "$tmp/fuzz-methods"
fi
./am verify std/Ranking.am position examples/ranking.domains.json
./am verify std/Spatial.am nearbyPairs examples/nearby.domains.json

{
    node -v
    rustc -V
    "${CXX:-g++}" --version
    uname -sm
} > "$reports/toolchain.txt"
for suite in arithmetic motion town run ranking; do
    if [ "$suite" = arithmetic ] || [ "$suite" = motion ] || [ "$suite" = town ]; then
        node "benchmarks/$suite.cjs" "$sdk" > "$reports/$suite.json"
    else
        node "benchmarks/$suite.cjs" > "$reports/$suite.json"
    fi
    cat "$reports/$suite.json"
done
node benchmarks/feeds.cjs "$sdk" > "$reports/feeds.json"
cat "$reports/feeds.json"
node benchmarks/nearby.cjs "$sdk" --quick > "$reports/nearby.json"
cat "$reports/nearby.json"
node benchmarks/collide.cjs "$sdk" > "$reports/collide.json"
cat "$reports/collide.json"
if [ -n "${2:-}" ]; then
    tools/package-sdk.sh "$sdk" "$2"
fi
