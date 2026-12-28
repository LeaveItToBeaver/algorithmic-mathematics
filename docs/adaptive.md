# Adaptive algorithms

An `algorithm` supplies the reference behavior. Each immediately following `variant name when (guard)` supplies a candidate for a subset of calls. The first eligible candidate wins in source order. If none qualify, the reference runs. Variants inherit the algorithm's parameters, type and contracts.

Start with [search.am](../examples/search.am), then compare [Search.am](../std/Search.am), which must find the first occurrence even when the collection has duplicates. A binary search that returns any matching element is sufficient for membership and insufficient for the second task.

## Define the domain

- Inputs can be any integer type (including `i8` through `u64`), a boolean, a one-dimensional typed array of integers or an `IntBuffer`. Results can be integers, booleans or typed arrays of them at any depth, such as `Array<Array<int>>`. Checked dispatch compares scalars by value and arrays element by element. Equal contents in a fresh allocation agree, negative zero equals zero, and the same entries in another order disagree. These restrictions give the checker an exact comparison and stable inputs.
- Use multiple `requires(...)` and `ensures(...)` clauses after the signature. Each applies to the reference and candidate. A guard refines the domain. A false guard skips a candidate. A throwing guard is an error.
- Inside algorithms, guards and contracts, calls are restricted to `len`, `isSorted`, `lowerBound`, `half`, `min`, `max`, `abs`, `floor` and `sqrt`, plus `ints`, `filled`, `appendInt`, `toInts` and `chunks` from `std.Arrays`, and other algorithms. The compiler matches the library calls by resolved name, so a local module called Arrays cannot stand in. An algorithm's body follows these same rules, so calling one, declared earlier or later or in another module, keeps the caller repeatable. This includes recursion. A called algorithm with variants runs its own checked dispatch. Local assignment and loops work. No calls to ordinary functions, field mutations, file access or printing. This restriction keeps comparisons repeatable. The compiler does not establish termination.
- An algorithm reads its `IntBuffer` inputs and never writes or resizes them, so every implementation sees the same values during one call. For scratch storage, bind a `const` directly to `Arrays.ints()` or `Arrays.filled(count, value)` in the same body. That binding accepts indexed writes, compound updates and `Arrays.appendInt`. Parameters, aliases such as `const b = a` and `let` bindings stay read-only, since they could refer to an input. Return a snapshot with `Arrays.toInts`, or rows with `Arrays.chunks`. These are compile-time rules. They do not bound memory use.
- `half(n)` computes floor division by two for nonnegative integers. `isSorted(xs)` checks ascending order, allowing duplicates. The first call may scan the collection. Later calls reuse the fact on the same immutable snapshot. `sorted(xs)` creates an ordered copy and records that fact. Converting a mutable array again takes a new snapshot.
- `lowerBound(xs, key)` returns the first index whose value is at least the requested integer, or `len(xs)` if none qualifies. The result is a `uint`. An empty array returns zero. Calling it on an unsorted array fails, even with trusted variants. On the Rust backend it uses `partition_point`.

Generated `compete` cases stay within declared integer ranges. The supplied rows and domains for `compete` and `verify` undergo normal input validation. For example, a domain containing 256 fails for a `u8` parameter. To check [shade](../examples/palette.am) on all 256 channel values, run these commands from the repository root.

```sh
domain=$(mktemp)
node -e 'console.log(JSON.stringify([Array.from({length:256}, (_,i) => i)]))' > "$domain"
./am verify examples/palette.am shade "$domain"
rm "$domain"
```

### Checking wide integers

For `i64` and `u64` inputs, including array elements, supply a safe JSON integer or a quoted decimal integer such as `"18446744073709551615"`. The probe rejects unsafe JSON numbers, fractions, leading zeros in strings, invalid signs and out-of-range values. Counterexamples preserve large integers in decimal strings so a failure can be replayed. JavaScript library calls use `bigint` directly.

```sh
./am verify examples/replay.am middleTick examples/replay.domains.json
./am compete examples/replay.am middleTick
```

The reference calculates a midpoint as `first + (last - first) / 2`. The variant halves each endpoint separately and adds the carry. The supplied domain includes adjacent values above the safe-integer limit and the maximum unsigned tick. Of 36 pairs, 15 violate `first <= last` and the implementations agree on the remaining 21. This checks those inputs only.

## When a loop becomes an index

Write an ordinary membership loop as in [hasValue](../examples/search.am) or a first-match loop as in [indexOf](../std/Search.am). Inspect it with `node am.cjs ir std/Search.am`. The compiler checks the entire typed function or algorithm body, independently of its name. For these two exact patterns, IR reports `scan` as `contains` or `firstIndex`. A different increment, extra branch, different return value or other unrecognized shape keeps the original loop.

Both patterns use an immutable `Array<int>` followed by an `int` or `uint` key. Initially the runtime scans for the first equal element. On snapshots with 64 through 65,536 items, it counts how many elements those searches examined. Once the total reaches eight array lengths, the next lookup builds an index shared by the two operations. A hit on the first element costs one unit toward the threshold. A miss costs the entire length.

- When the integer range fits within twice the array length, a table stores one-based positions with zero for absence. Filling it backwards retains the first occurrence. The table takes at most eight bytes per input element plus metadata.
- Wider ranges use a map from each distinct value to its first index. This costs extra memory proportional to the number of distinct values. Both structures live only as long as their snapshot. Each new conversion of a mutable host array starts fresh.
- A one-off scan or a very large input avoids the index allocation. The cutoffs are initial heuristics. A program that stops just after construction can pay more than it saves.

