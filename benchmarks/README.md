# AMLang benchmarks

Run `tests/ci.sh compiler/out/results` from a clean Linux checkout to keep compiler checks and measurements together. The output directory must be new. GitHub Actions runs on Node 22 and 24, displays standalone arithmetic and game loop timings for each in the job summary and retains the JSON reports and toolchain versions for 30 days, one artifact per Node version. Results check output equality. Wall-clock measurements never determine success.

## Fixed-step motion

[simulate.am](../examples/arena/simulate.am) runs the same [wall reflections](../examples/arena/Motion.am) as Lantern Run. Each tick updates two position buffers and two velocity buffers for 4,096 independent bodies. Run from a checkout with Node and a fresh Linux SDK.

```sh
node benchmarks/motion.cjs ./sdk
# Optional comparison against a second SDK that supports IntBuffer indexing
node benchmarks/motion.cjs ./sdk ./boxed-sdk
```

The [boxed baseline](https://github.com/LeaveItToBeaver/algorithmic-mathematics/commit/e4bdf45993028e6ad189af58ae90ee5043c4fdea) includes the syntax and timer required by the same simulation. To reproduce it, check out that commit separately and run `./am standalone /absolute/path/to/boxed-sdk` there. The older 0.1 SDK predates this syntax.

The [runner](motion.cjs) compares all final positions and velocities and the checksum against a closed-form reflection calculation. Smaller checks also cover 1, 2, 17 and 73 ticks. The full runs rotate start order over three rounds, discard 24 warmup ticks each and pool 360 tick samples. Times in microseconds include both axis updates and exclude process startup, initialization, recording the sample, snapshots, validation and output. The scalar control advances one body through all 144 ticks at once. Its totals are reported separately in `scalarBatchUs` because the intermediate world is unavailable for interactions.

One local side-by-side run used Linux x86-64 on an AMD EPYC 9V74, Node 24.24.0 and the standard static SDK build (`-O2`). All targets returned 3224072085804.

| Implementation | Median µs | p95 µs | p99 µs |
| --- | ---: | ---: | ---: |
| AMLang Linux before packed access | 8,127 | 9,874 | 21,711 |
| AMLang on Node | 115 | 204 | 404 |
| AMLang Linux with direct indexed loops | 44 | 105 | 211 |
| [Handwritten JS](motion-reference.cjs) | 15 | 76 | 457 |

The JavaScript comparison uses Int32Array and assumes the fixture stays in range. AMLang keeps safe-integer, contract and bounds checks. Tail timings on shared hardware vary. The source has no broad-phase collision detection, rendering, input polling or frame pacing. Use this benchmark for update costs only. Timings never grant permission to remove checks.

## Nearby pairs

See [measurements from the first run](nearby/RESULTS.md). Run on Linux with Python 3, Node and a fresh matching SDK. Use the same checkout for the SDK and Node compiler.

```sh
node benchmarks/nearby.cjs ./sdk > rows.json
node benchmarks/nearby.cjs ./sdk --flat > flat.json
node benchmarks/nearby.cjs ./sdk --quick
```

[The runner](nearby.cjs) measures [Spatial.nearbyPairs](../std/Spatial.am) with checked Node, Node built with `--trust-variants`, the checked Linux SDK and a [handwritten JS grid](nearby/reference.cjs). The two checked builds run the quadratic reference as well as the grid and compare the results. Trusted Node skips that reference on these scenes. Keep checked dispatch as the default.

- [The fixture](nearby/scene.am) generates 256, 512, 1,024, 2,048 and 4,096 bodies, with radius eight and deterministic jitter. Uniform scenes use a ten-unit lattice. Clustered scenes use four-unit spacing in groups of up to eight by eight.
- Before any timed batch, a separate process for each target emits both coordinate arrays and the complete ordered pairs for every distinct frame. The runner checks these against an independent JS double loop. It also checks the output length on every timed repetition. Changing the order, dropping a pair or adding a duplicate in preflight fails the run.
- `buildMs` measures one program build, including compiler startup, with an existing toolchain. Handwritten JS needs no build. Each timed query constructs its index from scratch, tests distances and returns an ordered snapshot. The AMLang grid queries and inserts together, so index construction is included in tick time. Position updates, serialization and process startup are outside the timer.
- Each target gets a fresh timed process per case. One five-frame warmup precedes 20 repeats of those five frames. The report uses nearest-rank p50, p95 and p99 in microseconds across 100 samples. Target order rotates across cases. `peakKiB` is Linux child peak RSS from Python's `getrusage`, including startup, runtime and warmup. Small native measurements can reflect the launcher footprint. The separate preflight and compiler processes are excluded.
- `--flat` builds a temporary copy of the scene that calls the public `Spatial.nearbyFlat` instead. It runs the same two implementations and returns alternating indices without a snapshot per pair. The JS grid returns the same alternating indices. Compare complete results for both shapes.
- CI runs `--quick` on two frames at 256 and 1,024 bodies in both layouts. Six timed ticks suffice for a smoke test. Use the full run to study tail latency. Timings on shared hosts can vary significantly.

## Collision tick

[profile.am](../examples/arena/profile.am) runs the same tick as [collide.am](../examples/arena/collide.am) and times its three phases inside AMLang with `Time.monotonicMicros`: wall motion for both axes, the checked `Spatial.nearbyFlat` query and contact resolution over the flat pairs. Run from a checkout with Node. On Linux, pass a fresh SDK to add the native target.

```sh
node benchmarks/collide.cjs ./sdk > collide.json
node benchmarks/collide.cjs --quick
```

- Scenes have 128, 256, 512 and 1,024 bodies. A crowded arena is 4s × 3s units and a sparse arena is 32s × 24s, where s is the smallest integer with s² ≥ n. Each body then has about 17 or 0.3 others within the contact radius of eight. `--quick` uses 128 and 1,024 bodies.
- [The runner](collide.cjs) builds checked Node, Node with `--trust-variants` and a reference build, plus checked and reference SDK builds on Linux. The reference build copies the arena sources and std/Spatial.am without its two one-line grid variants, so its query is the all-pairs scan alone. The difference from the checked build approximates the grid, the comparison and the second result list.
- One fresh process per scene and build runs 20 untimed warmup ticks and 120 timed ticks (5 and 30 with `--quick`). Before using any timing, an independent all-pairs model in the runner replays every tick and must match the pair count and exchange count of each tick and the final positions and velocities of every body.
- The report gives nearest-rank p50, p95, p99 and maximum microseconds for each phase and for the whole tick, the number of ticks over the 16,667 µs budget of a 60 Hz frame and the child's peak RSS. Builds are timed separately. Measure on an idle host. Timings never decide success.

## Town week

[Town.am](../examples/town/Town.am) simulates 10,000 residents for 168 hourly ticks, once with normal food deliveries and once with half deliveries on day four. It comes from a separate AMLang-Town experiment and is written the plain way: buffer writes inside `if` statements and shopping conditions joined with `&&`. Run from a checkout with Node and a fresh Linux SDK.

```sh
node benchmarks/town.cjs ./sdk
./sdk/am loops examples/town/Town.am
```

[The runner](town.cjs) builds each target once, discards one round and rotates the order across nine measured rounds. Every round compares all daily totals and every final balance, hunger counter and stock level with a handwritten JavaScript model, so identical final state is required, not assumed. The clock covers restocking, pay, shopping and the midnight counts. It excludes initialization and output. The handwritten model fuses pay and shopping into one pass over 32-bit typed arrays without checks.

Before loops with `&&` and conditional writes could run natively, this source took about 2,450 ms per simulated week on Linux. The same rules written with unconditional writes and nested `if` statements took about 23 ms. One local run after the change, on an Intel Xeon at 2.10 GHz with Node 22.23.5, measured these medians:

| Implementation | Normal week ms | Half deliveries ms |
| --- | ---: | ---: |
| AMLang Linux | 20.0 | 17.2 |
| AMLang on Node | 51.5 | 39.0 |
| Handwritten JS | 19.9 | 21.2 |

Most of that Node gap came from compound writes, which called a new function each time to evaluate the index once, and from [separate index checks](#buffer-indices-on-node). Both are gone. On an AMD Ryzen 5 7600X with Node 24.22.3 on 2026-12-24, medians over fresh processes in random order:

| Node build | Processes | Normal week ms | Half deliveries ms |
| --- | ---: | ---: | ---: |
| Before both changes | 3 | 20.6 | 14.6 |
| One check per index | 15 | 15.6 | 9.2 |
| Compound writes in a block | 15 | 11.6 | 7.3 |
| Handwritten JS | 15 | 10.6 | 6.6 |

The first row comes from `town.cjs` itself, which takes the median of nine rounds. Timings vary on shared hardware and never decide success.

## Standalone checked arithmetic

```sh
./am standalone ./sdk
node benchmarks/arithmetic.cjs ./sdk
# Optional second SDK, built with the same toolchain from an earlier revision
node benchmarks/arithmetic.cjs ./sdk ./previous-sdk
```

[arithmetic.am](arithmetic.am) sums `(i * 17 + 3) % 97` over two million iterations. Every complete period contains all residues. The independent expected sum is 95,999,975. The [runner](arithmetic.cjs) builds once, rotates the executables, warms each once and reports five individual process times and the median, including startup. Run the same harness on all SDKs. A missing checksum or wrong answer fails the run.

A local comparison on Linux x86-64, Intel Xeon Platinum 8573C, Node 24.24.0, GCC 14.2.0, static C++17 with `-O2` measured the following medians. Both SDKs compiled the exact same program. The [baseline](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/f1ec6d4eb50db2b6f3cc444f1ff28773fa18b1de) includes the cleanup.

| Target | Median ms |
| --- | ---: |
| Standalone Linux SDK before integer specialization | 1,215.69 |
| AMLang on Node | 111.17 |
| Standalone Linux SDK with checked integer specialization | 12.40 |

This is a synthetic scalar loop. It primarily measures how much work is avoided by keeping checked integers in local machine slots instead of repeatedly calling the boxed runtime. It does not measure indexing, host calls, rendering or a real game. See [eligibility and replay](../docs/native.md#checked-integer-loops).

## Calls, records and numbers

```sh
./sdk/am run benchmarks/calls.am
node am.cjs run benchmarks/calls.am
```

[calls.am](calls.am) runs one million iterations of the same kind of work arranged in different ways: in place, in a helper, through a record, on `number` values, writing through a helper, and with a branch every thousandth iteration that builds a string. `recursion` is `fib(27)`. `helper` should cost what `inline` costs. Compare the results between targets as well as the times.

One run on a shared Intel Xeon at 2.30 GHz with Node 22.23.5, in milliseconds:

| Kernel | Linux before | Linux now | Node |
| --- | ---: | ---: | ---: |
| inline | 9.8 | 6.0 | 18.8 |
| helper | 580 | 5.6 | 18.9 |
| recursion | 252 | 1.2 | 18.1 |
| numbers | 894 | 2.9 | 24.8 |
| records | 4,280 | 33 | 185 |
| writes | 1,965 | 6.7 | 112 |
| rare branch | 770 | 6.6 | 24.3 |

Before is 36919a1 with the printing fixes. The machine was not idle, and repeated runs varied by up to a factor of two.

## Strings and record fields

```sh
./sdk/am run benchmarks/text.am
./sdk/am run benchmarks/bodies.am
```

[text.am](text.am) scans 249,856 characters five ways. [bodies.am](bodies.am) updates the fields of one record a million times. Medians of three and five runs on the machine above, in milliseconds. Before is the build with native functions but without this work.

| Kernel | Linux before | Linux now | Node before | Node now |
| --- | ---: | ---: | ---: | ---: |
| vowels | 47.7 | 0.53 | | 10.2 |
| tokens | 196 | 0.79 | | 7.4 |
| hash | 59.9 | 1.5 | | 8.3 |
| runs | 63.1 | 0.65 | | 5.5 |
| roman | 115 | 2.1 | | 3.7 |
| fall | 623 | 4.9 | 262 | 17.2 |
| tally | 275 | 10.4 | 270 | 12.2 |

String loops did not change on Node.

## Building strings

```sh
./sdk/am run benchmarks/build.am
./sdk/am run benchmarks/build.am 160000
```

[build.am](build.am) makes strings of about 80,000 characters one piece at a time: copying letters, JSON escapes, numbers between commas, board rows, words split by hand and `Text.lines`. Medians of seven runs on an AMD Ryzen 5 7600X desktop with Node 24.22.3, in milliseconds. Before is the build without this work.

| Kernel | Linux before | Linux now | Node |
| --- | ---: | ---: | ---: |
| letters | 32.0 | 0.26 | 3.2 |
| escaped | 192 | 0.63 | 3.3 |
| numbers | 115 | 1.9 | 0.8 |
| board | 6.3 | 0.92 | 1.7 |
| words | 19.6 | 2.7 | 3.9 |
| lines | 0.15 | 0.12 | 0.20 |
| lines with CRLF | 0.92 | 0.93 | 0.39 |

Before, the cost grew with the square of the length: twice the text took `numbers` from 115 to 956 ms. Now 20 times the text takes 18 times as long. `Text.lines` never had this problem. Neither has the compiler, which spends its time on field reads, copies of values and reference counts.

## Search performance

The search benchmarks below use Node and the Rust emitter. The `AMLang rustc` labels in `run.cjs` distinguish that executable from direct x86-64 generation.

Run from the repository root with Node, rustc and Python 3. Both runners use temporary directories and exclude compilation. Keep tracing off. A fresh bootstrap picks up changes to the compiler and runtime.

```sh
node am.cjs bootstrap
node benchmarks/hot.cjs
node benchmarks/run.cjs
```

## In-process batches

[hot.cjs](hot.cjs) measures 100,000 searches per batch. It loads a generated Node library and a compiled native library via Python. There is one host call per batch. Each batch pays for a fresh 512-element array, discovery of sortedness, any new index, key generation, checked dispatch, contracts and the checksum. The harness discards two warmups and reports the median of five runs. It checks every batch against an independent JavaScript `Array.indexOf` checksum.

- **Repeated** uses 512 distinct pseudorandom targets and two copies of each integer from 0 through 255. Roughly half the queries hit. The checksum is 12,701,339.
- **Unique** visits every integer from 0 through 99,999 once. The array holds two copies of each multiple of 390 through 99,450. There are 256 hits. The checksum is −34,464. This changes hit rate, spacing and key generation as well as repetition. Compare revisions within each workload.

Results below use the median of three harness runs per revision on Linux x86-64, AMD EPYC 9V74, Node 24.24.0, rustc 1.90.0. The earlier revision is [dd077ab](https://github.com/LeaveItToBeaver/algorithmic-mathematics/commit/dd077aba4de355fbcc03c0c2d1f7e7a978766bed). Reverse the order of the two revisions on the middle run. To measure another checkout, bootstrap it first and pass its path to this runner, for example `node benchmarks/hot.cjs ../previous`. Both revisions use their own compiler, runtime and standard library.

| Checked AMLang | Before (ms) | After (ms) | Speedup |
| --- | ---: | ---: | ---: |
| Native, repeated | 19.494 | 1.925 | 10.1× |
| Native, unique | 23.934 | 2.552 | 9.4× |
| Node, repeated | 449.947 | 17.990 | 25.0× |
| Node, unique | 674.736 | 18.696 | 36.1× |

| Handwritten baseline | Repeated (ms) | Unique (ms) |
| --- | ---: | ---: |
| [Rust partition_point](hot.rs) | 2.023 | 0.751 |
| [JavaScript lower bound](hot.cjs) | 7.353 | 2.388 |

The handwritten programs assume sorted input and run one search. Checked AMLang compares each eligible variant result with the reference, which can now use an [index of first occurrences](../docs/adaptive.md#when-a-loop-becomes-an-index). The index trades memory and construction time for cheaper repeated access to the same immutable snapshot. It is independent of the binary search. Each call from JavaScript with a mutable array makes a fresh snapshot, so batch work inside AMLang to reuse the index.

## Whole processes

[run.cjs](run.cjs) launches a fresh process on the repeated workload. It includes startup, data construction and output. The runner rotates execution order and reports the median of six rounds after one discarded round. The table again shows the median across three harness runs per revision. Rust builds use optimization and overflow checks. Every implementation returned 12,701,339.

| AMLang | Before (ms) | After (ms) | Speedup |
| --- | ---: | ---: | ---: |
| Native, checked | 27.064 | 4.747 | 5.7× |
| Node, checked | 571.606 | 117.654 | 4.9× |
| Native, trusted | 6.945 | 5.339 | 1.3× |
| Node, trusted | 138.038 | 119.179 | 1.2× |

For context, [handwritten Rust](search.rs) took 4.937 ms and [handwritten JavaScript](search.cjs) took 89.985 ms alongside the updated [AMLang program](search.am). Small differences in process timing can reverse from run to run. `--trust-variants` skips candidate comparison and carries a correctness risk.

These are search measurements on one shared machine. They do not establish a general language ranking. A checksum can hide individual errors. See [the compiler suite](../tests/compiler.test.cjs) for per-query comparisons and negative tests. Use `node am.cjs compete std/Search.am indexOf` to time the original reference loop and guarded candidate on eligible Node rows separately.

## Checked feed ranking

Run `node benchmarks/ranking.cjs` from the repository root. It measures public `Ranking.top`, an insertion start that may switch to a heap, a forced prefix heap, JS full sort and JS insertion. The benchmark exports the private candidates only in a temporary module. Distributions include random scores, ties, monotone input in both directions and rising scores with local inversions.

The selector first checks ascending order. If the last K all outrank the first K, it can start a heap at the end and compare earlier candidates with explicit tie breaking. Otherwise the first K can start as a short ordered list when K is at most 16 or the prefix is descending. After more than eight shifts per item seen, transfer the list into a heap and continue at the next item. A transfer can happen only after filling K places. No input is dropped. These thresholds are heuristics. Recheck them on new workloads.

For 16,384 rising scores and K=50 a local run measured about 650 µs for checked selection, 15,350 µs for a prefix heap and 2,633 µs for JS insertion. For random scores at the same K, JS insertion took about 79 µs and checked selection 932 µs. The difference between full sorting and selecting K is an algorithm comparison. Use the standalone arithmetic benchmark to isolate compiler changes.

### Historical 0.1 results

The original run used the earlier input generator and count-based choice. The table below predates the new selector and the use of higher random bits. Compare new revisions using matching fixtures. This in-process comparison includes argument checks and a new immutable snapshot on every AMLang library call. The JavaScript baselines use an ordinary full sort and a specialized insertion loop. The benchmark compares the exact ordered indices before timing, rotates method order, warms four batches and reports the median of eleven batches with checksums. It excludes compilation and JSON parsing. Never gate tests on timings.

One local run with Node 24.24.0, default flags and an Intel Xeon Platinum 8573C on Linux x86-64 produced these microseconds per call for 16,384 scores. The input generator is deterministic. The data are synthetic.

| Input | K | Checked AMLang | JS full sort | JS insertion |
| --- | ---: | ---: | ---: | ---: |
| Random | 10 | 409 | 5,410 | 55 |
| Many ties | 10 | 506 | 3,201 | 53 |
| Ascending | 10 | 473 | 541 | 459 |
| Random | 50 | 674 | 5,251 | 90 |
| Many ties | 50 | 588 | 3,035 | 61 |
| Ascending | 50 | 478 | 613 | 2,214 |

The first ascending K=50 implementation took about 15,729 µs on this machine. The revision walks equal-score runs in order, caches the cutoff for unsorted selection and avoids constructing a diagnostic string for every accepted integer. Multiple changes landed together. Isolate their effects before attributing the entire improvement to one optimization.

Those historical measurements concern `top` on Node. The `position` algorithm's ordered variant is checked separately with `./am verify std/Ranking.am position examples/ranking.domains.json`. See the next section for cross-target measurements.

## Feed snapshots on Node and Linux

```sh
./am standalone ./sdk
node benchmarks/feeds.cjs ./sdk > feeds.json
node benchmarks/feeds.cjs ./sdk ./previous-sdk > comparison.json
```

[The driver](feeds.cjs) builds the Node library from this checkout and compiles [the same native program](feeds.am) with each supplied SDK. Each SDK supplies its own standard library. Compare against an SDK with the public `Ranking.tryTop` interface, such as the one built at `8dc23db`. This measures combined compiler, runtime and library changes. It cannot isolate compiler improvements.

- Each generated feed contains 16,384 safe integer scores. The three synthetic patterns model tied votes, periodic rising bursts with occasional spikes and a long tail with 3% high-score candidates. The deterministic generator starts at 1297. Test K of 10 and 50.
- A fresh Node call times snapshot validation and copying followed by `tryTop`. A fresh Linux call copies a checked IntBuffer to an immutable snapshot before selection. The native input already consists of checked integers. Reuse measures selection on one retained snapshot. The fresh reports include snapshot time as a separate median. Clock reads are included. Generation, compilation, printing and checking the output happen outside the timed interval.
- Each method runs in a separate child process. The parent compares **every ordered index** against an independent full sort with explicit input-order tie breaks. There are 25 warmups and 51 measured calls per case. The two direct JS baselines assume valid input. They skip boundary validation. Linux peak RSS is for the whole child across all cases, including startup and output. The launcher can set a floor on small native measurements. RSS is not an allocation count.
- CI saves `feeds.json` next to the existing ranking and collision reports. An incorrect result fails the run. Time and RSS are observations.

### Buffer indices on Node

In a loop that binds a buffer's storage, `b[i - 1]` used to test that the difference is a safe integer, that it is not negative and that it is in bounds. Now one comparison does all three, and a failure works out which message to give. AMD Ryzen 5 7600X, Node 24.22.3, 2026-12-24. The two compilers ran in random order.

Selecting from a retained snapshot, in microseconds. Each number is the median over 60 processes of the 51-call median that `feeds.cjs` reports.

| Feed, K | JS insertion | Node reuse before | Node reuse now |
| --- | ---: | ---: | ---: |
| Votes, 10 | 37 | 9 | 8 |
| Votes, 50 | 40 | 33 | 31 |
| Bursts, 10 | 40 | 78 | 43 |
| Bursts, 50 | 95 | 73 | 54 |
| Long tail, 10 | 37 | 53 | 50 |
| Long tail, 50 | 46 | 37 | 32 |

At K=10 on bursts and the long tail, V8 is still compiling the selector during the measured calls. In the last ten calls of the case the medians are 25 and 22 µs. The handwritten loop also gets faster when it runs for longer. In a separate comparison with a longer warmup it won votes at K=50 by 25 to 31 µs and tied the long tail at 30.

Other checked Node workloads, as medians of 3 to 5 runs:

| Workload | Before | Now |
| --- | ---: | ---: |
| `nearby.cjs`, 2,048 uniform, checked | 10,045 µs | 3,790 µs |
| `nearby.cjs`, 4,096 clustered, checked | 20,679 µs | 14,383 µs |
| `nearby.cjs`, 1,024 clustered, checked | 2,254 µs | 2,163 µs |
| `collide.cjs`, 1,024 crowded, query | 2,792 µs | 2,344 µs |
| `collide.cjs`, 1,024 crowded, contacts | 176 µs | 134 µs |
| `town.cjs`, normal week | 20.6 ms | 15.1 ms |
| `town.cjs`, half deliveries | 14.6 ms | 9.0 ms |

No query or contact case in the full nearby and collision runs became slower. The motion phase takes a few microseconds, too little for this clock to compare.

### Node reuse on 2026-12-22

Typed snapshots are no longer frozen inside AMLang, only when they leave the library. Medians in microseconds on a shared Intel Xeon at 2.30 GHz with Node 22.23.5, from two runs before and three after. Single runs differed by up to a factor of 2.6.

| Feed, K | JS insertion | Node reuse before | Node reuse now |
| --- | ---: | ---: | ---: |
| Votes, 10 | 64 | 101 | 21 |
| Votes, 50 | 70 | 155 | 99 |
| Bursts, 10 | 71 | 93 | 57 |
| Bursts, 50 | 168 | 305 | 161 |
| Long tail, 10 | 65 | 95 | 45 |
| Long tail, 50 | 82 | 171 | 100 |

JS insertion still wins two of the three K=50 feeds.

### Local comparison on 2026-12-21

AMD EPYC 9V74, Linux x86-64, Node 24.24.0, GCC 14.2, SDK defaults and checked dispatch. Medians below are microseconds for K of 50. The baseline used the checked-tick SDK at `8dc23db`. Reproduce with the two-SDK command above. These numbers describe one shared runner.

| Feed | JS sort | JS insertion | Node fresh | Node reuse | Linux fresh | Linux reuse | Prior Linux reuse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Votes | 2702 | 112 | 424 | 189 | 35 | 32 | 9530 |
| Bursts | 3051 | 193 | 639 | 427 | 67 | 67 | 21904 |
| Long tail | 2996 | 128 | 364 | 197 | 36 | 34 | 12342 |

Snapshot medians across these three cases were 184–233 µs for external Node arrays and 2–3 µs for native buffers. Peak RSS in KiB was 72,560 for JS sort, 46,848 for JS insertion, 72,664 and 51,972 for Node fresh and reuse, and 7,936 for both native modes on both SDKs. JS insertion still beat the Node library on all three K=50 inputs. The native improvement comes largely from avoiding boxed iteration and repeated helper calls in the heap. See `./am loops std/Ranking.am` for the selected loops. No variant was promoted on timing alone.

## Native type costs

[types.am](types.am) times eight 300,000-step loops. Each pair uses the same operations and expected result. The enum switches between four states using an exhaustive match. The numeric control uses an if chain. A constant step of 0.125 is exact in both floating-point formats for the whole run. Rounding boundaries, failed writes and aliases have separate [regression tests](../tests/stdlib.test.cjs).

```sh
./sdk/am loops benchmarks/types.am
./sdk/am build benchmarks/types.am ./type-costs
./type-costs
```

The executable reports microseconds inside each call, excluding compilation, process startup, result checking and printing. Build the same file with each SDK. Discard the first run of each binary, alternate their order for 11 more runs and take the median per label. These measurements used a shared Linux x86-64 AMD EPYC 9V74 runner, GCC 14.2, the default standalone flags and an SDK rebuilt from [083086d](https://github.com/LeaveItToBeaver/algorithmic-mathematics/commit/083086d4b380645feea064b8f20036ba6529917f) as the baseline on 2026-12-28.

| Workload | Baseline µs | 0.4.0-dev µs |
| --- | ---: | ---: |
| `int` | 184 | 185 |
| `i32` | 64,964 | 244 |
| `number` | 1,039 | 1,190 |
| `f32` | 46,887 | 1,681 |
| `number` field | 1,968 | 2,029 |
| `f32` field | 86,938 | 2,534 |
| Integer state | 483 | 355 |
| Tag-only enum | 79,677 | 425 |

The new loops retain narrowing checks and binary32 rounding. They still have a cost relative to their wider controls. The `number` median also rose in this run. The runner was shared and these short samples are sensitive to scheduling and code placement. The test checks loop selection and answers, with no timing threshold. These measurements cover one loop shape per case. Payload matches and loops allocating records remain separate workloads.
