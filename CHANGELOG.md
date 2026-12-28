# AMLang changelog

## Unreleased

Current development version **[0.4.0-dev](VERSION)**

The [0.2 and 0.3 milestones](HANDOFF.md#active-milestone) are implemented on `main`. The current published preview is still v0.1.0.

### Unicode iteration, native types and record collections

- Fixed Linux string loops that split supplementary Unicode characters in half. Indexing, slicing and `len` still count UTF-16 units.
- Eligible x86-64 loops and helper functions keep bounded integers, `f32` and tag-only enums in registers. Narrowing checks and binary32 rounding run at the write. Integer and tag-only enum arrays use packed words. [Compare eight checked workloads](benchmarks/README.md#native-type-costs).
- [Data records](docs/compiler.md#records-in-collections) work in arrays, tuples, `Option`, `Result` and generic calls. Generic records support inferred and explicit type arguments. Enums support typed payloads and exhaustive bindings. `R` can name a type parameter or a record. The loop report describes payload matches using source names.
- `abs`, `min` and `max` accept exact signed and unsigned 64-bit values. The absolute value of the signed minimum fails its range check.
- [Arrays and Slices](std/README.md#buffer-transfers-and-slices) support handing off mutable storage and retaining read-only windows. The two private snapshot operations now take a transfer flag. Rebuild the compiler, runtime and standard library together.
- `./am --version` and `./am version` read the development version on Node. The Linux driver embeds it at build time. Package checks compare the executable, SDK and source version.

### Replay data and exact arithmetic

- Declare payload-free enums with `enum Action { Left, Right }` and match each member once. Immutable tuples support literal indexes, structural equality and `const` or `let` destructuring.
- Ordinary functions can declare type parameters. The compiler infers types or accepts explicit arguments, checks the generic body and reuses concrete implementations across calls and module aliases. `Arrays.at`, `Arrays.first` and `Arrays.last` return `Option<T>`.
- `i64` and `u64` provide exact, checked arithmetic on Node and standalone Linux. Wide division truncates toward zero. Wide results cross the Node library boundary as `bigint` and JSON boundaries as decimal strings. `enum`, `i64` and `u64` are reserved in their respective positions.
- [Replay](examples/replay.am) uses all four features. `compete` and `verify` accept exact 64-bit decimal inputs and preserve them in counterexamples.

### Types for game and math code

- Node and the standalone Linux SDK support checked `i8`, `u8`, `i16`, `u16`, `i32` and `u32`, finite `f32`, single-scalar `char` and the aliases `byte`, `bool` and `f64`. These names are now reserved. Integer arithmetic on widths up to 32 bits widens to checked `int` before narrowing on assignment.
- `Option<T>` lets ordinary functions return `Some(value)` or `None`. Callers match both cases or forward the same type. Node libraries return the payload or `null`.
- Adaptive algorithms accept bounded integer inputs, integer arrays and bounded results. [Palette](examples/palette.am) compares two ways to map a byte to a brightness level.
- [Geometry and Color](std/README.md#geometry-and-color) provide `Vec2`, `Vec3`, `Rect` and `Rgba` with vector arithmetic, point tests and 32-bit color packing.

### Safer libraries (0.2)

- Ordinary functions can return `Result<T, E>` using `Ok` and `Err`. Callers must match both outcomes or forward the same type. Numbers, Fs and Ranking have tagged interfaces alongside the earlier record APIs. Node receives a frozen object containing only the active payload.
- `Fs.readChunk` reads bounded UTF-8 file windows. `Csv.feed` handles logical records across windows. The rollup file path now uses both. `Cli.write` reports short writes on closed pipes.
- Mutable lists and records reject writes that would create a cycle. Snapshot, alias, hostile input and leaderboard tests cover the library boundary. The statement form `match` now has special syntax.

### Checked execution (0.3)

- Call-free x86-64 regions cache two integer variables in registers. Simple right operands avoid stack spills, integer absolute values avoid sign branches and packed comparisons preserve signed-zero equality. The spatial reference checks the full y span before skipping distant pairs on x.
- `Ranking.snapshot` supports repeated host queries. Stable insertion and heap selection stay in checked native loops. `benchmarks/feeds.cjs` verifies every answer and reports validation cost, selection time and peak memory on Node and Linux.

### Performance

- Compound buffer writes such as `b[i] += x` no longer create a function on Node. The town week takes another 20 to 26% less time and is within about 10% of the handwritten model. See [the measurements](benchmarks/README.md#town-week).
- Node checks a buffer index inside a loop with one comparison instead of three. Failures and their messages are unchanged. On an AMD Ryzen 5 7600X the nearby-pairs queries take 4 to 62% less time, contact resolution in crowded scenes 12 to 33% less, the town week 27 to 39% less and selecting 50 from a retained snapshot 5 to 27% less. See [the measurements](benchmarks/README.md#buffer-indices-on-node).
- Appending to a string on Linux no longer copies it. `s += c` grows the text in place unless something else refers to it, on the checked path too. Native loops [build strings](docs/native.md#building-strings) from characters, literals, slices and `text(x)`, read the string they are building and call `Arrays.appendString`. Escaping 80,000 characters went from 192 ms to 0.6 ms. See [the measurements](benchmarks/README.md#building-strings).
- Native loops and functions on Linux x86-64 read strings: `s[i]`, `len(s)`, `for` over a string, `contains(s, c)` and comparisons of characters. A [tokenizer kernel](benchmarks/README.md#strings-and-record-fields) went from 196 ms to 0.8 ms.
- Loops that write scalar record fields run natively on Linux, and Node writes a field of known type directly. A million steps of a falling body went from 623 ms to 4.9 ms on Linux and from 262 ms to 17 ms on Node.
- Node freezes typed snapshots when they leave a library instead of when they are made. Selecting from a retained snapshot takes about 35 to 80% less time.
- Functions no longer keep a loop on the boxed path. On Linux x86-64, a function with scalar or integer-collection parameters and a scalar result, or one that writes to a buffer, [compiles to native code](docs/native.md#native-functions), and a small body is inlined, including one that takes a record. `number` and `boolean` values, `return` and rare branches that print or build strings no longer disqualify a loop either. After a failed check a loop returns to native code instead of finishing on the boxed path. Results are compared with Node by a [differential fuzzer](docs/native.md#fuzzing-both-backends). See [the measurements](benchmarks/README.md#calls-records-and-numbers).
- The boxed path decides common operators, conversions and field reads without string comparisons or temporary copies. Call-heavy checked code takes about half as long and the native compiler about a quarter less.
- Integer remainders and exact quotients use shifts for powers of two and 32-bit division for small operands.

### Fixed

- On Linux, arithmetic between an integer and an infinity failed when the types were only known at run time, and `1 ^ NaN` and `1 ^ Infinity` were 1. Both now match Node.
- `min` and `max` on Linux returned the other operand for NaN and ignored the sign of zero. They now match Node.
- Linux wrote out every digit of numbers from 2^53 to 10^21, such as 1152921504606846976 where Node prints 1152921504606847000.
- Linux printed `1e-08` where Node prints `1e-8`, and Node printed `-0` where Linux prints `0`.
- On Node, a variant that throws is named together with its input.

### Earlier performance work

- `examples/arena/profile.am` and `node benchmarks/collide.cjs` time each collision tick by phase (motion, checked query, contact resolution) for 128 to 1,024 bodies in crowded and sparse scenes. Every configuration must match an independent all-pairs replay after every tick. CI publishes the table as a job annotation.
- Node marks typed snapshots and buffer handles with private class fields instead of a `WeakMap`, reads record fields directly and builds `Arrays.chunks` rows without revalidating them. On the CI runner (AMD EPYC 9V45, Node 22) a checked 1,024-body crowded tick fell from 17.5 ms to 5.3 ms at the median and from 24.2 ms to 5.7 ms at p95. Library callers still cannot pass forged snapshots or buffer handles.
- Linux x86-64 native loops became native regions. A loop with nested `while` loops, `Arrays.appendInt` calls, exact integer quotients and declarations inside `if` statements now runs as native code. A failed check resumes the checked code at the statement that failed, so no undo log is needed. `am loops` reports the new reasons, such as `appends to x while reading it`. Both spatial implementations, `Arrays.filled`, `Arrays.range` and `Arrays.reversed` now run natively.
- Native regions also read record fields such as `b.vx[i]` and `b.width`, compare and bind `abs` results, and inline `Arrays.swap`. The collision contact loop now runs natively. With the contact rewrite below, a checked 1,024-body crowded tick under Rosetta 2 on an Apple M1 fell from 26 ms to 5.1 ms at the median, with contact resolution going from 17 ms to 0.17 ms. Pair counts, exchanges and final state were identical. CI reports the same tick on Linux hardware.
- Contact resolution reads flat pairs from `Spatial.nearbyFlat` instead of a snapshot per pair. On Node 22 on the same M1, the checked 1,024-body crowded tick fell from 7.4 ms to 6.3 ms at the median, and sparse scenes stayed within run-to-run variation.

### Language

- Algorithms, variant guards and contracts can call other algorithms, including later declarations, imported algorithms and recursion. A called algorithm follows the same rules, so the caller stays repeatable, and one with variants runs its own checked dispatch. Calls to ordinary functions are still rejected. `Spatial` needed this to share one pair of implementations between two result shapes.
- Indexed writes accept a read-only `IntBuffer` field of a variable, as in `bodies.vx[i] = 0` or `run.lights[id] += 1`. A `let` field or a longer path still needs a local binding first, because a call in the statement could replace it.

### Standard library

- `Arrays.swap(b, i, j)` exchanges two elements after checking both indices.
- `Spatial.nearbyFlat(xs, ys, radius)` returns the pairs of `nearbyPairs` in the same order as one `Array<int>` of alternating indices. Both are checked algorithms over the same all-pairs reference and grid.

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
