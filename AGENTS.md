# Working on AMLang

Start with [the language charter](DESIGN.md), then [the compiler guide](compiler/README.md). Treat the charter as direction. Consult the executable examples, tests and source for current behavior. Update the guide and handoff notes when behavior changes. NOTATION.md documents an earlier math-oriented dialect. The original Rust interpreter is preserved at the `legacy-interpreter` tag.

## Where to work

- The active compiler starts at [compiler/compiler.am](compiler/compiler.am). Read the [source map](compiler/README.md#where-to-make-changes) and edit the relevant AMLang part. Keep language decisions in AMLang. Preserve the small Rust bootstrap in bootstrap/ (seed.rs and the lexer it reuses) until an AMLang stage0 replaces it. The seed consumes trusted compiler source only.
- am.cjs drives builds. compiler/runtime.cjs supplies Node primitives. Generated artifacts belong under compiler/out/ or a temporary directory. Only compiler/out/amc.cjs is tracked there. Regenerate it with the driver and include changes with the sources. Never edit it by hand.
- Read the current branch and diff before editing. Preserve unrelated changes. Develop on a feature branch and leave main untouched unless requested otherwise.

## What to verify

1. On a fresh checkout, `node am.cjs verify-compiler` checks the shipped bytes without executing or replacing them. After changing compiler sources, run `node am.cjs test` to start from Rust and run the compiler tests, then `node am.cjs rebuild` for the self-hosted path. Recompilation must converge. Add a success case and a failing boundary case for each new language rule. Keep bootstrap and installed outputs consistent.
2. After compiler changes, build a fresh SDK with `./am standalone` and run `compiler/linux/test.sh` against it. Test generated programs on every applicable target, including output and failure behavior.
3. Check the quick start from a clean directory. Avoid relying on stale generated compilers. Keep benchmarks reproducible with workloads, platform, toolchain and flags. Never turn a timing threshold into a correctness test.
4. Distinguish static checks, runtime guards, differential tests and proofs in diagnostics and documentation. Preserve regression cases for incorrect results. Never promote a variant based on timing alone.

When handing off, record what shipped, what was actually run, what remains uncertain and the next small experiment. Do not present a proposed API as available.

## Current milestone

Read [HANDOFF.md](HANDOFF.md) first and update it as work progresses. The [standard library reference](std/README.md) documents the current CLI APIs. Keep public policy in std/*.am. When adding a host primitive, update compiler/System.am, compiler/system.cjs and the matching headers under compiler/linux. Rebuild the generated compiler and a fresh SDK together. Run both compiler/linux/test.sh and the AMLANG_SDK integration tests described in the handoff.

## Handoff from the adaptive compiler milestone

- The Node compiler is self-hosted. The AMLang parts construct typed trees while checking source. The JS emitter spans JsExpressions.am, JsStatements.am and JsFunctions.am. Inspect a program with `node am.cjs ir compiler/examples/search.am`.
- The experimental native emitter in compiler/native.cjs lowers a subset through rustc. Python and WebAssembly share the scalar ABI. The separate Linux x86-64 compiler emits machine code in AMLang. No native ownership analysis has been implemented.
- The optional analysis in compiler/analyze.cjs is intentionally conservative. It has no general solver. The default adaptive dispatcher double-checks answers. The opt-in trusted path can return wrong results for untested inputs. Read [the policy](compiler/ADAPTIVE.md) before changing it.
- Reproduce validation with the commands above, `node am.cjs test compiler/examples/search.am`, `node am.cjs verify compiler/examples/search.am hasValue compiler/examples/search.domains.json`, and `node benchmarks/run.cjs`. Python and WebAssembly tests can skip if the tools are unavailable. Inspect skip counts. The first full milestone run exercised both.
- Regressions worth preserving include a dynamically indexed 9,007,199,254,740,991 plus two, a duplicate-sensitive first-index search, a stale sortedness fact after mutating an alias, and a candidate that misses the final element.
- IR functions retain their source path, and nodes retain the starting offset. The diagnostics helper uses them to locate errors. A deterministic 128-case arithmetic test compares the two execution targets. Next, add end offsets and runtime call-site information, move constant checking into the shared front end and expand generated cases to aliasing and variant guards. Keep the native subset explicit. Investigate safe elimination of redundant reference work inside proven domains. Measure that separately from intentionally trusting variants.
- General type parameters, ownership and lifetime inference, native self-hosting on other architectures, proof-carrying optimizations, parallel hardware dispatch, package distribution and editor tooling remain open. See [DESIGN.md](DESIGN.md) for the intended constraints.

## Search performance handoff

- The self-hosted front end recognizes two complete typed loops in `recognizeScan`. Inspect the `scan` field with `node am.cjs ir std/Search.am`. Maintain the original loop in the IR. Node probes for `compete` and `verify` use that loop. The normal Node and Rust backends can share a first-occurrence index across lookups on the same immutable snapshot. The candidate still runs in checked mode. See [the index policy](compiler/ADAPTIVE.md#when-a-loop-becomes-an-index).
- Reproduce with `node benchmarks/hot.cjs` and `node benchmarks/run.cjs`. The first uses Python 3 and measures in-process batches. Keep the unique-key workload, verification of checksums, and independent per-query tests. Changing the input distribution or launch policy changes the comparison. See [measurements and methodology](benchmarks/README.md).
- A clean checkout passed 104 compiler tests including WebAssembly and Python, the quick starts, strict checking of Search, the finite search domain and both search competitions. The Rust and AMLang bootstraps converged. All seven interpreter tests passed.
- Next, measure a range of array lifetimes and sizes around the index cutoffs. Include sorted and shuffled values, early hits, misses, one query per snapshot and peak memory. A dense table pays for a whole range and a sparse map pays per distinct value. Profile the sparse path before changing the cutoffs. Add a workload outside search such as checked aggregation over sensor readings. Preserve intermediate overflow failures when optimizing sums.

## Multi-file compiler handoff

- The shared namespace is intentional. Each part owns its source and token cursor. The root owns imports, exports and the part list. Extend the list in compiler/compiler.am and test both compiler generations. The seed handles part declarations, including dotted subfolder names, but never module resolution.
- Normal Node programs run directly from the bundled compiler without Rust. Keep the isolated distribution test in compiler/parts.test.cjs. When reviewing a snapshot diff, verify it before running any command that replaces it.
- The split passed 114 compiler tests and seven interpreter tests. All nine example and standard-library files compared against the prior compiler produced byte-identical JS and IR. Both bootstrap paths converged. Native compilation now resolves private record types in their declaring module.

## Standalone Linux x86-64 handoff

- Read [the native guide](compiler/linux/README.md). The repository launcher `./am standalone ./sdk` builds the SDK in a new directory with C++17, static libraries, binutils and a seed. Use `compiler/linux/test.sh ./sdk` alongside the original compiler tests. Leave built SDKs out of Git.
- The compiler and x86-64 emitter are AMLang. The launcher, linker and runtime use C++. Inspect X64Expressions.am, X64Statements.am and X64Functions.am. Keep bootstrap and runtime symbol names synchronized. Regenerate the bundled Node compiler after AMLang changes.
- The isolated suite compared successive native compilers, rebuilt a source edit beyond the seed grammar, checked typed IR and JS against Node, and exercised failures. All 114 earlier compiler tests and seven Rust tests passed. These checks cover examples and specific boundaries. The SDK does not implement the whole Node CLI.
- Next, profile self-compilation, strengthen memory and Unicode tests, and compare checked arithmetic across all three backends. The new emitter uses a boxed value stack. Treat the prior search speedups as specific to the Node and Rust targets.
