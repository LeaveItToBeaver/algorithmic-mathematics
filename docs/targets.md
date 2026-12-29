# Build targets and interop

All commands start in the repository root. Build outputs must be new paths. Keep the original sources and use a fresh temporary directory for each experiment.

| Target | Coverage | Execution dependency |
| --- | --- | --- |
| [Standalone SDK](native.md) `am build` | Native compiler, records, dynamic lists, checked algorithms and tests | Linux x86-64 executable |
| Node driver `run`, `build` | Full compiler preview, dynamic values and legacy math subset | Node |
| `library` | Node functions from a root `export` declaration | Node |
| `native` | Checked integer subset, selected strings, arrays, immutable records, algorithms and control flow | Host executable, no Node |
| `wasm` | Native subset with exported scalar interfaces | A WebAssembly host |
| `python` | Native subset with exported scalar interfaces | Python 3 and its standard ctypes library |

### Node

```sh
node am.cjs library examples/search.am search.cjs
node -e 'const {hasValue} = require("./search.cjs"); console.log(hasValue([1,2,3], 2))'
```

Declare exports at the top of the source, e.g. `export first, second`. A library can omit the entry point. Loading it never calls `main`. The generated wrapper enforces arity and declared input types, including snapshots of typed arrays. Plain `Array` is shared. Avoid untyped boundaries when consuming external data.

A library accepts integer widths through 32 bits as JavaScript numbers within the declared range, rounds `f32` inputs with `Math.fround` and accepts a one-scalar string for `char`. An `Option<T>` becomes the checked payload or `null` for `None`, as a result and as an argument. Test `value === null` to distinguish absence from `false`, `0` or an empty string. Typed arrays inside `Some` are frozen on export.

For `i64` and `u64`, pass JavaScript `bigint` values or safe integer numbers. Wide results are always `bigint`. The wrapper rejects unsafe numbers and strings. Supply tuples as arrays of exactly the declared length. The library copies and validates inputs, and freezes exported tuples and nested typed snapshots. Access a member of an exported enum through its library, for example `r.Action.Jump`. Strings, lookalikes and members of other enums fail validation. A member with a payload is a factory, for example `game.Event.Move(1.5, 2)`. The returned value has a tag and a frozen `values` array. The factory checks the payload count and every value. A struct argument can be any object with the fields of the struct, which are read once, checked and copied. An exported struct also has a constructor, for example `game.Vec2(1, 2)`. Record arguments nested inside structs, tuples, arrays and enum payloads must also come from this library. Returned records use frozen public field names even inside an `Option` or `Result`. Generic constructors and functions are templates. Export a concrete wrapper for JavaScript.

```sh
./am library examples/replay.am replay.cjs
node -e 'const r = require("./replay.cjs"); console.log(r.replay([[9007199254740993n, r.Action.Jump]]))'
```

Generic functions are available to AMLang importers. Export a concrete wrapper for JavaScript. The library emitter omits unspecialized definitions. A library cannot share a `List`, a function value or a record with a field that can change, because JavaScript could then break what the compiler has checked.

Exported immutable record results become frozen objects with ordinary JavaScript field names. Use the constructor exported by the same library for a record argument. A caller cannot substitute a lookalike plain object. A typed input array is checked and copied. Typed output arrays are frozen.

```sh
node am.cjs library std/Ranking.am ranking.cjs
node -e 'const r = require("./ranking.cjs"); console.log(r.tryTop([8, 11, 8], 2))'
```

The returned object has `ok` set to true, `indices` equal to `[1, 0]` and an empty `error`. The library validates each score. The separate Rust emitter, Wasm and Python bridges do not implement the new standard-library host operations.

#### Retaining a leaderboard

After building `ranking.cjs` above, run the [leaderboard client](../examples/leaderboard.cjs) from the checkout.

```sh
node examples/leaderboard.cjs ./ranking.cjs 2 < examples/feed.ndjson
```

