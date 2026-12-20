# AMLang

Write a readable algorithm, then give it faster implementations for inputs where they apply. AMLang can compare their answers, report a failing input and build the same checked source for Node or a native executable.

[Language charter](DESIGN.md) · [Compiler guide](compiler/README.md) · [Adaptive algorithms](compiler/ADAPTIVE.md) · [Build targets](compiler/TARGETS.md) · [Contributor handoff](AGENTS.md)

## Try it

Use Node 22 or 24 and Rust with edition 2024 support. The compiler needs no npm install. On Unix, `./am` is shorthand for `node am.cjs`. Run these commands from the repository root.

```sh
node am.cjs bootstrap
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

Build commands refuse to overwrite outputs. The [examples](compiler/examples) and [standard modules](std) are small programs you can change. The Node backend has the broadest language coverage. Native, Python and WebAssembly support [a smaller typed subset](compiler/TARGETS.md).

## How the compiler builds itself

A small [Rust seed](compiler/seed.rs) reuses the interpreter's lexer to translate trusted compiler source. The [AMLang compiler](compiler/compiler.am) parses and checks itself, lowers to typed trees and emits a second JavaScript compiler. That compiler repeats the process. The driver requires byte-identical second and third generations before installation.

```sh
node am.cjs test
node am.cjs rebuild
```

The first command rebuilds from Rust and runs the compiler suite. The second starts with the installed compiler and uses Node alone. Standalone native applications can run without Node. Building the compiler itself still needs Node.

## Scope

This is a language preview. Run trusted code only. Bounds checks, integer checks, read-only fields and contracts cover particular classes of mistakes. General proof of equivalence, a borrow checker, concurrency safety and a sandbox remain open work. [The charter](DESIGN.md) explains how we plan to evaluate progress. The [benchmark notes](benchmarks/README.md) explain why timing depends on workload and trust settings.

## Original interpreter

The Rust interpreter remains available through Cargo. It supports the original mathematical notation, the REPL and an optional SymPy checker for concrete integer calls. The [notation document](NOTATION.md) describes the earlier dialect. The compiler also understands a subset of that dialect, including the existing [module example](examples/Main.am).

```sh
cargo run -- --help
cargo run -- examples/quadratic.am --mode proof --call "Quadratic(1,-5,6)"
```

Proof mode requires Python 3 and SymPy. Set `AMLANG_PYTHON` to the interpreter in your virtual environment if needed. See [the original source](src) and [license](LICENSE).
