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
- Count with `for (let i = 0; i < n; i += 1) { ... }`. The first part declares one or more variables that live in the loop, as in `let i = 0, j = 9`. The last part is one or more assignments separated by commas.
- `while (true)` without a `break` never ends, so a function can end with one that returns from inside.
- `break` leaves the innermost loop. `continue` starts its next pass, after the steps of a counting loop. A statement after either one is an error, because it could never run.
- `{ ... }` on its own is a block with its own names. `let` and `const` can declare several names, separated by commas.
- Conditions must be booleans. Logical operators short-circuit. Both `==` and `===` compare without coercion. `test ? yes : no` evaluates one side, and both sides need one type. Use `=` to assign.
- Local variables support `+=`, `-=`, `*=`, `/=`, `%=`, `&=`, `|=`, `<<=` and `>>=`. Use `^` for right-associative powers and `%` for remainder.
- Source identifiers are ASCII. Strings support Unicode and the escapes `\n`, `\t`, `\r`, `\"`, `\\` and `\u{1F600}` for a character by its number. Indices, lengths and source columns count UTF-16 code units. A string loop iterates code points. Use `//` or nested `/* ... */` comments.
- Backquotes make text with values in it: `` `score ${points * 2} for ${name}` ``. Each `${...}` holds an expression, which `text` turns into characters. Such text can span lines. Write `` \` `` and `\$` for the characters themselves.

### Bits and literals

- Write numbers as `1_000_000`, `0xff`, `0b1010`, `2.5` or `1e-3`. A literal without a point or an exponent is an `int`.
- `a & b`, `a | b`, `a xor b` and `~a` work on every `int`, not only on 32 bits. Negative numbers act as two's complement with as many leading ones as needed, so `-1 & 0xff` is 255.
- `a << n` multiplies by 2^n and fails if the result leaves the range of `int`. `a >> n` divides by 2^n and rounds down. The count must be 0 to 63. Mask before a shift to drop high bits, as in `(x & 0xffff) << 16`.
- From loosest to tightest: `? :`, `||`, `&&`, `== !=`, `< <= > >=`, `|`, `xor`, `&`, `<< >>`, `+ -`, `* / %`, unary `- ! ~`, `^`. Unlike in C, a comparison is looser than a mask, so `flags & 1 == 0` tests the bit.

### Constants outside functions

```am
const WIDTH = 640;
const HEIGHT: uint = WIDTH / 2 + 40;
const TITLE = "Lantern Run";
const PRIMES: Array<int> = [2, 3, 5, 7];
```

A constant holds a scalar or a typed array. Its value can use other constants, including later ones, and the calls allowed in [algorithms](adaptive.md#define-the-domain). Constants that depend on each other in a circle are an error. A scalar is copied to where it is used, so a named number costs nothing in a native loop. An array is built once, when something first reads it. List a constant after `export` to share it. Importers write `Config.WIDTH`, or `WIDTH` after `use Config.WIDTH`.

### Enums and match

```am
import std.Math

enum Direction { North, East, South, West }
enum Shape { Circle(r: number), Rect(number, number), Empty }

function area(s: Shape): number {
    match (s) {
        Circle(r) { return Math.PI * r * r; }
        Rect(w, h) { return w * h; }
        Empty { return 0; }
    }
}
function sideways(d: Direction): boolean {
    return match (d) { East, West => true, else => false };
}
```

- Make a value with `Direction.North` or `Shape.Circle(2)`. The data of a variant can have names, as in `Circle`, or only types, as in `Rect`. A case names a variant and gives its data names of its own. `_` skips one. Several variants can share a case that binds no names. A case can also say which enum it means, as in `Direction.North`.
- Every variant needs a case, or there is an `else` at the end. Leaving one out is a compile error, so adding a variant shows every place that has to change.
- As a statement, `match` has blocks. As an expression, it has `=>` and one value per case, separated by commas.
- `match` also compares an `int`, `string`, `boolean` or `number` with literals and named constants. It then needs an `else`.
- An enum without data is an integer at run time and stays in native loops. It has `d.index`, `Direction.count`, `Direction.all` and `text(d)`, which gives the name, and `==` compares it. An enum with data is immutable. `==` compares what is inside, and `match` opens it.
- `encode` writes a variant without data as its name, `Circle(2)` as `{"Circle":{"r":2}}` and `Rect(2, 3)`, whose data has no names, as `{"tag":"Rect","values":[2,3]}`.

### Generic functions and types

```am
record Pair<A, B>(first: A, second: B);
enum Tree<T> { Leaf(value: T), Node(left: Tree<T>, right: Tree<T>) }

