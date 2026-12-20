# AMLang roadmap and living handoff

**Update this document as work progresses.** Each change to a milestone should record what works, the tests actually run, limitations, and the next small experiment. Keep commands usable from a clean checkout. Say which backend was tested. Do not mark a version complete based on an implementation alone.

## Goal

Make clear, familiar code useful for real programs. Let developers add explicit types, contracts and faster implementations while keeping observable results and safety checks. Keep the native compiler able to rebuild itself. [DESIGN.md](docs/DESIGN.md) defines the longer-term principles and [AGENTS.md](AGENTS.md) covers contribution and bootstrap rules.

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
| 0.1 D | The Linux SDK ships matching runtime components, compiler sources, std, examples and tests. Check the archive and rebuild as described below. Keep binary artifacts out of Git. |
| 0.2 started | [Ranking](std/Ranking.am) is a checked computational library with a frozen JS record interface. Typed inputs reject invalid scores. Negative and oversized counts produce recoverable results through `tryTop`. Mutation and lookalike records have regression tests. |
| 0.3 experiment | The two runtimes agree with an independent full sort on 256 generated inputs. The ordered `position` variant matched 25 eligible calls among 70 finite combinations, with 32 precondition exclusions. The separate `top` implementation uses ordered runs, insertion or a bounded heap. See the [benchmark and tradeoffs](benchmarks/README.md#checked-feed-ranking). |

### Verification

The compiler suite passed 148 tests, including Python and Wasm, with zero skips. The Linux integration suite passed 32 tests without a usable PATH in the child processes. The shared AMLang standard-library file has 12 named groups. The Linux harness checks successive compiler bytes, a source edit, output protection, strictness and failure behavior. Keep the suite counts separate because some cases overlap.

From a clean checkout, use new output paths. The compiler suite requires Rust with the wasm32-unknown-unknown standard library, Python 3 and Node. The optional HTTP integration test requires /usr/bin/curl. See [native build prerequisites](docs/native.md).

```sh
./am verify-compiler
./am test
./am rebuild
./am verify-compiler
./am standalone ./sdk
tests/native.sh ./sdk
AMLANG_SDK=./sdk node --test tests/stdlib.test.cjs
./am verify std/Ranking.am position examples/ranking.domains.json
node benchmarks/ranking.cjs
```

From the extracted Linux archive, run the following before sharing a build. These paths describe the 0.1 archive. Repackage future archives to mirror the repository layout (tests/standard.am rather than compiler/tests/standard.am).

```sh
sha256sum -c SHA256SUMS
env -i PATH=/nonexistent ./am test compiler/tests/standard.am
env -i PATH=/nonexistent ./am run examples/rollup.am --input examples/expenses.csv
env -i PATH=/nonexistent ./am rebuild compiler/compiler.am next-amc
cmp amc next-amc
```

### What remains and how to continue

1. **Harden CLI input.** File and stdin reads currently materialize the full input. Add a bounded chunk reader with explicit EOF and UTF-8 errors. Test split multi-byte characters, broken pipes, CRLF across chunks and quoted CSV fields spanning chunks. Measure peak memory on a large file. Keep exclusive output creation.
2. **Make errors harder to ignore.** Public result records can be constructed manually and callers can skip `ok`. Specify a tagged `Result<T, E>` with exhaustive handling. Port Numbers and Fs first. Preserve diagnostics and add negative tests on both targets before migrating other modules.
3. **Complete 0.2 safety work.** Define alias and lifetime rules for buffers and opaque handles. Start with mutation through aliases after freezing. Keep immutable snapshots independent. Address cyclic retention and test hostile host inputs. Validate one real client and publish compatibility guarantees before calling the library production-ready.
4. **Complete 0.3 evidence.** Repeat the checked ranking workload with realistic score distributions. Compare specialized baselines, validation costs, short-lived versus reused snapshots, native performance and peak memory. Preserve tie order and intermediate errors. The optimized JS baseline still wins many inputs. Keep checked dispatch on by default.
5. **Portability and release work.** The standalone runtime and linker still use C++ and target Linux x86-64. New host APIs are absent from the Rust emitter and its Python and Wasm bridges. Regex is a bounded subset. HTTP currently needs external curl and supports GET only. Test on another Linux distribution and automate matched SDK packaging before tagging a stable release.

**Keep this handoff current.** After each change revise the status, verified commands, known gaps and next experiment. Keep the public API reference and [contributor notes](AGENTS.md) synchronized.
