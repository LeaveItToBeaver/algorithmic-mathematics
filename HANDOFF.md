# AMLang roadmap and living handoff

**Update this document as work progresses.** Each change to a milestone should record what works, the tests actually run, limitations, and the next small experiment. Keep commands usable from a clean checkout. Say which backend was tested. Do not mark a version complete based on an implementation alone.

## Active milestone

**0.2 is in development on `feature/self-hosted-compiler`.** The goal is to let a host application call an AMLang library, handle a failure and retain a result safely while the caller changes its own data. Use the ranking and spatial workloads to measure the cost of those guarantees.

[v0.1.0 Developer Preview](https://github.com/LeaveItToBeaver/algorithmic-mathematics/releases/tag/v0.1.0) shipped on 2026-12-21. Milestones 0.1 A–D are complete. Keep the tag at [6100b70](https://github.com/LeaveItToBeaver/algorithmic-mathematics/commit/6100b70d14f4da6c807368cb5cb6798adc52c6b7) as the frozen baseline. Record subsequent changes under [Unreleased](CHANGELOG.md#unreleased). Adaptive performance experiments continue in parallel for 0.3.

### Evidence needed for 0.2

| Work | What to demonstrate |
| --- | --- |
| Results and errors | Specify how callers handle success and failure. Start with Numbers and Fs. Cover invalid data, ignored errors and numeric boundaries on both targets. |
| Shared buffers and snapshots | Define aliasing and lifetime rules. Change a buffer through a second handle after taking a snapshot. Verify the snapshot stays unchanged and an invalid write fails consistently on Node and Linux. |
| Bounded input | Extend the line reader's coverage to broken pipes and hostile streams. Exercise bounded file reads and CSV records split across chunks, including quoted newlines. |
| Host integration | Exercise one library in a real client. Document the interface, ownership and failure behavior. Check the results against an independent implementation. |

**Next performance experiment.** The [collision tick profile](#collision-tick--2026-12-21) is done. With contacts native, the checked query dominates, and in crowded scenes most of that is the quadratic all-pairs reference. Start with [the next experiment](#next-experiment-the-checked-query) there. See [remaining work](#what-remains-and-how-to-continue) for the safety and portability tasks.

## Goal

Make clear, familiar code useful for real programs. Let developers add explicit types, contracts and faster implementations while keeping observable results and safety checks. Keep the native compiler able to rebuild itself. [DESIGN.md](docs/DESIGN.md) defines the longer-term principles and [AGENTS.md](AGENTS.md) covers contribution and bootstrap rules.

## Active base and integration

Continue from `feature/self-hosted-compiler`. [Merge aa9a635](https://github.com/LeaveItToBeaver/algorithmic-mathematics/commit/aa9a635df0f34287004a0fcb428ae1bcb664acd5) integrates `feature/nearby-pairs` at 0954d16 with the compiler work through 7c5fb8b. The four commits in `cleanup/layout-on-0.1` already descended from ee871c0 and were fast-forwarded through f1ec6d4. Use the role-based [repository layout](README.md#repository-layout). The interpreter is available at [7ba9268](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/7ba9268520a70f0d56723009b48c03d697496ede). Its tests belong to the historical interpreter. The active Rust code is the bootstrap seed, lexer and optional Rust-emitting tooling.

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
| 0.2 · Active | Safer computational libraries | [Results, shared data, bounded input and a real client](#evidence-needed-for-02) |
| 0.3 · Experimental | Faster adaptive execution | Preserve ties, errors and ordering, check against independent implementations and compare full checked costs with handwritten alternatives on the same hardware. |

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
| 0.2 groundwork | [Ranking](std/Ranking.am) is a checked computational library with a frozen JS record interface. Typed inputs reject invalid scores. Negative and oversized counts produce recoverable results through `tryTop`. Mutation and lookalike records have regression tests. |
| Nearby pairs | [Spatial.nearbyPairs](std/Spatial.am) is a checked `algorithm` with an all-pairs reference and a uniform-grid variant. `Spatial.nearbyFlat` returns the same pairs flat from the same two implementations. Both targets compare the pair lists on every call. `compete` and `verify` accept buffer inputs and list results and shrink counterexamples. A planted cell-boundary bug shrank to two bodies. [Measurements](benchmarks/nearby/RESULTS.md) include build time, peak RSS and tick percentiles for four implementations. |
| Collision replay | The strict [arena](examples/arena/collide.am) resolves ordered contacts from `Spatial.nearbyFlat`. [Shared tests](tests/stdlib.test.cjs) compare 40 ticks of full state to a separate all-pairs model on Node and Linux. Frame replay carries fractional time and limits catch-up work. [profile.am](examples/arena/profile.am) times each phase and [collide.cjs](benchmarks/collide.cjs) replays every tick independently before using the timings. |
| 0.3 experiment | The two runtimes agree with an independent full sort on 256 generated inputs. The ordered `position` variant matched 25 eligible calls among 70 finite combinations, with 32 precondition exclusions. The separate `top` implementation uses ordered runs, insertion or a bounded heap. See the [benchmark and tradeoffs](benchmarks/README.md#checked-feed-ranking). |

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

### Next experiment: the checked query

In the CI run of 168c6cb at 1,024 crowded bodies, the reference alone took about 3.7 ms of a 5.3 ms checked Linux query, about 7 ns for each of the 523,776 candidate pairs. Two directions keep every call checked. First, profile the generated code of `allPairs` and keep region variables in registers instead of stack slots. That is compiler work with an existing oracle and benefits every region. Second, compare flat results with one packed word comparison in `rt_same` and `$same`. Do not reduce checking without the owner's decision. A Linux `--trust-variants` mode matching Node, or sampled checking, would be an explicit policy for the owner to decide. Neither is implemented.

### Verification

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

1. **Reduce the checked query cost.** Follow [the next experiment](#next-experiment-the-checked-query). Read the Linux numbers from CI for this branch first. Preserve the original motion benchmark, ordered contacts, frame replay and independent all-pairs comparison. Keep correctness gates separate from speed. Compare any grid or representation change on both targets.
2. **Harden remaining input paths.** `Cli.readLine(maxBytes)` bounds one UTF-8 line, reports EOF separately and drains rejected lines. Test more hostile streams and broken pipes. Whole-file and whole-stdin reads still materialize input. Plan bounded file chunks and streaming CSV, including quoted fields spanning lines. Keep exclusive output creation.
3. **Make errors harder to ignore.** Public result records can be constructed manually and callers can skip `ok`. Specify a tagged `Result<T, E>` with exhaustive handling. Port Numbers and Fs first. Preserve diagnostics and add negative tests on both targets before migrating other modules.
4. **Complete 0.2 safety work.** Define alias and lifetime rules for buffers and opaque handles. Start with mutation through aliases after freezing. Keep immutable snapshots independent. Address cyclic retention and test hostile host inputs. Validate one real client and publish compatibility guarantees before calling the library production-ready.
5. **Complete 0.3 evidence.** Repeat the checked ranking workload with realistic score distributions. Compare specialized baselines, validation costs, short-lived versus reused snapshots, native performance and peak memory. Preserve tie order and intermediate errors. The optimized JS baseline still wins many inputs. Keep checked dispatch on by default.
6. **Portability and release work.** The standalone runtime and linker still use C++ and target Linux x86-64. New host APIs are absent from the Rust emitter and its Python and Wasm bridges. Regex is a bounded subset. HTTP currently needs external curl and supports GET only. Try the tested archive on a second Linux distribution, verify its dependencies and document compatibility before tagging a stable release.

**Keep this handoff current.** After each change revise the status, verified commands, known gaps and next experiment. Keep the public API reference and [contributor notes](AGENTS.md) synchronized.
