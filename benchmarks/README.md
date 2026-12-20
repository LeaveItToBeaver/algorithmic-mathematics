# Measuring search performance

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

The handwritten programs assume sorted input and run one search. Checked AMLang compares each eligible variant result with the reference, which can now use an [index of first occurrences](../compiler/ADAPTIVE.md#when-a-loop-becomes-an-index). The index trades memory and construction time for cheaper repeated access to the same immutable snapshot. It is independent of the binary search. Each call from JavaScript with a mutable array makes a fresh snapshot, so batch work inside AMLang to reuse the index.

## Whole processes

[run.cjs](run.cjs) launches a fresh process on the repeated workload. It includes startup, data construction and output. The runner rotates execution order and reports the median of six rounds after one discarded round. The table again shows the median across three harness runs per revision. Rust builds use optimization and overflow checks. Every implementation returned 12,701,339.

| AMLang | Before (ms) | After (ms) | Speedup |
| --- | ---: | ---: | ---: |
| Native, checked | 27.064 | 4.747 | 5.7× |
| Node, checked | 571.606 | 117.654 | 4.9× |
| Native, trusted | 6.945 | 5.339 | 1.3× |
| Node, trusted | 138.038 | 119.179 | 1.2× |

For context, [handwritten Rust](search.rs) took 4.937 ms and [handwritten JavaScript](search.cjs) took 89.985 ms alongside the updated [AMLang program](search.am). Small differences in process timing can reverse from run to run. `--trust-variants` skips candidate comparison and carries a correctness risk.

These are search measurements on one shared machine. They do not establish a general language ranking. A checksum can hide individual errors. See [the compiler suite](../compiler/test.cjs) for per-query comparisons and negative tests. Use `node am.cjs compete std/Search.am indexOf` to time the original reference loop and guarded candidate on eligible Node rows separately.

## Checked feed ranking

Run `node benchmarks/ranking.cjs` from the repository root. This in-process comparison includes argument checks and a new immutable snapshot on every AMLang library call. The JavaScript baselines use an ordinary full sort and a specialized insertion loop. The benchmark compares the exact ordered indices before timing, rotates method order, warms four batches and reports the median of eleven batches with checksums. It excludes compilation and JSON parsing. Never gate tests on timings.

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

The specialized JS loop wins most random cases. Profile validation and integer-buffer access, try a checked reusable snapshot, then retest with independent score distributions and hardware. The `position` algorithm's ordered variant is checked separately with `./am verify std/Ranking.am position compiler/examples/ranking.domains.json`. These measurements concern `top` on Node. They do not establish a speedup for automatic variant selection or the Linux emitter.
