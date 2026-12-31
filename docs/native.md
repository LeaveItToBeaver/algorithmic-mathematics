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

The release prints `6100b70d14f4da6c807368cb5cb6798adc52c6b7` for `REVISION`. For a development snapshot, download the Linux artifact from a successful push to `main`. CI keeps those artifacts for 30 days. Unzip that build, start at the tarball check above and compare `REVISION` with the selected run's commit.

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

The [API guide](../std/README.md) covers the public modules and their limits. A new SDK includes the entire `std` directory. Keep it matched to the compiler and runtime. The optional HTTP adapter uses curl only when invoked. The native CLI examples, compiler and its tests need no network.

From a repository checkout, `AMLANG_SDK=./sdk node --test tests/stdlib.test.cjs` runs the same fixture suite against the Linux SDK with no usable PATH in compiled programs. The harness itself uses Node. The standalone `am test tests/standard.am` runs directly on the SDK without Node.

## What is self-hosted

The SDK supports [bounded integers, `f32`, `char`, enums, structs, tuples, lists, function values, generic functions and `Option<T>`](compiler.md#types-and-safety-boundaries). Eligible loops and helper calls keep bounded integers in machine words. A narrowing conversion extends the low bits back to the original width and compares the result with the input. A mismatch resumes at the checked statement before the write. Binary32 assignments round through a single-precision register and widen back to binary64. A nonfinite result also resumes before the write. The width in a type name specifies the allowed values. It does not set the size of an array element or field in memory.

An enum without data is the position of its variant as an integer, inside native regions and outside. The compiler puts in the names where a program shows one. Arrays of such enums and of bounded integers use one 64-bit word per element, including the existing signed-zero representation for integers. An enum with data is a record with a tag, on the checked path. See [type costs](../benchmarks/README.md#native-type-costs).

A string `for` loop reads a code point at a time. A native read of a high surrogate resumes at the checked read before the loop body runs. The checked iterator consumes an additional UTF-16 unit only for a valid pair. Direct indexing still reads a single unit. A lone surrogate fails conversion to `char`.

An `i64` or `u64` has a dedicated 64-bit payload. Checks use wider intermediate integers for arithmetic, including the signed minimum divided by −1. Multiplication checks even the case where a product exceeds a signed 128-bit temporary. Structs and tuples are separate values for each field. Generic instances are ordinary functions in the generated executable.

The front end in [compiler.am](../compiler/compiler.am) parses and checks the same source files as the existing Node path. [X64Expressions.am](../compiler/backend/x64/X64Expressions.am), [X64Statements.am](../compiler/backend/x64/X64Statements.am) and [X64Functions.am](../compiler/backend/x64/X64Functions.am) generate AMD64 instructions for calls, branches, loops, short-circuiting and returns. The System V calling convention carries arguments to runtime primitives. A separate value stack and local frames hold AMLang values. The original algorithm runs in checked mode, followed by the first eligible variant. Results compare by value, and typed arrays element by element at any depth. A disagreement fails the program.

The AM64-1 object format contains hex instruction bytes, named labels, 32-bit immediates, 64-bit integers and binary64 words, relative relocations and literal data. [link.hpp](../runtime/linux/link.hpp) resolves references at build time. [code.ld](../runtime/linux/code.ld) places a one-byte marker in its own final executable segment. [image.hpp](../runtime/linux/image.hpp) verifies the ELF layout and moves that segment’s file contents past the metadata, keeping its address and read/execute permissions. Its length is the exact size of the generated instructions and constants. [driver.cpp](../runtime/linux/driver.cpp) runs the companion compiler and handles output and process management. [runtime.cpp](../runtime/linux/runtime.cpp) and [value.hpp](../runtime/linux/value.hpp) implement checked values, arrays, records, strings and host operations. These support components are compiled from C++ when creating the SDK. Rebuilding amc reuses them unchanged.

## Checked integer loops

[IntegerLoops.am](../compiler/analysis/IntegerLoops.am) and [NativeExpressions.am](../compiler/analysis/NativeExpressions.am) decide which `while` loops, and which `for ... of` loops over text, integer arrays or tag-only enum arrays, run on unboxed values. A loop and the `while` loops nested inside it form one native region.

| Native | Notes |
| --- | --- |
| `int`, `uint`, `number` and `boolean` variables | Read-only fields of a record variable count too, such as `b.vx[i]` or `b.width`. The region reads them once on entry. |
| Writes to `int`, `uint`, `number` and `boolean` fields, `b.x += b.vx` | Two variables can name one record, so a region that writes a field reads and writes scalar fields in memory each time. |
| `s[i]`, `len(s)`, `for (const c of s)`, `contains(s, c)`, and comparisons of a character with a character or a literal | A string is read where it lies, and one character is held as a number. See [Strings](#strings). |
| `+ - * / %`, comparisons, `&&`, `||`, `!`, `abs`, `min`, `max`, `floor`, `half`, `sqrt` | Conditions short-circuit as on the ordinary path. `^` stays checked. |
| `len`, indexing and writes on `IntBuffer` and integer arrays, `Arrays.swap`, `Arrays.appendInt`, `assert` | An append renews the region's own view. See [Indexed storage](#indexed-storage-and-recovery). |
| `List<number>`, `List<boolean>` and lists of plain enums, with `push`, and structs in variables, fields and lists | [Lowering](compiler.md#where-to-make-changes) has already taken structs apart, so a region sees one list or variable per field. `pop` has a rare branch, for an empty list. |
| `s += c`, `s = s + a + b`, `s = ""`, `Arrays.appendString` | Pieces can be characters, literals, other strings, slices and `text` of a scalar. See [Building strings](#building-strings). |
| Calls to [native functions](#native-functions) | Small bodies are inlined. |

A statement inside an `if` or `else` branch may be anything. When it has no native form, such as `print` or `join`, native code leaves the region at that statement, the ordinary code runs it, and a later iteration enters the region again. `return` works the same way. The same statement outside a branch would run on every iteration, so it keeps the loop on the ordinary path. The limits per region are 4,096 operand nodes, and 400 words for variables and views. A function has 75.

[X64Integers.am](../compiler/backend/x64/X64Integers.am) checks intermediate results against the safe-integer range, including multiplication overflow, invalid remainder and unsigned underflow. Native integers have no negative zero. An operation that would produce one leaves the statement to the ordinary path, unless the sign cannot be observed, as in `x % 2 == 0`. A quotient bound to an integer uses integer division and must be exact. [X64Reals.am](../compiler/backend/x64/X64Reals.am) matches the runtime's binary64 results bit for bit, including NaN, infinities and the sign of zero. [X64Registers.am](../compiler/backend/x64/X64Registers.am) gives registers to the most used names, counting a use in a nested loop eight times.

### Native functions

[NativeFunctions.am](../compiler/analysis/NativeFunctions.am) finds functions that need no boxed values: parameters are scalars, strings, `IntBuffer` or integer arrays, the result is a scalar, and every statement has a native form. The fields of a returned struct after the first go through `rt_slots`, which the caller reads at once. Each also keeps its ordinary checked code, which untyped and boxed callers can still reach. Recursion works, including between functions.

- **Without effects.** When a check fails, the function sets the carry flag and returns. Its native callers do the same, up to checked code, which runs the ordinary function from the start and reports the failure or finds the answer.
- **Writing to a buffer.** Such a function cannot start over. It moves its variables into a runtime frame, continues in its own checked code at the statement that failed and returns that result to its native caller. A call to one must be a whole statement or the whole value of an assignment or `return`, so that nothing after it can fail and repeat it. It cannot have an `ensures` clause.
- **With a record parameter.** There is no native form for a record. If a function only reads fields that never change, [Records.am](../compiler/lowering/Records.am) makes a version of it that takes those fields instead, and calls use that one. A leaf helper may also read a writable scalar this way if no record write or effectful call can change it. The caller must also be able to evaluate the arguments without moving the read past a write. For example, a helper can test a count before updating a list element. A call that changes the count while evaluating another argument keeps the ordinary record path. Otherwise, a function whose body is one returned expression or one buffer write replaces the call. `at(grid, x, y)` and `put(grid, x, y, v)` cost what their bodies cost.

- **Returning a character, or taking a character as a string.** A small one, such as `digit(c)`, is inlined.

Functions with untyped parameters, results of other types and algorithms with variants stay checked. The recursion limit of 8,192 calls holds across native and checked frames. Inlined calls do not count toward it.

### Strings

[NativeText.am](../compiler/analysis/NativeText.am) finds the string variables of a loop that only ever hold one character, or the empty string, and keeps each as a UTF-16 unit in a register. Other strings are viewed: `rt_view_text` supplies the address and length on entry, and indexing checks the length. [X64Text.am](../compiler/backend/x64/X64Text.am) turns `contains(" \t\n", c)` into comparisons.

Equality and inequality of two whole views compare their lengths and then all UTF-16 units. This also covers empty views. Ordering two whole strings, `slice` outside a string being built and reading an `Array<string>` stay checked.

#### Building strings

A string is immutable, but nobody can tell when one grows that only its own variable refers to. `growing` in [runtime.cpp](../runtime/linux/runtime.cpp) appends in place in that case, and copies the text first when a variable, field, list or pending operand shares it. So `s += c` takes constant time on average, in checked code as well as native code. Writing the new text at the front, as in `s = c + s`, still copies all of it, and so does `p.s += c` on a record field.

In a region, a string variable that is appended to, or assigned something longer than a character, stays in the runtime frame. The statement first evaluates every index and number that can fail and keeps them on the machine stack. Then it boxes the pieces and commits them with one call, `rt_build`, or `rt_append_unit` for a single character. Both return the new address and length, which renew the region's view, so a loop can read the string that it builds: `while (len(pad) < n) { pad += " "; }`. A native function cannot build a string.

### Indexed storage and recovery

Linux stores `IntBuffer`, `Array<int>` and `Array<uint>` elements as eight-byte words. The otherwise unused minimum signed 64-bit value encodes negative zero. An immutable snapshot owns its copy. Aliases of a mutable buffer share storage. [X64Buffers.am](../compiler/backend/x64/X64Buffers.am) requests the words, their count and the address of the collection from the private `rt_view_i64` runtime operation. Only an IntBuffer can receive writes. The owning frame stays live, and nothing can resize a viewed buffer while native code uses those addresses. Every access checks its index against the count before dereferencing.

Each statement in a region commits its effect last. A store or an append is the statement's final instruction and an assignment its final write, so a failed check leaves memory and variables as the statement found them. Every statement has a stub that records its position in the ordinary code: the start of the statement, or the header of a nested loop for its condition. A failed check jumps to that stub. One shared exit boxes the outer variables the region writes and the variables it declares into the runtime frame, then resumes the ordinary code at that position. The ordinary code repeats the statement, reports any failure in its own order and finishes the iteration. The loop then enters its region again. A loop that keeps leaving waits for up to three checked iterations in between, so that it costs little more than a checked loop. Declared variables start at zero in the region so that this exit never boxes an undefined value. Earlier iterations, repeated writes through aliases and the sign of zero are preserved, and recovery needs no log.

A swap computes both checked addresses, then exchanges the two words without inspecting them, so negative zero moves intact and a failed index leaves both elements in place. `rt_append_word` and `rt_cut_words` change the length of a list and can move its storage. They get the address of the region's view and renew it. Other views would keep the old address, so before such a region starts, `rt_alias_i64` compares each list that it resizes with every other view of the same type, including views through fields such as `p.xs`. If two names share a list, the whole loop runs on the ordinary path. The calls do not preserve `r8` and `r9`, so the region reloads the range bounds after each one.

### Which loops are native

`am loops source.am` lists `while` and `for` loops in the requested file and its non-standard imports, including variant bodies, with the path and position, then either `native integer loop` or `checked loop:` followed by the first reason it did not qualify, such as `calls print`, `uses a string value` or `calls label, which calls text`. A native loop with a branch on the ordinary path ends with `, except a branch that` and the reason. A loop nested in a native loop is reported separately, as the region its own ordinary code enters. Both outcomes compute the same results. Both drivers print the same selection report. Verify correctness separately. Look for the reason on a hot inner loop.

Run [the buffer tests](../tests/buffer-loops.am), [the region tests](../tests/native-regions.am) and [the function tests](../tests/native-functions.am) on both backends and [the selection checks](../tests/native.sh) on a freshly built SDK. Rebuild the compiler and runtime together. The [benchmark notes](../benchmarks/README.md#fixed-step-motion) cover the scalar control and before/after SDKs. [The town benchmark](../benchmarks/README.md#town-week) checks loops written with conditional writes and `&&`.

### Going on after a failure

A failed check ends a program. Only [`attempt`](adaptive.md#inspect-an-algorithm) goes on, with the one host primitive that this needed: nothing in AMLang can catch a failure. Everything else about it, such as counting steps, is AMLang made by [Methods.am](../compiler/lowering/Methods.am).

[attempt.hpp](../runtime/linux/attempt.hpp) saves the machine registers and the heights of the runtime stacks before the call. `fail` then unwinds the C++ frames of the runtime, which releases what they hold, jumps back and cuts the stacks to those heights. This is safe because an algorithm has no effects: it cannot have changed anything that the program still sees. For the same reason ordinary functions have no `attempt`. 100,000 failing calls in a row left the memory use at 12 MB and took about a microsecond each. Running out of memory is not caught.

### Fuzzing both backends

```sh
python3 tests/fuzz-regions.py ./sdk/am 0 100 /tmp/fuzz
```

[The fuzzer](../tests/fuzz-regions.py) writes 25 random programs per seed, with helpers of each shape above, values around the integer limits, NaN, negative zero, aliased buffers and records, strings that are read, shared and built, field writes, rare branches, and lists of numbers and structs that are changed, resized and shared. Node and the SDK must print the same state and exit with the same status. A mistake in the lowering pass would give both the same wrong answer, so Node also runs each program with its struct written as an immutable record, which is never taken apart. That must print the same too. It keeps the sources of a seed that fails and exits with status 1. Run it after changing the analysis, the emitter or the runtime. Plant a bug first if you change the generator, and check that it is found.

[A second fuzzer](../tests/fuzz-methods.py), with the same arguments, writes random algorithms with variants and asks [std.Algorithms](../std/Algorithms.am) for each method. The program itself checks that `attempt` gives the answer of `run`, that the least number of steps that is enough is really the least, and that a twin written as ordinary functions counts the same. Both targets must print the same, and failures are repeated without `attempt` in a process of their own. Run it after changing [Methods.am](../compiler/lowering/Methods.am) or the lowering of loops and calls.

The first fuzzer covers code with known types. [operators.am](../tests/operators.am) applies every operator to pairs of awkward values whose types are only known at run time, and tests/native.sh compares the two targets. Fractional powers are left out, because V8 and the C library can differ in the last digit.

## Preview limits

- Linux x86-64 only. The runtime is static and uses fixed addresses. Code and constants can exceed 1 MiB. An individual relative reference must fit a signed 32-bit displacement. Rebuild the SDK as a unit to pick up the matched driver, runtime and map. Each executable includes the runtime.
- Dynamic values, reference counting and calls to runtime helpers cost time and memory. List pushes and record writes check for back-references to avoid retaining cyclic AMLang graphs. The arithmetic and collection paths have runtime checks. This backend has no borrow checker, sandbox or claim of Rust-equivalent safety.
- This preview covers compiler self-hosting and the tested examples. It can differ from Node on list formatting, Unicode edge cases, floating-point formatting, diagnostics and failure order. The native check command omits the separate Node constant analyzer. There is a recursion limit of 8,192 frames.
- The native CLI omits library packaging, Python, Wasm, compete, tune and finite-domain verification. Keep using the original driver for those. Search indexing and the published timings cover the previous Node and Rust paths. Benchmark the new backend separately.

The current simulation measures independent wall bounces. `Spatial.nearbyPairs` and `Spatial.nearbyFlat` add a grid for nearby-body queries, checked against all pairs on every call. This backend always runs checked dispatch, so each call also pays for all pairs. Both implementations run as native regions, and so does the contact loop in [Collisions.am](../examples/arena/Collisions.am), which reads the flat pairs and the body fields and swaps velocities. [The collision tick profile](../benchmarks/README.md#collision-tick) measures the query and the contact resolution that follows it.
