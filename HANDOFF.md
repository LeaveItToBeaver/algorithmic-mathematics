# AMLang roadmap and living handoff

**Update this document as work progresses.** Each change to a milestone should record what works, the tests actually run, limitations, and the next small experiment. Keep commands usable from a clean checkout. Say which backend was tested. Do not mark a version complete based on an implementation alone.

## Goal

Make clear, familiar code useful for real programs. Let developers add explicit types, contracts and faster implementations while keeping observable results and safety checks. Keep the native compiler able to rebuild itself. [DESIGN.md](docs/DESIGN.md) defines the longer-term principles and [AGENTS.md](AGENTS.md) covers contribution and bootstrap rules.

## Active base and integration

Continue from `feature/self-hosted-compiler`. The four commits in `cleanup/layout-on-0.1` already descended from ee871c0 and were fast-forwarded through f1ec6d4. Use the role-based [repository layout](README.md#repository-layout). The interpreter is available at [7ba9268](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/7ba9268520a70f0d56723009b48c03d697496ede). Its tests belong to the historical interpreter. The active Rust code is the bootstrap seed, lexer and optional Rust-emitting tooling.

The reported arithmetic regression led to a dedicated [standalone benchmark](benchmarks/arithmetic.cjs) and an [integer loop fast path](docs/native.md#checked-integer-loops). Preserve every intermediate check and keep operations with externally visible effects outside speculative execution. `Text.lines` and ASCII case mapping now live entirely in AMLang above existing primitives. The original scalar change added two private Linux integer conversions. Indexed loops add one private storage view. Bounded terminal input adds one standard-library host operation, `sys.readLine`. The existing clock operation now supplies microseconds internally. Build the SDK and std together.

The ranking example now chooses ordered traversal, a suffix heap, a prefix heap or insertion with a mid-scan heap handoff. Selection uses actual data and work performed. This is library policy. `Ranking.position` remains the separate checked `algorithm` and `variant` example. A specialized JS insertion loop still wins many random cases.

## Game engine direction

The immediate goal is a language capable of building a small interactive world. [Lantern Run](examples/arena/lantern.am) is playable with `./am run examples/arena/lantern.am`. Preview, collision, replay and undo use deterministic ticks. The [headless simulation](examples/arena/simulate.am) uses the same [axis update](examples/arena/Motion.am) for thousands of bodies. There is no window, renderer, audio, physics engine or frame scheduler yet.

1. Exercise a language feature in a real program first. This workload needed indexed mutation, a stable snapshot for the patrol preview, timing finer than milliseconds, and input without reading to EOF.
2. Use [the benchmark](benchmarks/README.md#fixed-step-motion) as a regression case. At 4,096 bodies an observed Linux median went from 8,127 µs to 44 µs. Handwritten JS still won this fixture at 15 µs. Measure again on the same hardware before attributing a change to the compiler.
3. Develop spatial queries, collision response and a fixed-step scheduler independently of rendering. Keep the headless tests as a replay oracle for a later windowed version. Avoid adding graphics policy to the host layer.

## Execution plan

| Step | Deliverable | Evidence needed |
| --- | --- | --- |
| 0.1 A | Qualified calls on imports, typed string slices, checked compound field assignment, typed returns across module boundaries | Passing and failing programs for aliasing, privacy, types, mutation and overflow |
| 0.1 B | Standard modules for text, decimal input, CLI streams, arguments, environment, files, paths and time | A strict Git numstat tool. Check pipes, exact stdout, stderr, exit statuses and existing-file protection |
| 0.1 C | Collections and structured data, with documented input limits | A second CLI using real data formats and tests for malformed data, quoting and Unicode |
| 0.1 D | Package the Linux SDK and examples with a short API reference | Run from a clean checkout, compare Node and native outputs, recompile the compiler and repeat using an unpacked SDK |
| 0.2 | Safer computational libraries | Carry checked results through typed interfaces, test numeric boundaries, ownership and lifetime rules, and integrate one library with an existing host |
| 0.3 | Meaningfully faster adaptive execution | Make a stable feed-ranking workload preserve ties and errors, check against an independent oracle, then compare full checked costs with handwritten alternatives on the same hardware |

The initial CLI targets are Node and the standalone Linux x86-64 SDK. Keep the Rust-emitting backend and Python and Wasm bridges working for their existing subset. Add targeted features only when tests cover their behavior there. Later milestones require their own evidence. No automatic promotion on timing alone.

## Status · 2026-12-20

**0.1 CLI preview implemented.** The starting point at 7ba9268 had Search and Stats. The [API reference](std/README.md) now lists 18 modules. The Node and independent Linux x86-64 compilers share qualified calls, typed string and array slices, immutable exported records, checked compound field writes and strict type checking. The Node command also does limited constant analysis. Neither path proves safety for all inputs.

| Deliverable | Current evidence |
| --- | --- |
| 0.1 A | Import aliases, privacy, record identity, forbidden writes, arithmetic overflow and dynamic-type rejection have positive and negative tests. |
| 0.1 B | [review.am](examples/review.am) accepts Git numstat input through stdin or a file. Both targets reported 17 files, +1,576 and −16 for the same saved diff. CLI tests cover separate output streams, status, environment, invalid UTF-8 and exclusive creation. |
| 0.1 C | [rollup.am](examples/rollup.am) totals integer cents from CSV into JSON. [rank.am](examples/rank.am) selects the best K records from newline-delimited JSON. Shared tests cover Unicode, malformed inputs, immutable snapshots, maps, sets and patterns. Process capture and optional curl-backed GET have integration tests, including a loopback server. |
| 0.1 D | The [packager](tools/package-sdk.sh) checks the SDK against the checkout, extracts the tarball, verifies checksums, reproduces the compiler, runs the game and checks simulation output. GitHub retains preview artifacts for 30 days. Keep binaries out of Git. |
| Game workload | Both targets support checked indexing on IntBuffer, compound assignments, `Arrays.filled`, `Time.monotonicMicros` and `Cli.readLine`. [Recovery tests](tests/buffer-loops.am) exercise signed zero, repeated writes to an aliased address, immutable snapshots, nested indexing and iteration. Native loops also accept `&&`, `||`, `!` and buffer writes inside `if` statements, and `am loops` names the first reason a loop stays checked. [Town.am](examples/town/Town.am) is the regression workload for both. |
| 0.2 started | [Ranking](std/Ranking.am) is a checked computational library with a frozen JS record interface. Typed inputs reject invalid scores. Negative and oversized counts produce recoverable results through `tryTop`. Mutation and lookalike records have regression tests. |
| 0.3 experiment | The two runtimes agree with an independent full sort on 256 generated inputs. The ordered `position` variant matched 25 eligible calls among 70 finite combinations, with 32 precondition exclusions. The separate `top` implementation uses ordered runs, insertion or a bounded heap. See the [benchmark and tradeoffs](benchmarks/README.md#checked-feed-ranking). |

### Verification

[The integrated compiler run](https://github.com/LeaveItToBeaver/algorithmic-mathematics/actions/runs/50729183682) passed on Node 22 and 24. The local compiler suite passed 175 tests with Python and Wasm. The native SDK integration suite passed 51 tests, with no skips in either suite. Keep the counts separate because coverage overlaps. The Linux harness also checks isolated compiler reproduction, a source edit, byte-identical IR and JavaScript, native loop selection, strictness and failure behavior.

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
node benchmarks/arithmetic.cjs ./sdk
node benchmarks/motion.cjs ./sdk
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
env -i PATH=/nonexistent ./am run examples/rollup.am --input examples/expenses.csv
env -i PATH=/nonexistent ./am rebuild compiler/compiler.am next-amc
cmp amc next-amc
```

### What remains and how to continue

1. **Add nearby-body queries.** First implement an exact all-pairs reference over immutable positions and a small integer radius. Return unique pairs in a documented stable order. Compare a uniform-grid candidate on empty, single-body, clustered, uniform and boundary-heavy scenes. Test cell crossings and duplicate coordinates. Check every pair before timing. Report build cost, memory, p50, p95 and p99 per tick. Measure on both targets. Keep the original motion benchmark unchanged. Start with a candidate library and do not trust an optimization based on speed.
2. **Harden remaining input paths.** `Cli.readLine(maxBytes)` bounds one UTF-8 line, reports EOF separately and drains rejected lines. Test more hostile streams and broken pipes. Whole-file and whole-stdin reads still materialize input. Plan bounded file chunks and streaming CSV, including quoted fields spanning lines. Keep exclusive output creation.
3. **Make errors harder to ignore.** Public result records can be constructed manually and callers can skip `ok`. Specify a tagged `Result<T, E>` with exhaustive handling. Port Numbers and Fs first. Preserve diagnostics and add negative tests on both targets before migrating other modules.
4. **Complete 0.2 safety work.** Define alias and lifetime rules for buffers and opaque handles. Start with mutation through aliases after freezing. Keep immutable snapshots independent. Address cyclic retention and test hostile host inputs. Validate one real client and publish compatibility guarantees before calling the library production-ready.
5. **Complete 0.3 evidence.** Repeat the checked ranking workload with realistic score distributions. Compare specialized baselines, validation costs, short-lived versus reused snapshots, native performance and peak memory. Preserve tie order and intermediate errors. The optimized JS baseline still wins many inputs. Keep checked dispatch on by default.
6. **Portability and release work.** The standalone runtime and linker still use C++ and target Linux x86-64. New host APIs are absent from the Rust emitter and its Python and Wasm bridges. Regex is a bounded subset. HTTP currently needs external curl and supports GET only. Try the tested archive on a second Linux distribution, verify its dependencies and document compatibility before tagging a stable release.

**Keep this handoff current.** After each change revise the status, verified commands, known gaps and next experiment. Keep the public API reference and [contributor notes](AGENTS.md) synchronized.
