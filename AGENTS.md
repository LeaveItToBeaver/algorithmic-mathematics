# Working on AMLang

**The 0.2 and 0.3 development milestones are implemented.** Fetch the latest `main` before starting work. [v0.1.0](https://github.com/LeaveItToBeaver/algorithmic-mathematics/releases/tag/v0.1.0) is the frozen developer preview at `6100b70`. Use that tag to reproduce the release and `main` as the base for new changes. Keep the old flat layout and archived interpreter outside the active build.

Start with [the language charter](docs/DESIGN.md), then [the compiler guide](docs/compiler.md). Treat the charter as direction. Consult the executable examples, tests and source for current behavior. Update the guide and handoff notes when behavior changes. docs/NOTATION.md documents an earlier math-oriented dialect. The original Rust interpreter is preserved at [commit 7ba9268](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/7ba9268520a70f0d56723009b48c03d697496ede).

## Direction

These are the owner's decisions. Weigh proposals against them.

- AMLang should eventually build and bootstrap itself with no other language in the stack. Retire dependencies in this order: replace the Rust seed with a committed AMLang stage0; port the Node tooling in tools/ to AMLang; replace the C++ runtime in runtime/linux with AMLang, which requires a low-level tier (bytes, system calls, unboxed numbers, explicit memory). JavaScript can remain an output target after Node stops being a build dependency. Keep Node in CI as a cross-checking oracle until the AMLang replacements have their own coverage.
- Keep the host-primitive layer (compiler/frontend/System.am, runtime/node/system.cjs, runtime/linux/*.hpp) as small as possible, because every primitive is implemented twice and must eventually be rewritten in AMLang. Put policy, parsing and validation in std/*.am.
- No C++ in the finished stack, and no third-party graphics, sound or engine library. The window client, rasterizer, decoders, mixer and engine are written in AMLang. The kernel's system calls and the processor are the only boundaries. If something is missing, build it. [The roadmap](docs/ROADMAP.md) lists all of it. Mark items there as they land.
- A game engine is the long-term workload that drives features and performance work. Start small (a terminal game), then a headless simulation, then a window.
- Every significant language feature should solve a problem hit while writing real AMLang. Record the problem in the commit or handoff.

## Layout

See [the repository layout](README.md#repository-layout). Keep folders organized by role and keep source files small enough to read in one sitting. Put new compiler parts in the matching folder under compiler/ and list them in compiler/compiler.am with a dotted part name, for example `part frontend.Lexer;`. Keep tooling, runtimes and tests out of compiler/ so that folder holds only AMLang sources and the generated snapshot.

## Where to work

- The active compiler starts at [compiler/compiler.am](compiler/compiler.am). Read the [source map](docs/compiler.md#where-to-make-changes) and edit the relevant AMLang part. Keep language decisions in AMLang. Preserve the small Rust bootstrap in bootstrap/ (seed.rs and the lexer it reuses) until an AMLang stage0 replaces it. The seed consumes trusted compiler source only.
- am.cjs drives builds. runtime/node/runtime.cjs supplies Node primitives. Generated artifacts belong under compiler/out/ or a temporary directory. Only compiler/out/amc.cjs is tracked there. Regenerate it with the driver and include changes with the sources. Never edit it by hand.
- Read the current branch and diff before editing. Preserve unrelated changes. Develop on a feature branch and leave main untouched unless requested otherwise.

## What to verify

1. On a fresh checkout, `node am.cjs verify-compiler` checks the shipped bytes without executing or replacing them. After changing compiler sources, run `node am.cjs test` to start from Rust and run the compiler tests, then `node am.cjs rebuild` for the self-hosted path. Recompilation must converge. Add a success case and a failing boundary case for each new language rule. Keep bootstrap and installed outputs consistent.
2. After compiler changes, build a fresh SDK with `./am standalone` and run `tests/native.sh` against it. Test generated programs on every applicable target, including output and failure behavior.
3. Check the quick start from a clean directory. Avoid relying on stale generated compilers. Keep benchmarks reproducible with workloads, platform, toolchain and flags. Never turn a timing threshold into a correctness test.
4. Distinguish static checks, runtime guards, differential tests and proofs in diagnostics and documentation. Preserve regression cases for incorrect results. Never promote a variant based on timing alone.

When handing off, record what shipped, what was actually run, what remains uncertain and the next small experiment. Do not present a proposed API as available.

## Current milestone

Read the [current handoff](HANDOFF.md#active-milestone) first. Preserve exhaustive Result handling, alias and snapshot tests, bounded input, stable ties, intermediate failures and checked dispatch. Use `node benchmarks/feeds.cjs SDK [BASELINE_SDK]` and `node benchmarks/collide.cjs SDK` with a fresh SDK. Inspect the outputs before changing selection policy. Keep version tags separate from development milestones. [VERSION](VERSION) sets the version for both drivers. When advancing it, update the development version in README.md, HANDOFF.md and CHANGELOG.md together. Rebuild and repackage the SDK before checking `./am --version`.

Update [HANDOFF.md](HANDOFF.md) as work progresses. Record user-visible changes under [Unreleased](CHANGELOG.md#unreleased) and keep published entries tied to their tags. Update the [standard library reference](std/README.md) when an API changes.

Keep public policy in std/*.am. When adding a host primitive, update compiler/frontend/System.am, runtime/node/system.cjs and the matching headers under runtime/linux. Rebuild the generated compiler and a fresh SDK together. Run both tests/native.sh and the AMLANG_SDK integration tests described in the handoff.

## Handoff from the adaptive compiler milestone

- The Node compiler is self-hosted. The AMLang parts construct typed trees while checking source. The JS emitter spans JsExpressions.am, JsStatements.am and JsFunctions.am. Inspect a program with `node am.cjs ir examples/search.am`.
- The experimental native emitter in tools/native.cjs lowers a subset through rustc. Python and WebAssembly share the scalar ABI. The separate Linux x86-64 compiler emits machine code in AMLang. No native ownership analysis has been implemented.
- The optional analysis in tools/analyze.cjs is intentionally conservative. It has no general solver. The default adaptive dispatcher double-checks answers. The opt-in trusted path can return wrong results for untested inputs. Read [the policy](docs/adaptive.md) before changing it.
- Reproduce validation with the commands above, `node am.cjs test examples/search.am`, `node am.cjs verify examples/search.am hasValue examples/search.domains.json`, and `node benchmarks/run.cjs`. Python and WebAssembly tests can skip locally if the tools are unavailable. Inspect skip counts. Set `AMLANG_REQUIRE_OPTIONAL=1`, as CI does, to turn those skips and the curl test into failures. The first full milestone run exercised both.
- Regressions worth preserving include a dynamically indexed 9,007,199,254,740,991 plus two, a duplicate-sensitive first-index search, a stale sortedness fact after mutating an alias, and a candidate that misses the final element.
- IR functions retain their source path, and nodes retain the starting offset. The diagnostics helper uses them to locate errors. A deterministic 128-case arithmetic test compares the two execution targets. Next, add end offsets and runtime call-site information, move constant checking into the shared front end and expand generated cases to aliasing and variant guards. Keep the native subset explicit. Investigate safe elimination of redundant reference work inside proven domains. Measure that separately from intentionally trusting variants.
- Run `./am test examples/frames.am` and `./am loops benchmarks/types.am` on the development line. Preserve UTF-16 indexing and code-point iteration, including native fallback and re-entry. Scalar narrowing, enum ordinals, record identities and buffer ownership all have differential tests in tests/stdlib.test.cjs.
- Ordinary generic functions are checked in their declaring module and specialized for concrete calls. Keep the generic templates out of emitted functions. Use `./am test examples/replay.am` and `./am verify examples/replay.am middleTick examples/replay.domains.json` when changing enum matching, tuple snapshots or wide arithmetic.
- Type constraints, ownership and lifetime inference, native self-hosting on other architectures, proof-carrying optimizations, parallel hardware dispatch, package distribution and editor tooling remain open. See [DESIGN.md](docs/DESIGN.md) for the intended constraints.

## Search performance handoff

- The self-hosted front end recognizes two complete typed loops in `recognizeScan`. Inspect the `scan` field with `node am.cjs ir std/Search.am`. Maintain the original loop in the IR. Node probes for `compete` and `verify` use that loop. The normal Node and Rust backends can share a first-occurrence index across lookups on the same immutable snapshot. The candidate still runs in checked mode. See [the index policy](docs/adaptive.md#when-a-loop-becomes-an-index).
- Reproduce with `node benchmarks/hot.cjs` and `node benchmarks/run.cjs`. The first uses Python 3 and measures in-process batches. Keep the unique-key workload, verification of checksums, and independent per-query tests. Changing the input distribution or launch policy changes the comparison. See [measurements and methodology](benchmarks/README.md).
- A clean checkout passed 104 compiler tests including WebAssembly and Python, the quick starts, strict checking of Search, the finite search domain and both search competitions. The Rust and AMLang bootstraps converged.
- Next, measure a range of array lifetimes and sizes around the index cutoffs. Include sorted and shuffled values, early hits, misses, one query per snapshot and peak memory. A dense table pays for a whole range and a sparse map pays per distinct value. Profile the sparse path before changing the cutoffs. Add a workload outside search such as checked aggregation over sensor readings. Preserve intermediate overflow failures when optimizing sums.

## Multi-file compiler handoff

- The shared namespace is intentional. Each part owns its source and token cursor. The root owns imports, exports and the part list. Extend the list in compiler/compiler.am and test both compiler generations. The seed handles part declarations, including dotted subfolder names, but never module resolution.
- Normal Node programs run directly from the bundled compiler without Rust. Keep the isolated distribution test in tests/parts.test.cjs. When reviewing a snapshot diff, verify it before running any command that replaces it.
- The split passed 114 compiler tests. All nine example and standard-library files compared against the prior compiler produced byte-identical JS and IR. Both bootstrap paths converged. Native compilation now resolves private record types in their declaring module.

## Standalone Linux x86-64 handoff

- Read [the native guide](docs/native.md). The repository launcher `./am standalone ./sdk` builds the SDK in a new directory with C++17, static libraries, binutils and a seed. Use `tests/native.sh ./sdk` alongside the original compiler tests. Leave built SDKs out of Git.
- The compiler and x86-64 emitter are AMLang. The launcher, linker and runtime use C++. Inspect X64Expressions.am, X64Statements.am and X64Functions.am. Keep bootstrap and runtime symbol names synchronized. Regenerate the bundled Node compiler after AMLang changes.
- The isolated suite compared successive native compilers, rebuilt a source edit beyond the seed grammar, checked typed IR and JS against Node, and exercised failures. All 114 earlier compiler tests passed. These checks cover examples and specific boundaries. The SDK does not implement the whole Node CLI.
- Most operations use a boxed value stack. Eligible integer and buffer loops use native slots and packed words. See the [native guide](docs/native.md#checked-integer-loops) before changing their guards. Treat prior search speedups as specific to the Node and Rust-emitting targets.

## Repository cleanup handoff

- Replayed on top of the 0.1 preview (ee871c0). Removed about 230 tracked Cargo build files and the REPL history. Archived the original Rust interpreter, Cargo project and interpreter-only examples at [commit 7ba9268](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/7ba9268520a70f0d56723009b48c03d697496ede). The seed and the lexer it reuses live in bootstrap/.
- Parts accept dotted names that map to subfolders (`part backend.x64.X64Functions;`). The front end and the seed both support them. Each segment must be an identifier, so a part cannot leave the root's folder. Five tests cover the rule.
- The compiler moved into frontend/, analysis/ and backend/. Node tooling moved to tools/, runtimes and host primitives to runtime/node and runtime/linux, tests (including tests/standard.am) to tests/, documentation to docs/ and all examples and their data to examples/.
- The layout-only comparison was against the preceding dotted-part compiler. Later backend changes require rebuilding the native SDK. The [living handoff](HANDOFF.md) records current test results, including Wasm coverage.
- Use `tests/ci.sh` for a complete Linux run, including the standalone arithmetic, motion, Rust-emitter search and Node ranking benchmarks. Keep checksum checks mandatory and timings informational. For a direct comparison, pass an older SDK to `node benchmarks/arithmetic.cjs ./sdk ./old-sdk`.
- A plan in compiler/analysis/IntegerLoops.am describes a native region (a loop with its nested loops) or a native function. NativeExpressions.am holds the rules for expressions and NativeFunctions.am the choice of functions and inlining. The JavaScript emitter asks with `wide` false and must keep seeing only integer loops without calls or cold branches. NativeText.am holds the rules for strings. The Linux emitter spans X64Regions, X64Native, X64Integers, X64Reals, X64Conditions, X64Buffers, X64Text and X64Registers.
- Resize a viewed list only with the calls that renew its view, and never expose a raw view in native code. In a region, or a function that writes, every statement must commit its effect as its last instruction, because a failed check resumes the ordinary code at that statement. Anything that writes must therefore be a whole statement, never part of an expression. A function without effects may fail anywhere, since it runs again from the start.
- Native integers cannot hold negative zero. An operation may skip that check only when nothing can observe the sign. The only runtime calls inside a region are `rt_append_i64` and the entry checks, plus what a writing function needs to continue in checked code. That path must save r10, r11 and rdi for its native callers and restore r8 and r9.
- `rt_append_word` and `rt_cut_words` renew the one view whose address they get. Every other view of the same type is compared at entry with `rt_alias_i64`, including views through fields. After either call the region reloads r8 and r9. Record fields are read once at entry, unless the region writes a field. Then `mutates` is set and every scalar field is a cell, read and written through its address, because two variables can name one record. Never keep a cell's value in a register across statements. Keep `am loops` accurate when eligibility changes. Preserve tests for aliases, overlapping writes, negative zero, intermediate overflow, resumption inside nested loops, appends to an alias of a view, and writes that must happen once (tests/native-regions.am and tests/native-functions.am).
- Only `growing` in runtime.cpp may change the text of a string, and only when its reference count is one. Anything that keeps the address of a text must also hold a reference, or stop using the address before the string can grow. A statement that builds a string evaluates every part that can fail before it boxes a piece. After each change a region renews the view of that string and reloads r8 and r9 (`xBuilt`). Wrong bounds there fail safely, so tests/native.sh looks for the reload in the object file. Preserve tests/native-build.am.
- A checked twin in those tests calls an untyped function to stay on the ordinary path. A typed one would now compile. Run tests/fuzz-regions.py after any change here.
- The fast paths in runtime/linux/runtime.cpp (`numbers`) must match `binary` below them and Node's `$dynamic`. Extend tests/operators.am when an operator changes.
- On Node, `$wordAt` and `$setWordAt` replace the checks of an integer sum used as a buffer index. That is only sound for operators whose results are whole numbers, NaN or too large, which `+`, `-`, `*` and `%` on integers are. `$setWordAt` also needs a value that cannot fail, so that a bad index is still reported first.
- On Node, typed snapshots stay unfrozen inside AMLang, because V8 reads frozen arrays several times slower. Every value leaving a library must pass through `$leave`, which freezes it or hands out a frozen copy. Tests in tests/stdlib.test.cjs check each kind of result.
- The ranking selector is in std/Ranking.am and std/RankingHeap.am. Keep new input distributions in benchmarks/ranking.cjs and benchmark against the specialized baseline as well as full sorting.


## Language core handoff

- The compiler's own sources stay in the seed subset: no `for`, `break`, `continue`, `? :`, bit operators, `+=`, constants outside functions or backquoted text. `node am.cjs bootstrap` tells you.
- A `while` node has three arguments: condition, body and steps. The steps of a counting loop run after the body and after `continue`. Every walk over statements must visit all three, and `scope`, whose only argument is a list.
- A bitwise result is exact on 53 bits. `xor` with a small literal can still reach -2^53, so its range check stays. Shifts fail outside 0 to 63.
- A constant is read again from its own file when something first needs it. `World`, `Home` and `Source` hold what that takes. Never let them refer to a parser or a declaration, because the Linux runtime rejects a cycle.
- Extend [language.am](tests/language.am) with each construct and a checked twin, and [language.test.cjs](tests/language.test.cjs) with what must be refused. Set `AMLANG_SDK` to run both on Linux. Teach [the fuzzer](tests/fuzz-regions.py) anything a native loop can contain.

- The lowering pass (compiler/lowering) removes enums, `match`, generic names and function values before the native analysis. A new high-level node needs a case in `lowerExpr` or `lowerLine`, in `gatherNode`, and in `returnedType` if it holds statements. Never let two places in the tree share a statement node, because the native backend tells statements apart by identity.
- An expression can be read more than once: a generic call reads its arguments again when a later one changes a type, and a function value's block is read once to see what it returns. Parsing must therefore have no effect that a second reading would repeat. What a program uses is decided afterwards, in Gather.am.
- The lowering pass takes a struct apart: `v` becomes `v$x` and `v$y`, a field `at` becomes `at$x` and `at$y`, and a `List<Vec2>` two lists of equal length. `pieces` and `spread` in Shapes.am name the parts. Only a `Result` payload and an `Array<T>` hold a struct as a record, and `boxed` and `unboxed` convert.
- An assignment to a struct is several assignments. `lowerStore` first copies the values that would read a place already written (`disturbed`). What leads to a place is evaluated once, before the value, and a `let` field on the way is kept (`columns`, `calmly`). A temporary is named `t$$N`, never `$N`, because a native region hands only ordinary names back to checked code. With one `$` it would be the name of an item of a tuple called `t`.
- A tuple is a struct named `$Tuple<A,B>` with the fields `0` and `1`. Anything that works for structs works for it, except that `text` shows it as JSON.
- Enums, structs, tuples, functions and lists carry no type at run time. `untyped` in Types.am therefore refuses to put one where no type is written. Send every new place that takes a value of any type through `checked` or `untyped`. Only the prelude may box such a value, because it takes it out again under the same type.
- A library's public forms of these values are made in runtime.cjs from the table that JsLibrary.am writes. The two must agree on the order of the pieces.
- A lowering mistake gives both targets the same wrong answer. So the fuzzer compares each program with a twin whose struct is an immutable record. Give anything new in lowering a form in both.
- In JsStatements.am, checks of numbers are written out as statements because V8 stops inlining helpers in long functions. Pass `direct` along. Only code inside a direct loop can use its views.
- `p.expected` is a hint for the next expression only. `primary` takes it. A checked type still goes through `checked`.
- Extend [types.am](tests/types.am) with each construct on data and types, and [lists.am](tests/lists.am) with structs, lists and places.
- The compiler calls functions in [Prelude.am](std/Prelude.am) for text, JSON, equality, hashes, `contains`, `slice` and `join` on lists. It reads that file only when a program needs it.
- Equality.am decides what `==` compares and expands `sys.same` and `sys.hash` by type. Two values that are equal must have equal hashes, so change both together.
- A default value is read again from its own file for every call that leaves it out (Arguments.am), like a constant. It must not see the names of the caller.
- Records.am runs last in lowering. It gives a function that only reads fixed fields of a record a second version, `name$open`, that takes the fields. Whether a call can use that version is part of the fixpoint: one call that cannot keeps the original.
- Methods.am runs after the program is lowered and before Records.am. It copies the lowered bodies of an inspected algorithm into functions such as `hasValue$$binary$run`. No name in a source can contain `$$`, and reports leave such functions out.
- Steps are counted by code in those copies, never by the backends. A new kind of loop, call or copying library function needs its cost in Methods.am and in the counting twin of [fuzz-methods.py](tests/fuzz-methods.py). A loop keeps the count in the local `left$$`. Going through the buffer `steps$$` on each turn made loops 4 to 20 times slower on Node.
- `attempt` is the only thing that survives a failure (`$attempt` in runtime.cjs, attempt.hpp on Linux). It is safe because an algorithm has no effects and attempts never nest. Do not offer it for ordinary functions without a way to undo what they did.
- Failure messages inside an attempt must be the same on both targets. `$attempt` drops the place that only Node names. The limit of 1,000 nested calls is there because the two stacks end at different depths.
- Run `python3 tests/fuzz-methods.py SDK/am 0 20 DIR` after a change to any of this.
- Extend [collections.am](tests/collections.am) with an oracle for each new collection, and [vectors.am](tests/vectors.am) with an identity for each new operation.

## Game and simulation handoff

- Start with [Lantern Run](examples/arena/lantern.am) for the interactive path and [simulate.am](examples/arena/simulate.am) for the workload. They share [Motion.step](examples/arena/Motion.am). The game and simulation pass strict checks. Keep the terminal path independent of any future window adapter.
- Use `node benchmarks/motion.cjs ./sdk` for the whole-state comparison, scalar batch control, latency distribution and handwritten JS baseline. A checksum alone can hide errors. See [the methodology](benchmarks/README.md#fixed-step-motion).
- Keep [collide.am](examples/arena/collide.am) separate from the independent-body motion control. Its [scheduler](examples/arena/FixedStep.am) takes elapsed microseconds. Test full replay state on both targets with tests/stdlib.test.cjs. Keep `Spatial.nearbyPairs` and `Spatial.nearbyFlat` ordered and checked by default. Both call the variant-free `allPairs` and `gridPairs`, so a change to either implementation reaches both.
- Use `node benchmarks/nearby.cjs ./sdk` to compare complete ordered pairs before measuring the two Node modes, checked SDK and handwritten JS. `--flat` measures `Spatial.nearbyFlat` instead. CI runs `--quick` to catch divergent results. See [the benchmark](benchmarks/README.md#nearby-pairs).
- Use `node benchmarks/collide.cjs ./sdk` to time each collision tick by phase. Every build must match the independent all-pairs replay before its timings count. The reference-only build removes the two one-line `variant grid` declarations from a copy of Spatial.am. Keep that pattern intact or update the runner. See [the collision tick](benchmarks/README.md#collision-tick).
- Run `AMLANG_REQUIRE_OPTIONAL=1 tests/ci.sh compiler/out/reports compiler/out/dist` with two unused paths to test packaging too. Keep the newest SDK, compiler, runtime and std together. Use [the roadmap](HANDOFF.md) for the next experiment and update it when the work changes.
