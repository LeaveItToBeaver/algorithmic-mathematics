# AMLang language charter

**Write the obvious solution first. Give it a precise meaning. Improve its execution without changing that meaning.**

AMLang began with the idea that an algorithm, including its decisions and alternatives, can be a mathematical object. Today that idea guides a general-purpose language. A developer should be able to read a small program after learning JavaScript or Python and keep using the same language when memory layout, throughput and latency start to matter. Familiar code takes priority over handwritten notation.

## Decisions to preserve

1. **One language at different levels of control.** Start with functions, records and collections. Let developers opt into explicit layouts, slices, allocation strategies, vector operations and platform features as needed. Keep high-level libraries in AMLang where practical. Measure the cost of each abstraction.
2. **Safe by default.** Infer types and access requirements where possible. Make mutation visible. Reject ambiguous or invalid programs with a location, a reason and a practical fix. Check remaining obligations at runtime. A compiler flag that silently changes arithmetic or removes required checks is a change in semantics.
3. **A readable reference comes first.** The reference defines the answer. A variant is eligible only inside its guard. Define observable behavior, including ordering, errors, numeric precision and side effects, before optimizing. Start with deterministic operations on immutable inputs.
4. **Evidence has levels.** A counterexample disproves a candidate. Passing examples increases confidence. Exhaustive checking only covers the stated finite domain. A general equivalence claim requires a proof with explicit assumptions. Keep these labels distinct in tooling.
5. **Performance is empirical.** Compare against well-written alternatives on the same machine. Include guard costs, allocations, warmup and language boundaries. Record cold and steady-state results separately. A useful optimization wins on a named workload while meeting the same correctness requirements.
6. **A small application is enough to start.** Support importing one useful function into an existing project. Make the feedback loop short enough that students and engineers can compare implementations for fun.
7. **Keep the compiler self-hosting.** A clean build must explain where trust starts and how it reaches the installed compiler. Keep the seed small. Reproducible code generation is necessary and never sufficient to establish correctness.

## The central experiment

Consider searching a collection. A linear search is an understandable baseline. Binary search can win on long sorted inputs. A vector search might win on another machine. Give each a name, a domain and a cost. A fact such as sortedness is useful only while it remains valid. Preserve it with immutable snapshots or invalidate it on mutation. Charge the cost of discovering the fact to the workload.

A developer should be able to ask which implementation ran, why it qualified, where its results differ and how it performed. A failure should produce a small, reusable example. Eventually a compiler could select among verified implementations at build time or at runtime using profiles. Never execute unreviewed packages or generated candidates implicitly.

## How to decide what to build

| Question | First convincing demonstration | Longer-term goal |
| --- | --- | --- |
| Can the same program scale down to native code? | Compare one checked kernel across backends | Native self-hosting, WebAssembly, SIMD and hardware specialization |
| Can users trust abstractions? | Arithmetic and indexing stay checked through collection and function boundaries | Generic types, inferred borrowing, explicit ownership transfer, race prevention and typed failures |
| Can optimizations preserve meaning? | Catch a broken search and reproduce the disagreement | Proof obligations, verified specializations and profile-guided dispatch |
| Can it fit existing projects? | Call a compiled function from Node | Stable foreign interfaces and Python bindings |
| Is it enjoyable? | Run an example, get a useful diagnostic, compete and fix it | Formatter, editor tooling, playground and package ecosystem |

## Workloads that should drive the design

Use a feed's stable top-k ranking to test ordering and ties. Use spatial queries to test units, layouts and index costs. Use a small simulation to test floating-point tolerances and parallelism. Use an in-memory ledger to test invariants and checked arithmetic. Use a game update loop to measure tail latency and allocations. Use the compiler itself as a large regression program. These are benchmarks and teaching projects, not claims of suitability for production deployments.

The [implementation guide](compiler/README.md) records current behavior. [AGENTS.md](AGENTS.md) gives contributors and future coding sessions a starting point.
