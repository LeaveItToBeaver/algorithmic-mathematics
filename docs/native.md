# Native AMLang on Linux x86-64

The SDK runs the AMLang compiler as a native executable. It builds standalone ELF programs and can rebuild the compiler from its AMLang sources. A working SDK needs Linux x86-64, a mounted /proc and permission to execute programs in the temporary directory for run, test and rebuild. Compilation needs no external assembler, linker, C++ compiler, Node, Rust, Python or network.

## Using a prebuilt SDK

For the [v0.1.0 Developer Preview](https://github.com/LeaveItToBeaver/algorithmic-mathematics/releases/tag/v0.1.0), download [amlang-linux-x86_64-0_1.zip](https://github.com/LeaveItToBeaver/algorithmic-mathematics/releases/download/v0.1.0/amlang-linux-x86_64-0_1.zip) into an empty directory. This single ZIP contains `SHA256SUMS` and the compressed SDK. The first check below covers the download, the second covers the tarball and the third covers the extracted files.

```sh
echo 'bdfefe703c0af98ce48a021bb34031de95a252e10048b9ecf6fefcecc87dd2cb  amlang-linux-x86_64-0_1.zip' | sha256sum -c -
unzip amlang-linux-x86_64-0_1.zip
sha256sum -c SHA256SUMS
tar -xzf amlang-linux-x86_64.tar.gz
cd amlang-linux-x86_64
sha256sum --quiet -c SHA256SUMS
cat REVISION
./am run examples/arena/lantern.am
```

The release prints `6100b70d14f4da6c807368cb5cb6798adc52c6b7` for `REVISION`. For a development snapshot, download the Linux artifact from a successful compiler branch push. CI keeps those artifacts for 30 days. Unzip that build, start at the tarball check above and compare `REVISION` with the selected run's commit.

The [SDK guide](sdk.md) covers game controls, builds and verification. Keep am, amc, runtime.elf, runtime.map and std/ together. These examples assume you are inside the extracted SDK with the compiler sources and examples included.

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

The [API guide](../std/README.md) covers the 19 public modules and their limits. A new SDK includes the entire `std` directory. Keep it matched to the compiler and runtime. The optional HTTP adapter uses curl only when invoked. The native CLI examples, compiler and its tests need no network.

From a repository checkout, `AMLANG_SDK=./sdk node --test tests/stdlib.test.cjs` runs the same fixture suite against the Linux SDK with no usable PATH in compiled programs. The harness itself uses Node. The standalone `am test tests/standard.am` runs directly on the SDK without Node.

## What is self-hosted

The front end in [compiler.am](../compiler/compiler.am) parses and checks the same source files as the existing Node path. [X64Expressions.am](../compiler/backend/x64/X64Expressions.am), [X64Statements.am](../compiler/backend/x64/X64Statements.am) and [X64Functions.am](../compiler/backend/x64/X64Functions.am) generate AMD64 instructions for calls, branches, loops, short-circuiting and returns. The System V calling convention carries arguments to runtime primitives. A separate value stack and local frames hold AMLang values. The original algorithm runs in checked mode, followed by the first eligible variant. Results compare by value, and typed arrays element by element at any depth. A disagreement fails the program.

The AM64-1 object format contains hex instruction bytes, named labels, 32-bit immediates, relative relocations and literal data. [link.hpp](../runtime/linux/link.hpp) resolves references and fills the reserved executable section of the matched runtime image at build time. [driver.cpp](../runtime/linux/driver.cpp) runs the companion compiler and handles output and process management. [runtime.cpp](../runtime/linux/runtime.cpp) and [value.hpp](../runtime/linux/value.hpp) implement checked values, arrays, records, strings and host operations. These support components are compiled from C++ when creating the SDK. Rebuilding amc reuses them unchanged.

## Checked integer loops

[IntegerLoops.am](../compiler/analysis/IntegerLoops.am) recognizes a bounded subset of `while` loops on `int` and `uint` locals, together with the `while` loops nested inside them. The loop and everything nested in it form one native region. Typed integer `for ... of` loops use the same path after evaluating the iterable once. Supported operations include comparisons, negation, addition, subtraction, multiplication, remainder, `len`, integer snapshot reads, `IntBuffer` indexing, `Arrays.appendInt`, `Arrays.swap` and integer quotients such as `let q: int = (a - a % b) / b`. A buffer or integer can also be a field of a record variable, such as `b.vx[i]` or `b.width`, which the region reads once on entry. `abs` works where its number result meets an integer context: a comparison, as in `abs(dx) >= abs(dy)`, or an integer binding, as in `const m: int = abs(x)`. `total += abs(x)` is number arithmetic and stays on the ordinary path. Loop and `if` conditions can combine comparisons with `&&`, `||` and `!`, which short-circuit exactly as on the ordinary path. Assignments, declarations, buffer stores and appends can sit inside `if` and `else` branches. The limits per region are 1,024 operand nodes, 64 integer variables and eight collection variables. Calls to user functions, rebinding, dynamic values, field writes, nested field paths such as `a.b.c`, nested `for` loops, early exits and tests of boolean variables keep the enclosing loop on the ordinary path. So does appending to a buffer that the region reads or writes by the same name, or appending to a field. A region cannot change a field it reads, since it runs no calls and no field writes.

[X64Integers.am](../compiler/backend/x64/X64Integers.am) checks intermediate results against the safe-integer range, including multiplication overflow, invalid remainder and unsigned underflow. A quotient runs natively only when it is exact. A zero divisor, a remainder or a negative zero result (`0 / -n`) leaves the statement to the ordinary path, which reports the same failure or produces the same value. [X64Regions.am](../compiler/backend/x64/X64Regions.am) allocates stack slots for the region. With no append calls, it caches the first two integer names in r10 and r11 after entry checks, then spills both before boxing on normal completion or fallback. Appending can clobber caller-saved registers, so those regions keep their variables in memory. Simple right operands load directly into rcx. Packed integer result comparison checks words directly while treating both signs of zero as equal.

### Indexed storage and recovery

Linux stores `IntBuffer`, `Array<int>` and `Array<uint>` elements as eight-byte words. The otherwise unused minimum signed 64-bit value encodes negative zero. An immutable snapshot owns its copy. Aliases of a mutable buffer share storage. [X64Buffers.am](../compiler/backend/x64/X64Buffers.am) requests the address and count from the private `rt_view_i64` runtime operation. Only an IntBuffer can receive writes. The owning frame stays live, and nothing can resize a viewed buffer while native code uses those addresses. Every access checks its index against the count before dereferencing.

Each statement in a region commits its effect last. A store or an append is the statement's final instruction and an assignment its final write, so a failed check leaves memory and variables as the statement found them. Every statement has a stub that records its position in the ordinary code: the start of the statement, or the header of a nested loop for its condition. A failed check jumps to that stub. One shared exit boxes the outer variables the region writes and the variables it declares into the runtime frame, then resumes the ordinary code at that position. The ordinary code repeats the statement, reports any failure in its own order and finishes the loop. A later execution of the loop statement, such as the next pass of an enclosing ordinary loop, enters its region again. Declared variables start at zero in the region so that this exit never boxes an undefined value. Earlier iterations, repeated writes through aliases and the sign of zero are preserved, and recovery needs no log.

A swap computes both checked addresses, then exchanges the two words without inspecting them, so negative zero moves intact and a failed index leaves both elements in place. `rt_append_i64` appends a word to a buffer held in the frame. An append can move a buffer's storage, so the analysis rejects appending to a buffer the region views by the same name. Before a region that appends starts, `rt_alias_i64` compares each appended buffer with each viewed `IntBuffer`, including views through fields such as `p.xs`. If two names share a buffer, the whole loop runs on the ordinary path. The call does not preserve `r8` and `r9`, so the region reloads the range bounds after each append.

### Which loops are native

`am loops source.am` lists `while` and `for` loops in the requested file and its non-standard imports, including variant bodies, with the path and position, then either `native integer loop` or `checked loop:` followed by the first reason it did not qualify, such as `calls print`, `appends to x while reading it` or `divides with /, which produces a number rather than an integer`. A loop nested in a native loop is reported separately, as the region its own ordinary code enters. Both outcomes compute the same results. Both drivers print the same selection report. Verify correctness separately. Loops that only call functions are expected to stay checked. Look for the reason on a hot inner loop.

Run [the buffer tests](../tests/buffer-loops.am) and [the region tests](../tests/native-regions.am) on both backends and [the selection checks](../tests/native.sh) on a freshly built SDK. Rebuild the compiler and runtime together. The [benchmark notes](../benchmarks/README.md#fixed-step-motion) cover the scalar control and before/after SDKs. [The town benchmark](../benchmarks/README.md#town-week) checks loops written with conditional writes and `&&`.

## Preview limits

- Linux x86-64 only. The runtime is static, uses fixed addresses and reserves 1 MiB for code and constants. Oversized programs fail at link time. Each executable includes the runtime.
- Dynamic values, reference counting and calls to runtime helpers cost time and memory. List pushes and record writes check for back-references to avoid retaining cyclic AMLang graphs. The arithmetic and collection paths have runtime checks. This backend has no borrow checker, sandbox or claim of Rust-equivalent safety.
- This preview covers compiler self-hosting and the tested examples. It can differ from Node on list formatting, Unicode edge cases, floating-point formatting, diagnostics and failure order. The native check command omits the separate Node constant analyzer. There is a recursion limit of 8,192 frames.
- The native CLI omits library packaging, Python, Wasm, compete, tune and finite-domain verification. Keep using the original driver for those. Search indexing and the published timings cover the previous Node and Rust paths. Benchmark the new backend separately.

The current simulation measures independent wall bounces. `Spatial.nearbyPairs` and `Spatial.nearbyFlat` add a grid for nearby-body queries, checked against all pairs on every call. This backend always runs checked dispatch, so each call also pays for all pairs. Both implementations run as native regions, and so does the contact loop in [Collisions.am](../examples/arena/Collisions.am), which reads the flat pairs and the body fields and swaps velocities. [The collision tick profile](../benchmarks/README.md#collision-tick) measures the query and the contact resolution that follows it.
