# AMLang

Write a readable algorithm, then give it faster implementations for inputs where they apply. AMLang can compare their answers, report a failing input and build the same checked source for Node or a native executable.

[Language charter](docs/DESIGN.md) · [Compiler guide](docs/compiler.md) · [Adaptive algorithms](docs/adaptive.md) · [Build targets](docs/targets.md) · [Changelog](CHANGELOG.md) · [Roadmap](HANDOFF.md)

Current development version **[0.4.0-dev](VERSION)**

**[v0.1.0 Developer Preview](https://github.com/LeaveItToBeaver/algorithmic-mathematics/releases/tag/v0.1.0)** is the first public release. The [0.2 and 0.3 development milestones](HANDOFF.md#active-milestone) are implemented on `main`. Use `main` for the latest compiler and standard library. The released SDK below predates these changes.

## Try the current compiler

```sh
./am --version
./am run examples/frames.am
./am run examples/replay.am
./am verify examples/replay.am middleTick examples/replay.domains.json
./am run examples/palette.am
./am run examples/rollup.am --input examples/expenses.csv
./am library std/Ranking.am ranking.cjs
node examples/leaderboard.cjs ./ranking.cjs 2 < examples/feed.ndjson
```

The [frames example](examples/frames.am) reads `Array<Frame<Event>>`, matches movement and sample payloads, and prints `{"x":5.5,"y":1.25}`. [Data in arrays](docs/compiler.md#data-in-arrays) works with ordinary generic functions, `Option` and `Result`. For a retained window of input, see [buffer transfers and slices](std/README.md#buffer-transfers-and-slices).

[Replay game input](examples/replay.am) with `Array<(u64, Action)>`. The program prints `tick 9007199254740994 Wait` followed by `[1,1]`. The `verify` command [checks the midpoint](docs/adaptive.md#checking-wide-integers) on 21 valid tick pairs. See [enums](docs/compiler.md#enums-and-match), [tuples](docs/compiler.md#tuples), [generic functions](docs/compiler.md#generic-functions-and-types) and [64-bit arithmetic](docs/compiler.md#exact-64-bit-integers).

[Render a terminal palette](examples/palette.am) with checked byte values, Unicode characters and `Option<char>`. The example prints `░▒▓██▓▒░`. See [numeric types](docs/compiler.md#types-and-safety-boundaries) and [geometry and color](std/README.md#geometry-and-color) for more examples.

[Match both outcomes](docs/compiler.md#handling-a-failure) of a fallible call. [Save a snapshot](docs/targets.md#retaining-a-leaderboard) before a live feed changes. [Measure selection and peak memory](benchmarks/README.md#feed-snapshots-on-node-and-linux) against a stable sort and a specialized insertion loop.

## Run the released SDK on Linux x86-64

Download [amlang-linux-x86_64-0_1.zip](https://github.com/LeaveItToBeaver/algorithmic-mathematics/releases/download/v0.1.0/amlang-linux-x86_64-0_1.zip). The ZIP contains both the SDK archive and its checksum file. From a clean directory containing that ZIP, run

```sh
unzip amlang-linux-x86_64-0_1.zip
sha256sum -c SHA256SUMS
tar -xzf amlang-linux-x86_64.tar.gz
cd amlang-linux-x86_64
./am run examples/hello.am Jason
```

You should see `Hello, Jason!`. The [installation guide](docs/native.md#using-a-prebuilt-sdk) also covers verification and rebuilding the compiler.

## Try the command-line tools

The [standard library](std/README.md) has 19 modules for command-line work, structured data and computation. From a checkout with Node 22 or 24, try these three tools.

```sh
git diff --numstat | ./am run examples/review.am
./am run examples/rollup.am --input examples/expenses.csv
./am run examples/rank.am --input examples/feed.ndjson --limit 2
```

The first reviews a Git diff. The second totals cents from CSV and prints JSON. The third ranks JSON records by score while preserving the order of ties. Use `./am check examples/rank.am --strict` to check the program and its imports. With the Linux SDK below, substitute `./sdk/am` for `./am` in these commands.

## Play Lantern Run

[Lantern Run](examples/arena/lantern.am) is a turn-based terminal game written in strict AMLang. Collect three lights and reach the gate in 40 turns. A patrol's next position is visible before you move. Undo rebuilds the world from your input history.

```sh
./am run examples/arena/lantern.am
```

Use WASD and Enter to move, a period to wait, U to rewind and Q to quit. You can also paste a sequence. The same [movement loop](examples/arena/Motion.am) drives a headless simulation. Run `./am run examples/arena/simulate.am` to update 4,096 bodies for 144 ticks. The expected final checksum is 3224072085804.

[Replay collisions](examples/arena/collide.am) uses the checked spatial grid and all-pairs reference at every tick. Try `./am run examples/arena/collide.am` for 128 bodies over 120 ticks. Add `8 3 trace` to inspect positions, velocities and exchanges after each tick. Supply elapsed microseconds with `128 frames 16666 1 33333 50000` to replay six ticks in four frames. See [the simulation rules](docs/sdk.md#replay-collisions).

## Native compiler preview for Linux x86-64

AMLang can now compile itself directly to a Linux executable. The standalone SDK builds, runs and tests programs and rebuilds its own compiler without Node, Rust, C++ tooling or an external linker. The included driver, linker and runtime are precompiled C++ components. Building the SDK from scratch requires additional tools.

```sh
./am standalone ./sdk
./sdk/am build examples/hello.am hello
./hello Jason
./sdk/am rebuild compiler/compiler.am next-amc
cmp sdk/amc next-amc
```

For a development build, open a successful [build on main](https://github.com/LeaveItToBeaver/algorithmic-mathematics/actions/workflows/checks.yml?query=branch%3Amain) and download its `amlang-linux-x86_64-…` artifact. The SDK's `REVISION` file identifies the exact commit.

The Linux backend emits [checked integer and buffer loops](docs/native.md#checked-integer-loops) directly. `am loops source.am` shows which loops qualify and why the others do not. The [motion benchmark](benchmarks/README.md#fixed-step-motion) compares the standalone compiler with AMLang on Node and a handwritten JavaScript loop.

## Try it with Node

Use Node 22 or 24. The checkout includes a ready-to-run compiler. These commands need no Rust, npm install or compiler build. On Unix, the repository launcher `./am` delegates to the Node CLI except for `standalone`. Run these commands from the repository root.

```sh
node am.cjs run examples/search.am
node am.cjs test examples/search.am
node am.cjs compete examples/search.am hasValue
```

The demo prints `true`, `true`, `false`. Its linear scan works on any array. The binary search variant requires sorted input of at least eight elements. Set `AMLANG_TRACE=1` on the Node run to see which path was selected. Try [the broken variant](examples/broken-search.am) with `compete` to see a counterexample.

## One operation, two implementations

```am
algorithm maximum(values: Array<int>): int
    requires(len(values) > 0)
{
    let best = values[0];
    for (const value of values) {
        if (value > best) { best = value; }
    }
    return best;
}

variant last when (isSorted(values)) {
    return values[len(values) - 1];
}

test duplicates {
    assert(maximum([1, 4, 4]) == 4);
}

function main() {
    print(maximum([1, 4, 4]));
}
```

A variant inherits the parameters, return type and contracts of the preceding algorithm. By default, an applicable variant must agree with the reference on the actual call. A failed comparison stops execution. Typed arrays are immutable snapshots, so an ordering check stays valid if another variable changes the original collection.

## What works today

| Goal | Try |
| --- | --- |
| Check types and simple constant preconditions | `node am.cjs check examples/ledger.am --strict` |
| Inspect the typed intermediate representation | `node am.cjs ir examples/search.am` |
| Build an executable with the Rust backend | `node am.cjs native examples/stats.am stats` |
| Use AMLang from Node | `node am.cjs library examples/search.am search.cjs` |
| Build a native Python package | `node am.cjs python examples/gcd.am number_theory` |
| Build a WebAssembly module with the optional Rust target | `node am.cjs wasm examples/gcd.am gcd.wasm` |
| Check every tuple in a small specified domain | `node am.cjs verify examples/search.am hasValue examples/search.domains.json` |
| Let a program try its own methods and choose between them | `node am.cjs run examples/common.am` ([guide](docs/adaptive.md#judge-methods-inside-a-program)) |
| Compare search implementations including startup | `node benchmarks/run.cjs` |
| Measure game updates and check all positions and velocities | `node benchmarks/motion.cjs ./sdk` |
| Compare nearby pairs with an independent all-pairs scan | `node benchmarks/nearby.cjs ./sdk` ([method](benchmarks/README.md#nearby-pairs)) |
| Measure warmed batches with repeated and unique keys | `node benchmarks/hot.cjs` (also requires Python 3) |

Build commands refuse to overwrite outputs. The [examples](examples) and [standard modules](std) are small programs you can change. The Node backend has the broadest language coverage. The Rust-based `native`, Python and WebAssembly commands support [a smaller typed subset](docs/targets.md).

## Repository layout

Start new work from the latest `main`. Read [AGENTS.md](AGENTS.md) and [HANDOFF.md](HANDOFF.md) before editing. Run `tests/ci.sh` to check the compiler, build a temporary Linux SDK, exercise both runtimes and print benchmark reports. Pass a new directory such as `tests/ci.sh compiler/out/results` to keep the JSON files.

| Folder | Contents |
| --- | --- |
| [compiler](compiler) | The self-hosted compiler in AMLang. [compiler.am](compiler/compiler.am) lists its parts. `frontend/` parses, resolves modules and type-checks, `analysis/` holds strict checking and loop recognition, and `backend/js/` and `backend/x64/` generate code. `out/amc.cjs` is the generated, bundled compiler. |
| [std](std) | The standard library. See [its reference](std/README.md). |
| [examples](examples) | Small programs and the CLI examples with their data. [examples/notation](examples/notation) holds sources in the earlier math notation that the compiler still accepts. |
| [runtime](runtime) | Code linked into generated programs: `node/` for JavaScript output and `linux/` for the native SDK (C++ runtime, host primitives, linker, driver and build script). |
| [tools](tools) | The Node tooling behind `am.cjs`: builds, bootstrapping, `compete`, `verify`, constant analysis and the Rust, Python and Wasm targets. |
| [bootstrap](bootstrap) | The small Rust seed that rebuilds the compiler from source without a prior AMLang compiler. |
| [tests](tests) | The compiler suite, multi-file tests, standard-library tests for Node and the SDK, the shared AMLang test file and the native SDK harness. |
| [benchmarks](benchmarks) | Reproducible timing harnesses. |
| [docs](docs) | The charter, compiler guide, adaptive algorithm policy, build targets, native notes and the earlier notation. |
| [editors](editors) | Editor support. [editors/vscode](editors/vscode) adds AMLang syntax highlighting and a compiler problem matcher to VS Code. |

[HANDOFF.md](HANDOFF.md) tracks the current milestone.

## Working on the compiler

[compiler.am](compiler/compiler.am) lists the source files and coordinates compilation. The [source map](docs/compiler.md#where-to-make-changes) covers parsing, type checks, optimization and code generation. AMLang programs can use the same [part declarations](docs/compiler.md#splitting-a-module-across-files) to share private definitions across files.

| Goal | Command | Toolchain |
| --- | --- | --- |
| Rebuild after editing the compiler | `node am.cjs rebuild` | Node and the bundled AMLang compiler |
| Verify the bundled compiler without running it | `node am.cjs verify-compiler` | Node and rustc |
| Recover a missing or broken compiler | `node am.cjs bootstrap` | Node and rustc |
| Rebuild from Rust and run the full compiler suite | `node am.cjs test` | Node and rustc, with additional Python and Wasm coverage when available |

The [bundled compiler](compiler/out/amc.cjs) is generated. Edit the AMLang sources and regenerate it. The [bootstrap guide](docs/compiler.md#how-bootstrapping-works) explains what the byte comparison establishes and how the standalone compiler is built. The Node driver’s `native`, Python and WebAssembly builds use rustc with edition 2024 support.

## Scope

This is a language preview. Run trusted code only. Bounds checks, integer checks, read-only fields and contracts cover particular classes of mistakes. General proof of equivalence, a borrow checker, concurrency safety and a sandbox remain open work. [The charter](docs/DESIGN.md) explains how we plan to evaluate progress. The [benchmark notes](benchmarks/README.md) explain why timing depends on workload and trust settings.

## Original interpreter

The original Rust interpreter, its REPL and the SymPy proof mode are preserved at [commit 7ba9268](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/7ba9268520a70f0d56723009b48c03d697496ede). To inspect them separately, run `git worktree add --detach ../amlang-interpreter 7ba9268520a70f0d56723009b48c03d697496ede` from a full clone. The [notation document](docs/NOTATION.md) describes that earlier dialect. The compiler still understands a subset of it, shown in the [notation examples](examples/notation). See the [license](LICENSE).
