# AMLang

Write a readable algorithm, then give it faster implementations for inputs where they apply. AMLang can compare their answers, report a failing input and build the same checked source for Node or a native executable.

[Language charter](DESIGN.md) · [Compiler guide](compiler/README.md) · [Adaptive algorithms](compiler/ADAPTIVE.md) · [Build targets](compiler/TARGETS.md) · [Contributor handoff](AGENTS.md)

## AMLang 0.1 preview

The [standard library](std/README.md) has 18 modules for command-line work, structured data and computation. The [living handoff](HANDOFF.md) tracks the plan, results and open work. From a checkout with Node 22 or 24, try these three tools.

```sh
git diff --numstat | ./am run compiler/examples/review.am
./am run compiler/examples/rollup.am --input compiler/examples/expenses.csv
./am run compiler/examples/rank.am --input compiler/examples/feed.ndjson --limit 2
```

The first reviews a Git diff. The second totals cents from CSV and prints JSON. The third ranks JSON records by score while preserving the order of ties. Use `./am check compiler/examples/rank.am --strict` to check the program and its imports. With the Linux SDK below, substitute `./sdk/am` for `./am` in these commands.

## Native compiler preview for Linux x86-64

AMLang can now compile itself directly to a Linux executable. The standalone SDK builds, runs and tests programs and rebuilds its own compiler without Node, Rust, C++ tooling or an external linker. The included driver, linker and runtime are precompiled C++ components. Building the SDK from scratch requires additional tools.

```sh
./am standalone ./sdk
./sdk/am build compiler/examples/hello.am hello
./hello Jason
./sdk/am rebuild compiler/compiler.am next-amc
cmp sdk/amc next-amc
```

See the [native guide](compiler/linux/README.md) for prerequisites, the prebuilt SDK layout, the self-hosting test and current limitations. The new backend prioritizes independence. Existing benchmark results cover the earlier Node and Rust backends.

## Try it with Node

Use Node 22 or 24. The checkout includes a ready-to-run compiler. These commands need no Rust, npm install or compiler build. On Unix, the repository launcher `./am` delegates to the Node CLI except for `standalone`. Run these commands from the repository root.

```sh
node am.cjs run compiler/examples/search.am
node am.cjs test compiler/examples/search.am
node am.cjs compete compiler/examples/search.am hasValue
```

The demo prints `true`, `true`, `false`. Its linear scan works on any array. The binary search variant requires sorted input of at least eight elements. Set `AMLANG_TRACE=1` on the Node run to see which path was selected. Try [the broken variant](compiler/examples/broken-search.am) with `compete` to see a counterexample.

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
| Check types and simple constant preconditions | `node am.cjs check compiler/examples/ledger.am --strict` |
| Inspect the typed intermediate representation | `node am.cjs ir compiler/examples/search.am` |
| Build an executable with the Rust backend | `node am.cjs native compiler/examples/stats.am stats` |
| Use AMLang from Node | `node am.cjs library compiler/examples/search.am search.cjs` |
| Build a native Python package | `node am.cjs python compiler/examples/gcd.am number_theory` |
| Build a WebAssembly module with the optional Rust target | `node am.cjs wasm compiler/examples/gcd.am gcd.wasm` |
| Check every tuple in a small specified domain | `node am.cjs verify compiler/examples/search.am hasValue compiler/examples/search.domains.json` |
| Compare search implementations including startup | `node benchmarks/run.cjs` |
| Measure warmed batches with repeated and unique keys | `node benchmarks/hot.cjs` (also requires Python 3) |

Build commands refuse to overwrite outputs. The [examples](compiler/examples) and [standard modules](std) are small programs you can change. The Node backend has the broadest language coverage. The Rust-based `native`, Python and WebAssembly commands support [a smaller typed subset](compiler/TARGETS.md).

## Working on the compiler

[compiler.am](compiler/compiler.am) lists the source files and coordinates compilation. The [source map](compiler/README.md#where-to-make-changes) covers parsing, type checks, optimization and code generation. AMLang programs can use the same [part declarations](compiler/README.md#splitting-a-module-across-files) to share private definitions across files.

| Goal | Command | Toolchain |
| --- | --- | --- |
| Rebuild after editing the compiler | `node am.cjs rebuild` | Node and the bundled AMLang compiler |
| Verify the bundled compiler without running it | `node am.cjs verify-compiler` | Node and rustc |
| Recover a missing or broken compiler | `node am.cjs bootstrap` | Node and rustc |
| Rebuild from Rust and run the full compiler suite | `node am.cjs test` | Node and rustc, with additional Python and Wasm coverage when available |

The [bundled compiler](compiler/out/amc.cjs) is generated. Edit the AMLang sources and regenerate it. The [bootstrap guide](compiler/README.md#how-bootstrapping-works) explains what the byte comparison establishes and how the standalone compiler is built. The Node driver’s `native`, Python and WebAssembly builds use rustc with edition 2024 support.

## Scope

This is a language preview. Run trusted code only. Bounds checks, integer checks, read-only fields and contracts cover particular classes of mistakes. General proof of equivalence, a borrow checker, concurrency safety and a sandbox remain open work. [The charter](DESIGN.md) explains how we plan to evaluate progress. The [benchmark notes](benchmarks/README.md) explain why timing depends on workload and trust settings.

## Original interpreter

The Rust interpreter remains available through Cargo. It supports the original mathematical notation, the REPL and an optional SymPy checker for concrete integer calls. The [notation document](NOTATION.md) describes the earlier dialect. The compiler also understands a subset of that dialect, including the existing [module example](examples/Main.am).

```sh
cargo run -- --help
cargo run -- examples/quadratic.am --mode proof --call "Quadratic(1,-5,6)"
```

Proof mode requires Python 3 and SymPy. Set `AMLANG_PYTHON` to the interpreter in your virtual environment if needed. See [the original source](src) and [license](LICENSE).
