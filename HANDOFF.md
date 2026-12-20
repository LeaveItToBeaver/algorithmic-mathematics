# AMLang roadmap and living handoff

**Update this document as work progresses.** Each change to a milestone should record what works, the tests actually run, limitations, and the next small experiment. Keep commands usable from a clean checkout. Say which backend was tested. Do not mark a version complete based on an implementation alone.

## Goal

Make clear, familiar code useful for real programs. Let developers add explicit types, contracts and faster implementations while keeping observable results and safety checks. Keep the native compiler able to rebuild itself. [DESIGN.md](DESIGN.md) defines the longer-term principles and [AGENTS.md](AGENTS.md) covers contribution and bootstrap rules.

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

## Starting point

The 7ba9268 compiler self-hosts on Linux. The existing standard library contains Search and Stats. The review prototype exposed manual decimal parsing, brittle pipe handling and strict typing gaps. The first task is to fix those in the shared language and library, then port the tool and test both targets.