function swap<A, B>(p: Pair<A, B>): Pair<B, A> { return Pair(p.second, p.first); }
function find(names: Array<string>, id: string): Option<int> {
    for (let i = 0; i < len(names); i += 1) { if (names[i] == id) { return Option.Some(i); } }
    return Option.None;
}
```

- In `a == Option.None` the left side says which `Option` is meant.
- The compiler works out the types from the arguments, then from the type that is wanted. Write them where neither says enough: `Pair<int, string>(1, "a")`, `first<int>(xs)`, `Option<int>.None`.
- Each set of types gets a copy that is compiled for exactly those types, so generic code costs nothing at run time. A mistake inside such a function shows up when it is used, and the message names the types.
- `Option<T>` is there in every program, with `Some(value)` and `None`. There is no null. A program can declare an `Option` of its own instead.
- `Some(3)` and `None` are short for the variants of `Option`. A variant of any other enum needs its name in front.
- A generic function works in the module that declares it, with the imports and private functions of that module, wherever it is called. `R` can name a type parameter or a record. Write `number` or `f64` for a number.
- Functions, records and enums can be generic. Algorithms cannot, and exports to JavaScript leave generic declarations out.

### Default values, names and patterns

```am
record Player(name: string, let at: Vec2 = Vec2(0, 0), hp: int = 10);
function spawn(kind: string, at: Vec2 = Vec2(0, 0), count: int = 1): void { ... }

spawn("bat", count: 3);
const Vec2(x, y) = player.at;
for (const Vec2(px, py) of path) { ... }
```

- A parameter or field can have a default. It follows the rules of [constants](#constants-outside-functions), is worked out for each call and can be a list, which is then a new one every time.
- An argument can have the name of its parameter. Named arguments come last and in the order of the parameters, so arguments are always evaluated as they are written. Any parameter with a default can be left out.
- `const Vec2(x, y) = value;` gives the fields of a struct or record names of their own. `_` skips one. It works with `let` and in `for (const ... of ...)`.

### Structs

```am
struct Vec2(x: number, y: number);
record Body(let at: Vec2, let speed: Vec2, name: string);

operator +(a: Vec2, b: Vec2): Vec2 { return Vec2(a.x + b.x, a.y + b.y); }
operator *(a: Vec2, k: number): Vec2 { return Vec2(a.x * k, a.y * k); }

function step(bodies: List<Body>, dt: number): void {
    for (const b of bodies) {
        b.at += b.speed * dt;
        if (b.at.y < 0) { b.at.y = 0; b.speed.y = -b.speed.y; }
    }
}
```

- A `struct` is a value, like a number. An assignment, an argument and a field each hold a copy, so changing one never changes another. A `record` is an object that several names can share.
- Change a field of any struct that you could assign as a whole: a `let` variable, a `let` field or an element of a `List`. `bodies[i].at.x += 1` works at any depth, and evaluates `bodies` and `i` once. Changing a field of a copy, as in `f().x = 1`, is an error.
- `==` compares two structs field by field. It is an error if a field is a list. An ordinary record equals only itself. Two records of a generic type that cannot change, such as `Pair<int, string>`, are equal if their fields are.
- `text(v)` and `print(v)` show `Vec2(x: 1, y: 2)`. `encode(v)` gives JSON. Both also work for lists, enums and records.
- `operator` gives `+`, `-`, `*`, `/`, `%` or a leading `-` a meaning for a struct, record or enum of the same file. Different operand types can have different operators. The choice is made while compiling.
- A struct cannot contain itself. Use a record for a tree.
- The compiler takes a struct apart into its fields, which become variables. So a struct costs nothing over separate numbers, and a loop that uses one still runs natively.

### Tuples

```am
function move(p: (int, int), by: int): (int, int) {
    const (x, y) = p;
    return (x + by, y);
}
function main() {
    let best = (0, "nobody");
    for (const (points, name) of [(3, "Ada"), (7, "Bo")]) {
        if (points > best[0]) { best = (points, name); }
    }
    print(best);                       // [7,"Bo"]
    assert(move((0, 3), 1) == (1, 3));
}
```

- A tuple is a struct without names. `(int, string)` is its type, `t[0]` its first item, and everything about [structs](#structs) holds for it too: it is copied, compared by contents and costs nothing over separate values. The index must be a literal, because each item has a type of its own.
- `const (x, y) = p;` evaluates `p` once and names every item. `_` skips one. With `let` the names can change, which leaves the tuple as it was.
- Each item needs a type of its own, so an array needs its type first. `text` and `encode` both show a tuple as a JSON array.

### Lists

```am
struct Vec2(x: number, y: number);

