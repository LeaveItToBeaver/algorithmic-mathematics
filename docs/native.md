# Native AMLang on Linux x86-64

The SDK runs the AMLang compiler as a native executable. It builds standalone ELF programs and can rebuild the compiler from its AMLang sources. A working SDK needs Linux x86-64, a mounted /proc and permission to execute programs in the temporary directory for run, test and rebuild. Compilation needs no external assembler, linker, C++ compiler, Node, Rust, Python or network.

## Using a prebuilt SDK

Keep am, amc, runtime.elf, runtime.map and std/ together. These examples assume you are inside the extracted SDK with the compiler sources and examples included.

```sh
./am run examples/hello.am Jason
./am test examples/search.am
./am build examples/stats.am stats
./stats
./am rebuild compiler/compiler.am next-amc
cmp amc next-amc
```

The stats example prints 100, 12, 3 and 8. Copy the resulting executable to another compatible machine without copying the SDK. For development, install a rebuilt compiler under the name amc in a separate copy of the SDK. Preserve a working copy for recovery.

| Command | Behavior |
| --- | --- |
| `am build file.am new-file` | Compile and link a new executable. Refuse to overwrite an existing path. |
| `am run file.am [args...]` | Build a temporary executable and run it with the supplied arguments. |
| `am check file.am [--strict]` | Check and link a program or exported library. Strict mode rejects dynamic types throughout the imported code. |
| `am test file.am` | Compile root test blocks instead of main. Stop at the first failure. |
| `am ir file.am` | Print typed JSON, including for library sources. |
| `am rebuild compiler/compiler.am new-amc` | Build and execute two new compiler generations. Write the result only if stages two and three agree. |

Only compile and run trusted code. Rebuilding executes the compiler you supply. The internal `--link` command accepts raw machine code from the seed build. Treat object streams, the runtime pair and the SDK as executable inputs.

## Building the SDK from the repository

From the repository root, use a new directory. The initial build uses a C++17 compiler with static libstdc++ and libc, GNU binutils, common Linux shell utilities and the bundled Node compiler. With a compatible native compiler, set AMLANG_SEED to its amc path to skip Node too. The Rust seed remains available for independent recovery of the Node compiler.

```sh
./am standalone ./sdk
tests/native.sh ./sdk
./sdk/am run examples/hello.am Jason
AMLANG_SEED="$PWD/sdk/amc" ./am standalone ./second-sdk
cmp ./sdk/amc ./second-sdk/amc
```

The test harness drives the SDK with an empty environment and a nonexistent PATH. It tests self-compilation in a directory containing only AMLang sources and SDK components, changes compiler behavior, verifies diagnostics, and checks representative native programs and failures. When Node is available it also compares the compiler's own typed IR and JavaScript output byte for byte. The convergence check assumes a fixed runtime and linker. Different toolchains and host libraries may change the runtime bytes.

## Standard library checks

The [API guide](../std/README.md) covers the 18 public modules and their limits. A new SDK includes the entire `std` directory. Keep it matched to the compiler and runtime. The optional HTTP adapter uses curl only when invoked. The native CLI examples, compiler and its tests need no network.

From a repository checkout, `AMLANG_SDK=./sdk node --test tests/stdlib.test.cjs` runs the same fixture suite against the Linux SDK with no usable PATH in compiled programs. The harness itself uses Node. The standalone `am test tests/standard.am` runs directly on the SDK without Node.

## What is self-hosted

The front end in [compiler.am](../compiler/compiler.am) parses and checks the same source files as the existing Node path. [X64Expressions.am](../compiler/backend/x64/X64Expressions.am), [X64Statements.am](../compiler/backend/x64/X64Statements.am) and [X64Functions.am](../compiler/backend/x64/X64Functions.am) generate AMD64 instructions for calls, branches, loops, short-circuiting and returns. The System V calling convention carries arguments to runtime primitives. A separate value stack and local frames hold AMLang values. The original algorithm runs in checked mode, followed by the first eligible variant. A disagreement fails the program.

The AM64-1 object format contains hex instruction bytes, named labels, 32-bit immediates, relative relocations and literal data. [link.hpp](../runtime/linux/link.hpp) resolves references and fills the reserved executable section of the matched runtime image at build time. [driver.cpp](../runtime/linux/driver.cpp) runs the companion compiler and handles output and process management. [runtime.cpp](../runtime/linux/runtime.cpp) and [value.hpp](../runtime/linux/value.hpp) implement checked values, arrays, records, strings and host operations. These support components are compiled from C++ when creating the SDK. Rebuilding amc reuses them unchanged.

## Checked integer loops

[IntegerLoops.am](../compiler/analysis/IntegerLoops.am) recognizes a bounded subset of `while` loops on `int` and `uint` locals. Eligible expressions use comparisons, small unsigned literal words, negation, addition, subtraction, multiplication and remainder. The loop may have local declarations and conditional assignments. The compiler keeps calls, dynamic values, array operations, field access, nested loops and early returns on the ordinary runtime path. It limits the optimized body to 64 operand nodes and 16 named slots.

[X64Integers.am](../compiler/backend/x64/X64Integers.am) copies inputs into private stack slots and emits AMD64 arithmetic directly. Two internal runtime functions convert between boxed values and signed 64-bit machine integers at the boundary. They introduce no library API. Every intermediate must fit AMLang's exact integer range. The emitter checks multiplication overflow before the range check, guards division by zero before using the remainder instruction, and preserves unsigned checks.

A normal exit commits updated locals. On overflow, a negative unsigned result, remainder by zero or a case involving negative zero, the machine code discards its scratch space and replays the ordinary loop from its original state. The old path reports the original error or preserves signed zero. An exceptional loop can pay for both executions. Replay is valid only while no observable effect can escape the speculative region. Extend [the native tests](../tests/native.sh) and [integer cases](../tests/integer-loops.am) before relaxing those rules.

Rebuild the compiler and runtime together. The two conversion symbols require a matching SDK. Run `node benchmarks/arithmetic.cjs ./sdk` after `./am standalone ./sdk`. The [benchmark notes](../benchmarks/README.md) explain comparison with an earlier SDK.

## Preview limits

- Linux x86-64 only. The runtime is static, uses fixed addresses and reserves 1 MiB for code and constants. Oversized programs fail at link time. Each executable includes the runtime.
- Dynamic values, reference counting and calls to runtime helpers cost time and memory. Cyclic objects can retain memory. The arithmetic and collection paths have runtime checks. This backend has no borrow checker, sandbox or claim of Rust-equivalent safety.
- This preview covers compiler self-hosting and the tested examples. It can differ from Node on list formatting, Unicode edge cases, floating-point formatting, diagnostics and failure order. The native check command omits the separate Node constant analyzer. There is a recursion limit of 8,192 frames.
- The native CLI omits library packaging, Python, Wasm, compete, tune and finite-domain verification. Keep using the original driver for those. Search indexing and the published timings cover the previous Node and Rust paths. Benchmark the new backend separately.

Next, profile self-compilation and a simulation update loop with indexed reads. Compare the ordinary path against any specialization, preserving every intermediate arithmetic and bounds failure.
