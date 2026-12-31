# AMLang roadmap and living handoff

**Update this document as work progresses.** Each change to a milestone should record what works, the tests actually run, limitations, and the next small experiment. Keep commands usable from a clean checkout. Say which backend was tested. Do not mark a version complete based on an implementation alone.

## Active milestone

Current development version **[0.4.0-dev](VERSION)**

**0.4, the language feels complete, is in progress.** The owner decided on 2026-12-24 that everything above the kernel is written in AMLang: no C++, and no graphics, sound or engine library that is not ours. [The roadmap](docs/ROADMAP.md) lists everything that takes, with an order of work. Continue from the first unmarked step there.

### Runtime rules and the Small Mind workload · 2026-12-30

Small Mind needed to edit and rerun a question score without restarting a learner. [Rules](std/Rules.am) now compiles a typed guard and integer expression to a private instruction plan in AMLang. [inquiry.am](examples/inquiry.am) searches 36 expressions, adopts two versions from different sets of labeled scores and replays the first on a fresh input. `p.inspect()` returns a fresh editable definition. `p.method` goes straight into [Trial](std/Trial.am). [Algorithms](std/Algorithms.am) can also pin versions of existing methods. No parser changes or new host operations were needed.

The compiler checks the builder calls. The rule compiler checks scope, types, stack shape and a 256-node limit. Methods report refusals, insufficient budgets and arithmetic failures through `attempt`. This is a small instruction evaluator with fixed operations. Search, objectives, persistence and decisions about promotion stay in the application. [Usage and limits](docs/adaptive.md#build-a-rule-at-run-time).

The old Linux SDK rejected Small Mind's `check.am` and `grow.am` at 1 MiB. Rebuilding the SDK with [the new final ELF segment](runtime/linux/image.hpp) let both link, with 1,102,874 and 1,091,063 bytes of instructions and constants respectively. The original source for these workloads is external to this repo. The five saved conversation suites produced identical output with the old and new native binaries. In a separate comparison, a test adapter translated all 472 expressions from Small Mind's `Formula.am` and compared each to `Formula.calculate` on 100 input combinations. All 47,200 scores matched on each target.

[Native regression cases](tests/native-views.am) cover whole UTF-16 comparisons, checked ordering, record aliases and a later argument that changes the field being read. The fast paths target two views and stable scalar reads. Indexing a string list, copying a list and hashing keys are separate costs.

**Verification.** The Node bootstrap and the Linux SDK each produced identical stages 2 and 3. The isolated native suite passed, including objects with more than 1 MiB of instructions or constants. The final linker cases also checked exact image growth and rejected a damaged runtime. The focused standard library tests passed on Node and Linux, including [rule validation, replay and scoring](tests/rules.am). The combined SDK language and standard library run had 712 passes and one Rust skip. The broader Node run across compiler, parts, language and library tests had 632 passes, 21 failures and one skip before the new integration cases were added. All 21 failures depended on the missing `rustc`, including both Wasm target probes. The Rust bootstrap remains to be checked by CI.

**Next experiment.** Use the real interview log to compare a proposed rule and the previous version on fresh blocks. Track refusals and prediction accuracy as well as question count, and preserve the prior version for replay if a candidate regresses.

### Algorithms as values · 2026-12-29

**Problem.** `compete`, `verify` and `tune` compare the methods of an algorithm, but they are Node tools. A program could not name a method, ask whether its guard accepts an input, or survive one that fails. On `main` even `const f = twice;` was an unknown binding. `feature/language-core` had added [function values](docs/compiler.md#functions-as-values), and an algorithm used as one already kept its contracts and checked dispatch.

**Syntax note.** Three forms were considered for asking about an algorithm.

1. Built-in functions that take names: `accepts(hasValue, "binary", xs, key)` and `runVariant(hasValue, "binary", xs, key)`. Easy to add. A method would still not be a value, so nothing could hold a list of them, and a misspelled name would fail only at run time.
2. Members on every function value: `f.name`, `f.variants`. Short to write. Each function value would have to carry a description, or the type of every function would have to say whether it is an algorithm. Programs that never ask would pay for it.
3. **Chosen:** `const family = Algorithms.inspect(hasValue);`. The compiler answers this one call with [ordinary structs](std/Algorithms.am) that hold function values. Lists, generics, modules and type checks apply without new rules, and a program without the call compiles to the same code as before.

An algorithm with several parameters takes them as one tuple there, `family.whole.run((xs, key))`. That gives every method the type `Method<I, O>`, so [std.Trial](std/Trial.am) can be written for any algorithm.

**What shipped.** `Array<(int) => int>`, [inspection](docs/adaptive.md#inspect-an-algorithm), [attempts with a limit on steps](docs/adaptive.md#limit-the-work) and [two judges](docs/adaptive.md#two-judges), on Node and with the Linux SDK. The Rust emitter calls an algorithm through a value and refuses the rest with a message. There is one new host primitive, `attempt`, because [nothing in AMLang can go on after a failure](docs/native.md#going-on-after-a-failure). The limit on work needed none: [Methods.am](compiler/lowering/Methods.am) writes a second copy of the method that counts.

**The example does not win everywhere.** [common.am](examples/common.am) chooses between five methods by recorded times. [The table](docs/adaptive.md#does-choosing-pay) has all numbers. On Node choosing takes 59% less time than the best single method, but the trials only pay off after about 39,000 inputs. On Linux it loses even without the trials: the best method is within 9% of a perfect choice, and choosing takes twice as long as the method itself. The methods, inputs and rule for choosing were not changed after the first run.

**Evidence.** `AMLANG_REQUIRE_OPTIONAL=1 tests/ci.sh compiler/out/reports compiler/out/dist` passed in clean copies on Node 22 and 24, with Rust, Python and WebAssembly present: 654 tests on Node and 711 with the SDK, none failed or skipped, then tests/native.sh, both fuzzers, both `verify` commands, the benchmarks with their checksums and the packaged SDK. Before this work the same command passed 616 and 635. The compiler converges from Rust, on Node and on Linux.

- [algorithms.am](tests/algorithms.am) has 13 tests on both targets, and [language.test.cjs](tests/language.test.cjs) about 45 programs on wrong signatures, misuse of `inspect`, modules, cycles and failures.
- [fuzz-methods.py](tests/fuzz-methods.py) ran 400 random algorithms through about 7,700 attempts, with no difference between `attempt`, `run`, an independent count of the steps and the two targets. It found all three bugs planted in copies of the compiler, one of them only after its conditions called other algorithms more often. It also found a real one: a recursion without an end failed at a different depth on each target, so attempts now stop at 1,000 nested calls.
- Programs that do not use this compile to the same bytes. JavaScript, IR, loop reports and Linux code of all 100 other sources in the repository were compared with the compiler before this work. Five benchmarks on Linux and six on Node take the same time within 7%, in both directions. The compiler itself takes 4.14 instead of 4.04 seconds for the same source on Linux, the median of three.

**Found missing on the way.** None of these is fixed here.

- `lowerBound` on Linux reads the whole list on every call to check its order: 0.2 µs for 100 elements, 6 µs for 10,000 and 60 µs for 100,000. Node remembers which snapshots are sorted and takes about 0.1 µs. On Linux one binary search costs about as much as a scan because of this.
- A `List` passed where an `Array` is expected fails in strict mode, with an error inside [Prelude.am](std/Prelude.am).
- `print` and `text` of an `Array<int>` differ between the targets, `[ 1, 2 ]` and `1,2` on Node, `[1,2]` on Linux.
- A failed check names its place only on Node. If a variant and the reference both fail, Node reports the variant and Linux the reference. The message for a disagreement has the inputs only on Node.
- The elements of `for (const x of [0, 1])` have no type. A list literal cannot be indexed and called in one expression.
- There is no short name for a long type such as `List<Method<(Array<int>, Array<int>), Array<int>>>`.

**Limits.** Only algorithms can be tried, because an ordinary function may have changed something before it fails. A limit on steps does not limit memory, and `accepts` has no limit. An algorithm that calls another one inside an expression is counted about ten times slower than it runs on Linux. The number of steps used is not reported.

**Next experiment.** Let the Linux runtime remember that a snapshot is sorted, as Node does, and run the example again without changing it. Then give a program the number of steps that a method took. Steps are the same on every run and every target, so a program could choose by them without a clock.

### One language from two branches · 2026-12-29

**Problem.** `main` and `feature/language-core` had each added enums, `match`, generic functions, `Option` and records in arrays, with different syntax, checks and forms at run time. A program could not use both.

**What was decided.**

- Forms at run time come from `feature/language-core`: an enum without data is an integer, structs are taken apart, and [the lowering pass](compiler/lowering/LowerProgram.am) removes all of it before the native analysis. `main`'s boxed enum members and tuple snapshots are gone from both runtimes.
- From `main` come sized numbers, `i64` and `u64`, `char`, tuples, enum data without names, `Some` and `None` without a prefix, data records in `Array<T>`, draining buffers, slices, `verify` with 64-bit domains and what a JavaScript library can share.
- [A tuple is a struct](docs/compiler.md#tuples) with numbered fields. That made tuples native and assignable without code of their own.
- A generic body is checked for the types it is used with, as on `feature/language-core`. `main` checked it once with abstract types, which would have ruled out `sum<T>` without a system of constraints.
- [Values that carry no type at run time](docs/compiler.md#types-and-safety-boundaries) cannot go where none is written. On `feature/language-core` an enum became a number there, and a struct returned from an untyped function lost all fields but the first.

**Bugs found on the way.** The incoming tests/native.sh failed already on its own branch, because `settle` in the collision example is now compiled in its opened form. `ensures` on a function that returns a struct was refused and now works.

**Evidence.** `AMLANG_REQUIRE_OPTIONAL=1 tests/ci.sh compiler/out/reports compiler/out/dist` passed in clean copies of the merged tree on Node 22 and 24, with Rust, Python and WebAssembly present: 616 and 635 tests, none failed or skipped, then tests/native.sh, both `verify` commands, all benchmarks with their checksums and the packaged SDK. 6,600 more programs from [the fuzzer](tests/fuzz-regions.py), which now also writes sized numbers, gave the same output on Node and Linux. The compiler builds itself in 3.5 seconds on Linux, as on `feature/language-core`. [types.am](benchmarks/types.am) keeps its eight native loops and is as fast as on `main` (6.7 ms for the whole process on both). The town and collision workloads are as fast as on `feature/language-core`.

**Limits.** An `i64` or `u64` is boxed in a loop. Tuple patterns do not nest. `(4, -4)` does not compare with an `(i16, i16)`. An enum with data stays on the checked path. `am loops` can show a temporary name such as `t$$13`.

### Bytes and system calls · 2026-12-28

**Problem.** Nothing could hold a pixel, a file or a network message without a box or a word for every byte, and every kernel feature needed its own C++.

**What shipped.** [`Bytes`](std/README.md#bytes-and-files), a type with checked reads and writes of 1 to 8 bytes that native loops use directly, and one host primitive, `sys.call`. [System.am](std/System.am) builds files, Unix sockets and polling on it, and [Fs.am](std/Fs.am) whole files as bytes. On Node only the calls for files work.

**Evidence.** [bytes.am](tests/bytes.am) on both targets, and the fuzzer writes loops over `Bytes` that share memory.

**Limits.** Processes, the clock and reading folders still go through C++. An 8-byte value must fit in an `int`. `u64` values do not reach `Bytes` yet.

### Control flow, bits, literals and constants · 2026-12-24

**Problem.** Every search loop in the examples carried a flag instead of a `break`. Masks, hashes and colors had to be written with `%` and `/`. A named number had to be a function call or be repeated.

**What shipped.** [Control flow](docs/compiler.md#bindings-and-control-flow), [bits and literals](docs/compiler.md#bits-and-literals), [constants outside functions](docs/compiler.md#constants-outside-functions) and [modules in folders](docs/compiler.md#modules). All of it runs on Node, on Linux and in the Rust emitter. Counting loops, `break`, `continue`, `? :` and bits stay in native loops.

**Evidence.** [language.am](tests/language.am) runs each construct next to a twin that hides its types. [language.test.cjs](tests/language.test.cjs) checks what is refused and what fails, on both targets. The fuzzer now writes all of it, and 7,250 programs had no mismatch. It missed two planted bugs, a shift that loses bits without leaving the range and `xor` below the least int. Both now have tests of their own.

**Limits.** The compiler's own sources cannot use any of this until the Rust seed is replaced.

### Enums, generics and function values · 2026-12-27

**Problem.** A game has states, events and messages of several kinds. Each needed a record with a kind number and fields for every case, and nothing noticed a missing case. Any helper over a list had to be written again for each element type, or give up its types.

**What shipped.** [Enums and match](docs/compiler.md#enums-and-match), [generics](docs/compiler.md#generic-functions-and-types) with `Option<T>`, [function values](docs/compiler.md#functions-as-values), method calls and wider `Result` payloads.

**How it works.** The front end checks the program as written. A generic declaration is read again from its source for each set of types ([Generics.am](compiler/frontend/Generics.am)). [Gather.am](compiler/lowering/Gather.am) finds the copies and function values that the program really uses. [Lower.am](compiler/lowering/Lower.am) then rewrites enums, `match` and function values into integers, records, `if` and calls. The native analysis and the backends never see them. A program without any of it skips the pass.

**Evidence.** [types.am](tests/types.am) runs each construct, including the order of effects, and [language.test.cjs](tests/language.test.cjs) has about 60 programs that must be refused, on both targets.

**Limits.** The body of a generic function is checked only for the types it is used with. A function value cannot use a `let`.

### Structs, lists and operators · 2026-12-27

**Problem.** A body with a position and a speed was either a boxed record, which no native loop could keep in a list, or six `IntBuffer`s passed around by hand. Vector math had to be written one coordinate at a time. No list could hold numbers without boxing them.

**What shipped.** [Structs](docs/compiler.md#structs), [`List<T>`](docs/compiler.md#lists), operators on declared types, assignments to any path such as `bodies[i].at.x += 1`, and `text`, `print` and `encode` for every type.

**How it works.** The lowering pass takes a struct apart into its fields, wherever it is. A list of structs is one packed list per field. The native analysis and both backends see only variables, scalar fields and lists of numbers. Native regions can now append to the lists they read.

**Evidence.** A step of 10,000 bodies with 3D positions and speeds takes about 90 µs on Linux and 100 µs on Node. The same loop over objects in handwritten JavaScript takes about 32 µs, so there is a factor of three left. [lists.am](tests/lists.am) has 16 tests with twins, and [language.test.cjs](tests/language.test.cjs) covers what is refused and what fails, on both targets. The fuzzer now writes lists, structs and enums with data. It also compares each program with a twin that never takes its struct apart, because the two targets share the lowering pass and its mistakes. 5,000 programs had no mismatch. It found all five planted bugs, two of them only after the generator learned to use indices that exist.

**Bugs found on the way.** All three were in code from earlier on this branch or from this step.

- A temporary of `match` or `? :` could be missing after a native loop gave up on a statement, which ended in `unbound local` on Linux.
- `&` of two negative ints can give −2^53, which is outside the range. Node reported it. Linux checked code did not.
- Node used the storage of a buffer that was never looked up when a list was written at an index such as `len(a) - 1 - i`.

**Limits.** A loop over a list of records stays on the ordinary path. Only structs are packed. A struct of more than 200 scalars is refused.

### Collections, vectors and arguments · 2026-12-27

**Problem.** `List<T>` alone does not make a game: tables, queues, handles, sorting and vectors were still missing, and a function with five settings had to be called with all five.

**What shipped.** [Lists, tables and queues](std/README.md#lists-tables-and-queues), [vectors and geometry](std/README.md#vectors-and-geometry), [defaults, named arguments and patterns](docs/compiler.md#default-values-names-and-patterns), `==` and hashes by type ([Equality.am](compiler/frontend/Equality.am)), and list literals that take the type of their elements.

**How it works.** A default is read again from its source for each call, like a constant. `sys.same` and `sys.hash` are expanded by type while compiling. [Records.am](compiler/lowering/Records.am) gives a function that only reads fixed fields of a record a version that takes the fields, because native functions cannot take records.

**Evidence.** [collections.am](tests/collections.am) runs thousands of random operations against simple list versions. [vectors.am](tests/vectors.am) checks identities with random values. Both run on Node and Linux. The new `&`, `|` and `xor` on Node matched BigInt on 6 million pairs.

**Measured.** 200,000 insertions and 400,000 lookups with `int` keys take about 160 ms on Linux and 70 ms on Node. A JavaScript `Map` takes 15 ms. `HashMap.set` appends to four lists, which no native function can do yet, so it stays on the checked path. Sorting 200,000 integers takes 19 ms on Linux, 95 ms on Node and 41 ms with `Array.sort`.

**Limits.** A literal list of records no longer fits a parameter of type `Array`. Writing to a list parameter that grows, reading a `List` of strings or records, and `let` fields of a record parameter keep a function off the native path. The planned whole-program backend removes these limits together.

### 0.4 development · typed frames and native loops · 2026-12-28

Run `./am --version` for the active version. [VERSION](VERSION) drives both CLIs. The SDK packages that file, the source revision and a versioned driver. Update this heading's version line, the README and changelog with VERSION. The integration suite checks all three and the packaged CLI. Published versions still require a release decision.

**Problem.** Linux split `"x🦫"` into three loop iterations. A valid `char` conversion failed. Game input needed associated data, a typed collection of bodies and a way to retain input after reusing a builder. State machines and binary32 fields spent most of their time on the boxed path.

**Changes.** String iteration consumes complete code points and preserves UTF-16 indexing. Native tag-only enums, bounded integer and `f32` loops retain checks across cold branches. [Type costs](benchmarks/README.md#native-type-costs) records the benchmark, controls and medians. The [frame example](examples/frames.am) combines a generic record, payload patterns, `Array<Player>`, `Option<Player>` and [storage transfers](std/README.md#buffer-transfers-and-slices). The public APIs also accept `R` as a record or type parameter and exact 64-bit extrema. Use `./am test examples/frames.am`, `./am loops benchmarks/types.am` and `./am run benchmarks/types.am` with each toolchain.

**Local evidence.** On Node 24.24 and standalone Linux x86-64, self-compilation converged within each toolchain. All 242 Node integration tests, 235 SDK integration tests, the native regression script and the feeds and collision checks passed. The 500 generated programs agreed on results or failure, with 91 diagnostic wording differences among the 294 failures. The finite checks matched 21 midpoint, 25 ranking and 65,000 spatial calls. Local Rust was unavailable, so 21 compiler checks require [the CI toolchain](.github/workflows/checks.yml). The other 152 compiler and distribution tests passed locally.

**Boundaries and next experiment.** Typed arrays retain ordinary records by reference. Only scalar fields can be mutable in data records. Cross-module records require read-only fields. Generic record fields are read-only. Buffer draining transfers storage without invalidating aliases. A retained slice can keep a large source alive. General borrowing and lifetime inference remain open. Payloads use the checked path. Compare direct `Array<Body>` traversal with parallel buffers in the headless game, checking every tick and measuring allocations before choosing a new layout.

### Game replay and generic functions

[Replay](examples/replay.am) records `(u64, Action)` events. Adjacent ticks above the safe number range must stay distinct, every action needs a handler, and an empty history needs a typed result. The same source exercises [enums, tuple destructuring and generic functions](docs/compiler.md#tuples). [Arrays](std/Arrays.am) now provides optional element, first and last lookups. [The midpoint algorithm](docs/adaptive.md#checking-wide-integers) compares two checked implementations without overflowing the sum of its endpoints.

Node 24 and standalone Linux x86-64 both converged during self-compilation. Locally, 197 Node integration tests and 190 SDK integration tests passed, including 144 arithmetic comparisons against BigInt. The native regression script, feeds and collision benchmarks and all 500 differential programs completed. Of 294 rejected generated programs, 91 differed in diagnostic wording. The local environment lacked Rust, so the independent bootstrap and Rust-dependent tests run in [CI](.github/workflows/checks.yml).

Keep wide values separate from the existing safe-integer optimizations. JavaScript uses `bigint` and the Linux runtime uses a 64-bit payload with checked wider arithmetic. The compiler specializes ordinary functions with data arguments. Generic records followed in 0.4. Type constraints remain open. The next experiment is to measure the allocation cost of tuple snapshots during a long replay and compare it with parallel arrays while checking the final state and every tick.

### Checked data types and game data

The terminal renderer in [palette.am](examples/palette.am) needs to distinguish a missing glyph from a valid character, keep channels in 0–255 and check the brightness calculation across all possible inputs. The compiler now supports [bounded integers, binary32 and Unicode scalars](docs/compiler.md#types-and-safety-boundaries) and [optional returns](docs/compiler.md#handling-an-absent-value). [Geometry and Color](std/README.md#geometry-and-color) implement vectors, rectangles and packed pixels in AMLang without new host primitives.

Node 24 and the Linux x86-64 SDK both rebuilt to identical second and third stages within each toolchain. The native regression script, 145 Node integration tests, 138 SDK integration tests and five targeted compiler tests passed locally. These include a finite comparison of all 256 byte values for `shade`, checked writes in loops and option forwarding across modules. Use [the CI workflow](.github/workflows/checks.yml) to reproduce the independent Rust bootstrap and optional targets. The local environment lacked `rustc`.

The bounds specify valid values. This earlier milestone used general storage for the new array types. The 0.4 work packs bounded integers into words and preserves the narrowing checks. The Rust emitter, Python and Wasm bridges retain their smaller subset. A useful next experiment is to measure an `Array<u8>` palette against one-byte storage while preserving snapshot isolation and overflow failures.

### 0.2 and 0.3

**0.2 and 0.3 are complete as development milestones on `main`.** The published [v0.1.0 Developer Preview](https://github.com/LeaveItToBeaver/algorithmic-mathematics/releases/tag/v0.1.0) stays frozen at [6100b70](https://github.com/LeaveItToBeaver/algorithmic-mathematics/commit/6100b70d14f4da6c807368cb5cb6798adc52c6b7). Keep new changes under [Unreleased](CHANGELOG.md#unreleased) until a release decision. The branch includes all eight commits through [8dc23db](https://github.com/LeaveItToBeaver/algorithmic-mathematics/commit/8dc23db6b686564d338fa1586bf417cd4941f52b) from `feature/checked-tick-performance`.

### 0.2 evidence

| Goal | Delivered and checked on 2026-12-21 |
| --- | --- |
| Handle failure | [Result and match](docs/compiler.md#handling-a-failure) support ordinary functions with scalar or typed-array payloads. Numbers, Fs and Ranking expose fallible calls. [Tests](tests/stdlib.test.cjs) reject missing arms, wrong payloads, forgotten calls, dynamic erasure and incompatible forwarding. Legacy record APIs remain opt-in checks. |
| Retain shared data safely | [Aliasing rules](docs/compiler.md#sharing-and-lifetime) cover handles, immutable snapshots and owner lifetime. Both runtimes reject cyclic AMLang writes and out-of-range alias writes. Tests cover a snapshot returned across frames, post-freeze mutation, forged handles and hostile JS arrays. |
| Bound input | [File windows and CSV framing](std/README.md#bounded-file-and-csv-input) drive the rollup file path. Both targets exercised 4–29 byte windows, split Unicode, escaped quotes, embedded newlines, blank rows, CRLF, invalid bytes, oversize rows, draining a 2 MiB line and a closed pipe. Only one new private host operation, `sys.chunk`, was needed. |
| Exercise a host client | [Leaderboard](examples/leaderboard.cjs) checks a live feed through a compiled library and retains frozen copies. A stable JS sort verifies selected rows after mutation. See the [interface and compatibility limits](docs/targets.md#retaining-a-leaderboard). |

### 0.3 evidence

- [Feed measurements](benchmarks/README.md#feed-snapshots-on-node-and-linux) cover fresh and retained snapshots, validation, peak RSS and two JS baselines. The native implementation now keeps heap and insertion work inside integer loops. The optional baseline SDK run matched all 3,648 ordered results, including warmups. With 16,384 scores and K=50, a bursty feed fell from 21,904 to 67 µs in the native reuse case. This is a whole-stack comparison on synthetic feeds. Handwritten JS insertion still beat Node AMLang at K=50.
- The collision reference checks the entire y span once, then computes y distances only for x candidates. Every x difference is still checked. The grid variant and independent all-pairs replay remain enabled. The compiler caches two loop variables in call-free regions and spills both before fallback. Packed comparisons preserve signed-zero equality.
- Local 120-tick runs on an AMD EPYC 9V74 at 1,024 bodies compared `8dc23db` with the new build. Crowded medians fell from 4,260 to 2,808 µs on native Linux and 6,369 to 5,393 µs on Node. Sparse medians fell from 2,647 to 1,368 µs and 2,331 to 1,930 µs respectively. Crowded Node p95 increased from 7,811 to 9,964 µs. The new crowded runs exceeded 16.67 ms once on Linux and twice on Node. Measure tails on a dedicated runner before setting a frame budget.
- Local Linux x86-64 with Node 24.24.0, Rust 1.90.0, Wasm, Python, curl and GCC 14.2 passed 248 compiler tests and 85 SDK integration tests with zero skips. The independent Rust build matched the bundled compiler. Native stages reproduced byte-for-byte without Node or Rust in PATH. The ranking and spatial finite checks matched 25 and 65,000 eligible calls respectively. These finite tests cover only the enumerated domains.

**Next work.** The Node ranking gap and frame tails were [studied on 2026-12-22](#strings-record-fields-and-node-snapshots--2026-12-22). Building strings [followed on 2026-12-24](#building-strings--2026-12-24). Start from the next experiment there. Keep earlier experiments as historical baselines.

### Structure without a speed cliff · 2026-12-21

**Problem.** Moving the body of a native loop into a helper took it from 20 ms to about 1 s. The same happened with a `number` variable, a record accessor, recursion, an early `return` or one rare `print`. A single negative zero left the rest of a loop on the boxed path. Clear code was the slow code.

**What shipped.** [Native functions](docs/native.md#native-functions), inlining, `number` and `boolean` values, cold branches, re-entry after a failed check, register allocation by use and a faster boxed path. Checks, contracts, failure messages and the recursion limit are unchanged.

**Evidence.** The [function tests](tests/native-functions.am) and a [differential fuzzer](docs/native.md#fuzzing-both-backends) run on both targets. Planted bugs in calls, saved registers, resumption, inlining, NaN and the sign of zero were caught by one of the two. Restoring r8 and r9 after a writer continues is the exception: removing it was not detected, because wrong bounds happened to fail safely. See [the measurements](benchmarks/README.md#calls-records-and-numbers).

**What remains on the boxed path.** Comparing whole strings, reading an `Array<string>` and `slice` outside a string being built, which is most of what the compiler and the CLI examples do. Then writes to fields that hold a string, record or buffer, records and arrays created in a loop, `^`, nested `for` loops, calls to algorithms with variants, and a writing call used inside a condition or expression. The Rust, Python and Wasm targets do not use this work.

### Strings, record fields and Node snapshots · 2026-12-22

**What shipped.** [Native strings](docs/native.md#strings), native writes to scalar record fields, direct field writes on Node, and snapshots that Node freezes only when they leave a library. See [the measurements](benchmarks/README.md#strings-and-record-fields).

**A mistake to learn from.** The faster boxed path added on 2026-12-21 checked the result of `/` as an integer. On Linux, `1 / x` failed whenever the types were only known at run time and the result was a fraction. No test and no fuzzed program did that. It is fixed, and [operators.am](tests/operators.am) now compares every operator on both targets. That program also found two older differences with infinities and NaN.

**The two open questions from 0.3.**

- *Node ranking gap.* Frozen arrays were the main cost: V8 reads them three to four times slower. Reuse now beats handwritten JS insertion at K=10, ties on one K=50 feed and still loses the other two by 20 to 40%. See [the table](benchmarks/README.md#node-reuse-on-2026-12-22) and the [follow-up on a second CPU](#one-check-per-buffer-index-on-node--2026-12-24).
- *Frame tails.* Four alternating runs per build showed no frame over 16.67 ms at 1,024 bodies. One unchanged Linux binary varied by up to 50% between runs, so this machine cannot settle p99. That still needs an idle, dedicated one.

**Evidence.** [String tests](tests/native-text.am), [field tests](tests/native-records.am) and the fuzzer, extended with strings and with two names for one record. 10,250 programs with field writes and 10,500 with strings had no mismatch. Bugs planted in the string, field and snapshot code were caught, except three in the field code that cannot change a result.

**Next experiment at the time.** Building strings, now [done](#building-strings--2026-12-24). Checked dispatch still runs the reference on every call.

### Building strings · 2026-12-24

**Problem.** `out += c` copied the whole string on every step on Linux. Escaping 80,000 characters for JSON took 192 ms against 3.3 ms on Node, and twice the text took three to eight times as long.

**What shipped.** A string grows in place when only its own variable refers to it, on the checked path and in native loops. [Native loops](docs/native.md#building-strings) also assign strings, read the string they are building and call `Arrays.appendString`. The runtime gained two private operations, `rt_build` and `rt_append_unit`. Node needed no change.

**Result.** Escaping takes 0.6 ms and the cost is linear. See [the measurements](benchmarks/README.md#building-strings). `Text.lines` was already linear and did not change. Nor did the compiler: on the same input it executes 0.5% fewer instructions. A profile of it compiling itself shows copies of values, reference counts and field reads, not strings.

**Evidence.** [build tests](tests/native-build.am) for every kind of holder, self-reference, resumption and strings declared in a loop. The [fuzzer](docs/native.md#fuzzing-both-backends) now builds, shares and slices strings. Planted bugs in the reference count, the renewed address and length, stack alignment, the order of pieces and the keep flag were each caught. A missing reload of r8 and r9 was not caught by running anything, because wrong bounds fail safely. tests/native.sh now looks for it in the object file.

**Also fixed.** The fuzzer found that Linux wrote out every digit of numbers from 2^53 to 10^21, where Node rounds to the shortest digits. That was older than this work.

**What remains.** `p.s += c` on a record field and `s = c + s` still copy the text. A field needs a rule for pieces that call a function, since the call could write the same field. Building in a native function, `push` and comparing two strings still leave native code.

### One check per buffer index on Node · 2026-12-24

**Problem.** Node ranking lost to a handwritten insertion loop at K=50. The code generated for its loops made three checks on a buffer index such as `order[j - 1]`: the safe range of the difference, its sign and its bounds.

**What shipped.** Loops that bind a buffer's storage make one comparison instead. The three checks still decide the message when it fails. A write whose value can fail keeps the separate checks, so the first error stays the same. The selection thresholds are unchanged.

**Result.** The ranking gap from 2026-12-22 does not appear on this second CPU, a Ryzen 5 7600X, with or without the change. By the medians of `feeds.cjs`, reuse now beats handwritten insertion on all three K=50 feeds. With a longer warmup insertion still wins votes by 25 to 31 µs. The larger gains are elsewhere: checked nearby pairs take up to 62% less time and the town week 27 to 39% less. See [the measurements](benchmarks/README.md#buffer-indices-on-node).

**Evidence.** Eleven failure cases in [the library tests](tests/stdlib.test.cjs) cover signs, bounds, sums and products beyond the safe range, remainders by zero and a write where index and value are both wrong. They pass on Node and with a Linux SDK. Four planted bugs in the comparison were each caught. One of them needed an extra test, because a read at NaN fails later with the same message and only a write is lost.

### Compound buffer writes on Node · 2026-12-24

**Problem.** `b[i] += x` evaluates its index once. On Node that meant creating and calling a function on every write. The town example does so at least once per resident and hour.

**What shipped.** The statement is now a block with a constant for the index. In a loop that binds the storage, reading the old value makes all checks of the index. The write keeps its own check. Leaving that out was tried and was not measurably faster.

**Result.** The town week takes 20 to 26% less time on Node, about 10% more than the handwritten model. Nearby pairs and the collision tick stayed within run-to-run variation. See [the measurements](benchmarks/README.md#town-week).

**Evidence.** Seven failure cases and a test of the generated code cover the order of failures and an index that calls a function. The compilers before and after gave the same output and the same failure messages for 2,000 fuzzed programs, 1,238 of which fail. Three planted bugs were caught, one only after adding a case outside loops.

## Goal

Make clear, familiar code useful for real programs. Let developers add explicit types, contracts and faster implementations while keeping observable results and safety checks. Keep the native compiler able to rebuild itself. [DESIGN.md](docs/DESIGN.md) defines the longer-term principles and [AGENTS.md](AGENTS.md) covers contribution and bootstrap rules.

## Active base and integration

Start new branches from `main`. The previous main tip `5f770aa` was already an ancestor of `feature/self-hosted-compiler` at `0cfd3c6`, so the compiler history can move to main by fast-forward. Keep release tags separate from this integration.

On 2026-12-24 every other branch was compared with `feature/self-hosted-compiler`. All were already contained in it except `cleanup/repo-layout`, whose four commits are an earlier copy of the ones replayed as `cleanup/layout-on-0.1`. It added nothing. The merged branches were then deleted on GitHub, which keeps `main` and `feature/self-hosted-compiler`.

[Merge aa9a635](https://github.com/LeaveItToBeaver/algorithmic-mathematics/commit/aa9a635df0f34287004a0fcb428ae1bcb664acd5) integrates `feature/nearby-pairs` at 0954d16 with the compiler work through 7c5fb8b. The four commits in `cleanup/layout-on-0.1` already descended from ee871c0 and were fast-forwarded through f1ec6d4. Use the role-based [repository layout](README.md#repository-layout). The interpreter is available at [7ba9268](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/7ba9268520a70f0d56723009b48c03d697496ede). Its tests belong to the historical interpreter. The active Rust code is the bootstrap seed, lexer and optional Rust-emitting tooling.

The reported arithmetic regression led to a dedicated [standalone benchmark](benchmarks/arithmetic.cjs) and an [integer loop fast path](docs/native.md#checked-integer-loops). Preserve every intermediate check and keep operations with externally visible effects outside speculative execution. `Text.lines` and ASCII case mapping now live entirely in AMLang above existing primitives. The original scalar change added two private Linux integer conversions. Indexed loops add one private storage view. Bounded terminal input adds one standard-library host operation, `sys.readLine`. The existing clock operation now supplies microseconds internally. Build the SDK and std together.

The ranking example now chooses ordered traversal, a suffix heap, a prefix heap or insertion with a mid-scan heap handoff. Selection uses actual data and work performed. This is library policy. `Ranking.position` remains the separate checked `algorithm` and `variant` example. A specialized JS insertion loop still wins many random cases.

## Game engine direction

The immediate goal is a language capable of building a small interactive world. [Lantern Run](examples/arena/lantern.am) is playable with `./am run examples/arena/lantern.am`. Preview, collision, replay and undo use deterministic ticks. The [headless simulation](examples/arena/simulate.am) uses the same [axis update](examples/arena/Motion.am) for thousands of bodies. [Contact replay](examples/arena/collide.am) now adds deterministic velocity exchanges and a [60 Hz scheduler](examples/arena/FixedStep.am) for supplied frame intervals. A window, renderer, audio and continuous collision detection are still open.

1. Exercise a language feature in a real program first. This workload needed indexed mutation, a stable snapshot for the patrol preview, timing finer than milliseconds, and input without reading to EOF.
2. Use [the benchmark](benchmarks/README.md#fixed-step-motion) as a regression case. At 4,096 bodies an observed Linux median went from 8,127 µs to 44 µs. Handwritten JS still won this fixture at 15 µs. Measure again on the same hardware before attributing a change to the compiler.
3. Keep spatial queries, collision response and the scheduler independent of rendering. [Spatial.nearbyFlat](std/Spatial.am) supplies ordered contacts as alternating indices and `Spatial.nearbyPairs` as rows. Keep the headless tests as a replay oracle for a later windowed version. Avoid adding graphics policy to the host layer.

## Execution plan

| Step | Deliverable | Evidence needed |
| --- | --- | --- |
| 0.1 · Released | CLI, language core, standard library and Linux SDK | See the completed A–D checks below and [release validation](#verification). |
| 0.2 · Implemented | Safer computational libraries | [Results, shared data, bounded input and a real client](#02-evidence) |
| 0.3 · Implemented | Faster adaptive execution | Preserve ties, errors and ordering, check against independent implementations and compare full checked costs with handwritten alternatives on the same hardware. |

The initial CLI targets are Node and the standalone Linux x86-64 SDK. Keep the Rust-emitting backend and Python and Wasm bridges working for their existing subset. Add targeted features only when tests cover their behavior there. Later milestones require their own evidence. No automatic promotion on timing alone.

## Status · 2026-12-21

**Released baseline.** The starting point at 7ba9268 had Search and Stats. The [v0.1.0 API reference](https://github.com/LeaveItToBeaver/algorithmic-mathematics/blob/v0.1.0/std/README.md) lists 19 modules. The Node and independent Linux x86-64 compilers share qualified calls, typed string and array slices, immutable exported records, checked compound field writes and strict type checking. The Node command also does limited constant analysis. Neither path proves safety for all inputs.

| Deliverable | Current evidence |
| --- | --- |
| 0.1 A | Import aliases, privacy, record identity, forbidden writes, arithmetic overflow and dynamic-type rejection have positive and negative tests. |
| 0.1 B | [review.am](examples/review.am) accepts Git numstat input through stdin or a file. Both targets reported 17 files, +1,576 and −16 for the same saved diff. CLI tests cover separate output streams, status, environment, invalid UTF-8 and exclusive creation. |
| 0.1 C | [rollup.am](examples/rollup.am) totals integer cents from CSV into JSON. [rank.am](examples/rank.am) selects the best K records from newline-delimited JSON. Shared tests cover Unicode, malformed inputs, immutable snapshots, maps, sets and patterns. Process capture and optional curl-backed GET have integration tests, including a loopback server. |
| 0.1 D | The [packager](tools/package-sdk.sh) checks the SDK against the checkout, extracts the tarball, verifies checksums, reproduces the compiler, runs the game and checks simulation output. The [release ZIP](docs/native.md#using-a-prebuilt-sdk) remains available separately from the 30-day CI artifacts. Keep binaries out of Git. |
| Game workload | Both targets support checked indexing on IntBuffer, compound assignments, `Arrays.filled`, `Time.monotonicMicros` and `Cli.readLine`. [Recovery tests](tests/buffer-loops.am) exercise signed zero, repeated writes to an aliased address, immutable snapshots, nested indexing and iteration. Native loops also accept `&&`, `||`, `!` and buffer writes inside `if` statements, and `am loops` names the first reason a loop stays checked. [Town.am](examples/town/Town.am) is the regression workload for both. Linux native regions now cover nested `while` loops, appends, exact quotients, record fields, `abs` and `Arrays.swap`, with resumption at the failed statement ([tests](tests/native-regions.am)). |
| 0.2 library | [Ranking](std/Ranking.am) is a checked computational library with a frozen JS record interface. Typed inputs reject invalid scores. Negative and oversized counts produce recoverable results through `tryTop`. Mutation and lookalike records have regression tests. |
| Nearby pairs | [Spatial.nearbyPairs](std/Spatial.am) is a checked `algorithm` with an all-pairs reference and a uniform-grid variant. `Spatial.nearbyFlat` returns the same pairs flat from the same two implementations. Both targets compare the pair lists on every call. `compete` and `verify` accept buffer inputs and list results and shrink counterexamples. A planted cell-boundary bug shrank to two bodies. [Measurements](benchmarks/nearby/RESULTS.md) include build time, peak RSS and tick percentiles for four implementations. |
| Collision replay | The strict [arena](examples/arena/collide.am) resolves ordered contacts from `Spatial.nearbyFlat`. [Shared tests](tests/stdlib.test.cjs) compare 40 ticks of full state to a separate all-pairs model on Node and Linux. Frame replay carries fractional time and limits catch-up work. [profile.am](examples/arena/profile.am) times each phase and [collide.cjs](benchmarks/collide.cjs) replays every tick independently before using the timings. |
| 0.3 ranking | The two runtimes agree with an independent full sort on 256 generated inputs. The ordered `position` variant matched 25 eligible calls among 70 finite combinations, with 32 precondition exclusions. The separate `top` implementation uses ordered runs, insertion or a bounded heap. See the [benchmark and tradeoffs](benchmarks/README.md#checked-feed-ranking). |

### Nearby pairs · 2026-12-21

**Problem hit while writing it.** An all-pairs reference and a grid could not be written as an `algorithm`. Results had to be `int`, `uint` or `boolean`, so a list of pairs could not be compared. Algorithm bodies could not write any buffer, so neither version could collect pairs or build cell lists. Typed arrays held only scalars, and strict mode rejects an untyped list of pairs. The lexer did not close `Array<Array<int>>=`. `compete` generated only search-shaped inputs, compared results with `===` and spent about 27 s timing a single 256-body scene.

**What shipped.**

- Language: algorithms accept read-only `IntBuffer` parameters and return typed arrays of `int`, `uint` or `boolean` at any depth. `Array<Array<int>>` is a type. A `const` bound directly to `Arrays.ints()` or `Arrays.filled(...)` inside an algorithm is scratch storage that accepts writes and appends. Parameters, aliases and `let` bindings do not. Algorithms may call `ints`, `filled`, `appendInt`, `toInts` and `chunks` from `std.Arrays`, matched by resolved name. Each rule has success and rejection tests, including a local module named Arrays. These are static checks.
- One host primitive, `sys.chunks`, behind `Arrays.chunks(values, width)`, whose preconditions are in AMLang. It is implemented in System.am, runtime/node/system.cjs and runtime/linux/collections.hpp.
- Checked dispatch compares results element by element at any depth on Node (`$same`) and Linux (`rt_same`), with negative zero equal to zero. Node disagreement messages show buffer contents.
- [Spatial](std/Spatial.am): `nearbyPairs(xs, ys, radius)` returns `[i, j]` pairs, i < j, at Euclidean distance at most the radius, ordered by i and then j. The `grid` variant uses cells at least the radius wide with boundaries at multiples of the cell size, doubling the size until at most 4n + 16 cells cover the scene. Both versions fail on the same overflowing scenes.
- [compete.cjs](tools/compete.cjs): JSON arrays become fresh checked buffers. Buffer algorithms get 560 generated scenes. List results report `missing` and `unexpected` entries. The shrinker removes the same body from parallel arrays, simplifies scalars and coordinates, and stops after 512 attempts. Timing batches are bounded to about 10 ms of reference work, which took the 256-body run from about 27 s to 0.16 s locally.
- The Rust emitter now rejects algorithm array results with a `native target` diagnostic instead of emitting Rust that fails to compile. Buffer and nested types were already rejected there, and through it by Python and Wasm.

**Planted bug.** A compiler test copies std/Spatial.am into a temporary directory and replaces `while (nx <= cx + 1 && nx < wide) {` with `while (nx <= cx && nx < wide) {`, asserting the line occurs exactly once. Each body then skips the column to its right. The shipped module keeps the original line. On Node, `compete` failed on the 142nd generated scene, the 62nd eligible one: bodies at (−1, 12), (20, 8) and (16, 5) with radius 5, missing pair `[1,2]` at distance exactly 5. It shrank that to `[[4,0],[0,0],4]`, two bodies one radius apart across the cell boundary at x = 4, with `missing` `[[0,1]]` and `unexpected` `[]`. A jittered 16 × 16 lattice of 256 bodies shrank to `[[2,0],[0,0],2]`. `verify` on the finite domain found `[[0,-1],[0,0],1]`. The unmodified module matched on all three inputs.

**Original branch validation.** On the local machine (openSUSE Tumbleweed, AMD Ryzen 5 7600X, Node 24.22.3, rustc 1.96.0):

- `./am test` ran 199 tests: 197 passed and the 2 Wasm tests skipped because the wasm32 target is not installed. `./am rebuild` converged. `./am verify-compiler` reproduced compiler/out/amc.cjs, SHA-256 e5450e09aefe5ca08c92c8cd547eca978361b8e4851a30e14afe7d351e99224f.
- `./am compete std/Spatial.am nearbyPairs` matched: 560 cases, none excluded, 480 eligible. `./am verify std/Spatial.am nearbyPairs examples/nearby.domains.json` matched: 97,344 cases, 32,240 excluded and 65,000 eligible.
- `./am standalone` cannot link locally because static glibc is missing (`cannot find -lm`, `-lc`). The SDK was built in a container instead.

A container replica of the GitHub job ran `tests/ci.sh` with both output paths and `AMLANG_REQUIRE_OPTIONAL=1` on the working tree, committed to a throwaway repository. It used Ubuntu 24.04, Node 24.24.0 and 22.24.0, rustc 1.90.0 with wasm32, g++ 13.3.0, Python 3 and curl. On both Node versions the compiler suite passed 199 of 199 tests with no skips. The SDK harness passed every section, including `am test tests/standard.am` with the `nestedSnapshots` and `nearbyPairs` tests. The SDK integration suite passed 57 of 57. Both finite-domain checks matched, the benchmarks reported checksums, and the packager verified the archive.

Informational timings from `compete` on the local machine: on generated scenes of up to 65 bodies the reference took about 79–97 µs per call and the guarded grid 106–114 µs. On the 256-body lattice they took 1.50 ms and 0.44 ms. These exclude checked dispatch, which runs both.

### Integrated benchmark and arena · 2026-12-21

- `./am loops std/Spatial.am` exposed the cost of calling `abs` and growing a result buffer in the distance scan. Both implementations now stage at most one row of matches in reusable scratch space. The quadratic reference and linked-list grid keep checked integer arithmetic in their inner loops. The report now visits variant bodies too. We kept all pairs as the reference, the nested output type and the original motion control.
- Grid dimensions previously added two border cells before reducing an oversized grid. That could reject a legal span of 9,007,199,254,740,991. Both axes have regression cases at the limit. Both differences are still evaluated even when one axis alone excludes a pair. A span beyond the safe range still fails.
- [Finite verification](tools/compete.cjs) now streams the Cartesian product, reuses each reference result across eligible variants and retains only the first failing row for each. The initial attempt timed out while benchmarking on the same host. The streaming verifier matched all 65,000 eligible grid calls out of 97,344 combinations under the same 30-second limit. The guard, exclusions, enumeration order and shrinking behavior stay the same.
- [The benchmark](benchmarks/README.md#nearby-pairs) runs checked Node, explicitly trusted Node, the checked Linux SDK and handwritten JS. Every distinct scene is checked against an independent double loop before collecting timings. CI runs a small correctness check. Use the full command below for 100 samples per case. See [measurements](benchmarks/nearby/RESULTS.md) for latency and memory.
- [Collisions.am](examples/arena/Collisions.am) applies `Motion.step` to both axes, then swaps one velocity component for pairs closing along their dominant axis. Pairs within eight units resolve in stable index order. Ties choose x and coincident centers are skipped. The [scheduler](examples/arena/FixedStep.am) runs at 60 Hz with a four-tick cap per frame. It reports dropped ticks while retaining fractional credit. No new host operation was needed.
- Both backends reported 1,159 velocity exchanges over 120 ticks with 128 bodies. Shared tests compare the positions and velocities of every body and the exchange count on every tick of a 40-tick replay. They also check equivalent elapsed-time schedules, a one-second stall and negative elapsed input. AMLang tests cover closing, separating, coincident, tie and chained contacts.

**Limitations.**

- At 4,096 bodies the reference examines 8,386,560 pairs each tick. Checked dispatch pays this cost even in a sparse scene. Linux always checks. Only explicit Node `--trust-variants` skips the reference here. Passing sampled scenes and finite domains cannot establish equivalence on all inputs.
- `nearbyPairs` allocates a snapshot per pair and output can be quadratic. Contact replay now uses `nearbyFlat`, which returns one flat snapshot. Discrete contacts can tunnel between ticks and never separate overlapping positions. A 60 Hz schedule defines simulated time and does not guarantee 60 real-time updates per second.
- A JS library built with `node am.cjs library` rejects plain arrays for `IntBuffer` parameters. This predates the change.
- The shrinker is greedy. It reached two bodies here, but other failures can stop at a larger input when the budget runs out.
- Scratch-buffer rules are syntactic and do not bound allocation inside an algorithm.

### Collision tick · 2026-12-21

Branch `feature/checked-tick-performance`, from 3fccfb8. Checking stayed on for every measurement below.

**Problem hit while writing it.** The [profile](examples/arena/profile.am) split a checked tick into motion, query and contact time. At 1,024 crowded bodies on the CI runner (AMD EPYC 9V45), Node spent most of a 17.5 ms median tick validating snapshot and buffer handles through a `WeakMap`. Linux spent 21.9 ms of a 31.5 ms tick in the query and 9.5 ms in contact resolution, because the spatial loops appended to buffers and nested loops, which kept them on the boxed path. The contact loop called a helper per pair and read a snapshot row per pair. Writing a faster contact loop then hit four language gaps. An algorithm could not call another algorithm, so `Spatial` could not offer two result shapes from one implementation. Indexed writes needed a local alias of every record field, as in `const lights = run.lights`, written three times in the arena. No standard swap existed. Native regions rejected fields and `abs`.

**What shipped, in order.**

1. c1e1bf2: the per-phase profile and [collide.cjs](benchmarks/collide.cjs), which replays every tick in an independent JS model and compares pair counts, exchange counts and the final state of every body before using a timing.
2. 717b514: Node stamps typed snapshots and buffer handles with private class fields. On the EPYC 9V45 with Node 22, the checked 1,024-body crowded tick fell from 17.5 ms to 5.3 ms at p50 and from 24.2 ms to 5.7 ms at p95.
3. 0af7ab7 and 168c6cb: Linux [native regions](docs/native.md#checked-integer-loops). A loop and its nested `while` loops compile together, and appends, exact quotients and declarations inside `if` statements stay native. A failed check resumes the ordinary code at the statement that failed. In the CI run of 168c6cb (Intel Xeon), the checked 1,024 crowded query took 5.3 ms against 3.7 ms for the reference alone, and the sparse query 2.28 ms against 2.20 ms. Contact resolution was still boxed at 14.9 ms (Xeon Platinum 8573C).
4. This change set: algorithms may call algorithms, indexed writes through read-only buffer fields, `Arrays.swap`, `Spatial.nearbyFlat`, native region fields, `abs` and swaps, and a contact loop over flat pairs. `Collisions.settle` is one native region.

**Measured on an Apple M1, one process per scene, 120 ticks after 20 warmup ticks, 1,024 bodies.** Native code ran as x86-64 under Rosetta 2 through a local loader built from runtime/linux. Rosetta is not Linux hardware. Use these ratios as direction only and take Linux numbers from CI. Old and new builds alternated, two rounds each. Pair counts, exchanges and final state were identical between builds.

| Scene, phase | 168c6cb p50 | This change p50 |
| --- | --- | --- |
| Crowded tick, native | 25.9–26.2 ms | 5.05 ms |
| Crowded query, native | 8.8 ms | 4.86 ms |
| Crowded contact, native | 17.1–17.3 ms | 0.17 ms |
| Sparse tick, native | 2.96–3.05 ms | 2.87–2.94 ms |
| Sparse contact, native | 113–118 µs | 3 µs |
| Crowded tick, checked Node 22.20.0 | 7.42 ms | 6.31 ms |
| Crowded contact, checked Node | 484 µs | 311 µs |

Node peak RSS for that scene went from 94.2 MiB to 88.6 MiB. Sparse Node scenes moved within run-to-run variation, both directions. One 256-body reference-only p95 rose from 659 µs to 1,777 µs while its p50 fell, which looks like host noise. These are single local runs.

**Tests actually run on this change set** (macOS arm64, Node 22.20.0, rustc 1.96.0):

- `node am.cjs test`: 225 tests, 221 passed, 0 failed, 4 skipped. Two Wasm tests need the wasm32 target and two need Linux. Earlier on the branch the count was 211.
- `node am.cjs rebuild` and `verify-compiler` converged on compiler/out/amc.cjs SHA-256 08ca4c3d7a355eb14a786af45dea4f3c682d358304c663c1cc4822c596484305.
- Under Rosetta with the local loader, the x86-64 test binaries matched Node's counts: native-regions 10, standard 17, collide 3, lantern 4, buffer-loops 9 and integer-loops 5. The native compiler compiled itself to an identical 303,073-byte object, and its collide object matched the Node compiler's. Six failure programs gave the same output and status on both targets.
- Mutation checks under Rosetta: a missing alias check for field views, `abs` without negation and a swap that drops its second store each fail a native-regions test. A swap that skips its second bounds check passes the tests but swaps past the end, so tests/native.sh and stdlib.test.cjs keep a failing case for it.
- Not run locally: `./am standalone`, tests/native.sh, the AMLANG_SDK integration tests and benchmarks/nearby.cjs, which need Linux. CI runs them through tests/ci.sh.

**Limitations.**

- The checked query still runs the quadratic reference on every call. At 1,024 crowded bodies it is most of the tick on both targets.
- `total += abs(x)` is number arithmetic and stays boxed. Only comparisons and integer bindings of `abs` are native. Appends to fields, field writes, `a.b.c` paths, nested `for` loops, calls to user helpers and early exits still keep a loop boxed. After a bail, the rest of that loop runs boxed.
- Native conversion failures say `expected uint` where Node says `Arrays.swap.i expected uint`. The difference predates this change.
- Field writes exclude `let` fields. A call in the index could replace such a field between the read and the write of a compound assignment.

### Checked query follow-up

The register and packed-comparison experiments are now implemented on Linux. Node already compares equal scalar elements directly. See [0.3 evidence](#03-evidence) for subsequent measurements. Keep all checked calls intact.

### Verification

**Local checks on 2026-12-24.** At 22efcc9, `tests/ci.sh` passed as described below on Node 22 and on Node 24, with 274 compiler tests, 105 SDK integration tests and no skips. Another 4,000 fuzzed programs (seeds 4000 to 4159) had no mismatch.

At 63d09ed, `tests/ci.sh` passed with packaging in clean clones, in a container with Ubuntu 24.04 and no network, on Node 22 and on Node 24. Each run passed 266 compiler tests and 98 SDK integration tests with no skips. Another 6,000 fuzzed programs (seeds 2000 to 2239) had no mismatch. These are local results. Check GitHub Actions for each push separately.

**v0.1.0 release check.** [GitHub Actions](https://github.com/LeaveItToBeaver/algorithmic-mathematics/actions/runs/50820984032) passed on Node 22 and 24. The local run passed 207 compiler tests and 61 SDK integration tests with no skips. The release ZIP's SHA-256 matched the CI artifact. From that archive, both checksum lists passed, `REVISION` matched the tag, all 16 standard tests passed and a rebuilt native compiler matched the bundled `amc` byte for byte.

The local release run used `AMLANG_REQUIRE_OPTIONAL=1` on Linux x86-64 with Node 24.24.0, Rust 1.90.0, Wasm and Python. The independent Rust build matched the bundled compiler, AMLang rebuilds converged and native stages 2 and 3 matched. Keep the compiler and SDK counts separate because the suites overlap.

Both full `nearby.cjs` runs completed. The 50 scenes produced 182,944 ordered pairs per target and shape before 8,000 timed queries across both runs. At 4,096 clustered bodies, peak RSS on checked Node was 447 MiB with rows and 251 MiB with flat indices. Both checked targets still exceeded the tick budget at that size. The shared machine was busy during parts of both runs. Repeat measurements before changing the API.

Run `tests/ci.sh` from a clean Linux checkout for the full sequence. `tests/ci.sh compiler/out/results` keeps machine-readable outputs in a new directory. [GitHub Actions](.github/workflows/checks.yml) runs the same script on Node 22 and 24 for pushes, fork pull requests and manual dispatch. A newer push cancels an older run of the same branch. CI sets `AMLANG_REQUIRE_OPTIONAL=1` so missing Wasm, Python or curl fails the job. Local runs without it can still skip. Third-party actions are pinned to commit hashes with the release named in a comment. Keep wrong answers fatal and timing data informational. Compare successive runs on comparable hosts.

For focused checks use new output paths. The compiler suite requires Rust with the wasm32-unknown-unknown standard library, Python 3 and Node. The optional HTTP integration test requires /usr/bin/curl. See [native build prerequisites](docs/native.md).

```sh
./am verify-compiler
./am test
./am rebuild
./am verify-compiler
./am standalone ./sdk
tests/native.sh ./sdk
AMLANG_SDK=./sdk node --test tests/stdlib.test.cjs
./am verify std/Ranking.am position examples/ranking.domains.json
./am verify std/Spatial.am nearbyPairs examples/nearby.domains.json
./am compete std/Spatial.am nearbyFlat
node benchmarks/arithmetic.cjs ./sdk
node benchmarks/motion.cjs ./sdk
node benchmarks/nearby.cjs ./sdk
node benchmarks/nearby.cjs ./sdk --flat
node benchmarks/collide.cjs ./sdk
node benchmarks/feeds.cjs ./sdk
./sdk/am run examples/arena/collide.am
./sdk/am run examples/arena/collide.am 128 frames 16666 1 33333 50000
./sdk/am run examples/arena/lantern.am
node benchmarks/run.cjs
node benchmarks/ranking.cjs
```

To check a complete package, use `AMLANG_REQUIRE_OPTIONAL=1 tests/ci.sh compiler/out/reports compiler/out/dist` from a Git checkout with both output paths unused. Alternatively run `tools/package-sdk.sh ./sdk ./new-dist` for a freshly built SDK. From the extracted archive, follow [the SDK guide](docs/sdk.md) or run these commands.

```sh
sha256sum -c SHA256SUMS
env -i PATH=/nonexistent ./am test tests/standard.am
env -i PATH=/nonexistent ./am test tests/buffer-loops.am
env -i PATH=/nonexistent ./am test examples/arena/lantern.am
env -i PATH=/nonexistent ./am test examples/arena/collide.am
env -i PATH=/nonexistent ./am run examples/rollup.am --input examples/expenses.csv
env -i PATH=/nonexistent ./am rebuild compiler/compiler.am next-amc
cmp amc next-amc
```

### What remains and how to continue

1. **Grow strings held in record fields on Linux.** `p.s += c` and `s = c + s` still copy the text, so a record used as a string builder is quadratic. A field needs a rule for pieces that call a function, since the call could write the same field. Measure a tokenizer or JSON writer that keeps its output in a record first. Node selection at K=50 is [settled for now](#one-check-per-buffer-index-on-node--2026-12-24). If you return to it, keep the 256-input oracle, strategy transitions, invalid counts and safe-integer endpoints.
2. **Study frame tails on a dedicated machine.** Alternate matched SDK builds with `benchmarks/collide.cjs`. Record p95, p99, maxima and every missed frame. Keep per-tick replay and the full reference. Explore optimizing the grid only after separating grid, result allocation and comparison costs.
3. **Broaden recovery.** The 0.4 work admits data records in Result payloads. Handles remain excluded. A record payload needs module identity, field checks and a host representation. Start with an opaque checked file cursor. Existing chunk reads reopen a stable file, so concurrent edits can mix versions. Whole-stdin examples still materialize input.
4. **Check long-lived hosts.** Profile deeply nested dynamic graphs and repeated stream batches. Typed snapshots avoid cycles by construction. Cycle checks for dynamic writes can traverse a large graph. There is no general ownership checker or resource sandbox.
5. **Portability and release work.** The standalone runtime and linker still use C++ and target Linux x86-64. New host APIs are absent from the Rust emitter and its Python and Wasm bridges. Regex is a bounded subset. HTTP currently needs external curl and supports GET only. Try the tested archive on a second Linux distribution, verify its dependencies and document compatibility before tagging a stable release.

**Keep this handoff current.** After each change revise the status, verified commands, known gaps and next experiment. Keep the public API reference and [contributor notes](AGENTS.md) synchronized.