An eligible variant still runs and must agree with the reference in checked mode. The index comes from the data independently of the variant. The compiler keeps the contracts around the optimized body. `compete` and `verify` use the original reference loop to test candidates. `tune` measures the optimized code it will emit. Set `AMLANG_TRACE=1` before loading a Node program to see dispatch decisions and index construction.

## See what happens

```sh
AMLANG_TRACE=1 node am.cjs run examples/search.am
node am.cjs test examples/search.am
node am.cjs compete examples/search.am hasValue
node am.cjs compete examples/broken-search.am hasValue
node am.cjs compete std/Spatial.am nearbyPairs
```

The final command intentionally exits with status 1. Its `skipLast` variant returns false on `hasValue([0], 0)`. You can keep a failing tuple as a regression test. The shrinker keeps a failure while it removes chunks of arrays, moves scalars toward zero, shifts arrays toward zero and simplifies their elements. Arrays of equal length are parallel columns, so it first tries removing the same element from each of them. It repeats while anything changes, within 512 attempts, so a smaller failure may still exist.

### Interpreting a comparison

The default generator uses 18 sizes, four input patterns and eight probes, including empty inputs, duplicates, misses and boundary hits. Some tuples repeat. When a parameter is an `IntBuffer`, the generator builds scenes instead: 14 sizes from 0 to 65 bodies, five layouts and eight small scalars, 560 rows in all. Each array parameter is one coordinate axis of the same bodies, so all of them have equal lengths. The layouts are a uniform spread with negative values, clusters with duplicates, points on and beside multiples of 4, a dense line and mixed signs. Check a particular workload by supplying a JSON file as the final argument. Each row is a complete argument list. Write an `IntBuffer` argument as a JSON array of integers. Every call receives a fresh buffer.

```json
[
  [[1,2,3,4,5,6,7,8], 8],
  [[8,7,6,5,4,3,2,1], 8]
]
```

Validation happens before timing. Inputs that fail a declared precondition are counted as excluded. A reference failure inside its domain fails the run. Each variant is tested independently wherever its guard accepts. A mismatch, exception or lack of coverage makes the run fail. For array results the counterexample also lists `missing` and `unexpected` entries, counting repeats. Two empty lists mean the same entries in another order. The sample harness runs in a separate process with a 30-second timeout. This is a time limit, not a security boundary.

`referenceNs` and `guardedNs` are median nanoseconds per call on identical eligible rows. The harness warms up twice and measures five batches. Each batch repeats the rows for about 10 ms of reference work, up to 2,048 calls and at least one pass. The guarded timing includes the guard and candidate. Input conversion and initial discovery of sortedness happen before timing. Full application execution also pays dispatch, data conversion and potentially reference costs. Compare [whole processes](../benchmarks/README.md) separately.

## Check every combination in a finite domain

```sh
node am.cjs verify examples/search.am hasValue examples/search.domains.json
```

The [domain file](../examples/search.domains.json) contains one list of choices per parameter. The tool enumerates their Cartesian product one row at a time, limited to 100,000 rows. The last parameter changes fastest. Each valid row gets one reference result to compare with all eligible variants. A disagreement retains the first failing input for that variant so it can be shrunk after enumeration. The example specifies ten arrays and twelve targets. All 120 calls are checked against the domain. The binary variant qualifies for 48. This only establishes agreement for the qualifying tuples in that file on the Node implementation.

## Nearby pairs

[Spatial.am](../std/Spatial.am) applies the same checks to buffer inputs and lists of pairs. The all-pairs reference and the `grid` variant are described in [the library reference](../std/README.md#nearby-pairs). `nearbyPairs` and `nearbyFlat` are two algorithms over the same pair of variant-free algorithms, `allPairs` and `gridPairs`. They differ only in the shape of the result, so the commands below apply to either.

```sh
node am.cjs compete std/Spatial.am nearbyPairs
node am.cjs compete std/Spatial.am nearbyFlat
node am.cjs verify std/Spatial.am nearbyPairs examples/nearby.domains.json
```

The [domain file](../examples/nearby.domains.json) lists all 156 arrays of zero to three coordinates from −2 to 2 for each axis, and radii 0 to 3. Of 97,344 combinations, 32,240 have unequal axis lengths and fail the precondition. The grid qualifies for 65,000 of the remaining 65,104. [The compiler tests](../tests/compiler.test.cjs) plant a cell-boundary bug in a copy of the module, where each body skips the column to its right. `compete` finds a failing generated scene with three bodies and shrinks it to `[[4,0],[0,0],4]`, two bodies exactly one radius apart across a cell boundary. The report lists the pair `[0,1]` as missing. A 256-body lattice and the finite domain also shrink to two bodies. `compete` on `nearbyFlat` reports the same scene, since both call the planted grid. These results cover the listed inputs on Node. Checked dispatch compares every call on both targets.

## Choosing the execution policy

| Command | Behavior |
| --- | --- |
| `run`, normal `build`, normal `native` | Compare the selected result with the reference on each eligible call and fail on disagreement |
| `build` or `native` ending with `--trust-variants` | Select in source order. Keep guards, type checks and contracts. Skip the reference comparison when a candidate qualifies |
| `tune` with explicit trust | Test and time one named family on Node. Build a program using the selected ordering for that family only |

```sh
node am.cjs tune examples/search.am hasValue tuned.cjs --trust-variants
node tuned.cjs
```

An optional cases file goes between the output path and the trust flag. Tuning requires every variant to be covered and agree. Candidates measured at least roughly 5% faster than the reference on their own eligible inputs are ranked by relative time. Otherwise the reference remains. A different input distribution, target or machine can reverse the result. The embedded decision is static. The generated program never learns from production data.

**Trust is an explicit correctness tradeoff.** A passing sample or finite check cannot justify claims about unseen calls. Use default checked execution while developing. Review each guard and implementation before enabling trust.
