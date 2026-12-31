# AMLang standard library

This reference follows `main`. For the released SDK, see the [v0.1.0 reference](https://github.com/LeaveItToBeaver/algorithmic-mathematics/blob/v0.1.0/std/README.md).

Write `import std.Text`, then call `Text.lines(input)`. Use `import std.Text as T` for a shorter name or `use Text.lines` for an unqualified call. Both Node and the standalone Linux x86-64 SDK resolve these modules relative to the installed compiler. No package manager is needed.

```am
import std.Cli
import std.Numbers
import std.Text

function main(): void {
    let total = 0;
    for (const row of Text.lines(Cli.stdin())) {
        match (Numbers.integer(Text.trim(row))) {
            Ok(n) { total += n; }
            Err(reason) {
                Cli.error(reason + " in " + quote(row) + "\n");
                Cli.exit(2);
            }
        }
    }
    print(total);
}
```

Save as `sum.am`. Run `printf '12\n-3\n' | ./am run sum.am` to print `9`. For the full examples see [review](../examples/review.am), [rollup](../examples/rollup.am) and [rank](../examples/rank.am). [The executable tests](../tests/standard.am) include invalid inputs.

## Recoverable calls

Use [match](../docs/compiler.md#handling-a-failure) or forward these calls to another function with the same return type.

| Call | Success payload | Failure string |
| --- | --- | --- |
| `Numbers.integer(s)` | Safe signed decimal integer | Syntax or range error |
| `Numbers.decimal(s)` | Finite number | Decimal syntax or finite range error |
| `Fs.openText(path)` | Complete UTF-8 contents | Invalid path or unreadable input |
| `Fs.create(path, data)` | `true` after exclusive creation | Invalid path, existing file or write failure |
| `Ranking.select(scores, count)` | Frozen indices in stable order | Count outside zero through input size |

The older `tryInt`, `tryNumber`, `tryRead`, `tryCreate` and `tryTop` record APIs remain available. They require the caller to inspect `ok` manually. File creation never replaces an existing file. A failed write may leave a partial new file.

## Commands and files

| Module | Calls and behavior |
| --- | --- |
| [Cli](Cli.am) | `args()` returns a typed snapshot. `argument(i, fallback)` distinguishes absent and empty values. `hasFlag(flag)` and `option(flag, fallback)` stop at `--`. The first exact option wins, using `--key=value` or `--key value`. A missing value fails. These are independent lookups, with no flag schema. |
| Cli | `env(key, fallback)`, `stdin()`, `input(path)` where `-` reads stdin, `write(text)`, `error(text)` and `exit(0..255)`. Writes add no newline. `print` adds one. `stdin()` consumes all remaining UTF-8 input. |
| Cli | `readLine(maxBytes)` returns a `Line` record with `ok`, `eof`, `value` and `error`. Pass 1 through 1,048,576 bytes, excluding LF or CRLF. Check `ok` before `eof`. A blank line has an empty value with `eof` false. A final unterminated line is returned before EOF. The reader consumes overlong or invalid UTF-8 lines and reports an error, so the next line can be read. |
| [Fs](Fs.am) | `tryRead(path)` returns `{ok, value, error}` for a UTF-8 regular file. `tryCreate(path, data)` returns `{ok, error}`. `readText` and `createText` fail on errors. Creation is exclusive, including when the path already names a symlink. A failed write can leave a partial new file. `entries(dir)` lists names in UTF-16 order. `isFile(path)` follows symlinks. |
| [Path](Path.am) | `basename(path)`, `dirname(path)`, `extension(path)`, `isAbsolute(path)` and `combine(base, child)` use POSIX separators. Extensions include the final dot and suffix. An absolute child replaces the base. These operations leave `..` intact. They do not confine access to a directory. |
| [Process](Process.am) | `run(file, args)` inherits standard streams and returns `{started, ok, status, error}`. `capture(file, args)` discards stdin and stderr and returns `{ok, status, output, error}` with at most 4 MiB of UTF-8 stdout. Both wait for completion and require an explicit path containing `/`. No shell or PATH lookup. Status −1 denotes launch or capture failure. A signal maps to 128 plus its number on Linux. Choose trusted executables. Bound their run time separately. |
| [Http](Http.am) | Optional `get(url)` uses `/usr/bin/curl`. `getWith(curlPath, url)` selects another installation. Returns `{ok, status, body, error}` for a UTF-8 HTTP or HTTPS GET. Status 0 means a transport or adapter error. Only 2xx is successful. No automatic redirects. Limit 15 seconds and 4,194,300 body bytes. URL arguments can appear in process listings. Avoid secrets and untrusted destinations. |

## Mathematics

Import [Math](Math.am) and [Bits](Bits.am). Math uses only `+ - * /` and `sqrt`, which every processor rounds the same way, so a program gets the same bits on every backend and a recorded game replays exactly. Results were compared with 60-digit references. `sin`, `cos`, `exp`, `log`, `asin`, `acos`, `atan`, `cbrt` and `pow` stay within 1 unit in the last place, the others within 2.5.

| Module | Calls and behavior |
| --- | --- |
| Math | `PI`, `TAU`, `E`, `SQRT2`, `LN2`, `LN10`, `EPSILON`, `LARGEST` and `SMALLEST` |
| Math | `sin`, `cos`, `tan` take radians of any size. `asin(x)` and `acos(x)` require −1 to 1. `atan(x)`. `atan2(y, x)` is the angle of a point, from −π to π and 0 for the origin. `sinh`, `cosh`, `tanh` |
| Math | `exp(x)`, `log(x)`, `log2(x)` and `log10(x)` require a positive x. The last two are exact for powers of 2 and 10. `pow(x, y)` requires a positive x unless y is whole, and keeps whole powers up to 64 exact when the result fits. `cbrt(x)`, `hypot(x, y)`, `scale(x, k)` is x · 2^k |
| Math | `round(x)` sends halves away from zero. `trunc`, `ceil`, `fract`, `sign`. `wrap(x, size)` moves x into 0 to size. `floor`, `abs`, `min`, `max` and `sqrt` are builtins |
| Math | `clamp(x, low, high)`, `lerp(a, b, t)`, `inverseLerp(a, b, x)`, `remap(x, a, b, c, d)`, `smoothstep(a, b, x)`, `approach(x, target, step)`, `near(a, b, tolerance)`, `degrees`, `radians`, `turn(a, b)` for the shortest way between two angles, `gcd(a, b)` |
| Bits | `multiply(a, b)`, `add(a, b)`, `rotateLeft(x, n)` and `rotateRight(x, n)` wrap at 32 bits |
| Bits | `count(x)`, `trailingZeros(x)`, `width(x)`, `isPower(x)`, `nextPower(x)` for nonnegative ints up to 53 bits |
| Bits | `mix(x)` scrambles 32 bits. `hash(seed, x)` adds an int to a running hash. Neither is safe for passwords |

A number is always finite. A result outside the range, such as `Math.exp(710)`, fails.

## Strings, dates and numbers

| Module | Calls and behavior |
| --- | --- |
| [Text](Text.am) | `trim(s)` removes surrounding spaces, tabs, CR and LF. `lines(s)` splits LF, removes a final CR per line and suppresses the extra line after a final LF. `split(s, sep)` keeps empty fields. `replaceAll(s, needle, replacement)` is literal. Empty separators and needles fail for split and replacement. `join(items, sep)` is a builtin. |
| Text | `startsWith(s, prefix)`, `endsWith(s, suffix)`, `indexOf(s, needle)` and `indexFrom(s, needle, start)`. Missing positions return −1. `lowerAscii` and `upperAscii` preserve non-ASCII text. `codeUnit(s, i)` uses UTF-16 offsets like `slice`. `character(n)` creates a Unicode scalar. `characters(s)` returns an array of scalar strings. Combining marks remain separate. |
| [Regex](Regex.am) | `find(s, pattern)` returns `{ok, found, start, end, value, error}`. A valid miss has `ok` true and offsets −1. A hit uses leftmost-longest selection and an exclusive end in UTF-16 units. `matches(s, pattern)` tests the whole string and fails for unsupported patterns. See the subset below. |
| [Numbers](Numbers.am) | `tryInt(s)` returns `{ok, value, error}`. `parseInt(s)` fails on invalid input. `intOr(s, fallback)` substitutes a fallback. Decimal digits only, optional leading sign, no whitespace or implicit rounding. The inclusive range is ±9,007,199,254,740,991. `tryNumber`, `parseNumber` and `numberOr` allow fractional and exponent parts. These use finite binary64, with possible rounding and underflow to zero. |
| [Time](Time.am) | `now()` gives Unix milliseconds. Use differences of `monotonic()` readings for elapsed milliseconds or `monotonicMicros()` for elapsed microseconds. Actual clock resolution varies. `isoUtc(ms)` formats timestamps in 1970 through 9999 with three fractional digits. |
| [Random](Random.am) | `next(seed)` advances the Park–Miller stream. `between(seed, low, high)` returns `{seed, value}` in the half-open range, rejecting the short bucket. Seeds and widths are 1 through 2,147,483,646. Intended for repeatable simulations. Never use for secrets. |

### Pattern subset

Use literals, starting `^`, ending `$`, dot (one scalar except CR/LF), `*`, `+`, `?`, bracket sets, negation and ASCII ranges. Use `\\d`, `\\w`, `\\s` in AMLang string literals for ASCII digits, word characters or whitespace. Escaped metacharacters and `\\n`, `\\r`, `\\t` are supported. There are no groups, alternation, backreferences, counted repetitions or lookarounds. The matcher keeps two rows of reachable positions. Limits in UTF-16 units are 262,144 per input, 1,024 per pattern and 2,000,000 for the length product.

## Lists, tables and queues

These work for any type of element, on both targets. In a file with the import, call them as methods: `xs.sortBy(x => x.speed)`. `None` stands for nothing found.

| Module | Calls and behavior |
| --- | --- |
| [Lists](Lists.am) | `filled(count, value)`, `copy(xs)`, `equal(a, b)`, `map(xs, f)`, `filter(xs, test)`, `fold(xs, start, step)`, `toSorted(xs, before)` make something new. |
| Lists | `insert(xs, i, x)`, `remove(xs, i)`, `swapRemove(xs, i)`, `swap(xs, i, j)`, `reverse(xs)`, `extend(xs, more)`, `truncate(xs, size)`, `clear(xs)`, `sort(xs, before)` and `sortBy(xs, key)` change `xs`. Sorting keeps the order of equal elements and takes about n log n comparisons. `swapRemove` puts the last element into the gap, so it is as fast for a long list as for a short one. |
| Lists | `first(xs)`, `last(xs)`, `find(xs, test)`, `least(xs, key)` and `greatest(xs, key)` return an `Option`. `indexOf(xs, x)` and `findIndex(xs, test)` return −1 for nothing. `any`, `all`, `count(xs, test)`. `insertionPoint(xs, x, before)` searches a sorted list by halves. |
| [HashMap](HashMap.am) | `create<K, V>()`, `set(m, key, value)`, `get(m, key)`, `getOr(m, key, other)`, `has`, `remove`, `size`, `clear`. A key is a scalar, text, or a struct or enum made of those. `m.keys` and `m.values` are lists in the order of insertion, except that `remove` moves the last entry into the gap. So a loop over them is fast and visits entries in the same order in every run. `indexOf(m, key)` is the position in both. |
| [HashSet](HashSet.am) | `create<T>()`, `from(xs)`, `add(s, x)` and `remove(s, x)`, which report a change, `has`, `size`, `clear`, `items(s)` |
| [Queue](Queue.am) | `create<T>()`, `add(q, x)`, `take(q)`, `addFirst`, `takeLast`, `first`, `last`, `at(q, i)`, `size`, `clear`. Both ends are fast. Taking from an empty queue fails. |
| [Heap](Heap.am) | `create(before)`, `add(h, x)`, `take(h)`, `first(h)`, `size`, `clear`. Always gives the element that comes before all others. |
| [Pool](Pool.am) | `create<T>()`, `add(p, x)` returns a `Handle`, `remove(p, h)`, `alive(p, h)`, `get(p, h)`, `at(p, h)`, `handleAt(p, i)`, `size`, `clear`. For things that come and go. A handle to something removed stays dead, also after its place is used again. `p.items` has no gaps. Change an item with `p.items[p.at(h)].hp -= 1`. |
| [Grid](Grid.am) | `create(width, height, value)`, `at(g, x, y)`, `set(g, x, y, value)`, `inside(g, x, y)`, `indexAt(g, x, y)`, `fill(g, value)`, `g.cells` row by row |

`Option<T>` is in [Prelude.am](Prelude.am), which every program has without an import. The other functions there are for the compiler.

## Vectors and geometry

Each module has one struct of the same name. Write `import std.Vec2` and `use Vec2.Vec2`, then `(a + b * 0.5).length()`. All of them are plain numbers after compiling.

| Module | Calls and behavior |
| --- | --- |
| [Vec2](Vec2.am) and [Vec3](Vec3.am) | `+`, `-`, `* number`, `/ number`, `dot`, `cross`, `length`, `lengthSquared`, `distance`, `distanceSquared`, `normalized`, `limited(a, size)`, `lerp(a, b, t)`, `project(a, b)`, `reflect(a, normal)`, `times`, `least`, `greatest`, `near(a, b, tolerance)`, `of(k)`. Constants `ZERO` and `ONE`, `RIGHT` and `UP` in two dimensions, `X`, `Y` and `Z` in three. |
| Vec2 | `rotated(a, angle)`, `angle(a)`, `fromAngle(angle)`, `perpendicular(a)`, `floored(a)` |
| [Vec4](Vec4.am) | `+`, `-`, `*`, `of(v, w)`, `xyz(a)`, `dot`, `lerp`, `near` |
| [Quat](Quat.am) | Rotations. `around(axis, angle)`, `euler(yaw, pitch, roll)`, `rotate(q, v)`, `a * b` turns by b first, `conjugate`, `normalized`, `slerp(a, b, t)`, `IDENTITY` |
| [Mat4](Mat4.am) | `translation`, `scaling`, `rotation`, `compose(position, turn, scale)`, `a * b` does b first, `point(m, p)`, `direction(m, d)`, `apply(m, v)`, `transposed`, `inverse`, which is `None` for a flat matrix, `lookAt(eye, target, up)`, `perspective(fov, aspect, close, far)`, `orthographic`. y is up, the camera looks along −z and depth goes from 0 to 1. |
| [Rect](Rect.am) | `Rect(x, y, width, height)`, `between(a, b)`, `around(center, w, h)`, `holds(r, p)`, `overlaps(a, b)`, `intersection`, `union`, `moved`, `grown`, `center`, `right`, `bottom`, `area` |

### Geometry and color

`import std.Geometry as G` provides immutable `G.Vec2(x, y)`, `G.Vec3(x, y, z)` and `G.Rect(left, top, right, bottom)` records for data in binary32. Components round to finite `f32` values at construction. `G.add2` and `G.add3` return new vectors. `G.dot2` and `G.dot3` return `f64`. `G.containsPoint(rect, point)` accepts a `Vec2` and includes the left and top edges, excluding the right and bottom. Empty or reversed bounds contain no points. For calculations use the modules above. They are values, have operators and keep the precision of `number`.

`import std.Color` provides `Color.Rgba(r, g, b, a)` with four checked `u8` channels. `Color.pack(pixel)` returns a `u32` with red in the highest byte and alpha in the lowest. `Color.unpack(word)` reverses this operation. For example, `Color.pack(Color.Rgba(18, 52, 86, 120))` yields `305419896`. See the [palette example](../examples/palette.am).

## Bytes and files

`Bytes` is a fixed amount of memory for files, pixels, sound and network messages. It is a type of its own that needs no import. `import std.Bytes` brings what follows.

| Module | Calls and behavior |
| --- | --- |
| [Bytes](Bytes.am) | `make(size)` gives zeros, `of([1, 255])` the given bytes. `b[i]` reads a byte, `b[i] = value` and `b[i] += 1` write one from 0 to 255, `len(b)` is the size and `for (const x of b)` visits every byte. |
| Bytes | `u8`, `u16`, `u32`, `u64`, `i8`, `i16`, `i32`, `i64`, `f32` and `f64`, as in `b.u32(at)`, read a number at any index, lowest byte first. `setU8` to `setF64`, as in `b.setU32(at, value)`, write one. `u16be`, `u32be`, `setU16be` and `setU32be` have the highest byte first. Every call checks the bounds and that the value fits. `u64` and `i64` give an `int` and fail for a number outside its range. |
| Bytes | `span(b, from, to)` is a view of the same memory. `copyOf(b, from, to)`, `copy(b, at, from)`, `grown(b, size)`, `fill(b, from, to, value)`, `fill32(b, at, count, value)` and `same(a, b)` do what their names say. |
| Bytes | `fromText(s)` encodes UTF-8. `toText(b)` returns a `Result` and refuses bytes that are no UTF-8. |
| [Fs](Fs.am) | `openBytes(path)` and `writeBytes(path, data)`, `writeText(path, text)`, `rename(from, to)`, `remove(path)`, `makeFolder(path)`, `removeFolder(path)`. All return a `Result` with a reason such as `cannot open x: no such file or folder`. Writing replaces a file only once the new content is complete. |
| [System](System.am) | Linux system calls for programs that need more than files: `open`, `close`, `receive`, `send`, `readAll`, `writeAll`, `connect(path)` to a Unix socket and `poll(file, milliseconds)`. A result below zero is an error code and `reason(code)` explains it. On Node only the calls for files work. |

Reads and writes of `Bytes` run in native loops on Linux.


## Algorithms and trials

A program can compare the methods of its own algorithms. See [the guide](../docs/adaptive.md#judge-methods-inside-a-program) and the example [common](../examples/common.am).

| Module | Calls and behavior |
| --- | --- |
| [Algorithms](Algorithms.am) | `inspect(f)` takes the name of an algorithm and gives an `Algorithm<I, O>` with `name`, `whole`, `reference` and `variants`. `family.methods()` lists the reference and then the variants. |
| Algorithms | A `Method<I, O>` has a `name`, `accepts(input)`, `run(input)` and `attempt(input, limit)`, which returns `Result<O, Fault>`. A `Fault` is `Refused`, `OutOfSteps` or `Failed(message)`. Several parameters are one tuple, as in `m.run((xs, key))`. |
| Algorithms | `pin(name, method, note)` creates a `Revision<I, O>` with `name`, `version`, `method` and `note`. `revise(previous, method, note)` returns the next version. |
| [Rules](Rules.am) | Build an `Expr` with `input(index)`, `literal(value)`, `add`, `sub` and `mul`. Build a `Predicate` with `always()`, `less`, `equal`, `both` and `either`. Both expose `nodes: List<Node>` in postfix order. |
| Rules | `compile(name, arity, guard, body)` and `revise(previous, guard, body)` return `Result<Program, string>`. Inspect `name`, `version`, `arity`, `guard`, `body` and `steps`. Call `inspect()` for a fresh editable `Definition` or `method.attempt(inputs, steps)` on its `Method<List<int>, int>`. [Limits and example](../docs/adaptive.md#build-a-rule-at-run-time). |
| [Trial](Trial.am) | `agreement(reference, methods, inputs, limit, patience)` compares answers. It returns `Err` if the reference fails, else an `Agreement` with `methods`, `outcomes` and `excluded`, the number of inputs that the reference refused. `fastest(judged)` gives positions in `methods`, without those that were ever wrong or failed. |
| Trial | `score(methods, inputs, points, limit, patience)` adds up `points(input, answer)`. `highest(scores)` gives positions, the best first. |
| Trial | `timed(run, input, patience)` is the time of one call in microseconds, the least of three measurements that take at least `patience` microseconds each. |

## Collections and algorithms

Integer and string builders, string maps and string sets are mutable handles. Aliases share edits. Conversion to a typed array creates an immutable snapshot. Later writes leave that snapshot unchanged. Typed arrays can nest, as in `Array<Array<int>>`, and hold any [data](../docs/compiler.md#data-in-arrays), such as `Array<Body>`. A body with `let` scalar fields keeps its identity and shares updates. Use a [`List<T>`](../docs/compiler.md#lists) for anything else and for whatever changes.

| Module | Calls and behavior |
| --- | --- |
| [Arrays](Arrays.am) | `at<T>(items, index)`, `first<T>(items)` and `last<T>(items)` return `Option<T>` for typed snapshots. An index at or past the end yields `None`. The index must be a `uint`. For an empty literal, specify the type as in `Arrays.first<int>([])`. |
| [Arrays](Arrays.am) | `strings()`, `appendString(b, s)`, `toStrings(b)` and the corresponding `ints()`, `appendInt(b, n)`, `toInts(b)`. `intAt(b, i)` and `setInt(b, i, n)` check the existing bounds. `range(start, end)` counts up, excluding the end. `reversed(items)` returns reversed integers. `slice(xs, start, end)` preserves typed snapshots. |
| Arrays | `filled(count, value)` creates an `IntBuffer` with that many copies of a checked integer. `len(b)`, `b[i]`, `b[i] = value` and compound updates like `b[i] += delta` work on buffer variables and on read-only buffer fields of a variable, such as `bodies.x[i] = 0`. A `let` field must be bound to a local first. Indexed writes require an existing slot. `swap(b, i, j)` exchanges two elements. It checks both indices before either write and moves the stored values unchanged, including negative zero. |
| Arrays | `chunks(values, width)` splits an integer snapshot into consecutive rows of that width, such as `Array<Array<int>>` pairs. The width must be positive and divide the length. Each row is its own immutable snapshot. |
| [Map](Map.am) | For text only. [HashMap](HashMap.am) takes any key and keeps the order of insertion. |
| Map | `create()`, `set(m, key, value)`, `get(m, key, fallback)`, `has(m, key)`, `size(m)`, `remove(m, key)` and `keys(m)`. Keys and values are strings. Empty values remain distinct from missing keys. Keys are sorted by UTF-16 code units. |
| [Set](Set.am) | `create()`, `add(s, value)`, `remove(s, value)`, `size(s)`, `has(s, value)` and `values(s)`. Add and remove report a change. `unique(items)` returns sorted unique strings. |
| [Stats](Stats.am) and [Search](Search.am) | `Stats.sum(xs)`, `Stats.maximum(xs)`, `Stats.countEqual(xs, n)` and `Search.indexOf(xs, n)` accept integer snapshots. Maximum needs a nonempty array. Search returns the first index or −1. |
| [Ranking](Ranking.am) | `position(scores, item)` gives the zero-based rank of a valid index. `top(scores, count)` returns the best original indices, highest score first, with stable input order on ties. Count must be between zero and the array length. `tryTop` returns `{ok, indices, error}` for callers that want to recover from an invalid count. |
| [Spatial](Spatial.am) | `nearbyPairs(xs, ys, radius)` returns every pair `[i, j]` with `i < j` whose Euclidean distance is at most the radius, ordered by `i`, then `j`. Body `k` is at `(xs[k], ys[k])` in two `IntBuffer`s of equal length. Coordinates may repeat. The radius is at most 1,048,576. A scene whose coordinates differ by more than the safe integer range fails. `nearbyFlat(xs, ys, radius)` returns the same pairs in the same order as one `Array<int>`, `i0, j0, i1, j1, ...`, without a snapshot per pair. See the grid below. |

### Buffer transfers and slices

`Arrays.toInts(b)` and `Arrays.toStrings(b)` take a copy while preserving the builder. `Arrays.drainInts(b)` and `Arrays.drainStrings(b)` hand the current backing storage to a typed snapshot. Every alias sees an empty builder ready for reuse. The transfer in each runtime avoids an element-by-element copy. A snapshot leaving a Node library can still incur a copy at the JavaScript boundary. An algorithm can drain only an integer scratch buffer it allocated itself.

```am
import std.Arrays
import std.Slices

function sample(): Option<int> {
    const input = Arrays.filled(3, 5);
    const saved = Slices.all(Arrays.drainInts(input));
    Arrays.appendInt(input, 99);
    match (Slices.window(saved, 1, 3)) {
        Some(pair) { return Slices.at(pair, 0); }
        None { return None; }
    }
}
```

[Sizes and offsets](Slices.am) use `uint`. `Slices.all(xs)` returns a `Slices.Slice<T>` over a typed snapshot. `Slices.window(s, start, end)` returns an optional subrange relative to `s`. The end is exclusive. Empty ranges are valid. `Slices.at(s, index)` returns an optional element. Invalid bounds, including reversed bounds passed to the public record constructor, give `None`. A window keeps its entire source alive. Use `Slices.copy(s)` to obtain an optional independent array containing just those slots. It still shares the records in those slots. [Frame playback](../examples/frames.am) exercises both storage transfer and range lookup.

### Stable ranking

`Ranking.snapshot(scores)` validates a JS array once for reuse with `select`, `top` or `position` from the same compiled library. See the [host example](../docs/targets.md#retaining-a-leaderboard).

`Ranking.top` chooses a strategy in AMLang. On ascending scores it visits equal-score runs from the end while keeping the original order inside each run. When the last K scores all beat the first K, it can initialize the heap at the end and still compare every earlier item. Otherwise it starts with insertion for short lists or a descending prefix, and with a heap for larger disordered prefixes. Heavy insertion work triggers a switch to a heap containing the already admitted indices. Earlier tied indices always win. See [measurements](../benchmarks/README.md#checked-feed-ranking) for the difference between library and compiler optimizations.

### Nearby pairs

`Spatial.nearbyPairs` and `Spatial.nearbyFlat` are checked algorithms that share two implementations, `allPairs` and `gridPairs`. The reference compares all pairs. The `grid` variant handles two or more bodies. Cells are at least the radius wide with boundaries at multiples of the cell size. Sparse scenes double the size until at most 4n + 16 cells cover them. Each body visits only the 3 × 3 neighborhood of its cell, then a stable counting sort restores the reference order. Checked execution runs both implementations and compares the pairs on every call, so it costs more than all pairs alone. Only a Node build with `--trust-variants` skips the comparison. The Linux SDK always checks. [The adaptive guide](../docs/adaptive.md#nearby-pairs) shows how `compete` and `verify` test it.

## Bounded file and CSV input

`Fs.readChunk(path, offset, maxBytes)` accepts a regular file, a byte offset starting at zero and a window from 4 through 1,048,576 bytes. Use `chunk.next` for the next offset. On success `value` contains whole UTF-8 scalars. A successful empty window sets `eof`. Check `ok` first. Failure leaves the offset unchanged and sets `error`. The file is reopened for each read. Use a stable input file, since concurrent edits can mix versions. Offsets inside a character, invalid UTF-8, invalid windows and offsets beyond the file fail.

For CSV, initialize a batch with `Csv.start()`. Pass it to `Csv.feed(batch, chunk.value, chunk.eof, limit)` on each read, including EOF. Stop on a nonempty `error`. For each string in `records`, use `Csv.next(raw, 0)` and check `row.ok` to validate fields. The framer preserves quoted newlines, doubled quotes, split CRLF and blank records. The final call emits any unterminated last line and reports unclosed quotes. Never feed a completed batch again.

The record limit is 1 through 1,048,576 UTF-16 units excluding the outer line terminator. Windows are at most 1,048,576 units. Keep only the current batch. Memory for input depends on window and record bounds, while the client's accumulated results may keep growing. Tiny chunks can repeatedly copy the unfinished prefix. [rollup.am](../examples/rollup.am) uses 64 KiB file windows and a limit of 1,048,576 UTF-16 units per row. Its stdin path still reads the entire stream. `Cli.readLine` is available for line protocols and `Cli.write` reports a broken output pipe as a short write.

## Structured data

`Csv.next(source, offset)` reads one [CSV](Csv.am) record. Start at 0, check `row.ok`, use `row.fields` and advance to `row.next`. Stop at the input length. A call at the end returns zero fields. A blank record has one empty field. Errors include the offset. Quoted fields may contain commas, doubled quotes and line breaks. Outside quotes, CRLF, CR and LF terminate records. `Csv.format(fields)` writes one record without a terminator. Add the newline yourself. Formatting does not neutralize spreadsheet formulas.

`Json.tryParse(source)` returns a [Document](Json.am) with `ok`, `kind`, `raw`, `keys`, `values` and `error`. `Json.parse` fails on invalid input. Kinds are `object`, `array`, `string`, `number`, `boolean` and `null`. Child values remain JSON text, preserving number spellings. Use `Json.get(doc, key)` on objects or `doc.values[i]` on arrays. A missing key returns an empty string, distinct from the JSON tokens `""` and `null`. Parse nested values on demand.

```am
import std.Json

function main(): void {
    const doc = Json.parse("{\"name\":\"Ari\",\"scores\":[7,10]}");
    const scores = Json.parse(Json.get(doc, "scores"));
    print(Json.asString(Json.get(doc, "name")));
    print(Json.asInt(scores.values[1]));
    print(Json.object(["name", "scores"], [quote("Ari"), scores.raw]));
}
```

`Json.asBoolean`, `Json.asString`, `Json.asNumber` and `Json.asInt` require the expected kind. Integer conversion rejects decimals, exponents and out-of-range values. `Json.array(tokens)` and `Json.object(keys, tokens)` validate each raw token. Use `quote(s)` for string values. Duplicate keys, unpaired surrogates, malformed escapes and more than 64 nested containers are rejected.

## Boundaries

The standard library targets Node and the standalone Linux SDK. The separate Rust emitter, Python and Wasm paths cover a smaller subset. Check the actual target build before relying on a module. Whole-file and whole-stdin APIs require memory proportional to the input. See [sharing and lifetime](../docs/compiler.md#sharing-and-lifetime) for mutable handles and immutable snapshots. The preview has no resource sandbox or general ownership analysis.
