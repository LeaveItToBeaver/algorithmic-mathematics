# Reproducing the search benchmark

Run `node benchmarks/run.cjs` at the repository root after `node am.cjs bootstrap`. The harness uses a temporary directory, Node and rustc. No network services or package downloads are involved.

The workload makes 100,000 pseudorandom queries against 512 sorted integers containing duplicates. Each implementation returns the first matching index or −1. The harness substitutes the same values into [the AMLang program](search.am) and checks a shared output checksum. Reference baselines are [Rust partition_point](search.rs) and [JavaScript lower bound](search.cjs). Both handwritten baselines assume sorted input. The AMLang variant also checks sortedness, caches it and checks its result contracts.

Each measurement starts a new process and includes startup, data construction, the workload and output. Compilation is excluded. The runner discards an initial round, rotates execution order and reports the median of six measured rounds. Rust builds use optimization and overflow checks. Checked AMLang executes the reference scan to compare every candidate answer. Trusted AMLang skips that comparison. Other required checks remain in place.

## Example run

Linux x86-64, AMD EPYC 9V74, Node 24.24.0, rustc 1.90.0. All six programs returned 12,701,339.

| Implementation | Median elapsed time |
| --- | ---: |
| Handwritten Rust | 4.48 ms |
| AMLang native, trusted variant | 6.37 ms |
| AMLang native, checked | 22.31 ms |
| Handwritten JavaScript | 73.96 ms |
| AMLang Node, trusted variant | 116.84 ms |
| AMLang Node, checked | 501.35 ms |

This single run describes one search workload. Different machines, startup costs, compiler versions, data distributions and variant guards can change the ordering. The checksum is a sanity check. The compiler suite also checks individual answers, including duplicate values and misses. Use `node am.cjs compete std/Search.am indexOf` for a separate warmed Node comparison of the guard and candidate against the reference on eligible rows. Do not compare those nanosecond figures with whole-process timings.
