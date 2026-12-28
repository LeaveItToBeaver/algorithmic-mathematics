# AMLang compiler

This guide follows `main`. For the released compiler, see the [v0.1.0 guide](https://github.com/LeaveItToBeaver/algorithmic-mathematics/blob/v0.1.0/docs/compiler.md).

Start with ordinary functions, loops and arrays. Add types and contracts where a value has to satisfy a particular rule. The [compiler](../compiler/compiler.am) uses the same syntax as the [examples](../examples).

[Standard library](../std/README.md) · [Adaptive algorithms](adaptive.md) · [Targets and interop](targets.md) · [Language charter](DESIGN.md)

The [standalone Linux x86-64 SDK](native.md) can build this compiler from AMLang sources without Node or Rust. The Node commands below remain available for other platforms and the broader tooling suite.

## First run with Node

Use Node.js 22 or 24 from the repository root. The checked-in compiler runs immediately. The examples below require no Rust or npm install.

```sh
node am.cjs run examples/hello.am Jason
node am.cjs run examples/gcd.am
node am.cjs run examples/cart.am
node am.cjs run examples/notation/Main.am
```

Expected program output, in order

```text
Hello, Jason!
6
Total in cents: 900
175
```

`run`, `check` and `build` use `compiler/out/amc.cjs`. If that file is missing, the driver attempts a Rust bootstrap. After editing compiler sources, run `node am.cjs rebuild` to apply changes. Only run trusted programs. They inherit Node's file access and process privileges.

```sh
node am.cjs check examples/cart.am
node am.cjs build examples/cart.am cart.cjs
node cart.cjs
```

`check` parses and checks the program and validates the generated JavaScript syntax without running the program. `build` writes a new file and refuses to overwrite an existing file. The resulting CommonJS file contains its dependencies and runtime. Running it requires Node alone. Set `AMLANG_DEBUG=1` for a JS stack trace on runtime errors.

## Writing programs

```am
record Item(name: string, price: uint, quantity: uint);

function subtotal(item: Item): uint
    requires(item.quantity > 0)
    ensures(result >= item.price)
{
    return item.price * item.quantity;
}

function main() {
    const items = [Item("Coffee", 325, 2), Item("Bagel", 250, 1)];
    let total = 0;
    for (const item of items) {
        total += subtotal(item);
    }
    print(total);  // 900 cents
}
```

The function accepts an `Item` with a positive quantity. Prices and quantities are nonnegative integers. An order for zero coffees fails the precondition. The postcondition checks the returned subtotal against one unit’s price. Both checks run on each call.

### Bindings and control flow

- Define `function main() { ... }` as the entry point. Use `const` for a fixed binding and `let` for a variable you need to reassign. Initialize both when declaring them. Active bindings cannot be shadowed.
- Write `if (condition) { ... } else { ... }`, `while (condition) { ... }`, and `for (const item of items) { ... }`. End simple statements with semicolons. Return values explicitly. Calls support recursion and forward references.
- Conditions must be booleans. Logical operators short-circuit. Both `==` and `===` compare without coercion. Use `=` to assign. Local variables support `+=`, `-=`, `*=`, `/=` and `%=`. Use `^` for right-associative powers and `%` for remainder.
- Source identifiers are ASCII. Strings support Unicode and the escapes `\n`, `\t`, `\r`, `\"` and `\\`. Indices, lengths and source columns count UTF-16 code units. A string loop iterates code points. Use `//` or nested `/* ... */` comments.

### Types and safety boundaries

| Type | Meaning |
| --- | --- |
| `int` | Safe integer from −9,007,199,254,740,991 to 9,007,199,254,740,991 |
| `uint` | Nonnegative safe integer |
| `i8`, `u8` (`byte`) | −128 through 127, or 0 through 255 |
| `i16`, `u16` | −32,768 through 32,767, or 0 through 65,535 |
| `i32`, `u32` | −2,147,483,648 through 2,147,483,647, or 0 through 4,294,967,295 |
| `i64` | −9,223,372,036,854,775,808 through 9,223,372,036,854,775,807 |
| `u64` | 0 through 18,446,744,073,709,551,615 |
| `number` (`f64`), `f32` | Finite binary64 or a value rounded to finite binary32 at each typed boundary |
| `boolean` (`bool`), `string` | Boolean and text values |
| `char` | A string containing exactly one Unicode scalar value |
| `enum State { Ready, Done }` | Named set of distinct choices |
| `(int, string)` | Immutable tuple with one integer and one string |
| `Array<T>` | Immutable snapshot of scalars, enums, tuples or further typed arrays |
| `Array` | Mutable list with dynamically typed elements and checked indexing |
| `IntBuffer` | Mutable sequence of checked integers. Aliases share writes. Use `Arrays.toInts` to take an independent snapshot. |
| `Option<T>` | A function can return a value or indicate absence. Match both cases or forward it. |
| `Result<T, E>` | A fallible function return. Match both outcomes or forward it. |
| `void` | No return value |
| `record Point(x: int, y: int);` | Named record with two read-only fields |

The compiler infers local types from initializers when possible. Unannotated parameters and returns are dynamic. A typed function returning a value must return on every path. Known type conflicts, invalid calls, immutable assignments and unknown names are compile errors. Checks that depend on a runtime value, including numeric ranges, can fail at runtime. For example, use `let ratio: number = 0;` if you plan to assign fractions. An integer literal by itself infers `int`.

Ordinary integer literals and integer addition, subtraction, multiplication and remainder through 32 bits use checked safe-integer results. The dynamic path also checks these operations when both runtime operands are integers. Outside 64-bit integer expressions, division, powers and floating-point operations use binary64 arithmetic on Node. A typed integer boundary checks the final value. Intermediate precision can be lost with floating-point arithmetic.

The widths constrain values on Node and the standalone Linux SDK. A parameter, field, assignment, typed array element, payload or return checks its declared type. For example, with `let red: u8 = 255;` the expression `red + 1` produces the `int` value 256, and `red += 1;` fails the write. Values never wrap or clamp. The Node `check` command also detects some constant range errors. Dynamic inputs still go through the runtime guards.

`f32` rounds when stored or passed across a declared boundary. Expressions use binary64 in between. For example, `const x: f32 = 16777217;` stores 16777216. Rounding to infinity fails. These types make no promise about storage layout or packed buffers. The names `bool`, `byte` and `f64` are aliases of `boolean`, `u8` and `number`. New scalar names and aliases are reserved for types.

Use double quotes for `char`. Both `"é"` and `"🦫"` fit. A letter followed by a separate combining mark has two scalars. An empty string, a lone surrogate or a multi-scalar sequence fails the check. A `char` can be compared with a string, concatenated or passed to a string parameter. String length and indexing still use UTF-16 code units.

Record fields are read-only unless declared with `let`, as in `record Cursor(let index: uint);`. A write to `cursor.index` checks the field type, including compound assignments such as `cursor.index += 1`. Slices of strings and typed arrays retain their types. Collections and records can be shared. A fixed binding or read-only field can still hold a mutable array. Node builds rely on the JS garbage collector. The standalone Linux runtime uses reference counting and packed integer storage. The separate Rust emitter supports a smaller subset. AMLang currently lacks an ownership or lifetime checker, concurrency guarantees and a sandbox. Run only code you trust.

Contracts use `requires(condition)` and `ensures(condition)` after the signature. The latter can read `result`. Multiple clauses are checked in declaration order. Contracts can only make [the calls allowed in algorithms](adaptive.md#define-the-domain). A successful runtime check covers the actual call only.

### Exact 64-bit integers

`abs`, `min` and `max` preserve the type of a wide operand. Safe integer arguments are converted to that type and checked. For example, `max(0, 9007199254740993u64)` preserves the final digit. Convert signed and unsigned wide operands to a common type first. `abs(-9223372036854775808i64)` fails because its positive result exceeds the signed maximum.

Use `i64` or `u64` for counters, offsets and timestamps. A literal can carry a suffix or take its width from the declared destination. Give the first operand a width when an intermediate result would exceed the safe-integer range.

```am
function main() {
    const start: u64 = 9007199254740992;
    let tick = start + 1;
    tick += 1;
    assert(tick == 9007199254740994u64);
    assert(-9i64 / 2 == -4);
    assert(-9i64 % 2 == -1);
    print(tick);
}
```

- The compiler checks the decimal digits of wide literals before conversion. Unsuffixed arithmetic between ordinary integers keeps its usual safe-integer limits.
- With a wide operand, `+`, `-`, `*`, `/` and `%` check every result in that width. Division truncates toward zero. The remainder follows the dividend's sign. Division by zero, remainder by zero, and the quotient of the signed minimum and −1 fail. Unary minus is available for `i64`.
- Arithmetic and comparisons can promote an ordinary integer to the other operand's width after checking its range. To mix `i64` and `u64`, first bind one operand to a common type. Conversions to narrower integer types, including `int` and `uint`, check the range. Floating-point arithmetic and powers require a separate conversion through the safe range.
- `text` and `print` show decimal digits. `encode` writes 64-bit values as JSON strings to preserve precision. See [the Node library boundary](targets.md#node) and [verification domains](adaptive.md#checking-wide-integers).

### Enums and tuples

Use an enum for a closed set of choices. A tuple has a fixed number of read-only slots with independent types. The [replay example](../examples/replay.am) records a tick and an action together.

```am
enum Direction { Left, Right }

function move(p: (int, int), direction: Direction): (int, int) {
    const (x, y) = p;
    match (direction) {
        Direction.Left  { return (x - 1, y); }
        Direction.Right { return (x + 1, y); }
    }
}

function main() {
    const next = move((0, 3), Direction.Right);
    assert(next == (1, 3));
    print(next[0]);
}
```

- Use `Action.Jump` or an imported name such as `Controls.Action.Jump` for a tag without a payload. A tag can also carry one or more checked values, as in `Event.Move(1, 2)`. Distinct declarations remain distinct even when they use the same tags. A `match` evaluates its subject once and requires each tag exactly once. Export the enum alongside functions that expose it.
- A tuple has at least two items. Items may be scalars, enum members, typed snapshots or other tuples. Bind an array to its concrete type before putting it into a tuple. Index a tuple with a zero-based integer literal. The compiler rejects invalid indexes, mismatched shapes and attempts to change a tuple.
- `const (x, y) = point();` evaluates `point` once. A `let` declaration makes the unpacked bindings writable. Changing them leaves the tuple intact. Tuples of the same type compare by contents, including nested snapshots.
- `Array<(u64, Action)>`, `Option<(int, char)>` and `Result<Action, string>` are valid. Enum values encode as their member names and tuples as JSON arrays.

### Records in collections

```am
import std.Arrays

record Body(let x: f32, let y: f32);
record Frame<T>(tick: u64, event: T);
enum Event { Wait, Move(f32, f32) }

function step(bodies: Array<Body>, frame: Frame<Event>): Option<Body> {
    match (Arrays.first(bodies)) {
        None { return None; }
        Some(body) {
            match (frame.event) {
                Event.Wait {}
                Event.Move(dx, dy) { body.x += dx; body.y += dy; }
            }
            return Some(body);
        }
    }
}
```

`Frame(42u64, Event.Move(2, 3))` infers `Frame<Event>`. To state the argument explicitly, use `Frame<Event>(42, Event.Wait)`. Each generic record has read-only fields. The compiler checks them in the declaring module and emits one constructor per concrete type list, even across multiple import aliases. An ordinary record can have `let` scalar fields. A typed collection fixes its slots but retains references to ordinary records. In the example, `body` and `bodies[0]` see the same writes. Bind an element to a local before assigning a field.

Data arguments include concrete scalars, typed arrays, tuples, enums, generic record instances and ordinary records whose fields are data arguments. A mutable field of a record used this way must be scalar. This prevents adding a reference back into the collection. Untyped fields, dynamic lists and mutable handles are excluded. Ordinary records compare by identity. Two instances of the same generic record compare their fields by value, using ordinary record identity for such fields.

A payload pattern needs exactly one read-only name per value. Names are local to that arm. Match arms may appear in any order. Each tag must appear once. The compiler checks payload types on construction and evaluates the subject once. Two values of the same enum compare by tag and payload. Encoding a tag by itself produces its name. Encoding `Event.Move(2, 3)` produces `{"tag":"Move","values":[2,3]}`. See [frame playback](../examples/frames.am) for retained data and optional lookups.

## Generic functions

An ordinary function can declare one or more type parameters. The compiler checks the body with abstract types, infers or reads concrete arguments at each call, and compiles one instance per distinct signature. A recursive call reuses an existing instance. Resolution uses the declaring module's imports and private functions.

```am
import std.Arrays

function swap<A, B>(p: (A, B)): (B, A) { return (p[1], p[0]); }

function main() {
    const pair = swap((42, "score"));
    assert(pair[0] == "score");
    match (Arrays.first<u64>([])) {
        Some(tick) { print(tick); }
        None { print("empty"); }
    }
}
```

Inference follows parameter types through arrays and tuples. Repeated occurrences of a type parameter must agree. Use explicit type arguments for empty arrays, ambiguous calls or checked narrowing. For example, `Arrays.first<byte>([255])` succeeds, and the same call with 256 fails a range check.

Arguments may be any of the [data arguments](#records-in-collections) above. `R` can name a type parameter or a record. Use `number` or `f64` to refer unambiguously to binary64. A generic body must work without assuming an arithmetic capability for an unknown type. The implementation supports ordinary functions, including `Option` and `Result` returns. Constraints, generic algorithms and generic entry points remain future work. To bound expanding recursion, a compilation allows up to 512 instances and limits the size of an individual specialization key.

### Handling a failure

Use a tagged return when the caller can recover. The compiler checks this in normal and strict mode on Node and Linux.

```am
import std.Numbers

function quantity(s: string): Result<int, string> {
    match (Numbers.integer(s)) {
        Err(reason) { return Err(reason); }
        Ok(n) {
            if (n < 0) { return Err("expected a nonnegative quantity"); }
            return Ok(n);
        }
    }
}

function main(): void {
    match (quantity("12")) {
        Ok(n) { print(n); }
        Err(reason) { print(reason); }
    }
}
```

- Use `return Ok(value);`, `return Err(reason);` or forward a call with the same two types, as in `return quantity(s);`. Both payloads must be [data arguments](#records-in-collections). Ordinary numeric conversions and runtime range checks apply.
- `match` evaluates a direct call once. Each arm binds one read-only payload in its own scope. Both arms are required exactly once in either order. You can choose an empty arm to explicitly discard that outcome. Both must return for the statement to guarantee a return.
- The type is restricted to ordinary non-entry function returns. You cannot assign it to a variable, pass it to another call, erase it through `Any`, or use it in an algorithm or an `ensures` clause. Handle the result first. Plain records named `Result` remain valid. The statement keyword `match` and the return constructors `Ok` and `Err` have special meaning in these positions.
- A result represents an expected failure. Contract violations, failed checks and `fail` still stop the program. See [host behavior](targets.md#node) and the [standard library](../std/README.md).

### Handling an absent value

Use `Option<T>` for a lookup that can miss. A missing value needs no error message. The [palette example](../examples/palette.am) uses an optional glyph to render a fallback for a short palette.

```am
function at(xs: Array<char>, i: uint): Option<char> {
    if (i >= len(xs)) { return None; }
    return Some(xs[i]);
}

function main() {
    match (at(["░", "▒"], 2)) {
        Some(pixel) { print(pixel); }
        None { print("?"); }
    }
}
```

`match` evaluates the call once. Both arms are required, in either order. `None` takes no parentheses or binding. `Some(false)` and `Some(0)` carry values. Like `Result`, `Option` is restricted to ordinary non-entry function returns with [data argument](#records-in-collections) payloads. A caller can also forward a call with the same return type. You cannot hide an unhandled call in `Any`. A plain record named `Option` remains legal.

### Sharing and lifetime

An assignment, parameter or return of a buffer, map or set shares the same mutable object. Returning a handle keeps it alive beyond the creating call. A native frame releases its local references on return. Native owners use reference counts and Node uses garbage collection. There is no manual release operation. `Arrays.toInts` and `Arrays.toStrings` copy values into independent snapshots. `Arrays.drainInts` and `Arrays.drainStrings` transfer the storage into a snapshot and reset all aliases to the same empty, reusable builder. A `Slices.Slice<T>` retains the source snapshot until the last reference goes away. [Storage examples](../std/README.md#buffer-transfers-and-slices) show how to detach a small range. A snapshot of record references still shares the records themselves. An invalid index or element fails before the corresponding write. These rules apply to a single execution thread.

Dynamic lists and mutable records may share children. A push or field assignment that would introduce a cycle in an AMLang graph fails with `cyclic reference`. This can require visiting the reachable graph. Typed arrays and scalar-only handles cannot contain back-references. Untyped host inputs can still contain external aliases or cycles. Prefer concrete public types and trusted host code.

### Updating a typed buffer

```am
import std.Arrays

function main() {
    const x = Arrays.filled(3, 10);
    const speed: Array<int> = [1, -2, 3];
    const before = Arrays.toInts(x);
    let i = 0;
    while (i < len(x)) {
        x[i] += speed[i];
        i += 1;
    }
    print(encode(before));  // [10,10,10]
    print(encode(Arrays.toInts(x)));  // [11,8,13]
}
```

An `IntBuffer` variable supports indexed reads, `=`, `+=`, `-=`, `*=`, `/=` and `%=`. A compound assignment evaluates the index once, reads the old element, then evaluates the right side and checks the result. The index must be a nonnegative integer below the length. Writing at the end fails. Use `Arrays.appendInt` to grow the buffer. A read-only buffer field of a variable accepts the same writes, as in `bodies.vx[i] = 0` or `run.lights[id] += 1`. A `let` field could be replaced by a call in the index or value while the statement runs, so bind it to a local variable first. Longer paths such as `a.b.c[i]` need a local binding too. A `const` binding keeps the same buffer identity while its elements can change. Typed array snapshots remain read-only.

The Node and Linux backends share [loop eligibility checks](../compiler/analysis/IntegerLoops.am). Node can resolve a stable buffer's storage once per loop. It then settles the sign, the safe range and the bounds of an index such as `b[i + 1]` with one comparison, and works out which check failed only after a failure. Linux can keep intermediate integers in machine slots. The [Linux guide](native.md#checked-integer-loops) explains how failures preserve the ordinary loop's behavior. `am loops source.am` reports which loops qualify and the first reason each other loop does not. It visits the reference and each variant. Run `./am loops std/Spatial.am` to inspect both distance scans.

### Check, inspect and test

```sh
node am.cjs check examples/ledger.am --strict
node am.cjs ir examples/ledger.am
node am.cjs test examples/ledger.am
```

On Node, `check` also examines straight-line statements before the first control-flow boundary in each function. A direct call such as `withdraw(100, 150)` in the ledger example fails its second precondition at check time. The conservative evaluator tracks immutable scalar constants, selected integer operations and typed list lengths. It can also reject known negative unsigned inputs, integer overflow and out-of-range constant indices. Unknown facts retain runtime checks. This extra analysis runs in the check command. It never runs user functions. The shared AMLang `--strict` pass on Node and Linux rejects dynamic bindings, parameters, expressions and bare arrays, with an exception for the entry point's implicit return type.

`ir` prints the typed program as JSON. This is an experimental inspection format. Expressions carry a kind, type, value, starting UTF-16 offset and child arguments. Functions retain their source path for diagnostics, including imported modules. Only share raw IR if the paths and source details are appropriate to share. Function records carry their body, parameters, preconditions, postconditions and variants. The `scan` field identifies a recognized search loop. It is empty for other bodies.

Write a test beside a function with `test exampleName { assert(1 + 1 == 2); }`. The file-specific test command runs root tests in order, continues after an assertion failure and exits nonzero if any fail. It skips main. Running `node am.cjs test` without a filename runs the compiler's own suite.

### Original AMLang syntax

The compiler also accepts earlier `@Name(args) := expression` definitions, recursive calls, `let x = value in body`, and lazy case expressions. The old `@Main()` entry prints its result. See [the original module example](../examples/notation/Main.am). New programs can use the function syntax throughout.

### Builtins

| Purpose | Functions |
| --- | --- |
| Input and output | `arg(index)` returns an argument or the empty string, `read(path)` reads UTF-8, `print(value)`, `fail(message)` |
| Strings | `text(value)`, `quote(string)`, `join(list, separator)` |
| Lists and strings | `len(xs)`, `slice(xs, start, end)`, `contains(xs, value)`, zero-based `xs[i]` |
| Lists | `list(...values)`, `push(items, value)`, `pop(items)` |
| Math | `abs`, `sqrt`, `floor`, `min`, `max`, constants `pi`, `inf`, `NaN` |
| Paths | `sibling(path, filename)` resolves a file beside a source file |

### Modules

Write `import std.Stats` and call `Stats.sum(xs)` directly, or add `use Stats.sum, Stats.maximum, Stats.countEqual` for unqualified calls. The [search module](../std/Search.am) exports `indexOf`. Standard modules are resolved next to the driver, independently of the caller's working directory. See [stats.am](../examples/stats.am). The [adaptive guide](adaptive.md) covers `half`, `sorted`, `isSorted`, `lowerBound` and [automatic lookup indexes](adaptive.md#when-a-loop-becomes-an-index).

A sibling file named `Stats.am` can start with `module Stats` and `export Mean` before defining `Mean`. In the caller write `import Stats as S` then `use S.Mean` before the first definition. Call `Mean(xs)` directly. Import aliases are optional. The compiler rejects cycles, duplicate symbols and references to private functions. To pass a named record across a module boundary, explicitly export the record and the function. Public records require read-only data fields. Export any local records used by the public interface, including those nested inside collections and payloads. Annotate with `Alias.RecordName` or import the type with `use`. The original module determines type identity across aliases. An exported constructor checks its arguments. Mutable handles cannot be fields of public records. See the original [five-file example](../examples/notation/Main.am).

### Splitting a module across files

Place `part Name;` after imports, uses and exports, before definitions. It reads a sibling `Name.am`. A dotted name reads from a subfolder of the root file's folder: `part pricing.Rules;` reads `pricing/Rules.am`. Each segment must be an identifier, so a part cannot reach outside that folder. Here is a complete two-file example.

**app.am**

```am
part Pricing;

function main() {
    print(total(Item(125, 3)));
}
```

**Pricing.am**

```am
record Item(price: int, quantity: int);

function total(item: Item): int {
    return item.price * item.quantity;
}
```

Run `node am.cjs run app.am` to print `375`. Each part contains definitions and tests. The root owns the header, including the complete list of parts. Parts cannot declare further parts. Duplicate part names and duplicate definitions are errors. The compiler collects all signatures before checking bodies, so definitions can refer to one another in either direction. Errors retain the path and location of the original file.

Use parts for code that shares a module's private records, imports and names. Use `import` and `use` for a separate namespace with explicit exports. Including a part gives callers no additional access to private definitions.

## Where to make changes

Start at [compiler.am](../compiler/compiler.am) for the source list, output modes and entry point. Each part is compiled as AMLang.

| Change | Source |
| --- | --- |
| Records shared by the parser and typed intermediate representation | [Model.am](../compiler/frontend/Model.am) |
| Tokenization, cursor operations and error locations | [Lexer.am](../compiler/frontend/Lexer.am) |
| Builtins and private standard-library signatures | [Builtins.am](../compiler/frontend/Builtins.am), [System.am](../compiler/frontend/System.am) |
| Shared strict type checks and module interfaces | [Strict.am](../compiler/analysis/Strict.am), [Interfaces.am](../compiler/frontend/Interfaces.am) |
| Public modules and host primitives | [std](../std/README.md), [system.cjs](../runtime/node/system.cjs), [system.hpp](../runtime/linux/system.hpp), [collections.hpp](../runtime/linux/collections.hpp), [process.hpp](../runtime/linux/process.hpp) |
| Bindings, type conversions, operator rules and field types | [Types.am](../compiler/frontend/Types.am) |
| Operator precedence, calls and indexing | [Expressions.am](../compiler/frontend/Expressions.am) |
| Enum declarations and exhaustive matching | [Enums.am](../compiler/frontend/Enums.am) |
| Tuple types, literals and destructuring | [Tuples.am](../compiler/frontend/Tuples.am) |
| Record identities, fields and concrete generic constructors | [Records.am](../compiler/frontend/Records.am) |
| Type parameters, inference and specialization | [Generics.am](../compiler/frontend/Generics.am) |
| Exact 64-bit literals and operators | [Wide.am](../compiler/frontend/Wide.am) |
| Tagged returns and exhaustive matching | [Results.am](../compiler/frontend/Results.am) |
| Control flow, assignments and return paths | [Statements.am](../compiler/frontend/Statements.am) |
| Signatures, records, contracts and variants | [Declarations.am](../compiler/frontend/Declarations.am) |
| Import resolution and the two passes across source files | [Modules.am](../compiler/frontend/Modules.am) |
| Native loops and functions | [IntegerLoops.am](../compiler/analysis/IntegerLoops.am), [NativeExpressions.am](../compiler/analysis/NativeExpressions.am), [NativeFunctions.am](../compiler/analysis/NativeFunctions.am), [NativeText.am](../compiler/analysis/NativeText.am), [X64Native.am](../compiler/backend/x64/X64Native.am), [X64Reals.am](../compiler/backend/x64/X64Reals.am), [X64Conditions.am](../compiler/backend/x64/X64Conditions.am), [X64Registers.am](../compiler/backend/x64/X64Registers.am), [X64Integers.am](../compiler/backend/x64/X64Integers.am), [X64Buffers.am](../compiler/backend/x64/X64Buffers.am), [X64Text.am](../compiler/backend/x64/X64Text.am), [X64Regions.am](../compiler/backend/x64/X64Regions.am) |
| `am loops` report | [LoopReport.am](../compiler/analysis/LoopReport.am) |
| Recognition of optimizable search loops | [Scans.am](../compiler/analysis/Scans.am) |
| JavaScript generation | [JsExpressions.am](../compiler/backend/js/JsExpressions.am), [JsStatements.am](../compiler/backend/js/JsStatements.am), [JsFunctions.am](../compiler/backend/js/JsFunctions.am) |
| Native AMD64 generation | [X64Expressions.am](../compiler/backend/x64/X64Expressions.am), [X64Statements.am](../compiler/backend/x64/X64Statements.am), [X64Functions.am](../compiler/backend/x64/X64Functions.am) |
| Static runtime, linker and SDK | [Linux guide](native.md) |
| Native Rust generation and foreign interfaces | [native.cjs](../tools/native.cjs), [python.cjs](../tools/python.cjs) |
| Node invocation, runtime and compiler builds | [host.cjs](../tools/host.cjs), [runtime.cjs](../runtime/node/runtime.cjs), [bootstrap.cjs](../tools/bootstrap.cjs) |
| Generated inputs, finite domains, timing and shrinking for `compete` and `verify` | [compete.cjs](../tools/compete.cjs) |

## How bootstrapping works

A fresh checkout ships [amc.cjs](../compiler/out/amc.cjs), the generated compiler with its runtime. It is the only tracked file in `compiler/out/`. Treat it as executable code. The command for checking it from source is `node am.cjs verify-compiler`. It needs Node and rustc with edition 2024 support.

1. The driver builds [seed.rs](../bootstrap/seed.rs) with rustc. This small translator uses the original interpreter's [Rust lexer](../bootstrap/lexer.rs) to read the root's part list and translate the trusted compiler sources into stage 1 JavaScript.
2. Stage 1 runs on Node and compiles the same AMLang sources into stage 2. Stage 2 repeats the process to produce stage 3.
3. Both outputs include the same linked runtime. The build requires byte-identical stages 2 and 3. Verification also compares those bytes with the committed compiler, without executing or overwriting it. The driver, source, runtime, seed, Node and rustc still have to be trusted.
4. `node am.cjs bootstrap` installs stage 2 after convergence. `node am.cjs rebuild` starts from the existing compiler instead of the Rust seed and performs the same convergence check. Both update `out/amc.cjs` and leave an ignored stage 1 for tests.

A matching rebuild shows that the paths agree on these bytes. It cannot establish semantic correctness.

### Removing host dependencies

The Linux x86-64 SDK uses the same AMLang front end as the Node compiler and emits machine code directly. Its `amc` can compile its own sources repeatedly. The [standalone verification harness](../tests/native.sh) also rebuilds a modified compiler to check that source edits take effect.

A compiler rebuild reuses the SDK's native runtime and linker. Rebuilding those support components from source still needs C++ and binutils. Other architectures need their own backends. Keep the original Rust and Node bootstrap for recovery and cross-checks. See [the native implementation notes](native.md#what-is-self-hosted).

### Changing the compiler

Add support for new syntax first, and rebuild before using the syntax in the compiler. To retain a clean Rust bootstrap, keep the root and its parts in the seed subset or update the seed too. The seed supports positional records, functions, simple annotations, `const`, `let`, explicit returns, parenthesized `if` and `while` tests, indexing and JS-compatible expressions. Avoid relying on unchecked JS behavior in the seed. The full compiler also supports syntax the seed cannot parse. The test suite demonstrates a compiler using a new `@` definition to change its own generated output, followed by another stable rebuild.

```sh
node am.cjs test
```

This bootstraps from Rust and runs [the compiler suite](../tests/compiler.test.cjs) with [multi-file and distribution tests](../tests/parts.test.cjs) and [standard library checks](../tests/stdlib.test.cjs). Commit updated compiler sources and the regenerated snapshot together. The original Rust interpreter, with its REPL, SymPy proof mode, sets, lambdas and pattern matching, is preserved at [commit 7ba9268](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/7ba9268520a70f0d56723009b48c03d697496ede). See [build targets](targets.md) for native restrictions. A borrow checker, arbitrary-precision integers and general verification are future work.
