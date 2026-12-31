# AMLang changelog

## Unreleased

Current development version **[0.4.0-dev](VERSION)**

The [0.2 and 0.3 milestones](HANDOFF.md#active-milestone) are implemented on `main`. The current published preview is still v0.1.0.

### Runtime rules and larger Linux programs

- [Rules](docs/adaptive.md#build-a-rule-at-run-time) builds typed integer expressions and guards and compiles them to bounded methods. [inquiry.am](examples/inquiry.am) generates candidate formulas, revises its question score and replays the earlier version.
- `Algorithms.pin` and `Algorithms.revise` keep named versions of a selected method.
- The Linux linker sizes the executable segment to fit instructions and constants above 1 MiB. Rebuild the SDK to update the driver and runtime together.
- Native loops now handle equality of whole string views and more record helpers that read writable scalar fields.

### Algorithms as values

- [`Algorithms.inspect(f)`](docs/adaptive.md#judge-methods-inside-a-program) gives a program the name of an algorithm, its reference and its variants. Each method can say whether it accepts an input and run alone.
- `attempt` runs a method and returns a `Result`. A failed check, a refused input and a method that takes more than a given number of steps are results instead of the end of the program. Both targets count the same steps.
- [std.Trial](std/README.md#algorithms-and-trials) compares the answers of methods with a reference, or scores them with a function of the caller. It reports correct, wrong, failed and refused inputs and time separately, and never ranks a method that was wrong.
- `Array<(int) => int>` holds functions that only use data.
- [common.am](examples/common.am) tries five methods and chooses one for each new input. It reports what that cost.

### Unicode iteration, native types and record collections

- Fixed Linux string loops that split supplementary Unicode characters in half. Indexing, slicing and `len` still count UTF-16 units.
- Eligible x86-64 loops and helper functions keep bounded integers, `f32` and tag-only enums in registers. Narrowing checks and binary32 rounding run at the write. Integer and tag-only enum arrays use packed words. [Compare eight checked workloads](benchmarks/README.md#native-type-costs).
- [Data records](docs/compiler.md#data-in-arrays) work in arrays, tuples, `Option`, `Result` and generic calls. Generic records support inferred and explicit type arguments. Enums support typed payloads and exhaustive bindings. `R` can name a type parameter or a record. The loop report describes payload matches using source names.
- `abs`, `min` and `max` accept exact signed and unsigned 64-bit values. The absolute value of the signed minimum fails its range check.
- [Arrays and Slices](std/README.md#buffer-transfers-and-slices) support handing off mutable storage and retaining read-only windows. The two private snapshot operations now take a transfer flag. Rebuild the compiler, runtime and standard library together.
- `./am --version` and `./am version` read the development version on Node. The Linux driver embeds it at build time. Package checks compare the executable, SDK and source version.

### Replay data and exact arithmetic

- Declare payload-free enums with `enum Action { Left, Right }` and match each member once. Immutable tuples support literal indexes, structural equality and `const` or `let` destructuring.
- Ordinary functions can declare type parameters. The compiler infers types or accepts explicit arguments, checks the generic body and reuses concrete implementations across calls and module aliases. `Arrays.at`, `Arrays.first` and `Arrays.last` return `Option<T>`.
- `i64` and `u64` provide exact, checked arithmetic on Node and standalone Linux. Wide division truncates toward zero. Wide results cross the Node library boundary as `bigint` and JSON boundaries as decimal strings. `enum`, `i64` and `u64` are reserved in their respective positions.
- [Replay](examples/replay.am) uses all four features. `compete` and `verify` accept exact 64-bit decimal inputs and preserve them in counterexamples.

### Types for game and math code

- Node and the standalone Linux SDK support checked `i8`, `u8`, `i16`, `u16`, `i32` and `u32`, finite `f32`, single-scalar `char` and the aliases `byte`, `bool` and `f64`. These names are now reserved. Integer arithmetic on widths up to 32 bits widens to checked `int` before narrowing on assignment.
- `Option<T>` lets ordinary functions return `Some(value)` or `None`. Callers match both cases or forward the same type. Node libraries return the payload or `null`.
- Adaptive algorithms accept bounded integer inputs, integer arrays and bounded results. [Palette](examples/palette.am) compares two ways to map a byte to a brightness level.
- [Geometry and Color](std/README.md#geometry-and-color) provide `Vec2`, `Vec3`, `Rect` and `Rgba` with vector arithmetic, point tests and 32-bit color packing.

### One language from two branches

`main` and `feature/language-core` had each added enums, generic functions and `Option`. The merged language has one of each and keeps what either could do.

- Tuples are values like [structs](docs/compiler.md#structs). An item of a `let` tuple can be assigned, `ensures` can speak about a returned struct or tuple, and native loops can use both.
- Enum data can have names, `Circle(r: number)`, or only types, `Move(f32, f32)`. `match` accepts `Some` as well as `Event.Move`, and works as an expression.
- `Array<T>` holds structs, tuples, enums and data records. A `List<T>` is copied where an `Array<T>` is expected.
- Sized numbers and 64-bit integers work in structs, lists, enums, `HashMap` keys and constants.
- A JavaScript library can take and return structs, enums with data and `Option`.
- Values whose type only the compiler knows, such as enums, structs and lists, can no longer lose it. Putting one into an untyped parameter, field or `Array` is a compile error that names the place.
- The body of a generic function is checked for the types it is used with. `Some(x)` and `None` need no `Option.` in front.

### Toward a game engine (0.4)

- [The roadmap](docs/ROADMAP.md) lists everything a game engine needs. All of it is to be written in AMLang, down to the kernel.
- `break`, `continue`, counting loops, bare blocks and `test ? yes : no`. All of them run in native loops on Linux.
- `&`, `|`, `xor`, `~`, `<<` and `>>` on every `int`. A shift that leaves the range fails instead of wrapping.
- Hexadecimal and binary literals, `1_000_000`, `1e-3` and text with values in it, `` `score ${n}` ``.
- Constants outside functions, which modules can export.
- `import game.world.Map` finds modules in folders.
- [Enums](docs/compiler.md#enums-and-match) with and without data. `match` works on enums and scalars, as a statement or an expression, and must cover every case. A plain enum is an integer in native loops.
- [Generic](docs/compiler.md#generic-functions-and-types) functions, records and enums, compiled once per set of types, and an `Option<T>` in every program.
- [Functions as values](docs/compiler.md#functions-as-values): function types, `x => x + k`, functions in fields and constants, and `value.name(args)` for ordinary functions.
- [Structs](docs/compiler.md#structs): values with named fields, copied like numbers. They cost nothing over separate variables, and loops that use them run natively.
- [`List<T>`](docs/compiler.md#lists): typed lists of anything that can grow and change. Numbers, booleans and the fields of structs are packed, and native loops read, write and append to them. An `IntBuffer` is a `List<int>`.
- `operator +(a: Vec2, b: Vec2): Vec2 { ... }` for `+ - * / %` on declared types.
- Assignments to longer paths, such as `bodies[i].at.x += 1`.
- `print`, `text` and `encode` show structs, enums, records and lists.
- [Default values and named arguments](docs/compiler.md#default-values-names-and-patterns), as in `spawn("bat", count: 3)`, and patterns such as `const Vec2(x, y) = player.at`.
- [Lists, tables and queues](std/README.md#lists-tables-and-queues) for any type: `std.Lists`, `HashMap`, `HashSet`, `Queue`, `Heap`, `Pool` with handles, and `Grid`.
- [Vectors and geometry](std/README.md#vectors-and-geometry): `std.Vec2`, `Vec3`, `Vec4`, `Quat`, `Mat4` and `Rect`.
- `==` compares enums with data. A list literal of structs, records, enums or functions has the type `List<T>` without an annotation. Such a list no longer fits a parameter of type `Array`. Write `List<Item>` there.
- Functions that take a record and only read its fixed fields run natively on Linux.
- A failed contract names the function as in the source, such as `Queue.take`.
- A `Result` can carry records, enums and functions. Modules can export any record or enum to each other. The stricter rules now apply only to what a JavaScript library exports.
- Creating a record takes less time on both targets.
- [`Bytes`](std/README.md#bytes-and-files): memory with checked reads and writes of 1 to 8 bytes, integers and floats, in native loops on Linux. `std.Fs` reads and writes whole files as bytes, renames, removes and makes folders.
- `std.System` makes Linux system calls, with files, sockets and polling on top of one host primitive.
- `"\u{1F600}"` writes a character by its number. A function can end in `while (true)`.
- [`std.Math`](std/README.md#mathematics) has the elementary functions, written in AMLang, with the same bits on every backend. `std.Bits` has 32-bit wrapping arithmetic, bit counts and hashes.

### Safer libraries (0.2)

- Ordinary functions can return `Result<T, E>` using `Ok` and `Err`. Callers must match both outcomes or forward the same type. Numbers, Fs and Ranking have tagged interfaces alongside the earlier record APIs. Node receives a frozen object containing only the active payload.
- `Fs.readChunk` reads bounded UTF-8 file windows. `Csv.feed` handles logical records across windows. The rollup file path now uses both. `Cli.write` reports short writes on closed pipes.
- Mutable lists and records reject writes that would create a cycle. Snapshot, alias, hostile input and leaderboard tests cover the library boundary. The statement form `match` now has special syntax.

### Checked execution (0.3)

- Call-free x86-64 regions cache two integer variables in registers. Simple right operands avoid stack spills, integer absolute values avoid sign branches and packed comparisons preserve signed-zero equality. The spatial reference checks the full y span before skipping distant pairs on x.
- `Ranking.snapshot` supports repeated host queries. Stable insertion and heap selection stay in checked native loops. `benchmarks/feeds.cjs` verifies every answer and reports validation cost, selection time and peak memory on Node and Linux.

### Performance

- `&`, `|` and `xor` beyond 32 bits no longer go through BigInt on Node. Hashing takes about half as long.
- Compound buffer writes such as `b[i] += x` no longer create a function on Node. The town week takes another 20 to 26% less time and is within about 10% of the handwritten model. See [the measurements](benchmarks/README.md#town-week).
- Node checks a buffer index inside a loop with one comparison instead of three. Failures and their messages are unchanged. On an AMD Ryzen 5 7600X the nearby-pairs queries take 4 to 62% less time, contact resolution in crowded scenes 12 to 33% less, the town week 27 to 39% less and selecting 50 from a retained snapshot 5 to 27% less. See [the measurements](benchmarks/README.md#buffer-indices-on-node).
- Appending to a string on Linux no longer copies it. `s += c` grows the text in place unless something else refers to it, on the checked path too. Native loops [build strings](docs/native.md#building-strings) from characters, literals, slices and `text(x)`, read the string they are building and call `Arrays.appendString`. Escaping 80,000 characters went from 192 ms to 0.6 ms. See [the measurements](benchmarks/README.md#building-strings).
- Native loops and functions on Linux x86-64 read strings: `s[i]`, `len(s)`, `for` over a string, `contains(s, c)` and comparisons of characters. A [tokenizer kernel](benchmarks/README.md#strings-and-record-fields) went from 196 ms to 0.8 ms.
- Loops that write scalar record fields run natively on Linux, and Node writes a field of known type directly. A million steps of a falling body went from 623 ms to 4.9 ms on Linux and from 262 ms to 17 ms on Node.
- Node freezes typed snapshots when they leave a library instead of when they are made. Selecting from a retained snapshot takes about 35 to 80% less time.
- Functions no longer keep a loop on the boxed path. On Linux x86-64, a function with scalar or integer-collection parameters and a scalar result, or one that writes to a buffer, [compiles to native code](docs/native.md#native-functions), and a small body is inlined, including one that takes a record. `number` and `boolean` values, `return` and rare branches that print or build strings no longer disqualify a loop either. After a failed check a loop returns to native code instead of finishing on the boxed path. Results are compared with Node by a [differential fuzzer](docs/native.md#fuzzing-both-backends). See [the measurements](benchmarks/README.md#calls-records-and-numbers).
- The boxed path decides common operators, conversions and field reads without string comparisons or temporary copies. Call-heavy checked code takes about half as long and the native compiler about a quarter less.
- Integer remainders and exact quotients use shifts for powers of two and 32-bit division for small operands.

### Fixed

- On Linux, `&` of two negative integers could give −9007199254740992, which is not a valid `int`, when the types were only known at run time. It now fails as on Node.
- On Linux, arithmetic between an integer and an infinity failed when the types were only known at run time, and `1 ^ NaN` and `1 ^ Infinity` were 1. Both now match Node.
- `min` and `max` on Linux returned the other operand for NaN and ignored the sign of zero. They now match Node.
- Linux wrote out every digit of numbers from 2^53 to 10^21, such as 1152921504606846976 where Node prints 1152921504606847000.
- Linux printed `1e-08` where Node prints `1e-8`, and Node printed `-0` where Linux prints `0`.
- On Node, a variant that throws is named together with its input.

### Earlier performance work

- `examples/arena/profile.am` and `node benchmarks/collide.cjs` time each collision tick by phase (motion, checked query, contact resolution) for 128 to 1,024 bodies in crowded and sparse scenes. Every configuration must match an independent all-pairs replay after every tick. CI publishes the table as a job annotation.
- Node marks typed snapshots and buffer handles with private class fields instead of a `WeakMap`, reads record fields directly and builds `Arrays.chunks` rows without revalidating them. On the CI runner (AMD EPYC 9V45, Node 22) a checked 1,024-body crowded tick fell from 17.5 ms to 5.3 ms at the median and from 24.2 ms to 5.7 ms at p95. Library callers still cannot pass forged snapshots or buffer handles.
- Linux x86-64 native loops became native regions. A loop with nested `while` loops, `Arrays.appendInt` calls, exact integer quotients and declarations inside `if` statements now runs as native code. A failed check resumes the checked code at the statement that failed, so no undo log is needed. `am loops` reports the new reasons, such as `appends to x while reading it`. Both spatial implementations, `Arrays.filled`, `Arrays.range` and `Arrays.reversed` now run natively.
- Native regions also read record fields such as `b.vx[i]` and `b.width`, compare and bind `abs` results, and inline `Arrays.swap`. The collision contact loop now runs natively. With the contact rewrite below, a checked 1,024-body crowded tick under Rosetta 2 on an Apple M1 fell from 26 ms to 5.1 ms at the median, with contact resolution going from 17 ms to 0.17 ms. Pair counts, exchanges and final state were identical. CI reports the same tick on Linux hardware.
- Contact resolution reads flat pairs from `Spatial.nearbyFlat` instead of a snapshot per pair. On Node 22 on the same M1, the checked 1,024-body crowded tick fell from 7.4 ms to 6.3 ms at the median, and sparse scenes stayed within run-to-run variation.

### Language

- Algorithms, variant guards and contracts can call other algorithms, including later declarations, imported algorithms and recursion. A called algorithm follows the same rules, so the caller stays repeatable, and one with variants runs its own checked dispatch. Calls to ordinary functions are still rejected. `Spatial` needed this to share one pair of implementations between two result shapes.
- Indexed writes accept a read-only `IntBuffer` field of a variable, as in `bodies.vx[i] = 0` or `run.lights[id] += 1`. A `let` field or a longer path still needs a local binding first, because a call in the statement could replace it.

### Standard library

- `Arrays.swap(b, i, j)` exchanges two elements after checking both indices.
- `Spatial.nearbyFlat(xs, ys, radius)` returns the pairs of `nearbyPairs` in the same order as one `Array<int>` of alternating indices. Both are checked algorithms over the same all-pairs reference and grid.

## [v0.1.0](https://github.com/LeaveItToBeaver/algorithmic-mathematics/releases/tag/v0.1.0) · Developer Preview · 2026-12-21

AMLang's first public release compiles programs for Node and Linux x86-64. The [standalone SDK](https://github.com/LeaveItToBeaver/algorithmic-mathematics/releases/download/v0.1.0/amlang-linux-x86_64-0_1.zip) can rebuild the compiler from the included AMLang sources.

### Language and tools

- Modules, typed records and arrays, checked integer operations, contracts and a strict checking mode.
- Adaptive algorithms with a reference implementation and guarded variants. Checked dispatch compares results by default. `compete` and `verify` help find and reduce disagreements.
- Native integer and buffer loops, with `am loops` explaining which loops qualify and where the compiler falls back to the general implementation.

### Libraries and examples

- [19 standard modules](https://github.com/LeaveItToBeaver/algorithmic-mathematics/blob/v0.1.0/std/README.md) covering CLI input, files, collections, CSV, JSON, ranking and spatial queries.
- Tools for reviewing Git changes, totaling CSV expenses and ranking newline-delimited JSON records.
- Lantern Run, a terminal game with replay and undo, plus headless simulations with ordered contacts and a fixed-step scheduler.

### Compatibility

The Node CLI supports Node 22 and 24. The native SDK targets Linux x86-64 and includes a precompiled C++ driver, linker and runtime. The Rust, Python and WebAssembly targets support smaller subsets. APIs can change during the preview. Run trusted code only.

[Release source](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/v0.1.0) · [Build and tests for 6100b70](https://github.com/LeaveItToBeaver/algorithmic-mathematics/actions/runs/50820984032) · [SDK installation](docs/native.md#using-a-prebuilt-sdk)