It accepts one JSON object per line with string `id` and safe integer `score`. It returns a frozen array of copied, frozen rows. Later source edits and reordering leave prior selections intact. This small batch client reads all stdin. The AMLang [rank CLI](../examples/rank.am) reads newline-delimited JSON in one batch and preserves other fields.

For repeated queries use `const saved = ranking.snapshot(scores)` then `ranking.select(saved, count)`. A typed array already validated by this library can be reused. Ordinary arrays and arrays from another library get checked and copied. Invalid arguments throw before the function runs. Each exported `Result<T, E>` is a frozen object containing either `{ok:true, value}` or `{ok:false, error}`. Check `ok` explicitly in JavaScript. An out-of-range integer count yields the latter, which the client translates to a RangeError. A fractional count or score fails argument validation. On success, indices refer to the input order at snapshot time. Keep a matching copy of any associated data.

Node 22 and 24 are the tested hosts. Treat generated libraries and opaque handles as instance-specific. Recompile consumers when updating the compiler. Only the documented public fields and signatures are intended for consumers. The internal result encoding, native runtime representation and generated code are implementation details.

### Native executables via Rust

```sh
node am.cjs check examples/stats.am --strict
node am.cjs native examples/stats.am stats
./stats
```

The native emitter consumes the same typed IR as the Node emitter, writes temporary Rust and invokes `rustc --edition=2024 -O -C overflow-checks=yes`. It uses safe Rust for program logic. An explicit `function main()` is required. The ABI for ordinary AMLang calls stays internal.

Bounded integers, `f32`, `char`, enums, tuples and `Option` are available on Node and the standalone Linux SDK. The Rust emitter and its Python and Wasm bridges retain their smaller subset. A generic call can be compiled if its concrete signature and body stay in that subset. Bridge exports must be concrete. Use explicit parameter and result types, immutable records, `int`, `uint`, `boolean`, `string`, `void` or `Array<int>`. Integer operations enforce the Node safe-integer range. Integer arrays share immutable storage. Element reads borrow local buffers. `len`, `sorted`, `isSorted`, `half`, scalar `text`, `arg`, `assert` and scalar `print` work in this subset. Host builds have been exercised on x86-64 Linux. This Rust-based path uses the Node driver. The independent AMD64 path also supports the dynamic constructs used by the compiler itself.

The native subset excludes dynamic values, floating-point division and powers, most string operations, general array mutation, mutable records and legacy case expressions. The emitter visits the whole program, including unused functions. Unsupported code can fail in the emitter or rustc. It never switches to JS automatically. `check --strict` checks types, while a successful target build is the portability check. Tests run on Node and are omitted from compiled applications. Native failed checks cause a nonzero exit.

### WebAssembly

```sh
rustup target add wasm32-unknown-unknown
node am.cjs wasm examples/gcd.am gcd.wasm
node -e 'const bytes = require("node:fs").readFileSync("gcd.wasm"); const {exports: api} = new WebAssembly.Instance(new WebAssembly.Module(bytes)); console.log(api.am_gcd(48n, 18n))'
```

Exported names carry an `am_` prefix. Pass and receive i64 values as JS BigInts. Booleans use 0 and 1. Invalid inputs and failed contracts trap. No string or array ABI, filesystem bridge or browser runtime is supplied.

### Python

```sh
node am.cjs python examples/gcd.am number_theory
python3 -c 'import number_theory as am; print(am.gcd(48, 18))'
```

This builds a new package directory with a native shared library and Python wrapper for the host. Import it from its parent directory. The wrapper checks arity, Python scalar types and representable ranges before crossing into the shared library. Name exports using ordinary public Python identifiers. Rebuild for each platform.

The two library ABIs support `int`, `uint` and `boolean` parameters and results. The generated Rust wrapper declares the exported symbol explicitly. There are no raw pointers in the user ABI. In Python a caught Rust panic maps to an out-of-range sentinel, which the wrapper turns into `ValueError`. The default Rust panic hook can still print a message. Fatal process errors such as stack exhaustion cannot be caught this way. Use trusted code only.