function main() {
    const path: List<Vec2> = [];
    push(path, Vec2(3, 4));
    push(path, Vec2(0, 1));
    path[0].x += 10;
    print(pop(path));                  // Vec2(x: 0, y: 1)
    for (const p of path) { print(p); } // Vec2(x: 13, y: 4)
}
```

- `List<T>` is a list that can grow and change, with elements of one type: scalars, text, structs, records, enums, functions or other lists. Two names for a list share it. Write `slice(xs, 0, len(xs))` for a copy.
- `[a, b]` is a `List<T>` where one is wanted, and also when its elements are structs, tuples, records, enums or functions. Write the type for a list of scalars, as in `const xs: List<int> = [1, 2];`, because `[1, 2]` alone is a dynamic `Array`. `List<T>()` makes an empty one.
- Where an `Array<T>` is expected, a `List<T>` is copied into one. Later changes of the list do not reach the copy. This takes time for each element, so do it outside of loops.
- `push(xs, x)`, `pop(xs)`, `xs[i]`, `xs[i] = x`, `len`, `slice`, `contains`, `join` for text, and `for`, which also visits what its body adds. An index that does not exist fails.
- An `IntBuffer` is another name for `List<int>`, so everything in [Arrays](../std/README.md#collections-and-algorithms) works on it.
- A list of structs keeps each field in a list of its own. Reading `path[i].x` never touches `y`, and numbers lie next to each other in memory. Lists of `number`, `int`, `boolean` and plain enums, and of structs made of those, run in native loops, including `push`.
- A list that would contain itself fails with `cyclic reference`, as with [records](#sharing-and-lifetime).

### Functions as values

```am
function twice(f: (int) => int, x: int): int { return f(f(x)); }
function adder(k: int): (int) => int { return x => x + k; }
const double = (x: int) => x * 2;

