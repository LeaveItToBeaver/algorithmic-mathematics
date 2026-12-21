# AMLang changelog

## Unreleased

Development is on [0.2](HANDOFF.md#active-milestone). The roadmap tracks proposals and the evidence needed to ship them.

### Performance

- `examples/arena/profile.am` and `node benchmarks/collide.cjs` time each collision tick by phase (motion, checked query, contact resolution) for 128 to 1,024 bodies in crowded and sparse scenes. Every configuration must match an independent all-pairs replay after every tick. CI publishes the table as a job annotation.
- Node marks typed snapshots and buffer handles with private class fields instead of a `WeakMap`, reads record fields directly and builds `Arrays.chunks` rows without revalidating them. On the CI runner (AMD EPYC 9V45, Node 22) a checked 1,024-body crowded tick fell from 17.5 ms to 5.3 ms at the median and from 24.2 ms to 5.7 ms at p95. Library callers still cannot pass forged snapshots or buffer handles.
- Linux x86-64 native loops became native regions. A loop with nested `while` loops, `Arrays.appendInt` calls, exact integer quotients and declarations inside `if` statements now runs as native code. A failed check resumes the checked code at the statement that failed, so no undo log is needed. `am loops` reports the new reasons, such as `appends to x while reading it`. Both `Spatial.nearbyPairs` implementations, `Arrays.filled`, `Arrays.range` and `Arrays.reversed` now run natively.

## [v0.1.0](https://github.com/LeaveItToBeaver/algorithmic-mathematics/releases/tag/v0.1.0) · Developer Preview · 2026-12-21

AMLang's first public release compiles programs for Node and Linux x86-64. The [standalone SDK](https://github.com/LeaveItToBeaver/algorithmic-mathematics/releases/download/v0.1.0/amlang-linux-x86_64-0_1.zip) can rebuild the compiler from the included AMLang sources.

### Language and tools

- Modules, typed records and arrays, checked integer operations, contracts and a strict checking mode.
- Adaptive algorithms with a reference implementation and guarded variants. Checked dispatch compares results by default. `compete` and `verify` help find and reduce disagreements.
- Native integer and buffer loops, with `am loops` explaining which loops qualify and where the compiler falls back to the general implementation.

### Libraries and examples

- [19 standard modules](https://github.com/LeaveItToBeaver/algorithmic-mathematics/blob/v0.1.0/std/README.md) covering CLI input, files, collections, CSV, JSON, ranking and spatial queries.
- Tools for reviewing Git changes, totaling CSV expenses and ranking newline-delimited JSON records.
- Lantern Run, a terminal game with replay and undo, plus headless simulations with ordered contacts and a fixed-step scheduler.

### Compatibility

The Node CLI supports Node 22 and 24. The native SDK targets Linux x86-64 and includes a precompiled C++ driver, linker and runtime. The Rust, Python and WebAssembly targets support smaller subsets. APIs can change during the preview. Run trusted code only.

[Release source](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/v0.1.0) · [Build and tests for 6100b70](https://github.com/LeaveItToBeaver/algorithmic-mathematics/actions/runs/50820984032) · [SDK installation](docs/native.md#using-a-prebuilt-sdk)
