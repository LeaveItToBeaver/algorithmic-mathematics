# AMLang changelog

## Unreleased

Development is on [0.2](HANDOFF.md#active-milestone). The roadmap tracks proposals and the evidence needed to ship them.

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