function main() {
    print(twice(adder(3), 1));       // 7
    print(twice(double, 1));         // 4
    print(twice(x => x - 1, 1));     // -1
}
```

- `(int, string) => boolean` is a type like any other. A parameter in it can have a name, as in `(n: int) => int`. Write `=> void` for a function without a result.
- Write a function in place as `x => value`, `(a, b) => value` or `(a: int) => { ... }`. Types come from where it is used. If nothing says what a parameter is, give it a type.
- A function value can use the constants and parameters around it and keeps a copy of each. It cannot use a `let`, because it might run after the variable changed. Copy it into a `const` first, or share a buffer.
- Record fields, enum data and constants can hold functions. Call them with `button.press(1)` or `double(4)`.
- `value.name(args)` calls a function in a field, or else `name(value, args)`. The module of the value's type comes first, then the functions this file can call. So `p.length()` works for `length(p: Point)`, and `xs.len()` is `len(xs)`. In a file that imports `std.Lists` or `std.Text`, their functions are methods of lists and strings: `xs.sortBy(x => -x)`, `name.trim()`.
- The compiler knows every function a value can be. If there is only one, it is called directly. Otherwise a small function picks it by number, which is also native code when the types allow it.
- The name of an algorithm is a value like that of any function. A call through it checks the contracts, chooses a variant and compares it with the reference, like every other call. [Algorithms.inspect](adaptive.md#judge-methods-inside-a-program) gives a program its variants one by one.
- `Array<(int) => int>` holds functions as well. Nothing in an array can lead back to it, so each of these functions may only use [data](#data-in-arrays) from around it. A `List<(int) => int>` takes every function.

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
| `Array<T>` | Immutable snapshot of [data](#data-in-arrays), including further typed arrays as in `Array<Array<int>>` |
| `Array` | Mutable list with dynamically typed elements and checked indexing |
| `List<T>` | [List](#lists) that can change, with elements of one type |
| `IntBuffer` | The same as `List<int>`. Aliases share writes. Use `Arrays.toInts` to take an independent snapshot. |
| `struct Vec2(x: number, y: number);` | [Value](#structs) with named fields that are copied |
| `(int, string)` | [Tuple](#tuples), a value with an item of each type |
| `Result<T, E>` | A fallible function return. Match both outcomes or forward it. |
| `void` | No return value |
| `record Point(x: int, y: int);` | Named record with two read-only fields |
| `enum Tile { Grass, Water(depth: int) }` | One of the listed [variants](#enums-and-match) |
| `Option<T>` | A value that may be missing |
| `(int, int) => int` | A [function value](#functions-as-values) |

The compiler infers local types from initializers when possible. Unannotated parameters and returns are dynamic. A typed function returning a value must return on every path. Known type conflicts, invalid calls, immutable assignments and unknown names are compile errors. Checks that depend on a runtime value, including numeric ranges, can fail at runtime. For example, use `let ratio: number = 0;` if you plan to assign fractions. An integer literal by itself infers `int`.

Dynamic values are for scalars, text, buffers, typed arrays of those and records that hold nothing else. Only the compiler knows that a value is an enum, struct, tuple, function or `List`, so none of them can go where no type is written, such as an unannotated parameter or an `Array` of mixed values. The error names the place: `f.x has no type, and a value of type Vec2 needs one`. `text`, `print`, `encode`, `len` and `==` take every type.

Ordinary integer literals and integer addition, subtraction, multiplication and remainder through 32 bits use checked safe-integer results. The dynamic path also checks these operations when both runtime operands are integers. Outside 64-bit integer expressions, division, powers and floating-point operations use binary64 arithmetic on Node. A typed integer boundary checks the final value. Intermediate precision can be lost with floating-point arithmetic.

The widths constrain values on Node and the standalone Linux SDK. A parameter, field, assignment, typed array element, payload or return checks its declared type. For example, with `let red: u8 = 255;` the expression `red + 1` produces the `int` value 256, and `red += 1;` fails the write. Values never wrap or clamp. The Node `check` command also detects some constant range errors. Dynamic inputs still go through the runtime guards.

`f32` rounds when stored or passed across a declared boundary. Expressions use binary64 in between. For example, `const x: f32 = 16777217;` stores 16777216. Rounding to infinity fails. These types make no promise about storage layout. For a layout of your own, use [Bytes](../std/README.md#bytes-and-files). The names `bool`, `byte` and `f64` are aliases of `boolean`, `u8` and `number`. New scalar names and aliases are reserved for types.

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

### Data in arrays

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
                Wait {}
                Move(dx, dy) { body.x += dx; body.y += dy; }
            }
            return Some(body);
        }
    }
}
```

- An `Array<T>` holds data: scalars, structs, tuples, enums, other typed arrays, and records whose fields are data. A field of such a record that can change must be a scalar, so that nothing in an array can lead back to it. Functions that only use such data can be elements too. Lists, buffers and untyped fields are not data.
- The array itself never changes. It keeps references to records, so `body` and `bodies[0]` above see the same writes. Structs, tuples and enums are values and stay as they were.
- The [frame example](../examples/frames.am) keeps such data after its builder is reused. The [replay example](../examples/replay.am) records `(u64, Action)` events.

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

- Use `return Ok(value);`, `return Err(reason);` or forward a call with the same two types, as in `return quantity(s);`. A payload can be of any concrete type, including records, structs and enums. Ordinary numeric conversions and runtime range checks apply.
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

