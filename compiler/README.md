# AMLang compiler preview

Start with ordinary functions, loops and arrays. Add types and contracts where a value has to satisfy a particular rule. The [compiler](compiler.am) uses the same syntax as the [examples](examples).

[Adaptive algorithms](ADAPTIVE.md) · [Targets and interop](TARGETS.md) · [Language charter](../DESIGN.md)

## First run

Use Node.js 22 or 24 and Rust with edition 2024 support. Tested on Linux with Node 24 and rustc 1.90. Run these commands from the repository root. No npm install or Cargo dependencies are needed for the compiler.

```sh
node am.cjs bootstrap
node am.cjs run compiler/examples/hello.am Jason
node am.cjs run compiler/examples/gcd.am
node am.cjs run compiler/examples/cart.am
node am.cjs run examples/Main.am
```

Expected program output, in order

```text
Hello, Jason!
6
Total in cents: 900
175
```

`run`, `check` and `build` automatically bootstrap on first use. After that, they use the installed compiler in `compiler/out/amc.cjs`. Run `rebuild` after editing compiler source. Keep the compiler sources and runtime trusted. The seed is a small translator for trusted input, and compiled programs run with Node's file access and process privileges.

```sh
node am.cjs check compiler/examples/cart.am
node am.cjs build compiler/examples/cart.am cart.cjs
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
| `number` | Finite JavaScript binary64 number |
| `boolean`, `string` | Boolean and text values |
| `Array<T>` | Immutable scalar snapshot. Elements can be `int`, `uint`, `number`, `boolean` or `string` |
| `Array` | Mutable list with dynamically typed elements and checked indexing |
| `void` | No return value |
| `record Point(x: int, y: int);` | Named record with two read-only fields |

The compiler infers local types from initializers when possible. Unannotated parameters and returns are dynamic. A typed function returning a value must return on every path. Known type conflicts, invalid calls, immutable assignments and unknown names are compile errors. Checks that depend on a runtime value, including numeric ranges, can fail at runtime. For example, use `let ratio: number = 0;` if you plan to assign fractions. An integer literal by itself infers `int`.

Integer literals and integer addition, subtraction, multiplication and remainder use checked safe-integer results. The dynamic path also checks these operations when both runtime operands are integers. Division, powers and floating-point operations use binary64 arithmetic on Node. A typed integer boundary checks the final value. Intermediate precision can be lost with floating-point arithmetic.

Record fields are read-only unless declared with `let`, as in `record Cursor(let index: uint);`. A write to `cursor.index` checks the field type. Collections and records can be shared. A fixed binding or read-only field can still hold a mutable array. Node builds rely on the JS garbage collector. The native subset uses Rust, including shared immutable storage for integer arrays. It has no ownership or lifetime checker, concurrency guarantees or sandbox. Run only code you trust.

Contracts use `requires(condition)` and `ensures(condition)` after the signature. The latter can read `result`. Multiple clauses are checked in declaration order. Calls in contracts are restricted to selected pure builtins. A successful runtime check covers the actual call only.

### Check, inspect and test

```sh
node am.cjs check compiler/examples/ledger.am --strict
node am.cjs ir compiler/examples/ledger.am
node am.cjs test compiler/examples/ledger.am
```

`check` also examines straight-line statements before the first control-flow boundary in each function. A direct call such as `withdraw(100, 150)` in the ledger example fails its second precondition at check time. The conservative evaluator tracks immutable scalar constants, selected integer operations and typed list lengths. It can also reject known negative unsigned inputs, integer overflow and out-of-range constant indices. Unknown facts retain runtime checks. This extra analysis runs in the check command. It never runs user functions. `--strict` additionally rejects dynamic bindings, parameters, expressions and bare arrays, with an exception for the entry point's implicit return type.

`ir` prints the typed program as JSON. This is an experimental inspection format. Expressions carry a kind, type, value, starting UTF-16 offset and child arguments. Functions retain their source path for diagnostics, including imported modules. Only share raw IR if the paths and source details are appropriate to share. Function records carry their body, parameters, preconditions, postconditions and variants. The `scan` field identifies a recognized search loop. It is empty for other bodies.

Write a test beside a function with `test exampleName { assert(1 + 1 == 2); }`. The file-specific test command runs root tests in order, continues after an assertion failure and exits nonzero if any fail. It skips main. Running `node am.cjs test` without a filename runs the compiler's own suite.

### Original AMLang syntax

The compiler also accepts earlier `@Name(args) := expression` definitions, recursive calls, `let x = value in body`, and lazy case expressions. The old `@Main()` entry prints its result. See [the original module example](../examples/Main.am). New programs can use the function syntax throughout.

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

Use `import std.Stats` followed by `use Stats.sum, Stats.maximum, Stats.countEqual`. The [search module](../std/Search.am) exports `indexOf`. Standard modules are resolved next to the driver, independently of the caller's working directory. See [stats.am](examples/stats.am). The [adaptive guide](ADAPTIVE.md) covers `half`, `sorted`, `isSorted`, `lowerBound` and [automatic lookup indexes](ADAPTIVE.md#when-a-loop-becomes-an-index).

A sibling file named `Stats.am` can start with `module Stats` and `export Mean` before defining `Mean`. In the caller write `import Stats as S` then `use S.Mean` before the first definition. Call `Mean(xs)` directly. Import aliases are optional. The compiler rejects cycles, duplicate symbols and references to private functions. The current module interface exports functions with builtin or dynamic types. See the original [five-file example](../examples/Main.am).

## How bootstrapping works

1. `node am.cjs bootstrap` builds [seed.rs](seed.rs) with rustc. It reuses the original [Rust lexer](../src/lexer.rs) and translates the small, JS-compatible subset used to implement the compiler into a stage 1 compiler.
2. Stage 1 compiles `compiler.am` into stage 2. The AMLang code handles lexing, module resolution, recursive descent and precedence parsing, checking, typed trees and JavaScript generation. The driver also passes those trees to the native emitter and optional static analysis. It collects signatures before checking bodies so forward references work.
3. Stage 2 compiles the same file into stage 3. The driver links the same [runtime](runtime.cjs) to both. It installs stage 2 only if the bytes agree. Build products are ignored by Git.
4. `node am.cjs rebuild` starts from that installed compiler and repeats the process without invoking Rust. The driver and runtime remain JavaScript. A matching rebuild establishes reproducibility for this source and environment. It cannot establish semantic correctness.

### Changing the compiler

Add support for new syntax first, and rebuild before using the syntax in the compiler. To retain a clean Rust bootstrap, keep `compiler.am` in the seed subset or update the seed too. The seed supports positional records, functions, simple annotations, `const`, `let`, explicit returns, parenthesized `if` and `while` tests, indexing and JS-compatible expressions. Avoid relying on unchecked JS behavior in the seed. The full compiler also supports syntax the seed cannot parse. The test suite demonstrates a compiler using a new `@` definition to change its own generated output, followed by another stable rebuild.

```sh
node am.cjs test
CARGO_TARGET_DIR="$(mktemp -d)" cargo test --locked
```

The first command bootstraps from Rust and runs [the compiler suite](test.cjs). The second covers the original Rust interpreter. The two paths currently share a subset of AMLang syntax. The Rust interpreter remains available for the REPL, SymPy proof mode, sets, lambdas and pattern matching. See [build targets](TARGETS.md) for native restrictions. A borrow checker, arbitrary-precision integers and general verification are future work.