`Option` is an ordinary generic [enum](#enums-and-match) that every program has. `Some(false)` and `Some(0)` carry values. It can be a variable, a field, an element or a payload, and `==` compares it. A call that returns one must be used, so a program cannot overlook that something was missing. A program can declare a type named `Option` of its own. An entry point or an algorithm cannot return one.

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

An `IntBuffer` variable supports indexed reads, `=`, `+=`, `-=`, `*=`, `/=` and `%=`. A compound assignment evaluates the index once, reads the old element, then evaluates the right side and checks the result. The index must be a nonnegative integer below the length. Writing at the end fails. Use `Arrays.appendInt` to grow the buffer. A read-only buffer field of a variable accepts the same writes, as in `bodies.vx[i] = 0` or `run.lights[id] += 1`. A longer path such as `a.b.c[i]` works too. If a call in the index or value replaces a `let` field on the way, the statement still changes the buffer it started with. A `const` binding keeps the same buffer identity while its elements can change. Typed array snapshots remain read-only.

The Node and Linux backends share [loop eligibility checks](../compiler/analysis/IntegerLoops.am). Node can resolve a stable buffer's storage once per loop. It then settles the sign, the safe range and the bounds of an index such as `b[i + 1]` with one comparison, and works out which check failed only after a failure. Linux can keep intermediate integers in machine slots. The [Linux guide](native.md#checked-integer-loops) explains how failures preserve the ordinary loop's behavior. `am loops source.am` reports which loops qualify and the first reason each other loop does not. It visits the reference and each variant. Run `./am loops std/Spatial.am` to inspect both distance scans.

On Linux, native loops can compare two whole string views for equality or inequality. A helper that reads a writable scalar field can also receive its value directly when the compiler can rule out changes through aliases and other arguments. See [native functions](native.md#native-functions).

A program can [build a typed integer rule at run time](adaptive.md#build-a-rule-at-run-time) using `std.Rules`. The compiler checks the types of the builder calls. The library validates the finished candidate and produces a bounded `Algorithms.Method`. Check the [consumer](../examples/inquiry.am) with `./am check examples/inquiry.am --strict`. The callable plans and mutable expression lists are internal AMLang values and cannot cross the JavaScript library boundary.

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
| Lists | `push(items, value)`, `pop(items)`. `list(...values)` makes a dynamic list without a type |
| Math | `abs`, `sqrt`, `floor`, `min`, `max`, constants `pi`, `inf`, `NaN` |
| Paths | `sibling(path, filename)` resolves a file beside a source file |

### Modules

Write `import std.Stats` and call `Stats.sum(xs)` directly, or add `use Stats.sum, Stats.maximum, Stats.countEqual` for unqualified calls. The [search module](../std/Search.am) exports `indexOf`. Standard modules are resolved next to the driver, independently of the caller's working directory. See [stats.am](../examples/stats.am). The [adaptive guide](adaptive.md) covers `half`, `sorted`, `isSorted`, `lowerBound` and [automatic lookup indexes](adaptive.md#when-a-loop-becomes-an-index).

`import Motion` reads `Motion.am` in the folder of the importing file. `import game.world.Map` reads `game/world/Map.am` starting from the folder of the program, wherever the import is written, and names it `Map`. That file starts with `module game.world.Map`.

A sibling file named `Stats.am` can start with `module Stats` and `export Mean` before defining `Mean`. In the caller write `import Stats as S` then `use S.Mean` before the first definition. Call `Mean(xs)` directly. Import aliases are optional. The compiler rejects cycles, duplicate symbols and references to private functions. To pass a named record across a module boundary, explicitly export the record and the function. Enums, constants and generic declarations are exported the same way. Annotate with `Alias.RecordName` or import the type with `use`. The original module determines type identity across aliases. An exported constructor checks its arguments. A program built as a JavaScript library has [stricter rules](targets.md#node) for what it exports. See the original [five-file example](../examples/notation/Main.am).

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
| Number literals, text with values, constants outside functions | [Literals.am](../compiler/frontend/Literals.am), [Constants.am](../compiler/frontend/Constants.am) |
| Type names, function types and the table of declared types | [TypeTable.am](../compiler/frontend/TypeTable.am) |
| Enums and match | [Enums.am](../compiler/frontend/Enums.am) |
| Generic declarations and working out their types | [Generics.am](../compiler/frontend/Generics.am) |
| Calls, methods and inference for arguments | [Calls.am](../compiler/frontend/Calls.am) |
| Functions as values | [Closures.am](../compiler/frontend/Closures.am) |
| `Algorithms.inspect`, and the functions behind a method | [Inspect.am](../compiler/frontend/Inspect.am), [Methods.am](../compiler/lowering/Methods.am) |
| Which generic copies and function values a program uses | [Gather.am](../compiler/lowering/Gather.am) |
| Default values, named arguments and patterns | [Arguments.am](../compiler/frontend/Arguments.am) |
| `==` and hashes by type | [Equality.am](../compiler/frontend/Equality.am) |
| Structs, lists and their builtins, text and JSON by type | [Lists.am](../compiler/frontend/Lists.am), [Prelude.am](../std/Prelude.am) |
| Operators on declared types | [Operators.am](../compiler/frontend/Operators.am) |
| Rewriting everything above for the backends | [LowerProgram.am](../compiler/lowering/LowerProgram.am), then [Lower.am](../compiler/lowering/Lower.am) for statements, [Shapes.am](../compiler/lowering/Shapes.am) for the fields of a struct, [LowerLists.am](../compiler/lowering/LowerLists.am), [LowerCalls.am](../compiler/lowering/LowerCalls.am), [LowerEnums.am](../compiler/lowering/LowerEnums.am), and [Records.am](../compiler/lowering/Records.am) for records as parameters |
| Bindings, type conversions, operator rules and field types | [Types.am](../compiler/frontend/Types.am) |
| Operator precedence, names and indexing | [Expressions.am](../compiler/frontend/Expressions.am) |
| Tuple types, literals and patterns | [Tuples.am](../compiler/frontend/Tuples.am) |
| Exact 64-bit literals and operators | [Wide.am](../compiler/frontend/Wide.am) |
| Tagged returns and exhaustive matching | [Results.am](../compiler/frontend/Results.am) |
| Control flow, assignments and return paths | [Statements.am](../compiler/frontend/Statements.am) |
| Signatures, records, contracts and variants | [Declarations.am](../compiler/frontend/Declarations.am) |
| Import resolution and the two passes across source files | [Modules.am](../compiler/frontend/Modules.am) |
| Native loops and functions | [IntegerLoops.am](../compiler/analysis/IntegerLoops.am), [NativeExpressions.am](../compiler/analysis/NativeExpressions.am), [NativeFunctions.am](../compiler/analysis/NativeFunctions.am), [NativeText.am](../compiler/analysis/NativeText.am), [X64Native.am](../compiler/backend/x64/X64Native.am), [X64Reals.am](../compiler/backend/x64/X64Reals.am), [X64Conditions.am](../compiler/backend/x64/X64Conditions.am), [X64Registers.am](../compiler/backend/x64/X64Registers.am), [X64Integers.am](../compiler/backend/x64/X64Integers.am), [X64Buffers.am](../compiler/backend/x64/X64Buffers.am), [X64Text.am](../compiler/backend/x64/X64Text.am), [X64Bytes.am](../compiler/backend/x64/X64Bytes.am), [X64Regions.am](../compiler/backend/x64/X64Regions.am) |
| `am loops` report | [LoopReport.am](../compiler/analysis/LoopReport.am) |
| Recognition of optimizable search loops | [Scans.am](../compiler/analysis/Scans.am) |
| JavaScript generation | [JsExpressions.am](../compiler/backend/js/JsExpressions.am), [JsStatements.am](../compiler/backend/js/JsStatements.am), [JsFunctions.am](../compiler/backend/js/JsFunctions.am), and [JsLibrary.am](../compiler/backend/js/JsLibrary.am) for what a library shares |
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

Add support for new syntax first, and rebuild before using the syntax in the compiler. To retain a clean Rust bootstrap, keep the root and its parts in the seed subset or update the seed too. The seed supports positional records, functions, simple annotations, `const`, `let`, explicit returns, parenthesized `if` and `while` tests, indexing and JS-compatible expressions. Avoid relying on unchecked JS behavior in the seed. It has no `for`, `break`, `continue`, `? :`, bit operators, compound assignment, constants outside functions, text with values, enums, generics or function values, so the compiler's own sources cannot use them yet. The full compiler also supports syntax the seed cannot parse. The test suite demonstrates a compiler using a new `@` definition to change its own generated output, followed by another stable rebuild.

```sh
node am.cjs test
```

This bootstraps from Rust and runs [the compiler suite](../tests/compiler.test.cjs) and [the language rules](../tests/language.test.cjs) with [multi-file and distribution tests](../tests/parts.test.cjs) and [standard library checks](../tests/stdlib.test.cjs). Commit updated compiler sources and the regenerated snapshot together. The original Rust interpreter, with its REPL, SymPy proof mode, sets, lambdas and pattern matching, is preserved at [commit 7ba9268](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/7ba9268520a70f0d56723009b48c03d697496ede). See [build targets](targets.md) for native restrictions. A borrow checker, arbitrary-precision integers and general verification are future work.
