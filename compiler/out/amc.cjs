"use strict";
// Linked into each Node executable. All source-level names live under am_.
const $fs = require("node:fs");
// The last failure of the program itself. See $attempt.
let $failure;
function am_fail(message) { throw $failure = new Error(String(message)); }
function $run(main) {
    try { main(); }
    catch (error) {
        if (process.env.AMLANG_DEBUG) throw error;
        console.error(error.message);
        process.exitCode = 1;
    }
}
// console.log shows negative zero as -0, unlike text and the Linux target.
function am_print(value) {
    if (typeof value === "bigint") return console.log(String(value));
    console.log(value === 0 ? 0 : value);
}
function am_read(path) { return $fs.readFileSync(path, "utf8"); }
function am_arg(i) { return process.argv[2 + i] ?? ""; }
function am_text(value) { return String(value); }
function am_quote(value) { return JSON.stringify(value); }
function am_list(...items) { return items; }
function am_len(xs) {
    if ($Handle.is(xs) && xs.$type === "IntBuffer") return $store(xs).length;
    if ($Handle.is(xs) && xs.$type === "Bytes") return $store(xs).byteLength;
    return $seq(xs).length;
}
function am_push(xs, x) {
    $check(xs, "List", "push");
    if ($Typed.of(xs)) am_fail("cannot mutate typed array");
    $checkEdge(xs, x);
    xs.push(x);
}
function am_pop(xs) {
    if (!$check(xs, "List", "pop").length) am_fail("cannot pop an empty list");
    if ($Typed.of(xs)) am_fail("cannot mutate typed array");
    return xs.pop();
}
function am_slice(xs, start, end) {
    const value = $seq(xs).slice(start, end);
    const ty = $Typed.of(xs);
    // The elements of a typed snapshot were checked when it was made.
    return ty ? $typed(value, ty) : value;
}
function am_contains(xs, x) { return $seq(xs).includes(x); }
function am_join(xs, sep) { return $check(xs, "List", "join").join(sep); }
function am_sqrt(x) { return Math.sqrt(x); }
function am_abs(x) { return Math.abs(x); }
function am_floor(x) { return Math.floor(x); }
function am_min(x, y) { return Math.min(x, y); }
function am_max(x, y) { return Math.max(x, y); }

function $seq(xs) {
    if (typeof xs === "string" || Array.isArray(xs)) return xs;
    am_fail("expected List or String");
}
function $at(xs, i) { return $index($seq(xs), i); }
// Strings and dynamic lists. Typed snapshots use $item and integer buffer
// storage uses $word, so each helper sees few array shapes and V8 keeps its
// loads monomorphic. All of them apply the same bounds check.
function $index(xs, i) {
    if (!Number.isInteger(i) || i < 0 || i >= xs.length)
        am_fail("index out of bounds: " + i);
    return xs[i];
}
// A typed snapshot cannot hold undefined, so reading it means the index was
// negative, fractional or past the end. The same test on buffer storage made
// the sparse collision query slower, so $word keeps the explicit comparison.
function $outside(i) { am_fail("index out of bounds: " + i); }
function $item(xs, i) {
    const value = xs[i];
    if (value === undefined) $outside(i);
    return value;
}
function $word(xs, i) {
    if (!Number.isInteger(i) || i < 0 || i >= xs.length) $outside(i);
    return xs[i];
}
// A List of numbers or references is a plain array that only compiled code
// holds. A struct is returned as its first piece with the rest in slots.
function $list() { return []; }
function $append(xs, value) { xs.push(value); }
function $cut(xs, size) {
    if ($Handle.is(xs)) xs = $store(xs);
    if (size < xs.length) xs.length = size;
}
const $numbers = new Float64Array(256), $others = [];
function $setWord(xs, i, value) {
    if (!Number.isInteger(i) || i < 0 || i >= xs.length) am_fail("index out of bounds: " + i);
    xs[i] = value;
}
// Buffer access in a loop that binds the storage. The index is a sum, product
// or remainder of integers that nobody has checked yet. One comparison settles
// that it is in range. Otherwise find out which check it fails.
function $badIndex(i) {
    $uint($int(i), "buffer index");
    $outside(i);
}
function $badValue(i, value, where) {
    $uint($int(i), "buffer index");
    $real(value, where);
}
function $wordAt(xs, i) {
    if (!(i >= 0 && i < xs.length)) $badIndex(i);
    return xs[i];
}
function $setWordAt(xs, i, value) {
    if (!(i >= 0 && i < xs.length)) $badIndex(i);
    xs[i] = value;
}
// A Bytes is a DataView. A kind is the width of an integer, plus 16 if it is
// signed. See compiler/frontend/System.am.
function $range(b, at, width) {
    if (!(at >= 0 && at + width <= b.byteLength)) $badIndex(at);
}
function $noFit(value, kind) {
    am_fail(value + " does not fit in " + (kind > 16 ? "an int" : "a uint") + (kind & 15) * 8);
}
function $long(high, low) {
    const value = high * 4294967296 + low;
    if (!Number.isSafeInteger(value)) am_fail("the 8 bytes hold no int");
    return value;
}
function $load(b, at, kind) {
    $range(b, at, kind & 15);
    switch (kind) {
        case 1: return b.getUint8(at);
        case 2: return b.getUint16(at, true);
        case 4: return b.getUint32(at, true);
        case 17: return b.getInt8(at);
        case 18: return b.getInt16(at, true);
        case 20: return b.getInt32(at, true);
        case 8: return $long(b.getUint32(at + 4, true), b.getUint32(at, true));
        case 24: return $long(b.getInt32(at + 4, true), b.getUint32(at, true));
    }
    am_fail("unknown kind of integer");
}
function $put(b, at, kind, value) {
    $range(b, at, kind & 15);
    switch (kind) {
        case 1: if (value < 0 || value > 255) $noFit(value, kind); b.setUint8(at, value); return;
        case 2: if (value < 0 || value > 65535) $noFit(value, kind); b.setUint16(at, value, true); return;
        case 4: if (value < 0 || value > 4294967295) $noFit(value, kind); b.setUint32(at, value, true); return;
        case 17: if (value < -128 || value > 127) $noFit(value, kind); b.setInt8(at, value); return;
        case 18: if (value < -32768 || value > 32767) $noFit(value, kind); b.setInt16(at, value, true); return;
        case 20: if (value !== (value | 0)) $noFit(value, kind); b.setInt32(at, value, true); return;
        case 8: if (value < 0) $noFit(value, kind); // falls through
        case 24:
            b.setInt32(at + 4, Math.floor(value / 4294967296), true);
            b.setUint32(at, value, true);
            return;
    }
    am_fail("unknown kind of integer");
}
function $loadReal(b, at, width) {
    $range(b, at, width);
    return width === 4 ? b.getFloat32(at, true) : b.getFloat64(at, true);
}
function $putReal(b, at, width, value) {
    $range(b, at, width);
    if (width === 8) return b.setFloat64(at, value, true);
    if (!Number.isFinite(Math.fround(value))) am_fail(value + " does not fit in 4 bytes");
    b.setFloat32(at, value, true);
}
function $real(value, where) {
    if (!Number.isFinite(value)) am_fail(where + " expected number");
    return value;
}
function $uint(value, where) {
    if (!Number.isSafeInteger(value) || value < 0) am_fail(where + " expected uint");
    return value;
}
// A type tag alone does not establish the origin of a record or collection
// passed into a compiled library by JavaScript.
// Each record type is a class of its own whose instances carry a private brand.
class $Record {
    #brand = true;
    static has(value) { return value !== null && typeof value === "object" && #brand in value; }
}
function $define(type, name, writable) {
    Object.defineProperty(type.prototype, "$type", { value: name });
    Object.defineProperty(type.prototype, "$writable", { value: Object.freeze(writable) });
}
// i64 and u64 are bigint values. Every operation checks the 64 bits.
function $wide(x, ty, where = "arithmetic") {
    if (Number.isSafeInteger(x)) x = BigInt(x);
    if (typeof x !== "bigint") am_fail(where + " expected " + ty);
    if (ty === "i64" ? x < -9223372036854775808n || x > 9223372036854775807n
                     : x < 0n || x > 18446744073709551615n) am_fail(ty + " overflow");
    return x;
}
function $wideOp(op, ty, x, y) {
    if ((op === "/" || op === "%") && y === 0n) am_fail(ty + " division by zero");
    switch (op) {
        case "==": return x === y;
        case "!=": return x !== y;
        case "<": return x < y;
        case "<=": return x <= y;
        case ">": return x > y;
        case ">=": return x >= y;
        case "abs": return x < 0n ? $wide(-x, ty) : x;
        case "min": return x < y ? x : y;
        case "max": return x > y ? x : y;
        case "+": return $wide(x + y, ty);
        case "-": return $wide(x - y, ty);
        case "*": return $wide(x * y, ty);
        case "/": return $wide(x / y, ty);
        case "%": return $wide(x % y, ty);
        default: am_fail("unsupported wide integer operator");
    }
}
// Integers of up to 32 bits, and numbers with the 24 significant bits of f32.
function $within(x, low, high, ty, where) {
    if (!(Number.isInteger(x) && x >= low && x <= high)) am_fail(where + " expected " + ty);
    return x;
}
function $f32(x, where) {
    const rounded = Math.fround(x);
    if (!Number.isFinite(rounded)) am_fail(where + " expected f32");
    return rounded;
}
// The type of a record as the program spells it, without what lowering adds.
function $typeName(ty) { return ty.replace(/^std\$/, "").replace(/\$\d.*$/, "").replace(/^\$/, "").replaceAll("$", "."); }
function $check(x, ty, where) {
    if (ty === "i64" || ty === "u64") return $wide(x, ty, where);
    if (typeof x === "bigint" && ["Z","N","i8","u8","i16","u16","i32","u32"].includes(ty)) {
        x = Number(x);
        if (!Number.isSafeInteger(x)) am_fail("integer outside the safe range");
    }
    if (ty.startsWith("List:")) return $snapshot(x, ty, where);
    switch (ty) {
        case "Any": return x;
        case "Number": if (typeof x === "number") return x; break;
        case "R": if (Number.isFinite(x)) return x; break;
        case "N": return $uint(x, where);
        case "Z": if (Number.isSafeInteger(x)) return x; break;
        case "i8": return $within(x, -128, 127, ty, where);
        case "u8": return $within(x, 0, 255, ty, where);
        case "i16": return $within(x, -32768, 32767, ty, where);
        case "u16": return $within(x, 0, 65535, ty, where);
        case "i32": return $within(x, -2147483648, 2147483647, ty, where);
        case "u32": return $within(x, 0, 4294967295, ty, where);
        case "f32": if (typeof x === "number") return $f32(x, where); break;
        case "char":
            if (typeof x === "string") {
                const cp = x.codePointAt(0);
                if (x.length === 1 && (cp < 0xd800 || cp > 0xdfff)) return x;
                if (x.length === 2 && cp > 0xffff) return x;
            }
            break;
        case "String": if (typeof x === "string") return x; break;
        case "Bool": if (typeof x === "boolean") return x; break;
        case "List": case "Vec": case "NumBuffer": if (Array.isArray(x)) return x; break;
        case "Unit": if (x === undefined) return x; break;
        default: if ($Record.has(x) && x.$type === ty) return x;
    }
    const names = { N: "uint", Z: "int", R: "number", Number: "number", Bool: "boolean",
        String: "string", List: "Array", Unit: "void" };
    am_fail(where + " expected " + (Object.hasOwn(names, ty) ? names[ty] : $typeName(ty)));
}
function $contract(ok, message) { if (ok !== true) am_fail(message); }
function $get(obj, key) {
    if (obj == null || !Object.hasOwn(obj, "am_" + key)) am_fail("unknown field " + key);
    return obj["am_" + key];
}
// Match the native reference-counted runtime on dynamic lists and records.
// Shared children are legal. Reject only an edge back to its own owner.
function $checkEdge(owner, value) {
    if (!Array.isArray(value) && !$Record.has(value)) return;
    const seen = new Set(), pending = [value];
    while (pending.length) {
        const next = pending.pop();
        if (next === owner) am_fail("cyclic reference");
        if (seen.has(next)) continue;
        if (Array.isArray(next) && !$Typed.of(next)) {
            seen.add(next);
            for (const child of next) pending.push(child);
        } else if ($Record.has(next)) {
            seen.add(next);
            for (const key in next) if (key.startsWith("am_")) pending.push(next[key]);
        }
    }
}
function $set(obj, key, value) {
    $get(obj, key);
    if (!Object.hasOwn(obj.$writable, "am_" + key)) am_fail("read-only field " + obj.$type + "." + key);
    const next = $check(value, obj.$writable["am_" + key], obj.$type + "." + key);
    $checkEdge(obj, next);
    obj["am_" + key] = next;
}
function am_sibling(path, file) { return require("node:path").resolve(require("node:path").dirname(path), file); }
// The message stays out of $int, which V8 then inlines at more call sites.
const $noInteger = "integer outside the safe range or invalid integer operation";
function $unsafe() { am_fail($noInteger); }
function $int(value) {
    if (!Number.isSafeInteger(value)) $unsafe();
    return value;
}

// Bits of an int are those of its two's complement, with as many sign bits as
// anyone looks at. JavaScript's own operators do the low 32 of them, also for
// a larger number. The part above has at most 21 bits and a sign. An operand
// of negative zero counts as zero.
const $high = value => Math.floor(value / 4294967296);
function $and(a, b) {
    if ((a | 0) === a && (b | 0) === b) return a & b;
    return $int(($high(a) & $high(b)) * 4294967296 + ((a & b) >>> 0));
}
function $or(a, b) {
    if ((a | 0) === a && (b | 0) === b) return a | b;
    return $int(($high(a) | $high(b)) * 4294967296 + ((a | b) >>> 0));
}
function $xor(a, b) {
    if ((a | 0) === a && (b | 0) === b) return a ^ b;
    return $int(($high(a) ^ $high(b)) * 4294967296 + ((a ^ b) >>> 0));
}
function $count(n) { if (!(n >= 0 && n <= 63)) am_fail("shift count must be 0 to 63"); }
const $powers = Array.from({ length: 64 }, (_, n) => 2 ** n);
function $shl(a, n) {
    $count(n);
    return $int((a + 0) * $powers[n]);
}
function $shr(a, n) {
    if ((a | 0) === a && n >= 0 && n < 32) return a >> n;
    $count(n);
    return Math.floor((a + 0) / $powers[n]);
}

// Dynamic and typed operands must agree on integer range enforcement.
function $dynamic(op, a, b) {
    if (op === "+" && typeof a === "string" && typeof b === "string") return a + b;
    if (typeof a !== "number" || typeof b !== "number") am_fail(op + " expects matching operands");
    let value;
    switch (op) {
        case "+": value = a + b; break;
        case "-": value = a - b; break;
        case "*": value = a * b; break;
        case "%": value = a % b; break;
        case "/": return a / b;
        case "^": return a ** b;
        default: am_fail("unknown operator " + op);
    }
    return Number.isInteger(a) && Number.isInteger(b) ? $int(value) : value;
}
function am_half(x) { return Math.floor(x / 2); }

// Only compiler-validated immutable arrays carry a type stamp and cached
// facts. The stamp is a private field: only this runtime can add or read it,
// so JS code cannot make an unchecked array pass for a typed snapshot. Adding
// one costs about as much as allocating the array, unlike a WeakMap entry.
class $Stamp { constructor(target) { return target; } }
class $Typed extends $Stamp {
    #type;
    #left = false;
    #inner;
    #outer;
    constructor(target, type) { super(target); this.#type = type; }
    static of(xs) { return xs !== null && typeof xs === "object" && #type in xs ? xs.#type : undefined; }
    // Compiled code cannot write to a typed snapshot, but JavaScript can, so
    // a snapshot must be frozen when it leaves the library. V8 reads frozen
    // arrays several times slower. A large snapshot therefore leaves as a
    // frozen copy, and enter finds the original again when it comes back.
    // Compiled code never sees the copy and callers never see the original.
    static leave(xs) {
        if (xs.#outer) return xs.#outer;
        if (xs.#left || xs.length < 64 || $nested(xs.#type)) return $Typed.freeze(xs);
        const copy = xs.slice();
        new $Typed(copy, xs.#type);
        copy.#inner = xs;
        xs.#outer = copy;
        return $Typed.freeze(copy);
    }
    static enter(xs) { return xs.#inner ?? xs; }
    static freeze(xs) {
        if (xs.#left) return xs;
        if ($nested(xs.#type)) for (const item of xs) $Typed.freeze(item);
        xs.#left = true;
        return Object.freeze(xs);
    }
}
function $nested(ty) { return ty.startsWith("List:List:"); }
// Stamp an array this runtime built from checked elements.
function $typed(xs, ty) {
    new $Typed(xs, ty);
    return xs;
}
// Every value a library returns passes through here. Lists without element
// types and the records inside them keep their identity.
function $leave(value) {
    if ($Typed.of(value)) return $Typed.leave(value);
    if (!Array.isArray(value) && !$Record.has(value)) return value;
    const seen = new Set([value]), pending = [value];
    while (pending.length) {
        const next = pending.pop();
        for (const child of Array.isArray(next) ? next : Object.values(next)) {
            if (child === null || typeof child !== "object" || seen.has(child)) continue;
            seen.add(child);
            if ($Typed.of(child)) $Typed.freeze(child);
            else if (Array.isArray(child) || $Record.has(child)) pending.push(child);
        }
    }
    return value;
}
const $sorted = new WeakMap();
function $snapshot(xs, ty, where = "array") {
    if ($Typed.of(xs) === ty) return $Typed.enter(xs);
    $check(xs, "List", where);
    // Read each element once. The common integer path avoids formatting a
    // diagnostic for every successful check and never trusts an external array.
    const result = [];
    const size = xs.length;
    if (!Number.isInteger(size) || size < 0 || size > 0xffffffff) am_fail(where + " expected array length");
    const item = ty.slice(5);
    for (let i = 0; i < size; i++) {
        const x = xs[i];
        if (item === "Z" && Number.isSafeInteger(x)) result.push(x);
        else result.push($check(x, item, where + "[" + i + "]"));
    }
    return $typed(result, ty);
}
function am_isSorted(xs) {
    const known = $sorted.get(xs);
    if (known !== undefined) return known;
    let ordered = true;
    for (let i = 1; i < xs.length; i++) {
        if (xs[i - 1] > xs[i]) { ordered = false; break; }
    }
    if ($Typed.of(xs) !== undefined) $sorted.set(xs, ordered);
    return ordered;
}
function am_lowerBound(xs, key) {
    if (!am_isSorted(xs)) am_fail("lowerBound requires sorted input");
    let lo = 0, hi = xs.length;
    while (lo < hi) {
        const mid = lo + ((hi - lo) >>> 1);
        if (xs[mid] < key) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}
function am_sorted(xs) {
    const result = $snapshot([...xs].sort((a, b) => a - b), "List:Z");
    $sorted.set(result, true);
    return result;
}
function am_encode(value) {
    return JSON.stringify(value, (_, item) => {
        if (typeof item === "bigint") return String(item);
        if (!item?.$type) return item;
        if ($Handle.is(item)) am_fail("use a snapshot to encode a collection");
        return Object.fromEntries(Object.keys(item).filter(k => k.startsWith("am_"))
            .map(k => [k.slice(3), item[k]]));
    });
}
function $prepare(types, args) {
    if (args.length !== types.length) am_fail("expected " + types.length + " arguments");
    return types.map((ty, i) => $check(args[i], ty, "argument " + (i + 1)));
}
// compete, verify and tune read JSON rows. Give each IntBuffer parameter a
// fresh checked buffer, so a candidate never shares storage with the harness.
// JSON domains can use decimal strings for values that JSON.parse would
// round. Ordinary JS library calls still require bigint or a safe integer.
function $probeInt(value, ty) {
    if (typeof value !== "string") return value;
    if (value.length > 20 || !/^(?:0|-?[1-9][0-9]*)$/.test(value)) am_fail("invalid " + ty + " decimal");
    return BigInt(value);
}
function $probe(types, row) {
    return $prepare(types, row.map((value, i) => {
        const ty = types[i];
        if (ty === "i64" || ty === "u64") return $probeInt(value, ty);
        if ((ty === "List:i64" || ty === "List:u64") && Array.isArray(value))
            return value.map(x => $probeInt(x, ty.slice(5)));
        if (ty !== "IntBuffer" || !Array.isArray(value)) return value;
        const buffer = $sys.newInts();
        value.forEach((x, j) => $sys.appendInt(buffer, $check(x, "Z", "argument " + (i + 1) + "[" + j + "]")));
        return buffer;
    }));
}
// The public forms of a library's values. JsLibrary.am describes each type
// that is not a scalar, a collection or an array of scalars. A record, an enum
// value or an array has one public form, which only this library can turn back
// into what it stands for. JavaScript cannot forge one.
const $shapes = Object.create(null), $inner = new WeakMap();
function $share(table) {
    for (const [ty, shape] of Object.entries(table)) {
        // From a compiled value to its public form, and back.
        shape.views = new WeakMap();
        shape.inner = new WeakMap();
        if (shape.kind === "plain") shape.values = shape.tags.map((tag, i) => {
            const value = Object.freeze({ tag, toString: () => tag, toJSON: () => tag });
            shape.inner.set(value, i);
            return value;
        });
        $shapes[ty] = shape;
    }
}
const $blank = { t: 0, z: 0, r: 0, b: false, s: "" };
function $variant(shape, index, pieces) {
    const names = shape.variants[index][2];
    return shape.make(...shape.slots.map((slot, i) => {
        if (i === 0) return index;
        const at = names.indexOf(slot);
        return at < 0 ? $blank[slot[0]] : pieces[at];
    }));
}
// Add the pieces of a value from JavaScript to out.
function $enter(ty, x, where, out) {
    const shape = $shapes[ty];
    if (!shape) { out.push($check($inner.get(x) ?? x, ty, where)); return; }
    if (shape.kind === "struct") {
        const n = shape.types.length;
        if (shape.tuple && (!Array.isArray(x) || x.length !== n)) am_fail(where + " expected tuple of length " + n);
        if (x === null || typeof x !== "object") am_fail(where + " expected " + shape.name);
        shape.types.forEach((item, i) => {
            const key = shape.fields[i];
            $enter(item, x[key], shape.tuple ? where + "[" + i + "]" : where + "." + key, out);
        });
        return;
    }
    if (shape.kind === "option") {
        const pieces = [];
        if (x === null || x === undefined) { out.push($variant(shape, 1, pieces)); return; }
        $enter(shape.variants[0][1][0], x, where, pieces);
        out.push($variant(shape, 0, pieces));
        return;
    }
    const known = shape.inner.get(x);
    if (known !== undefined) { out.push(known); return; }
    if (shape.kind !== "array" || !Array.isArray(x)) am_fail(where + " expected " + shape.name);
    const items = Array.from(x, (item, i) => $entered(shape.types[0], item, where + "[" + i + "]"));
    out.push($typed(items, shape.core));
}
// One value that stands for all pieces, as arrays and results hold it.
function $entered(ty, x, where) {
    const pieces = [];
    $enter(ty, x, where, pieces);
    const shape = $shapes[ty];
    return shape?.kind === "struct" ? shape.make(...pieces) : pieces[0];
}
function $whole(ty, value) {
    const shape = $shapes[ty];
    return $present(ty, shape?.kind === "struct" ? $reader(value, shape.slots) : () => value);
}
function $reader(value, slots) {
    let i = 0;
    return () => value["am_" + slots[i++]];
}
// The public form of the value whose pieces next returns.
function $present(ty, next) {
    const shape = $shapes[ty];
    if (!shape) return $leave(next());
    if (shape.kind === "struct") {
        const parts = shape.types.map(item => $present(item, next));
        return Object.freeze(shape.tuple ? parts : Object.fromEntries(parts.map((x, i) => [shape.fields[i], x])));
    }
    const value = next();
    if (shape.kind === "plain") return shape.values[value];
    if (shape.kind === "option") return value.am_tag ? null : $payload(shape, value)[0];
    if (shape.views.has(value)) return shape.views.get(value);
    let view;
    if (shape.kind === "array") view = value.map(item => $whole(shape.types[0], item));
    else if (shape.kind === "enum") {
        const tag = shape.variants[value.am_tag][0];
        view = { tag, values: Object.freeze($payload(shape, value)) };
        Object.defineProperty(view, "toString", { value: () => JSON.stringify(view) });
    } else {
        const read = $reader(value, shape.slots);
        view = Object.fromEntries(shape.types.map((item, i) => [shape.fields[i], $present(item, read)]));
    }
    Object.freeze(view);
    shape.views.set(value, view);
    shape.inner.set(view, value);
    $inner.set(view, value);
    return view;
}
function $payload(shape, value) {
    const [, types, slots] = shape.variants[value.am_tag];
    const read = $reader(value, slots);
    return types.map(item => $present(item, read));
}
// lib.Kind.Jump, or lib.Event.Move(1, 2) for a member with a payload.
function $members(ty) {
    const shape = $shapes[ty], members = Object.create(null);
    if (shape.kind === "plain") shape.tags.forEach((tag, i) => { members[tag] = shape.values[i]; });
    else shape.variants.forEach(([tag, types], index) => {
        const make = (...args) => {
            if (args.length !== types.length) am_fail(tag + " expected tuple of length " + types.length);
            const pieces = [];
            types.forEach((item, i) => $enter(item, args[i], tag + "[" + i + "]", pieces));
            const value = $variant(shape, index, pieces);
            return $present(ty, () => value);
        };
        members[tag] = types.length ? make : make();
    });
    return Object.freeze(members);
}
// fn is false for a struct, which is no more than its pieces.
function $external(fn, params, result) {
    const shape = $shapes[result];
    return (...args) => {
        if (args.length !== params.length) am_fail("expected " + params.length + " arguments");
        const pieces = [];
        for (let i = 0; i < params.length; i++) $enter(params[i], args[i], "argument " + (i + 1), pieces);
        const value = fn ? fn(...pieces) : undefined;
        if (!shape) return $leave(value);
        if (shape.kind === "result") return Object.freeze(value[0]
            ? { ok: true, value: $whole(shape.types[0], value[1]) }
            : { ok: false, error: $whole(shape.types[1], value[1]) });
        // A function leaves all but the first piece of a struct in slots.
        const out = !fn ? pieces : shape.kind !== "struct" ? [value]
            : shape.numbers.map((number, i) => i === 0 ? value : number ? $numbers[i] : $others[i]);
        let i = 0;
        return $present(result, () => out[i++]);
    };
}

const $families = new Map();
let $trust = false;
const $trace = !!process.env.AMLANG_TRACE;
// Amortize an index only after scanning eight array lengths. Never index
// caller-owned mutable arrays. A WeakMap lets the index die with its snapshot.
const $indexes = new WeakMap();
function $firstIndex(xs, key) {
    if (xs.length < 64 || xs.length > 65536 || $Typed.of(xs) !== "List:Z")
        return xs.indexOf(key);
    let state = $indexes.get(xs);
    if (!state) {
        state = {work:0, first:null, base:0, dense:false};
        $indexes.set(xs, state);
    }
    if (!state.first) {
        if (state.work < 8 * xs.length) {
            const i = xs.indexOf(key);
            state.work += i < 0 ? xs.length : i + 1;
            return i;
        }
        let low = xs[0], high = xs[0];
        for (let i = 1; i < xs.length; i++) {
            low = Math.min(low, xs[i]);
            high = Math.max(high, xs[i]);
        }
        const span = high - low + 1;
        if (span <= 2 * xs.length) {
            const positions = new Uint32Array(span);
            for (let i = xs.length - 1; i >= 0; i--) positions[xs[i] - low] = i + 1;
            state.base = low;
            state.dense = true;
            state.first = positions;
        } else {
            const first = new Map();
            for (let i = xs.length - 1; i >= 0; i--) first.set(xs[i], i);
            state.first = first;
        }
        if ($trace) console.error("firstIndex built for " + xs.length + " items (" + (state.dense ? "dense" : "sparse") + ")");
    }
    if (state.dense) return (state.first[key - state.base] ?? 0) - 1;
    return state.first.get(key) ?? -1;
}
// Implementations agree when scalars are equal or typed arrays have equal
// elements at every depth. Identity alone would reject an equal fresh array.
function $same(a, b) {
    if (a === b) return true;
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        const x = a[i], y = b[i];
        if (x !== y && !$same(x, y)) return false;
    }
    return true;
}
// Show buffer contents in a disagreement instead of an opaque handle.
function $shown(args) {
    return JSON.stringify(args, (_, value) => {
        if (typeof value === "bigint") return String(value);
        return $Handle.is(value) && value.$type === "IntBuffer" ? $store(value) : value;
    });
}
// The family object stays live so tuning can still change the candidate order.
// Name the variant when it throws. Otherwise the error looks like the caller's.
function $variantFailed(f, variant, args, error) {
    am_fail(f + "." + variant + " failed on " + $shown(args) + ": " + error.message);
}
function $dispatchPair(f, a, b) {
    f.validate(a, b);
    for (const variant of f.variants) {
        if (!variant.guard(a, b)) continue;
        if ($trace) console.error(f.name + " -> " + variant.name);
        let answer;
        try { answer = variant.run(a, b); }
        catch (error) { $variantFailed(f.name, variant.name, [a, b], error); }
        if (!$trust && !f.trust && !$same(answer, f.reference(a, b)))
            am_fail(f.name + "." + variant.name + " disagrees with reference on " + $shown([a, b]));
        return answer;
    }
    if ($trace) console.error(f.name + " -> reference");
    return f.reference(a, b);
}
function $dispatch(name, args) {
    const f = $families.get(name);
    f.validate(...args);
    for (const variant of f.variants) {
        if (!variant.guard(...args)) continue;
        if ($trace) console.error(name + " -> " + variant.name);
        let answer;
        try { answer = variant.run(...args); }
        catch (error) { $variantFailed(name, variant.name, args, error); }
        if (!$trust && !f.trust && !$same(answer, f.reference(...args)))
            am_fail(name + "." + variant.name + " disagrees with reference on " + $shown(args));
        return answer;
    }
    if ($trace) console.error(name + " -> reference");
    return f.reference(...args);
}
// Call a method of an algorithm. A failure gives its message, in the words of
// the Linux target, which does not name the place of a failed check. Only a
// failure of the program counts. Anything else is a fault of the compiler.
function $attempt(call) {
    try { return [true, call()]; }
    catch (error) {
        if (error instanceof RangeError && error.message.includes("call stack")) return [false, "recursion limit exceeded"];
        if (error !== $failure) throw error;
        const at = error.message.lastIndexOf(" expected ");
        if (at < 0) return [false, error.message];
        const told = error.message.slice(at + 1);
        return [false, told === "expected int" ? $noInteger : told];
    }
}
function am_assert(condition) { $contract(condition, "assertion failed"); }
function $tests(tests) {
    let passed = 0;
    for (const [name, run] of tests) {
        try { run(); console.log("PASS " + name); passed++; }
        catch (e) { console.error("FAIL " + name + " - " + e.message); }
    }
    console.log(passed + "/" + tests.length + " passed");
    if (passed !== tests.length) process.exitCode = 1;
}

// Private host operations behind std/*.am. Keep runtime/linux/system.hpp
// in sync. Scalar validation, parsing and CLI policy live in AMLang.
const $strings = items => $snapshot(items, "List:String");
const $decode = bytes => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
// Share unread input between bounded reads and the whole-stream API.
let $pending = Buffer.alloc(0);
function $readLine(limit) {
    let bytes = Buffer.allocUnsafe(Math.min(4096,limit+1));
    let size = 0;
    let terminated = false;
    for (;;) {
        if (!$pending.length) {
            const block = Buffer.allocUnsafe(4096);
            let n;
            try { n = $fs.readSync(0, block, 0, block.length, null); }
            catch { return $strings(["io"]); }
            if (!n) break;
            $pending = block.subarray(0,n);
        }
        const lf = $pending.indexOf(10);
        const part = lf < 0 ? $pending : $pending.subarray(0,lf);
        $pending = $pending.subarray(lf < 0 ? part.length : lf+1);
        if (size+part.length <= limit+1) {
            if (size+part.length > bytes.length) {
                const larger = Buffer.allocUnsafe(Math.min(limit+1,bytes.length*2));
                bytes.copy(larger,0,0,size);
                bytes = larger;
            }
            part.copy(bytes,size);
        }
        size += part.length;
        if (lf >= 0) { terminated = true; break; }
    }
    if (!terminated && size === 0) return $strings(["eof"]);
    if (size > limit + 1) return $strings(["limit"]);
    if (terminated && size && bytes[size-1] === 13) size--;
    if (size > limit) return $strings(["limit"]);
    try { return $strings(["ok",$decode(bytes.subarray(0,size))]); }
    catch { return $strings(["utf8"]); }
}
function $writeAll(fd, contents) {
    const data = Buffer.from(contents);
    let at = 0;
    while (at < data.length) {
        let size;
        try { size = $fs.writeSync(fd, data, at, data.length - at); }
        catch { am_fail("short write"); }
        if (!size) am_fail("short write");
        at += size;
    }
}
const $sys = {
    split: (s, sep) => $strings(s.split(sep)),
    indexOf: (s, needle, start) => start > s.length ? -1 : s.indexOf(needle, start),
    decimal: s => Number(s),
    codeUnit: (s, i) => $index(s, i).charCodeAt(0),
    character: n => String.fromCodePoint(n),
    capture(file, args) {
        const proc = require("node:child_process").spawnSync(file, args, {
            stdio:["ignore","pipe","ignore"], shell:false, maxBuffer:4194304, killSignal:"SIGKILL"
        });
        if (proc.error) return $strings(["-1", "", "cannot capture child output"]);
        const status = proc.signal ? 128 + require("node:os").constants.signals[proc.signal] : proc.status;
        try { return $strings([String(status), $decode(proc.stdout), ""]); }
        catch { return $strings([String(status), "", "invalid UTF-8 from child"]); }
    },
    run(file, args) {
        const proc = require("node:child_process").spawnSync(file, args, {stdio:"inherit", shell:false});
        if (proc.error) return -1;
        if (proc.signal) return 128 + require("node:os").constants.signals[proc.signal];
        return proc.status;
    },
    args: () => $strings(process.argv.slice(2)),
    readLine: $readLine,
    stdin() {
        const prefix = $pending;
        $pending = Buffer.alloc(0);
        try {
            const rest = $fs.readFileSync(0);
            return $decode(prefix.length ? Buffer.concat([prefix,rest]) : rest);
        }
        catch { am_fail("cannot read UTF-8 from stdin"); }
    },
    write: (s, err) => $writeAll(err ? 2 : 1, s),
    exit: status => process.exit(status),
    env: (key, fallback) => process.env[key] ?? fallback,
    tryRead(path) {
        try {
            if ($fs.statSync(path).isFile()) return $strings([$decode($fs.readFileSync(path)), ""]);
        } catch { /* return a portable error */ }
        return $strings(["", "cannot read UTF-8 file: " + path]);
    },
    chunk(path, offset, limit) {
        let fd;
        try {
            fd = $fs.openSync(path, $fs.constants.O_RDONLY | $fs.constants.O_NONBLOCK);
            const stat = $fs.fstatSync(fd);
            if (!stat.isFile() || offset > stat.size) return $strings(["", ""]);
            const bytes = Buffer.allocUnsafe(Math.min(limit, stat.size - offset));
            let n = 0;
            while (n < bytes.length) {
                const got = $fs.readSync(fd, bytes, n, bytes.length - n, offset + n);
                if (!got) return $strings(["", ""]);
                n += got;
            }
            // Leave an incomplete final scalar for the next window. Decode
            // strictly even at EOF so truncation cannot masquerade as EOF.
            if (offset + n < stat.size) {
                let i = n - 1;
                while (i > 0 && (bytes[i] & 192) === 128) --i;
                const width = bytes[i] >= 240 ? 4 : bytes[i] >= 224 ? 3 : bytes[i] >= 192 ? 2 : 1;
                if (i + width > n) n = i;
            }
            return $strings([$decode(bytes.subarray(0,n)), String(n)]);
        } catch { return $strings(["", ""]); }
        finally { if (fd !== undefined) $fs.closeSync(fd); }
    },
    create(path, data) {
        try { $fs.writeFileSync(path, data, { flag: "wx", mode: 0o600 }); return ""; }
        catch { return "cannot create file: " + path; }
    },
    isFile(path) {
        try { return $fs.statSync(path).isFile(); }
        catch { return false; }
    },
    entries(path) {
        try { return $strings($fs.readdirSync(path, {encoding: "buffer"}).map($decode).sort()); }
        catch { am_fail("cannot list directory: " + path); }
    },
    clock: monotonic => monotonic ? Number(process.hrtime.bigint() / 1000n) : Date.now(),
    iso: ms => new Date(ms).toISOString()
};

// The few Linux system calls that files, output and clocks need, with the same
// results. Any other call fails as an unknown one does.
const $calls = {
    0: (fd, b, n) => $fs.readSync(fd, b, 0, n, null),
    1: (fd, b, n) => $fs.writeSync(fd, b, 0, n),
    2: (path, flags, mode) => $fs.openSync($cText(path), $openFlags(flags), mode),
    3: fd => { $fs.closeSync(fd); return 0; },
    17: (fd, b, n, at) => $fs.readSync(fd, b, 0, n, at),
    18: (fd, b, n, at) => $fs.writeSync(fd, b, 0, n, at),
    82: (from, to) => { $fs.renameSync($cText(from), $cText(to)); return 0; },
    83: (path, mode) => { $fs.mkdirSync($cText(path), mode); return 0; },
    84: path => { $fs.rmdirSync($cText(path)); return 0; },
    87: path => { $fs.unlinkSync($cText(path)); return 0; }
};
function $openFlags(flags) {
    const names = [[64, "O_CREAT"], [128, "O_EXCL"], [512, "O_TRUNC"], [1024, "O_APPEND"]];
    let out = flags & 3;
    for (const [bit, name] of names) if (flags & bit) out |= $fs.constants[name];
    return out;
}
const $cText = b => b.subarray(0, b.indexOf(0));
function $call(number, args) {
    if (!$calls[number]) return -38;
    const given = args.map(x => {
        if (!$Handle.is(x)) return x;
        const b = $store(x);
        return Buffer.from(b.buffer, b.byteOffset, b.byteLength);
    });
    try { return $calls[number](...given); }
    catch (error) {
        if (error.errno === undefined) throw error;
        return error.errno;
    }
}

// Opaque handles carry no user-accessible mutable fields. The storage is a
// private field that only this runtime can read. Only a typed immutable copy
// crosses into array operations and adaptive algorithms. A handle that leaves
// a library must not lead to the storage accessor through its constructor.
class $Handle extends $Record {
    #storage;
    constructor(type, storage) {
        super();
        this.$type = type;
        this.#storage = storage;
        Object.freeze(this);
    }
    static storage(handle) { return handle.#storage; }
    static snapshot(handle, ty, drain) {
        const data = handle.#storage;
        if (!drain) return $snapshot(data, ty);
        // All aliases keep the handle. Only the old backing store leaves.
        handle.#storage = [];
        return $typed(data, ty);
    }
    static is(value) { return value !== null && typeof value === "object" && #storage in value; }
}
Object.defineProperty($Handle.prototype, "$writable", { value: Object.freeze({}) });
Object.defineProperty($Handle.prototype, "constructor", { value: Object });
const $handle = (type, storage) => new $Handle(type, storage);
const $store = handle => $Handle.storage(handle);
Object.assign($sys, {
    newMap: () => $handle("StringMap", new Map()),
    mapSize: m => $store(m).size,
    mapHas: (m, k) => $store(m).has(k),
    mapSet(m, k, v) { $store(m).set(k, v); },
    mapGet: (m, k, fallback) => $store(m).get(k) ?? fallback,
    mapRemove: (m, k) => $store(m).delete(k),
    mapKeys: m => $strings([...$store(m).keys()].sort()),
    newSet: () => $handle("StringSet", new Set()),
    setSize: s => $store(s).size,
    setHas: (s, v) => $store(s).has(v),
    setAdd(s, v) {
        if ($store(s).has(v)) return false;
        $store(s).add(v);
        return true;
    },
    setRemove: (s, v) => $store(s).delete(v),
    setValues: s => $strings([...$store(s)].sort()),
    newStrings: () => $handle("StringBuffer", []),
    appendString(b, v) { $store(b).push(v); },
    strings: (b, drain) => $Handle.snapshot(b, "List:String", drain),
    newBytes(size) {
        try { return $handle("Bytes", new DataView(new ArrayBuffer(size))); }
        catch { am_fail("out of memory"); }
    },
    span(b, from, to) {
        const all = $store(b);
        if (from > to || to > all.byteLength) am_fail("no bytes from " + from + " to " + to + " in " + all.byteLength);
        return $handle("Bytes", new DataView(all.buffer, all.byteOffset + from, to - from));
    },
    copyBytes(b, at, from) {
        const to = $store(b), part = $store(from);
        if (at + part.byteLength > to.byteLength) am_fail("no room for " + part.byteLength + " bytes at " + at + " in " + to.byteLength);
        new Uint8Array(to.buffer, to.byteOffset + at, part.byteLength).set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength));
    },
    call: (number, args) => $call(number, args),
    newInts: () => $handle("IntBuffer", []),
    appendInt(b, v) { $store(b).push(v); },
    intAt: (b, i) => $word($store(b), i),
    setInt(b, i, v) { $setWord($store(b), i, v); },
    ints: (b, drain) => $Handle.snapshot(b, "List:Z", drain),
    // std.Arrays checks the width. Each row is its own immutable snapshot of
    // elements that were checked when the integer snapshot was made.
    chunks(values, width) {
        if (!(width > 0)) am_fail("expected an integer snapshot and a positive width");
        const xs = $snapshot(values, "List:Z");
        const rows = [];
        for (let i = 0; i < xs.length; i += width) {
            const row = [];
            for (let k = i; k < i + width && k < xs.length; k++) row.push(xs[k]);
            rows.push($typed(row, "List:Z"));
        }
        return $typed(rows, "List:List:Z");
    }
});

class $type_Token extends $Record {constructor(v_raw,v_offset){super();this.am_raw=v_raw;this.am_offset=v_offset;}}
$define($type_Token,"Token",{});
function am_Token(v_raw,v_offset){return new $type_Token(v_raw,v_offset);}

class $type_Expr extends $Record {constructor(v_offset,v_kind,v_ty,v_value,v_args){super();this.am_offset=v_offset;this.am_kind=v_kind;this.am_ty=v_ty;this.am_value=v_value;this.am_args=v_args;}}
$define($type_Expr,"Expr",{});
function am_Expr(v_offset,v_kind,v_ty,v_value,v_args){return new $type_Expr(v_offset,v_kind,v_ty,v_value,v_args);}

class $type_Fn extends $Record {constructor(v_path,v_offset,v_name,v_kind,v_params,v_ty,v_pre,v_post,v_body,v_alternatives,v_scan){super();this.am_path=v_path;this.am_offset=v_offset;this.am_name=v_name;this.am_kind=v_kind;this.am_params=v_params;this.am_ty=v_ty;this.am_pre=v_pre;this.am_post=v_post;this.am_body=v_body;this.am_alternatives=v_alternatives;this.am_scan=v_scan;}}
$define($type_Fn,"Fn",{});
function am_Fn(v_path,v_offset,v_name,v_kind,v_params,v_ty,v_pre,v_post,v_body,v_alternatives,v_scan){return new $type_Fn(v_path,v_offset,v_name,v_kind,v_params,v_ty,v_pre,v_post,v_body,v_alternatives,v_scan);}

class $type_Alternative extends $Record {constructor(v_name,v_guard,v_body){super();this.am_name=v_name;this.am_guard=v_guard;this.am_body=v_body;}}
$define($type_Alternative,"Alternative",{});
function am_Alternative(v_name,v_guard,v_body){return new $type_Alternative(v_name,v_guard,v_body);}

class $type_Program extends $Record {constructor(v_functions,v_exports,v_entry){super();this.am_functions=v_functions;this.am_exports=v_exports;this.am_entry=v_entry;}}
$define($type_Program,"Program",{am_entry:"String"});
function am_Program(v_functions,v_exports,v_entry){return new $type_Program(v_functions,v_exports,v_entry);}

class $type_Binding extends $Record {constructor(v_name,v_ty,v_writable){super();this.am_name=v_name;this.am_ty=v_ty;this.am_writable=v_writable;}}
$define($type_Binding,"Binding",{});
function am_Binding(v_name,v_ty,v_writable){return new $type_Binding(v_name,v_ty,v_writable);}

class $type_Signature extends $Record {constructor(v_name,v_params,v_ty,v_kind,v_origin){super();this.am_name=v_name;this.am_params=v_params;this.am_ty=v_ty;this.am_kind=v_kind;this.am_origin=v_origin;}}
$define($type_Signature,"Signature",{});
function am_Signature(v_name,v_params,v_ty,v_kind,v_origin){return new $type_Signature(v_name,v_params,v_ty,v_kind,v_origin);}

class $type_Block extends $Record {constructor(v_nodes,v_returns){super();this.am_nodes=v_nodes;this.am_returns=v_returns;}}
$define($type_Block,"Block",{});
function am_Block(v_nodes,v_returns){return new $type_Block(v_nodes,v_returns);}

class $type_Module extends $Record {constructor(v_name,v_exports,v_ready){super();this.am_name=v_name;this.am_exports=v_exports;this.am_ready=v_ready;}}
$define($type_Module,"Module",{am_ready:"Bool"});
function am_Module(v_name,v_exports,v_ready){return new $type_Module(v_name,v_exports,v_ready);}

class $type_Link extends $Record {constructor(v_name,v_target){super();this.am_name=v_name;this.am_target=v_target;}}
$define($type_Link,"Link",{});
function am_Link(v_name,v_target){return new $type_Link(v_name,v_target);}

class $type_Source extends $Record {constructor(v_path,v_text,v_tokens){super();this.am_path=v_path;this.am_text=v_text;this.am_tokens=v_tokens;}}
$define($type_Source,"Source",{});
function am_Source(v_path,v_text,v_tokens){return new $type_Source(v_path,v_text,v_tokens);}

class $type_Home extends $Record {constructor(v_prefix,v_defs,v_uses,v_files,v_exports){super();this.am_prefix=v_prefix;this.am_defs=v_defs;this.am_uses=v_uses;this.am_files=v_files;this.am_exports=v_exports;}}
$define($type_Home,"Home",{am_prefix:"String",am_exports:"List"});
function am_Home(v_prefix,v_defs,v_uses,v_files,v_exports){return new $type_Home(v_prefix,v_defs,v_uses,v_files,v_exports);}

class $type_Place extends $Record {constructor(v_path,v_offset,v_ty){super();this.am_path=v_path;this.am_offset=v_offset;this.am_ty=v_ty;}}
$define($type_Place,"Place",{});
function am_Place(v_path,v_offset,v_ty){return new $type_Place(v_path,v_offset,v_ty);}

class $type_World extends $Record {constructor(v_homes,v_types,v_templates,v_instances,v_defaults,v_inspected,v_arrays,v_root,v_high){super();this.am_homes=v_homes;this.am_types=v_types;this.am_templates=v_templates;this.am_instances=v_instances;this.am_defaults=v_defaults;this.am_inspected=v_inspected;this.am_arrays=v_arrays;this.am_root=v_root;this.am_high=v_high;}}
$define($type_World,"World",{am_high:"Bool"});
function am_World(v_homes,v_types,v_templates,v_instances,v_defaults,v_inspected,v_arrays,v_root,v_high){return new $type_World(v_homes,v_types,v_templates,v_instances,v_defaults,v_inspected,v_arrays,v_root,v_high);}

class $type_Frame extends $Record {constructor(v_locals,v_captures,v_up){super();this.am_locals=v_locals;this.am_captures=v_captures;this.am_up=v_up;}}
$define($type_Frame,"Frame",{});
function am_Frame(v_locals,v_captures,v_up){return new $type_Frame(v_locals,v_captures,v_up);}

class $type_Parser extends $Record {constructor(v_path,v_source,v_tokens,v_pos,v_defs,v_locals,v_checking,v_math,v_output,v_prefix,v_uses,v_pure,v_scratch,v_world,v_home,v_file,v_loops,v_subject,v_types,v_suffix,v_note,v_expected,v_captures,v_frame,v_broken){super();this.am_path=v_path;this.am_source=v_source;this.am_tokens=v_tokens;this.am_pos=v_pos;this.am_defs=v_defs;this.am_locals=v_locals;this.am_checking=v_checking;this.am_math=v_math;this.am_output=v_output;this.am_prefix=v_prefix;this.am_uses=v_uses;this.am_pure=v_pure;this.am_scratch=v_scratch;this.am_world=v_world;this.am_home=v_home;this.am_file=v_file;this.am_loops=v_loops;this.am_subject=v_subject;this.am_types=v_types;this.am_suffix=v_suffix;this.am_note=v_note;this.am_expected=v_expected;this.am_captures=v_captures;this.am_frame=v_frame;this.am_broken=v_broken;}}
$define($type_Parser,"Parser",{am_pos:"N",am_locals:"List",am_checking:"Bool",am_math:"Bool",am_output:"String",am_prefix:"String",am_pure:"Bool",am_scratch:"List",am_loops:"Z",am_subject:"Bool",am_suffix:"String",am_note:"String",am_expected:"String",am_captures:"List",am_frame:"Any",am_broken:"Bool"});
function am_Parser(v_path,v_source,v_tokens,v_pos,v_defs,v_locals,v_checking,v_math,v_output,v_prefix,v_uses,v_pure,v_scratch,v_world,v_home,v_file,v_loops,v_subject,v_types,v_suffix,v_note,v_expected,v_captures,v_frame,v_broken){return new $type_Parser(v_path,v_source,v_tokens,v_pos,v_defs,v_locals,v_checking,v_math,v_output,v_prefix,v_uses,v_pure,v_scratch,v_world,v_home,v_file,v_loops,v_subject,v_types,v_suffix,v_note,v_expected,v_captures,v_frame,v_broken);}

function am_parserAt(v_world,v_home,v_file,v_start){
{
const v_owner = $at($get(v_world,"homes"),$check(v_home,"Number","index"));
const v_input = $at($get(v_owner,"files"),$check(v_file,"Number","index"));
return am_Parser($check($get(v_input,"path"),"String","Parser.path"),$check($get(v_input,"text"),"String","Parser.source"),$check($get(v_input,"tokens"),"List","Parser.tokens"),$check(v_start,"N","Parser.pos"),$check($get(v_owner,"defs"),"List","Parser.defs"),am_list(),true,false,"Any",$check($get(v_owner,"prefix"),"String","Parser.prefix"),$check($get(v_owner,"uses"),"List","Parser.uses"),false,am_list(),$check(v_world,"World","Parser.world"),$check(v_home,"Z","Parser.home"),$check(v_file,"Z","Parser.file"),0,false,am_list(),"","","Any",am_list(),false,false);
}
}

function am_digitValue(v_c){
{
const v_digits = "0123456789abcdefABCDEF";
let v_i = 0;
while (((v_i<(v_digits).length)&&($index(v_digits,v_i)!==v_c))) {
v_i = $int((v_i+1));
}
if ((v_i===(v_digits).length)) {
return 99;
}
if ((v_i>15)) {
return $int((v_i-6));
}
return v_i;
}
}

function am_zeros(v_count){
{
let v_out = "";
let v_i = 0;
while ((v_i<$check(v_count,"Number","<"))) {
v_out = (v_out+"0");
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_digitRun(v_src,v_i){
{
let v_out = "";
let v_at = v_i;
while ((($check(v_at,"Number","<")<am_len(v_src))&&(am_digit($check($at(v_src,$check(v_at,"Number","index")),"String","digit.c"))||(((($at(v_src,$check(v_at,"Number","index"))==="_")&&($check(v_at,"Number",">")>$check(v_i,"Number",">")))&&($check($dynamic("+",v_at,1),"Number","<")<am_len(v_src)))&&am_digit($check($at(v_src,$check($dynamic("+",v_at,1),"Number","index")),"String","digit.c")))))) {
if (($at(v_src,$check(v_at,"Number","index"))!=="_")) {
v_out = $check($dynamic("+",v_out,$at(v_src,$check(v_at,"Number","index"))),"String","out");
}
v_at = $dynamic("+",v_at,1);
}
return am_list(v_out,v_at);
}
}

function am_radixToken(v_path,v_src,v_start,v_base){
{
let v_i = $dynamic("+",v_start,2);
let v_value = 0;
while ((($check(v_i,"Number","<")<am_len(v_src))&&(am_letter($check($at(v_src,$check(v_i,"Number","index")),"String","letter.c"))||am_digit($check($at(v_src,$check(v_i,"Number","index")),"String","digit.c"))))) {
if (($at(v_src,$check(v_i,"Number","index"))!=="_")) {
const v_d = am_digitValue($check($at(v_src,$check(v_i,"Number","index")),"String","digitValue.c"));
if ((v_d>=$check(v_base,"Number",">="))) {
am_diagnostic(v_path,v_src,v_i,$dynamic("+",$dynamic("+",$dynamic("+","invalid digit ",$at(v_src,$check(v_i,"Number","index")))," in base "),am_text(v_base)));
}
if ((v_value>$check($dynamic("/",$int((9007199254740991-v_d)),$check(v_base,"Number","/")),"Number",">"))) {
am_diagnostic(v_path,v_src,v_start,"literal is beyond the largest int");
}
v_value = $check($dynamic("+",$dynamic("*",v_value,$check(v_base,"Number","*")),v_d),"Z","value");
}
v_i = $dynamic("+",v_i,1);
}
if ((v_i===$dynamic("+",v_start,2))) {
am_diagnostic(v_path,v_src,v_start,"expected digits");
}
return am_list(am_text(v_value),v_i);
}
}

function am_numberToken(v_path,v_src,v_start){
{
const v_prefix = am_slice(v_src,$check(v_start,"Number","slice.arg2"),$check($dynamic("+",v_start,2),"Number","slice.arg3"));
if ((v_prefix==="0x")) {
return am_radixToken(v_path,v_src,v_start,16);
}
if ((v_prefix==="0b")) {
return am_radixToken(v_path,v_src,v_start,2);
}
const v_whole = am_digitRun(v_src,v_start);
let v_i = $at(v_whole,1);
if ((($at(v_src,$check(v_start,"Number","index"))==="0")&&(am_len($at(v_whole,0))>1))) {
am_diagnostic(v_path,v_src,v_start,"leading zero");
}
if (am_wideInteger(am_slice(v_src,$check(v_i,"Number","slice.arg2"),$check($dynamic("+",v_i,3),"Number","slice.arg3")))) {
return am_list($dynamic("+",$at(v_whole,0),am_slice(v_src,$check(v_i,"Number","slice.arg2"),$check($dynamic("+",v_i,3),"Number","slice.arg3"))),$dynamic("+",v_i,3));
}
let v_fraction = "";
if (((($check($dynamic("+",v_i,1),"Number","<")<am_len(v_src))&&($at(v_src,$check(v_i,"Number","index"))==="."))&&am_digit($check($at(v_src,$check($dynamic("+",v_i,1),"Number","index")),"String","digit.c")))) {
const v_run = am_digitRun(v_src,$dynamic("+",v_i,1));
v_fraction = $check($at(v_run,0),"String","fraction");
v_i = $at(v_run,1);
}
let v_power = $dynamic("+",v_i,1);
let v_negative = false;
if ((($check($dynamic("+",v_i,1),"Number","<")<am_len(v_src))&&(($at(v_src,$check($dynamic("+",v_i,1),"Number","index"))==="-")||($at(v_src,$check($dynamic("+",v_i,1),"Number","index"))==="+")))) {
v_negative = ($at(v_src,$check($dynamic("+",v_i,1),"Number","index"))==="-");
v_power = $dynamic("+",v_i,2);
}
if ((((($check(v_i,"Number",">=")>=am_len(v_src))||(($at(v_src,$check(v_i,"Number","index"))!=="e")&&($at(v_src,$check(v_i,"Number","index"))!=="E")))||($check(v_power,"Number",">=")>=am_len(v_src)))||(!am_digit($check($at(v_src,$check(v_power,"Number","index")),"String","digit.c"))))) {
if ((v_fraction==="")) {
return am_list($at(v_whole,0),v_i);
}
return am_list($dynamic("+",$dynamic("+",$at(v_whole,0),"."),v_fraction),v_i);
}
const v_run = am_digitRun(v_src,v_power);
let v_exponent = 0;
let v_k = 0;
while (((v_k<am_len($at(v_run,0)))&&(v_exponent<1000))) {
v_exponent = $int(($int((v_exponent*10))+am_digitValue($check($at($at(v_run,0),v_k),"String","digitValue.c"))));
v_k = $int((v_k+1));
}
if ((v_exponent>400)) {
am_diagnostic(v_path,v_src,v_start,"exponent is out of range");
}
if (v_negative) {
v_exponent = (-v_exponent);
}
return am_list(am_shiftPoint($dynamic("+",$at(v_whole,0),v_fraction),$int((am_len($at(v_whole,0))+v_exponent))),$at(v_run,1));
}
}

function am_shiftPoint(v_digits,v_point){
{
if (($check(v_point,"Number","<=")<=0)) {
return $check($dynamic("+",("0."+am_zeros((-$check(v_point,"Number","-")))),v_digits),"String","return");
}
let v_shown = v_digits;
if (($check(v_point,"Number",">=")>=am_len(v_digits))) {
v_shown = $dynamic("+",$dynamic("+",v_digits,am_zeros($dynamic("-",$check(v_point,"Number","-"),am_len(v_digits)))),".0");
}
else {
v_shown = $dynamic("+",$dynamic("+",am_slice(v_digits,0,$check(v_point,"Number","slice.arg3")),"."),am_slice(v_digits,$check(v_point,"Number","slice.arg2"),am_len(v_digits)));
}
let v_i = 0;
while ((($at(v_shown,v_i)==="0")&&($at(v_shown,$int((v_i+1)))!=="."))) {
v_i = $int((v_i+1));
}
return $check(am_slice(v_shown,v_i,am_len(v_shown)),"String","return");
}
}

function am_codeEscape(v_path,v_src,v_start){
{
let v_i = $dynamic("+",v_start,2);
let v_code = 0;
while (((($check(v_i,"Number","<")<am_len(v_src))&&($check(v_i,"Number","<")<$check($dynamic("+",v_start,8),"Number","<")))&&(am_digitValue($check($at(v_src,$check(v_i,"Number","index")),"String","digitValue.c"))<16))) {
v_code = $int(($int((v_code*16))+am_digitValue($check($at(v_src,$check(v_i,"Number","index")),"String","digitValue.c"))));
v_i = $dynamic("+",v_i,1);
}
if (((((am_slice(v_src,$check(v_start,"Number","slice.arg2"),$check($dynamic("+",v_start,2),"Number","slice.arg3"))!=="u{")||(v_i===$dynamic("+",v_start,2)))||($check(v_i,"Number",">=")>=am_len(v_src)))||($at(v_src,$check(v_i,"Number","index"))!=="}"))) {
am_diagnostic(v_path,v_src,$dynamic("-",$check(v_start,"Number","-"),1),"expected a character as in \\u{1F600}");
}
if (((v_code>1114111)||((v_code>=55296)&&(v_code<=57343)))) {
am_diagnostic(v_path,v_src,$dynamic("-",$check(v_start,"Number","-"),1),"no character has this number");
}
return $check(v_i,"N","return");
}
}

function am_templateText(v_path,v_src,v_start,v_tokens){
{
let v_i = v_start;
let v_out = "\"";
while (((($check(v_i,"Number","<")<am_len(v_src))&&($at(v_src,$check(v_i,"Number","index"))!=="`"))&&(am_slice(v_src,$check(v_i,"Number","slice.arg2"),$check($dynamic("+",v_i,2),"Number","slice.arg3"))!=="${"))) {
const v_c = $at(v_src,$check(v_i,"Number","index"));
if ((v_c==="\\")) {
v_i = $dynamic("+",v_i,1);
const v_escape = v_i;
if ((($check(v_i,"Number","<")<am_len(v_src))&&($at(v_src,$check(v_i,"Number","index"))==="u"))) {
v_i = am_codeEscape(v_path,v_src,v_i);
}
else {
if (((v_i===am_len(v_src))||(!am_contains("\"\\nrt`$",$at(v_src,$check(v_i,"Number","index")))))) {
am_diagnostic(v_path,v_src,$dynamic("-",$check(v_i,"Number","-"),1),"unsupported escape");
}
}
if (($check(v_i,"Number",">")>$check(v_escape,"Number",">"))) {
v_out = $check($dynamic("+",(v_out+"\\"),am_slice(v_src,$check(v_escape,"Number","slice.arg2"),$check($dynamic("+",v_i,1),"Number","slice.arg3"))),"String","out");
}
else {
if ((($at(v_src,$check(v_i,"Number","index"))==="`")||($at(v_src,$check(v_i,"Number","index"))==="$"))) {
v_out = $check($dynamic("+",v_out,$at(v_src,$check(v_i,"Number","index"))),"String","out");
}
else {
v_out = $check($dynamic("+",(v_out+"\\"),$at(v_src,$check(v_i,"Number","index"))),"String","out");
}
}
}
else {
if ((v_c==="\"")) {
v_out = (v_out+"\\\"");
}
else {
if ((v_c==="\n")) {
v_out = (v_out+"\\n");
}
else {
if ((v_c!=="\r")) {
v_out = $check($dynamic("+",v_out,v_c),"String","out");
}
}
}
}
v_i = $dynamic("+",v_i,1);
}
if ((v_i===am_len(v_src))) {
am_diagnostic(v_path,v_src,$dynamic("-",$check(v_start,"Number","-"),1),"unclosed text");
}
am_push($check(v_tokens,"List","push.arg1"),am_Token((v_out+"\""),$check($dynamic("-",$check(v_start,"Number","-"),1),"N","Token.offset")));
if (($at(v_src,$check(v_i,"Number","index"))==="`")) {
am_push($check(v_tokens,"List","push.arg1"),am_Token(")",$check(v_i,"N","Token.offset")));
return $check($dynamic("+",v_i,1),"N","return");
}
am_push($check(v_tokens,"List","push.arg1"),am_Token("+",$check(v_i,"N","Token.offset")));
am_push($check(v_tokens,"List","push.arg1"),am_Token("text",$check(v_i,"N","Token.offset")));
am_push($check(v_tokens,"List","push.arg1"),am_Token("(",$check(v_i,"N","Token.offset")));
return $check($dynamic("+",v_i,2),"N","return");
}
}

function am_diagnostic(v_path,v_source,v_offset,v_message){
{
let v_start = 0;
let v_line = 1;
let v_i = 0;
while ((v_i<$check(v_offset,"Number","<"))) {
if (($at(v_source,v_i)==="\n")) {
v_line = $int((v_line+1));
v_start = $int((v_i+1));
}
v_i = $int((v_i+1));
}
while (((v_i<am_len(v_source))&&($at(v_source,v_i)!=="\n"))) {
v_i = $int((v_i+1));
}
let v_pad = "";
let v_j = v_start;
while ((v_j<$check(v_offset,"Number","<"))) {
if (($at(v_source,v_j)==="\t")) {
v_pad = (v_pad+"\t");
}
else {
v_pad = (v_pad+" ");
}
v_j = $int((v_j+1));
}
am_fail($check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_path,":"),am_text(v_line)),":"),am_text($dynamic("+",$dynamic("-",$check(v_offset,"Number","-"),v_start),1))),": "),v_message),"\n"),am_slice(v_source,v_start,v_i)),"\n"),v_pad),"^"),"String","fail.arg1"));
}
}

function am_digit(v_c){
{
return ((v_c>="0")&&(v_c<="9"));
}
}

function am_letter(v_c){
{
return ((((v_c>="a")&&(v_c<="z"))||((v_c>="A")&&(v_c<="Z")))||(v_c==="_"));
}
}

function am_closesAnnotation(v_tokens){
{
let v_i = am_len(v_tokens);
let v_depth = 1;
while ((v_i>0)) {
v_i = $int((v_i-1));
if (v_i<0) $uint(v_i,"i");
const v_token = $get($at(v_tokens,v_i),"raw");
if ((v_token===">")) {
v_depth = $int((v_depth+1));
}
else {
if ((v_token==="<")) {
v_depth = $int((v_depth-1));
if ((v_depth===0)) {
while (((v_i>=3)&&($get($at(v_tokens,$int((v_i-2))),"raw")==="."))) {
v_i = $int((v_i-2));
if (v_i<0) $uint(v_i,"i");
}
return ((v_i>=2)&&am_contains(am_list(":","=>"),$get($at(v_tokens,$int((v_i-2))),"raw")));
}
}
else {
if (am_contains(am_list(";","=","{","}"),v_token)) {
return false;
}
}
}
}
return false;
}
}

function am_shiftBefore(v_tokens,v_start){
{
return (((am_len(v_tokens)>0)&&($get($at(v_tokens,$int((am_len(v_tokens)-1))),"raw")===">"))&&($dynamic("+",$get($at(v_tokens,$int((am_len(v_tokens)-1))),"offset"),1)===v_start));
}
}

function am_lex(v_path,v_src){
{
const v_tokens = am_list();
const v_pairs = am_list("+=","-=","*=","/=","%=","->",":=","==","!=","<=",">=","&&","||","=>","<<","&=","|=");
const v_holes = am_list();
let v_i = 0;
const v_n = (v_src).length;
while ((v_i<v_n)) {
const v_start = v_i;
const v_c = $index(v_src,v_i);
const v_pair = am_slice(v_src,v_i,$int((v_i+2)));
let v_emit = true;
v_i = $int((v_i+1));
if (am_contains(" \n\t\r",v_c)) {
v_emit = false;
}
else {
if ((v_pair==="//")) {
while (((v_i<v_n)&&($index(v_src,v_i)!=="\n"))) {
v_i = $int((v_i+1));
}
v_emit = false;
}
else {
if ((v_pair==="/*")) {
let v_depth = 1;
v_i = $int((v_i+1));
while (((v_i<v_n)&&(v_depth>0))) {
const v_next = am_slice(v_src,v_i,$int((v_i+2)));
if ((v_next==="/*")) {
v_depth = $int((v_depth+1));
v_i = $int((v_i+2));
}
else {
if ((v_next==="*/")) {
v_depth = $int((v_depth-1));
v_i = $int((v_i+2));
}
else {
v_i = $int((v_i+1));
}
}
}
if ((v_depth>0)) {
am_diagnostic(v_path,v_src,v_start,"unclosed comment");
}
v_emit = false;
}
else {
if (am_letter(v_c)) {
while (((v_i<v_n)&&(am_letter($index(v_src,v_i))||am_digit($index(v_src,v_i))))) {
v_i = $int((v_i+1));
}
}
else {
if (am_digit(v_c)) {
const v_number = am_numberToken(v_path,v_src,v_start);
am_push(v_tokens,am_Token($check($at(v_number,0),"String","Token.raw"),$uint(v_start,"Token.offset")));
v_emit = false;
v_i = $check($at(v_number,1),"Z","i");
}
else {
if ((v_c==="`")) {
am_push(v_tokens,am_Token("(",$uint(v_start,"Token.offset")));
v_i = am_templateText(v_path,v_src,v_i,v_tokens);
if (($index(v_src,$int((v_i-1)))!=="`")) {
am_push(v_holes,0);
}
v_emit = false;
}
else {
if ((((v_c==="}")&&(am_len(v_holes)>0))&&($at(v_holes,$int((am_len(v_holes)-1)))===0))) {
am_pop(v_holes);
am_push(v_tokens,am_Token(")",$uint(v_start,"Token.offset")));
am_push(v_tokens,am_Token("+",$uint(v_start,"Token.offset")));
v_i = am_templateText(v_path,v_src,v_i,v_tokens);
if (($index(v_src,$int((v_i-1)))!=="`")) {
am_push(v_holes,0);
}
v_emit = false;
}
else {
if ((v_c==="\"")) {
while (((v_i<v_n)&&($index(v_src,v_i)!=="\""))) {
if (($index(v_src,v_i)==="\\")) {
v_i = $int((v_i+1));
if (((v_i<v_n)&&($index(v_src,v_i)==="u"))) {
v_i = am_codeEscape(v_path,v_src,v_i);
}
else {
if (((v_i===v_n)||(!am_contains("\"\\nrt",$index(v_src,v_i))))) {
am_diagnostic(v_path,v_src,$int((v_i-1)),"unsupported escape");
}
}
}
else {
if ((($index(v_src,v_i)==="\n")||($index(v_src,v_i)==="\r"))) {
am_diagnostic(v_path,v_src,v_start,"unclosed string");
}
}
v_i = $int((v_i+1));
}
if ((v_i===v_n)) {
am_diagnostic(v_path,v_src,v_start,"unclosed string");
}
v_i = $int((v_i+1));
}
else {
if (((((v_pair==="==")||(v_pair==="!="))&&($int((v_i+1))<v_n))&&($index(v_src,$int((v_i+1)))==="="))) {
am_push(v_tokens,am_Token(v_pair,$uint(v_start,"Token.offset")));
v_emit = false;
v_i = $int((v_i+2));
}
else {
if (((v_pair===">=")&&(am_closesAnnotation(v_tokens)||am_shiftBefore(v_tokens,v_start)))) {
am_push(v_tokens,am_Token(">",$uint(v_start,"Token.offset")));
v_emit = false;
}
else {
if (am_contains(v_pairs,v_pair)) {
v_i = $int((v_i+1));
if ((((v_pair==="<<")&&(v_i<v_n))&&($index(v_src,v_i)==="="))) {
v_i = $int((v_i+1));
}
}
else {
if ((!am_contains("@(){}[],;.:+-*/%^!=<>&|~?",v_c))) {
am_diagnostic(v_path,v_src,v_start,("unexpected character "+v_c));
}
else {
if (((am_len(v_holes)>0)&&(v_c==="{"))) {
am_push(v_holes,$dynamic("+",am_pop(v_holes),1));
}
else {
if (((am_len(v_holes)>0)&&(v_c==="}"))) {
am_push(v_holes,$dynamic("-",$check(am_pop(v_holes),"Number","-"),1));
}
}
}
}
}
}
}
}
}
}
}
}
}
}
if (v_emit) {
am_push(v_tokens,am_Token(am_slice(v_src,v_start,v_i),$uint(v_start,"Token.offset")));
}
}
am_push(v_tokens,am_Token("",v_n));
return v_tokens;
}
}

function am_peek(v_p){
{
return $check($get($at($get(v_p,"tokens"),$check($get(v_p,"pos"),"Number","index")),"raw"),"String","return");
}
}

function am_position(v_p){
{
return $check($get($at($get(v_p,"tokens"),$check($get(v_p,"pos"),"Number","index")),"offset"),"N","return");
}
}

function am_previous(v_p){
{
return $check($get($at($get(v_p,"tokens"),$check($dynamic("-",$check($get(v_p,"pos"),"Number","-"),1),"Number","index")),"offset"),"N","return");
}
}

function am_complain(v_p,v_offset,v_message){
{
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_offset,$dynamic("+",v_message,$get(v_p,"note")));
}
}

function am_error(v_p,v_message){
{
am_complain(v_p,$get($at($get(v_p,"tokens"),$check($get(v_p,"pos"),"Number","index")),"offset"),v_message);
}
}

function am_take(v_p){
{
const v_word = am_peek(v_p);
if ((v_word==="")) {
am_error(v_p,"unexpected end of input");
}
$set(v_p,"pos",$dynamic("+",$get(v_p,"pos"),1));
return v_word;
}
}

function am_eat(v_p,v_word){
{
if ((am_peek(v_p)!==v_word)) {
return false;
}
am_take(v_p);
return true;
}
}

function am_expect(v_p,v_word){
{
if ((!am_eat(v_p,v_word))) {
am_error(v_p,$dynamic("+",$dynamic("+","expected '",v_word),"'"));
}
}
}

function am_shiftsRight(v_p,v_at){
{
return ((($get($at($get(v_p,"tokens"),$check(v_at,"Number","index")),"raw")===">")&&($get($at($get(v_p,"tokens"),$check($dynamic("+",v_at,1),"Number","index")),"raw")===">"))&&($get($at($get(v_p,"tokens"),$check($dynamic("+",v_at,1),"Number","index")),"offset")===$dynamic("+",$get($at($get(v_p,"tokens"),$check(v_at,"Number","index")),"offset"),1)));
}
}

function am_operatorAt(v_p){
{
if (am_shiftsRight(v_p,$get(v_p,"pos"))) {
return ">>";
}
return am_peek(v_p);
}
}

function am_assignmentAt(v_p,v_at){
{
if (($check(v_at,"Number",">=")>=am_len($get(v_p,"tokens")))) {
return "";
}
const v_raw = $get($at($get(v_p,"tokens"),$check(v_at,"Number","index")),"raw");
if (am_contains(am_list("=","+=","-=","*=","/=","%=","&=","|=","<<="),v_raw)) {
return $check(v_raw,"String","return");
}
if (((((v_raw===">")&&am_shiftsRight(v_p,v_at))&&($get($at($get(v_p,"tokens"),$check($dynamic("+",v_at,2),"Number","index")),"raw")==="="))&&($get($at($get(v_p,"tokens"),$check($dynamic("+",v_at,2),"Number","index")),"offset")===$dynamic("+",$get($at($get(v_p,"tokens"),$check(v_at,"Number","index")),"offset"),2)))) {
return ">>=";
}
return "";
}
}

function am_takeAssignment(v_p){
{
const v_op = am_assignmentAt(v_p,$get(v_p,"pos"));
if ((v_op===">>=")) {
$set(v_p,"pos",$dynamic("+",$get(v_p,"pos"),2));
}
am_take(v_p);
return v_op;
}
}

function am_name(v_p){
{
const v_word = am_peek(v_p);
const v_reserved = am_list("function","record","const","let","return","if","else","while","for","true","false","requires","ensures","mod","in","xor","break","continue");
if ((((v_word==="")||(!am_letter($index(v_word,0))))||am_contains(v_reserved,v_word))) {
am_error(v_p,"expected an identifier");
}
return am_take(v_p);
}
}

class $type_Constant extends $Record {constructor(v_home,v_file,v_start,v_target,v_value,v_busy){super();this.am_home=v_home;this.am_file=v_file;this.am_start=v_start;this.am_target=v_target;this.am_value=v_value;this.am_busy=v_busy;}}
$define($type_Constant,"Constant",{am_value:"Any",am_busy:"Bool"});
function am_Constant(v_home,v_file,v_start,v_target,v_value,v_busy){return new $type_Constant(v_home,v_file,v_start,v_target,v_value,v_busy);}

function am_constantDef(v_p,v_program){
{
const v_start = $get(v_p,"pos");
const v_id = am_name(v_p);
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
am_declare(v_p,am_Signature(v_id,am_list(),"Any","const",am_Constant($check($get(v_p,"home"),"Z","Constant.home"),$check($get(v_p,"file"),"Z","Constant.file"),$check(v_start,"N","Constant.start"),$check($dynamic("+",$get(v_p,"prefix"),v_id),"String","Constant.target"),false,false)));
am_skipConstant(v_p);
return undefined;
}
const v_at = am_position(v_p);
const v_sig = am_find($get(v_p,"defs"),v_id);
const v_value = am_constantValue(v_p,v_sig,v_at);
am_skipConstant(v_p);
am_push($check($get(v_program,"functions"),"List","push.arg1"),am_Fn($check($get(v_p,"path"),"String","Fn.path"),v_at,$check($dynamic("+",$get(v_p,"prefix"),v_id),"String","Fn.name"),"constant",am_list(),(v_value).am_ty,am_list(),am_list(),am_list(am_Expr(v_at,"return",(v_value).am_ty,"",am_list($get($get(v_sig,"origin"),"value")))),am_list(),""));
}
}

function am_skipConstant(v_p){
{
let v_depth = 0;
while (((v_depth>0)||(am_peek(v_p)!==";"))) {
const v_word = am_take(v_p);
if ((v_word==="{")) {
v_depth = $int((v_depth+1));
}
if ((v_word==="}")) {
v_depth = $int((v_depth-1));
}
}
am_take(v_p);
}
}

function am_constantValue(v_p,v_sig,v_offset){
{
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
return am_Expr($check(v_offset,"N","Expr.offset"),"empty","Any","",am_list());
}
const v_origin = $get(v_sig,"origin");
if (($get(v_origin,"value")===false)) {
if ($check($get(v_origin,"busy"),"Bool","if")) {
am_complain(v_p,v_offset,$dynamic("+",$dynamic("+","constant ",$get(v_sig,"name"))," depends on itself"));
}
$set(v_origin,"busy",true);
const v_q = am_parserAt($get(v_p,"world"),$get(v_origin,"home"),$get(v_origin,"file"),$get(v_origin,"start"));
v_q.am_pure = true;
const v_id = am_name(v_q);
const v_ty = am_annotation(v_q,":");
am_expect(v_q,"=");
v_q.am_expected = v_ty;
const v_value = am_foldInteger(am_annotated(v_q,am_expression(v_q,1),v_ty,v_id));
am_expect(v_q,";");
if (((((!am_scalarType((v_value).am_ty))&&((v_value).am_ty!=="Number"))&&(!am_typedList((v_value).am_ty)))&&(am_listed((v_value).am_ty)||(!am_unmarked($get(v_p,"world"),(v_value).am_ty))))) {
am_complain(v_q,(v_value).am_offset,"a constant needs a scalar or a typed array, as in const xs: Array<int> = [1, 2];");
}
$set(v_origin,"value",v_value);
$set(v_origin,"busy",false);
}
const v_value = $get(v_origin,"value");
if (am_typedList($get(v_value,"ty"))) {
return am_Expr($check(v_offset,"N","Expr.offset"),"call",$check($get(v_value,"ty"),"String","Expr.ty"),$check($get(v_origin,"target"),"String","Expr.value"),am_list());
}
return am_Expr($check(v_offset,"N","Expr.offset"),$check($get(v_value,"kind"),"String","Expr.kind"),$check($get(v_value,"ty"),"String","Expr.ty"),$check($get(v_value,"value"),"String","Expr.value"),$check($get(v_value,"args"),"List","Expr.args"));
}
}

function am_foldInteger(v_e){
{
const v_known = am_integerOf(v_e);
if ((am_len(v_known)===0)) {
return $check(v_e,"Expr","return");
}
if (($check($at(v_known,0),"Number","<")<0)) {
const v_size = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"literal","Z",am_text((-$check($at(v_known,0),"Number","-"))),am_list());
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"unary","Z","-",am_list(v_size));
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"literal",$check($get(v_e,"ty"),"String","Expr.ty"),am_text($at(v_known,0)),am_list());
}
}

function am_integerOf(v_e){
{
const v_none = am_list();
if ((!am_integer($get(v_e,"ty")))) {
return v_none;
}
if (($get(v_e,"kind")==="literal")) {
let v_value = 0;
let v_i = 0;
while ((v_i<am_len($get(v_e,"value")))) {
const v_d = am_digitValue($check($at($get(v_e,"value"),v_i),"String","digitValue.c"));
if ((v_value>($int((9007199254740991-v_d))/10))) {
return v_none;
}
v_value = $int(($int((v_value*10))+v_d));
v_i = $int((v_i+1));
}
return am_list(v_value);
}
if (($get(v_e,"kind")==="check")) {
const v_inner = am_integerOf($at($get(v_e,"args"),0));
if (((am_len(v_inner)===0)||(($get(v_e,"ty")==="N")&&($check($at(v_inner,0),"Number","<")<0)))) {
return v_none;
}
return v_inner;
}
if ((($get(v_e,"kind")!=="binary")&&(!(($get(v_e,"kind")==="unary")&&($get(v_e,"value")==="-"))))) {
return v_none;
}
const v_a = am_integerOf($at($get(v_e,"args"),0));
if ((am_len(v_a)===0)) {
return v_none;
}
if (($get(v_e,"kind")==="unary")) {
if (($at(v_a,0)===0)) {
return v_none;
}
return am_list((-$check($at(v_a,0),"Number","-")));
}
const v_b = am_integerOf($at($get(v_e,"args"),1));
if ((am_len(v_b)===0)) {
return v_none;
}
if (((am_abs($check($at(v_a,0),"Number","abs.arg1"))>1000000000)||(am_abs($check($at(v_b,0),"Number","abs.arg1"))>1000000))) {
return v_none;
}
if (($get(v_e,"value")==="+")) {
return am_list($dynamic("+",$at(v_a,0),$at(v_b,0)));
}
if (($get(v_e,"value")==="-")) {
return am_list($dynamic("-",$check($at(v_a,0),"Number","-"),$check($at(v_b,0),"Number","-")));
}
if ((($check($at(v_a,0),"Number","<=")<=0)||($check($at(v_b,0),"Number","<=")<=0))) {
return v_none;
}
if (($get(v_e,"value")==="*")) {
return am_list($dynamic("*",$check($at(v_a,0),"Number","*"),$check($at(v_b,0),"Number","*")));
}
if (($get(v_e,"value")==="%")) {
return am_list($dynamic("%",$check($at(v_a,0),"Number","%"),$check($at(v_b,0),"Number","%")));
}
return v_none;
}
}

function am_builtin(v_defs,v_id,v_args,v_ty){
{
const v_params = am_list();
let v_i = 0;
while ((v_i<am_len(v_args))) {
am_push(v_params,am_Binding(("arg"+am_text($int((v_i+1)))),$check($at(v_args,v_i),"String","Binding.ty"),false));
v_i = $int((v_i+1));
}
am_push($check(v_defs,"List","push.arg1"),am_Signature($check(v_id,"String","Signature.name"),v_params,$check(v_ty,"String","Signature.ty"),"builtin",false));
}
}

function am_builtins(){
{
const v_defs = am_list();
am_builtin(v_defs,"encode",am_list("Any"),"String");
am_builtin(v_defs,"lowerBound",am_list("List:Z","Z"),"N");
am_builtin(v_defs,"isSorted",am_list("List:Z"),"Bool");
am_builtin(v_defs,"sorted",am_list("List:Z"),"List:Z");
am_builtin(v_defs,"half",am_list("N"),"N");
am_builtin(v_defs,"assert",am_list("Bool"),"Unit");
am_builtin(v_defs,"print",am_list("Any"),"Unit");
am_builtin(v_defs,"fail",am_list("String"),"Unit");
am_builtin(v_defs,"sibling",am_list("String","String"),"String");
am_builtin(v_defs,"read",am_list("String"),"String");
am_builtin(v_defs,"arg",am_list("N"),"String");
am_builtin(v_defs,"text",am_list("Any"),"String");
am_builtin(v_defs,"quote",am_list("String"),"String");
am_builtin(v_defs,"list",am_list(),"List");
am_builtin(v_defs,"len",am_list("Any"),"N");
am_builtin(v_defs,"push",am_list("List","Any"),"Unit");
am_builtin(v_defs,"pop",am_list("List"),"Any");
am_builtin(v_defs,"slice",am_list("Any","Number","Number"),"Any");
am_builtin(v_defs,"contains",am_list("Any","Any"),"Bool");
am_builtin(v_defs,"join",am_list("List","String"),"String");
am_builtin(v_defs,"sqrt",am_list("Number"),"Number");
am_builtin(v_defs,"abs",am_list("Number"),"Number");
am_builtin(v_defs,"floor",am_list("Number"),"Number");
am_builtin(v_defs,"min",am_list("Number","Number"),"Number");
am_builtin(v_defs,"max",am_list("Number","Number"),"Number");
return v_defs;
}
}

function am_systemBindings(v_defs){
{
am_collectionBindings(v_defs);
am_memoryBindings(v_defs);
am_builtin(v_defs,"sys.show",am_list("Any"),"String");
am_builtin(v_defs,"sys.showJson",am_list("Any"),"String");
am_builtin(v_defs,"sys.part",am_list("Any"),"String");
am_builtin(v_defs,"sys.partJson",am_list("Any"),"String");
am_builtin(v_defs,"sys.same",am_list("Any","Any"),"Bool");
am_builtin(v_defs,"sys.hash",am_list("Any"),"Z");
am_builtin(v_defs,"sys.cut",am_list("Any","N"),"Unit");
am_builtin(v_defs,"sys.split",am_list("String","String"),"List:String");
am_builtin(v_defs,"sys.indexOf",am_list("String","String","N"),"Z");
am_builtin(v_defs,"sys.decimal",am_list("String"),"Number");
am_builtin(v_defs,"sys.codeUnit",am_list("String","N"),"N");
am_builtin(v_defs,"sys.character",am_list("N"),"String");
am_builtin(v_defs,"sys.capture",am_list("String","List:String"),"List:String");
am_builtin(v_defs,"sys.run",am_list("String","List:String"),"Z");
am_builtin(v_defs,"sys.args",am_list(),"List:String");
am_builtin(v_defs,"sys.stdin",am_list(),"String");
am_builtin(v_defs,"sys.readLine",am_list("N"),"List:String");
am_builtin(v_defs,"sys.write",am_list("String","Bool"),"Unit");
am_builtin(v_defs,"sys.exit",am_list("N"),"Unit");
am_builtin(v_defs,"sys.env",am_list("String","String"),"String");
am_builtin(v_defs,"sys.tryRead",am_list("String"),"List:String");
am_builtin(v_defs,"sys.chunk",am_list("String","N","N"),"List:String");
am_builtin(v_defs,"sys.create",am_list("String","String"),"String");
am_builtin(v_defs,"sys.isFile",am_list("String"),"Bool");
am_builtin(v_defs,"sys.entries",am_list("String"),"List:String");
am_builtin(v_defs,"sys.clock",am_list("Bool"),"N");
am_builtin(v_defs,"sys.iso",am_list("N"),"String");
}
}

function am_collectionBindings(v_defs){
{
am_builtin(v_defs,"sys.newMap",am_list(),"StringMap");
am_builtin(v_defs,"sys.mapSize",am_list("StringMap"),"N");
am_builtin(v_defs,"sys.mapHas",am_list("StringMap","String"),"Bool");
am_builtin(v_defs,"sys.mapSet",am_list("StringMap","String","String"),"Unit");
am_builtin(v_defs,"sys.mapGet",am_list("StringMap","String","String"),"String");
am_builtin(v_defs,"sys.mapRemove",am_list("StringMap","String"),"Bool");
am_builtin(v_defs,"sys.mapKeys",am_list("StringMap"),"List:String");
am_builtin(v_defs,"sys.newSet",am_list(),"StringSet");
am_builtin(v_defs,"sys.setSize",am_list("StringSet"),"N");
am_builtin(v_defs,"sys.setHas",am_list("StringSet","String"),"Bool");
am_builtin(v_defs,"sys.setAdd",am_list("StringSet","String"),"Bool");
am_builtin(v_defs,"sys.setRemove",am_list("StringSet","String"),"Bool");
am_builtin(v_defs,"sys.setValues",am_list("StringSet"),"List:String");
am_builtin(v_defs,"sys.newStrings",am_list(),"StringBuffer");
am_builtin(v_defs,"sys.appendString",am_list("StringBuffer","String"),"Unit");
am_builtin(v_defs,"sys.strings",am_list("StringBuffer","Bool"),"List:String");
am_builtin(v_defs,"sys.newInts",am_list(),"IntBuffer");
am_builtin(v_defs,"sys.appendInt",am_list("IntBuffer","Z"),"Unit");
am_builtin(v_defs,"sys.intAt",am_list("IntBuffer","N"),"Z");
am_builtin(v_defs,"sys.setInt",am_list("IntBuffer","N","Z"),"Unit");
am_builtin(v_defs,"sys.ints",am_list("IntBuffer","Bool"),"List:Z");
am_builtin(v_defs,"sys.chunks",am_list("List:Z","N"),"List:List:Z");
}
}

function am_memoryBindings(v_defs){
{
am_builtin(v_defs,"sys.newBytes",am_list("N"),"Bytes");
am_builtin(v_defs,"sys.span",am_list("Bytes","N","N"),"Bytes");
am_builtin(v_defs,"sys.copyBytes",am_list("Bytes","N","Bytes"),"Unit");
am_builtin(v_defs,"sys.load",am_list("Bytes","N","Z"),"Z");
am_builtin(v_defs,"sys.store",am_list("Bytes","N","Z","Z"),"Unit");
am_builtin(v_defs,"sys.loadReal",am_list("Bytes","N","Z"),"Number");
am_builtin(v_defs,"sys.storeReal",am_list("Bytes","N","Z","R"),"Unit");
am_builtin(v_defs,"sys.call",am_list("N","List"),"Z");
}
}

class $type_TypeDef extends $Record {constructor(v_name,v_kind,v_members,v_path,v_home,v_made){super();this.am_name=v_name;this.am_kind=v_kind;this.am_members=v_members;this.am_path=v_path;this.am_home=v_home;this.am_made=v_made;}}
$define($type_TypeDef,"TypeDef",{});
function am_TypeDef(v_name,v_kind,v_members,v_path,v_home,v_made){return new $type_TypeDef(v_name,v_kind,v_members,v_path,v_home,v_made);}

function am_typedList(v_ty){
{
return (am_slice(v_ty,0,5)==="List:");
}
}

function am_listed(v_ty){
{
return ((v_ty==="IntBuffer")||(am_slice(v_ty,0,4)==="Vec:"));
}
}

function am_listOf(v_item){
{
if ((v_item==="Z")) {
return "IntBuffer";
}
return $check($dynamic("+","Vec:",v_item),"String","return");
}
}

function am_element(v_ty){
{
if ((v_ty==="String")) {
return "String";
}
if ((v_ty==="Bytes")) {
return "N";
}
if ((v_ty==="IntBuffer")) {
return "Z";
}
if (am_listed(v_ty)) {
return $check(am_slice(v_ty,4,am_len(v_ty)),"String","return");
}
if (am_typedList(v_ty)) {
return $check(am_slice(v_ty,5,am_len(v_ty)),"String","return");
}
return "Any";
}
}

function am_inPieces(v_world,v_ty){
{
let v_inner = v_ty;
while ((am_slice(v_inner,0,4)==="Vec:")) {
v_inner = am_slice(v_inner,4,am_len(v_inner));
}
const v_def = am_find($get(v_world,"types"),v_inner);
return ((v_def!==false)&&($get(v_def,"kind")==="struct"));
}
}

function am_integer(v_ty){
{
return ((v_ty==="Z")||(v_ty==="N"));
}
}

function am_boundedInteger(v_ty){
{
if (((v_ty==="")||(($at(v_ty,0)!=="i")&&($at(v_ty,0)!=="u")))) {
return false;
}
return am_contains(am_list("i8","u8","i16","u16","i32","u32"),v_ty);
}
}

function am_integral(v_ty){
{
return (am_integer(v_ty)||am_boundedInteger(v_ty));
}
}

function am_numeric(v_ty){
{
return (am_integral(v_ty)||am_contains(am_list("R","Number","f32"),v_ty));
}
}

function am_textual(v_ty){
{
return ((v_ty==="String")||(v_ty==="char"));
}
}

function am_scalarType(v_ty){
{
return (((am_wideInteger(v_ty)||(am_numeric(v_ty)&&(v_ty!=="Number")))||(v_ty==="Bool"))||am_textual(v_ty));
}
}

function am_collection(v_ty){
{
return am_contains(am_list("StringMap","StringSet","StringBuffer","IntBuffer","NumBuffer","Bytes"),v_ty);
}
}

function am_primitive(v_ty){
{
return ((((am_fallible(v_ty)||am_typedList(v_ty))||am_scalarType(v_ty))||am_collection(v_ty))||am_contains(am_list("Number","List","Vec","Any","Unit"),v_ty));
}
}

function am_canonical(v_ty){
{
if ((v_ty==="int")) {
return "Z";
}
if ((v_ty==="uint")) {
return "N";
}
if ((v_ty==="byte")) {
return "u8";
}
if (((v_ty==="number")||(v_ty==="f64"))) {
return "R";
}
if ((v_ty==="string")) {
return "String";
}
if (((v_ty==="boolean")||(v_ty==="bool"))) {
return "Bool";
}
if ((v_ty==="void")) {
return "Unit";
}
if ((v_ty==="Array")) {
return "List";
}
return $check(v_ty,"String","return");
}
}

function am_typeName(v_ty){
{
if (am_fallible(v_ty)) {
return (((("Result<"+am_typeName(am_payloadType(v_ty,true)))+", ")+am_typeName(am_payloadType(v_ty,false)))+">");
}
if (am_typedList(v_ty)) {
return (("Array<"+am_typeName(am_element(v_ty)))+">");
}
if ((am_listed(v_ty)&&(v_ty!=="IntBuffer"))) {
return (("List<"+am_typeName(am_element(v_ty)))+">");
}
if (((v_ty!=="")&&($at(v_ty,$int((am_len(v_ty)-1)))===">"))) {
return am_madeName(v_ty);
}
if ((v_ty==="Z")) {
return "int";
}
if ((v_ty==="N")) {
return "uint";
}
if (((v_ty==="R")||(v_ty==="Number"))) {
return "number";
}
if ((v_ty==="String")) {
return "string";
}
if ((v_ty==="Bool")) {
return "boolean";
}
if ((v_ty==="Unit")) {
return "void";
}
if ((v_ty==="List")) {
return "Array";
}
if (((v_ty!=="")&&($at(v_ty,0)==="?"))) {
return $check(am_slice(v_ty,1,am_len(v_ty)),"String","return");
}
if ((v_ty==="std$Option")) {
return "Option";
}
if ((v_ty==="$R")) {
return "R";
}
return am_spelled(v_ty,".");
}
}

function am_madeName(v_ty){
{
const v_parts = am_typeParts(v_ty);
const v_names = am_list();
let v_i = 0;
while ((v_i<am_len(v_parts))) {
am_push(v_names,am_typeName($at(v_parts,v_i)));
v_i = $int((v_i+1));
}
if (am_tupleType(v_ty)) {
return (("("+am_join(v_names,", "))+")");
}
if ((am_typeHead(v_ty)!=="Fn")) {
return (((am_typeName(am_typeHead(v_ty))+"<")+am_join(v_names,", "))+">");
}
const v_output = am_pop(v_names);
return $check($dynamic("+",(("("+am_join(v_names,", "))+") => "),v_output),"String","return");
}
}

function am_spelled(v_id,v_mark){
{
let v_out = "";
let v_i = 0;
while ((v_i<am_len(v_id))) {
if (($at(v_id,v_i)==="$")) {
v_out = $check($dynamic("+",v_out,v_mark),"String","out");
}
else {
v_out = $check($dynamic("+",v_out,$at(v_id,v_i)),"String","out");
}
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_shownName(v_id){
{
let v_from = 0;
if ((am_slice(v_id,0,4)==="std$")) {
v_from = 4;
}
let v_i = v_from;
while (((v_i<am_len(v_id))&&(!((($at(v_id,v_i)==="$")&&($int((v_i+1))<am_len(v_id)))&&((($at(v_id,$int((v_i+1)))==="$")||am_contains("0123456789",$at(v_id,$int((v_i+1)))))||(am_slice(v_id,v_i,am_len(v_id))==="$open")))))) {
v_i = $int((v_i+1));
}
return am_spelled(am_slice(v_id,v_from,v_i),".");
}
}

function am_outline(v_p){
{
let v_depth = 0;
let v_i = 0;
while (($int((v_i+1))<am_len($get(v_p,"tokens")))) {
const v_raw = $get($at($get(v_p,"tokens"),v_i),"raw");
if (((v_raw==="{")||(v_raw==="("))) {
v_depth = $int((v_depth+1));
}
else {
if (((v_raw==="}")||(v_raw===")"))) {
v_depth = $int((v_depth-1));
}
else {
if (((((v_depth===0)&&($int((v_i+2))<am_len($get(v_p,"tokens"))))&&($get($at($get(v_p,"tokens"),$int((v_i+2))),"raw")==="<"))&&am_contains(am_list("record","struct","enum","function"),v_raw))) {
am_template(v_p,v_raw,v_i);
}
else {
if (((v_depth===0)&&(((v_raw==="record")||((v_raw==="struct")&&($get($at($get(v_p,"tokens"),$int((v_i+2))),"raw")==="(")))||((v_raw==="enum")&&($get($at($get(v_p,"tokens"),$int((v_i+2))),"raw")==="{"))))) {
const v_id = am_typeId(v_p,$get($at($get(v_p,"tokens"),$int((v_i+1))),"raw"));
if ((am_find($get($get(v_p,"world"),"types"),v_id)===false)) {
am_push($check($get($get(v_p,"world"),"types"),"List","push.arg1"),am_TypeDef(v_id,$check(v_raw,"String","TypeDef.kind"),am_list(),$check($get(v_p,"path"),"String","TypeDef.path"),$check($get(v_p,"home"),"Z","TypeDef.home"),false));
}
}
}
}
}
v_i = $int((v_i+1));
}
}
}

function am_typeId(v_p,v_id){
{
if (($dynamic("+",$get(v_p,"prefix"),v_id)==="R")) {
return "$R";
}
return $check($dynamic("+",$get(v_p,"prefix"),v_id),"String","return");
}
}

function am_declaredType(v_p,v_id){
{
const v_def = am_find($get(v_p,"defs"),v_id);
if ((v_def!==false)) {
if ((($get(v_def,"kind")!=="struct")&&($get(v_def,"kind")!=="enum"))) {
return false;
}
return am_find($get($get(v_p,"world"),"types"),$get(v_def,"ty"));
}
return am_find($get($get(v_p,"world"),"types"),am_typeId(v_p,v_id));
}
}

function am_functionOf(v_world,v_parts){
{
const v_id = (("Fn<"+am_join($check(v_parts,"List","join.arg1"),","))+">");
if ((am_find($get(v_world,"types"),v_id)===false)) {
am_push($check($get(v_world,"types"),"List","push.arg1"),am_TypeDef(v_id,"fn",am_list(),"",0,true));
}
return v_id;
}
}

function am_callableType(v_ty){
{
return (am_slice(v_ty,0,3)==="Fn<");
}
}

function am_functionType(v_p){
{
const v_parts = am_list();
am_expect(v_p,"(");
let v_more = (!am_eat(v_p,")"));
while (v_more) {
if (($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),1),"Number","index")),"raw")===":")) {
am_name(v_p);
am_take(v_p);
}
am_push(v_parts,am_typeExpression(v_p));
v_more = am_eat(v_p,",");
if ((!v_more)) {
am_expect(v_p,")");
}
}
am_expect(v_p,"=>");
am_push(v_parts,am_outputType(v_p));
return am_functionOf($get(v_p,"world"),v_parts);
}
}

function am_annotation(v_p,v_marker){
{
if ((!am_eat(v_p,v_marker))) {
return "Any";
}
return am_typeExpression(v_p);
}
}

function am_typeExpression(v_p){
{
if ((am_peek(v_p)==="(")) {
if (($get($at($get(v_p,"tokens"),am_closingAfter(v_p)),"raw")!=="=>")) {
return am_tupleAnnotation(v_p);
}
return am_functionType(v_p);
}
let v_ty = am_name(v_p);
if (((v_ty==="List")&&(am_peek(v_p)==="<"))) {
return am_listType(v_p);
}
while (am_eat(v_p,".")) {
v_ty = ((v_ty+".")+am_name(v_p));
}
const v_bound = am_find($get(v_p,"types"),v_ty);
if ((v_bound!==false)) {
return $check($get(v_bound,"target"),"String","return");
}
const v_generic = am_templateNamed(v_p,v_ty);
if (((v_generic!==false)&&($get(v_generic,"kind")!=="function"))) {
if ((am_peek(v_p)!=="<")) {
am_error(v_p,(((("missing type arguments for "+am_typeName($get(v_generic,"name")))+", as in ")+v_ty)+"<int>"));
}
const v_at = am_position(v_p);
const v_types = am_typeArguments(v_p);
if ((($get(v_generic,"name")==="std$Option")&&(am_len(v_types)===1))) {
am_optionPayload(v_p,v_at,$at(v_types,0));
}
return (am_madeType(v_p,v_generic,v_types)).am_name;
}
v_ty = am_canonical(v_ty);
if (((v_ty==="List")&&am_eat(v_p,"<"))) {
return ("List:"+am_arrayItem(v_p));
}
if (((!am_primitive(v_ty))||(v_ty==="R"))) {
const v_def = am_declaredType(v_p,v_ty);
if ((v_def!==false)) {
return $check($get(v_def,"name"),"String","return");
}
if ((v_ty==="R")) {
return v_ty;
}
if ($check($get(v_p,"checking"),"Bool","if")) {
am_error(v_p,("unknown type "+v_ty));
}
}
return v_ty;
}
}

function am_optionPayload(v_p,v_at,v_ty){
{
if ((am_fallible(v_ty)||am_contains(am_list("List","Any","Unit"),v_ty))) {
am_complain(v_p,v_at,("Option payload needs a type of its own, not "+am_typeName(v_ty)));
}
}
}

function am_listType(v_p){
{
const v_at = am_position(v_p);
const v_types = am_typeArguments(v_p);
if ((am_len(v_types)!==1)) {
am_complain(v_p,v_at,("List takes 1 type, got "+am_text(am_len(v_types))));
}
if ((am_fallible($at(v_types,0))||am_contains(am_list("Any","List","Unit"),$at(v_types,0)))) {
am_complain(v_p,v_at,("a List needs one type for its elements, not "+am_typeName($at(v_types,0))));
}
return am_listOf($at(v_types,0));
}
}

function am_arrayItem(v_p){
{
const v_at = am_position(v_p);
const v_item = am_typeExpression(v_p);
am_expect(v_p,">");
am_dataOnly(v_p,v_at,v_item,"Array element");
return v_item;
}
}

function am_dataOnly(v_p,v_at,v_ty,v_where){
{
if (((!$check($get(v_p,"checking"),"Bool","!"))||am_holdsData($get(v_p,"world"),v_ty,am_list()))) {
return undefined;
}
if (am_holdsData($get(v_p,"world"),v_ty,am_list("=>"))) {
am_push($check($get($get(v_p,"world"),"arrays"),"List","push.arg1"),am_Place($check($get(v_p,"path"),"String","Place.path"),$check(v_at,"N","Place.offset"),$check(v_ty,"String","Place.ty")));
return undefined;
}
am_complain(v_p,v_at,$dynamic("+",$dynamic("+",v_where," expected a scalar or typed array element, enum, tuple or data record, got "),am_typeName(v_ty)));
}
}

function am_holdsData(v_world,v_ty,v_seen){
{
if (((am_scalarType(v_ty)||am_openType(v_ty))||am_contains(v_seen,v_ty))) {
return true;
}
if (am_typedList(v_ty)) {
return am_holdsData(v_world,am_element(v_ty),v_seen);
}
const v_def = am_find($get(v_world,"types"),v_ty);
if (((v_def===false)||($get(v_def,"kind")==="fn"))) {
return ((v_def!==false)&&am_contains(v_seen,"=>"));
}
am_push($check(v_seen,"List","push.arg1"),v_ty);
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
let v_fields = am_list($at($get(v_def,"members"),v_i));
if (($get(v_def,"kind")==="enum")) {
v_fields = $check($get($at($get(v_def,"members"),v_i),"fields"),"List","fields");
}
let v_j = 0;
while ((v_j<am_len(v_fields))) {
if (((($get(v_def,"kind")!=="enum")&&$check($get($at(v_fields,v_j),"writable"),"Bool","&&"))&&(!am_scalarType($get($at(v_fields,v_j),"ty"))))) {
return false;
}
if ((!am_holdsData(v_world,$get($at(v_fields,v_j),"ty"),v_seen))) {
return false;
}
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
return true;
}
}

class $type_Template extends $Record {constructor(v_name,v_kind,v_params,v_home,v_file,v_start,v_sig){super();this.am_name=v_name;this.am_kind=v_kind;this.am_params=v_params;this.am_home=v_home;this.am_file=v_file;this.am_start=v_start;this.am_sig=v_sig;}}
$define($type_Template,"Template",{am_sig:"Any"});
function am_Template(v_name,v_kind,v_params,v_home,v_file,v_start,v_sig){return new $type_Template(v_name,v_kind,v_params,v_home,v_file,v_start,v_sig);}

class $type_Instance extends $Record {constructor(v_name,v_template,v_types,v_ready){super();this.am_name=v_name;this.am_template=v_template;this.am_types=v_types;this.am_ready=v_ready;}}
$define($type_Instance,"Instance",{am_ready:"Bool"});
function am_Instance(v_name,v_template,v_types,v_ready){return new $type_Instance(v_name,v_template,v_types,v_ready);}

class $type_Known extends $Record {constructor(v_name,v_target,v_firm){super();this.am_name=v_name;this.am_target=v_target;this.am_firm=v_firm;}}
$define($type_Known,"Known",{am_target:"String",am_firm:"Bool"});
function am_Known(v_name,v_target,v_firm){return new $type_Known(v_name,v_target,v_firm);}

function am_typeParts(v_ty){
{
const v_parts = am_list();
let v_i = 0;
while (((v_i<am_len(v_ty))&&($at(v_ty,v_i)!=="<"))) {
v_i = $int((v_i+1));
}
let v_from = $int((v_i+1));
let v_depth = 0;
while ((v_i<am_len(v_ty))) {
const v_c = $at(v_ty,v_i);
if ((v_c==="<")) {
v_depth = $int((v_depth+1));
}
if (((v_depth===1)&&((v_c===",")||(v_c===">")))) {
am_push(v_parts,am_slice(v_ty,v_from,v_i));
v_from = $int((v_i+1));
}
if ((v_c===">")) {
v_depth = $int((v_depth-1));
}
v_i = $int((v_i+1));
}
return v_parts;
}
}

function am_typeHead(v_ty){
{
let v_i = 0;
while (((v_i<am_len(v_ty))&&($at(v_ty,v_i)!=="<"))) {
v_i = $int((v_i+1));
}
return $check(am_slice(v_ty,0,v_i),"String","return");
}
}

function am_openType(v_ty){
{
let v_i = 0;
while ((v_i<am_len(v_ty))) {
if (($at(v_ty,v_i)==="?")) {
return true;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_filled(v_p,v_ty,v_known){
{
if ((!am_openType(v_ty))) {
return $check(v_ty,"String","return");
}
let v_out = "";
let v_i = 0;
while ((v_i<am_len(v_ty))) {
if (($at(v_ty,v_i)==="?")) {
let v_j = $int((v_i+1));
while (((v_j<am_len(v_ty))&&(am_letter($check($at(v_ty,v_j),"String","letter.c"))||am_digit($check($at(v_ty,v_j),"String","digit.c"))))) {
v_j = $int((v_j+1));
}
const v_bound = am_find(v_known,am_slice(v_ty,$int((v_i+1)),v_j));
if ((v_bound===false)) {
v_out = $check($dynamic("+",v_out,am_slice(v_ty,v_i,v_j)),"String","out");
}
else {
if (((($get(v_bound,"target")==="Z")&&(v_i>=4))&&(am_slice(v_ty,$int((v_i-4)),v_i)==="Vec:"))) {
v_out = (am_slice(v_out,0,$int(((v_out).length-4)))+am_listOf("Z"));
}
else {
v_out = $check($dynamic("+",v_out,$get(v_bound,"target")),"String","out");
}
}
v_i = v_j;
}
else {
v_out = $check($dynamic("+",v_out,$at(v_ty,v_i)),"String","out");
v_i = $int((v_i+1));
}
}
am_present(v_p,v_out);
return v_out;
}
}

function am_present(v_p,v_ty){
{
if ((am_typedList(v_ty)||am_listed(v_ty))) {
am_present(v_p,am_element(v_ty));
}
else {
if (am_fallible(v_ty)) {
am_present(v_p,am_payloadType(v_ty,true));
am_present(v_p,am_payloadType(v_ty,false));
}
else {
if (((((v_ty!=="")&&($at(v_ty,$int((am_len(v_ty)-1)))===">"))&&(!am_openType(v_ty)))&&(am_find($get($get(v_p,"world"),"types"),v_ty)===false))) {
const v_parts = am_typeParts(v_ty);
let v_i = 0;
while ((v_i<am_len(v_parts))) {
am_present(v_p,$at(v_parts,v_i));
v_i = $int((v_i+1));
}
if (am_callableType(v_ty)) {
am_functionOf($get(v_p,"world"),v_parts);
}
else {
if (am_tupleType(v_ty)) {
am_tupleOf($get(v_p,"world"),v_parts);
}
else {
am_madeType(v_p,am_find($get($get(v_p,"world"),"templates"),am_typeHead(v_ty)),v_parts);
}
}
}
}
}
}
}

function am_learn(v_pattern,v_actual,v_known,v_firm,v_inner){
{
if (((((!am_openType(v_pattern))||(v_actual==="Any"))||(v_actual==="List"))||am_openType(v_actual))) {
return undefined;
}
if (($at(v_pattern,0)==="?")) {
const v_id = am_slice(v_pattern,1,am_len(v_pattern));
let v_ty = v_actual;
if ((v_ty==="Number")) {
v_ty = "R";
}
const v_bound = am_find(v_known,v_id);
if ((v_bound===false)) {
am_push($check(v_known,"List","push.arg1"),am_Known($check(v_id,"String","Known.name"),$check(v_ty,"String","Known.target"),$check(v_firm,"Bool","Known.firm")));
}
else {
if (($get(v_bound,"target")===v_ty)) {
$set(v_bound,"firm",($check($get(v_bound,"firm"),"Bool","||")||$check(v_firm,"Bool","||")));
}
else {
if (((!$check($get(v_bound,"firm"),"Bool","!"))&&(am_commonType($get(v_bound,"target"),v_ty)!==""))) {
if ($check(v_firm,"Bool","if")) {
$set(v_bound,"target",v_ty);
}
else {
$set(v_bound,"target",am_commonType($get(v_bound,"target"),v_ty));
}
if (($get(v_bound,"target")==="Number")) {
$set(v_bound,"target","R");
}
$set(v_bound,"firm",v_firm);
}
}
}
return undefined;
}
if (((am_typedList(v_pattern)&&(am_typedList(v_actual)||am_listed(v_actual)))||(am_listed(v_pattern)&&am_listed(v_actual)))) {
am_learn(am_element(v_pattern),am_element(v_actual),v_known,v_inner,v_inner);
return undefined;
}
if ((am_fallible(v_pattern)&&am_fallible(v_actual))) {
am_learn(am_payloadType(v_pattern,true),am_payloadType(v_actual,true),v_known,v_inner,v_inner);
am_learn(am_payloadType(v_pattern,false),am_payloadType(v_actual,false),v_known,v_inner,v_inner);
return undefined;
}
if ((am_typeHead(v_pattern)!==am_typeHead(v_actual))) {
return undefined;
}
const v_a = am_typeParts(v_pattern);
const v_b = am_typeParts(v_actual);
let v_i = 0;
while (((v_i<am_len(v_a))&&(v_i<am_len(v_b)))) {
am_learn($at(v_a,v_i),$at(v_b,v_i),v_known,v_inner,v_inner);
v_i = $int((v_i+1));
}
}
}

function am_learnValue(v_pattern,v_value,v_known){
{
if (((($get(v_value,"kind")==="array")&&($get(v_value,"ty")==="List"))&&(am_typedList(v_pattern)||am_listed(v_pattern)))) {
let v_i = 0;
while ((v_i<am_len($get(v_value,"args")))) {
am_learnValue(am_element(v_pattern),$at($get(v_value,"args"),v_i),v_known);
v_i = $int((v_i+1));
}
}
else {
am_learn(v_pattern,$get(v_value,"ty"),v_known,false,(!(($get(v_value,"kind")==="closure")&&($at($get(v_value,"args"),0)!==false))));
}
}
}

function am_template(v_p,v_kind,v_i){
{
const v_start = $get(v_p,"pos");
$set(v_p,"pos",$dynamic("+",v_i,1));
const v_id = am_name(v_p);
if ((v_id==="Fn")) {
am_error(v_p,"duplicate or reserved definition Fn");
}
const v_params = am_typeParameters(v_p);
let v_from = v_i;
if ((v_kind!=="function")) {
v_from = $dynamic("+",v_i,1);
}
const v_made = am_Template($check($dynamic("+",$get(v_p,"prefix"),v_id),"String","Template.name"),$check(v_kind,"String","Template.kind"),v_params,$check($get(v_p,"home"),"Z","Template.home"),$check($get(v_p,"file"),"Z","Template.file"),$check(v_from,"N","Template.start"),false);
$set(v_p,"pos",$dynamic("+",v_i,1));
am_declare(v_p,am_Signature(v_id,am_list(),(v_made).am_name,"template",v_made));
am_push($check($get($get(v_p,"world"),"templates"),"List","push.arg1"),v_made);
$set(v_p,"pos",v_start);
}
}

function am_templateNamed(v_p,v_id){
{
const v_def = am_find($get(v_p,"defs"),v_id);
if ((v_def===false)) {
if ((v_id==="Option")) {
am_prelude($get(v_p,"world"));
return am_find($get($get(v_p,"world"),"templates"),"std$Option");
}
return false;
}
if (($get(v_def,"kind")!=="template")) {
return false;
}
return $get(v_def,"origin");
}
}

function am_typeParameters(v_p){
{
const v_names = am_list();
am_expect(v_p,"<");
let v_more = true;
while (v_more) {
const v_id = am_name(v_p);
if (am_contains(v_names,v_id)) {
am_error(v_p,("duplicate or reserved type parameter "+v_id));
}
am_push(v_names,v_id);
v_more = am_eat(v_p,",");
}
am_expect(v_p,">");
return v_names;
}
}

function am_typeArguments(v_p){
{
const v_types = am_list();
am_expect(v_p,"<");
let v_more = true;
while (v_more) {
if (($check($get(v_p,"checking"),"Bool","&&")&&(!am_knownType(v_p)))) {
am_error(v_p,("unknown type argument "+am_peek(v_p)));
}
am_push(v_types,am_typeExpression(v_p));
v_more = am_eat(v_p,",");
}
am_expect(v_p,">");
return v_types;
}
}

function am_knownType(v_p){
{
const v_id = am_peek(v_p);
if ((((v_id==="")||(!am_letter($index(v_id,0))))||(!am_contains(am_list(",",">"),$get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),1),"Number","index")),"raw"))))) {
return true;
}
return ((((am_find($get(v_p,"types"),v_id)!==false)||am_primitive(am_canonical(v_id)))||(am_templateNamed(v_p,v_id)!==false))||(am_declaredType(v_p,v_id)!==false));
}
}

function am_placeholders(v_template){
{
const v_types = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_template,"params")))) {
am_push(v_types,$dynamic("+","?",$at($get(v_template,"params"),v_i)));
v_i = $int((v_i+1));
}
return v_types;
}
}

function am_instanceName(v_p,v_template,v_types){
{
if ((am_len(v_types)!==am_len($get(v_template,"params")))) {
am_error(v_p,((((("wrong number of type arguments for "+am_typeName($get(v_template,"name")))+": expected ")+am_text(am_len($get(v_template,"params"))))+", got ")+am_text(am_len(v_types))));
}
const v_id = $dynamic("+",$dynamic("+",$dynamic("+",$get(v_template,"name"),"<"),am_join($check(v_types,"List","join.arg1"),",")),">");
if ((am_len(v_id)>2000)) {
am_error(v_p,(am_typeName($get(v_template,"name"))+" needs itself with ever larger types"));
}
return $check(v_id,"String","return");
}
}

function am_parserOf(v_world,v_template,v_types){
{
const v_q = am_parserAt(v_world,$get(v_template,"home"),$get(v_template,"file"),$get(v_template,"start"));
let v_i = 0;
while ((v_i<am_len(v_types))) {
am_push((v_q).am_types,am_Known($check($at($get(v_template,"params"),v_i),"String","Known.name"),$check($at(v_types,v_i),"String","Known.target"),true));
v_i = $int((v_i+1));
}
v_q.am_suffix = (("<"+am_join($check(v_types,"List","join.arg1"),","))+">");
let v_id = am_typeName($dynamic("+",$get(v_template,"name"),(v_q).am_suffix));
if (((v_id).length>120)) {
v_id = (am_slice(v_id,0,120)+"...");
}
v_q.am_note = ((" (in "+v_id)+")");
return v_q;
}
}

function am_madeType(v_p,v_template,v_types){
{
const v_id = am_instanceName(v_p,v_template,v_types);
const v_known = am_find($get($get(v_p,"world"),"types"),v_id);
if ((v_known!==false)) {
return $check(v_known,"TypeDef","return");
}
const v_q = am_parserOf($get(v_p,"world"),v_template,v_types);
v_q.am_checking = $check($get(v_p,"checking"),"Bool","checking");
const v_def = am_TypeDef(v_id,$check($get(v_template,"kind"),"String","TypeDef.kind"),am_list(),(v_q).am_path,$check($get(v_template,"home"),"Z","TypeDef.home"),true);
am_push($check($get($get(v_p,"world"),"types"),"List","push.arg1"),v_def);
am_readMembers(v_q,v_template,(v_def).am_members);
return v_def;
}
}

function am_readMembers(v_q,v_template,v_members){
{
am_name(v_q);
am_typeParameters(v_q);
if (($get(v_template,"kind")==="enum")) {
am_variants(v_q,v_members);
}
else {
am_expect(v_q,"(");
const v_fields = am_parameters(v_q,($get(v_template,"kind")==="record"));
let v_i = 0;
while ((v_i<am_len(v_fields))) {
am_push($check(v_members,"List","push.arg1"),$at(v_fields,v_i));
v_i = $int((v_i+1));
}
}
}
}

function am_madeFunction(v_p,v_template,v_types){
{
const v_id = am_instanceName(v_p,v_template,v_types);
if ((am_find($get($get(v_p,"world"),"instances"),v_id)===false)) {
am_push($check($get($get(v_p,"world"),"instances"),"List","push.arg1"),am_Instance(v_id,$check(v_template,"Template","Instance.template"),$check(v_types,"List","Instance.types"),false));
}
return v_id;
}
}

function am_signatureOf(v_p,v_template){
{
if (($get(v_template,"sig")===false)) {
const v_types = am_placeholders(v_template);
if (($get(v_template,"kind")==="function")) {
const v_q = am_parserOf($get(v_p,"world"),v_template,v_types);
am_take(v_q);
am_name(v_q);
am_typeParameters(v_q);
am_expect(v_q,"(");
const v_params = am_parameters(v_q,false);
$set(v_template,"sig",am_Signature($check($get(v_template,"name"),"String","Signature.name"),v_params,am_functionOutput(v_q,":"),"fn",false));
}
else {
const v_def = am_madeType(v_p,v_template,v_types);
$set(v_template,"sig",am_Signature($check($get(v_template,"name"),"String","Signature.name"),(v_def).am_members,(v_def).am_name,$check($get(v_template,"kind"),"String","Signature.kind"),false));
}
}
return $check($get(v_template,"sig"),"Signature","return");
}
}

function am_prelude(v_world){
{
if ((am_find($get(v_world,"templates"),"std$Option")!==false)) {
return undefined;
}
const v_file = am_sibling(am_arg($uint(2,"arg.arg1")),"Prelude.am");
am_push($check($get(v_world,"homes"),"List","push.arg1"),am_Home("std$",am_builtins(),am_list(),am_list(),am_list()));
const v_p = am_addFile(v_world,$int((am_len($get(v_world,"homes"))-1)),v_file,am_read(v_file));
am_systemBindings((v_p).am_defs);
am_outline(v_p);
}
}

function am_preludeCall(v_p,v_start,v_id,v_args){
{
am_prelude($get(v_p,"world"));
const v_generic = am_find($get($get(v_p,"world"),"templates"),$dynamic("+","std$",v_id));
const v_sig = am_signatureOf(v_p,v_generic);
const v_known = am_list();
let v_i = 0;
while ((v_i<am_len(v_args))) {
am_learn($get($at((v_sig).am_params,v_i),"ty"),$get($at(v_args,v_i),"ty"),v_known,false,true);
v_i = $int((v_i+1));
}
return am_Expr($check(v_start,"N","Expr.offset"),"call",am_filled(v_p,(v_sig).am_ty,v_known),am_madeFunction(v_p,v_generic,am_settledTypes(v_generic,v_known)),$check(v_args,"List","Expr.args"));
}
}

function am_skipBody(v_p){
{
let v_parens = 0;
while (((am_peek(v_p)!=="{")||(v_parens>0))) {
const v_word = am_take(v_p);
if ((v_word==="(")) {
v_parens = $int((v_parens+1));
}
if ((v_word===")")) {
v_parens = $int((v_parens-1));
}
}
let v_depth = 0;
let v_more = true;
while (v_more) {
if ((am_peek(v_p)==="")) {
am_error(v_p,"expected '}'");
}
const v_word = am_take(v_p);
if ((v_word==="{")) {
v_depth = $int((v_depth+1));
}
if ((v_word==="}")) {
v_depth = $int((v_depth-1));
}
v_more = (v_depth>0);
}
}
}

function am_skipTemplate(v_p){
{
const v_kind = am_take(v_p);
am_name(v_p);
am_typeParameters(v_p);
if (((v_kind==="enum")||(v_kind==="function"))) {
am_skipBody(v_p);
}
else {
while ((am_peek(v_p)!==";")) {
am_take(v_p);
}
am_take(v_p);
}
}
}

function am_find(v_items,v_id){
{
let v_i = am_len(v_items);
while ((v_i>0)) {
v_i = $int((v_i-1));
if (v_i<0) $uint(v_i,"i");
if (($get($at(v_items,v_i),"name")===v_id)) {
return $at(v_items,v_i);
}
}
return false;
}
}

function am_checked(v_p,v_value,v_target,v_where){
{
const v_unknown = (($get(v_value,"ty")==="Any")||((($get(v_value,"ty")==="List")&&($get(v_value,"kind")!=="array"))&&am_typedList(v_target)));
if (((($check($get(v_p,"checking"),"Bool","&&")&&v_unknown)&&($get(v_p,"prefix")!=="std$"))&&am_unmarked($get(v_p,"world"),v_target))) {
am_complain(v_p,$get(v_value,"offset"),$dynamic("+",$dynamic("+",$dynamic("+",v_where," expected "),am_typeName(v_target)),", got a value of unknown type. Give it a type where it comes from"));
}
if ((v_target==="Any")) {
return am_untyped(v_p,v_value,v_where);
}
if (am_widens($get(v_value,"ty"),v_target)) {
return $check(v_value,"Expr","return");
}
if (((am_wideInteger(v_target)&&($get(v_value,"ty")==="Z"))&&am_matchesNumber(v_value))) {
return am_wideLiteral(v_p,v_value,v_target);
}
if ((am_tupleType(v_target)&&am_tupleType($get(v_value,"ty")))) {
return am_checkedTuple(v_p,v_value,v_target,v_where);
}
if (((v_target==="List")&&am_typedList($get(v_value,"ty")))) {
return am_untyped(v_p,v_value,v_where);
}
if ((((($check($get(v_p,"checking"),"Bool","&&")&&am_typedList(v_target))&&am_listed($get(v_value,"ty")))&&(am_element(v_target)===am_element($get(v_value,"ty"))))&&am_holdsData($get(v_p,"world"),am_element(v_target),am_list("=>")))) {
return am_preludeCall(v_p,$get(v_value,"offset"),"listSnapshot",am_list(v_value));
}
if ((((am_typedList(v_target)||am_listed(v_target))&&($get(v_value,"kind")==="array"))&&($get(v_value,"ty")==="List"))) {
if (am_listed(v_target)) {
am_raised(v_p);
}
const v_items = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_value,"args")))) {
am_push(v_items,am_checked(v_p,$at($get(v_value,"args"),v_i),am_element(v_target),$dynamic("+",v_where," element")));
v_i = $int((v_i+1));
}
return am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"array",$check(v_target,"String","Expr.ty"),"",v_items);
}
if ((($check($get(v_p,"checking"),"Bool","&&")&&($get(v_value,"ty")!=="Any"))&&(!am_converts($get(v_value,"ty"),v_target)))) {
let v_hint = "";
if (((v_target==="List")&&am_listed($get(v_value,"ty")))) {
v_hint = ". Write that type instead of Array, which holds values of unknown type";
}
am_complain(v_p,$get(v_value,"offset"),$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_where," expected "),am_typeName(v_target)),", got "),am_typeName($get(v_value,"ty"))),v_hint));
}
return am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"check",$check(v_target,"String","Expr.ty"),$check(v_where,"String","Expr.value"),am_list(v_value,v_target));
}
}

function am_annotated(v_p,v_value,v_ty,v_where){
{
if ((v_ty==="Any")) {
return $check(v_value,"Expr","return");
}
return am_checked(v_p,v_value,v_ty,v_where);
}
}

function am_untyped(v_p,v_value,v_where){
{
if (((!$check($get(v_p,"checking"),"Bool","!"))||(!am_unmarked($get(v_p,"world"),$get(v_value,"ty"))))) {
return $check(v_value,"Expr","return");
}
if (($get(v_p,"prefix")!=="std$")) {
am_complain(v_p,$get(v_value,"offset"),$dynamic("+",$dynamic("+",$dynamic("+",v_where," has no type, and a value of type "),am_typeName($get(v_value,"ty")))," needs one"));
}
return am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"box","Any","",am_list(v_value));
}
}

function am_widens(v_from,v_to){
{
if ((v_from===v_to)) {
return true;
}
if ((v_to==="Z")) {
return am_integral(v_from);
}
if ((v_to==="N")) {
return am_contains(am_list("u8","u16","u32"),v_from);
}
return (((v_to==="R")&&(v_from==="f32"))||((v_to==="String")&&(v_from==="char")));
}
}

function am_converts(v_from,v_to){
{
if ((am_typedList(v_to)&&(v_from==="List"))) {
return true;
}
if ((am_wideInteger(v_from)||am_wideInteger(v_to))) {
return am_wideCompatible(v_from,v_to);
}
return ((am_numeric(v_from)&&am_numeric(v_to))||(am_textual(v_from)&&am_textual(v_to)));
}
}

function am_commonType(v_a,v_b){
{
if ((v_a===v_b)) {
return $check(v_a,"String","return");
}
if ((am_integral(v_a)&&am_integral(v_b))) {
return "Z";
}
if ((am_textual(v_a)&&am_textual(v_b))) {
return "String";
}
if ((am_wideInteger(v_a)&&am_integral(v_b))) {
return $check(v_a,"String","return");
}
if ((am_wideInteger(v_b)&&am_integral(v_a))) {
return $check(v_b,"String","return");
}
if (((v_a==="f32")&&am_integral(v_b))) {
return $check(v_a,"String","return");
}
if (((v_b==="f32")&&am_integral(v_a))) {
return $check(v_b,"String","return");
}
if ((am_numeric(v_a)&&am_numeric(v_b))) {
return "Number";
}
return "";
}
}

function am_bind(v_p,v_id,v_ty,v_writable){
{
if (am_taken(v_p,v_id)) {
am_error(v_p,$dynamic("+","duplicate binding ",v_id));
}
am_push($check($get(v_p,"locals"),"List","push.arg1"),am_Binding($check(v_id,"String","Binding.name"),$check(v_ty,"String","Binding.ty"),$check(v_writable,"Bool","Binding.writable")));
}
}

function am_lookup(v_p,v_id){
{
const v_local = am_visible(v_p,v_id);
if ((v_local===false)) {
am_error(v_p,$dynamic("+","unknown binding ",v_id));
}
return v_local;
}
}

function am_bitwise(v_op){
{
return am_contains(am_list("&","|","xor","<<",">>"),v_op);
}
}

function am_binary(v_p,v_left,v_op,v_right){
{
const v_own = am_operatorCall(v_p,v_left,v_op,am_list(v_left,v_right));
if ((v_own!==false)) {
return $check(v_own,"Expr","return");
}
if ((am_wideInteger($get(v_left,"ty"))||am_wideInteger($get(v_right,"ty")))) {
return am_wideBinary(v_p,v_left,v_op,v_right);
}
if ((((v_op==="=")||(v_op==="=="))||(v_op==="!="))) {
return am_equality(v_p,v_left,v_op,v_right);
}
if (((v_op==="&&")||(v_op==="||"))) {
return am_Expr($check($get(v_left,"offset"),"N","Expr.offset"),"binary","Bool",$check(v_op,"String","Expr.value"),am_list(am_checked(v_p,v_left,"Bool",v_op),am_checked(v_p,v_right,"Bool",v_op)));
}
if (am_bitwise(v_op)) {
const v_bits = am_list(am_checked(v_p,v_left,"Z",v_op),am_checked(v_p,v_right,"Z",v_op));
return am_Expr($check($get(v_left,"offset"),"N","Expr.offset"),"binary","Z",$check(v_op,"String","Expr.value"),v_bits);
}
if (((v_op==="+")&&(($get(v_left,"ty")==="Any")||($get(v_right,"ty")==="Any")))) {
return am_Expr($check($get(v_left,"offset"),"N","Expr.offset"),"binary","Any",$check(v_op,"String","Expr.value"),am_list(v_left,v_right));
}
let v_operator = v_op;
if ((v_op==="mod")) {
v_operator = "%";
}
let v_ty = "Number";
const v_comparison = (am_precedence(v_op,false)===4);
if ((((v_op==="+")||v_comparison)&&(am_textual($get(v_left,"ty"))||am_textual($get(v_right,"ty"))))) {
v_ty = "String";
}
const v_a = am_checked(v_p,v_left,v_ty,v_op);
const v_b = am_checked(v_p,v_right,v_ty,v_op);
if (v_comparison) {
v_ty = "Bool";
}
if (((((am_integral($get(v_left,"ty"))&&am_integral($get(v_right,"ty")))&&(!v_comparison))&&(v_op!=="/"))&&(v_op!=="^"))) {
return am_Expr($check($get(v_left,"offset"),"N","Expr.offset"),"binary","Z",$check(v_operator,"String","Expr.value"),am_list(v_left,v_right));
}
if (((v_ty==="Number")&&(($get(v_left,"ty")==="Any")||($get(v_right,"ty")==="Any")))) {
return am_Expr($check($get(v_left,"offset"),"N","Expr.offset"),"binary","Any",$check(v_operator,"String","Expr.value"),am_list(v_a,v_b));
}
return am_Expr($check($get(v_left,"offset"),"N","Expr.offset"),"binary",v_ty,$check(v_operator,"String","Expr.value"),am_list(v_a,v_b));
}
}

function am_fieldType(v_p,v_ty,v_key,v_writing){
{
if (((!$check($get(v_p,"checking"),"Bool","!"))||(v_ty==="Any"))) {
return "Any";
}
const v_def = am_find($get($get(v_p,"world"),"types"),v_ty);
if (((v_def===false)||(($get(v_def,"kind")!=="record")&&($get(v_def,"kind")!=="struct")))) {
am_error(v_p,(am_typeName(v_ty)+" has no fields"));
}
const v_field = am_find($get(v_def,"members"),v_key);
if ((v_field===false)) {
am_error(v_p,$dynamic("+",(("unknown field "+am_typeName(v_ty))+"."),v_key));
}
if (($check(v_writing,"Bool","&&")&&(!$check($get(v_field,"writable"),"Bool","!")))) {
am_error(v_p,$dynamic("+",(("read-only field "+am_typeName(v_ty))+"."),v_key));
}
return $check($get(v_field,"ty"),"String","return");
}
}

function am_wideInteger(v_ty){
{
return ((v_ty==="i64")||(v_ty==="u64"));
}
}

function am_wideSuffix(v_token){
{
if (((am_len(v_token)>3)&&am_digit($check($at(v_token,0),"String","digit.c")))) {
const v_kind = am_slice(v_token,$int((am_len(v_token)-3)),am_len(v_token));
if (am_wideInteger(v_kind)) {
return $check(v_kind,"String","return");
}
}
return "";
}
}

function am_wideToken(v_p,v_start,v_sign){
{
const v_kind = am_wideSuffix(am_peek(v_p));
const v_token = am_take(v_p);
return am_wideValue(v_p,v_start,$dynamic("+",v_sign,am_slice(v_token,0,$int(((v_token).length-3)))),v_kind);
}
}

function am_matchesNumber(v_e){
{
if ((($get(v_e,"kind")==="unary")&&($get(v_e,"value")==="-"))) {
return ($get($at($get(v_e,"args"),0),"kind")==="literal");
}
return ($get(v_e,"kind")==="literal");
}
}

function am_wideLiteral(v_p,v_e,v_ty){
{
if (($get(v_e,"kind")==="unary")) {
return am_wideValue(v_p,$get(v_e,"offset"),$dynamic("+","-",$get($at($get(v_e,"args"),0),"value")),v_ty);
}
return am_wideValue(v_p,$get(v_e,"offset"),$get(v_e,"value"),v_ty);
}
}

function am_wideValue(v_p,v_start,v_raw,v_ty){
{
let v_limit = "9223372036854775807";
let v_digits = v_raw;
if ((v_ty==="u64")) {
v_limit = "18446744073709551615";
}
if (($at(v_raw,0)==="-")) {
if ((v_ty==="u64")) {
am_complain(v_p,v_start,"negative u64 literal");
}
v_digits = am_slice(v_raw,1,am_len(v_raw));
v_limit = "9223372036854775808";
}
if (((am_len(v_digits)>(v_limit).length)||((am_len(v_digits)===(v_limit).length)&&($check(v_digits,"String",">")>v_limit)))) {
am_complain(v_p,v_start,$dynamic("+",v_ty," literal out of range"));
}
return am_Expr($check(v_start,"N","Expr.offset"),"wide",$check(v_ty,"String","Expr.ty"),$check(v_raw,"String","Expr.value"),am_list());
}
}

function am_wideCompatible(v_from,v_to){
{
if (am_wideInteger(v_to)) {
return (am_integral(v_from)||am_wideInteger(v_from));
}
return (am_wideInteger(v_from)&&am_integral(v_to));
}
}

function am_wideBinary(v_p,v_left,v_op,v_right){
{
let v_kind = $get(v_left,"ty");
if ((!am_wideInteger(v_kind))) {
v_kind = $get(v_right,"ty");
}
if (((($check($get(v_p,"checking"),"Bool","&&")&&am_wideInteger($get(v_left,"ty")))&&am_wideInteger($get(v_right,"ty")))&&($get(v_left,"ty")!==$get(v_right,"ty")))) {
am_complain(v_p,$get(v_right,"offset"),"convert i64 and u64 to a common type before arithmetic or comparison");
}
let v_operator = v_op;
if ((v_op==="mod")) {
v_operator = "%";
}
if ((v_op==="=")) {
v_operator = "==";
}
let v_ty = v_kind;
if (am_contains(am_list("==","!=","<","<=",">",">="),v_operator)) {
v_ty = "Bool";
}
else {
if ((!am_contains(am_list("+","-","*","/","%"),v_operator))) {
am_complain(v_p,$get(v_right,"offset"),$dynamic("+",$dynamic("+",$dynamic("+","unsupported ",v_kind)," operator "),v_op));
}
}
const v_a = am_checked(v_p,v_left,v_kind,v_op);
const v_b = am_checked(v_p,v_right,v_kind,v_op);
return am_Expr($check($get(v_left,"offset"),"N","Expr.offset"),"wideOp",$check(v_ty,"String","Expr.ty"),$check(v_operator,"String","Expr.value"),am_list(v_a,v_b));
}
}

function am_numericBuiltin(v_id){
{
return am_contains(am_list("min","max","abs"),v_id);
}
}

function am_numericCall(v_p,v_start,v_id,v_args){
{
let v_ty = "Number";
let v_i = 0;
while ((v_i<am_len(v_args))) {
const v_actual = $get($at(v_args,v_i),"ty");
if (am_wideInteger(v_actual)) {
if (((v_ty!=="Number")&&(v_ty!==v_actual))) {
am_complain(v_p,v_start,$dynamic("+","convert i64 and u64 to a common type before ",v_id));
}
v_ty = $check(v_actual,"String","ty");
}
v_i = $int((v_i+1));
}
const v_values = am_list();
v_i = 0;
while ((v_i<am_len(v_args))) {
am_push(v_values,am_checked(v_p,$at(v_args,v_i),v_ty,$dynamic("+",$dynamic("+",v_id,".arg"),am_text($int((v_i+1))))));
v_i = $int((v_i+1));
}
if (am_wideInteger(v_ty)) {
return am_Expr($check(v_start,"N","Expr.offset"),"wideCall",v_ty,$check(v_id,"String","Expr.value"),v_values);
}
return am_Expr($check(v_start,"N","Expr.offset"),"call",v_ty,$check(v_id,"String","Expr.value"),v_values);
}
}

function am_tupleType(v_ty){
{
return (am_slice(v_ty,0,7)==="$Tuple<");
}
}

function am_tupleOf(v_world,v_types){
{
const v_id = (("$Tuple<"+am_join($check(v_types,"List","join.arg1"),","))+">");
if ((am_find($get(v_world,"types"),v_id)===false)) {
const v_members = am_list();
let v_i = 0;
while ((v_i<am_len(v_types))) {
am_push(v_members,am_Binding(am_text(v_i),$check($at(v_types,v_i),"String","Binding.ty"),false));
v_i = $int((v_i+1));
}
am_push($check($get(v_world,"types"),"List","push.arg1"),am_TypeDef(v_id,"struct",v_members,"",(-1),true));
}
return v_id;
}
}

function am_closingAfter(v_p){
{
let v_depth = 0;
let v_i = $get(v_p,"pos");
let v_more = ($get($at($get(v_p,"tokens"),$check(v_i,"Number","index")),"raw")==="(");
while ((v_more&&($check($dynamic("+",v_i,1),"Number","<")<am_len($get(v_p,"tokens"))))) {
const v_raw = $get($at($get(v_p,"tokens"),$check(v_i,"Number","index")),"raw");
if ((v_raw==="(")) {
v_depth = $int((v_depth+1));
}
if ((v_raw===")")) {
v_depth = $int((v_depth-1));
}
v_more = (v_depth>0);
v_i = $dynamic("+",v_i,1);
}
return $check(v_i,"N","return");
}
}

function am_tupleAnnotation(v_p){
{
am_expect(v_p,"(");
const v_types = am_list(am_tupleItem(v_p));
am_expect(v_p,",");
let v_more = true;
while (v_more) {
am_push(v_types,am_tupleItem(v_p));
v_more = am_eat(v_p,",");
}
am_expect(v_p,")");
return am_tupleOf($get(v_p,"world"),v_types);
}
}

function am_tupleItem(v_p){
{
const v_at = am_position(v_p);
const v_ty = am_typeExpression(v_p);
if ((am_fallible(v_ty)||am_contains(am_list("Any","List","Unit"),v_ty))) {
am_complain(v_p,v_at,("tuple items need types of their own, got "+am_typeName(v_ty)));
}
return v_ty;
}
}

function am_tupleExpression(v_p,v_start,v_want){
{
let v_wanted = am_list();
if ((am_tupleType(v_want)&&($get($at($get(v_p,"tokens"),am_closingTuple(v_p)),"raw")===","))) {
v_wanted = am_typeParts(v_want);
}
$set(v_p,"expected",v_want);
if ((am_len(v_wanted)>0)) {
$set(v_p,"expected",$at(v_wanted,0));
}
const v_first = am_expression(v_p,1);
if ((!am_eat(v_p,","))) {
am_expect(v_p,")");
return v_first;
}
const v_values = am_list(v_first);
let v_more = true;
while (v_more) {
if ((am_len(v_values)<am_len(v_wanted))) {
$set(v_p,"expected",$at(v_wanted,am_len(v_values)));
}
am_push(v_values,am_expression(v_p,1));
v_more = am_eat(v_p,",");
}
am_expect(v_p,")");
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
return am_Expr($check(v_start,"N","Expr.offset"),"empty","Any","",am_list());
}
const v_types = am_list();
const v_items = am_list();
let v_i = 0;
while ((v_i<am_len(v_values))) {
const v_value = $at(v_values,v_i);
let v_ty = $get(v_value,"ty");
if ((v_ty==="Number")) {
v_ty = "R";
}
if ((am_openType(v_ty)||(($get(v_value,"ty")==="List")&&(v_i<am_len(v_wanted))))) {
if ((v_i<am_len(v_wanted))) {
v_ty = $at(v_wanted,v_i);
}
}
if ((am_fallible(v_ty)||am_contains(am_list("Any","List","Unit"),v_ty))) {
am_complain(v_p,$get(v_value,"offset"),("tuple items need concrete immutable types, got "+am_typeName(v_ty)));
}
am_push(v_types,v_ty);
if (am_openType(v_ty)) {
am_push(v_items,v_value);
}
else {
am_push(v_items,am_checked(v_p,v_value,v_ty,"tuple item"));
}
v_i = $int((v_i+1));
}
const v_ty = am_tupleOf($get(v_p,"world"),v_types);
return am_Expr($check(v_start,"N","Expr.offset"),"call",v_ty,v_ty,v_items);
}
}

function am_closingTuple(v_p){
{
let v_depth = 0;
let v_i = $get(v_p,"pos");
while ((($check($dynamic("+",v_i,1),"Number","<")<am_len($get(v_p,"tokens")))&&((v_depth>0)||(!am_contains(am_list(",",")"),$get($at($get(v_p,"tokens"),$check(v_i,"Number","index")),"raw")))))) {
const v_raw = $get($at($get(v_p,"tokens"),$check(v_i,"Number","index")),"raw");
if (am_contains(am_list("(","[","{"),v_raw)) {
v_depth = $int((v_depth+1));
}
if (am_contains(am_list(")","]","}"),v_raw)) {
v_depth = $int((v_depth-1));
}
v_i = $dynamic("+",v_i,1);
}
return $check(v_i,"N","return");
}
}

function am_checkedTuple(v_p,v_value,v_target,v_where){
{
const v_types = am_typeParts(v_target);
const v_from = am_typeParts($get(v_value,"ty"));
if ((am_len(v_types)!==am_len(v_from))) {
am_complain(v_p,$get(v_value,"offset"),("wrong tuple arity for "+am_typeName(v_target)));
}
const v_made = (($get(v_value,"kind")==="call")&&($get(v_value,"value")===$get(v_value,"ty")));
const v_id = ("$tuple"+am_text($get(v_value,"offset")));
const v_whole = am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"var",$check($get(v_value,"ty"),"String","Expr.ty"),v_id,am_list());
const v_items = am_list();
let v_i = 0;
while ((v_i<am_len(v_types))) {
let v_item = am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"field",$check($at(v_from,v_i),"String","Expr.ty"),am_text(v_i),am_list(v_whole));
if (v_made) {
v_item = $check($at($get(v_value,"args"),v_i),"Expr","item");
}
am_push(v_items,am_checked(v_p,v_item,$at(v_types,v_i),$dynamic("+",$dynamic("+",$dynamic("+",v_where,"["),am_text(v_i)),"]")));
v_i = $int((v_i+1));
}
const v_result = am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"call",$check(v_target,"String","Expr.ty"),$check(v_target,"String","Expr.value"),v_items);
if (v_made) {
return v_result;
}
return am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"letIn",$check(v_target,"String","Expr.ty"),v_id,am_list(v_value,v_result));
}
}

function am_tupleAt(v_p,v_value,v_index){
{
if ((($get(v_index,"kind")!=="literal")||($get(v_index,"ty")!=="Z"))) {
am_complain(v_p,$get(v_index,"offset"),"tuple index must be an integer literal");
}
const v_types = am_typeParts($get(v_value,"ty"));
let v_i = 0;
while (((v_i<am_len(v_types))&&(am_text(v_i)!==$get(v_index,"value")))) {
v_i = $int((v_i+1));
}
if ((v_i===am_len(v_types))) {
am_complain(v_p,$get(v_index,"offset"),"tuple index out of bounds");
}
return am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"field",$check($at(v_types,v_i),"String","Expr.ty"),$check($get(v_index,"value"),"String","Expr.value"),am_list(v_value));
}
}

function am_precedence(v_op,v_math){
{
if ((v_op==="||")) {
return $real(1,"return");
}
if ((v_op==="&&")) {
return $real(2,"return");
}
if ((((v_op==="==")||(v_op==="!="))||($check(v_math,"Bool","&&")&&(v_op==="=")))) {
return $real(3,"return");
}
if (am_contains(am_list("<",">","<=",">="),v_op)) {
return $real(4,"return");
}
if ((v_op==="|")) {
return $real(5,"return");
}
if ((v_op==="xor")) {
return $real(6,"return");
}
if ((v_op==="&")) {
return $real(7,"return");
}
if (((v_op==="<<")||(v_op===">>"))) {
return $real(8,"return");
}
if (((v_op==="+")||(v_op==="-"))) {
return $real(9,"return");
}
if (((((v_op==="*")||(v_op==="/"))||(v_op==="%"))||(v_op==="mod"))) {
return $real(10,"return");
}
if ((v_op==="^")) {
return $real(12,"return");
}
return $real(0,"return");
}
}

function am_expression(v_p,v_minimum){
{
const v_want = $get(v_p,"expected");
let v_left = am_atom(v_p);
while ((am_precedence(am_operatorAt(v_p),$get(v_p,"math"))>=$check(v_minimum,"Number",">="))) {
const v_op = am_operatorAt(v_p);
if ((v_op===">>")) {
am_take(v_p);
}
am_take(v_p);
let v_next = (am_precedence(v_op,$get(v_p,"math"))+1);
if ((v_op==="^")) {
v_next = (v_next-1);
}
if ((((v_op==="==")||(v_op==="!="))&&(am_find($get($get(v_p,"world"),"types"),(v_left).am_ty)!==false))) {
$set(v_p,"expected",(v_left).am_ty);
}
const v_right = am_expression(v_p,v_next);
v_left = am_binary(v_p,v_left,v_op,v_right);
}
if (((v_minimum===1)&&am_eat(v_p,"?"))) {
const v_test = am_checked(v_p,v_left,"Bool","?");
$set(v_p,"expected",v_want);
const v_yes = am_expression(v_p,1);
am_expect(v_p,":");
$set(v_p,"expected",v_want);
if ((v_want==="Any")) {
$set(v_p,"expected",(v_yes).am_ty);
}
return am_choice(v_p,v_test,v_yes,am_expression(v_p,1));
}
return v_left;
}
}

function am_choice(v_p,v_test,v_yes,v_no){
{
const v_ty = am_sharedType(v_p,v_yes,v_no);
return am_Expr($check($get(v_test,"offset"),"N","Expr.offset"),"cases",v_ty,"",am_list(v_test,am_checked(v_p,v_yes,v_ty,"?"),am_checked(v_p,v_no,v_ty,"?")));
}
}

function am_sharedType(v_p,v_yes,v_no){
{
let v_ty = $get(v_yes,"ty");
if (($get(v_yes,"ty")!==$get(v_no,"ty"))) {
const v_common = am_commonType($get(v_yes,"ty"),$get(v_no,"ty"));
if ((v_common!=="")) {
v_ty = v_common;
}
else {
if ((am_typedList($get(v_no,"ty"))&&($get(v_yes,"kind")==="array"))) {
v_ty = $get(v_no,"ty");
}
else {
if ((!(am_typedList($get(v_yes,"ty"))&&($get(v_no,"kind")==="array")))) {
if ((($check($get(v_p,"checking"),"Bool","&&")&&($get(v_yes,"ty")!=="Any"))&&($get(v_no,"ty")!=="Any"))) {
am_complain(v_p,$get(v_no,"offset"),((("every choice needs one type, got "+am_typeName($get(v_yes,"ty")))+" and ")+am_typeName($get(v_no,"ty"))));
}
v_ty = "Any";
}
}
}
}
return $check(v_ty,"String","return");
}
}

function am_grouped(v_p,v_ty){
{
return ((am_listed(v_ty)||am_collection(v_ty))||(am_find($get($get(v_p,"world"),"types"),v_ty)!==false));
}
}

function am_collected(v_p,v_value,v_want){
{
if (((!$check($get(v_p,"checking"),"Bool","!"))||(!am_contains(am_list("Any","List"),v_want)))) {
return $check(v_value,"Expr","return");
}
let v_one = ((v_want==="Any")&&am_grouped(v_p,$get($at($get(v_value,"args"),0),"ty")));
let v_i = 1;
while ((v_i<am_len($get(v_value,"args")))) {
v_one = (v_one&&($get($at($get(v_value,"args"),v_i),"ty")===$get($at($get(v_value,"args"),0),"ty")));
v_i = $int((v_i+1));
}
if (v_one) {
return am_checked(v_p,v_value,am_listOf($get($at($get(v_value,"args"),0),"ty")),"list");
}
return am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"array","List","",am_untypedAll(v_p,$get(v_value,"args"),"a mixed list"));
}
}

function am_untypedAll(v_p,v_values,v_where){
{
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_values))) {
am_push(v_out,am_untyped(v_p,$at(v_values,v_i),v_where));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_bracket(v_p,v_want){
{
const v_start = am_previous(v_p);
if (am_eat(v_p,"]")) {
return am_Expr(v_start,"array","List","",am_list());
}
let v_item = "Any";
if ((am_typedList(v_want)||am_listed(v_want))) {
v_item = am_element(v_want);
}
$set(v_p,"expected",v_item);
const v_first = am_expression(v_p,1);
if ((!am_eat(v_p,"->"))) {
const v_items = am_list(v_first);
if (((v_item==="Any")&&am_grouped(v_p,(v_first).am_ty))) {
v_item = (v_first).am_ty;
}
while ((am_eat(v_p,",")&&(am_peek(v_p)!=="]"))) {
$set(v_p,"expected",v_item);
am_push(v_items,am_expression(v_p,1));
}
am_expect(v_p,"]");
return am_collected(v_p,am_Expr(v_start,"array","List","",v_items),v_want);
}
const v_cases = am_list(am_checked(v_p,v_first,"Bool","case"),am_expression(v_p,1));
am_expect(v_p,";");
while ((!am_eat(v_p,"else"))) {
am_push(v_cases,am_checked(v_p,am_expression(v_p,1),"Bool","case"));
am_expect(v_p,"->");
am_push(v_cases,am_expression(v_p,1));
am_expect(v_p,";");
}
am_expect(v_p,"->");
am_push(v_cases,am_expression(v_p,1));
am_expect(v_p,"]");
return am_Expr(v_start,"cases","Any","",am_untypedAll(v_p,v_cases,"a list of cases"));
}
}

function am_primary(v_p){
{
const v_start = am_position(v_p);
const v_token = am_peek(v_p);
const v_want = $get(v_p,"expected");
$set(v_p,"expected","Any");
if ((v_token==="")) {
am_complain(v_p,v_start,"expected an expression");
}
if (am_closureAhead(v_p)) {
return am_closure(v_p,v_start,v_want);
}
if (am_eat(v_p,"(")) {
return am_tupleExpression(v_p,v_start,v_want);
}
if (am_eat(v_p,"[")) {
return am_bracket(v_p,v_want);
}
if (am_eat(v_p,"!")) {
return am_Expr(v_start,"unary","Bool","!",am_list(am_checked(v_p,am_expression(v_p,11),"Bool","!")));
}
if (am_eat(v_p,"~")) {
return am_Expr(v_start,"unary","Z","~",am_list(am_checked(v_p,am_expression(v_p,11),"Z","~")));
}
if (am_eat(v_p,"-")) {
if ((am_wideSuffix(am_peek(v_p))!=="")) {
return am_wideToken(v_p,v_start,"-");
}
const v_operand = am_expression(v_p,11);
const v_own = am_operatorCall(v_p,v_operand,"-",am_list(v_operand));
if ((v_own!==false)) {
return $check(v_own,"Expr","return");
}
if (((v_operand).am_ty==="u64")) {
am_complain(v_p,v_start,"cannot negate u64");
}
if (((v_operand).am_ty==="i64")) {
return am_Expr(v_start,"wideNeg","i64","-",am_list(v_operand));
}
if (am_integral((v_operand).am_ty)) {
return am_Expr(v_start,"unary","Z","-",am_list(v_operand));
}
return am_Expr(v_start,"unary","Number","-",am_list(am_checked(v_p,v_operand,"Number","-")));
}
if (am_digit($index(v_token,0))) {
if ((am_wideSuffix(v_token)!=="")) {
return am_wideToken(v_p,v_start,"");
}
am_take(v_p);
if (am_contains(v_token,".")) {
return am_Expr(v_start,"literal","Number",v_token,am_list());
}
return am_Expr(v_start,"literal","Z",v_token,am_list());
}
if (($index(v_token,0)==="\"")) {
return am_Expr(v_start,"literal","String",am_take(v_p),am_list());
}
if (((v_token==="true")||(v_token==="false"))) {
return am_Expr(v_start,"literal","Bool",am_take(v_p),am_list());
}
if (am_eat(v_p,"@")) {
return am_call(v_p,am_name(v_p),v_want);
}
if (am_eat(v_p,"let")) {
const v_id = am_name(v_p);
am_expect(v_p,"=");
const v_value = am_expression(v_p,1);
am_expect(v_p,"in");
am_bind(v_p,v_id,(v_value).am_ty,false);
const v_body = am_expression(v_p,1);
am_pop($check($get(v_p,"locals"),"List","pop.arg1"));
return am_Expr(v_start,"letIn",(v_body).am_ty,v_id,am_list(v_value,v_body));
}
if ((((v_token==="match")&&($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),1),"Number","index")),"raw")==="("))&&(am_find($get(v_p,"defs"),v_token)===false))) {
am_take(v_p);
return am_matchValue(v_p,v_start,v_want);
}
return am_nameValue(v_p,v_start,v_want);
}
}

function am_nameValue(v_p,v_start,v_want){
{
let v_id = am_name(v_p);
const v_local = am_visible(v_p,v_id);
if ((am_peek(v_p)===".")) {
const v_longer = $dynamic("+",(v_id+"."),$get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),1),"Number","index")),"raw"));
const v_called = (($check($dynamic("+",$get(v_p,"pos"),2),"Number","<")<am_len($get(v_p,"tokens")))&&($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),2),"Number","index")),"raw")==="("));
if ((am_find($get(v_p,"defs"),v_longer)!==false)) {
if (((v_local===false)||v_called)) {
am_take(v_p);
am_take(v_p);
return am_declaredValue(v_p,v_start,v_longer,v_want);
}
}
else {
if ((((((v_local===false)&&v_called)&&(am_enumNamed(v_p,v_id)===false))&&(am_templateNamed(v_p,v_id)===false))&&((am_find($get(v_p,"defs"),v_id)===false)||($get(am_find($get(v_p,"defs"),v_id),"kind")!=="const")))) {
am_take(v_p);
am_take(v_p);
return am_call(v_p,v_longer,v_want);
}
}
}
if (((v_local!==false)&&(!(((am_peek(v_p)==="(")&&(!am_callableType($get(v_local,"ty"))))&&(am_find($get(v_p,"defs"),v_id)!==false))))) {
return am_Expr($check(v_start,"N","Expr.offset"),"var",$check($get(v_local,"ty"),"String","Expr.ty"),v_id,am_list());
}
return am_declaredValue(v_p,v_start,v_id,v_want);
}
}

function am_declaredValue(v_p,v_start,v_id,v_want){
{
const v_def = am_find($get(v_p,"defs"),v_id);
if (am_optionWord(v_p,v_id)) {
$set(v_p,"pos",$dynamic("-",$check($get(v_p,"pos"),"Number","-"),1));
return am_genericVariant(v_p,v_start,am_templateNamed(v_p,"Option"),am_list(),v_want);
}
if ((((v_id==="List")&&(v_def===false))&&(am_peek(v_p)==="<"))) {
const v_ty = am_listType(v_p);
am_expect(v_p,"(");
am_expect(v_p,")");
am_raised(v_p);
return am_Expr($check(v_start,"N","Expr.offset"),"array",v_ty,"",am_list());
}
const v_generic = am_templateNamed(v_p,v_id);
if ((v_generic!==false)) {
let v_types = am_list();
if ((am_peek(v_p)==="<")) {
v_types = am_typeArguments(v_p);
}
if ((($get(v_generic,"kind")==="enum")&&am_eat(v_p,"."))) {
return am_genericVariant(v_p,v_start,v_generic,v_types,v_want);
}
if ((am_peek(v_p)==="(")) {
return am_genericCall(v_p,v_start,v_generic,v_types,am_list(),v_want,am_takeSubject(v_p));
}
return am_genericValue(v_p,v_start,v_generic,v_types,v_want);
}
if ((((v_def!==false)&&($get(v_def,"kind")==="enum"))&&am_eat(v_p,"."))) {
return am_variantValue(v_p,am_enumNamed(v_p,v_id),v_start);
}
if (((v_def!==false)&&($get(v_def,"kind")==="const"))) {
return am_constantValue(v_p,v_def,v_start);
}
if ((am_peek(v_p)==="(")) {
return am_call(v_p,v_id,v_want);
}
if (am_contains(am_list("pi","inf","NaN"),v_id)) {
return am_Expr($check(v_start,"N","Expr.offset"),"constant","Number",$check(v_id,"String","Expr.value"),am_list());
}
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
return am_Expr($check(v_start,"N","Expr.offset"),"empty","Any","",am_list());
}
if (((v_def!==false)&&am_contains(am_list("fn","algorithm","struct"),$get(v_def,"kind")))) {
return am_functionValue(v_p,v_start,v_id,v_def);
}
if (((v_def!==false)&&($get(v_def,"kind")==="builtin"))) {
am_complain(v_p,v_start,$dynamic("+",$dynamic("+",$dynamic("+",v_id," is not a value. Write a function that calls it, as in x => "),v_id),"(x)"));
}
am_complain(v_p,v_start,$dynamic("+","unknown binding ",v_id));
return am_Expr($check(v_start,"N","Expr.offset"),"empty","Unit","",am_list());
}
}

function am_atom(v_p){
{
const v_handled = $get(v_p,"subject");
let v_value = am_primary(v_p);
while ((((am_peek(v_p)===".")||(am_peek(v_p)==="["))||((am_peek(v_p)==="(")&&am_callable(v_p,v_value)))) {
if ((am_peek(v_p)==="(")) {
v_value = am_invoke(v_p,v_value);
}
else {
if (am_eat(v_p,".")) {
const v_at = am_position(v_p);
const v_key = am_name(v_p);
const v_def = am_find($get($get(v_p,"world"),"types"),(v_value).am_ty);
$set(v_p,"subject",v_handled);
if ((am_peek(v_p)==="(")) {
v_value = am_methodCall(v_p,v_value,v_key,v_at);
}
else {
if (((((v_key==="index")&&(v_def!==false))&&($get(v_def,"kind")==="enum"))&&am_plainEnum(v_def))) {
v_value = am_Expr((v_value).am_offset,"enumIndex","N","",am_list(v_value));
}
else {
const v_ty = am_fieldType(v_p,(v_value).am_ty,v_key,false);
v_value = am_Expr((v_value).am_offset,"field",v_ty,v_key,am_list(v_value));
}
}
}
else {
am_expect(v_p,"[");
$set(v_p,"subject",false);
const v_offset = am_expression(v_p,1);
am_expect(v_p,"]");
if (am_tupleType((v_value).am_ty)) {
v_value = am_tupleAt(v_p,v_value,v_offset);
}
else {
if (((v_value).am_ty==="IntBuffer")) {
const v_index = am_checked(v_p,v_offset,"N","buffer index");
v_value = am_Expr((v_value).am_offset,"host","Z","intAt",am_list(v_value,v_index));
}
else {
if (((v_value).am_ty==="Bytes")) {
v_value = am_byteAt((v_value).am_offset,v_value,am_checked(v_p,v_offset,"N","buffer index"));
}
else {
if (am_listed((v_value).am_ty)) {
const v_index = am_checked(v_p,v_offset,"N","buffer index");
v_value = am_Expr((v_value).am_offset,"at",am_element((v_value).am_ty),"",am_list(v_value,v_index));
}
else {
const v_index = am_checked(v_p,v_offset,"Number","index");
if ((($check($get(v_p,"checking"),"Bool","&&")&&(!am_typedList((v_value).am_ty)))&&(!am_contains(am_list("String","List","Any"),(v_value).am_ty)))) {
am_error(v_p,("cannot index "+am_typeName((v_value).am_ty)));
}
v_value = am_Expr((v_value).am_offset,"at",am_element((v_value).am_ty),"",am_list(v_value,v_index));
}
}
}
}
}
}
}
return v_value;
}
}

function am_callable(v_p,v_value){
{
return (am_callableType($get(v_value,"ty"))||($check($get(v_p,"checking"),"Bool","&&")&&($get(v_value,"kind")==="var")));
}
}

class $type_Default extends $Record {constructor(v_param,v_home,v_file,v_from,v_types){super();this.am_param=v_param;this.am_home=v_home;this.am_file=v_file;this.am_from=v_from;this.am_types=v_types;}}
$define($type_Default,"Default",{});
function am_Default(v_param,v_home,v_file,v_from,v_types){return new $type_Default(v_param,v_home,v_file,v_from,v_types);}

function am_defaultFor(v_p,v_param){
{
am_push($check($get($get(v_p,"world"),"defaults"),"List","push.arg1"),am_Default($check(v_param,"Binding","Default.param"),$check($get(v_p,"home"),"Z","Default.home"),$check($get(v_p,"file"),"Z","Default.file"),$check($get(v_p,"pos"),"N","Default.from"),$check($get(v_p,"types"),"List","Default.types")));
const v_pure = $get(v_p,"pure");
$set(v_p,"pure",true);
$set(v_p,"expected",$get(v_param,"ty"));
const v_value = am_expression(v_p,1);
if ((!am_openType($get(v_param,"ty")))) {
am_checked(v_p,v_value,$get(v_param,"ty"),$get(v_param,"name"));
}
$set(v_p,"pure",v_pure);
}
}

function am_defaultOf(v_world,v_param){
{
let v_i = am_len($get(v_world,"defaults"));
while ((v_i>0)) {
v_i = $int((v_i-1));
if (v_i<0) $uint(v_i,"i");
if (($get($at($get(v_world,"defaults"),v_i),"param")===v_param)) {
return $at($get(v_world,"defaults"),v_i);
}
}
return false;
}
}

function am_omitted(v_p,v_offset,v_param,v_ty){
{
const v_known = am_defaultOf($get(v_p,"world"),v_param);
const v_q = am_parserAt($get(v_p,"world"),$get(v_known,"home"),$get(v_known,"file"),$get(v_known,"from"));
let v_i = 0;
while ((v_i<am_len($get(v_known,"types")))) {
am_push((v_q).am_types,$at($get(v_known,"types"),v_i));
v_i = $int((v_i+1));
}
v_q.am_pure = true;
v_q.am_expected = $check(v_ty,"String","expected");
const v_value = am_checked(v_q,am_expression(v_q,1),v_ty,$get(v_param,"name"));
return am_Expr($check(v_offset,"N","Expr.offset"),(v_value).am_kind,(v_value).am_ty,(v_value).am_value,(v_value).am_args);
}
}

function am_leftOut(v_p,v_offset,v_param){
{
return am_Expr($check(v_offset,"N","Expr.offset"),"omitted","Any","",am_list(v_param));
}
}

function am_argumentName(v_p,v_params,v_args,v_id,v_named){
{
const v_word = am_peek(v_p);
const v_next = $dynamic("+",$get(v_p,"pos"),1);
const v_naming = ((((v_word!=="")&&am_letter($index(v_word,0)))&&($check(v_next,"Number","<")<am_len($get(v_p,"tokens"))))&&($get($at($get(v_p,"tokens"),$check(v_next,"Number","index")),"raw")===":"));
if ((!v_naming)) {
if ($check(v_named,"Bool","if")) {
am_error(v_p,"an argument after a named one needs a name too");
}
return false;
}
const v_at = am_position(v_p);
am_name(v_p);
am_take(v_p);
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
return true;
}
let v_i = 0;
while (((v_i<am_len(v_params))&&($get($at(v_params,v_i),"name")!==v_word))) {
v_i = $int((v_i+1));
}
if ((v_i===am_len(v_params))) {
am_complain(v_p,v_at,$dynamic("+",$dynamic("+",v_id," has no parameter "),v_word));
}
if ((v_i<am_len(v_args))) {
if ($check(v_named,"Bool","if")) {
am_complain(v_p,v_at,$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","name arguments in the order of ",v_id),"("),am_parameterNames(v_params)),")"));
}
am_complain(v_p,v_at,("two values for "+v_word));
}
while ((am_len(v_args)<v_i)) {
am_skipArgument(v_p,v_at,v_params,v_args,v_id);
}
return true;
}
}

function am_parameterNames(v_params){
{
const v_names = am_list();
let v_i = 0;
while ((v_i<am_len(v_params))) {
am_push(v_names,$get($at(v_params,v_i),"name"));
v_i = $int((v_i+1));
}
return am_join(v_names,", ");
}
}

function am_skipArgument(v_p,v_at,v_params,v_args,v_id){
{
const v_param = $at(v_params,am_len(v_args));
if ((am_defaultOf($get(v_p,"world"),v_param)===false)) {
am_complain(v_p,v_at,$dynamic("+",$dynamic("+",v_id," needs a value for "),$get(v_param,"name")));
}
am_push($check(v_args,"List","push.arg1"),am_leftOut(v_p,v_at,v_param));
}
}

function am_finishArguments(v_p,v_start,v_params,v_args){
{
while ((($check($get(v_p,"checking"),"Bool","&&")&&(am_len(v_args)<am_len(v_params)))&&(am_defaultOf($get(v_p,"world"),$at(v_params,am_len(v_args)))!==false))) {
am_push($check(v_args,"List","push.arg1"),am_leftOut(v_p,v_start,$at(v_params,am_len(v_args))));
}
}
}

function am_opening(v_p){
{
if ((am_peek(v_p)==="(")) {
return true;
}
let v_i = $get(v_p,"pos");
while ((($check($dynamic("+",v_i,2),"Number","<")<am_len($get(v_p,"tokens")))&&($get($at($get(v_p,"tokens"),$check($dynamic("+",v_i,1),"Number","index")),"raw")==="."))) {
v_i = $dynamic("+",v_i,2);
}
return (($check($dynamic("+",v_i,1),"Number","<")<am_len($get(v_p,"tokens")))&&($get($at($get(v_p,"tokens"),$check($dynamic("+",v_i,1),"Number","index")),"raw")==="("));
}
}

class $type_Pattern extends $Record {constructor(v_offset,v_ty,v_names){super();this.am_offset=v_offset;this.am_ty=v_ty;this.am_names=v_names;}}
$define($type_Pattern,"Pattern",{});
function am_Pattern(v_offset,v_ty,v_names){return new $type_Pattern(v_offset,v_ty,v_names);}

function am_patternId(v_pattern){
{
return (("open"+am_text($get(v_pattern,"offset")))+"$");
}
}

function am_openPattern(v_p){
{
const v_at = am_position(v_p);
let v_id = "";
if ((am_peek(v_p)!=="(")) {
v_id = am_name(v_p);
}
while (am_eat(v_p,".")) {
v_id = ((v_id+".")+am_name(v_p));
}
am_expect(v_p,"(");
const v_names = am_list();
let v_more = (!am_eat(v_p,")"));
while (v_more) {
am_push(v_names,am_name(v_p));
v_more = am_eat(v_p,",");
if ((!v_more)) {
am_expect(v_p,")");
}
}
return am_Pattern(v_at,v_id,v_names);
}
}

function am_openInto(v_p,v_pattern,v_e,v_keyword,v_nodes){
{
let v_members = am_list();
if ($check($get(v_p,"checking"),"Bool","if")) {
const v_def = am_find($get($get(v_p,"world"),"types"),$get(v_e,"ty"));
if ((($get(v_pattern,"ty")==="")&&(!(am_tupleType($get(v_e,"ty"))&&(am_len($get(v_def,"members"))===am_len($get(v_pattern,"names"))))))) {
am_complain(v_p,$get(v_pattern,"offset"),((("tuple binding needs "+am_text(am_len($get(v_pattern,"names"))))+" items, got ")+am_typeName($get(v_e,"ty"))));
}
if (((v_def===false)||(($get(v_def,"kind")!=="record")&&($get(v_def,"kind")!=="struct")))) {
am_complain(v_p,$get(v_e,"offset"),("only a struct or a record can be opened, got "+am_typeName($get(v_e,"ty"))));
}
const v_wanted = am_find($get(v_p,"defs"),$get(v_pattern,"ty"));
let v_head = "";
if (((v_wanted!==false)&&($get(v_wanted,"kind")==="template"))) {
v_head = $check($get($get(v_wanted,"origin"),"name"),"String","head");
}
else {
if ((v_wanted!==false)) {
v_head = $check($get(v_wanted,"ty"),"String","head");
}
}
if ((($get(v_pattern,"ty")!=="")&&(am_typeHead($get(v_e,"ty"))!==v_head))) {
am_complain(v_p,$get(v_pattern,"offset"),(((("expected "+am_typeName(am_typeHead($get(v_e,"ty"))))+"(")+am_parameterNames($get(v_def,"members")))+")"));
}
v_members = $check($get(v_def,"members"),"List","members");
if ((am_len(v_members)!==am_len($get(v_pattern,"names")))) {
am_complain(v_p,$get(v_pattern,"offset"),(((((am_typeName(am_typeHead($get(v_e,"ty")))+" has ")+am_text(am_len(v_members)))+" fields, got ")+am_text(am_len($get(v_pattern,"names"))))+" names"));
}
}
let v_i = 0;
while ((v_i<am_len($get(v_pattern,"names")))) {
let v_ty = "Any";
if ((v_i<am_len(v_members))) {
v_ty = $check($get($at(v_members,v_i),"ty"),"String","ty");
}
if (($at($get(v_pattern,"names"),v_i)!=="_")) {
am_bind(v_p,$at($get(v_pattern,"names"),v_i),v_ty,(v_keyword==="let"));
if ($check($get(v_p,"checking"),"Bool","if")) {
const v_field = am_Expr($check($get(v_pattern,"offset"),"N","Expr.offset"),"field",v_ty,$check($get($at(v_members,v_i),"name"),"String","Expr.value"),am_list(v_e));
am_push($check(v_nodes,"List","push.arg1"),am_Expr($check($get(v_pattern,"offset"),"N","Expr.offset"),$check(v_keyword,"String","Expr.kind"),v_ty,$check($at($get(v_pattern,"names"),v_i),"String","Expr.value"),am_list(v_field)));
}
}
v_i = $int((v_i+1));
}
}
}

function am_openBinding(v_p,v_keyword,v_nodes){
{
const v_pattern = am_openPattern(v_p);
let v_ty = "Any";
if (((v_pattern).am_ty==="")) {
v_ty = am_annotation(v_p,":");
}
am_expect(v_p,"=");
$set(v_p,"expected",v_ty);
let v_value = am_annotated(v_p,am_expression(v_p,1),v_ty,"tuple");
if ((((v_value).am_kind!=="var")||((v_value).am_ty==="Any"))) {
const v_id = am_patternId(v_pattern);
am_push($check(v_nodes,"List","push.arg1"),am_Expr((v_pattern).am_offset,"const",(v_value).am_ty,v_id,am_list(v_value)));
v_value = am_Expr((v_value).am_offset,"var",(v_value).am_ty,v_id,am_list());
}
am_openInto(v_p,v_pattern,v_value,v_keyword,v_nodes);
}
}

function am_pureCall(v_target){
{
return am_contains(am_list("len","lowerBound","isSorted","half","min","max","abs","floor","sqrt","std$Arrays$ints","std$Arrays$filled","std$Arrays$appendInt","std$Arrays$toInts","std$Arrays$chunks","std$Arrays$drainInts"),v_target);
}
}

function am_scratch(v_p,v_e){
{
return (($get(v_e,"kind")==="var")&&am_contains($get(v_p,"scratch"),am_find($get(v_p,"locals"),$get(v_e,"value"))));
}
}

function am_takeSubject(v_p){
{
const v_handled = $get(v_p,"subject");
$set(v_p,"subject",false);
return $check(v_handled,"Bool","return");
}
}

function am_call(v_p,v_id,v_want){
{
const v_start = am_previous(v_p);
const v_def = am_find($get(v_p,"defs"),v_id);
if (($check($get(v_p,"checking"),"Bool","&&")&&(v_def===false))) {
am_complain(v_p,v_start,$dynamic("+","unknown function ",v_id));
}
const v_imported = am_find($get(v_p,"uses"),v_id);
let v_target = v_id;
if ((v_imported!==false)) {
v_target = $get(v_imported,"target");
}
else {
if (((v_def!==false)&&($get(v_def,"kind")==="struct"))) {
v_target = $get(v_def,"ty");
}
else {
if (((v_def!==false)&&($get(v_def,"kind")!=="builtin"))) {
v_target = $dynamic("+",$get(v_p,"prefix"),v_id);
}
}
}
return am_callWith(v_p,v_start,v_id,v_def,v_target,am_list(),v_want);
}
}

function am_callWith(v_p,v_start,v_id,v_def,v_target,v_first,v_want){
{
const v_handled = am_takeSubject(v_p);
if (((v_def!==false)&&($get(v_def,"kind")==="template"))) {
return am_genericCall(v_p,v_start,$get(v_def,"origin"),am_list(),v_first,v_want,v_handled);
}
if (((v_def!==false)&&($get(v_def,"kind")==="test"))) {
am_complain(v_p,v_start,"test blocks are not callable");
}
if (((($check($get(v_p,"pure"),"Bool","&&")&&$check($get(v_p,"checking"),"Bool","&&"))&&(!am_pureCall(v_target)))&&(!((v_def!==false)&&(($get(v_def,"kind")==="algorithm")||(($get(v_def,"kind")==="struct")&&am_inPieces($get(v_p,"world"),$get(v_def,"ty")))))))) {
am_complain(v_p,v_start,$dynamic("+","algorithm or contract cannot call ",v_id));
}
let v_params = am_list();
if ((v_def!==false)) {
v_params = $check($get(v_def,"params"),"List","params");
}
const v_own = ((v_def!==false)&&($get(v_def,"kind")==="builtin"));
const v_loose = (v_own&&am_numericBuiltin(v_id));
if (v_loose) {
v_params = am_list();
}
const v_args = am_arguments(v_p,v_params,v_first,v_id);
if (v_loose) {
am_countArguments(v_p,v_start,v_id,am_len($get(v_def,"params")),am_len(v_args));
return am_numericCall(v_p,v_start,v_id,v_args);
}
if ((((v_own&&$check($get(v_p,"checking"),"Bool","&&"))&&(am_len(v_args)===1))&&am_showing(v_id))) {
const v_shown = am_shownValue(v_p,$at(v_args,0),v_id);
if (((v_id!=="print")&&(v_shown!==$at(v_args,0)))) {
return v_shown;
}
am_pop(v_args);
am_push(v_args,v_shown);
}
if (((v_own&&$check($get(v_p,"checking"),"Bool","&&"))&&am_deriving(v_id))) {
return am_derived(v_p,v_start,v_id,v_args);
}
if ((((v_own&&(am_len(v_args)>0))&&am_listed($get($at(v_args,0),"ty")))&&am_listBuiltin(v_id))) {
return am_listCall(v_p,v_start,v_id,v_args);
}
let v_ty = "Any";
if ((v_def!==false)) {
if ((!(v_own&&(v_id==="list")))) {
am_countArguments(v_p,v_start,v_id,am_len(v_params),am_len(v_args));
}
v_ty = $check($get(v_def,"ty"),"String","ty");
if (((!v_handled)&&am_fallible(v_ty))) {
am_complain(v_p,v_start,$dynamic("+",$dynamic("+","handle ",v_id)," with match or return its Result"));
}
}
if ((((v_own&&(v_id==="contains"))&&$check($get(v_p,"checking"),"Bool","&&"))&&am_typedList($get($at(v_args,0),"ty")))) {
const v_held = am_element($get($at(v_args,0),"ty"));
const v_other = $get($at(v_args,1),"ty");
if (((v_other!=="Any")&&((am_find($get($get(v_p,"world"),"types"),v_held)!==false)||(am_find($get($get(v_p,"world"),"types"),v_other)!==false)))) {
if ((v_other===v_held)) {
return am_preludeCall(v_p,v_start,"arrayContains",v_args);
}
return am_neverSame(v_start,v_args);
}
}
else {
if ((v_own&&(v_id==="contains"))) {
am_untyped(v_p,$at(v_args,1),"contains");
}
}
if (((v_own&&((v_id==="push")||(v_id==="pop")))&&am_typedList($get($at(v_args,0),"ty")))) {
am_complain(v_p,v_start,"cannot mutate a typed array");
}
if ((($check($get(v_p,"pure"),"Bool","&&")&&(v_target==="std$Arrays$appendInt"))&&(!am_scratch(v_p,$at(v_args,0))))) {
am_complain(v_p,v_start,"an algorithm can only append to a scratch buffer it allocated");
}
if ((($check($get(v_p,"pure"),"Bool","&&")&&(v_target==="std$Arrays$drainInts"))&&(!am_scratch(v_p,$at(v_args,0))))) {
am_complain(v_p,v_start,"an algorithm can only drain a scratch buffer it allocated");
}
if (((v_own&&(v_id==="slice"))&&(($get($at(v_args,0),"ty")==="String")||am_typedList($get($at(v_args,0),"ty"))))) {
v_ty = $check($get($at(v_args,0),"ty"),"String","ty");
}
if ((v_own&&(am_slice(v_id,0,4)==="sys."))) {
return am_Expr($check(v_start,"N","Expr.offset"),"host",v_ty,$check(am_slice(v_id,4,am_len(v_id)),"String","Expr.value"),v_args);
}
return am_Expr($check(v_start,"N","Expr.offset"),"call",v_ty,$check(v_target,"String","Expr.value"),v_args);
}
}

function am_neverSame(v_at,v_args){
{
const v_inner = am_Expr($check(v_at,"N","Expr.offset"),"letIn","Bool","$second",am_list($at(v_args,1),am_literalBool(v_at,false)));
return am_Expr($check(v_at,"N","Expr.offset"),"letIn","Bool","$first",am_list($at(v_args,0),v_inner));
}
}

function am_countArguments(v_p,v_start,v_id,v_wanted,v_got){
{
if ((v_wanted!==v_got)) {
am_complain(v_p,v_start,$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_id," expects "),am_text(v_wanted))," arguments, got "),am_text(v_got)));
}
}
}

function am_arguments(v_p,v_declared,v_first,v_id){
{
const v_args = am_list();
let v_params = v_declared;
let v_i = 0;
while ((v_i<am_len(v_first))) {
v_params = am_listParams(v_params,$at(v_first,v_i),v_id,v_i);
am_push(v_args,am_argument(v_p,v_params,v_i,$at(v_first,v_i),v_id));
v_i = $int((v_i+1));
}
const v_start = am_position(v_p);
am_expect(v_p,"(");
let v_more = (!am_eat(v_p,")"));
let v_named = false;
while (v_more) {
v_named = am_argumentName(v_p,v_params,v_args,v_id,v_named);
const v_n = am_len(v_args);
if ((v_n<am_len(v_params))) {
$set(v_p,"expected",$get($at(v_params,v_n),"ty"));
}
const v_value = am_expression(v_p,1);
v_params = am_listParams(v_params,v_value,v_id,v_n);
am_push(v_args,am_argument(v_p,v_params,v_n,v_value,v_id));
v_more = am_eat(v_p,",");
if ((!v_more)) {
am_expect(v_p,")");
}
}
am_finishArguments(v_p,v_start,v_params,v_args);
const v_done = am_list();
v_i = 0;
while ((v_i<am_len(v_args))) {
let v_value = $at(v_args,v_i);
if (($get(v_value,"kind")==="omitted")) {
v_value = am_omitted(v_p,$get(v_value,"offset"),$at(v_params,v_i),$get($at(v_params,v_i),"ty"));
}
am_push(v_done,v_value);
v_i = $int((v_i+1));
}
return v_done;
}
}

function am_argument(v_p,v_params,v_n,v_value,v_id){
{
if (($check(v_n,"Number",">=")>=am_len(v_params))) {
return am_untyped(v_p,v_value,v_id);
}
if (($get($at(v_params,$check(v_n,"Number","index")),"ty")==="Any")) {
if (((!$check($get(v_p,"checking"),"Bool","!"))||(!am_unmarked($get(v_p,"world"),$get(v_value,"ty"))))) {
return $check(v_value,"Expr","return");
}
const v_def = am_find($get(v_p,"defs"),v_id);
if (((v_def!==false)&&($get(v_def,"kind")==="builtin"))) {
if (((am_showing(v_id)||am_deriving(v_id))||am_contains(am_list("len","contains","slice"),v_id))) {
return $check(v_value,"Expr","return");
}
if ((am_listed($get(v_value,"ty"))&&am_listBuiltin(v_id))) {
return $check(v_value,"Expr","return");
}
}
}
return am_checked(v_p,v_value,$get($at(v_params,$check(v_n,"Number","index")),"ty"),$dynamic("+",$dynamic("+",v_id,"."),$get($at(v_params,$check(v_n,"Number","index")),"name")));
}
}

function am_inferred(v_p,v_start,v_template,v_sig,v_first,v_known,v_whole){
{
const v_from = $get(v_p,"pos");
const v_given = (am_len(v_known)>0);
let v_want = "Any";
if (am_endsHere(v_p)) {
v_want = $check(v_whole,"String","want");
}
const v_id = am_typeName($get(v_template,"name"));
const v_hints = am_list();
am_learn($get(v_sig,"ty"),v_want,v_hints,false,true);
let v_args = am_list();
let v_round = 0;
let v_more = true;
while (v_more) {
$set(v_p,"pos",v_from);
v_args = am_learnArguments(v_p,$get(v_sig,"params"),v_first,v_known,v_hints,v_args);
am_countArguments(v_p,v_start,v_id,am_len($get(v_sig,"params")),am_len(v_args));
am_learn($get(v_sig,"ty"),v_want,v_known,false,true);
v_more = false;
let v_i = 0;
while ((v_i<am_len(v_args))) {
const v_value = $at(v_args,v_i);
if ((am_openType($get(v_value,"ty"))||(($get(v_value,"kind")==="closure")&&($get(v_value,"ty")!==am_filled(v_p,$get($at($get(v_sig,"params"),v_i),"ty"),v_known))))) {
v_more = true;
}
v_i = $int((v_i+1));
}
v_round = $int((v_round+1));
if ((v_round===4)) {
v_more = false;
}
}
am_settle(v_p,v_start,v_template,v_known);
const v_done = am_list();
let v_i = 0;
while ((v_i<am_len(v_args))) {
const v_param = $at($get(v_sig,"params"),v_i);
const v_ty = am_filled(v_p,$get(v_param,"ty"),v_known);
let v_value = $at(v_args,v_i);
if (((((((!v_given)&&($at($get(v_param,"ty"),0)==="?"))&&am_scalarType(v_ty))&&am_scalarType($get(v_value,"ty")))&&(!am_widens($get(v_value,"ty"),v_ty)))&&(!am_converts($get(v_value,"ty"),v_ty)))) {
am_complain(v_p,$get(v_value,"offset"),$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","conflicting types for ",am_slice($get(v_param,"ty"),1,am_len($get(v_param,"ty")))),": "),am_typeName(v_ty))," and "),am_typeName($get(v_value,"ty"))));
}
if (($get(v_value,"kind")==="omitted")) {
v_value = am_omitted(v_p,$get(v_value,"offset"),v_param,v_ty);
}
if (am_openType($get(v_value,"ty"))) {
am_complain(v_p,$get(v_value,"offset"),("cannot tell the type of this value, expected "+am_typeName(v_ty)));
}
am_push(v_done,am_checked(v_p,v_value,v_ty,$dynamic("+",(v_id+"."),$get(v_param,"name"))));
v_i = $int((v_i+1));
}
return v_done;
}
}

function am_endsHere(v_p){
{
return am_contains(am_list(",",")","]","}",";",":","&&","||",""),$get($at($get(v_p,"tokens"),am_closingAfter(v_p)),"raw"));
}
}

function am_wanted(v_p,v_pattern,v_known,v_hints,v_before){
{
if (((!am_callableType(v_pattern))||(v_before==="closure"))) {
return am_filled(v_p,am_filled(v_p,v_pattern,v_known),v_hints);
}
const v_parts = am_typeParts(v_pattern);
const v_result = am_pop(v_parts);
const v_firm = am_list();
let v_i = 0;
while ((v_i<am_len(v_known))) {
if ($check($get($at(v_known,v_i),"firm"),"Bool","if")) {
am_push(v_firm,$at(v_known,v_i));
}
v_i = $int((v_i+1));
}
v_i = 0;
const v_types = am_list();
while ((v_i<am_len(v_parts))) {
am_push(v_types,am_filled(v_p,am_filled(v_p,$at(v_parts,v_i),v_known),v_hints));
v_i = $int((v_i+1));
}
am_push(v_types,am_filled(v_p,am_filled(v_p,v_result,v_firm),v_hints));
return am_functionOf($get(v_p,"world"),v_types);
}
}

function am_learnArguments(v_p,v_params,v_first,v_known,v_hints,v_earlier){
{
const v_args = am_list();
let v_i = 0;
while ((v_i<am_len(v_first))) {
if ((v_i<am_len(v_params))) {
am_learnValue($get($at(v_params,v_i),"ty"),$at(v_first,v_i),v_known);
}
am_push(v_args,$at(v_first,v_i));
v_i = $int((v_i+1));
}
if (((am_len(v_params)===0)&&(am_peek(v_p)!=="("))) {
return v_args;
}
const v_start = am_position(v_p);
am_expect(v_p,"(");
let v_more = (!am_eat(v_p,")"));
let v_named = false;
while (v_more) {
v_named = am_argumentName(v_p,v_params,v_args,"this call",v_named);
const v_n = am_len(v_args);
if ((v_n<am_len(v_params))) {
let v_before = "";
if ((v_n<am_len(v_earlier))) {
v_before = $check($get($at(v_earlier,v_n),"kind"),"String","before");
}
$set(v_p,"expected",am_wanted(v_p,$get($at(v_params,v_n),"ty"),v_known,v_hints,v_before));
}
const v_value = am_expression(v_p,1);
if ((v_n<am_len(v_params))) {
am_learnValue($get($at(v_params,v_n),"ty"),v_value,v_known);
}
am_push(v_args,v_value);
v_more = am_eat(v_p,",");
if ((!v_more)) {
am_expect(v_p,")");
}
}
am_finishArguments(v_p,v_start,v_params,v_args);
return v_args;
}
}

function am_settle(v_p,v_start,v_template,v_known){
{
let v_i = 0;
while ((v_i<am_len($get(v_template,"params")))) {
if ((am_find(v_known,$at($get(v_template,"params"),v_i))===false)) {
const v_id = am_typeName($get(v_template,"name"));
am_complain(v_p,v_start,$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","cannot infer ",$at($get(v_template,"params"),v_i))," of "),v_id),". Write it, as in "),v_id),"<int>"));
}
v_i = $int((v_i+1));
}
}
}

function am_settledTypes(v_template,v_known){
{
const v_types = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_template,"params")))) {
am_push(v_types,$get(am_find(v_known,$at($get(v_template,"params"),v_i)),"target"));
v_i = $int((v_i+1));
}
return v_types;
}
}

function am_givenTypes(v_p,v_template,v_types){
{
const v_known = am_list();
if ((am_len(v_types)>0)) {
am_instanceName(v_p,v_template,v_types);
}
let v_i = 0;
while ((v_i<am_len(v_types))) {
am_push(v_known,am_Known($check($at($get(v_template,"params"),v_i),"String","Known.name"),$check($at(v_types,v_i),"String","Known.target"),true));
v_i = $int((v_i+1));
}
return v_known;
}
}

function am_genericCall(v_p,v_start,v_template,v_types,v_first,v_want,v_handled){
{
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
am_arguments(v_p,am_list(),v_first,"");
return am_Expr($check(v_start,"N","Expr.offset"),"empty","Any","",am_list());
}
const v_id = am_typeName($get(v_template,"name"));
if (($get(v_template,"kind")==="enum")) {
am_complain(v_p,v_start,(v_id+" needs one of its variants"));
}
if ($check($get(v_p,"pure"),"Bool","if")) {
am_complain(v_p,v_start,("algorithm or contract cannot call "+v_id));
}
if (am_inspecting(v_template)) {
return am_inspection(v_p,v_start,v_template,v_types);
}
const v_sig = am_signatureOf(v_p,v_template);
const v_known = am_givenTypes(v_p,v_template,v_types);
const v_args = am_inferred(v_p,v_start,v_template,v_sig,v_first,v_known,v_want);
const v_found = am_settledTypes(v_template,v_known);
if (($get(v_template,"kind")!=="function")) {
const v_made = (am_madeType(v_p,v_template,v_found)).am_name;
return am_Expr($check(v_start,"N","Expr.offset"),"call",v_made,v_made,v_args);
}
const v_ty = am_filled(v_p,(v_sig).am_ty,v_known);
if (((!$check(v_handled,"Bool","!"))&&am_fallible(v_ty))) {
am_complain(v_p,v_start,(("handle "+v_id)+" with match or return its Result"));
}
return am_Expr($check(v_start,"N","Expr.offset"),"call",v_ty,am_madeFunction(v_p,v_template,v_found),v_args);
}
}

function am_methodCall(v_p,v_value,v_key,v_start){
{
const v_handled = am_takeSubject(v_p);
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
am_arguments(v_p,am_list(),am_list(),v_key);
return am_Expr($check(v_start,"N","Expr.offset"),"empty","Any","",am_list());
}
const v_def = am_find($get($get(v_p,"world"),"types"),$get(v_value,"ty"));
if ((v_def!==false)) {
const v_field = am_find($get(v_def,"members"),v_key);
if (((($get(v_def,"kind")==="record")||($get(v_def,"kind")==="struct"))&&(v_field!==false))) {
$set(v_p,"subject",v_handled);
return am_invoke(v_p,am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"field",$check($get(v_field,"ty"),"String","Expr.ty"),$check(v_key,"String","Expr.value"),am_list(v_value)));
}
if ((((($get(v_def,"kind")!=="fn")&&($check($get(v_def,"home"),"Number",">=")>=0))&&($get(v_def,"home")!==$get(v_p,"home")))&&am_contains($get($at($get($get(v_p,"world"),"homes"),$check($get(v_def,"home"),"Number","index")),"exports"),v_key))) {
const v_home = $at($get($get(v_p,"world"),"homes"),$check($get(v_def,"home"),"Number","index"));
$set(v_p,"subject",v_handled);
return am_callWith(v_p,v_start,v_key,am_find($get(v_home,"defs"),v_key),$dynamic("+",$get(v_home,"prefix"),v_key),am_list(v_value),"Any");
}
}
$set(v_p,"subject",v_handled);
const v_own = am_find($get(v_p,"defs"),v_key);
const v_shared = am_standardMethod(v_p,$get(v_value,"ty"),v_key);
if (((v_shared!==false)&&((v_own===false)||($get(v_own,"kind")==="builtin")))) {
return am_callWith(v_p,v_start,v_key,am_find($get(v_p,"defs"),$get(v_shared,"name")),$get(v_shared,"target"),am_list(v_value),"Any");
}
if ((v_own===false)) {
am_complain(v_p,v_start,$dynamic("+",(am_typeName($get(v_value,"ty"))+" has no function "),v_key));
}
const v_imported = am_find($get(v_p,"uses"),v_key);
let v_target = $dynamic("+",$get(v_p,"prefix"),v_key);
if ((v_imported!==false)) {
v_target = $get(v_imported,"target");
}
else {
if (($get(v_own,"kind")==="builtin")) {
v_target = v_key;
}
}
return am_callWith(v_p,v_start,v_key,v_own,v_target,am_list(v_value),"Any");
}
}

function am_standardMethod(v_p,v_ty,v_key){
{
let v_target = "";
if (am_listed(v_ty)) {
v_target = $check($dynamic("+","std$Lists$",v_key),"String","target");
}
if ((v_ty==="String")) {
v_target = $check($dynamic("+","std$Text$",v_key),"String","target");
}
if ((v_ty==="Bytes")) {
v_target = $check($dynamic("+","std$Bytes$",v_key),"String","target");
}
let v_i = 0;
while (((v_target!=="")&&(v_i<am_len($get(v_p,"uses"))))) {
if (($get($at($get(v_p,"uses"),v_i),"target")===v_target)) {
return $at($get(v_p,"uses"),v_i);
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_invoke(v_p,v_callee){
{
const v_handled = am_takeSubject(v_p);
const v_start = am_position(v_p);
if ((!am_callableType($get(v_callee,"ty")))) {
if (($check($get(v_p,"checking"),"Bool","&&")&&($get(v_callee,"ty")==="Any"))) {
am_complain(v_p,$get(v_callee,"offset"),$dynamic("+",$get(v_callee,"value")," has no type. To call it, give it one such as (int) => int"));
}
if ($check($get(v_p,"checking"),"Bool","if")) {
am_complain(v_p,v_start,(am_typeName($get(v_callee,"ty"))+" is not a function"));
}
am_arguments(v_p,am_list(),am_list(),"");
return am_Expr(v_start,"empty","Any","",am_list());
}
if (($check($get(v_p,"pure"),"Bool","&&")&&$check($get(v_p,"checking"),"Bool","&&"))) {
am_complain(v_p,v_start,"algorithm or contract cannot call a function value");
}
const v_parts = am_typeParts($get(v_callee,"ty"));
const v_ty = am_pop(v_parts);
const v_params = am_list();
let v_i = 0;
while ((v_i<am_len(v_parts))) {
am_push(v_params,am_Binding(am_text($int((v_i+1))),$check($at(v_parts,v_i),"String","Binding.ty"),false));
v_i = $int((v_i+1));
}
const v_given = am_arguments(v_p,v_params,am_list(),"argument");
am_countArguments(v_p,v_start,"the function",am_len(v_params),am_len(v_given));
if (((!v_handled)&&am_fallible(v_ty))) {
am_complain(v_p,v_start,"handle the function's Result with match or return it");
}
const v_args = am_list(v_callee);
v_i = 0;
while ((v_i<am_len(v_given))) {
am_push(v_args,$at(v_given,v_i));
v_i = $int((v_i+1));
}
return am_Expr($check($get(v_callee,"offset"),"N","Expr.offset"),"invoke",$check(v_ty,"String","Expr.ty"),"",v_args);
}
}

function am_visible(v_p,v_id){
{
const v_local = am_find($get(v_p,"locals"),v_id);
if (((v_local!==false)||($get(v_p,"frame")===false))) {
return v_local;
}
return am_captured(v_p,$get(v_p,"captures"),$get(v_p,"frame"),v_id);
}
}

function am_captured(v_p,v_captures,v_frame,v_id){
{
const v_known = am_find(v_captures,v_id);
if ((v_known!==false)) {
return v_known;
}
let v_found = am_find($get(v_frame,"locals"),v_id);
if (((v_found===false)&&($get(v_frame,"up")!==false))) {
v_found = am_captured(v_p,$get(v_frame,"captures"),$get(v_frame,"up"),v_id);
}
if ((v_found===false)) {
return false;
}
if ($check($get(v_found,"writable"),"Bool","if")) {
am_complain(v_p,am_previous(v_p),$dynamic("+",$dynamic("+","a function value can only use constants of the code around it. Copy ",v_id)," into a const first"));
}
am_push($check(v_captures,"List","push.arg1"),v_found);
return v_found;
}
}

function am_taken(v_p,v_id){
{
if ((am_find($get(v_p,"locals"),v_id)!==false)) {
return true;
}
let v_frame = $get(v_p,"frame");
while ((v_frame!==false)) {
if ((am_find($get(v_frame,"locals"),v_id)!==false)) {
return true;
}
v_frame = $get(v_frame,"up");
}
return false;
}
}

function am_closureAhead(v_p){
{
const v_word = am_peek(v_p);
if (((v_word==="")||($check($dynamic("+",$get(v_p,"pos"),2),"Number",">=")>=am_len($get(v_p,"tokens"))))) {
return false;
}
if (am_letter($index(v_word,0))) {
return ((($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),1),"Number","index")),"raw")==="=>")&&(v_word!=="true"))&&(v_word!=="false"));
}
if ((v_word!=="(")) {
return false;
}
const v_next = $get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),1),"Number","index")),"raw");
if ((v_next===")")) {
return ($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),2),"Number","index")),"raw")==="=>");
}
if ((((v_next==="")||(!am_letter($check($at(v_next,0),"String","letter.c"))))||(!am_contains(am_list(",",":",")"),$get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),2),"Number","index")),"raw"))))) {
return false;
}
return ($get($at($get(v_p,"tokens"),am_closingAfter(v_p)),"raw")==="=>");
}
}

function am_closureParameters(v_p,v_expected){
{
const v_params = am_list();
const v_single = (!am_eat(v_p,"("));
let v_more = (v_single||(!am_eat(v_p,")")));
while (v_more) {
const v_id = am_name(v_p);
let v_ty = "Any";
if (((!v_single)&&am_eat(v_p,":"))) {
v_ty = am_typeExpression(v_p);
}
else {
if (($int((am_len(v_params)+1))<am_len(v_expected))) {
v_ty = $check($at(v_expected,am_len(v_params)),"String","ty");
}
}
am_push(v_params,am_Binding(v_id,v_ty,false));
v_more = ((!v_single)&&am_eat(v_p,","));
if (((!v_more)&&(!v_single))) {
am_expect(v_p,")");
}
}
am_expect(v_p,"=>");
return v_params;
}
}

function am_closure(v_p,v_start,v_want){
{
let v_expected = am_list();
if (am_callableType(v_want)) {
v_expected = am_typeParts(v_want);
}
const v_params = am_closureParameters(v_p,v_expected);
if ((($check($get(v_p,"checking"),"Bool","&&")&&(am_len(v_expected)>0))&&(am_len(v_params)!==$int((am_len(v_expected)-1))))) {
am_complain(v_p,v_start,(((("expected "+am_typeName(v_want))+", got a function of ")+am_text(am_len(v_params)))+" parameters"));
}
const v_captures = $get(v_p,"captures");
const v_outer = am_Frame($check($get(v_p,"locals"),"List","Frame.locals"),$check(v_captures,"List","Frame.captures"),$get(v_p,"frame"));
const v_output = $get(v_p,"output");
const v_loops = $get(v_p,"loops");
const v_pure = $get(v_p,"pure");
const v_held = $get(v_p,"scratch");
let v_result = "";
if (((am_len(v_expected)>0)&&(!am_openType($at(v_expected,$int((am_len(v_expected)-1))))))) {
v_result = $check($at(v_expected,$int((am_len(v_expected)-1))),"String","result");
}
let v_i = 0;
while ((v_i<am_len(v_params))) {
const v_param = $at(v_params,v_i);
if (($check($get(v_p,"checking"),"Bool","&&")&&(($get(v_param,"ty")==="Any")||am_openType($get(v_param,"ty"))))) {
if (am_openType(v_want)) {
am_skipValue(v_p);
return am_Expr($check(v_start,"N","Expr.offset"),"empty",$check(v_want,"String","Expr.ty"),"",am_list());
}
am_complain(v_p,v_start,$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","cannot tell the type of ",$get(v_param,"name")),". Write it, as in ("),$get(v_param,"name")),": int) => ..."));
}
v_i = $int((v_i+1));
}
$set(v_p,"frame",v_outer);
$set(v_p,"locals",am_list());
$set(v_p,"captures",am_list());
$set(v_p,"loops",0);
$set(v_p,"pure",false);
$set(v_p,"scratch",am_list());
v_i = 0;
while ((v_i<am_len(v_params))) {
am_bind(v_p,$get($at(v_params,v_i),"name"),$get($at(v_params,v_i),"ty"),false);
v_i = $int((v_i+1));
}
let v_body = am_list();
if ((am_peek(v_p)==="{")) {
if ((v_result==="")) {
const v_from = $get(v_p,"pos");
$set(v_p,"output","Any");
v_result = am_returnedType(v_p,(am_block(v_p)).am_nodes,"");
if ((v_result==="")) {
v_result = "Unit";
}
$set(v_p,"pos",v_from);
}
$set(v_p,"output",v_result);
v_body = am_requiredBlock(v_p,"this function",v_result);
}
else {
if (am_fallible(v_result)) {
$set(v_p,"output",v_result);
v_body = am_list(am_Expr($check(v_start,"N","Expr.offset"),"return",v_result,"",am_list(am_resultReturn(v_p))));
}
else {
if ((v_result!=="")) {
$set(v_p,"expected",v_result);
}
const v_value = am_expression(v_p,1);
if ((v_result==="")) {
v_result = (v_value).am_ty;
}
if ((v_result==="Number")) {
v_result = "R";
}
if ((v_result==="Unit")) {
v_body = am_list(am_Expr((v_value).am_offset,"eval",(v_value).am_ty,"",am_list(v_value)));
}
else {
v_body = am_list(am_Expr((v_value).am_offset,"return",v_result,"",am_list(am_checked(v_p,v_value,v_result,"return"))));
}
}
}
const v_used = $get(v_p,"captures");
$set(v_p,"frame",(v_outer).am_up);
$set(v_p,"locals",(v_outer).am_locals);
$set(v_p,"captures",v_captures);
$set(v_p,"output",v_output);
$set(v_p,"loops",v_loops);
$set(v_p,"pure",v_pure);
$set(v_p,"scratch",v_held);
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
return am_Expr($check(v_start,"N","Expr.offset"),"empty","Any","",am_list());
}
const v_all = am_list();
const v_types = am_list();
v_i = 0;
while ((v_i<am_len(v_used))) {
am_push(v_all,$at(v_used,v_i));
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len(v_params))) {
am_push(v_all,$at(v_params,v_i));
am_push(v_types,$get($at(v_params,v_i),"ty"));
v_i = $int((v_i+1));
}
am_push(v_types,v_result);
const v_id = $dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$get(v_p,"prefix"),"fn$"),am_text($get(v_p,"file"))),"$"),am_text(v_start)),$get(v_p,"suffix"));
const v_made = am_Fn($check($get(v_p,"path"),"String","Fn.path"),$check(v_start,"N","Fn.offset"),$check(v_id,"String","Fn.name"),"function",v_all,v_result,am_list(),am_list(),v_body,am_list(),"");
return am_Expr($check(v_start,"N","Expr.offset"),"closure",am_functionOf($get(v_p,"world"),v_types),$check(v_id,"String","Expr.value"),am_list(v_made,v_used));
}
}

function am_returnedType(v_p,v_nodes,v_found){
{
let v_ty = v_found;
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
const v_e = $at(v_nodes,v_i);
const v_k = $get(v_e,"kind");
if (((v_k==="return")&&($get($at($get(v_e,"args"),0),"ty")!=="Unit"))) {
const v_next = $at($get(v_e,"args"),0);
if ((v_ty==="")) {
v_ty = $get(v_next,"ty");
}
else {
v_ty = am_sharedType(v_p,am_Expr($check($get(v_next,"offset"),"N","Expr.offset"),"empty",$check(v_ty,"String","Expr.ty"),"",am_list()),v_next);
}
if ((v_ty==="Number")) {
v_ty = "R";
}
}
if ((v_k==="if")) {
v_ty = am_returnedType(v_p,$at($get(v_e,"args"),2),am_returnedType(v_p,$at($get(v_e,"args"),1),v_ty));
}
if (((v_k==="while")||(v_k==="for"))) {
v_ty = am_returnedType(v_p,$at($get(v_e,"args"),1),v_ty);
}
if ((v_k==="scope")) {
v_ty = am_returnedType(v_p,$at($get(v_e,"args"),0),v_ty);
}
if ((v_k==="match")) {
const v_arms = $at($get(v_e,"args"),1);
let v_j = 0;
while ((v_j<am_len(v_arms))) {
v_ty = am_returnedType(v_p,$get($at(v_arms,v_j),"nodes"),v_ty);
v_j = $int((v_j+1));
}
}
v_i = $int((v_i+1));
}
return $check(v_ty,"String","return");
}
}

function am_skipValue(v_p){
{
if ((am_peek(v_p)==="{")) {
am_skipBody(v_p);
return undefined;
}
let v_depth = 0;
let v_choices = 0;
let v_more = true;
while (v_more) {
const v_raw = am_peek(v_p);
if (((v_raw==="")||((v_depth===0)&&(am_contains(am_list(",",";",")","]","}"),v_raw)||((v_raw===":")&&(v_choices===0)))))) {
v_more = false;
}
else {
if (((v_raw==="<")&&(am_templateNamed(v_p,$get($at($get(v_p,"tokens"),$check($dynamic("-",$check($get(v_p,"pos"),"Number","-"),1),"Number","index")),"raw"))!==false))) {
am_typeArguments(v_p);
}
else {
if (am_contains(am_list("(","[","{"),v_raw)) {
v_depth = $int((v_depth+1));
}
if (am_contains(am_list(")","]","}"),v_raw)) {
v_depth = $int((v_depth-1));
}
if ((v_raw==="?")) {
v_choices = $int((v_choices+1));
}
if (((v_raw===":")&&(v_depth===0))) {
v_choices = $int((v_choices-1));
}
am_take(v_p);
}
}
}
}
}

function am_functionValue(v_p,v_start,v_id,v_def){
{
const v_types = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_def,"params")))) {
am_push(v_types,$get($at($get(v_def,"params"),v_i),"ty"));
v_i = $int((v_i+1));
}
am_push(v_types,$get(v_def,"ty"));
let v_target = $dynamic("+",$get(v_p,"prefix"),v_id);
const v_imported = am_find($get(v_p,"uses"),v_id);
if ((v_imported!==false)) {
v_target = $get(v_imported,"target");
}
return am_Expr($check(v_start,"N","Expr.offset"),"closure",am_functionOf($get(v_p,"world"),v_types),$check(v_target,"String","Expr.value"),am_list(false,am_list()));
}
}

function am_genericValue(v_p,v_start,v_template,v_types,v_want){
{
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
return am_Expr($check(v_start,"N","Expr.offset"),"empty","Any","",am_list());
}
if (($get(v_template,"kind")==="enum")) {
am_complain(v_p,v_start,(am_typeName($get(v_template,"name"))+" needs one of its variants"));
}
if (am_inspecting(v_template)) {
am_complain(v_p,v_start,"inspect is not a value. Call it with the name of an algorithm");
}
const v_sig = am_signatureOf(v_p,v_template);
const v_parts = am_list();
let v_i = 0;
while ((v_i<am_len((v_sig).am_params))) {
am_push(v_parts,$get($at((v_sig).am_params,v_i),"ty"));
v_i = $int((v_i+1));
}
am_push(v_parts,(v_sig).am_ty);
const v_pattern = (("Fn<"+am_join(v_parts,","))+">");
const v_known = am_givenTypes(v_p,v_template,v_types);
am_learn(v_pattern,v_want,v_known,false,true);
v_i = 0;
while ((v_i<am_len($get(v_template,"params")))) {
if ((am_openType(v_want)&&(am_find(v_known,$at($get(v_template,"params"),v_i))===false))) {
return am_Expr($check(v_start,"N","Expr.offset"),"empty",$check(v_want,"String","Expr.ty"),"",am_list());
}
v_i = $int((v_i+1));
}
am_settle(v_p,v_start,v_template,v_known);
const v_found = am_settledTypes(v_template,v_known);
let v_target = "";
if (($get(v_template,"kind")!=="function")) {
v_target = (am_madeType(v_p,v_template,v_found)).am_name;
}
else {
v_target = am_madeFunction(v_p,v_template,v_found);
}
return am_Expr($check(v_start,"N","Expr.offset"),"closure",am_filled(v_p,v_pattern,v_known),v_target,am_list(false,am_list()));
}
}

function am_operatorWord(v_op){
{
const v_words = am_list("+","add","-","subtract","*","multiply","/","divide","%","remainder");
let v_i = 0;
while ((v_i<am_len(v_words))) {
if (($at(v_words,v_i)===v_op)) {
return $check($at(v_words,$int((v_i+1))),"String","return");
}
v_i = $int((v_i+2));
}
return "";
}
}

function am_operatorName(v_op,v_types){
{
return (((("$"+am_operatorWord(v_op))+"<")+am_join($check(v_types,"List","join.arg1"),","))+">");
}
}

function am_operatorId(v_p,v_op,v_params){
{
const v_types = am_list();
let v_own = false;
let v_i = 0;
while ((v_i<am_len(v_params))) {
const v_def = am_find($get($get(v_p,"world"),"types"),$get($at(v_params,v_i),"ty"));
v_own = (v_own||(((v_def!==false)&&($get(v_def,"kind")!=="fn"))&&($get(v_def,"home")===$get(v_p,"home"))));
am_push(v_types,$get($at(v_params,v_i),"ty"));
v_i = $int((v_i+1));
}
if (((am_len(v_params)!==2)&&(!((am_len(v_params)===1)&&(v_op==="-"))))) {
am_error(v_p,$dynamic("+",$dynamic("+","operator ",v_op)," needs two parameters"));
}
if ((!v_own)) {
am_error(v_p,"an operator needs a parameter of a type from its own module");
}
return am_operatorName(v_op,v_types);
}
}

function am_operandTypes(v_args,v_wide){
{
const v_types = am_list();
let v_i = 0;
while ((v_i<am_len(v_args))) {
let v_ty = $get($at(v_args,v_i),"ty");
if (($check(v_wide,"Bool","&&")&&am_numeric(v_ty))) {
v_ty = "R";
}
am_push(v_types,v_ty);
v_i = $int((v_i+1));
}
return v_types;
}
}

function am_operatorCall(v_p,v_left,v_op,v_args){
{
if (((!$check($get(v_p,"checking"),"Bool","!"))||(am_operatorWord(v_op)===""))) {
return false;
}
let v_known = false;
let v_i = 0;
while ((v_i<am_len(v_args))) {
const v_def = am_find($get($get(v_p,"world"),"types"),$get($at(v_args,v_i),"ty"));
v_known = (v_known||((v_def!==false)&&($get(v_def,"kind")!=="fn")));
if ((((v_def!==false)&&($get(v_def,"kind")!=="fn"))&&($check($get(v_def,"home"),"Number",">=")>=0))) {
const v_home = $at($get($get(v_p,"world"),"homes"),$check($get(v_def,"home"),"Number","index"));
let v_id = am_operatorName(v_op,am_operandTypes(v_args,false));
let v_sig = am_find($get(v_home,"defs"),v_id);
if ((v_sig===false)) {
v_id = am_operatorName(v_op,am_operandTypes(v_args,true));
v_sig = am_find($get(v_home,"defs"),v_id);
}
if ((v_sig!==false)) {
if ($check($get(v_p,"pure"),"Bool","if")) {
am_complain(v_p,$get(v_left,"offset"),$dynamic("+",$dynamic("+",$dynamic("+","algorithm or contract cannot use operator ",v_op)," of "),am_typeName($get(v_def,"name"))));
}
const v_checkedArgs = am_list();
let v_j = 0;
while ((v_j<am_len(v_args))) {
am_push(v_checkedArgs,am_checked(v_p,$at(v_args,v_j),$get($at($get(v_sig,"params"),v_j),"ty"),v_op));
v_j = $int((v_j+1));
}
return am_Expr($check($get(v_left,"offset"),"N","Expr.offset"),"call",$check($get(v_sig,"ty"),"String","Expr.ty"),$check($dynamic("+",$get(v_home,"prefix"),v_id),"String","Expr.value"),v_checkedArgs);
}
}
v_i = $int((v_i+1));
}
if ((v_known&&(!((v_op==="+")&&(($get($at(v_args,0),"ty")==="Any")||($get($at(v_args,$int((am_len(v_args)-1))),"ty")==="Any")))))) {
let v_shown = am_typeName($get($at(v_args,0),"ty"));
if ((am_len(v_args)===2)) {
v_shown = ((v_shown+" and ")+am_typeName($get($at(v_args,1),"ty")));
}
am_complain(v_p,$get(v_left,"offset"),$dynamic("+",$dynamic("+",$dynamic("+","no operator ",v_op)," for "),v_shown));
}
return false;
}
}

function am_listBuiltin(v_id){
{
return am_contains(am_list("push","pop","contains","slice","join","sys.cut"),v_id);
}
}

function am_listParams(v_params,v_value,v_id,v_position){
{
if (((($check(v_position,"Number",">")>0)||(!am_listed($get(v_value,"ty"))))||(!am_listBuiltin(v_id)))) {
return $check(v_params,"List","return");
}
const v_types = am_list($get(v_value,"ty"));
if (((v_id==="push")||(v_id==="contains"))) {
am_push(v_types,am_element($get(v_value,"ty")));
}
if ((v_id==="slice")) {
am_push(v_types,"Z");
am_push(v_types,"Z");
}
if ((v_id==="join")) {
am_push(v_types,"String");
}
if ((v_id==="sys.cut")) {
am_push(v_types,"N");
}
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_types))) {
am_push(v_out,am_Binding(("arg"+am_text($int((v_i+1)))),$check($at(v_types,v_i),"String","Binding.ty"),false));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_listCall(v_p,v_start,v_id,v_args){
{
am_raised(v_p);
am_countArguments(v_p,v_start,v_id,am_len(am_listParams(am_list(),$at(v_args,0),v_id,0)),am_len(v_args));
if ((v_id==="push")) {
return am_Expr($check(v_start,"N","Expr.offset"),"call","Unit",$check(v_id,"String","Expr.value"),$check(v_args,"List","Expr.args"));
}
if ((v_id==="pop")) {
return am_Expr($check(v_start,"N","Expr.offset"),"call",am_element($get($at(v_args,0),"ty")),$check(v_id,"String","Expr.value"),$check(v_args,"List","Expr.args"));
}
if ((v_id==="sys.cut")) {
return am_Expr($check(v_start,"N","Expr.offset"),"host","Unit","cut",$check(v_args,"List","Expr.args"));
}
if (((v_id==="join")&&(am_element($get($at(v_args,0),"ty"))!=="String"))) {
am_complain(v_p,v_start,"join needs a List<string>");
}
if ((v_id==="contains")) {
return am_preludeCall(v_p,v_start,"listContains",v_args);
}
if ((v_id==="slice")) {
return am_preludeCall(v_p,v_start,"listSlice",v_args);
}
return am_preludeCall(v_p,v_start,"listJoin",v_args);
}
}

function am_raised(v_p){
{
const v_world = $get(v_p,"world");
$set(v_world,"high",true);
}
}

function am_showing(v_id){
{
return am_contains(am_list("text","print","encode","sys.show","sys.showJson","sys.part","sys.partJson"),v_id);
}
}

function am_shownValue(v_p,v_e,v_id){
{
const v_def = am_find($get($get(v_p,"world"),"types"),$get(v_e,"ty"));
const v_json = am_contains(am_list("encode","sys.showJson","sys.partJson"),v_id);
if (am_callableType($get(v_e,"ty"))) {
am_complain(v_p,$get(v_e,"offset"),"a function has no text");
}
if ((((v_def!==false)&&($get(v_def,"kind")==="enum"))&&am_plainEnum(v_def))) {
const v_shown = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"enumText","String","",am_list(v_e));
if (v_json) {
return am_builtinCall($get(v_e,"offset"),"quote",v_shown);
}
return v_shown;
}
if (((am_listed($get(v_e,"ty"))||(v_def!==false))||(am_typedList($get(v_e,"ty"))&&(!am_described($get(v_p,"world"),am_element($get(v_e,"ty"))))))) {
if (((v_id==="sys.show")||(v_id==="sys.showJson"))) {
return am_showParts(v_p,v_e,v_def,v_json);
}
if (((((v_id==="encode")&&(v_def!==false))&&($get(v_def,"kind")==="record"))&&am_plainRecord($get(v_p,"world"),v_def))) {
return $check(v_e,"Expr","return");
}
if (v_json) {
return am_preludeCall(v_p,$get(v_e,"offset"),"jsonOf",am_list(v_e));
}
return am_preludeCall(v_p,$get(v_e,"offset"),"textOf",am_list(v_e));
}
if ((am_slice(v_id,0,4)!=="sys.")) {
return $check(v_e,"Expr","return");
}
if (am_textual($get(v_e,"ty"))) {
return am_builtinCall($get(v_e,"offset"),"quote",v_e);
}
if (((v_json||am_typedList($get(v_e,"ty")))||($get(v_e,"ty")==="List"))) {
return am_builtinCall($get(v_e,"offset"),"encode",v_e);
}
return am_builtinCall($get(v_e,"offset"),"text",v_e);
}
}

function am_builtinCall(v_at,v_id,v_e){
{
return am_Expr($check(v_at,"N","Expr.offset"),"call","String",$check(v_id,"String","Expr.value"),am_list(v_e));
}
}

function am_plainRecord(v_world,v_def){
{
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
const v_ty = $get($at($get(v_def,"members"),v_i),"ty");
if (((!am_described(v_world,v_ty))||(v_ty==="IntBuffer"))) {
return false;
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_described(v_world,v_ty){
{
if (am_typedList(v_ty)) {
return am_described(v_world,am_element(v_ty));
}
return am_primitive(v_ty);
}
}

function am_glued(v_at,v_a,v_b){
{
return am_Expr($check(v_at,"N","Expr.offset"),"binary","String","+",am_list(v_a,v_b));
}
}

function am_wording(v_at,v_s){
{
return am_Expr($check(v_at,"N","Expr.offset"),"literal","String",am_quote($check(v_s,"String","quote.arg1")),am_list());
}
}

function am_showParts(v_p,v_e,v_def,v_json){
{
const v_at = $get(v_e,"offset");
if (am_typedList($get(v_e,"ty"))) {
if ($check(v_json,"Bool","if")) {
return am_preludeCall(v_p,v_at,"arrayJson",am_list(v_e));
}
return am_preludeCall(v_p,v_at,"arrayText",am_list(v_e));
}
if ((v_def===false)) {
if ($check(v_json,"Bool","if")) {
return am_preludeCall(v_p,v_at,"listJson",am_list(v_e));
}
return am_preludeCall(v_p,v_at,"listText",am_list(v_e));
}
if (($get(v_def,"kind")!=="enum")) {
const v_values = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
const v_field = $at($get(v_def,"members"),v_i);
am_push(v_values,am_Expr($check(v_at,"N","Expr.offset"),"field",$check($get(v_field,"ty"),"String","Expr.ty"),$check($get(v_field,"name"),"String","Expr.value"),am_list(v_e)));
v_i = $int((v_i+1));
}
if (am_tupleType($get(v_def,"name"))) {
return am_showItems(v_p,v_at,v_values);
}
return am_showFields(v_p,v_at,am_ownName(am_typeHead($get(v_def,"name"))),$get(v_def,"members"),v_values,true,v_json);
}
const v_arms = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
const v_variant = $at($get(v_def,"members"),v_i);
const v_names = am_list();
const v_values = am_list();
let v_j = 0;
while ((v_j<am_len($get(v_variant,"fields")))) {
const v_id = (("part"+am_text(v_j))+"$");
am_push(v_names,am_Binding(v_id,$check($get($at($get(v_variant,"fields"),v_j),"ty"),"String","Binding.ty"),false));
am_push(v_values,am_Expr($check(v_at,"N","Expr.offset"),"var",$check($get($at($get(v_variant,"fields"),v_j),"ty"),"String","Expr.ty"),v_id,am_list()));
v_j = $int((v_j+1));
}
let v_shown = am_wording(v_at,$get(v_variant,"name"));
if ((am_len(v_names)>0)) {
v_shown = am_showFields(v_p,v_at,$get(v_variant,"name"),$get(v_variant,"fields"),v_values,false,v_json);
}
else {
if ($check(v_json,"Bool","if")) {
v_shown = am_wording(v_at,am_quote($check($get(v_variant,"name"),"String","quote.arg1")));
}
}
if (($check(v_json,"Bool","&&")&&am_numbered($get(v_variant,"fields")))) {
v_shown = am_glued(v_at,am_wording(v_at,(("{\"tag\":"+am_quote($check($get(v_variant,"name"),"String","quote.arg1")))+",\"values\":")),am_showItems(v_p,v_at,v_values));
v_shown = am_glued(v_at,v_shown,am_wording(v_at,"}"));
}
else {
if (($check(v_json,"Bool","&&")&&(am_len(v_names)>0))) {
v_shown = am_glued(v_at,am_glued(v_at,am_wording(v_at,(("{"+am_quote($check($get(v_variant,"name"),"String","quote.arg1")))+":")),v_shown),am_wording(v_at,"}"));
}
}
am_push(v_arms,am_Arm(am_list($get(v_variant,"name")),v_names,am_list(v_shown)));
v_i = $int((v_i+1));
}
return am_Expr($check(v_at,"N","Expr.offset"),"match","String","",am_list(v_e,v_arms));
}
}

function am_showItems(v_p,v_at,v_values){
{
let v_out = am_wording(v_at,"[");
let v_i = 0;
while ((v_i<am_len(v_values))) {
if ((v_i>0)) {
v_out = am_glued(v_at,v_out,am_wording(v_at,","));
}
v_out = am_glued(v_at,v_out,am_shownValue(v_p,$at(v_values,v_i),"sys.partJson"));
v_i = $int((v_i+1));
}
return am_glued(v_at,v_out,am_wording(v_at,"]"));
}
}

function am_ownName(v_id){
{
return $check(am_slice(v_id,(am_folderOf(v_id)).length,am_len(v_id)),"String","return");
}
}

function am_showFields(v_p,v_at,v_id,v_fields,v_values,v_labels,v_json){
{
let v_open = $dynamic("+",v_id,"(");
let v_close = ")";
let v_shown = "sys.part";
if ($check(v_json,"Bool","if")) {
v_open = "{";
v_close = "}";
v_shown = "sys.partJson";
}
let v_out = am_wording(v_at,v_open);
let v_i = 0;
while ((v_i<am_len(v_fields))) {
let v_label = "";
if ($check(v_json,"Bool","if")) {
v_label = (am_quote($check($get($at(v_fields,v_i),"name"),"String","quote.arg1"))+":");
}
else {
if ($check(v_labels,"Bool","if")) {
v_label = $check($dynamic("+",$get($at(v_fields,v_i),"name"),": "),"String","label");
}
}
if (((v_i>0)&&$check(v_json,"Bool","&&"))) {
v_label = (","+v_label);
}
else {
if ((v_i>0)) {
v_label = (", "+v_label);
}
}
if ((v_label!=="")) {
v_out = am_glued(v_at,v_out,am_wording(v_at,v_label));
}
v_out = am_glued(v_at,v_out,am_shownValue(v_p,$at(v_values,v_i),v_shown));
v_i = $int((v_i+1));
}
return am_glued(v_at,v_out,am_wording(v_at,v_close));
}
}

function am_comparable(v_p,v_left,v_right){
{
if (($get(v_left,"ty")==="Any")) {
am_untyped(v_p,v_right,"the left side");
}
if (($get(v_right,"ty")==="Any")) {
am_untyped(v_p,v_left,"the right side");
}
if ((((!$check($get(v_p,"checking"),"Bool","!"))||($get(v_left,"ty")==="Any"))||($get(v_right,"ty")==="Any"))) {
return undefined;
}
if ((am_fallible($get(v_left,"ty"))||am_fallible($get(v_right,"ty")))) {
am_complain(v_p,$get(v_left,"offset"),"match a Result before using it");
}
if ((am_slice($get(v_left,"ty"),0,4)==="Vec:")) {
am_complain(v_p,$get(v_left,"offset"),"compare the elements of a List with Lists.equal");
}
const v_a = am_find($get($get(v_p,"world"),"types"),$get(v_left,"ty"));
const v_b = am_find($get($get(v_p,"world"),"types"),$get(v_right,"ty"));
if ((((v_a!==false)||(v_b!==false))&&($get(v_left,"ty")!==$get(v_right,"ty")))) {
am_complain(v_p,$get(v_right,"offset"),((("cannot compare "+am_typeName($get(v_left,"ty")))+" with ")+am_typeName($get(v_right,"ty"))));
}
if (((v_a!==false)&&($get(v_a,"kind")==="fn"))) {
am_complain(v_p,$get(v_left,"offset"),"cannot compare functions");
}
const v_bad = am_incomparable($get(v_p,"world"),$get(v_left,"ty"),false,am_list());
if ((v_bad!=="")) {
am_complain(v_p,$get(v_left,"offset"),((("cannot compare "+am_typeName($get(v_left,"ty")))+" because of its field ")+v_bad));
}
}
}

function am_incomparable(v_world,v_ty,v_hashed,v_seen){
{
const v_def = am_find($get(v_world,"types"),v_ty);
if ((((v_def===false)||am_contains(v_seen,v_ty))||(!((($get(v_def,"kind")==="struct")||($get(v_def,"kind")==="enum"))||am_valued(v_world,v_def))))) {
return "";
}
am_push($check(v_seen,"List","push.arg1"),v_ty);
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
let v_fields = am_list($at($get(v_def,"members"),v_i));
if (($get(v_def,"kind")==="enum")) {
v_fields = $check($get($at($get(v_def,"members"),v_i),"fields"),"List","fields");
}
let v_j = 0;
while ((v_j<am_len(v_fields))) {
let v_inner = $get($at(v_fields,v_j),"ty");
while (am_typedList(v_inner)) {
v_inner = am_element(v_inner);
}
const v_held = am_find($get(v_world,"types"),v_inner);
const v_plain = (am_scalarType(v_inner)||(v_inner==="Number"));
if (((!v_plain)&&(((v_held===false)||($get(v_held,"kind")==="fn"))||(($check(v_hashed,"Bool","&&")&&($get(v_held,"kind")==="record"))&&(!am_valued(v_world,v_held)))))) {
return $check($get($at(v_fields,v_j),"name"),"String","return");
}
const v_deeper = am_incomparable(v_world,v_inner,v_hashed,v_seen);
if ((v_deeper!=="")) {
return $check($dynamic("+",$dynamic("+",$get($at(v_fields,v_j),"name"),"."),v_deeper),"String","return");
}
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
return "";
}
}

function am_valued(v_world,v_def){
{
if (((($get(v_def,"kind")!=="record")||(!$check($get(v_def,"made"),"Bool","!")))||(!am_holdsData(v_world,$get(v_def,"name"),am_list())))) {
return false;
}
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
if ($check($get($at($get(v_def,"members"),v_i),"writable"),"Bool","if")) {
return false;
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_opened(v_world,v_ty){
{
const v_def = am_find($get(v_world,"types"),v_ty);
if ((v_def===false)) {
return false;
}
if (($get(v_def,"kind")==="enum")) {
return (!am_plainEnum(v_def));
}
if (($get(v_def,"kind")==="record")) {
return am_valued(v_world,v_def);
}
if (($get(v_def,"kind")!=="struct")) {
return false;
}
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
if ((am_typedList($get($at($get(v_def,"members"),v_i),"ty"))||am_opened(v_world,$get($at($get(v_def,"members"),v_i),"ty")))) {
return true;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_equality(v_p,v_left,v_op,v_right){
{
if ((am_wideInteger($get(v_left,"ty"))||am_wideInteger($get(v_right,"ty")))) {
return am_wideBinary(v_p,v_left,v_op,v_right);
}
am_comparable(v_p,v_left,v_right);
let v_same = am_Expr($check($get(v_left,"offset"),"N","Expr.offset"),"binary","Bool","==",am_list(v_left,v_right));
if ((($check($get(v_p,"checking"),"Bool","&&")&&($get(v_left,"ty")===$get(v_right,"ty")))&&am_opened($get(v_p,"world"),$get(v_left,"ty")))) {
am_raised(v_p);
v_same = am_preludeCall(v_p,$get(v_left,"offset"),"sameOf",am_list(v_left,v_right));
if ((v_op==="!=")) {
return am_Expr($check($get(v_left,"offset"),"N","Expr.offset"),"unary","Bool","!",am_list(v_same));
}
return v_same;
}
if ((v_op==="!=")) {
return am_Expr($check($get(v_left,"offset"),"N","Expr.offset"),"binary","Bool","!=",am_list(v_left,v_right));
}
return v_same;
}
}

function am_deriving(v_id){
{
return ((v_id==="sys.same")||(v_id==="sys.hash"));
}
}

function am_derived(v_p,v_start,v_id,v_args){
{
const v_e = $at(v_args,0);
const v_def = am_find($get($get(v_p,"world"),"types"),$get(v_e,"ty"));
if ((v_id==="sys.hash")) {
const v_bad = am_incomparable($get(v_p,"world"),$get(v_e,"ty"),true,am_list());
const v_plain = (am_scalarType($get(v_e,"ty"))||($get(v_e,"ty")==="Number"));
if ((v_bad!=="")) {
am_complain(v_p,v_start,((am_typeName($get(v_e,"ty"))+" cannot be a key because of its field ")+v_bad));
}
if (am_typedList($get(v_e,"ty"))) {
return am_preludeCall(v_p,v_start,"arrayHash",am_list(v_e));
}
if (((!v_plain)&&((v_def===false)||(!((($get(v_def,"kind")==="struct")||($get(v_def,"kind")==="enum"))||am_valued($get(v_p,"world"),v_def)))))) {
am_complain(v_p,v_start,(am_typeName($get(v_e,"ty"))+" cannot be a key"));
}
if (v_plain) {
return am_hashPlain(v_p,v_e);
}
}
else {
if (((v_def===false)||(!am_opened($get(v_p,"world"),$get(v_e,"ty"))))) {
return am_innerEquality(v_p,v_e,$at(v_args,1));
}
}
if (($get(v_def,"kind")!=="enum")) {
const v_mine = am_fieldsOf(v_e,$get(v_def,"members"));
if ((v_id==="sys.hash")) {
return am_hashFields(v_p,v_start,1,v_mine);
}
return am_sameFields(v_p,v_start,v_mine,am_fieldsOf($at(v_args,1),$get(v_def,"members")));
}
if (am_plainEnum(v_def)) {
return am_hashPlain(v_p,am_Expr($check(v_start,"N","Expr.offset"),"enumIndex","N","",am_list(v_e)));
}
const v_arms = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
const v_variant = $at($get(v_def,"members"),v_i);
const v_names = am_partNames(v_variant,"part");
const v_others = am_partNames(v_variant,"other");
let v_value = am_literalBool(v_start,true);
if ((v_id==="sys.hash")) {
v_value = am_hashFields(v_p,v_start,$int((v_i+1)),am_partsOf(v_start,v_names));
}
else {
const v_same = am_Arm(am_list($get(v_variant,"name")),v_others,am_list(am_sameFields(v_p,v_start,am_partsOf(v_start,v_names),am_partsOf(v_start,v_others))));
const v_inner = am_list(v_same);
if ((am_len($get(v_def,"members"))>1)) {
am_push(v_inner,am_Arm(am_list(),am_list(),am_list(am_literalBool(v_start,false))));
}
v_value = am_Expr($check(v_start,"N","Expr.offset"),"match","Bool","",am_list($at(v_args,1),v_inner));
}
am_push(v_arms,am_Arm(am_list($get(v_variant,"name")),v_names,am_list(v_value)));
v_i = $int((v_i+1));
}
let v_ty = "Bool";
if ((v_id==="sys.hash")) {
v_ty = "Z";
}
return am_Expr($check(v_start,"N","Expr.offset"),"match",v_ty,"",am_list(v_e,v_arms));
}
}

function am_literalBool(v_at,v_value){
{
return am_Expr($check(v_at,"N","Expr.offset"),"literal","Bool",am_text(v_value),am_list());
}
}

function am_fieldsOf(v_e,v_members){
{
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_members))) {
am_push(v_out,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"field",$check($get($at(v_members,v_i),"ty"),"String","Expr.ty"),$check($get($at(v_members,v_i),"name"),"String","Expr.value"),am_list(v_e)));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_partNames(v_variant,v_prefix){
{
const v_names = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_variant,"fields")))) {
am_push(v_names,am_Binding($check($dynamic("+",$dynamic("+",v_prefix,am_text(v_i)),"$"),"String","Binding.name"),$check($get($at($get(v_variant,"fields"),v_i),"ty"),"String","Binding.ty"),false));
v_i = $int((v_i+1));
}
return v_names;
}
}

function am_partsOf(v_at,v_names){
{
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_names))) {
am_push(v_out,am_Expr($check(v_at,"N","Expr.offset"),"var",$check($get($at(v_names,v_i),"ty"),"String","Expr.ty"),$check($get($at(v_names,v_i),"name"),"String","Expr.value"),am_list()));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_innerEquality(v_p,v_a,v_b){
{
if ((am_typedList($get(v_a,"ty"))&&($get(v_a,"ty")===$get(v_b,"ty")))) {
return am_preludeCall(v_p,$get(v_a,"offset"),"arraySame",am_list(v_a,v_b));
}
return am_equality(v_p,v_a,"==",v_b);
}
}

function am_sameFields(v_p,v_at,v_mine,v_others){
{
if ((am_len(v_mine)===0)) {
return am_literalBool(v_at,true);
}
let v_same = am_innerEquality(v_p,$at(v_mine,0),$at(v_others,0));
let v_i = 1;
while ((v_i<am_len(v_mine))) {
v_same = am_Expr($check(v_at,"N","Expr.offset"),"binary","Bool","&&",am_list(v_same,am_innerEquality(v_p,$at(v_mine,v_i),$at(v_others,v_i))));
v_i = $int((v_i+1));
}
return v_same;
}
}

function am_hashPlain(v_p,v_e){
{
if (am_textual($get(v_e,"ty"))) {
return am_preludeCall(v_p,$get(v_e,"offset"),"hashText",am_list(v_e));
}
if (am_wideInteger($get(v_e,"ty"))) {
return am_preludeCall(v_p,$get(v_e,"offset"),"hashText",am_list(am_builtinCall($get(v_e,"offset"),"text",v_e)));
}
if (($get(v_e,"ty")==="Bool")) {
const v_one = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"literal","N","1",am_list());
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"cases","Z","",am_list(v_e,v_one,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"literal","N","2",am_list())));
}
if (am_integral($get(v_e,"ty"))) {
return am_preludeCall(v_p,$get(v_e,"offset"),"hashWhole",am_list(v_e));
}
return am_preludeCall(v_p,$get(v_e,"offset"),"hashNumber",am_list(v_e));
}
}

function am_hashFields(v_p,v_at,v_first,v_parts){
{
let v_hash = am_Expr($check(v_at,"N","Expr.offset"),"literal","N",am_text(v_first),am_list());
let v_i = 0;
while ((v_i<am_len(v_parts))) {
v_hash = am_preludeCall(v_p,v_at,"hashMore",am_list(v_hash,am_preludeCall(v_p,v_at,"hashOf",am_list($at(v_parts,v_i)))));
v_i = $int((v_i+1));
}
return v_hash;
}
}

function am_fallible(v_ty){
{
return (am_slice(v_ty,0,7)==="Result|");
}
}

function am_payloadType(v_ty,v_success){
{
if ((!am_fallible(v_ty))) {
return "Any";
}
let v_i = 7;
let v_depth = 0;
while ((($at(v_ty,v_i)!=="|")||(v_depth>0))) {
if (($at(v_ty,v_i)==="<")) {
v_depth = $int((v_depth+1));
}
if (($at(v_ty,v_i)===">")) {
v_depth = $int((v_depth-1));
}
v_i = $int((v_i+1));
}
if ($check(v_success,"Bool","if")) {
return $check(am_slice(v_ty,7,v_i),"String","return");
}
return $check(am_slice(v_ty,$int((v_i+1)),am_len(v_ty)),"String","return");
}
}

function am_payloadAnnotation(v_p){
{
const v_ty = am_typeExpression(v_p);
if ((am_fallible(v_ty)||am_contains(am_list("List","Any","Unit"),v_ty))) {
am_error(v_p,"Result payload needs a type of its own");
}
return v_ty;
}
}

function am_functionOutput(v_p,v_marker){
{
if ((!am_eat(v_p,v_marker))) {
return "Any";
}
return am_outputType(v_p);
}
}

function am_outputType(v_p){
{
if (((am_peek(v_p)!=="Result")||($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),1),"Number","index")),"raw")!=="<"))) {
return am_typeExpression(v_p);
}
am_expect(v_p,"Result");
am_expect(v_p,"<");
const v_success = am_payloadAnnotation(v_p);
am_expect(v_p,",");
const v_failure = am_payloadAnnotation(v_p);
am_expect(v_p,">");
return ((("Result|"+v_success)+"|")+v_failure);
}
}

function am_resultReturn(v_p){
{
const v_start = am_position(v_p);
if (((am_peek(v_p)!=="Ok")&&(am_peek(v_p)!=="Err"))) {
$set(v_p,"subject",true);
const v_next = am_expression(v_p,1);
$set(v_p,"subject",false);
if ((($check($get(v_p,"checking"),"Bool","&&")&&(!am_fallible((v_next).am_ty)))&&(!am_optional((v_next).am_ty)))) {
am_error(v_p,"expected a Result call");
}
if (($check($get(v_p,"checking"),"Bool","&&")&&((v_next).am_ty!==$get(v_p,"output")))) {
am_error(v_p,"forwarded Result types must agree");
}
return v_next;
}
const v_tag = am_take(v_p);
const v_payload = am_payloadType($get(v_p,"output"),(v_tag==="Ok"));
am_expect(v_p,"(");
$set(v_p,"expected",v_payload);
const v_value = am_checked(v_p,am_expression(v_p,1),v_payload,v_tag);
am_expect(v_p,")");
let v_flag = "false";
if ((v_tag==="Ok")) {
v_flag = "true";
}
return am_Expr(v_start,"array",$check($get(v_p,"output"),"String","Expr.ty"),"",am_list(am_Expr(v_start,"literal","Bool",v_flag,am_list()),v_value));
}
}

function am_resultSlot(v_pair,v_index,v_ty){
{
const v_at = am_Expr($check($get(v_pair,"offset"),"N","Expr.offset"),"literal","Z",$check(v_index,"String","Expr.value"),am_list());
return am_Expr($check($get(v_pair,"offset"),"N","Expr.offset"),"at",$check(v_ty,"String","Expr.ty"),"",am_list(v_pair,v_at));
}
}

function am_resultArm(v_p,v_pair,v_tag){
{
const v_start = am_position(v_p);
am_expect(v_p,v_tag);
am_expect(v_p,"(");
const v_id = am_name(v_p);
am_expect(v_p,")");
const v_ty = am_payloadType($get(v_pair,"ty"),(v_tag==="Ok"));
am_bind(v_p,v_id,v_ty,false);
const v_body = am_block(v_p);
am_pop($check($get(v_p,"locals"),"List","pop.arg1"));
const v_lines = am_list(am_Expr(v_start,"const",v_ty,v_id,am_list(am_resultSlot(v_pair,"1",v_ty))));
let v_n = 0;
while ((v_n<am_len((v_body).am_nodes))) {
am_push(v_lines,$at((v_body).am_nodes,v_n));
v_n = $int((v_n+1));
}
return am_Block(v_lines,(v_body).am_returns);
}
}

function am_matchResult(v_p,v_start,v_value){
{
const v_key = ("$result"+am_text(v_start));
const v_pair = am_Expr($check(v_start,"N","Expr.offset"),"var",$check($get(v_value,"ty"),"String","Expr.ty"),v_key,am_list());
let v_first = "Ok";
let v_second = "Err";
if ((am_peek(v_p)==="Err")) {
v_first = "Err";
v_second = "Ok";
}
const v_a = am_resultArm(v_p,v_pair,v_first);
const v_b = am_resultArm(v_p,v_pair,v_second);
am_expect(v_p,"}");
let v_yes = (v_a).am_nodes;
let v_no = (v_b).am_nodes;
if ((v_first==="Err")) {
v_yes = (v_b).am_nodes;
v_no = (v_a).am_nodes;
}
const v_save = am_Expr($check(v_start,"N","Expr.offset"),"const",$check($get(v_value,"ty"),"String","Expr.ty"),v_key,am_list(v_value));
const v_branchNode = am_Expr($check(v_start,"N","Expr.offset"),"if","Unit","",am_list(am_resultSlot(v_pair,"0","Bool"),v_yes,v_no));
return am_Block(am_list(v_save,v_branchNode),((v_a).am_returns&&(v_b).am_returns));
}
}

class $type_Variant extends $Record {constructor(v_name,v_fields,v_tag){super();this.am_name=v_name;this.am_fields=v_fields;this.am_tag=v_tag;}}
$define($type_Variant,"Variant",{});
function am_Variant(v_name,v_fields,v_tag){return new $type_Variant(v_name,v_fields,v_tag);}

class $type_Arm extends $Record {constructor(v_tests,v_names,v_nodes){super();this.am_tests=v_tests;this.am_names=v_names;this.am_nodes=v_nodes;}}
$define($type_Arm,"Arm",{});
function am_Arm(v_tests,v_names,v_nodes){return new $type_Arm(v_tests,v_names,v_nodes);}

function am_enumNamed(v_p,v_id){
{
const v_def = am_declaredType(v_p,v_id);
if (((v_def===false)||($get(v_def,"kind")!=="enum"))) {
return false;
}
return v_def;
}
}

function am_plainEnum(v_def){
{
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
if ((am_len($get($at($get(v_def,"members"),v_i),"fields"))>0)) {
return false;
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_unmarked(v_world,v_ty){
{
return am_hidden(v_world,v_ty,am_list());
}
}

function am_hidden(v_world,v_ty,v_seen){
{
if (am_typedList(v_ty)) {
return am_hidden(v_world,am_element(v_ty),v_seen);
}
if (am_listed(v_ty)) {
return (v_ty!=="IntBuffer");
}
const v_def = am_find($get(v_world,"types"),v_ty);
if (((v_def===false)||am_contains(v_seen,v_ty))) {
return false;
}
if (($get(v_def,"kind")!=="record")) {
return true;
}
am_push($check(v_seen,"List","push.arg1"),v_ty);
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
if (am_hidden(v_world,$get($at($get(v_def,"members"),v_i),"ty"),v_seen)) {
return true;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_enumDef(v_p){
{
const v_id = am_name(v_p);
const v_def = am_find($get($get(v_p,"world"),"types"),$dynamic("+",$get(v_p,"prefix"),v_id));
am_declare(v_p,am_Signature(v_id,am_list(),$check($get(v_def,"name"),"String","Signature.ty"),"enum",false));
if ($check($get(v_p,"checking"),"Bool","if")) {
am_variants(v_p,am_list());
}
else {
am_variants(v_p,$get(v_def,"members"));
}
}
}

function am_variants(v_p,v_members){
{
am_expect(v_p,"{");
if ((am_peek(v_p)==="}")) {
am_error(v_p,"an enum needs at least one member");
}
let v_more = true;
while (v_more) {
const v_key = am_name(v_p);
let v_fields = am_list();
if (am_eat(v_p,"(")) {
v_fields = am_variantFields(v_p);
}
if ((am_find(v_members,v_key)!==false)) {
am_error(v_p,("duplicate enum member "+v_key));
}
am_push($check(v_members,"List","push.arg1"),am_Variant(v_key,v_fields,am_len(v_members)));
v_more = (am_eat(v_p,",")&&(am_peek(v_p)!=="}"));
}
am_expect(v_p,"}");
am_eat(v_p,";");
}
}

function am_variantFields(v_p){
{
if (((am_peek(v_p)===")")||($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),1),"Number","index")),"raw")===":"))) {
return am_parameters(v_p,false);
}
const v_fields = am_list();
let v_more = true;
while (v_more) {
am_push(v_fields,am_Binding(am_text(am_len(v_fields)),am_typeExpression(v_p),false));
v_more = am_eat(v_p,",");
}
am_expect(v_p,")");
return v_fields;
}
}

function am_numbered(v_fields){
{
return ((am_len(v_fields)>0)&&($get($at(v_fields,0),"name")==="0"));
}
}

function am_variantValue(v_p,v_def,v_start){
{
const v_at = am_position(v_p);
const v_key = am_name(v_p);
const v_variant = am_find($get(v_def,"members"),v_key);
let v_fields = am_list();
if ((v_variant!==false)) {
v_fields = $check($get(v_variant,"fields"),"List","fields");
}
let v_args = am_list();
if ((am_peek(v_p)==="(")) {
v_args = am_arguments(v_p,v_fields,am_list(),v_key);
}
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
return am_Expr($check(v_start,"N","Expr.offset"),"empty",$check($get(v_def,"name"),"String","Expr.ty"),"",am_list());
}
if (((v_variant===false)&&am_plainEnum(v_def))) {
if ((v_key==="count")) {
return am_Expr($check(v_start,"N","Expr.offset"),"literal","Z",am_text(am_len($get(v_def,"members"))),am_list());
}
if ((v_key==="all")) {
return am_Expr($check(v_start,"N","Expr.offset"),"enumAll",$check($dynamic("+","List:",$get(v_def,"name")),"String","Expr.ty"),"",am_list());
}
}
if ((v_variant===false)) {
am_complain(v_p,v_at,((("unknown enum member "+am_typeName($get(v_def,"name")))+".")+v_key));
}
am_payloadCount(v_p,v_at,v_key,v_fields,am_len(v_args));
return am_Expr($check(v_start,"N","Expr.offset"),"variant",$check($get(v_def,"name"),"String","Expr.ty"),v_key,v_args);
}
}

function am_payloadCount(v_p,v_at,v_key,v_fields,v_count){
{
if (($check($get(v_p,"checking"),"Bool","&&")&&(v_count!==am_len(v_fields)))) {
am_complain(v_p,v_at,$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_key," expects "),am_text(am_len(v_fields)))," payload values, got "),am_text(v_count)));
}
}
}

function am_optionWord(v_p,v_id){
{
if ((((v_id!=="Some")&&(v_id!=="None"))||(am_find($get(v_p,"defs"),v_id)!==false))) {
return false;
}
const v_own = am_find($get(v_p,"defs"),"Option");
return ((v_own===false)||($get(v_own,"kind")==="template"));
}
}

function am_optional(v_ty){
{
return (am_typeHead(v_ty)==="std$Option");
}
}

function am_droppedOption(v_p,v_value){
{
if ((($check($get(v_p,"checking"),"Bool","&&")&&am_optional($get(v_value,"ty")))&&(($get(v_value,"kind")==="call")||($get(v_value,"kind")==="invoke")))) {
let v_id = "the function";
if (($get(v_value,"kind")==="call")) {
v_id = am_shownName(am_typeHead($get(v_value,"value")));
}
am_complain(v_p,$get(v_value,"offset"),(("handle "+v_id)+" with match or return its Option"));
}
}
}

function am_genericVariant(v_p,v_start,v_template,v_types,v_want){
{
const v_at = am_position(v_p);
if ((($get(v_template,"name")==="std$Option")&&(am_len(v_types)===1))) {
am_optionPayload(v_p,v_at,$at(v_types,0));
}
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
am_name(v_p);
if ((am_peek(v_p)==="(")) {
am_arguments(v_p,am_list(),am_list(),"");
}
return am_Expr($check(v_start,"N","Expr.offset"),"empty","Any","",am_list());
}
const v_sig = am_signatureOf(v_p,v_template);
const v_variant = am_find((v_sig).am_params,am_peek(v_p));
if ((v_variant===false)) {
am_complain(v_p,v_at,((("unknown enum member "+am_typeName($get(v_template,"name")))+".")+am_name(v_p)));
}
if ((am_len(v_types)>0)) {
return am_variantValue(v_p,am_madeType(v_p,v_template,v_types),v_start);
}
if (((!am_openType(v_want))&&(am_typeHead(v_want)===$get(v_template,"name")))) {
$set(v_p,"pos",$dynamic("+",$get(v_p,"pos"),1));
const v_whole = ((am_peek(v_p)==="(")&&am_endsHere(v_p));
$set(v_p,"pos",$dynamic("-",$check($get(v_p,"pos"),"Number","-"),1));
if (v_whole) {
return am_variantValue(v_p,am_find($get($get(v_p,"world"),"types"),v_want),v_start);
}
}
am_take(v_p);
const v_known = am_list();
if ((am_openType(v_want)&&(am_len($get(v_variant,"fields"))===0))) {
return am_Expr($check(v_start,"N","Expr.offset"),"empty",(v_sig).am_ty,"",am_list());
}
const v_args = am_inferred(v_p,v_start,v_template,am_Signature($check($get(v_variant,"name"),"String","Signature.name"),$check($get(v_variant,"fields"),"List","Signature.params"),(v_sig).am_ty,"",false),am_list(),v_known,v_want);
return am_Expr($check(v_start,"N","Expr.offset"),"variant",(am_madeType(v_p,v_template,am_settledTypes(v_template,v_known))).am_name,$check($get(v_variant,"name"),"String","Expr.value"),v_args);
}
}

function am_pattern(v_p,v_subject,v_arm){
{
const v_start = am_position(v_p);
const v_token = am_peek(v_p);
if (((((v_token==="")||(!am_letter($index(v_token,0))))||(v_token==="true"))||(v_token==="false"))) {
am_push($check($get(v_arm,"tests"),"List","push.arg1"),am_binary(v_p,v_subject,"==",am_scalarPattern(v_p,v_subject)));
return undefined;
}
const v_def = am_find($get($get(v_p,"world"),"types"),$get(v_subject,"ty"));
let v_id = am_name(v_p);
let v_owner = "";
while (am_eat(v_p,".")) {
if ((v_owner!=="")) {
v_owner = (v_owner+".");
}
v_owner = (v_owner+v_id);
v_id = am_name(v_p);
}
if ((((($check($get(v_p,"checking"),"Bool","&&")&&(v_owner!==""))&&(v_def!==false))&&($get(v_def,"kind")==="enum"))&&(!am_ownerOf(v_p,v_owner,v_def)))) {
am_complain(v_p,v_start,("expected a member of "+am_typeName($get(v_def,"name"))));
}
if (($check($get(v_p,"checking"),"Bool","&&")&&((v_def===false)||($get(v_def,"kind")!=="enum")))) {
const v_known = am_find($get(v_p,"defs"),v_id);
if (((v_id==="Ok")||(v_id==="Err"))) {
am_complain(v_p,$get(v_subject,"offset"),"expected a Result call");
}
if (((v_known===false)||($get(v_known,"kind")!=="const"))) {
am_complain(v_p,v_start,"expected a value or a constant to compare with");
}
am_push($check($get(v_arm,"tests"),"List","push.arg1"),am_binary(v_p,v_subject,"==",am_checked(v_p,am_constantValue(v_p,v_known,v_start),$get(v_subject,"ty"),"case")));
return undefined;
}
let v_fields = am_list();
if ($check($get(v_p,"checking"),"Bool","if")) {
const v_variant = am_find($get(v_def,"members"),v_id);
if ((v_variant===false)) {
am_complain(v_p,v_start,((("unknown enum member "+am_typeName($get(v_def,"name")))+".")+v_id));
}
v_fields = $check($get(v_variant,"fields"),"List","fields");
}
am_push($check($get(v_arm,"tests"),"List","push.arg1"),v_id);
if ((!am_eat(v_p,"("))) {
return undefined;
}
if ((am_len($get(v_arm,"tests"))>1)) {
am_error(v_p,"a case with several patterns cannot bind names");
}
const v_names = $get(v_arm,"names");
const v_at = am_position(v_p);
if ((!am_eat(v_p,")"))) {
let v_more = true;
while (v_more) {
const v_key = am_name(v_p);
let v_ty = "Any";
if ((am_len(v_names)<am_len(v_fields))) {
v_ty = $check($get($at(v_fields,am_len(v_names)),"ty"),"String","ty");
}
am_push($check(v_names,"List","push.arg1"),am_Binding(v_key,v_ty,false));
v_more = am_eat(v_p,",");
}
am_expect(v_p,")");
am_payloadCount(v_p,v_at,v_id,v_fields,am_len(v_names));
}
}
}

function am_ownerOf(v_p,v_id,v_def){
{
const v_generic = am_templateNamed(v_p,v_id);
if ((v_generic!==false)) {
return ($get(v_generic,"name")===am_typeHead($get(v_def,"name")));
}
const v_named = am_enumNamed(v_p,v_id);
return ((v_named!==false)&&($get(v_named,"name")===$get(v_def,"name")));
}
}

function am_scalarPattern(v_p,v_subject){
{
const v_start = am_position(v_p);
const v_value = am_expression(v_p,11);
let v_inner = v_value;
if (((v_inner).am_kind==="unary")) {
v_inner = $check($at((v_inner).am_args,0),"Expr","inner");
}
if ((((v_inner).am_kind!=="literal")&&((v_inner).am_kind!=="wide"))) {
am_complain(v_p,v_start,"expected a value or a constant to compare with");
}
return am_checked(v_p,v_value,$get(v_subject,"ty"),"case");
}
}

function am_armHead(v_p,v_subject){
{
const v_arm = am_Arm(am_list(),am_list(),am_list());
if (am_eat(v_p,"else")) {
return v_arm;
}
let v_more = true;
while (v_more) {
am_pattern(v_p,v_subject,v_arm);
v_more = am_eat(v_p,",");
}
if (((am_len((v_arm).am_names)>0)&&(am_len((v_arm).am_tests)>1))) {
am_error(v_p,"a case with several patterns cannot bind names");
}
let v_i = 0;
while ((v_i<am_len((v_arm).am_names))) {
const v_item = $at((v_arm).am_names,v_i);
if (($get(v_item,"name")!=="_")) {
am_bind(v_p,$get(v_item,"name"),$get(v_item,"ty"),false);
}
v_i = $int((v_i+1));
}
return v_arm;
}
}

function am_checkArms(v_p,v_start,v_subject,v_arms){
{
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
return undefined;
}
const v_def = am_find($get($get(v_p,"world"),"types"),$get(v_subject,"ty"));
const v_seen = am_list();
let v_open = true;
let v_i = 0;
while ((v_i<am_len(v_arms))) {
const v_tests = $get($at(v_arms,v_i),"tests");
if ((!v_open)) {
am_complain(v_p,v_start,"else has to be the last case");
}
if ((am_len(v_tests)===0)) {
v_open = false;
}
let v_j = 0;
while ((v_j<am_len(v_tests))) {
if ((v_def!==false)) {
if (am_contains(v_seen,$at(v_tests,v_j))) {
am_complain(v_p,v_start,$dynamic("+","duplicate match arm ",$at(v_tests,v_j)));
}
am_push(v_seen,$at(v_tests,v_j));
}
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
if ((!v_open)) {
return undefined;
}
if ((v_def===false)) {
am_complain(v_p,v_start,(("match on "+am_typeName($get(v_subject,"ty")))+" needs an else case"));
}
v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
if ((!am_contains(v_seen,$get($at($get(v_def,"members"),v_i),"name")))) {
am_complain(v_p,v_start,$dynamic("+","missing match arm ",$get($at($get(v_def,"members"),v_i),"name")));
}
v_i = $int((v_i+1));
}
}
}

function am_matchSubject(v_p){
{
am_expect(v_p,"(");
$set(v_p,"subject",true);
const v_value = am_expression(v_p,1);
$set(v_p,"subject",false);
am_expect(v_p,")");
am_expect(v_p,"{");
if (((($check($get(v_p,"checking"),"Bool","&&")&&(!am_fallible((v_value).am_ty)))&&(!am_scalarType((v_value).am_ty)))&&((v_value).am_ty!=="Number"))) {
const v_def = am_find($get($get(v_p,"world"),"types"),(v_value).am_ty);
if (((v_def===false)||($get(v_def,"kind")!=="enum"))) {
am_complain(v_p,(v_value).am_offset,("cannot match on "+am_typeName((v_value).am_ty)));
}
}
return v_value;
}
}

function am_matchStatement(v_p,v_start){
{
const v_subject = am_matchSubject(v_p);
if (am_fallible((v_subject).am_ty)) {
return am_matchResult(v_p,v_start,v_subject);
}
const v_arms = am_list();
let v_returns = true;
while ((!am_eat(v_p,"}"))) {
if ((am_peek(v_p)==="")) {
am_error(v_p,"expected '}'");
}
const v_count = am_len($get(v_p,"locals"));
const v_arm = am_armHead(v_p,v_subject);
const v_body = am_block(v_p);
while ((am_len($get(v_p,"locals"))>v_count)) {
am_pop($check($get(v_p,"locals"),"List","pop.arg1"));
}
v_returns = (v_returns&&(v_body).am_returns);
am_push(v_arms,am_Arm((v_arm).am_tests,(v_arm).am_names,(v_body).am_nodes));
}
am_checkArms(v_p,v_start,v_subject,v_arms);
return am_single(v_start,"match","Unit","",am_list(v_subject,v_arms),(v_returns&&(am_len(v_arms)>0)));
}
}

function am_matchValue(v_p,v_start,v_want){
{
const v_subject = am_matchSubject(v_p);
if (am_fallible((v_subject).am_ty)) {
am_complain(v_p,v_start,"match a Result with a statement");
}
const v_raw = am_list();
let v_ty = "";
let v_more = true;
while (v_more) {
const v_count = am_len($get(v_p,"locals"));
const v_arm = am_armHead(v_p,v_subject);
am_expect(v_p,"=>");
$set(v_p,"expected",v_want);
if (((v_want==="Any")&&(v_ty!==""))) {
$set(v_p,"expected",v_ty);
}
const v_value = am_expression(v_p,1);
while ((am_len($get(v_p,"locals"))>v_count)) {
am_pop($check($get(v_p,"locals"),"List","pop.arg1"));
}
if ((v_ty==="")) {
v_ty = (v_value).am_ty;
}
else {
v_ty = am_sharedType(v_p,am_Expr($check(v_start,"N","Expr.offset"),"empty",v_ty,"",am_list()),v_value);
}
am_push(v_raw,am_Arm((v_arm).am_tests,(v_arm).am_names,am_list(v_value)));
v_more = ((am_eat(v_p,",")||am_eat(v_p,";"))&&(am_peek(v_p)!=="}"));
}
am_expect(v_p,"}");
am_checkArms(v_p,v_start,v_subject,v_raw);
const v_arms = am_list();
let v_i = 0;
while ((v_i<am_len(v_raw))) {
const v_arm = $at(v_raw,v_i);
let v_value = $at($get(v_arm,"nodes"),0);
v_value = am_checked(v_p,v_value,v_ty,"match");
am_push(v_arms,am_Arm($check($get(v_arm,"tests"),"List","Arm.tests"),$check($get(v_arm,"names"),"List","Arm.names"),am_list(v_value)));
v_i = $int((v_i+1));
}
return am_Expr($check(v_start,"N","Expr.offset"),"match",v_ty,"",am_list(v_subject,v_arms));
}
}

function am_inspection(v_p,v_start,v_template,v_given){
{
if ((am_len(v_given)>0)) {
am_complain(v_p,v_start,"inspect takes its types from the algorithm");
}
am_expect(v_p,"(");
const v_at = am_position(v_p);
let v_id = am_peek(v_p);
if (((v_id!=="")&&am_letter($index(v_id,0)))) {
am_take(v_p);
}
while ((am_peek(v_p)===".")) {
am_take(v_p);
v_id = ((v_id+".")+am_name(v_p));
}
const v_def = am_find($get(v_p,"defs"),v_id);
if (((((v_def===false)||($get(v_def,"kind")!=="algorithm"))||(am_visible(v_p,v_id)!==false))||(am_peek(v_p)!==")"))) {
am_complain(v_p,v_at,"inspect needs the name of an algorithm");
}
am_expect(v_p,")");
const v_types = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_def,"params")))) {
am_push(v_types,$get($at($get(v_def,"params"),v_i),"ty"));
v_i = $int((v_i+1));
}
if ((am_len(v_types)===0)) {
am_complain(v_p,v_at,(v_id+" has no parameters, so there is no input to try"));
}
let v_input = $at(v_types,0);
if ((am_len(v_types)>1)) {
v_input = am_tupleOf($get(v_p,"world"),v_types);
}
const v_known = am_list(am_Known($check($at($get(v_template,"params"),0),"String","Known.name"),$check(v_input,"String","Known.target"),true),am_Known($check($at($get(v_template,"params"),1),"String","Known.name"),$check($get(v_def,"ty"),"String","Known.target"),true));
const v_ty = am_filled(v_p,(am_signatureOf(v_p,v_template)).am_ty,v_known);
let v_target = $dynamic("+",$get(v_p,"prefix"),v_id);
const v_imported = am_find($get(v_p,"uses"),v_id);
if ((v_imported!==false)) {
v_target = $get(v_imported,"target");
}
return am_Expr($check(v_start,"N","Expr.offset"),"inspect",v_ty,$check(v_target,"String","Expr.value"),am_list());
}
}

function am_inspecting(v_template){
{
return ($get(v_template,"name")==="std$Algorithms$inspect");
}
}

function am_familyValue(v_world,v_program,v_e){
{
const v_f = am_find($get(v_program,"functions"),$get(v_e,"value"));
if ((!am_contains($get(v_world,"inspected"),$get(v_f,"name")))) {
am_push($check($get(v_world,"inspected"),"List","push.arg1"),$get(v_f,"name"));
}
const v_def = am_find($get(v_world,"types"),$get(v_e,"ty"));
const v_own = $get($at($get(v_def,"members"),1),"ty");
const v_items = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_f,"alternatives")))) {
am_push(v_items,am_methodValue(v_world,v_e,v_own,$get($at($get(v_f,"alternatives"),v_i),"name")));
v_i = $int((v_i+1));
}
const v_variants = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"array",am_listOf(v_own),"",v_items);
const v_told = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"literal","String",am_quote(am_shownName($get(v_f,"name"))),am_list());
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"call",$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"ty"),"String","Expr.value"),am_list(v_told,am_methodValue(v_world,v_e,v_own,""),am_methodValue(v_world,v_e,v_own,"reference"),v_variants));
}
}

function am_methodValue(v_world,v_e,v_own,v_id){
{
const v_fields = $get(am_find($get(v_world,"types"),v_own),"members");
let v_shown = v_id;
let v_run = am_methodName($get(v_e,"value"),v_id,"run");
if ((v_id==="")) {
v_shown = am_shownName($get(v_e,"value"));
v_run = $check($get(v_e,"value"),"String","run");
}
const v_names = am_list(am_methodName($get(v_e,"value"),v_id,"accepts"),v_run,am_methodName($get(v_e,"value"),v_id,"attempt"));
const v_values = am_list(am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"literal","String",am_quote($check(v_shown,"String","quote.arg1")),am_list()));
let v_i = 0;
while ((v_i<am_len(v_names))) {
am_push(v_values,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"closure",$check($get($at(v_fields,$int((v_i+1))),"ty"),"String","Expr.ty"),$check($at(v_names,v_i),"String","Expr.value"),am_list(false,am_list())));
v_i = $int((v_i+1));
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"call",$check(v_own,"String","Expr.ty"),$check(v_own,"String","Expr.value"),v_values);
}
}

function am_methodName(v_id,v_method,v_role){
{
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_id,"$$"),v_method),"$"),v_role),"String","return");
}
}

function am_single(v_start,v_kind,v_ty,v_key,v_args,v_returns){
{
return am_Block(am_list(am_Expr($check(v_start,"N","Expr.offset"),$check(v_kind,"String","Expr.kind"),$check(v_ty,"String","Expr.ty"),$check(v_key,"String","Expr.value"),$check(v_args,"List","Expr.args"))),$check(v_returns,"Bool","Block.returns"));
}
}

function am_branch(v_p){
{
const v_start = am_previous(v_p);
const v_test = am_checked(v_p,am_expression(v_p,1),"Bool","if");
const v_yes = am_block(v_p);
let v_no = am_Block(am_list(),false);
if (am_eat(v_p,"else")) {
if (am_eat(v_p,"if")) {
v_no = am_branch(v_p);
}
else {
v_no = am_block(v_p);
}
}
return am_single(v_start,"if","Unit","",am_list(v_test,(v_yes).am_nodes,(v_no).am_nodes),((v_yes).am_returns&&(v_no).am_returns));
}
}

function am_bufferOwner(v_p,v_e){
{
if (($get(v_e,"kind")==="var")) {
return true;
}
if ((($get(v_e,"kind")!=="field")||($get($at($get(v_e,"args"),0),"kind")!=="var"))) {
return false;
}
const v_def = am_find($get($get(v_p,"world"),"types"),$get($at($get(v_e,"args"),0),"ty"));
if ((v_def===false)) {
return false;
}
const v_field = am_find($get(v_def,"members"),$get(v_e,"value"));
return ((v_field!==false)&&(!$check($get(v_field,"writable"),"Bool","!")));
}
}

function am_bufferWrite(v_p,v_start,v_target){
{
if (($check($get(v_p,"pure"),"Bool","&&")&&(!((($get(v_target,"kind")==="host")&&($get(v_target,"value")==="intAt"))&&am_scratch(v_p,$at($get(v_target,"args"),0)))))) {
am_error(v_p,"an algorithm can only write to a scratch buffer it allocated");
}
if (($check($get(v_p,"checking"),"Bool","&&")&&(($get(v_target,"kind")!=="host")||(!am_bufferOwner(v_p,$at($get(v_target,"args"),0)))))) {
const v_write = am_placeWrite(v_p,v_start,v_target);
am_expect(v_p,";");
return am_Block(am_list(v_write),false);
}
const v_op = am_takeAssignment(v_p);
const v_value = am_expression(v_p,1);
am_expect(v_p,";");
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
return am_single(v_start,"eval",(v_value).am_ty,"",am_list(v_value),false);
}
const v_buffer = $at($get(v_target,"args"),0);
const v_index = $at($get(v_target,"args"),1);
let v_slot = v_index;
let v_rhs = v_value;
if ((v_op!=="=")) {
v_slot = am_Expr($check(v_start,"N","Expr.offset"),"var","N","$index",am_list());
let v_old = am_Expr($check(v_start,"N","Expr.offset"),"host","Z","intAt",am_list(v_buffer,v_slot));
if (($get(v_buffer,"ty")==="Bytes")) {
v_old = am_byteAt(v_start,v_buffer,v_slot);
}
v_rhs = am_binary(v_p,v_old,am_compoundOf(v_op),v_value);
}
const v_item = am_checked(v_p,v_rhs,"Z","buffer element");
let v_write = am_Expr($check(v_start,"N","Expr.offset"),"host","Unit","setInt",am_list(v_buffer,v_slot,v_item));
if (($get(v_buffer,"ty")==="Bytes")) {
v_write = am_setByte(v_start,v_buffer,v_slot,v_item);
}
if ((v_op!=="=")) {
v_write = am_Expr($check(v_start,"N","Expr.offset"),"letIn","Unit","$index",am_list(v_index,v_write));
}
return am_single(v_start,"eval","Unit","",am_list(v_write),false);
}
}

function am_byteAt(v_at,v_buffer,v_index){
{
return am_Expr($check(v_at,"N","Expr.offset"),"host","N","load",am_list(v_buffer,v_index,am_Expr($check(v_at,"N","Expr.offset"),"literal","Z","1",am_list())));
}
}

function am_setByte(v_at,v_buffer,v_index,v_value){
{
return am_Expr($check(v_at,"N","Expr.offset"),"host","Unit","store",am_list(v_buffer,v_index,am_Expr($check(v_at,"N","Expr.offset"),"literal","Z","1",am_list()),v_value));
}
}

function am_compoundOf(v_op){
{
return $check(am_slice(v_op,0,$int((am_len(v_op)-1))),"String","return");
}
}

function am_placeWrite(v_p,v_start,v_target){
{
am_raised(v_p);
am_writable(v_p,v_start,v_target);
const v_op = am_takeAssignment(v_p);
$set(v_p,"expected",$get(v_target,"ty"));
let v_value = am_expression(v_p,1);
if ((v_op!=="=")) {
v_value = am_binary(v_p,am_Expr($check(v_start,"N","Expr.offset"),"var",$check($get(v_target,"ty"),"String","Expr.ty"),"$old",am_list()),am_compoundOf(v_op),v_value);
}
return am_Expr($check(v_start,"N","Expr.offset"),"store",$check($get(v_target,"ty"),"String","Expr.ty"),"",am_list(v_target,am_checked(v_p,v_value,$get(v_target,"ty"),"assignment")));
}
}

function am_writable(v_p,v_start,v_e){
{
if (($get(v_e,"kind")==="var")) {
if ((!$check($get(am_lookup(v_p,$get(v_e,"value")),"writable"),"Bool","!"))) {
am_complain(v_p,v_start,$dynamic("+",$dynamic("+","immutable binding ",$get(v_e,"value"))," (use let)"));
}
return undefined;
}
if (($get(v_e,"kind")==="field")) {
const v_owner = $at($get(v_e,"args"),0);
const v_def = am_find($get($get(v_p,"world"),"types"),$get(v_owner,"ty"));
if ((v_def===false)) {
am_complain(v_p,v_start,"cannot assign to a field of a value of unknown type");
}
if (($get(v_def,"kind")==="struct")) {
am_writable(v_p,v_start,v_owner);
}
else {
if ((!$check($get(am_find($get(v_def,"members"),$get(v_e,"value")),"writable"),"Bool","!"))) {
am_complain(v_p,v_start,$dynamic("+",(("read-only field "+am_typeName($get(v_owner,"ty")))+"."),$get(v_e,"value")));
}
}
return undefined;
}
if ((($get(v_e,"kind")==="host")||(($get(v_e,"kind")==="at")&&am_listed($get($at($get(v_e,"args"),0),"ty"))))) {
return undefined;
}
if (($get(v_e,"kind")==="at")) {
am_complain(v_p,v_start,"indexed assignment requires a List or Bytes (typed arrays are immutable)");
}
am_complain(v_p,v_start,"this would change a copy. Assign to a variable, a field or an element");
}
}

function am_assignment(v_p,v_start){
{
const v_id = am_name(v_p);
const v_local = am_lookup(v_p,v_id);
if (am_eat(v_p,".")) {
if ($check($get(v_p,"pure"),"Bool","if")) {
am_error(v_p,"algorithm cannot mutate a field");
}
const v_key = am_name(v_p);
const v_def = am_find($get($get(v_p,"world"),"types"),$get(v_local,"ty"));
if (((v_def!==false)&&($get(v_def,"kind")==="struct"))) {
const v_owner = am_Expr($check(v_start,"N","Expr.offset"),"var",$check($get(v_local,"ty"),"String","Expr.ty"),v_id,am_list());
return am_placeWrite(v_p,v_start,am_Expr($check(v_start,"N","Expr.offset"),"field",am_fieldType(v_p,$get(v_local,"ty"),v_key,false),v_key,am_list(v_owner)));
}
const v_ty = am_fieldType(v_p,$get(v_local,"ty"),v_key,true);
const v_op = am_takeAssignment(v_p);
$set(v_p,"expected",v_ty);
let v_rhs = am_expression(v_p,1);
if ((v_op!=="=")) {
const v_owner = am_Expr($check(v_start,"N","Expr.offset"),"var",$check($get(v_local,"ty"),"String","Expr.ty"),v_id,am_list());
v_rhs = am_binary(v_p,am_Expr($check(v_start,"N","Expr.offset"),"field",v_ty,v_key,am_list(v_owner)),am_compoundOf(v_op),v_rhs);
}
return am_Expr($check(v_start,"N","Expr.offset"),"set",v_ty,v_id,am_list(v_key,am_checked(v_p,v_rhs,v_ty,v_key)));
}
if ((!$check($get(v_local,"writable"),"Bool","!"))) {
am_complain(v_p,v_start,(("immutable binding "+v_id)+" (use let)"));
}
const v_op = am_takeAssignment(v_p);
$set(v_p,"expected",$get(v_local,"ty"));
let v_rhs = am_expression(v_p,1);
if ((v_op!=="=")) {
v_rhs = am_binary(v_p,am_Expr($check(v_start,"N","Expr.offset"),"var",$check($get(v_local,"ty"),"String","Expr.ty"),v_id,am_list()),am_compoundOf(v_op),v_rhs);
}
return am_Expr($check(v_start,"N","Expr.offset"),"assign",$check($get(v_local,"ty"),"String","Expr.ty"),v_id,am_list(am_checked(v_p,v_rhs,$get(v_local,"ty"),v_id)));
}
}

function am_binding(v_p,v_start,v_keyword){
{
const v_writable = (v_keyword==="let");
const v_id = am_name(v_p);
const v_typed = (am_peek(v_p)===":");
let v_ty = am_annotation(v_p,":");
am_expect(v_p,"=");
$set(v_p,"expected",v_ty);
const v_value = am_expression(v_p,1);
if ((v_typed&&(v_ty==="Any"))) {
am_droppedOption(v_p,v_value);
}
const v_code = am_annotated(v_p,v_value,v_ty,v_id);
if ((v_ty==="Any")) {
v_ty = (v_value).am_ty;
}
am_bind(v_p,v_id,v_ty,v_writable);
if (((($check($get(v_p,"pure"),"Bool","&&")&&(!v_writable))&&((v_value).am_kind==="call"))&&(((v_value).am_value==="std$Arrays$ints")||((v_value).am_value==="std$Arrays$filled")))) {
am_push($check($get(v_p,"scratch"),"List","push.arg1"),am_lookup(v_p,v_id));
}
return am_Expr($check(v_start,"N","Expr.offset"),$check(v_keyword,"String","Expr.kind"),v_ty,v_id,am_list(v_code));
}
}

function am_loopBody(v_p){
{
return (am_loopBlock(v_p)).am_nodes;
}
}

function am_loopBlock(v_p){
{
const v_outer = $get(v_p,"broken");
$set(v_p,"broken",false);
$set(v_p,"loops",$dynamic("+",$get(v_p,"loops"),1));
const v_body = am_block(v_p);
$set(v_p,"loops",$dynamic("-",$check($get(v_p,"loops"),"Number","-"),1));
const v_endless = (!$check($get(v_p,"broken"),"Bool","!"));
$set(v_p,"broken",v_outer);
return am_Block((v_body).am_nodes,v_endless);
}
}

function am_countingLoop(v_p,v_start){
{
const v_count = am_len($get(v_p,"locals"));
const v_nodes = (am_statement(v_p)).am_nodes;
const v_test = am_checked(v_p,am_expression(v_p,1),"Bool","for");
am_expect(v_p,";");
const v_steps = am_list();
let v_more = true;
while (v_more) {
const v_at = am_position(v_p);
if ((am_assignmentAt(v_p,$dynamic("+",$get(v_p,"pos"),1))==="")) {
am_error(v_p,"expected a step such as i += 1");
}
am_push(v_steps,am_assignment(v_p,v_at));
v_more = am_eat(v_p,",");
}
am_expect(v_p,")");
am_push(v_nodes,am_Expr($check(v_start,"N","Expr.offset"),"while","Unit","",am_list(v_test,am_loopBody(v_p),v_steps)));
while ((am_len($get(v_p,"locals"))>v_count)) {
am_pop($check($get(v_p,"locals"),"List","pop.arg1"));
}
return am_single(v_start,"scope","Unit","",am_list(v_nodes),false);
}
}

function am_statement(v_p){
{
const v_start = am_position(v_p);
if (am_eat(v_p,"match")) {
return am_matchStatement(v_p,v_start);
}
if (am_eat(v_p,"if")) {
return am_branch(v_p);
}
if ((am_peek(v_p)==="{")) {
const v_inner = am_block(v_p);
return am_single(v_start,"scope","Unit","",am_list((v_inner).am_nodes),(v_inner).am_returns);
}
if (am_eat(v_p,"for")) {
am_expect(v_p,"(");
if ((am_peek(v_p)==="let")) {
return am_countingLoop(v_p,v_start);
}
am_expect(v_p,"const");
const v_opened = am_opening(v_p);
let v_pattern = am_Pattern($uint(0,"Pattern.offset"),"",am_list());
let v_id = "";
if (v_opened) {
v_pattern = am_openPattern(v_p);
v_id = am_patternId(v_pattern);
}
else {
v_id = am_name(v_p);
}
am_expect(v_p,"of");
const v_items = am_expression(v_p,1);
am_expect(v_p,")");
if (((($check($get(v_p,"checking"),"Bool","&&")&&(!am_typedList((v_items).am_ty)))&&(!am_listed((v_items).am_ty)))&&(!am_contains(am_list("String","List","Any","Bytes"),(v_items).am_ty)))) {
am_error(v_p,"expected List or String in for loop");
}
const v_ty = am_element((v_items).am_ty);
if ((am_listed((v_items).am_ty)||((v_items).am_ty==="Bytes"))) {
am_raised(v_p);
}
const v_count = am_len($get(v_p,"locals"));
am_bind(v_p,v_id,v_ty,false);
const v_nodes = am_list();
if (v_opened) {
am_openInto(v_p,v_pattern,am_Expr((v_items).am_offset,"var",v_ty,v_id,am_list()),"const",v_nodes);
}
const v_body = am_loopBody(v_p);
let v_i = 0;
while ((v_i<am_len(v_body))) {
am_push(v_nodes,$at(v_body,v_i));
v_i = $int((v_i+1));
}
while ((am_len($get(v_p,"locals"))>v_count)) {
am_pop($check($get(v_p,"locals"),"List","pop.arg1"));
}
return am_single(v_start,"for",v_ty,v_id,am_list(v_items,v_nodes),false);
}
if (am_eat(v_p,"while")) {
const v_test = am_checked(v_p,am_expression(v_p,1),"Bool","while");
const v_body = am_loopBlock(v_p);
return am_single(v_start,"while","Unit","",am_list(v_test,(v_body).am_nodes,am_list()),((v_body).am_returns&&am_matchesNode(v_test,"literal","true")));
}
if (((am_peek(v_p)==="break")||(am_peek(v_p)==="continue"))) {
const v_jump = am_take(v_p);
if ((v_jump==="break")) {
$set(v_p,"broken",true);
}
if (($get(v_p,"loops")===0)) {
am_complain(v_p,v_start,(v_jump+" outside a loop"));
}
am_expect(v_p,";");
return am_single(v_start,v_jump,"Unit","",am_list(),true);
}
if (am_eat(v_p,"return")) {
let v_value = am_Expr(v_start,"empty","Unit","",am_list());
if (am_fallible($get(v_p,"output"))) {
v_value = am_resultReturn(v_p);
}
else {
if ((am_peek(v_p)!==";")) {
$set(v_p,"expected",$get(v_p,"output"));
v_value = am_expression(v_p,1);
if ((((($check($get(v_p,"checking"),"Bool","&&")&&((v_value).am_kind==="call"))&&am_optional((v_value).am_ty))&&am_optional($get(v_p,"output")))&&((v_value).am_ty!==$get(v_p,"output")))) {
am_complain(v_p,(v_value).am_offset,"forwarded Option types must agree");
}
}
}
const v_result = am_checked(v_p,v_value,$get(v_p,"output"),"return");
am_expect(v_p,";");
return am_single(v_start,"return",$get(v_p,"output"),"",am_list(v_result),true);
}
if (((am_peek(v_p)==="const")||(am_peek(v_p)==="let"))) {
const v_keyword = am_take(v_p);
const v_nodes = am_list();
let v_more = true;
while (v_more) {
if (am_opening(v_p)) {
am_openBinding(v_p,v_keyword,v_nodes);
}
else {
am_push(v_nodes,am_binding(v_p,am_position(v_p),v_keyword));
}
v_more = am_eat(v_p,",");
}
am_expect(v_p,";");
return am_Block(v_nodes,false);
}
if (((am_assignmentAt(v_p,$dynamic("+",$get(v_p,"pos"),1))!=="")||((($check($dynamic("+",$get(v_p,"pos"),3),"Number","<")<am_len($get(v_p,"tokens")))&&($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),1),"Number","index")),"raw")==="."))&&(am_assignmentAt(v_p,$dynamic("+",$get(v_p,"pos"),3))!=="")))) {
const v_change = am_assignment(v_p,v_start);
am_expect(v_p,";");
return am_Block(am_list(v_change),false);
}
const v_value = am_expression(v_p,1);
if ((am_assignmentAt(v_p,$get(v_p,"pos"))!=="")) {
const v_last = $get($at($get(v_p,"tokens"),$check($dynamic("-",$check($get(v_p,"pos"),"Number","-"),1),"Number","index")),"raw");
if (((v_last==="]")||($check($get(v_p,"checking"),"Bool","&&")&&((v_value).am_kind==="field")))) {
return am_bufferWrite(v_p,v_start,v_value);
}
}
am_expect(v_p,";");
am_droppedOption(v_p,v_value);
return am_single(v_start,"eval",(v_value).am_ty,"",am_list(v_value),false);
}
}

function am_block(v_p){
{
am_expect(v_p,"{");
const v_count = am_len($get(v_p,"locals"));
const v_lines = am_list();
let v_done = false;
while ((!am_eat(v_p,"}"))) {
if ((am_peek(v_p)==="")) {
am_error(v_p,"expected '}'");
}
if (v_done) {
am_error(v_p,"unreachable statement");
}
const v_item = am_statement(v_p);
let v_n = 0;
while ((v_n<am_len((v_item).am_nodes))) {
am_push(v_lines,$at((v_item).am_nodes,v_n));
v_n = $int((v_n+1));
}
v_done = (v_item).am_returns;
}
while ((am_len($get(v_p,"locals"))>v_count)) {
am_pop($check($get(v_p,"locals"),"List","pop.arg1"));
}
return am_Block(v_lines,v_done);
}
}

function am_parameters(v_p,v_fields){
{
const v_params = am_list();
while ((!am_eat(v_p,")"))) {
const v_writable = ($check(v_fields,"Bool","&&")&&am_eat(v_p,"let"));
const v_id = am_name(v_p);
if ((am_find(v_params,v_id)!==false)) {
am_error(v_p,("duplicate parameter or field "+v_id));
}
am_push(v_params,am_Binding(v_id,am_annotation(v_p,":"),v_writable));
if (am_eat(v_p,"=")) {
am_defaultFor(v_p,$at(v_params,$int((am_len(v_params)-1))));
}
if ((!am_eat(v_p,","))) {
am_expect(v_p,")");
return v_params;
}
}
return v_params;
}
}

function am_declare(v_p,v_sig){
{
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
const v_typed = (!am_contains(am_list("const","fn","algorithm","test"),$get(v_sig,"kind")));
if ((((v_typed&&($get(v_sig,"name")!=="R"))&&am_primitive(am_canonical($get(v_sig,"name"))))||(am_find($get(v_p,"defs"),$get(v_sig,"name"))!==false))) {
am_error(v_p,$dynamic("+","duplicate or reserved definition ",$get(v_sig,"name")));
}
am_push($check($get(v_p,"defs"),"List","push.arg1"),v_sig);
}
}
}

function am_recordDef(v_p){
{
const v_start = am_position(v_p);
const v_shared = ($get($at($get(v_p,"tokens"),$check($dynamic("-",$check($get(v_p,"pos"),"Number","-"),1),"Number","index")),"raw")==="record");
const v_id = am_name(v_p);
am_expect(v_p,"(");
const v_fields = am_parameters(v_p,v_shared);
if (((!v_shared)&&(am_len(v_fields)===0))) {
am_error(v_p,"a struct needs a field");
}
const v_ty = am_typeId(v_p,v_id);
if (((!v_shared)&&$check($get(v_p,"checking"),"Bool","&&"))) {
am_finite(v_p,v_start,v_ty,v_ty,am_list());
}
am_expect(v_p,";");
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
const v_def = am_find($get($get(v_p,"world"),"types"),v_ty);
let v_i = 0;
while ((v_i<am_len(v_fields))) {
am_push($check($get(v_def,"members"),"List","push.arg1"),$at(v_fields,v_i));
v_i = $int((v_i+1));
}
}
am_declare(v_p,am_Signature(v_id,v_fields,v_ty,"struct",false));
return am_Fn($check($get(v_p,"path"),"String","Fn.path"),v_start,v_ty,"record",v_fields,v_ty,am_list(),am_list(),am_list(),am_list(),"");
}
}

function am_finite(v_p,v_start,v_whole,v_ty,v_seen){
{
let v_inner = v_ty;
while ((am_slice(v_inner,0,4)==="Vec:")) {
v_inner = am_slice(v_inner,4,am_len(v_inner));
}
const v_def = am_find($get($get(v_p,"world"),"types"),v_inner);
if ((((v_def===false)||($get(v_def,"kind")!=="struct"))||am_contains(v_seen,v_inner))) {
return undefined;
}
am_push($check(v_seen,"List","push.arg1"),v_inner);
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
const v_field = $at($get(v_def,"members"),v_i);
if (((am_contains(v_seen,$get(v_field,"ty"))||($get(v_field,"ty")===v_whole))||($get(v_field,"ty")===$dynamic("+","Vec:",v_whole)))) {
am_complain(v_p,v_start,(("struct "+am_typeName(v_whole))+" contains itself. Make it a record"));
}
am_finite(v_p,v_start,v_whole,$get(v_field,"ty"),v_seen);
v_i = $int((v_i+1));
}
am_pop($check(v_seen,"List","pop.arg1"));
}
}

function am_contracts(v_p,v_kind){
{
const v_predicates = am_list();
const v_wasPure = $get(v_p,"pure");
$set(v_p,"pure",true);
while (am_eat(v_p,v_kind)) {
if ($check($get(v_p,"math"),"Bool","if")) {
am_expect(v_p,":");
}
else {
am_expect(v_p,"(");
}
am_push(v_predicates,am_checked(v_p,am_expression(v_p,1),"Bool",v_kind));
if ((!$check($get(v_p,"math"),"Bool","!"))) {
am_expect(v_p,")");
}
}
$set(v_p,"pure",v_wasPure);
return v_predicates;
}
}

function am_requiredBlock(v_p,v_id,v_ty){
{
const v_body = am_block(v_p);
if ((((!(v_body).am_returns)&&(v_ty!=="Any"))&&(v_ty!=="Unit"))) {
am_error(v_p,$dynamic("+",$dynamic("+",$dynamic("+",v_id," must return "),am_typeName(v_ty))," on every path"));
}
return (v_body).am_nodes;
}
}

function am_repeatable(v_ty){
{
if (am_typedList(v_ty)) {
return am_repeatable(am_element(v_ty));
}
return ((am_integral(v_ty)||am_wideInteger(v_ty))||(v_ty==="Bool"));
}
}

function am_functionDef(v_p){
{
const v_start = am_position(v_p);
if (am_eat(v_p,"test")) {
const v_testName = am_name(v_p);
am_declare(v_p,am_Signature(v_testName,am_list(),"Unit","test",false));
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
am_skipBody(v_p);
return am_Fn($check($get(v_p,"path"),"String","Fn.path"),v_start,$check($dynamic("+",$get(v_p,"prefix"),v_testName),"String","Fn.name"),"test",am_list(),"Unit",am_list(),am_list(),am_list(),am_list(),"");
}
$set(v_p,"output","Unit");
$set(v_p,"loops",0);
$set(v_p,"math",false);
return am_Fn($check($get(v_p,"path"),"String","Fn.path"),v_start,$check($dynamic("+",$get(v_p,"prefix"),v_testName),"String","Fn.name"),"test",am_list(),"Unit",am_list(),am_list(),(am_block(v_p)).am_nodes,am_list(),"");
}
let v_op = "";
if (am_eat(v_p,"operator")) {
v_op = am_take(v_p);
}
const v_math = am_eat(v_p,"@");
const v_adaptive = ((!v_math)&&am_eat(v_p,"algorithm"));
if ((((!v_math)&&(!v_adaptive))&&(v_op===""))) {
am_expect(v_p,"function");
}
let v_id = v_op;
if ((v_op==="")) {
v_id = am_name(v_p);
}
else {
if ((am_operatorWord(v_op)==="")) {
am_error(v_p,"only + - * / and % can be given a meaning");
}
}
if (($get(v_p,"suffix")!=="")) {
am_typeParameters(v_p);
}
else {
if ((am_peek(v_p)==="<")) {
am_error(v_p,"an algorithm cannot have type parameters");
}
}
am_expect(v_p,"(");
const v_params = am_parameters(v_p,false);
if ((v_op!=="")) {
v_id = am_operatorId(v_p,v_op,v_params);
}
let v_marker = ":";
if (v_math) {
v_marker = "->";
}
const v_ty = am_functionOutput(v_p,v_marker);
if (((am_fallible(v_ty)||am_optional(v_ty))&&(((v_math||v_adaptive)||(v_id==="main"))||(v_id==="Main")))) {
if (am_optional(v_ty)) {
am_error(v_p,"Option requires an ordinary non-entry function");
}
am_error(v_p,"Result requires an ordinary non-entry function");
}
let v_callable = "fn";
if (v_adaptive) {
v_callable = "algorithm";
}
if (($get(v_p,"suffix")==="")) {
am_declare(v_p,am_Signature(v_id,v_params,v_ty,v_callable,false));
}
let v_kind = "function";
if (v_adaptive) {
v_kind = "algorithm";
if ((!am_repeatable(v_ty))) {
am_error(v_p,"algorithm must return an integer, boolean or a typed array of them");
}
}
if (((!$check($get(v_p,"checking"),"Bool","!"))&&(!v_math))) {
am_skipBody(v_p);
while ((v_adaptive&&(am_peek(v_p)==="variant"))) {
am_skipBody(v_p);
}
return am_Fn($check($get(v_p,"path"),"String","Fn.path"),v_start,$check($dynamic("+",$get(v_p,"prefix"),v_id),"String","Fn.name"),v_kind,v_params,v_ty,am_list(),am_list(),am_list(),am_list(),"");
}
let v_i = 0;
while ((v_i<am_len(v_params))) {
const v_param = $at(v_params,v_i);
if (((v_adaptive&&($get(v_param,"ty")!=="IntBuffer"))&&(!(am_repeatable($get(v_param,"ty"))&&(!am_typedList(am_element($get(v_param,"ty")))))))) {
am_error(v_p,"use an integer, boolean, an array of integers or IntBuffer for an algorithm parameter");
}
am_bind(v_p,$get(v_param,"name"),$get(v_param,"ty"),false);
v_i = $int((v_i+1));
}
$set(v_p,"output",v_ty);
$set(v_p,"loops",0);
$set(v_p,"math",v_math);
$set(v_p,"pure",v_adaptive);
const v_before = am_contracts(v_p,"requires");
if ((am_fallible(v_ty)&&(am_peek(v_p)==="ensures"))) {
am_error(v_p,"match a Result before checking its payload");
}
if ((am_peek(v_p)==="ensures")) {
am_bind(v_p,"result",v_ty,false);
}
const v_after = am_contracts(v_p,"ensures");
if ((am_len(v_after)>0)) {
am_pop($check($get(v_p,"locals"),"List","pop.arg1"));
}
let v_body = am_list();
if (v_math) {
am_expect(v_p,":=");
const v_value = am_checked(v_p,am_expression(v_p,1),v_ty,v_id);
v_body = am_list(am_Expr((v_value).am_offset,"return",v_ty,"",am_list(v_value)));
am_eat(v_p,";");
}
else {
v_body = am_requiredBlock(v_p,v_id,v_ty);
}
const v_alternatives = am_list();
while ((v_adaptive&&am_eat(v_p,"variant"))) {
const v_label = am_name(v_p);
if (((v_label==="reference")||(am_find(v_alternatives,v_label)!==false))) {
am_error(v_p,("duplicate or reserved variant "+v_label));
}
am_expect(v_p,"when");
am_expect(v_p,"(");
const v_guard = am_checked(v_p,am_expression(v_p,1),"Bool","variant guard");
am_expect(v_p,")");
am_push(v_alternatives,am_Alternative(v_label,v_guard,am_requiredBlock(v_p,v_label,v_ty)));
}
$set(v_p,"pure",false);
$set(v_p,"locals",am_list());
$set(v_p,"scratch",am_list());
let v_scan = "";
if ($check($get(v_p,"checking"),"Bool","if")) {
v_scan = am_recognizeScan(v_params,v_ty,v_body);
}
return am_Fn($check($get(v_p,"path"),"String","Fn.path"),v_start,$check($dynamic("+",$dynamic("+",$get(v_p,"prefix"),v_id),$get(v_p,"suffix")),"String","Fn.name"),v_kind,v_params,v_ty,v_before,v_after,v_body,v_alternatives,v_scan);
}
}

function am_matchesNode(v_node,v_kind,v_value){
{
return (($get(v_node,"kind")===v_kind)&&($get(v_node,"value")===v_value));
}
}

function am_recognizeScan(v_params,v_ty,v_body){
{
if ((((am_len(v_params)!==2)||($get($at(v_params,0),"ty")!=="List:Z"))||(!am_integer($get($at(v_params,1),"ty"))))) {
return "";
}
const v_indexed = ((v_ty==="Z")&&(am_len(v_body)===3));
if (((!v_indexed)&&(!((v_ty==="Bool")&&(am_len(v_body)===2))))) {
return "";
}
const v_loop = $at(v_body,$int((am_len(v_body)-2)));
const v_miss = $at(v_body,$int((am_len(v_body)-1)));
if (((($get(v_loop,"kind")!=="for")||($get(v_miss,"kind")!=="return"))||(!am_matchesNode($at($get(v_loop,"args"),0),"var",$get($at(v_params,0),"name"))))) {
return "";
}
const v_steps = $at($get(v_loop,"args"),1);
if (((am_len(v_steps)!==$int((am_len(v_body)-1)))||($get($at(v_steps,0),"kind")!=="if"))) {
return "";
}
const v_condition = $get($at(v_steps,0),"args");
const v_equal = $at(v_condition,0);
if ((((!am_matchesNode(v_equal,"binary","=="))||(!am_matchesNode($at($get(v_equal,"args"),0),"var",$get(v_loop,"value"))))||(!am_matchesNode($at($get(v_equal,"args"),1),"var",$get($at(v_params,1),"name"))))) {
return "";
}
if ((((am_len($at(v_condition,2))!==0)||(am_len($at(v_condition,1))!==1))||($get($at($at(v_condition,1),0),"kind")!=="return"))) {
return "";
}
const v_hit = $at($get($at($at(v_condition,1),0),"args"),0);
if ((!v_indexed)) {
if ((am_matchesNode(v_hit,"literal","true")&&am_matchesNode($at($get(v_miss,"args"),0),"literal","false"))) {
return "contains";
}
return "";
}
const v_counter = $at(v_body,0);
if (((((($get(v_counter,"kind")!=="let")||($get(v_counter,"ty")!=="Z"))||(!am_matchesNode($at($get(v_counter,"args"),0),"literal","0")))||(!am_matchesNode(v_hit,"var",$get(v_counter,"value"))))||(!am_matchesNode($at(v_steps,1),"assign",$get(v_counter,"value"))))) {
return "";
}
const v_add = $at($get($at(v_steps,1),"args"),0);
if ((((!am_matchesNode(v_add,"binary","+"))||(!am_matchesNode($at($get(v_add,"args"),0),"var",$get(v_counter,"value"))))||(!am_matchesNode($at($get(v_add,"args"),1),"literal","1")))) {
return "";
}
if (((!am_matchesNode($at($get(v_miss,"args"),0),"unary","-"))||(!am_matchesNode($at($get($at($get(v_miss,"args"),0),"args"),0),"literal","1")))) {
return "";
}
return "firstIndex";
}
}

class $type_LoopSlot extends $Record {constructor(v_id,v_kind,v_uses,v_register,v_place){super();this.am_id=v_id;this.am_kind=v_kind;this.am_uses=v_uses;this.am_register=v_register;this.am_place=v_place;}}
$define($type_LoopSlot,"LoopSlot",{am_uses:"Z",am_register:"Z",am_place:"Z"});
function am_LoopSlot(v_id,v_kind,v_uses,v_register,v_place){return new $type_LoopSlot(v_id,v_kind,v_uses,v_register,v_place);}

class $type_IntegerLoop extends $Record {constructor(v_names,v_slots,v_locals,v_writes,v_views,v_places,v_appends,v_builds,v_fields,v_cells,v_cold,v_inlines,v_units,v_natives,v_refused,v_wide,v_output,v_replay,v_weight,v_calls,v_depth,v_words,v_failed,v_exit,v_signs,v_mutates,v_building,v_nodes,v_reason,v_coldReason,v_exits){super();this.am_names=v_names;this.am_slots=v_slots;this.am_locals=v_locals;this.am_writes=v_writes;this.am_views=v_views;this.am_places=v_places;this.am_appends=v_appends;this.am_builds=v_builds;this.am_fields=v_fields;this.am_cells=v_cells;this.am_cold=v_cold;this.am_inlines=v_inlines;this.am_units=v_units;this.am_natives=v_natives;this.am_refused=v_refused;this.am_wide=v_wide;this.am_output=v_output;this.am_replay=v_replay;this.am_weight=v_weight;this.am_calls=v_calls;this.am_depth=v_depth;this.am_words=v_words;this.am_failed=v_failed;this.am_exit=v_exit;this.am_signs=v_signs;this.am_mutates=v_mutates;this.am_building=v_building;this.am_nodes=v_nodes;this.am_reason=v_reason;this.am_coldReason=v_coldReason;this.am_exits=v_exits;}}
$define($type_IntegerLoop,"IntegerLoop",{am_replay:"Bool",am_weight:"Z",am_calls:"Bool",am_depth:"Z",am_words:"Z",am_failed:"String",am_exit:"String",am_mutates:"Bool",am_building:"Bool",am_nodes:"Z",am_reason:"String",am_coldReason:"String"});
function am_IntegerLoop(v_names,v_slots,v_locals,v_writes,v_views,v_places,v_appends,v_builds,v_fields,v_cells,v_cold,v_inlines,v_units,v_natives,v_refused,v_wide,v_output,v_replay,v_weight,v_calls,v_depth,v_words,v_failed,v_exit,v_signs,v_mutates,v_building,v_nodes,v_reason,v_coldReason,v_exits){return new $type_IntegerLoop(v_names,v_slots,v_locals,v_writes,v_views,v_places,v_appends,v_builds,v_fields,v_cells,v_cold,v_inlines,v_units,v_natives,v_refused,v_wide,v_output,v_replay,v_weight,v_calls,v_depth,v_words,v_failed,v_exit,v_signs,v_mutates,v_building,v_nodes,v_reason,v_coldReason,v_exits);}

function am_innerBlocks(v_line){
{
if ((($get(v_line,"kind")==="if")||($get(v_line,"kind")==="while"))) {
return am_list($at($get(v_line,"args"),1),$at($get(v_line,"args"),2));
}
if (($get(v_line,"kind")==="for")) {
return am_list($at($get(v_line,"args"),1));
}
if (($get(v_line,"kind")==="scope")) {
return am_list($at($get(v_line,"args"),0));
}
return am_list();
}
}

function am_newPlan(v_natives,v_refused,v_wide,v_output){
{
return am_IntegerLoop(am_list(),am_list(),am_list(),am_list(),am_list(),am_list(),am_list(),am_list(),am_list(),am_list(),am_list(),am_list(),am_list(),$check(v_natives,"List","IntegerLoop.natives"),$check(v_refused,"List","IntegerLoop.refused"),$check(v_wide,"Bool","IntegerLoop.wide"),$check(v_output,"String","IntegerLoop.output"),false,1,false,0,0,"","",am_list(),false,false,0,"","",am_list());
}
}

function am_newIntegerLoop(){
{
return am_newPlan(am_list(),am_list(),false,"");
}
}

function am_loopReject(v_plan,v_reason){
{
if (($get(v_plan,"reason")==="")) {
$set(v_plan,"reason",v_reason);
}
return false;
}
}

function am_loopTyped(v_ty){
{
const v_shown = am_loopType(v_ty);
if (am_contains(am_list("a","e","i","o","A","E","I","O"),$index(v_shown,0))) {
return ("an "+v_shown);
}
return ("a "+v_shown);
}
}

function am_loopType(v_ty){
{
if ((v_ty==="Z")) {
return "int";
}
if ((v_ty==="N")) {
return "uint";
}
if ((v_ty==="Bool")) {
return "boolean";
}
if ((v_ty==="String")) {
return "string";
}
if (((v_ty==="Number")||(v_ty==="R"))) {
return "number";
}
if ((v_ty==="NumBuffer")) {
return "List<number>";
}
if ((v_ty==="Vec")) {
return "List";
}
if (am_typedList(v_ty)) {
return (("Array<"+am_loopType(am_element(v_ty)))+">");
}
return am_shownName(v_ty);
}
}

function am_loopCallee(v_e){
{
return am_shownName($get(v_e,"value"));
}
}

function am_loopDivides(v_e){
{
if (($get(v_e,"kind")==="binary")) {
return ((($get(v_e,"value")==="/")||am_loopDivides($at($get(v_e,"args"),0)))||am_loopDivides($at($get(v_e,"args"),1)));
}
if ((($get(v_e,"kind")==="unary")||($get(v_e,"kind")==="check"))) {
return am_loopDivides($at($get(v_e,"args"),0));
}
return false;
}
}

function am_loopStatementName(v_kind){
{
if ((v_kind==="while")) {
return "a nested while loop";
}
if ((v_kind==="for")) {
return "a nested for loop";
}
if ((v_kind==="return")) {
return "a return statement";
}
if ((v_kind==="set")) {
return "a record field write";
}
return $check($dynamic("+",$dynamic("+","a ",v_kind)," statement"),"String","return");
}
}

function am_loopAssign(v_plan,v_line){
{
const v_kind = am_loopKind(v_plan,$get(v_line,"ty"));
if ((v_kind==="")) {
return am_loopReject(v_plan,$dynamic("+",(("stores "+am_loopTyped($get(v_line,"ty")))+" in "),$get(v_line,"value")));
}
if (((v_kind==="unit")&&am_loopBuilds(v_plan,v_line))) {
return am_loopBuild(v_plan,v_line);
}
const v_value = $at($get(v_line,"args"),0);
if (((v_kind==="unit")&&(!am_loopIsUnit(v_plan,v_value)))) {
return am_loopReject(v_plan,$dynamic("+","stores a string in ",$get(v_line,"value")));
}
if (am_loopWriter(v_plan,v_value)) {
if ((!am_loopArguments(v_plan,v_value,am_find($get(v_plan,"natives"),$get(v_value,"value"))))) {
return false;
}
}
else {
if ((!am_loopScalar(v_plan,v_value,v_kind))) {
return false;
}
}
const v_id = $get(v_line,"value");
if (am_loopViews(v_plan,v_id)) {
return am_loopReject(v_plan,$dynamic("+",$dynamic("+","stores a string in ",v_id)," while reading it"));
}
if ((!am_loopName(v_plan,v_id,v_kind))) {
return false;
}
if (($get(v_line,"kind")!=="assign")) {
am_push($check($get(v_plan,"locals"),"List","push.arg1"),v_id);
}
if (((!am_contains($get(v_plan,"locals"),v_id))&&(!am_contains($get(v_plan,"writes"),v_id)))) {
am_push($check($get(v_plan,"writes"),"List","push.arg1"),v_id);
}
return true;
}
}

function am_loopNested(v_plan,v_condition,v_body,v_steps){
{
const v_outer = $get(v_plan,"weight");
if (($check(v_outer,"Number","<")<4096)) {
$set(v_plan,"weight",$dynamic("*",$check(v_outer,"Number","*"),8));
}
const v_ok = ((am_loopCondition(v_plan,v_condition)&&am_loopStatements(v_plan,v_body,false))&&am_loopStatements(v_plan,v_steps,false));
$set(v_plan,"weight",v_outer);
return v_ok;
}
}

function am_loopStatement(v_plan,v_line){
{
if (($get(v_line,"kind")==="if")) {
return ((am_loopCondition(v_plan,$at($get(v_line,"args"),0))&&am_loopStatements(v_plan,$at($get(v_line,"args"),1),true))&&am_loopStatements(v_plan,$at($get(v_line,"args"),2),true));
}
if (($get(v_line,"kind")==="while")) {
return am_loopNested(v_plan,$at($get(v_line,"args"),0),$at($get(v_line,"args"),1),$at($get(v_line,"args"),2));
}
if (($get(v_line,"kind")==="scope")) {
return am_loopStatements(v_plan,$at($get(v_line,"args"),0),false);
}
if ((($get(v_line,"kind")==="break")||($get(v_line,"kind")==="continue"))) {
return true;
}
if (($get(v_line,"kind")==="eval")) {
return am_loopStore(v_plan,$at($get(v_line,"args"),0));
}
if (($get(v_line,"kind")==="set")) {
return am_loopStore(v_plan,v_line);
}
if (((($get(v_line,"kind")==="let")||($get(v_line,"kind")==="const"))||($get(v_line,"kind")==="assign"))) {
return am_loopAssign(v_plan,v_line);
}
if ((($get(v_plan,"output")!=="")&&($get(v_line,"kind")==="return"))) {
if (($get(v_plan,"output")==="Unit")) {
return true;
}
let v_i = $int((am_len($get(v_line,"args"))-1));
while ((v_i>0)) {
const v_ty = $get($at($get(v_line,"args"),v_i),"ty");
if (((!am_numeric(v_ty))&&(v_ty!=="Bool"))) {
return am_loopReject(v_plan,("returns "+am_loopTyped(v_ty)));
}
if ((!am_loopScalar(v_plan,$at($get(v_line,"args"),v_i),am_loopKind(v_plan,v_ty)))) {
return false;
}
v_i = $int((v_i-1));
}
if (am_loopWriter(v_plan,$at($get(v_line,"args"),0))) {
return am_loopArguments(v_plan,$at($get(v_line,"args"),0),am_find($get(v_plan,"natives"),$get($at($get(v_line,"args"),0),"value")));
}
return am_loopScalar(v_plan,$at($get(v_line,"args"),0),am_loopKind(v_plan,$get(v_plan,"output")));
}
if (((($check($get(v_plan,"replay"),"Bool","&&")&&($get(v_line,"kind")==="for"))&&am_forLoopEligible(v_line))&&am_loopNamed($at($get(v_line,"args"),0)))) {
const v_index = am_forLoopIndex(v_line);
const v_shape = am_forLoopShape(v_line,$at($get(v_line,"args"),0),v_index);
if ((!am_loopName(v_plan,v_index,"int"))) {
return false;
}
am_push($check($get(v_plan,"locals"),"List","push.arg1"),v_index);
return am_loopNested(v_plan,$at(v_shape,0),$at(v_shape,1),$at(v_shape,2));
}
return am_loopReject(v_plan,("contains "+am_loopStatementName($get(v_line,"kind"))));
}
}

function am_loopStatements(v_plan,v_body,v_branch){
{
let v_i = 0;
while ((v_i<am_len(v_body))) {
const v_sizes = am_loopSizes(v_plan);
if ((!am_loopStatement(v_plan,$at(v_body,v_i)))) {
if (((!$check($get(v_plan,"wide"),"Bool","!"))||(!$check(v_branch,"Bool","!")))) {
return false;
}
if (((($get(v_plan,"output")!=="")&&(!$check($get(v_plan,"replay"),"Bool","!")))&&(!am_loopFails($at(v_body,v_i))))) {
return false;
}
if (($get(v_plan,"coldReason")==="")) {
$set(v_plan,"coldReason",$get(v_plan,"reason"));
}
$set(v_plan,"reason","");
am_loopRewind(v_plan,v_sizes);
am_push($check($get(v_plan,"cold"),"List","push.arg1"),$at(v_body,v_i));
return true;
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_loopFails(v_line){
{
return (($get(v_line,"kind")==="eval")&&am_loopCalls($at($get(v_line,"args"),0),"fail"));
}
}

function am_loopLists(v_plan){
{
return am_list($get(v_plan,"names"),$get(v_plan,"slots"),$get(v_plan,"locals"),$get(v_plan,"writes"),$get(v_plan,"views"),$get(v_plan,"appends"),$get(v_plan,"builds"),$get(v_plan,"fields"),$get(v_plan,"cells"));
}
}

function am_loopSizes(v_plan){
{
const v_sizes = am_list($get(v_plan,"weight"));
const v_parts = am_loopLists(v_plan);
let v_i = 0;
while ((v_i<am_len(v_parts))) {
am_push(v_sizes,am_len($at(v_parts,v_i)));
v_i = $int((v_i+1));
}
return v_sizes;
}
}

function am_loopRewind(v_plan,v_sizes){
{
const v_parts = am_loopLists(v_plan);
let v_i = 0;
while ((v_i<am_len(v_parts))) {
while ((am_len($at(v_parts,v_i))>$check($at(v_sizes,$int((v_i+1))),"Number",">"))) {
am_pop($check($at(v_parts,v_i),"List","pop.arg1"));
}
v_i = $int((v_i+1));
}
$set(v_plan,"weight",$at(v_sizes,0));
}
}

function am_loopMutates(v_plan,v_body){
{
let v_i = 0;
while ((v_i<am_len(v_body))) {
const v_line = $at(v_body,v_i);
if (($get(v_line,"kind")==="set")) {
return true;
}
const v_inner = am_innerBlocks(v_line);
let v_k = 0;
while ((v_k<am_len(v_inner))) {
if (am_loopMutates(v_plan,$at(v_inner,v_k))) {
return true;
}
v_k = $int((v_k+1));
}
if ((($get(v_line,"kind")==="eval")&&($get($at($get(v_line,"args"),0),"kind")==="call"))) {
const v_target = am_find($get(v_plan,"natives"),$get($at($get(v_line,"args"),0),"value"));
if (((v_target!==false)&&am_loopMutates(v_plan,$get($get(v_target,"fn"),"body")))) {
return true;
}
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_integerLoop(v_plan,v_condition,v_body,v_steps){
{
if ($check($get(v_plan,"wide"),"Bool","if")) {
am_loopFindText(v_plan,v_body);
$set(v_plan,"mutates",am_loopMutates(v_plan,v_body));
}
if ((((!am_loopCondition(v_plan,v_condition))||(!am_loopStatements(v_plan,v_body,false)))||(!am_loopStatements(v_plan,v_steps,false)))) {
return false;
}
if ((((am_len($get(v_plan,"writes"))===0)&&(!$check($get(v_plan,"mutates"),"Bool","!")))&&(!$check($get(v_plan,"building"),"Bool","!")))) {
return am_loopReject(v_plan,"does not update an integer variable declared outside the loop");
}
return true;
}
}

function am_forLoopData(v_item,v_data){
{
return am_Expr($check($get(v_item,"offset"),"N","Expr.offset"),"var",$check($get($at($get(v_item,"args"),0),"ty"),"String","Expr.ty"),$check(v_data,"String","Expr.value"),am_list());
}
}

function am_forLoopIndex(v_item){
{
return ("$for"+am_text($get(v_item,"offset")));
}
}

function am_forLoopShape(v_item,v_xs,v_index){
{
const v_here = $get(v_item,"offset");
const v_cursor = am_Expr($check(v_here,"N","Expr.offset"),"var","Z",$check(v_index,"String","Expr.value"),am_list());
const v_size = am_Expr($check(v_here,"N","Expr.offset"),"call","N","len",am_list(v_xs));
const v_condition = am_Expr($check(v_here,"N","Expr.offset"),"binary","Bool","<",am_list(v_cursor,v_size));
let v_mode = "";
if (($get(v_xs,"ty")==="String")) {
v_mode = "codePoint";
}
const v_readItem = am_Expr($check(v_here,"N","Expr.offset"),"at",$check($get(v_item,"ty"),"String","Expr.ty"),v_mode,am_list(v_xs,v_cursor));
const v_body = am_list(am_Expr($check(v_here,"N","Expr.offset"),"const",$check($get(v_item,"ty"),"String","Expr.ty"),$check($get(v_item,"value"),"String","Expr.value"),am_list(v_readItem)));
let v_i = 0;
while ((v_i<am_len($at($get(v_item,"args"),1)))) {
am_push(v_body,$at($at($get(v_item,"args"),1),v_i));
v_i = $int((v_i+1));
}
const v_one = am_Expr($check(v_here,"N","Expr.offset"),"literal","Z","1",am_list());
const v_next = am_Expr($check(v_here,"N","Expr.offset"),"binary","Z","+",am_list(v_cursor,v_one));
return am_list(v_condition,v_body,am_list(am_Expr($check(v_here,"N","Expr.offset"),"assign","Z",$check(v_index,"String","Expr.value"),am_list(v_next))));
}
}

function am_forLoopEligible(v_item){
{
return ((am_typedList($get($at($get(v_item,"args"),0),"ty"))&&am_integral($get(v_item,"ty")))||(($get($at($get(v_item,"args"),0),"ty")==="String")&&($get(v_item,"ty")==="String")));
}
}

function am_loopInteger(v_plan,v_ty){
{
return (am_integer(v_ty)||($check($get(v_plan,"wide"),"Bool","&&")&&am_boundedInteger(v_ty)));
}
}

function am_loopKind(v_plan,v_ty){
{
if (am_loopInteger(v_plan,v_ty)) {
return "int";
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&(((v_ty==="R")||(v_ty==="Number"))||(v_ty==="f32")))) {
return "real";
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&(v_ty==="Bool"))) {
return "flag";
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&(v_ty==="String"))) {
return "unit";
}
return "";
}
}

function am_loopScalar(v_plan,v_e,v_kind){
{
if ((v_kind==="int")) {
return am_loopOperand(v_plan,v_e);
}
if ((v_kind==="real")) {
return am_loopReal(v_plan,v_e);
}
if ((v_kind==="unit")) {
return am_loopUnit(v_plan,v_e);
}
return am_loopCondition(v_plan,v_e);
}
}

function am_loopName(v_plan,v_id,v_kind){
{
let v_i = 0;
while (((v_i<am_len($get(v_plan,"names")))&&($at($get(v_plan,"names"),v_i)!==v_id))) {
v_i = $int((v_i+1));
}
if ((v_i===am_len($get(v_plan,"names")))) {
am_push($check($get(v_plan,"names"),"List","push.arg1"),v_id);
am_push($check($get(v_plan,"slots"),"List","push.arg1"),am_LoopSlot($check(v_id,"String","LoopSlot.id"),$check(v_kind,"String","LoopSlot.kind"),0,(-1),0));
if ((!am_loopFits(v_plan))) {
return am_loopReject(v_plan,"uses too many variables and lists");
}
}
const v_slot = $at($get(v_plan,"slots"),v_i);
if (($get(v_slot,"kind")!==v_kind)) {
return am_loopReject(v_plan,$dynamic("+",$dynamic("+","uses ",v_id)," with two different types"));
}
$set(v_slot,"uses",$dynamic("+",$get(v_slot,"uses"),$get(v_plan,"weight")));
return true;
}
}

function am_loopFits(v_plan){
{
const v_words = $int((am_len($get(v_plan,"names"))+$int((3*am_len($get(v_plan,"views"))))));
if (($get(v_plan,"output")!=="")) {
return (v_words<=75);
}
return (v_words<=400);
}
}

function am_loopCount(v_plan){
{
$set(v_plan,"nodes",$dynamic("+",$get(v_plan,"nodes"),1));
if (($check($get(v_plan,"nodes"),"Number",">")>4096)) {
return am_loopReject(v_plan,"has more than 4096 operations in its expressions");
}
return true;
}
}

function am_wordLiteral(v_e){
{
return ((($get(v_e,"kind")==="literal")&&am_integer($get(v_e,"ty")))&&((am_len($get(v_e,"value"))<10)||((am_len($get(v_e,"value"))===10)&&($check($get(v_e,"value"),"String","<=")<="4294967295"))));
}
}

function am_loopNamed(v_e){
{
return (($get(v_e,"kind")==="var")||(($get(v_e,"kind")==="field")&&($get($at($get(v_e,"args"),0),"kind")==="var")));
}
}

function am_loopOwner(v_e){
{
if (($get(v_e,"kind")==="field")) {
return $check($dynamic("+",$dynamic("+",$get($at($get(v_e,"args"),0),"value"),"."),$get(v_e,"value")),"String","return");
}
return $check($get(v_e,"value"),"String","return");
}
}

function am_loopRead(v_plan,v_e,v_kind){
{
if (am_loopCell(v_plan,v_e)) {
const v_id = ("&"+am_loopOwner(v_e));
if ((!am_contains($get(v_plan,"names"),v_id))) {
am_push($check($get(v_plan,"cells"),"List","push.arg1"),v_e);
}
return am_loopName(v_plan,v_id,"cell");
}
if ((($get(v_e,"kind")==="field")&&(!am_contains($get(v_plan,"names"),am_loopOwner(v_e))))) {
if (($get(v_plan,"output")!=="")) {
return am_loopReject(v_plan,("reads the field "+am_loopOwner(v_e)));
}
am_push($check($get(v_plan,"fields"),"List","push.arg1"),v_e);
}
return am_loopName(v_plan,am_loopOwner(v_e),v_kind);
}
}

function am_loopCell(v_plan,v_e){
{
return ($check($get(v_plan,"mutates"),"Bool","&&")&&($get(v_e,"kind")==="field"));
}
}

function am_loopTarget(v_e){
{
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"field",$check($get(v_e,"ty"),"String","Expr.ty"),$check($at($get(v_e,"args"),0),"String","Expr.value"),am_list(am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"var","Any",$check($get(v_e,"value"),"String","Expr.value"),am_list())));
}
}

function am_loopViewed(v_ty){
{
return (am_contains(am_list("IntBuffer","NumBuffer","String","Bytes"),v_ty)||(am_typedList(v_ty)&&am_integral(am_element(v_ty))));
}
}

function am_loopBytes(v_plan,v_e,v_id){
{
if ((!am_matchesNode(v_e,"host",v_id))) {
return false;
}
return ((($get($at($get(v_e,"args"),1),"ty")==="N")&&($get($at($get(v_e,"args"),2),"kind")==="literal"))&&am_contains(am_list("1","2","4","8","17","18","20","24"),$get($at($get(v_e,"args"),2),"value")));
}
}

function am_loopWords(v_ty){
{
return ((v_ty==="IntBuffer")||(v_ty==="NumBuffer"));
}
}

function am_loopViews(v_plan,v_id){
{
let v_i = 0;
while ((v_i<am_len($get(v_plan,"views")))) {
if ((am_loopOwner($at($get(v_plan,"views"),v_i))===v_id)) {
return true;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_loopView(v_plan,v_owner){
{
if (($get(v_owner,"kind")==="call")) {
return am_loopRefuse(v_plan,v_owner);
}
if ((!am_loopNamed(v_owner))) {
return am_loopReject(v_plan,"indexes an expression instead of a named buffer or list");
}
if (((!am_loopViewed($get(v_owner,"ty")))||((!$check($get(v_plan,"wide"),"Bool","!"))&&(($get(v_owner,"ty")==="String")||(am_typedList($get(v_owner,"ty"))&&am_boundedInteger(am_element($get(v_owner,"ty")))))))) {
return am_loopReject(v_plan,(((("indexes "+am_loopOwner(v_owner))+", ")+am_loopTyped($get(v_owner,"ty")))+" rather than a List of numbers, an integer array or Bytes"));
}
if (am_contains($get(v_plan,"names"),am_loopOwner(v_owner))) {
return am_loopReject(v_plan,(("stores a string in "+am_loopOwner(v_owner))+" while reading it"));
}
let v_i = 0;
while ((v_i<am_len($get(v_plan,"views")))) {
if ((am_loopOwner($at($get(v_plan,"views"),v_i))===am_loopOwner(v_owner))) {
if (($get($at($get(v_plan,"views"),v_i),"ty")===$get(v_owner,"ty"))) {
return true;
}
return am_loopReject(v_plan,(("uses "+am_loopOwner(v_owner))+" with two different types"));
}
v_i = $int((v_i+1));
}
if (($get(v_plan,"output")!=="")) {
return am_loopReject(v_plan,(("reads "+am_loopOwner(v_owner))+", which is not a parameter"));
}
am_push($check($get(v_plan,"views"),"List","push.arg1"),v_owner);
if (am_loopFits(v_plan)) {
return true;
}
return am_loopReject(v_plan,"uses too many variables and lists");
}
}

function am_loopResize(v_plan,v_owner){
{
if ((($get(v_plan,"output")!=="")||(!am_loopNamed(v_owner)))) {
return am_loopReject(v_plan,"changes the length of a list it cannot follow");
}
if ((!am_loopView(v_plan,v_owner))) {
return false;
}
let v_i = 0;
while ((v_i<am_len($get(v_plan,"appends")))) {
if ((am_loopOwner($at($get(v_plan,"appends"),v_i))===am_loopOwner(v_owner))) {
return true;
}
v_i = $int((v_i+1));
}
am_push($check($get(v_plan,"appends"),"List","push.arg1"),v_owner);
return true;
}
}

function am_loopAppends(v_e){
{
return ((am_loopCalls(v_e,"std$Arrays$appendInt")||am_matchesNode(v_e,"host","appendInt"))||am_matchesNode(v_e,"host","appendNum"));
}
}

function am_loopCalls(v_e,v_id){
{
return am_matchesNode(v_e,"call",v_id);
}
}

function am_loopWhole(v_plan,v_e){
{
if (am_loopInteger(v_plan,$get(v_e,"ty"))) {
return true;
}
if (($get(v_e,"kind")==="check")) {
return (($get(v_e,"ty")==="Number")&&am_loopWhole(v_plan,$at($get(v_e,"args"),0)));
}
if ((am_loopCalls(v_e,"abs")||($check($get(v_plan,"wide"),"Bool","&&")&&am_loopCalls(v_e,"floor")))) {
return am_loopWhole(v_plan,$at($get(v_e,"args"),0));
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&(am_loopCalls(v_e,"min")||am_loopCalls(v_e,"max")))) {
return (am_loopWhole(v_plan,$at($get(v_e,"args"),0))&&am_loopWhole(v_plan,$at($get(v_e,"args"),1)));
}
return false;
}
}

function am_loopRefuse(v_plan,v_e){
{
if ((($get(v_e,"kind")==="call")||($get(v_e,"kind")==="host"))) {
const v_known = am_find($get(v_plan,"refused"),$get(v_e,"value"));
if ((v_known!==false)) {
return am_loopReject(v_plan,$dynamic("+",(("calls "+am_loopCallee(v_e))+", which "),$get(v_known,"reason")));
}
return am_loopReject(v_plan,("calls "+am_loopCallee(v_e)));
}
if (((!am_numeric($get(v_e,"ty")))||(!$check($get(v_plan,"wide"),"Bool","!")))) {
if (((!$check($get(v_plan,"wide"),"Bool","!"))&&am_loopDivides(v_e))) {
return am_loopReject(v_plan,"divides with /, which produces a number rather than an integer");
}
if ((!am_loopInteger(v_plan,$get(v_e,"ty")))) {
return am_loopReject(v_plan,(("uses "+am_loopTyped($get(v_e,"ty")))+" value"));
}
}
if ((($get(v_e,"kind")==="binary")||($get(v_e,"kind")==="unary"))) {
return am_loopReject(v_plan,$dynamic("+",$dynamic("+",$dynamic("+","uses the ",$get(v_e,"value"))," operator on "),am_loopPlural($get(v_e,"ty"))));
}
return am_loopReject(v_plan,$dynamic("+",$dynamic("+","uses a ",$get(v_e,"kind"))," expression"));
}
}

function am_loopPlural(v_ty){
{
if (am_integral(v_ty)) {
return "integers";
}
return "numbers";
}
}

function am_loopQuotient(v_plan,v_e){
{
return ((((($get(v_e,"kind")==="check")&&am_loopInteger(v_plan,$get(v_e,"ty")))&&am_matchesNode($at($get(v_e,"args"),0),"binary","/"))&&am_loopWhole(v_plan,$at($get($at($get(v_e,"args"),0),"args"),0)))&&am_loopWhole(v_plan,$at($get($at($get(v_e,"args"),0),"args"),1)));
}
}

function am_loopOperand(v_plan,v_e){
{
if ((!am_loopCount(v_plan))) {
return false;
}
if (am_loopQuotient(v_plan,v_e)) {
return (am_loopOperand(v_plan,$at($get($at($get(v_e,"args"),0),"args"),0))&&am_loopOperand(v_plan,$at($get($at($get(v_e,"args"),0),"args"),1)));
}
if ((($get(v_e,"kind")==="check")&&(am_loopInteger(v_plan,$get(v_e,"ty"))||($get(v_e,"ty")==="Number")))) {
if ((($check($get(v_plan,"wide"),"Bool","&&")&&(!am_loopWhole(v_plan,$at($get(v_e,"args"),0))))&&am_numeric($get($at($get(v_e,"args"),0),"ty")))) {
return am_loopReal(v_plan,$at($get(v_e,"args"),0));
}
return am_loopOperand(v_plan,$at($get(v_e,"args"),0));
}
if ((am_loopCalls(v_e,"abs")&&(am_len($get(v_e,"args"))===1))) {
return am_loopOperand(v_plan,$at($get(v_e,"args"),0));
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&am_loopWhole(v_plan,v_e))) {
if ((am_loopCalls(v_e,"floor")||am_loopCalls(v_e,"half"))) {
return am_loopOperand(v_plan,$at($get(v_e,"args"),0));
}
if ((am_loopCalls(v_e,"min")||am_loopCalls(v_e,"max"))) {
return (am_loopOperand(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)));
}
}
if ((!am_loopInteger(v_plan,$get(v_e,"ty")))) {
return am_loopRefuse(v_plan,v_e);
}
if (am_loopCalls(v_e,"len")) {
return am_loopView(v_plan,$at($get(v_e,"args"),0));
}
if (((($get(v_e,"kind")==="at")||am_matchesNode(v_e,"host","intAt"))||($check($get(v_plan,"wide"),"Bool","&&")&&am_matchesNode(v_e,"host","codeUnit")))) {
return (am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)));
}
if (am_loopBytes(v_plan,v_e,"load")) {
return (am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)));
}
if (am_loopNamed(v_e)) {
return am_loopRead(v_plan,v_e,"int");
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&($get(v_e,"kind")==="slot"))) {
return true;
}
if (($get(v_e,"kind")==="literal")) {
if (($check($get(v_plan,"wide"),"Bool","||")||am_wordLiteral(v_e))) {
return true;
}
return am_loopReject(v_plan,$dynamic("+",$dynamic("+","uses the literal ",$get(v_e,"value")),", which is larger than 4294967295"));
}
if (($get(v_e,"kind")==="unary")) {
return am_loopOperand(v_plan,$at($get(v_e,"args"),0));
}
if (($get(v_e,"kind")==="cases")) {
return am_loopChoice(v_plan,v_e,"int");
}
if ((($get(v_e,"kind")==="binary")&&(am_bitwise($get(v_e,"value"))||am_contains(am_list("+","-","*","%"),$get(v_e,"value"))))) {
return (am_loopOperand(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)));
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&($get(v_e,"kind")==="letIn"))) {
return am_loopLet(v_plan,v_e,"int");
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&($get(v_e,"kind")==="call"))) {
return am_loopCall(v_plan,v_e,"int");
}
return am_loopRefuse(v_plan,v_e);
}
}

function am_loopChoice(v_plan,v_e,v_kind){
{
let v_i = 0;
while (($int((v_i+1))<am_len($get(v_e,"args")))) {
if (((!am_loopCondition(v_plan,$at($get(v_e,"args"),v_i)))||(!am_loopScalar(v_plan,$at($get(v_e,"args"),$int((v_i+1))),v_kind)))) {
return false;
}
v_i = $int((v_i+2));
}
return am_loopScalar(v_plan,$at($get(v_e,"args"),v_i),v_kind);
}
}

function am_loopReal(v_plan,v_e){
{
if (am_loopWhole(v_plan,v_e)) {
return am_loopOperand(v_plan,v_e);
}
if ((!am_loopCount(v_plan))) {
return false;
}
if (((($get(v_e,"ty")!=="R")&&($get(v_e,"ty")!=="Number"))&&($get(v_e,"ty")!=="f32"))) {
return am_loopRefuse(v_plan,v_e);
}
if (($get(v_e,"kind")==="check")) {
return am_loopReal(v_plan,$at($get(v_e,"args"),0));
}
if (am_loopNamed(v_e)) {
return am_loopRead(v_plan,v_e,"real");
}
if (($get(v_e,"kind")==="slot")) {
return true;
}
if ((am_matchesNode(v_e,"host","numAt")||am_loopBytes(v_plan,v_e,"loadReal"))) {
return (am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)));
}
if ((($get(v_e,"kind")==="literal")||($get(v_e,"kind")==="constant"))) {
return true;
}
if (($get(v_e,"kind")==="cases")) {
return am_loopChoice(v_plan,v_e,"real");
}
if (($get(v_e,"kind")==="unary")) {
return am_loopReal(v_plan,$at($get(v_e,"args"),0));
}
if ((($get(v_e,"kind")==="binary")&&am_contains(am_list("+","-","*","/","%"),$get(v_e,"value")))) {
return (am_loopReal(v_plan,$at($get(v_e,"args"),0))&&am_loopReal(v_plan,$at($get(v_e,"args"),1)));
}
if (((am_loopCalls(v_e,"abs")||am_loopCalls(v_e,"sqrt"))||am_loopCalls(v_e,"floor"))) {
return am_loopReal(v_plan,$at($get(v_e,"args"),0));
}
if ((am_loopCalls(v_e,"min")||am_loopCalls(v_e,"max"))) {
return (am_loopReal(v_plan,$at($get(v_e,"args"),0))&&am_loopReal(v_plan,$at($get(v_e,"args"),1)));
}
if (($get(v_e,"kind")==="letIn")) {
return am_loopLet(v_plan,v_e,"real");
}
if (($get(v_e,"kind")==="call")) {
return am_loopCall(v_plan,v_e,"real");
}
return am_loopRefuse(v_plan,v_e);
}
}

function am_loopCondition(v_plan,v_condition){
{
const v_op = $get(v_condition,"value");
if ((($get(v_condition,"kind")==="binary")&&((v_op==="&&")||(v_op==="||")))) {
return (am_loopCondition(v_plan,$at($get(v_condition,"args"),0))&&am_loopCondition(v_plan,$at($get(v_condition,"args"),1)));
}
if ((($get(v_condition,"kind")==="unary")&&(v_op==="!"))) {
return am_loopCondition(v_plan,$at($get(v_condition,"args"),0));
}
if ((($get(v_condition,"kind")==="binary")&&am_contains(am_list("<","<=",">",">=","==","!="),v_op))) {
const v_a = $at($get(v_condition,"args"),0);
const v_b = $at($get(v_condition,"args"),1);
if ($check($get(v_plan,"wide"),"Bool","if")) {
if ((($get(v_a,"ty")==="String")&&($get(v_b,"ty")==="String"))) {
return am_loopCompareText(v_plan,v_a,v_b,v_op);
}
if ((($get(v_a,"ty")==="Bool")&&($get(v_b,"ty")==="Bool"))) {
return (am_loopCondition(v_plan,v_a)&&am_loopCondition(v_plan,v_b));
}
if (((!am_loopWhole(v_plan,v_a))||(!am_loopWhole(v_plan,v_b)))) {
return (am_loopReal(v_plan,v_a)&&am_loopReal(v_plan,v_b));
}
}
return (am_loopOperand(v_plan,v_a)&&am_loopOperand(v_plan,v_b));
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&($get(v_condition,"ty")==="Bool"))) {
if ((($get(v_condition,"kind")==="literal")||($get(v_condition,"kind")==="slot"))) {
return true;
}
if (($get(v_condition,"kind")==="cases")) {
return am_loopChoice(v_plan,v_condition,"flag");
}
if (am_textMember(v_condition)) {
return am_loopMember(v_plan,v_condition);
}
if (am_loopNamed(v_condition)) {
return am_loopRead(v_plan,v_condition,"flag");
}
if (($get(v_condition,"kind")==="letIn")) {
return am_loopLet(v_plan,v_condition,"flag");
}
if (($get(v_condition,"kind")==="call")) {
return am_loopCall(v_plan,v_condition,"flag");
}
}
if (($get(v_condition,"kind")==="var")) {
return am_loopReject(v_plan,$dynamic("+",$dynamic("+","tests the boolean ",v_op)," instead of an integer comparison"));
}
if ((($get(v_condition,"kind")==="call")||($get(v_condition,"kind")==="host"))) {
return am_loopRefuse(v_plan,v_condition);
}
return am_loopReject(v_plan,"has a condition that is not built from integer comparisons");
}
}

function am_loopLet(v_plan,v_e,v_kind){
{
const v_bound = am_loopKind(v_plan,$get($at($get(v_e,"args"),0),"ty"));
if ((v_bound==="")) {
return am_loopRefuse(v_plan,$at($get(v_e,"args"),0));
}
if (((!am_loopScalar(v_plan,$at($get(v_e,"args"),0),v_bound))||(!am_loopName(v_plan,$get(v_e,"value"),v_bound)))) {
return false;
}
am_push($check($get(v_plan,"locals"),"List","push.arg1"),$get(v_e,"value"));
return am_loopScalar(v_plan,$at($get(v_e,"args"),1),v_kind);
}
}

function am_loopStore(v_plan,v_e){
{
if (($get(v_e,"kind")==="set")) {
const v_kind = am_loopKind(v_plan,$get(v_e,"ty"));
if ((($get(v_plan,"output")!=="")||(!$check($get(v_plan,"wide"),"Bool","!")))) {
return am_loopReject(v_plan,"contains a record field write");
}
if (((v_kind==="")||(v_kind==="unit"))) {
return am_loopReject(v_plan,$dynamic("+",$dynamic("+",$dynamic("+",(("stores "+am_loopTyped($get(v_e,"ty")))+" in "),$get(v_e,"value")),"."),$at($get(v_e,"args"),0)));
}
if (($get(v_e,"value")==="")) {
return am_loopReject(v_plan,"writes a field of an expression");
}
return (am_loopScalar(v_plan,$at($get(v_e,"args"),1),v_kind)&&am_loopRead(v_plan,am_loopTarget(v_e),v_kind));
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&am_loopAppends(v_e))) {
if (($get($at($get(v_e,"args"),0),"ty")==="NumBuffer")) {
return (am_loopReal(v_plan,$at($get(v_e,"args"),1))&&am_loopResize(v_plan,$at($get(v_e,"args"),0)));
}
return (am_loopOperand(v_plan,$at($get(v_e,"args"),1))&&am_loopResize(v_plan,$at($get(v_e,"args"),0)));
}
if ((($check($get(v_plan,"wide"),"Bool","&&")&&am_matchesNode(v_e,"host","cut"))&&am_loopWords($get($at($get(v_e,"args"),0),"ty")))) {
return (am_loopOperand(v_plan,$at($get(v_e,"args"),1))&&am_loopResize(v_plan,$at($get(v_e,"args"),0)));
}
if (((am_loopCalls(v_e,"std$Arrays$appendInt")&&($get($at($get(v_e,"args"),0),"kind")==="var"))&&($get(v_plan,"output")===""))) {
return am_loopOperand(v_plan,$at($get(v_e,"args"),1));
}
if (((am_loopCalls(v_e,"std$Arrays$appendString")&&($get($at($get(v_e,"args"),0),"kind")==="var"))&&($get(v_plan,"output")===""))) {
return am_loopPieces(v_plan,am_textJoined($at($get(v_e,"args"),1)));
}
if (($check($get(v_plan,"replay"),"Bool","&&")&&((am_loopCalls(v_e,"std$Arrays$swap")||($get(v_e,"kind")==="host"))||($get(v_e,"kind")==="letIn")))) {
return am_loopReject(v_plan,"writes to a buffer");
}
if ((($get(v_e,"kind")==="call")&&($get(v_e,"value")!=="std$Arrays$swap"))) {
const v_target = am_find($get(v_plan,"natives"),$get(v_e,"value"));
if ((v_target!==false)) {
const v_inlined = am_loopReplace(v_plan,v_e,v_target);
if ((v_inlined===v_e)) {
return am_loopArguments(v_plan,v_e,v_target);
}
if ($check($get(v_target,"writes"),"Bool","if")) {
return am_loopStore(v_plan,v_inlined);
}
return am_loopScalar(v_plan,v_inlined,am_loopKind(v_plan,$get($get(v_target,"fn"),"ty")));
}
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&am_loopCalls(v_e,"assert"))) {
return am_loopCondition(v_plan,$at($get(v_e,"args"),0));
}
if (am_loopCalls(v_e,"std$Arrays$swap")) {
return ((am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)))&&am_loopOperand(v_plan,$at($get(v_e,"args"),2)));
}
if ((($get(v_e,"kind")==="letIn")&&($check($get(v_plan,"wide"),"Bool","||")||($get(v_e,"value")==="$index")))) {
const v_bound = am_loopKind(v_plan,$get($at($get(v_e,"args"),0),"ty"));
if ((((v_bound==="")||(!am_loopScalar(v_plan,$at($get(v_e,"args"),0),v_bound)))||(!am_loopName(v_plan,$get(v_e,"value"),v_bound)))) {
return false;
}
am_push($check($get(v_plan,"locals"),"List","push.arg1"),$get(v_e,"value"));
return am_loopStore(v_plan,$at($get(v_e,"args"),1));
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&am_matchesNode(v_e,"host","setNum"))) {
return ((am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)))&&am_loopReal(v_plan,$at($get(v_e,"args"),2)));
}
if (am_loopBytes(v_plan,v_e,"store")) {
return ((am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)))&&am_loopOperand(v_plan,$at($get(v_e,"args"),3)));
}
if (($check($get(v_plan,"wide"),"Bool","&&")&&am_loopBytes(v_plan,v_e,"storeReal"))) {
return ((am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)))&&am_loopReal(v_plan,$at($get(v_e,"args"),3)));
}
if (((!am_matchesNode(v_e,"host","setInt"))||($get($at($get(v_e,"args"),0),"ty")!=="IntBuffer"))) {
if ((($get(v_e,"kind")==="call")||($get(v_e,"kind")==="host"))) {
return am_loopRefuse(v_plan,v_e);
}
return am_loopReject(v_plan,$dynamic("+",$dynamic("+","evaluates a ",$get(v_e,"kind"))," expression for its effects"));
}
return ((am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)))&&am_loopOperand(v_plan,$at($get(v_e,"args"),2)));
}
}

class $type_NativeFunction extends $Record {constructor(v_name,v_fn,v_writes,v_inlineOnly,v_reason){super();this.am_name=v_name;this.am_fn=v_fn;this.am_writes=v_writes;this.am_inlineOnly=v_inlineOnly;this.am_reason=v_reason;}}
$define($type_NativeFunction,"NativeFunction",{am_inlineOnly:"Bool",am_reason:"String"});
function am_NativeFunction(v_name,v_fn,v_writes,v_inlineOnly,v_reason){return new $type_NativeFunction(v_name,v_fn,v_writes,v_inlineOnly,v_reason);}

function am_nativeKind(v_ty){
{
if (am_integral(v_ty)) {
return "int";
}
if ((v_ty==="Bool")) {
return "flag";
}
if ((v_ty==="Unit")) {
return "none";
}
return "real";
}
}

function am_nativeScalar(v_ty){
{
return (am_integral(v_ty)||am_contains(am_list("R","f32","Bool"),v_ty));
}
}

function am_nativeReason(v_f,v_writes){
{
if ((am_len($get(v_f,"alternatives"))>0)) {
return "has variants to compare";
}
if (($check(v_writes,"Bool","&&")&&(am_len($get(v_f,"post"))>0))) {
return "writes to a buffer and has an ensures clause";
}
let v_i = 0;
while ((v_i<am_len($get(v_f,"params")))) {
const v_ty = $get($at($get(v_f,"params"),v_i),"ty");
if (((!am_nativeScalar(v_ty))&&(!am_loopViewed(v_ty)))) {
return (("takes "+am_loopTyped(v_ty))+" parameter");
}
v_i = $int((v_i+1));
}
return "";
}
}

function am_nativePlan(v_item,v_natives,v_refused){
{
const v_f = $get(v_item,"fn");
const v_plan = am_newPlan(v_natives,v_refused,true,$get(v_f,"ty"));
v_plan.am_replay = (!$check($get(v_item,"writes"),"Bool","!"));
let v_i = 0;
while ((v_i<am_len($get(v_f,"params")))) {
const v_param = $at($get(v_f,"params"),v_i);
if (am_loopViewed($get(v_param,"ty"))) {
am_push((v_plan).am_views,am_Expr($uint(0,"Expr.offset"),"var",$check($get(v_param,"ty"),"String","Expr.ty"),$check($get(v_param,"name"),"String","Expr.value"),am_list()));
}
else {
am_loopName(v_plan,$get(v_param,"name"),am_loopKind(v_plan,$get(v_param,"ty")));
}
v_i = $int((v_i+1));
}
if (((!am_nativeConditions(v_plan,$get(v_f,"pre")))||(!am_loopStatements(v_plan,$get(v_f,"body"),false)))) {
return v_plan;
}
if ((am_len($get(v_f,"post"))>0)) {
am_loopName(v_plan,"result",am_loopKind(v_plan,$get(v_f,"ty")));
am_nativeConditions(v_plan,$get(v_f,"post"));
}
return v_plan;
}
}

function am_nativeConditions(v_plan,v_tests){
{
let v_i = 0;
while ((v_i<am_len(v_tests))) {
if ((!am_loopCondition(v_plan,$at(v_tests,v_i)))) {
return false;
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_nativeWrites(v_body,v_writers){
{
let v_i = 0;
while ((v_i<am_len(v_body))) {
const v_line = $at(v_body,v_i);
if (($get(v_line,"kind")==="set")) {
return true;
}
const v_inner = am_innerBlocks(v_line);
let v_k = 0;
while ((v_k<am_len(v_inner))) {
if (am_nativeWrites($at(v_inner,v_k),v_writers)) {
return true;
}
v_k = $int((v_k+1));
}
if ((((am_len(v_inner)===0)&&(am_len($get(v_line,"args"))>0))&&am_nativeStores($at($get(v_line,"args"),0),v_writers))) {
return true;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_nativeStores(v_e,v_writers){
{
if ((($get(v_e,"kind")==="host")&&am_contains(am_list("setInt","setNum","setAt","store","storeReal","appendInt","appendNum","append","cut"),$get(v_e,"value")))) {
return true;
}
if (am_loopCalls(v_e,"std$Arrays$swap")) {
return true;
}
if ((($get(v_e,"kind")==="call")&&am_contains(v_writers,$get(v_e,"value")))) {
return true;
}
let v_i = 0;
while (((v_i<am_len($get(v_e,"args")))&&(!(($get(v_e,"kind")==="check")&&(v_i===1))))) {
if (am_nativeStores($at($get(v_e,"args"),v_i),v_writers)) {
return true;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_nativeWriters(v_functions){
{
const v_writers = am_list();
let v_known = (-1);
while ((v_known!==am_len(v_writers))) {
v_known = am_len(v_writers);
let v_i = 0;
while ((v_i<am_len(v_functions))) {
const v_f = $at(v_functions,v_i);
if (((($get(v_f,"kind")==="function")&&(!am_contains(v_writers,$get(v_f,"name"))))&&am_nativeWrites($get(v_f,"body"),v_writers))) {
am_push(v_writers,$get(v_f,"name"));
}
v_i = $int((v_i+1));
}
}
return v_writers;
}
}

function am_nativeFunctions(v_functions,v_refused){
{
const v_writers = am_nativeWriters(v_functions);
let v_natives = am_list();
let v_i = 0;
while ((v_i<am_len(v_functions))) {
const v_f = $at(v_functions,v_i);
const v_writes = am_contains(v_writers,$get(v_f,"name"));
if (((($get(v_f,"kind")==="function")&&($get(v_f,"ty")==="String"))&&am_inlineBodyFits(v_f))) {
am_push(v_natives,am_NativeFunction($check($get(v_f,"name"),"String","NativeFunction.name"),$check(v_f,"Fn","NativeFunction.fn"),false,true,"returns a string"));
}
else {
if (((($get(v_f,"kind")==="function")||($get(v_f,"kind")==="algorithm"))&&(am_nativeScalar($get(v_f,"ty"))||(($get(v_f,"ty")==="Unit")&&v_writes)))) {
const v_reason = am_nativeReason(v_f,v_writes);
const v_small = (((v_reason!=="")&&(am_slice(v_reason,0,5)==="takes"))&&am_inlineBodyFits(v_f));
const v_item = am_NativeFunction($check($get(v_f,"name"),"String","NativeFunction.name"),$check(v_f,"Fn","NativeFunction.fn"),v_writes,v_small,v_reason);
if (((v_reason==="")||v_small)) {
am_push(v_natives,v_item);
}
else {
am_push($check(v_refused,"List","push.arg1"),v_item);
}
}
}
v_i = $int((v_i+1));
}
let v_settled = false;
while ((!v_settled)) {
v_settled = true;
const v_kept = am_list();
v_i = 0;
while ((v_i<am_len(v_natives))) {
const v_item = $at(v_natives,v_i);
if ((!$check($get(v_item,"inlineOnly"),"Bool","!"))) {
const v_plan = am_nativePlan(v_item,v_natives,v_refused);
$set(v_item,"reason",(v_plan).am_reason);
if ((($get(v_item,"reason")!=="")&&am_inlineBodyFits($get(v_item,"fn")))) {
$set(v_item,"inlineOnly",true);
v_settled = false;
}
}
if (($check($get(v_item,"inlineOnly"),"Bool","||")||($get(v_item,"reason")===""))) {
am_push(v_kept,v_item);
}
else {
am_push($check(v_refused,"List","push.arg1"),v_item);
v_settled = false;
}
v_i = $int((v_i+1));
}
v_natives = v_kept;
}
return v_natives;
}
}

function am_loopReplace(v_plan,v_e,v_target){
{
if ((!am_nativeInline(v_plan,v_target))) {
return $check(v_e,"Expr","return");
}
const v_inlined = am_inlineCall(v_plan,v_e,$get(v_target,"fn"));
am_push($check($get(v_plan,"inlines"),"List","push.arg1"),v_e);
am_push($check($get(v_plan,"inlines"),"List","push.arg1"),v_inlined);
return v_inlined;
}
}

function am_loopCall(v_plan,v_e,v_kind){
{
const v_target = am_find($get(v_plan,"natives"),$get(v_e,"value"));
if ((v_target===false)) {
return am_loopRefuse(v_plan,v_e);
}
if ($check($get(v_target,"writes"),"Bool","if")) {
return am_loopReject(v_plan,(("uses "+am_loopCallee(v_e))+", which writes to a buffer, inside an expression"));
}
const v_inlined = am_loopReplace(v_plan,v_e,v_target);
if ((v_inlined!==v_e)) {
$set(v_plan,"depth",$dynamic("+",$get(v_plan,"depth"),1));
const v_before = $get(v_plan,"reason");
const v_ok = am_loopScalar(v_plan,v_inlined,v_kind);
$set(v_plan,"depth",$dynamic("-",$check($get(v_plan,"depth"),"Number","-"),1));
if ((((v_before==="")&&($get(v_plan,"reason")!==""))&&$check($get(v_target,"inlineOnly"),"Bool","&&"))) {
$set(v_plan,"reason",$dynamic("+",(("calls "+am_loopCallee(v_e))+", which "),$get(v_plan,"reason")));
}
return v_ok;
}
return am_loopArguments(v_plan,v_e,v_target);
}
}

function am_loopArguments(v_plan,v_e,v_target){
{
if ($check($get(v_target,"inlineOnly"),"Bool","if")) {
return am_loopReject(v_plan,$dynamic("+",(("calls "+am_loopCallee(v_e))+", which "),$get(v_target,"reason")));
}
$set(v_plan,"calls",true);
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
const v_param = $at($get($get(v_target,"fn"),"params"),v_i);
if ((($get(v_param,"ty")==="String")&&am_loopIsUnit(v_plan,$at($get(v_e,"args"),v_i)))) {
if ((!am_loopUnit(v_plan,$at($get(v_e,"args"),v_i)))) {
return false;
}
}
else {
if (am_loopViewed($get(v_param,"ty"))) {
if ((!am_loopView(v_plan,$at($get(v_e,"args"),v_i)))) {
return false;
}
}
else {
if ((!am_loopScalar(v_plan,$at($get(v_e,"args"),v_i),am_loopKind(v_plan,$get(v_param,"ty"))))) {
return false;
}
}
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_loopWriter(v_plan,v_e){
{
if (($get(v_e,"kind")!=="call")) {
return false;
}
const v_target = am_find($get(v_plan,"natives"),$get(v_e,"value"));
return ((v_target!==false)&&$check($get(v_target,"writes"),"Bool","&&"));
}
}

function am_loopInlined(v_plan,v_e){
{
let v_i = 0;
while ((v_i<am_len($get(v_plan,"inlines")))) {
if (($at($get(v_plan,"inlines"),v_i)===v_e)) {
return $check($at($get(v_plan,"inlines"),$int((v_i+1))),"Expr","return");
}
v_i = $int((v_i+2));
}
return $check(v_e,"Expr","return");
}
}

function am_inlineBodyFits(v_f){
{
if (((((am_len($get(v_f,"pre"))>0)||(am_len($get(v_f,"post"))>0))||(am_len($get(v_f,"body"))!==1))||(am_len($get($at($get(v_f,"body"),0),"args"))>2))) {
return false;
}
if ((($get($at($get(v_f,"body"),0),"kind")==="return")&&(am_len($get($at($get(v_f,"body"),0),"args"))!==1))) {
return false;
}
const v_line = $at($get(v_f,"body"),0);
if (($get(v_line,"kind")==="eval")) {
let v_e = $at($get(v_line,"args"),0);
if (am_matchesNode(v_e,"letIn","$index")) {
v_e = $at($get(v_e,"args"),1);
}
const v_write = (($get(v_e,"kind")==="host")&&am_contains(am_list("setInt","setNum","store","storeReal"),$get(v_e,"value")));
if (((!v_write)&&(!am_loopCalls(v_e,"std$Arrays$swap")))) {
return false;
}
}
else {
if (($get(v_line,"kind")==="set")) {
return (am_inlineSize($at($get(v_line,"args"),1),$get(v_f,"name"))<=40);
}
else {
if (($get(v_line,"kind")!=="return")) {
return false;
}
}
}
return (am_inlineSize($at($get(v_line,"args"),0),$get(v_f,"name"))<=40);
}
}

function am_nativeInline(v_plan,v_target){
{
return ((($check($get(v_plan,"depth"),"Number","<")<4)&&(am_len($get(v_plan,"names"))<150))&&am_inlineBodyFits($get(v_target,"fn")));
}
}

function am_inlineSize(v_e,v_self){
{
if (am_loopCalls(v_e,v_self)) {
return 1000;
}
let v_size = 1;
let v_i = 0;
while (((v_i<am_len($get(v_e,"args")))&&(!(($get(v_e,"kind")==="check")&&(v_i===1))))) {
v_size = $int((v_size+am_inlineSize($at($get(v_e,"args"),v_i),v_self)));
v_i = $int((v_i+1));
}
return v_size;
}
}

function am_inlineCall(v_plan,v_e,v_f){
{
const v_ids = am_list();
const v_values = am_list();
const v_bound = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
const v_param = $at($get(v_f,"params"),v_i);
let v_value = $at($get(v_e,"args"),v_i);
if ((((am_nativeScalar($get(v_param,"ty"))||(($get(v_param,"ty")==="String")&&($get(v_value,"kind")!=="field")))&&($get(v_value,"kind")!=="var"))&&($get(v_value,"kind")!=="literal"))) {
$set(v_plan,"nodes",$dynamic("+",$get(v_plan,"nodes"),1));
const v_id = ("$"+am_text($get(v_plan,"nodes")));
am_push(v_bound,am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"letIn",$check($get(v_f,"ty"),"String","Expr.ty"),v_id,am_list(v_value)));
v_value = am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"var",$check($get(v_param,"ty"),"String","Expr.ty"),v_id,am_list());
}
am_push(v_ids,$get(v_param,"name"));
am_push(v_values,v_value);
v_i = $int((v_i+1));
}
let v_body = $at($get(v_f,"body"),0);
if (($get(v_body,"kind")!=="set")) {
v_body = $at($get(v_body,"args"),0);
}
let v_result = am_inlineBody(v_plan,v_body,v_ids,v_values);
while ((am_len(v_bound)>0)) {
const v_outer = am_pop(v_bound);
am_push($check($get(v_outer,"args"),"List","push.arg1"),v_result);
v_result = $check(v_outer,"Expr","result");
}
return v_result;
}
}

function am_inlineBody(v_plan,v_e,v_ids,v_values){
{
if (($get(v_e,"kind")==="var")) {
let v_i = am_len(v_ids);
while ((v_i>0)) {
v_i = $int((v_i-1));
if (v_i<0) $uint(v_i,"i");
if (($at(v_ids,v_i)===$get(v_e,"value"))) {
return $check($at(v_values,v_i),"Expr","return");
}
}
return $check(v_e,"Expr","return");
}
if (($get(v_e,"kind")==="set")) {
let v_i = 0;
while (($at(v_ids,v_i)!==$get(v_e,"value"))) {
v_i = $int((v_i+1));
}
let v_owner = "";
if (($get($at(v_values,v_i),"kind")==="var")) {
v_owner = $check($get($at(v_values,v_i),"value"),"String","owner");
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"set",$check($get(v_e,"ty"),"String","Expr.ty"),v_owner,am_list($at($get(v_e,"args"),0),am_inlineBody(v_plan,$at($get(v_e,"args"),1),v_ids,v_values)));
}
if (($get(v_e,"kind")==="check")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"check",$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list(am_inlineBody(v_plan,$at($get(v_e,"args"),0),v_ids,v_values),$at($get(v_e,"args"),1)));
}
if (($get(v_e,"kind")==="letIn")) {
$set(v_plan,"nodes",$dynamic("+",$get(v_plan,"nodes"),1));
const v_id = ("$"+am_text($get(v_plan,"nodes")));
const v_value = am_inlineBody(v_plan,$at($get(v_e,"args"),0),v_ids,v_values);
am_push($check(v_ids,"List","push.arg1"),$get(v_e,"value"));
am_push($check(v_values,"List","push.arg1"),am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"var",$check($get($at($get(v_e,"args"),0),"ty"),"String","Expr.ty"),v_id,am_list()));
const v_rest = am_inlineBody(v_plan,$at($get(v_e,"args"),1),v_ids,v_values);
am_pop($check(v_ids,"List","pop.arg1"));
am_pop($check(v_values,"List","pop.arg1"));
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"letIn",$check($get(v_e,"ty"),"String","Expr.ty"),v_id,am_list(v_value,v_rest));
}
const v_args = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
am_push(v_args,am_inlineBody(v_plan,$at($get(v_e,"args"),v_i),v_ids,v_values));
v_i = $int((v_i+1));
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check($get(v_e,"kind"),"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),v_args);
}
}

function am_loopUnit(v_plan,v_e){
{
if ((!am_loopCount(v_plan))) {
return false;
}
if (($get(v_e,"kind")==="literal")) {
return true;
}
if (($get(v_e,"kind")==="at")) {
return (am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)));
}
if (am_matchesNode(v_e,"host","character")) {
return am_loopOperand(v_plan,$at($get(v_e,"args"),0));
}
if (($get(v_e,"kind")==="var")) {
return am_loopName(v_plan,$get(v_e,"value"),"unit");
}
if (($get(v_e,"kind")==="letIn")) {
return am_loopLet(v_plan,v_e,"unit");
}
return am_loopCall(v_plan,v_e,"unit");
}
}

function am_loopIsUnit(v_plan,v_e){
{
if (($get(v_e,"ty")!=="String")) {
return false;
}
if (($get(v_e,"kind")==="literal")) {
return (am_len(am_textCodes(v_e))===1);
}
if (($get(v_e,"kind")==="var")) {
return ((!am_contains($get(v_plan,"builds"),$get(v_e,"value")))&&(am_contains($get(v_plan,"names"),$get(v_e,"value"))||am_contains($get(v_plan,"units"),$get(v_e,"value"))));
}
if (($get(v_e,"kind")==="letIn")) {
return (am_loopIsUnit(v_plan,$at($get(v_e,"args"),1))||($get($at($get(v_e,"args"),1),"kind")==="var"));
}
return ((($get(v_e,"kind")==="at")||am_matchesNode(v_e,"host","character"))||(($get(v_e,"kind")==="call")&&(!am_textLonger(v_e))));
}
}

function am_textLonger(v_e){
{
return (am_loopCalls(v_e,"text")||am_textSlice(v_e));
}
}

function am_loopFindText(v_plan,v_body){
{
let v_known = (-1);
while ((v_known!==$int((am_len($get(v_plan,"units"))+am_len($get(v_plan,"builds")))))) {
v_known = $int((am_len($get(v_plan,"units"))+am_len($get(v_plan,"builds"))));
am_loopSortText(v_plan,v_body);
}
}
}

function am_loopSortText(v_plan,v_body){
{
let v_i = 0;
while ((v_i<am_len(v_body))) {
const v_line = $at(v_body,v_i);
const v_inner = am_innerBlocks(v_line);
let v_k = 0;
while ((v_k<am_len(v_inner))) {
am_loopSortText(v_plan,$at(v_inner,v_k));
v_k = $int((v_k+1));
}
if ((($get(v_line,"ty")==="String")&&am_contains(am_list("assign","let","const"),$get(v_line,"kind")))) {
const v_value = $at($get(v_line,"args"),0);
if ((am_len(am_textPieces(v_line))>0)) {
if ((!am_contains($get(v_plan,"builds"),$get(v_line,"value")))) {
am_push($check($get(v_plan,"builds"),"List","push.arg1"),$get(v_line,"value"));
}
}
else {
if (((!am_contains($get(v_plan,"units"),$get(v_line,"value")))&&(((($get(v_value,"kind")==="at")||am_matchesNode(v_value,"host","character"))||(($get(v_value,"kind")==="var")&&am_contains($get(v_plan,"units"),$get(v_value,"value"))))||(($get(v_value,"kind")==="literal")&&(am_len(am_textCodes(v_value))===1))))) {
am_push($check($get(v_plan,"units"),"List","push.arg1"),$get(v_line,"value"));
}
}
}
v_i = $int((v_i+1));
}
}
}

function am_textPieces(v_line){
{
const v_pieces = am_list();
if ((($get(v_line,"kind")!=="assign")||($get(v_line,"ty")!=="String"))) {
return v_pieces;
}
let v_e = $at($get(v_line,"args"),0);
if (($get(v_e,"kind")==="check")) {
v_e = $at($get(v_e,"args"),0);
}
const v_tail = am_list();
while (am_matchesNode(v_e,"binary","+")) {
am_push(v_tail,$at($get(v_e,"args"),1));
v_e = $at($get(v_e,"args"),0);
}
if ((!am_matchesNode(v_e,"var",$get(v_line,"value")))) {
return v_pieces;
}
while ((am_len(v_tail)>0)) {
am_textFlatten(v_pieces,am_pop(v_tail));
}
return v_pieces;
}
}

function am_textFlatten(v_pieces,v_e){
{
if ((am_matchesNode(v_e,"binary","+")&&($get(v_e,"ty")==="String"))) {
am_textFlatten(v_pieces,$at($get(v_e,"args"),0));
am_textFlatten(v_pieces,$at($get(v_e,"args"),1));
}
else {
am_push($check(v_pieces,"List","push.arg1"),v_e);
}
}
}

function am_textJoined(v_e){
{
const v_pieces = am_list();
am_textFlatten(v_pieces,v_e);
return v_pieces;
}
}

function am_loopBuilds(v_plan,v_line){
{
if (($get(v_plan,"output")!=="")) {
return false;
}
if (am_contains($get(v_plan,"builds"),$get(v_line,"value"))) {
return true;
}
return (((!am_loopIsUnit(v_plan,$at($get(v_line,"args"),0)))&&(!am_contains($get(v_plan,"units"),$get(v_line,"value"))))&&(!am_contains($get(v_plan,"names"),$get(v_line,"value"))));
}
}

function am_loopBuild(v_plan,v_line){
{
let v_pieces = am_textPieces(v_line);
if ((am_len(v_pieces)===0)) {
v_pieces = am_textJoined($at($get(v_line,"args"),0));
}
if ((!am_loopPieces(v_plan,v_pieces))) {
return false;
}
if ((!am_contains($get(v_plan,"builds"),$get(v_line,"value")))) {
am_push($check($get(v_plan,"builds"),"List","push.arg1"),$get(v_line,"value"));
}
if (($get(v_line,"kind")!=="assign")) {
am_push($check($get(v_plan,"locals"),"List","push.arg1"),$get(v_line,"value"));
}
return true;
}
}

function am_loopPieces(v_plan,v_pieces){
{
$set(v_plan,"building",true);
let v_i = 0;
while ((v_i<am_len(v_pieces))) {
if ((!am_loopPiece(v_plan,$at(v_pieces,v_i)))) {
return false;
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_loopPiece(v_plan,v_e){
{
if ((!am_loopCount(v_plan))) {
return false;
}
if (($get(v_e,"ty")!=="String")) {
return am_loopReject(v_plan,(("joins "+am_loopTyped($get(v_e,"ty")))+" value"));
}
if (($get(v_e,"kind")==="literal")) {
return true;
}
if (am_loopCalls(v_e,"text")) {
const v_kind = am_loopKind(v_plan,$get($at($get(v_e,"args"),0),"ty"));
if (((v_kind==="")||(v_kind==="unit"))) {
return am_loopRefuse(v_plan,v_e);
}
return am_loopScalar(v_plan,$at($get(v_e,"args"),0),v_kind);
}
if (am_textSlice(v_e)) {
return ((am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)))&&am_loopOperand(v_plan,$at($get(v_e,"args"),2)));
}
if (am_loopIsUnit(v_plan,v_e)) {
return am_loopUnit(v_plan,v_e);
}
if (am_loopNamed(v_e)) {
return am_loopView(v_plan,v_e);
}
return am_loopRefuse(v_plan,v_e);
}
}

function am_textSlice(v_e){
{
return (am_loopCalls(v_e,"slice")&&am_loopNamed($at($get(v_e,"args"),0)));
}
}

function am_textCodes(v_e){
{
const v_table = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~";
const v_codes = am_list();
const v_raw = $get(v_e,"value");
let v_i = 1;
while ((v_i<$int((am_len(v_raw)-1)))) {
let v_c = $at(v_raw,v_i);
let v_code = 0;
if ((v_c==="\\")) {
v_i = $int((v_i+1));
v_c = $at(v_raw,v_i);
if ((v_c==="n")) {
v_code = 10;
}
else {
if ((v_c==="t")) {
v_code = 9;
}
else {
if ((v_c==="r")) {
v_code = 13;
}
else {
if ((v_c==="u")) {
return am_list((-1),(-1));
}
}
}
}
}
if ((v_code===0)) {
let v_k = 0;
while (((v_k<(v_table).length)&&($index(v_table,v_k)!==v_c))) {
v_k = $int((v_k+1));
}
if ((v_k===(v_table).length)) {
return am_list((-1),(-1));
}
v_code = $int((v_k+32));
}
am_push(v_codes,v_code);
v_i = $int((v_i+1));
}
return v_codes;
}
}

function am_textSpelled(v_e){
{
const v_codes = am_textCodes(v_e);
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_codes))) {
am_push(v_out,am_text($at(v_codes,v_i)));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_textPlain(v_e){
{
const v_codes = am_textCodes(v_e);
return ((am_len(v_codes)===0)||($at(v_codes,0)!==(-1)));
}
}

function am_loopCompareText(v_plan,v_a,v_b,v_op){
{
const v_left = am_loopIsUnit(v_plan,v_a);
const v_right = am_loopIsUnit(v_plan,v_b);
if (((($get(v_a,"kind")==="literal")&&(!am_textPlain(v_a)))||(($get(v_b,"kind")==="literal")&&(!am_textPlain(v_b))))) {
return am_loopReject(v_plan,"compares text outside ASCII");
}
if (((((((v_op!=="==")&&(v_op!=="!="))&&(!v_left))&&(!v_right))&&am_loopTextView(v_a))&&am_loopTextView(v_b))) {
return am_loopReject(v_plan,"orders two strings");
}
if ((((am_textLong(v_a)||am_textLong(v_b))&&(v_op!=="=="))&&(v_op!=="!="))) {
return am_loopReject(v_plan,"orders longer strings");
}
return (am_loopText(v_plan,v_a,v_left)&&am_loopText(v_plan,v_b,v_right));
}
}

function am_textLong(v_e){
{
return (($get(v_e,"kind")==="literal")&&(am_len(am_textCodes(v_e))>1));
}
}

function am_loopTextView(v_e){
{
return am_loopNamed(v_e);
}
}

function am_loopText(v_plan,v_e,v_unit){
{
if ($check(v_unit,"Bool","if")) {
return am_loopUnit(v_plan,v_e);
}
if (($get(v_e,"kind")==="literal")) {
return (am_len(am_textCodes(v_e))<=32);
}
if (am_loopNamed(v_e)) {
return am_loopView(v_plan,v_e);
}
return am_loopRefuse(v_plan,v_e);
}
}

function am_textMember(v_e){
{
return (((am_loopCalls(v_e,"contains")&&($get($at($get(v_e,"args"),0),"kind")==="literal"))&&($get($at($get(v_e,"args"),0),"ty")==="String"))&&($get($at($get(v_e,"args"),1),"ty")==="String"));
}
}

function am_loopMember(v_plan,v_e){
{
if ((((!am_textPlain($at($get(v_e,"args"),0)))||(am_len(am_textCodes($at($get(v_e,"args"),0)))>64))||(!am_loopIsUnit(v_plan,$at($get(v_e,"args"),1))))) {
return am_loopRefuse(v_plan,v_e);
}
return am_loopUnit(v_plan,$at($get(v_e,"args"),1));
}
}

function am_loopPlace(v_source,v_offset){
{
let v_line = 1;
let v_start = 0;
let v_i = 0;
while (((v_i<$check(v_offset,"Number","<"))&&(v_i<am_len(v_source)))) {
if (($at(v_source,v_i)==="\n")) {
v_line = $int((v_line+1));
v_start = $int((v_i+1));
}
v_i = $int((v_i+1));
}
return ((am_text(v_line)+":")+am_text($dynamic("+",$dynamic("-",$check(v_offset,"Number","-"),v_start),1)));
}
}

function am_loopVerdict(v_lines,v_path,v_source,v_item,v_plan,v_fast){
{
let v_verdict = "native integer loop";
if ((!$check(v_fast,"Bool","!"))) {
v_verdict = $check($dynamic("+","checked loop: ",$get(v_plan,"reason")),"String","verdict");
}
else {
if (($get(v_plan,"coldReason")!=="")) {
v_verdict = $check($dynamic("+",(v_verdict+", except a branch that "),$get(v_plan,"coldReason")),"String","verdict");
}
}
am_push($check(v_lines,"List","push.arg1"),$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_path,":"),am_loopPlace(v_source,$get(v_item,"offset"))),": "),v_verdict));
}
}

function am_reportLoops(v_lines,v_path,v_source,v_body,v_natives,v_refused){
{
let v_i = 0;
while ((v_i<am_len(v_body))) {
const v_item = $at(v_body,v_i);
if (($get(v_item,"kind")==="while")) {
const v_plan = am_newPlan(v_natives,v_refused,true,"");
am_loopVerdict(v_lines,v_path,v_source,v_item,v_plan,am_integerLoop(v_plan,$at($get(v_item,"args"),0),$at($get(v_item,"args"),1),$at($get(v_item,"args"),2)));
}
else {
if (($get(v_item,"kind")==="for")) {
const v_plan = am_newPlan(v_natives,v_refused,true,"");
let v_fast = false;
if (am_forLoopEligible(v_item)) {
const v_shape = am_forLoopShape(v_item,am_forLoopData(v_item,".report.data"),".report.index");
v_fast = am_integerLoop(v_plan,$at(v_shape,0),$at(v_shape,1),$at(v_shape,2));
}
else {
am_loopReject(v_plan,(("iterates over "+am_loopType($get($at($get(v_item,"args"),0),"ty")))+" rather than an integer array"));
}
am_loopVerdict(v_lines,v_path,v_source,v_item,v_plan,v_fast);
}
}
const v_inner = am_innerBlocks(v_item);
let v_k = 0;
while ((v_k<am_len(v_inner))) {
am_reportLoops(v_lines,v_path,v_source,$at(v_inner,v_k),v_natives,v_refused);
v_k = $int((v_k+1));
}
v_i = $int((v_i+1));
}
}
}

function am_loopReport(v_program){
{
const v_refused = am_list();
const v_natives = am_nativeFunctions($get(v_program,"functions"),v_refused);
const v_lines = am_list();
const v_paths = am_list();
const v_sources = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_program,"functions")))) {
const v_f = $at($get(v_program,"functions"),v_i);
if (((am_slice($get(v_f,"name"),0,4)!=="std$")&&(!am_contains($get(v_f,"name"),"$$")))) {
let v_k = 0;
while (((v_k<am_len(v_paths))&&($at(v_paths,v_k)!==$get(v_f,"path")))) {
v_k = $int((v_k+1));
}
if ((v_k===am_len(v_paths))) {
am_push(v_paths,$get(v_f,"path"));
am_push(v_sources,am_read($check($get(v_f,"path"),"String","read.arg1")));
}
am_reportLoops(v_lines,$get(v_f,"path"),$at(v_sources,v_k),$get(v_f,"body"),v_natives,v_refused);
let v_j = 0;
while ((v_j<am_len($get(v_f,"alternatives")))) {
am_reportLoops(v_lines,$get(v_f,"path"),$at(v_sources,v_k),$get($at($get(v_f,"alternatives"),v_j),"body"),v_natives,v_refused);
v_j = $int((v_j+1));
}
}
v_i = $int((v_i+1));
}
if ((am_len(v_lines)===0)) {
return "No loops found.";
}
return am_join(v_lines,"\n");
}
}

function am_importMember(v_p,v_dep,v_sig,v_key){
{
am_declare(v_p,am_Signature($check(v_key,"String","Signature.name"),$check($get(v_sig,"params"),"List","Signature.params"),$check($get(v_sig,"ty"),"String","Signature.ty"),$check($get(v_sig,"kind"),"String","Signature.kind"),$get(v_sig,"origin")));
am_push($check($get(v_p,"uses"),"List","push.arg1"),am_Link($check(v_key,"String","Link.name"),$check($dynamic("+",$dynamic("+",$get(v_dep,"name"),"$"),$get(v_sig,"name")),"String","Link.target")));
}
}

function am_hiddenType(v_p,v_exports,v_ty){
{
let v_parts = am_typeParts(v_ty);
if ((am_typedList(v_ty)||(am_listed(v_ty)&&(v_ty!=="IntBuffer")))) {
v_parts = am_list(am_element(v_ty));
}
if (am_fallible(v_ty)) {
v_parts = am_list(am_payloadType(v_ty,true),am_payloadType(v_ty,false));
}
let v_i = 0;
while ((v_i<am_len(v_parts))) {
if (am_hiddenType(v_p,v_exports,$at(v_parts,v_i))) {
return true;
}
v_i = $int((v_i+1));
}
if ((v_ty==="$R")) {
return (!am_contains(v_exports,"R"));
}
if ((((am_primitive(v_ty)||am_listed(v_ty))||am_callableType(v_ty))||(am_slice(v_ty,0,am_len($get(v_p,"prefix")))!==$get(v_p,"prefix")))) {
return false;
}
const v_id = am_typeHead(am_slice(v_ty,am_len($get(v_p,"prefix")),am_len(v_ty)));
return ((!am_contains(v_id,"$"))&&(!am_contains(v_exports,v_id)));
}
}

function am_checkExport(v_p,v_exports,v_sig,v_key){
{
if ((((v_sig===false)||(!am_contains(am_list("fn","algorithm","struct","const","enum","template"),$get(v_sig,"kind"))))||(am_find($get(v_p,"uses"),v_key)!==false))) {
am_error(v_p,$dynamic("+","expected a local function to export: ",v_key));
}
let v_hidden = am_hiddenType(v_p,v_exports,$get(v_sig,"ty"));
let v_i = 0;
while ((v_i<am_len($get(v_sig,"params")))) {
v_hidden = (v_hidden||am_hiddenType(v_p,v_exports,$get($at($get(v_sig,"params"),v_i),"ty")));
v_i = $int((v_i+1));
}
if (v_hidden) {
am_error(v_p,$dynamic("+",$dynamic("+","cannot export ",v_key)," without the local record or enum in its signature"));
}
}
}

function am_pass(v_p,v_program){
{
while ((am_peek(v_p)!=="")) {
const v_generic = (($check($dynamic("+",$get(v_p,"pos"),2),"Number","<")<am_len($get(v_p,"tokens")))&&($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),2),"Number","index")),"raw")==="<"));
if ((v_generic&&am_contains(am_list("record","struct","enum","function"),am_peek(v_p)))) {
am_skipTemplate(v_p);
}
else {
if ((am_eat(v_p,"record")||am_eat(v_p,"struct"))) {
am_push($check($get(v_program,"functions"),"List","push.arg1"),am_recordDef(v_p));
}
else {
if (((am_peek(v_p)==="enum")&&(am_enumNamed(v_p,$get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),1),"Number","index")),"raw"))!==false))) {
am_take(v_p);
am_enumDef(v_p);
}
else {
if (am_eat(v_p,"const")) {
am_constantDef(v_p,v_program);
}
else {
am_push($check($get(v_program,"functions"),"List","push.arg1"),am_functionDef(v_p));
}
}
}
}
}
}
}

function am_addFile(v_world,v_home,v_path,v_contents){
{
const v_files = $get($at($get(v_world,"homes"),$check(v_home,"Number","index")),"files");
am_push($check(v_files,"List","push.arg1"),am_Source($check(v_path,"String","Source.path"),$check(v_contents,"String","Source.text"),am_lex($check(v_path,"String","lex.path"),$check(v_contents,"String","lex.src"))));
const v_p = am_parserAt(v_world,v_home,$int((am_len(v_files)-1)),0);
v_p.am_checking = false;
return v_p;
}
}

function am_checkParts(v_root,v_program){
{
const v_files = am_list();
const v_seen = am_list();
while (am_eat(v_root,"part")) {
let v_id = am_name(v_root);
let v_relative = v_id;
while (am_eat(v_root,".")) {
const v_segment = am_name(v_root);
v_id = ((v_id+".")+v_segment);
v_relative = ((v_relative+"/")+v_segment);
}
if (am_contains(v_seen,v_id)) {
am_error(v_root,("duplicate part "+v_id));
}
am_push(v_seen,v_id);
am_expect(v_root,";");
const v_file = am_sibling($check($get(v_root,"path"),"String","sibling.arg1"),(v_relative+".am"));
const v_contents = am_read(v_file);
const v_child = am_addFile($get(v_root,"world"),$get(v_root,"home"),v_file,v_contents);
if (am_contains(am_list("module","part","import","use","export"),am_peek(v_child))) {
am_error(v_child,"put the module header and part declarations in the root file");
}
am_push(v_files,v_child);
}
am_push(v_files,v_root);
let v_i = 0;
while ((v_i<am_len(v_files))) {
am_outline($at(v_files,v_i));
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len(v_files))) {
const v_fileParser = $at(v_files,v_i);
const v_start = $get(v_fileParser,"pos");
am_pass(v_fileParser,am_Program(am_list(),am_list(),""));
$set(v_fileParser,"pos",v_start);
$set(v_fileParser,"checking",true);
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len(v_files))) {
am_pass($at(v_files,v_i),v_program);
v_i = $int((v_i+1));
}
}
}

function am_folderOf(v_id){
{
let v_i = am_len(v_id);
while (((v_i>0)&&($at(v_id,$int((v_i-1)))!=="$"))) {
v_i = $int((v_i-1));
if (v_i<0) $uint(v_i,"i");
}
return $check(am_slice(v_id,0,v_i),"String","return");
}
}

function am_dependency(v_world,v_path,v_id,v_modules,v_program){
{
const v_known = am_find(v_modules,v_id);
if ((v_known!==false)) {
if ((!$check($get(v_known,"ready"),"Bool","!"))) {
am_fail($check($dynamic("+",$dynamic("+",v_path,": circular import of "),am_spelled(v_id,".")),"String","fail.arg1"));
}
return v_known;
}
let v_file = am_sibling($check($get(v_world,"root"),"String","sibling.arg1"),(am_spelled(v_id,"/")+".am"));
if ((am_slice(v_id,0,4)==="std$")) {
v_file = am_sibling(am_arg($uint(2,"arg.arg1")),$check($dynamic("+",am_slice(v_id,4,am_len(v_id)),".am"),"String","sibling.arg2"));
}
return am_unit(v_world,v_file,am_read(v_file),v_id,v_modules,v_program);
}
}

function am_header(v_p,v_modules,v_program){
{
const v_imports = am_list();
const v_exports = am_list();
while (am_contains(am_list("import","use","export"),am_peek(v_p))) {
if (am_eat(v_p,"import")) {
let v_alias = am_name(v_p);
let v_id = (am_folderOf(am_slice($get(v_p,"prefix"),0,$int((am_len($get(v_p,"prefix"))-1))))+v_alias);
if ((am_peek(v_p)===".")) {
v_id = v_alias;
}
while (am_eat(v_p,".")) {
v_alias = am_name(v_p);
v_id = ((v_id+"$")+v_alias);
}
if (am_eat(v_p,"as")) {
v_alias = am_name(v_p);
}
if ((am_find(v_imports,v_alias)!==false)) {
am_error(v_p,("duplicate import "+v_alias));
}
const v_dep = am_dependency($get(v_p,"world"),$get(v_p,"path"),v_id,v_modules,v_program);
let v_index = 0;
while ((v_index<am_len($get(v_dep,"exports")))) {
const v_member = $at($get(v_dep,"exports"),v_index);
am_importMember(v_p,v_dep,v_member,$dynamic("+",(v_alias+"."),$get(v_member,"name")));
v_index = $int((v_index+1));
}
am_push(v_imports,am_Link(v_alias,v_id));
}
else {
if (am_eat(v_p,"use")) {
let v_more = true;
while (v_more) {
const v_alias = am_name(v_p);
const v_link = am_find(v_imports,v_alias);
if ((v_link===false)) {
am_error(v_p,("unknown import "+v_alias));
}
am_expect(v_p,".");
const v_id = am_name(v_p);
const v_dep = am_find(v_modules,$get(v_link,"target"));
const v_sig = am_find($get(v_dep,"exports"),v_id);
if ((v_sig===false)) {
am_error(v_p,((v_alias+" does not export ")+v_id));
}
am_importMember(v_p,v_dep,v_sig,v_id);
v_more = am_eat(v_p,",");
}
}
else {
am_expect(v_p,"export");
let v_more = true;
while (v_more) {
const v_id = am_name(v_p);
if (am_contains(v_exports,v_id)) {
am_error(v_p,("duplicate export "+v_id));
}
am_push(v_exports,v_id);
v_more = am_eat(v_p,",");
}
}
}
am_eat(v_p,";");
}
return v_exports;
}
}

function am_unit(v_world,v_path,v_source,v_requested,v_modules,v_program){
{
am_push($check($get(v_world,"homes"),"List","push.arg1"),am_Home("",am_builtins(),am_list(),am_list(),am_list()));
const v_p = am_addFile(v_world,$int((am_len($get(v_world,"homes"))-1)),v_path,v_source);
let v_id = "";
if (am_eat(v_p,"module")) {
v_id = am_name(v_p);
while (am_eat(v_p,".")) {
v_id = ((v_id+"$")+am_name(v_p));
}
am_eat(v_p,";");
}
if ((v_requested!=="")) {
if ((am_slice(v_requested,0,4)==="std$")) {
v_id = ("std$"+v_id);
}
if ((v_id!==v_requested)) {
am_error(v_p,("expected module "+am_spelled(v_requested,".")));
}
v_p.am_prefix = (v_id+"$");
const v_owner = $at($get(v_world,"homes"),(v_p).am_home);
$set(v_owner,"prefix",(v_p).am_prefix);
}
if (((am_slice(v_id,0,4)==="std$")||(((v_id!=="")&&(am_arg($uint(2,"arg.arg1"))!==""))&&(am_sibling($check(v_path,"String","sibling.arg1"),(v_id+".am"))===am_sibling(am_arg($uint(2,"arg.arg1")),(v_id+".am")))))) {
am_systemBindings((v_p).am_defs);
}
const v_current = am_Module(v_id,am_list(),false);
am_push($check(v_modules,"List","push.arg1"),v_current);
const v_exports = am_header(v_p,v_modules,v_program);
const v_shared = $at($get(v_world,"homes"),(v_p).am_home);
$set(v_shared,"exports",v_exports);
am_checkParts(v_p,v_program);
let v_i = 0;
while ((v_i<am_len(v_exports))) {
const v_key = $at(v_exports,v_i);
const v_sig = am_find((v_p).am_defs,v_key);
am_checkExport(v_p,v_exports,v_sig,v_key);
am_push((v_current).am_exports,v_sig);
v_i = $int((v_i+1));
}
v_current.am_ready = true;
if ((v_requested==="")) {
v_i = 0;
while ((v_i<am_len((v_current).am_exports))) {
am_push($check($get(v_program,"exports"),"List","push.arg1"),$get($at((v_current).am_exports,v_i),"name"));
v_i = $int((v_i+1));
}
const v_entry = am_find((v_p).am_defs,"main");
const v_legacy = am_find((v_p).am_defs,"Main");
if (((((v_entry!==false)&&am_contains(am_list("fn","algorithm"),$get(v_entry,"kind")))&&(am_len($get(v_entry,"params"))===0))&&(am_find((v_p).am_uses,"main")===false))) {
$set(v_program,"entry","main");
}
else {
if (((((v_legacy!==false)&&am_contains(am_list("fn","algorithm"),$get(v_legacy,"kind")))&&(am_len($get(v_legacy,"params"))===0))&&(am_find((v_p).am_uses,"Main")===false))) {
$set(v_program,"entry","Main");
}
}
}
return v_current;
}
}

function am_concrete(v_f,v_ty,v_key,v_offset){
{
if (((v_ty==="Any")||(v_ty==="List"))) {
am_diagnostic($get(v_f,"path"),am_read($check($get(v_f,"path"),"String","read.arg1")),v_offset,$dynamic("+",$dynamic("+",$get(v_f,"name"),": strict mode requires a concrete type for "),v_key));
}
}
}

function am_inspectNode(v_f,v_node){
{
const v_children = $get(v_node,"args");
const v_kind = $get(v_node,"kind");
let v_label = $get(v_node,"value");
if ((v_label==="")) {
v_label = v_kind;
}
if ((v_kind!=="empty")) {
am_concrete(v_f,$get(v_node,"ty"),v_label,$get(v_node,"offset"));
}
if ((((v_kind==="if")||(v_kind==="while"))||(v_kind==="for"))) {
am_inspectNode(v_f,$at(v_children,0));
am_inspectNodes(v_f,$at(v_children,1));
if ((v_kind!=="for")) {
am_inspectNodes(v_f,$at(v_children,2));
}
}
else {
if ((v_kind==="scope")) {
am_inspectNodes(v_f,$at(v_children,0));
}
else {
if ((v_kind==="set")) {
am_inspectNode(v_f,$at(v_children,1));
}
else {
if ((v_kind==="check")) {
am_inspectNode(v_f,$at(v_children,0));
}
else {
if ((((v_kind==="host")&&($get(v_node,"value")==="call"))&&($get($at(v_children,1),"kind")==="array"))) {
am_inspectNodes(v_f,$get($at(v_children,1),"args"));
}
else {
am_inspectNodes(v_f,v_children);
}
}
}
}
}
}
}

function am_inspectNodes(v_f,v_nodes){
{
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
am_inspectNode(v_f,$at(v_nodes,v_i));
v_i = $int((v_i+1));
}
}
}

function am_checkStrict(v_program){
{
let v_i = 0;
while ((v_i<am_len($get(v_program,"functions")))) {
const v_f = $at($get(v_program,"functions"),v_i);
if (($get(v_f,"name")!==$get(v_program,"entry"))) {
am_concrete(v_f,$get(v_f,"ty"),$get(v_f,"name"),$get(v_f,"offset"));
}
let v_j = 0;
while (((v_j<am_len($get(v_f,"params")))&&($get(v_f,"scan")!=="enum"))) {
am_concrete(v_f,$get($at($get(v_f,"params"),v_j),"ty"),$get($at($get(v_f,"params"),v_j),"name"),$get(v_f,"offset"));
v_j = $int((v_j+1));
}
am_inspectNodes(v_f,$get(v_f,"pre"));
am_inspectNodes(v_f,$get(v_f,"post"));
am_inspectNodes(v_f,$get(v_f,"body"));
v_j = 0;
while ((v_j<am_len($get(v_f,"alternatives")))) {
const v_alt = $at($get(v_f,"alternatives"),v_j);
am_inspectNode(v_f,$get(v_alt,"guard"));
am_inspectNodes(v_f,$get(v_alt,"body"));
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
}
}

function am_gather(v_world,v_program){
{
let v_i = 0;
let v_used = (am_len($get(v_world,"instances"))>0);
while ((v_i<am_len($get(v_world,"types")))) {
const v_def = $at($get(v_world,"types"),v_i);
v_used = (v_used||$check($get(v_def,"made"),"Bool","||"));
if (((($check($get(v_def,"made"),"Bool","&&")&&($get(v_def,"kind")!=="fn"))&&(!am_tupleType($get(v_def,"name"))))&&(!am_openType($get(v_def,"name"))))) {
const v_template = am_find($get(v_world,"templates"),am_typeHead($get(v_def,"name")));
am_readMembers(am_parserOf(v_world,v_template,am_typeParts($get(v_def,"name"))),v_template,am_list());
}
v_i = $int((v_i+1));
}
if ((!v_used)) {
return undefined;
}
v_i = 0;
while ((v_i<am_len($get(v_program,"functions")))) {
const v_f = $at($get(v_program,"functions"),v_i);
am_gatherAll(v_world,v_program,$get(v_f,"pre"));
am_gatherAll(v_world,v_program,$get(v_f,"post"));
am_gatherAll(v_world,v_program,$get(v_f,"body"));
let v_j = 0;
while ((v_j<am_len($get(v_f,"alternatives")))) {
am_gatherNode(v_world,v_program,$get($at($get(v_f,"alternatives"),v_j),"guard"));
am_gatherAll(v_world,v_program,$get($at($get(v_f,"alternatives"),v_j),"body"));
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
am_arrayFunctions(v_world);
}
}

function am_arrayFunctions(v_world){
{
let v_i = 0;
while ((v_i<am_len($get(v_world,"arrays")))) {
const v_place = $at($get(v_world,"arrays"),v_i);
const v_wrong = am_changing(v_world,$get(v_place,"ty"),am_list());
if ((v_wrong!=="")) {
am_diagnostic($get(v_place,"path"),am_read($check($get(v_place,"path"),"String","read.arg1")),$get(v_place,"offset"),("an Array can only hold functions that use data, and one of these uses "+v_wrong));
}
v_i = $int((v_i+1));
}
}
}

function am_changing(v_world,v_ty,v_seen){
{
if (am_typedList(v_ty)) {
return am_changing(v_world,am_element(v_ty),v_seen);
}
const v_def = am_find($get(v_world,"types"),v_ty);
if (((v_def===false)||am_contains(v_seen,v_ty))) {
return "";
}
am_push($check(v_seen,"List","push.arg1"),v_ty);
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
const v_member = $at($get(v_def,"members"),v_i);
let v_fields = am_list(v_member);
if ((($get(v_def,"kind")==="enum")||($get(v_def,"kind")==="fn"))) {
v_fields = $check($get(v_member,"fields"),"List","fields");
}
let v_j = 0;
while ((v_j<am_len(v_fields))) {
if ((!am_holdsData(v_world,$get($at(v_fields,v_j),"ty"),am_list("=>")))) {
return $check($dynamic("+",$dynamic("+",$get($at(v_fields,v_j),"name"),": "),am_typeName($get($at(v_fields,v_j),"ty"))),"String","return");
}
const v_inner = am_changing(v_world,$get($at(v_fields,v_j),"ty"),v_seen);
if ((v_inner!=="")) {
return v_inner;
}
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
return "";
}
}

function am_gatherAll(v_world,v_program,v_nodes){
{
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
am_gatherNode(v_world,v_program,$at(v_nodes,v_i));
v_i = $int((v_i+1));
}
}
}

function am_gatherNode(v_world,v_program,v_e){
{
const v_k = $get(v_e,"kind");
const v_a = $get(v_e,"args");
if ((((v_k==="while")||(v_k==="for"))||(v_k==="if"))) {
am_gatherNode(v_world,v_program,$at(v_a,0));
am_gatherAll(v_world,v_program,$at(v_a,1));
if ((v_k!=="for")) {
am_gatherAll(v_world,v_program,$at(v_a,2));
}
}
else {
if ((v_k==="scope")) {
am_gatherAll(v_world,v_program,$at(v_a,0));
}
else {
if ((v_k==="set")) {
am_gatherNode(v_world,v_program,$at(v_a,1));
}
else {
if ((v_k==="check")) {
am_gatherNode(v_world,v_program,$at(v_a,0));
}
else {
if ((v_k==="match")) {
am_gatherNode(v_world,v_program,$at(v_a,0));
let v_i = 0;
while ((v_i<am_len($at(v_a,1)))) {
am_gatherAll(v_world,v_program,$get($at($at(v_a,1),v_i),"nodes"));
v_i = $int((v_i+1));
}
}
else {
if ((v_k==="closure")) {
const v_def = am_find($get(v_world,"types"),$get(v_e,"ty"));
if ((am_find($get(v_def,"members"),$get(v_e,"value"))===false)) {
am_push($check($get(v_def,"members"),"List","push.arg1"),am_Variant($check($get(v_e,"value"),"String","Variant.name"),$check($at(v_a,1),"List","Variant.fields"),am_len($get(v_def,"members"))));
if ((($at(v_a,0)!==false)&&(am_find($get(v_program,"functions"),$get(v_e,"value"))===false))) {
am_push($check($get(v_program,"functions"),"List","push.arg1"),$at(v_a,0));
}
}
am_instantiate(v_world,v_program,$get(v_e,"value"));
}
else {
if ((v_k==="inspect")) {
if ((am_len(v_a)===0)) {
am_push($check(v_a,"List","push.arg1"),am_familyValue(v_world,v_program,v_e));
}
am_gatherAll(v_world,v_program,v_a);
}
else {
if ((v_k==="call")) {
am_instantiate(v_world,v_program,$get(v_e,"value"));
}
am_gatherAll(v_world,v_program,v_a);
}
}
}
}
}
}
}
}
}

function am_instantiate(v_world,v_program,v_id){
{
if (($at(v_id,$int((am_len(v_id)-1)))!==">")) {
return undefined;
}
const v_item = am_find($get(v_world,"instances"),v_id);
if (((v_item===false)||$check($get(v_item,"ready"),"Bool","||"))) {
return undefined;
}
$set(v_item,"ready",true);
am_push($check($get(v_program,"functions"),"List","push.arg1"),am_functionDef(am_parserOf(v_world,$get(v_item,"template"),$get(v_item,"types"))));
}
}

class $type_Shape extends $Record {constructor(v_name,v_parts){super();this.am_name=v_name;this.am_parts=v_parts;}}
$define($type_Shape,"Shape",{am_parts:"Any"});
function am_Shape(v_name,v_parts){return new $type_Shape(v_name,v_parts);}

function am_listCore(v_item){
{
if ((am_integral(v_item)||(v_item==="Bool"))) {
return "IntBuffer";
}
if (am_numeric(v_item)) {
return "NumBuffer";
}
return "Vec";
}
}

function am_pieces(v_l,v_ty){
{
const v_known = am_find($get(v_l,"shapes"),v_ty);
if ((v_known!==false)) {
if (($get(v_known,"parts")===false)) {
am_fail((am_typeName(v_ty)+" contains itself"));
}
return $check($get(v_known,"parts"),"List","return");
}
const v_shape = am_Shape($check(v_ty,"String","Shape.name"),false);
am_push($check($get(v_l,"shapes"),"List","push.arg1"),v_shape);
const v_parts = am_list();
const v_def = am_find($get($get(v_l,"world"),"types"),v_ty);
if (((v_def!==false)&&($get(v_def,"kind")==="struct"))) {
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
const v_field = $at($get(v_def,"members"),v_i);
const v_inner = am_pieces(v_l,$get(v_field,"ty"));
let v_j = 0;
while ((v_j<am_len(v_inner))) {
am_push(v_parts,am_Binding($check($dynamic("+",$dynamic("+","$",$get(v_field,"name")),$get($at(v_inner,v_j),"name")),"String","Binding.name"),$check($get($at(v_inner,v_j),"ty"),"String","Binding.ty"),false));
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
}
else {
if (am_listed(v_ty)) {
const v_inner = am_pieces(v_l,am_element(v_ty));
let v_j = 0;
while ((v_j<am_len(v_inner))) {
am_push(v_parts,am_Binding($check($get($at(v_inner,v_j),"name"),"String","Binding.name"),am_listCore($get($at(v_inner,v_j),"ty")),false));
v_j = $int((v_j+1));
}
}
else {
am_push(v_parts,am_Binding("",am_coreType(v_l,v_ty),false));
}
}
if ((am_len(v_parts)>200)) {
am_fail((am_typeName(v_ty)+" has more than 200 values"));
}
$set(v_shape,"parts",v_parts);
return v_parts;
}
}

function am_spread(v_l,v_items){
{
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_items))) {
const v_parts = am_pieces(v_l,$get($at(v_items,v_i),"ty"));
let v_j = 0;
while ((v_j<am_len(v_parts))) {
am_push(v_out,am_Binding($check($dynamic("+",$get($at(v_items,v_i),"name"),$get($at(v_parts,v_j),"name")),"String","Binding.name"),$check($get($at(v_parts,v_j),"ty"),"String","Binding.ty"),$check($get($at(v_items,v_i),"writable"),"Bool","Binding.writable")));
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_coreType(v_l,v_ty){
{
if (am_typedList(v_ty)) {
return ("List:"+am_coreType(v_l,am_element(v_ty)));
}
if (am_fallible(v_ty)) {
return ((("Result|"+am_coreType(v_l,am_payloadType(v_ty,true)))+"|")+am_coreType(v_l,am_payloadType(v_ty,false)));
}
if (am_listed(v_ty)) {
if (am_inPieces($get(v_l,"world"),v_ty)) {
return am_boxed(v_l,v_ty);
}
return am_listCore(am_coreType(v_l,am_element(v_ty)));
}
if (am_primitive(v_ty)) {
return $check(v_ty,"String","return");
}
const v_def = am_find($get($get(v_l,"world"),"types"),v_ty);
if (((v_def!==false)&&($get(v_def,"kind")==="struct"))) {
return am_boxed(v_l,v_ty);
}
if ((((v_def!==false)&&($get(v_def,"kind")!=="record"))&&am_plainEnum(v_def))) {
return "N";
}
return am_plainName(v_ty);
}
}

function am_boxed(v_l,v_ty){
{
let v_id = v_ty;
if (am_listed(v_ty)) {
v_id = (("List<"+am_element(v_ty))+">");
}
v_id = am_plainName(v_id);
if ((am_find($get(v_l,"extras"),v_id)===false)) {
const v_fields = am_list();
const v_parts = am_pieces(v_l,v_ty);
let v_i = 0;
while ((v_i<am_len(v_parts))) {
am_push(v_fields,am_Binding($check(am_slice($get($at(v_parts,v_i),"name"),1,am_len($get($at(v_parts,v_i),"name"))),"String","Binding.name"),$check($get($at(v_parts,v_i),"ty"),"String","Binding.ty"),false));
v_i = $int((v_i+1));
}
am_push($check($get(v_l,"extras"),"List","push.arg1"),am_Fn($check($get(v_l,"path"),"String","Fn.path"),$uint(0,"Fn.offset"),$check(v_id,"String","Fn.name"),"record",v_fields,$check(v_id,"String","Fn.ty"),am_list(),am_list(),am_list(),am_list(),"enum"));
}
return $check(v_id,"String","return");
}
}

function am_plainName(v_id){
{
if (((v_id==="")||($at(v_id,$int((am_len(v_id)-1)))!==">"))) {
return $check(v_id,"String","return");
}
const v_marks = "<,>:|";
let v_out = "";
let v_i = 0;
while ((v_i<am_len(v_id))) {
let v_j = 0;
while (((v_j<(v_marks).length)&&($index(v_marks,v_j)!==$at(v_id,v_i)))) {
v_j = $int((v_j+1));
}
if ((v_j<(v_marks).length)) {
v_out = ((v_out+"$")+am_text(v_j));
}
else {
v_out = $check($dynamic("+",v_out,$at(v_id,v_i)),"String","out");
}
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_emptyValue(v_at,v_ty){
{
if (am_integral(v_ty)) {
return am_numeral(v_at,0);
}
if (am_wideInteger(v_ty)) {
return am_Expr($check(v_at,"N","Expr.offset"),"wide",$check(v_ty,"String","Expr.ty"),"0",am_list());
}
if (am_numeric(v_ty)) {
return am_Expr($check(v_at,"N","Expr.offset"),"literal","Number","0.0",am_list());
}
if ((v_ty==="Bool")) {
return am_Expr($check(v_at,"N","Expr.offset"),"literal","Bool","false",am_list());
}
if (am_textual(v_ty)) {
return am_Expr($check(v_at,"N","Expr.offset"),"literal","String","\"\"",am_list());
}
if (am_typedList(v_ty)) {
return am_Expr($check(v_at,"N","Expr.offset"),"array",$check(v_ty,"String","Expr.ty"),"",am_list());
}
return am_Expr($check(v_at,"N","Expr.offset"),"empty",$check(v_ty,"String","Expr.ty"),"",am_list());
}
}

function am_reaches(v_l,v_from,v_to,v_seen){
{
if ((((v_from===v_to)||(v_from==="Any"))||(v_from==="List"))) {
return true;
}
if (am_contains(v_seen,v_from)) {
return false;
}
am_push($check(v_seen,"List","push.arg1"),v_from);
if (am_listed(v_from)) {
return am_reaches(v_l,am_element(v_from),v_to,v_seen);
}
const v_def = am_find($get($get(v_l,"world"),"types"),v_from);
if ((v_def===false)) {
return false;
}
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
const v_member = $at($get(v_def,"members"),v_i);
let v_fields = am_list(v_member);
if ((($get(v_def,"kind")==="enum")||($get(v_def,"kind")==="fn"))) {
v_fields = $check($get(v_member,"fields"),"List","fields");
}
let v_j = 0;
while ((v_j<am_len(v_fields))) {
if (am_reaches(v_l,$get($at(v_fields,v_j),"ty"),v_to,v_seen)) {
return true;
}
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
return false;
}
}

class $type_Lower extends $Record {constructor(v_world,v_functions,v_extras,v_shapes,v_out,v_steps,v_serial,v_path,v_renamed,v_inside,v_judged){super();this.am_world=v_world;this.am_functions=v_functions;this.am_extras=v_extras;this.am_shapes=v_shapes;this.am_out=v_out;this.am_steps=v_steps;this.am_serial=v_serial;this.am_path=v_path;this.am_renamed=v_renamed;this.am_inside=v_inside;this.am_judged=v_judged;}}
$define($type_Lower,"Lower",{am_out:"List",am_steps:"Any",am_serial:"Z",am_path:"String"});
function am_Lower(v_world,v_functions,v_extras,v_shapes,v_out,v_steps,v_serial,v_path,v_renamed,v_inside,v_judged){return new $type_Lower(v_world,v_functions,v_extras,v_shapes,v_out,v_steps,v_serial,v_path,v_renamed,v_inside,v_judged);}

class $type_Renamed extends $Record {constructor(v_name,v_parts){super();this.am_name=v_name;this.am_parts=v_parts;}}
$define($type_Renamed,"Renamed",{});
function am_Renamed(v_name,v_parts){return new $type_Renamed(v_name,v_parts);}

function am_put(v_l,v_node){
{
am_push($check($get(v_l,"out"),"List","push.arg1"),v_node);
}
}

function am_numeral(v_at,v_n){
{
return am_Expr($check(v_at,"N","Expr.offset"),"literal","N",am_text(v_n),am_list());
}
}

function am_node2(v_at,v_ty,v_op,v_a,v_b){
{
return am_Expr($check(v_at,"N","Expr.offset"),"binary",$check(v_ty,"String","Expr.ty"),$check(v_op,"String","Expr.value"),am_list(v_a,v_b));
}
}

function am_fresh(v_l){
{
$set(v_l,"serial",$dynamic("+",$get(v_l,"serial"),1));
return ("t$$"+am_text($get(v_l,"serial")));
}
}

function am_stable(v_e){
{
return am_contains(am_list("var","literal","wide","constant","empty"),$get(v_e,"kind"));
}
}

function am_keep(v_l,v_e){
{
return am_keepPiece(v_l,v_e,"");
}
}

function am_keepPiece(v_l,v_e,v_suffix){
{
if (am_stable(v_e)) {
return $check(v_e,"Expr","return");
}
const v_id = $dynamic("+",am_fresh(v_l),v_suffix);
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"const",$check($get(v_e,"ty"),"String","Expr.ty"),$check(v_id,"String","Expr.value"),am_list(v_e)));
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"var",$check($get(v_e,"ty"),"String","Expr.ty"),$check(v_id,"String","Expr.value"),am_list());
}
}

function am_keepAll(v_l,v_args){
{
const v_kept = am_list();
let v_i = 0;
while ((v_i<am_len(v_args))) {
am_push(v_kept,am_keep(v_l,$at(v_args,v_i)));
v_i = $int((v_i+1));
}
return v_kept;
}
}

function am_putAll(v_l,v_nodes){
{
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
am_put(v_l,$at(v_nodes,v_i));
v_i = $int((v_i+1));
}
}
}

function am_plainCall(v_id){
{
return am_contains(am_list("len","min","max","abs","floor","sqrt","half"),v_id);
}
}

function am_quiet(v_e){
{
if (am_stable(v_e)) {
return true;
}
if (($get(v_e,"kind")==="check")) {
return am_quiet($at($get(v_e,"args"),0));
}
if ((($get(v_e,"kind")==="host")&&(!am_contains(am_list("intAt","numAt","codeUnit","load","loadReal"),$get(v_e,"value"))))) {
return false;
}
if ((($get(v_e,"kind")==="call")&&(!am_plainCall($get(v_e,"value"))))) {
return false;
}
if ((!am_contains(am_list("host","call","field","at","binary","unary","cases"),$get(v_e,"kind")))) {
return false;
}
return am_quietAll($get(v_e,"args"));
}
}

function am_quietAll(v_items){
{
let v_i = 0;
while ((v_i<am_len(v_items))) {
if ((!am_quiet($at(v_items,v_i)))) {
return false;
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_harmless(v_e){
{
if (am_stable(v_e)) {
return true;
}
if (($get(v_e,"kind")==="field")) {
return am_harmless($at($get(v_e,"args"),0));
}
return ((($get(v_e,"kind")==="at")||($get(v_e,"kind")==="host"))&&am_quiet(v_e));
}
}

class $type_Apart extends $Record {constructor(v_values,v_before){super();this.am_values=v_values;this.am_before=v_before;}}
$define($type_Apart,"Apart",{});
function am_Apart(v_values,v_before){return new $type_Apart(v_values,v_before);}

function am_apart(v_l,v_e){
{
const v_outer = $get(v_l,"out");
const v_before = am_list();
$set(v_l,"out",v_before);
const v_values = am_lowerParts(v_l,v_e);
$set(v_l,"out",v_outer);
return am_Apart(v_values,v_before);
}
}

function am_lowerArgs(v_l,v_args){
{
let v_done = am_list();
let v_i = 0;
while ((v_i<am_len(v_args))) {
const v_next = am_apart(v_l,$at(v_args,v_i));
if ((am_len((v_next).am_before)>0)) {
v_done = am_keepAll(v_l,v_done);
am_putAll(v_l,(v_next).am_before);
}
let v_j = 0;
while ((v_j<am_len((v_next).am_values))) {
am_push(v_done,$at((v_next).am_values,v_j));
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
return v_done;
}
}

function am_blanks(v_l,v_at,v_ty){
{
const v_parts = am_pieces(v_l,v_ty);
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_parts))) {
const v_id = am_fresh(v_l);
am_put(v_l,am_Expr($check(v_at,"N","Expr.offset"),"let",$check($get($at(v_parts,v_i),"ty"),"String","Expr.ty"),v_id,am_list(am_emptyValue(v_at,$get($at(v_parts,v_i),"ty")))));
am_push(v_out,am_Expr($check(v_at,"N","Expr.offset"),"var",$check($get($at(v_parts,v_i),"ty"),"String","Expr.ty"),v_id,am_list()));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_fill(v_l,v_targets,v_values){
{
let v_i = 0;
while ((v_i<am_len(v_targets))) {
am_put(v_l,am_Expr($check($get($at(v_values,v_i),"offset"),"N","Expr.offset"),"assign",$check($get($at(v_targets,v_i),"ty"),"String","Expr.ty"),$check($get($at(v_targets,v_i),"value"),"String","Expr.value"),am_list($at(v_values,v_i))));
v_i = $int((v_i+1));
}
}
}

function am_lowerCases(v_l,v_e){
{
const v_parts = am_list();
let v_simple = (!am_inPieces($get(v_l,"world"),$get(v_e,"ty")));
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
const v_part = am_apart(v_l,$at($get(v_e,"args"),v_i));
if ((v_i===0)) {
am_putAll(v_l,(v_part).am_before);
}
else {
if ((am_len((v_part).am_before)>0)) {
v_simple = false;
}
}
am_push(v_parts,v_part);
v_i = $int((v_i+1));
}
if (v_simple) {
const v_args = am_list();
v_i = 0;
while ((v_i<am_len(v_parts))) {
am_push(v_args,$at($get($at(v_parts,v_i),"values"),0));
v_i = $int((v_i+1));
}
return am_list(am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"cases",am_coreType(v_l,$get(v_e,"ty")),"",v_args));
}
const v_first = am_keep(v_l,$at($get($at(v_parts,0),"values"),0));
const v_targets = am_blanks(v_l,$get(v_e,"offset"),$get(v_e,"ty"));
v_i = $int((am_len(v_parts)-1));
let v_chain = am_chosen(v_l,$at(v_parts,v_i),v_targets);
while ((v_i>0)) {
v_i = $int((v_i-2));
const v_test = $at(v_parts,v_i);
let v_condition = $at($get(v_test,"values"),0);
if ((v_i===0)) {
v_condition = v_first;
}
const v_branchNode = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"if","Unit","",am_list(v_condition,am_chosen(v_l,$at(v_parts,$int((v_i+1))),v_targets),v_chain));
v_chain = am_list();
if ((v_i>0)) {
let v_j = 0;
while ((v_j<am_len($get(v_test,"before")))) {
am_push(v_chain,$at($get(v_test,"before"),v_j));
v_j = $int((v_j+1));
}
}
am_push(v_chain,v_branchNode);
}
am_putAll(v_l,v_chain);
return v_targets;
}
}

function am_chosen(v_l,v_part,v_targets){
{
const v_outer = $get(v_l,"out");
const v_lines = am_list();
$set(v_l,"out",v_lines);
am_putAll(v_l,$get(v_part,"before"));
am_fill(v_l,v_targets,$get(v_part,"values"));
$set(v_l,"out",v_outer);
return v_lines;
}
}

function am_lowerLogic(v_l,v_e){
{
const v_left = am_lowerExpr(v_l,$at($get(v_e,"args"),0));
const v_right = am_apart(v_l,$at($get(v_e,"args"),1));
if ((am_len((v_right).am_before)===0)) {
return am_node2($get(v_e,"offset"),$get(v_e,"ty"),$get(v_e,"value"),v_left,$at((v_right).am_values,0));
}
const v_id = am_fresh(v_l);
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"let","Bool",v_id,am_list(v_left)));
const v_result = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"var","Bool",v_id,am_list());
const v_more = am_chosen(v_l,v_right,am_list(v_result));
if (($get(v_e,"value")==="&&")) {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"if","Unit","",am_list(v_result,v_more,am_list())));
}
else {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"if","Unit","",am_list(v_result,am_list(),v_more)));
}
return v_result;
}
}

function am_lowerLet(v_l,v_e){
{
const v_values = am_lowerParts(v_l,$at($get(v_e,"args"),0));
const v_count = am_len($get(v_l,"renamed"));
if (((!am_inPieces($get(v_l,"world"),$get($at($get(v_e,"args"),0),"ty")))&&(!am_inPieces($get(v_l,"world"),$get(v_e,"ty"))))) {
const v_inner = am_apart(v_l,$at($get(v_e,"args"),1));
if ((am_len((v_inner).am_before)===0)) {
return am_list(am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"letIn",am_coreType(v_l,$get(v_e,"ty")),$check($get(v_e,"value"),"String","Expr.value"),am_list($at(v_values,0),$at((v_inner).am_values,0))));
}
}
am_push($check($get(v_l,"renamed"),"List","push.arg1"),am_Renamed($check($get(v_e,"value"),"String","Renamed.name"),am_keepAll(v_l,v_values)));
const v_result = am_keepAll(v_l,am_lowerParts(v_l,$at($get(v_e,"args"),1)));
while ((am_len($get(v_l,"renamed"))>v_count)) {
am_pop($check($get(v_l,"renamed"),"List","pop.arg1"));
}
return v_result;
}
}

function am_lowerEqual(v_l,v_e){
{
let v_parts = am_lowerArgs(v_l,$get(v_e,"args"));
if ((!am_quietAll(v_parts))) {
v_parts = am_keepAll(v_l,v_parts);
}
const v_n = am_half(am_len(v_parts));
let v_same = am_samePart($get(v_e,"offset"),$at(v_parts,0),$at(v_parts,v_n));
let v_i = 1;
while ((v_i<v_n)) {
v_same = am_node2($get(v_e,"offset"),"Bool","&&",v_same,am_samePart($get(v_e,"offset"),$at(v_parts,v_i),$at(v_parts,$int((v_n+v_i)))));
v_i = $int((v_i+1));
}
if (($get(v_e,"value")==="!=")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"unary","Bool","!",am_list(v_same));
}
return v_same;
}
}

function am_samePart(v_at,v_a,v_b){
{
if (am_wideInteger($get(v_a,"ty"))) {
return am_Expr($check(v_at,"N","Expr.offset"),"wideOp","Bool","==",am_list(v_a,v_b));
}
return am_node2(v_at,"Bool","==",v_a,v_b);
}
}

function am_named(v_l,v_e){
{
const v_other = am_find($get(v_l,"renamed"),$get(v_e,"value"));
if ((v_other!==false)) {
return $check($get(v_other,"parts"),"List","return");
}
const v_parts = am_pieces(v_l,$get(v_e,"ty"));
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_parts))) {
am_push(v_out,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"var",$check($get($at(v_parts,v_i),"ty"),"String","Expr.ty"),$check($dynamic("+",$get(v_e,"value"),$get($at(v_parts,v_i),"name")),"String","Expr.value"),$check($get(v_e,"args"),"List","Expr.args")));
v_i = $int((v_i+1));
}
return v_out;
}
}

class $type_Path extends $Record {constructor(v_root,v_name){super();this.am_root=v_root;this.am_name=v_name;}}
$define($type_Path,"Path",{});
function am_Path(v_root,v_name){return new $type_Path(v_root,v_name);}

function am_pathOf(v_l,v_e){
{
let v_root = v_e;
let v_id = "";
while ((($get(v_root,"kind")==="field")&&am_inPieces($get(v_l,"world"),$get($at($get(v_root,"args"),0),"ty")))) {
v_id = $check($dynamic("+",$dynamic("+","$",$get(v_root,"value")),v_id),"String","id");
v_root = $at($get(v_root,"args"),0);
}
return am_Path($check(v_root,"Expr","Path.root"),v_id);
}
}

function am_onPath(v_id,v_path){
{
return (((v_path==="")||(v_id===v_path))||(am_slice(v_id,0,$int((am_len(v_path)+1)))===$dynamic("+",v_path,"$")));
}
}

function am_alongPath(v_parts,v_names,v_path){
{
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_parts))) {
if (am_onPath($get($at(v_names,v_i),"name"),v_path)) {
am_push(v_out,$at(v_parts,v_i));
}
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_fieldParts(v_l,v_e){
{
const v_owner = $at($get(v_e,"args"),0);
const v_out = am_list();
let v_i = 0;
if (am_inPieces($get(v_l,"world"),$get(v_owner,"ty"))) {
const v_path = am_pathOf(v_l,v_e);
if (((((v_path).am_root).am_kind==="at")&&am_listed($get($at(((v_path).am_root).am_args,0),"ty")))) {
return am_elementParts(v_l,(v_path).am_root,(v_path).am_name);
}
let v_parts = am_lowerParts(v_l,(v_path).am_root);
let v_whole = true;
while ((v_i<am_len(v_parts))) {
v_whole = (v_whole&&am_harmless($at(v_parts,v_i)));
v_i = $int((v_i+1));
}
if ((!v_whole)) {
v_parts = am_keepAll(v_l,v_parts);
}
return am_alongPath(v_parts,am_pieces(v_l,((v_path).am_root).am_ty),(v_path).am_name);
}
let v_from = am_lowerExpr(v_l,v_owner);
const v_parts = am_pieces(v_l,$get(v_e,"ty"));
if ((am_len(v_parts)>1)) {
v_from = am_keep(v_l,v_from);
}
while ((v_i<am_len(v_parts))) {
am_push(v_out,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"field",$check($get($at(v_parts,v_i),"ty"),"String","Expr.ty"),$check($dynamic("+",$get(v_e,"value"),$get($at(v_parts,v_i),"name")),"String","Expr.value"),am_list(v_from)));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_unboxed(v_l,v_e){
{
const v_ty = am_coreType(v_l,$get(v_e,"ty"));
let v_args = am_list();
if (($get(v_e,"kind")==="check")) {
v_args = am_list(am_lowerExpr(v_l,$at($get(v_e,"args"),0)),v_ty);
}
else {
v_args = am_lowerArgs(v_l,$get(v_e,"args"));
}
return am_unpacked(v_l,$get(v_e,"ty"),am_keep(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check($get(v_e,"kind"),"String","Expr.kind"),v_ty,$check($get(v_e,"value"),"String","Expr.value"),v_args)));
}
}

function am_unpacked(v_l,v_ty,v_whole){
{
const v_parts = am_pieces(v_l,v_ty);
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_parts))) {
am_push(v_out,am_Expr($check($get(v_whole,"offset"),"N","Expr.offset"),"field",$check($get($at(v_parts,v_i),"ty"),"String","Expr.ty"),$check(am_slice($get($at(v_parts,v_i),"name"),1,am_len($get($at(v_parts,v_i),"name"))),"String","Expr.value"),am_list(v_whole)));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_lowerParts(v_l,v_e){
{
const v_k = $get(v_e,"kind");
if ((v_k==="var")) {
return am_named(v_l,v_e);
}
if ((v_k==="field")) {
return am_fieldParts(v_l,v_e);
}
if ((v_k==="cases")) {
return am_lowerCases(v_l,v_e);
}
if ((v_k==="match")) {
return am_lowerMatchValue(v_l,v_e);
}
if ((v_k==="inspect")) {
return am_lowerParts(v_l,$at($get(v_e,"args"),0));
}
if ((v_k==="letIn")) {
return am_lowerLet(v_l,v_e);
}
if (((v_k==="at")&&am_listed($get($at($get(v_e,"args"),0),"ty")))) {
return am_elementParts(v_l,v_e,"");
}
if (((v_k==="array")&&am_listed($get(v_e,"ty")))) {
return am_listMade(v_l,v_e);
}
if (((v_k==="invoke")&&($get(v_e,"ty")!=="Unit"))) {
return am_received(v_l,$get(v_e,"offset"),$get(v_e,"ty"),am_lowerInvoke(v_l,v_e));
}
if ((!am_inPieces($get(v_l,"world"),$get(v_e,"ty")))) {
return am_list(am_lowerExpr(v_l,v_e));
}
if ((v_k==="call")) {
return am_lowerCallParts(v_l,v_e);
}
if ((v_k==="empty")) {
return am_blanks(v_l,$get(v_e,"offset"),$get(v_e,"ty"));
}
return am_unboxed(v_l,v_e);
}
}

function am_lowerExpr(v_l,v_e){
{
const v_k = $get(v_e,"kind");
if ((((v_k==="literal")||(v_k==="wide"))||(v_k==="constant"))) {
return $check(v_e,"Expr","return");
}
if (am_inPieces($get(v_l,"world"),$get(v_e,"ty"))) {
const v_id = am_coreType(v_l,$get(v_e,"ty"));
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"call",v_id,v_id,am_lowerParts(v_l,v_e));
}
if (am_contains(am_list("var","field","cases","match","letIn"),v_k)) {
return $check($at(am_lowerParts(v_l,v_e),0),"Expr","return");
}
if ((((v_k==="at")&&am_listed($get($at($get(v_e,"args"),0),"ty")))||((v_k==="array")&&am_listed($get(v_e,"ty"))))) {
return $check($at(am_lowerParts(v_l,v_e),0),"Expr","return");
}
if ((v_k==="empty")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),am_coreType(v_l,$get(v_e,"ty")),$check($get(v_e,"value"),"String","Expr.value"),$check($get(v_e,"args"),"List","Expr.args"));
}
if ((v_k==="box")) {
return am_lowerExpr(v_l,$at($get(v_e,"args"),0));
}
if ((v_k==="check")) {
const v_ty = am_coreType(v_l,$at($get(v_e,"args"),1));
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),am_coreType(v_l,$get(v_e,"ty")),$check($get(v_e,"value"),"String","Expr.value"),am_list(am_lowerExpr(v_l,$at($get(v_e,"args"),0)),v_ty));
}
if ((v_k==="variant")) {
return am_lowerVariant(v_l,v_e);
}
if ((v_k==="closure")) {
return am_lowerClosure(v_l,v_e);
}
if ((v_k==="invoke")) {
return am_lowerInvoke(v_l,v_e);
}
if ((((v_k==="call")&&(am_len($get(v_e,"args"))>0))&&am_listed($get($at($get(v_e,"args"),0),"ty")))) {
const v_own = am_lowerListCall(v_l,v_e);
if ((v_own!==false)) {
return $check(v_own,"Expr","return");
}
}
if (((v_k==="host")&&($get(v_e,"value")==="cut"))) {
return am_lowerCut(v_l,v_e);
}
if ((v_k==="call")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),am_coreType(v_l,$get(v_e,"ty")),am_plainName($get(v_e,"value")),am_lowerArgs(v_l,$get(v_e,"args")));
}
if ((v_k==="array")) {
const v_items = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
if (am_inPieces($get(v_l,"world"),$get($at($get(v_e,"args"),v_i),"ty"))) {
am_push(v_items,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"box","Any","",am_list($at($get(v_e,"args"),v_i))));
}
else {
am_push(v_items,$at($get(v_e,"args"),v_i));
}
v_i = $int((v_i+1));
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),am_coreType(v_l,$get(v_e,"ty")),"",am_lowerArgs(v_l,v_items));
}
if (((v_k==="binary")&&(($get(v_e,"value")==="&&")||($get(v_e,"value")==="||")))) {
return am_lowerLogic(v_l,v_e);
}
if (((v_k==="binary")&&am_inPieces($get(v_l,"world"),$get($at($get(v_e,"args"),0),"ty")))) {
return am_lowerEqual(v_l,v_e);
}
if ((v_k==="enumIndex")) {
return am_lowerExpr(v_l,$at($get(v_e,"args"),0));
}
if ((v_k==="enumAll")) {
return am_enumTable(v_l,v_e,am_element($get(v_e,"ty")),"all");
}
if ((v_k==="enumText")) {
const v_names = am_enumTable(v_l,v_e,$get($at($get(v_e,"args"),0),"ty"),"names");
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"at","String","",am_list(v_names,am_lowerExpr(v_l,$at($get(v_e,"args"),0))));
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),am_coreType(v_l,$get(v_e,"ty")),$check($get(v_e,"value"),"String","Expr.value"),am_lowerArgs(v_l,$get(v_e,"args")));
}
}

function am_lowerLines(v_l,v_nodes){
{
const v_outer = $get(v_l,"out");
const v_lines = am_list();
$set(v_l,"out",v_lines);
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
am_lowerLine(v_l,$at(v_nodes,v_i));
v_i = $int((v_i+1));
}
$set(v_l,"out",v_outer);
return v_lines;
}
}

function am_lowerLoop(v_l,v_e){
{
const v_a = $get(v_e,"args");
const v_outerSteps = $get(v_l,"steps");
const v_test = am_apart(v_l,$at(v_a,0));
let v_steps = am_lowerLines(v_l,$at(v_a,2));
$set(v_l,"steps",false);
if ((!am_plainSteps(v_steps))) {
$set(v_l,"steps",$at(v_a,2));
v_steps = am_list();
}
let v_body = am_lowerLines(v_l,$at(v_a,1));
if (($get(v_l,"steps")!==false)) {
v_body = am_list(am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"scope","Unit","",am_list(v_body)));
am_push(v_body,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"scope","Unit","",am_list(am_lowerLines(v_l,$get(v_l,"steps")))));
}
$set(v_l,"steps",v_outerSteps);
if ((am_len((v_test).am_before)===0)) {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"while","Unit","",am_list($at((v_test).am_values,0),v_body,v_steps)));
return undefined;
}
const v_lines = (v_test).am_before;
am_push(v_lines,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"if","Unit","",am_list($at((v_test).am_values,0),am_list(),am_list(am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"break","Unit","",am_list())))));
am_push(v_lines,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"scope","Unit","",am_list(v_body)));
const v_always = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"literal","Bool","true",am_list());
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"while","Unit","",am_list(v_always,v_lines,v_steps)));
}
}

function am_plainSteps(v_steps){
{
let v_i = 0;
while ((v_i<am_len(v_steps))) {
if ((($get($at(v_steps,v_i),"kind")!=="assign")&&($get($at(v_steps,v_i),"kind")!=="set"))) {
return false;
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_lowerLine(v_l,v_e){
{
const v_k = $get(v_e,"kind");
const v_a = $get(v_e,"args");
const v_ty = am_coreType(v_l,$get(v_e,"ty"));
if ((v_k==="while")) {
am_lowerLoop(v_l,v_e);
}
else {
if ((v_k==="match")) {
am_lowerMatch(v_l,v_e,am_list());
}
else {
if ((v_k==="if")) {
const v_test = am_lowerExpr(v_l,$at(v_a,0));
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),v_ty,"",am_list(v_test,am_lowerLines(v_l,$at(v_a,1)),am_lowerLines(v_l,$at(v_a,2)))));
}
else {
if (((v_k==="for")&&(am_listed($get($at(v_a,0),"ty"))||($get($at(v_a,0),"ty")==="Bytes")))) {
am_lowerEach(v_l,v_e);
}
else {
if ((v_k==="for")) {
const v_items = am_lowerExpr(v_l,$at(v_a,0));
const v_outerSteps = $get(v_l,"steps");
$set(v_l,"steps",false);
if (am_inPieces($get(v_l,"world"),$get(v_e,"ty"))) {
const v_id = am_fresh(v_l);
const v_parts = am_unpacked(v_l,$get(v_e,"ty"),am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"var",v_ty,v_id,am_list()));
const v_shape = am_pieces(v_l,$get(v_e,"ty"));
const v_body = am_list();
let v_i = 0;
while ((v_i<am_len(v_parts))) {
am_push(v_body,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"const",$check($get($at(v_shape,v_i),"ty"),"String","Expr.ty"),$check($dynamic("+",$get(v_e,"value"),$get($at(v_shape,v_i),"name")),"String","Expr.value"),am_list($at(v_parts,v_i))));
v_i = $int((v_i+1));
}
const v_rest = am_lowerLines(v_l,$at(v_a,1));
v_i = 0;
while ((v_i<am_len(v_rest))) {
am_push(v_body,$at(v_rest,v_i));
v_i = $int((v_i+1));
}
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),v_ty,v_id,am_list(v_items,v_body)));
}
else {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),v_ty,$check($get(v_e,"value"),"String","Expr.value"),am_list(v_items,am_lowerLines(v_l,$at(v_a,1)))));
}
$set(v_l,"steps",v_outerSteps);
}
else {
if ((v_k==="scope")) {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),v_ty,"",am_list(am_lowerLines(v_l,$at(v_a,0)))));
}
else {
if (((v_k==="break")||(v_k==="continue"))) {
if (((v_k==="continue")&&($get(v_l,"steps")!==false))) {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"scope","Unit","",am_list(am_lowerLines(v_l,$get(v_l,"steps")))));
}
am_put(v_l,v_e);
}
else {
if ((((v_k==="set")||(v_k==="assign"))||(v_k==="store"))) {
am_lowerStore(v_l,v_e);
}
else {
if ((v_k==="return")) {
am_lowerReturn(v_l,v_e);
}
else {
if (((v_k==="const")||(v_k==="let"))) {
const v_values = am_lowerParts(v_l,$at(v_a,0));
const v_parts = am_pieces(v_l,$get(v_e,"ty"));
let v_i = 0;
while ((v_i<am_len(v_parts))) {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get($at(v_parts,v_i),"ty"),"String","Expr.ty"),$check($dynamic("+",$get(v_e,"value"),$get($at(v_parts,v_i),"name")),"String","Expr.value"),am_list($at(v_values,v_i))));
v_i = $int((v_i+1));
}
}
else {
if (am_inPieces($get(v_l,"world"),$get($at(v_a,0),"ty"))) {
const v_values = am_lowerParts(v_l,$at(v_a,0));
let v_i = 0;
while ((v_i<am_len(v_values))) {
if ((!am_stable($at(v_values,v_i)))) {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"eval",$check($get($at(v_values,v_i),"ty"),"String","Expr.ty"),"",am_list($at(v_values,v_i))));
}
v_i = $int((v_i+1));
}
}
else {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),v_ty,$check($get(v_e,"value"),"String","Expr.value"),am_list(am_lowerExpr(v_l,$at(v_a,0)))));
}
}
}
}
}
}
}
}
}
}
}
}
}

function am_slotKind(v_core){
{
if (am_integral(v_core)) {
return "z";
}
if (am_numeric(v_core)) {
return "r";
}
if ((v_core==="Bool")) {
return "b";
}
if (am_textual(v_core)) {
return "s";
}
return "a";
}
}

function am_slotType(v_kind){
{
if ((v_kind==="z")) {
return "Z";
}
if ((v_kind==="r")) {
return "R";
}
if ((v_kind==="b")) {
return "Bool";
}
if ((v_kind==="s")) {
return "String";
}
return "Any";
}
}

function am_slotNames(v_parts){
{
const v_names = am_list();
let v_i = 0;
while ((v_i<am_len(v_parts))) {
const v_kind = am_slotKind($get($at(v_parts,v_i),"ty"));
let v_n = 0;
while (am_contains(v_names,(v_kind+am_text(v_n)))) {
v_n = $int((v_n+1));
}
am_push(v_names,(v_kind+am_text(v_n)));
v_i = $int((v_i+1));
}
return v_names;
}
}

function am_enumLayout(v_l,v_def){
{
const v_fields = am_list(am_Binding("tag","N",false));
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
const v_names = am_slotNames(am_spread(v_l,$get($at($get(v_def,"members"),v_i),"fields")));
let v_j = 0;
while ((v_j<am_len(v_names))) {
if ((am_find(v_fields,$at(v_names,v_j))===false)) {
am_push(v_fields,am_Binding($check($at(v_names,v_j),"String","Binding.name"),am_slotType($at($at(v_names,v_j),0)),false));
}
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
return v_fields;
}
}

function am_lowerClosure(v_l,v_e){
{
const v_args = am_list();
const v_used = $at($get(v_e,"args"),1);
let v_i = 0;
while ((v_i<am_len(v_used))) {
am_push(v_args,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"var",$check($get($at(v_used,v_i),"ty"),"String","Expr.ty"),$check($get($at(v_used,v_i),"name"),"String","Expr.value"),am_list()));
v_i = $int((v_i+1));
}
return am_lowerVariant(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"variant",$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),v_args));
}
}

function am_lowerVariant(v_l,v_e){
{
const v_def = am_find($get($get(v_l,"world"),"types"),$get(v_e,"ty"));
const v_variant = am_find($get(v_def,"members"),$get(v_e,"value"));
if (am_plainEnum(v_def)) {
return am_numeral($get(v_e,"offset"),$get(v_variant,"tag"));
}
let v_args = am_lowerArgs(v_l,$get(v_e,"args"));
if ((am_len(v_args)>1)) {
v_args = am_keepAll(v_l,v_args);
}
const v_names = am_slotNames(am_spread(v_l,$get(v_variant,"fields")));
const v_layout = am_enumLayout(v_l,v_def);
const v_values = am_list(am_numeral($get(v_e,"offset"),$get(v_variant,"tag")));
let v_i = 1;
while ((v_i<am_len(v_layout))) {
let v_value = am_emptyValue($get(v_e,"offset"),$get($at(v_layout,v_i),"ty"));
let v_j = 0;
while ((v_j<am_len(v_names))) {
if (($at(v_names,v_j)===$get($at(v_layout,v_i),"name"))) {
v_value = $check($at(v_args,v_j),"Expr","value");
}
v_j = $int((v_j+1));
}
am_push(v_values,v_value);
v_i = $int((v_i+1));
}
const v_id = am_plainName($get(v_def,"name"));
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"call",v_id,v_id,v_values);
}
}

function am_enumTable(v_l,v_e,v_ty,v_what){
{
const v_def = am_find($get($get(v_l,"world"),"types"),v_ty);
const v_id = $dynamic("+",(am_plainName($get(v_def,"name"))+"$"),v_what);
let v_made = "List:N";
if ((v_what==="names")) {
v_made = "List:String";
}
if ((am_find($get(v_l,"extras"),v_id)===false)) {
const v_items = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
if ((v_what==="names")) {
am_push(v_items,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"literal","String",am_quote($check($get($at($get(v_def,"members"),v_i),"name"),"String","quote.arg1")),am_list()));
}
else {
am_push(v_items,am_numeral($get(v_e,"offset"),v_i));
}
v_i = $int((v_i+1));
}
am_push($check($get(v_l,"extras"),"List","push.arg1"),am_Fn($check($get(v_l,"path"),"String","Fn.path"),$check($get(v_e,"offset"),"N","Fn.offset"),$check(v_id,"String","Fn.name"),"constant",am_list(),v_made,am_list(),am_list(),am_list(am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"return",v_made,"",am_list(am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"array",v_made,"",v_items)))),am_list(),""));
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"call",v_made,$check(v_id,"String","Expr.value"),am_list());
}
}

function am_armTest(v_l,v_subject,v_def,v_tests){
{
let v_test = am_oneTest(v_l,v_subject,v_def,$at(v_tests,0));
let v_i = 1;
while ((v_i<am_len(v_tests))) {
v_test = am_node2($get(v_subject,"offset"),"Bool","||",v_test,am_oneTest(v_l,v_subject,v_def,$at(v_tests,v_i)));
v_i = $int((v_i+1));
}
return v_test;
}
}

function am_oneTest(v_l,v_subject,v_def,v_test){
{
if ((v_def===false)) {
return am_Expr($check($get(v_test,"offset"),"N","Expr.offset"),$check($get(v_test,"kind"),"String","Expr.kind"),"Bool","==",am_list(v_subject,am_lowerExpr(v_l,$at($get(v_test,"args"),1))));
}
const v_tag = am_numeral($get(v_subject,"offset"),$get(am_find($get(v_def,"members"),v_test),"tag"));
if (am_plainEnum(v_def)) {
return am_node2($get(v_subject,"offset"),"Bool","==",v_subject,v_tag);
}
return am_node2($get(v_subject,"offset"),"Bool","==",am_Expr($check($get(v_subject,"offset"),"N","Expr.offset"),"field","N","tag",am_list(v_subject)),v_tag);
}
}

function am_armNames(v_l,v_subject,v_def,v_arm){
{
if ((am_len($get(v_arm,"names"))===0)) {
return undefined;
}
const v_slots = am_slotNames(am_spread(v_l,$get(am_find($get(v_def,"members"),$at($get(v_arm,"tests"),0)),"fields")));
let v_n = 0;
let v_i = 0;
while ((v_i<am_len($get(v_arm,"names")))) {
const v_item = $at($get(v_arm,"names"),v_i);
const v_parts = am_pieces(v_l,$get(v_item,"ty"));
let v_j = 0;
while ((v_j<am_len(v_parts))) {
const v_ty = $get($at(v_parts,v_j),"ty");
if (($get(v_item,"name")!=="_")) {
const v_value = am_Expr($check($get(v_subject,"offset"),"N","Expr.offset"),"field",$check(v_ty,"String","Expr.ty"),$check($at(v_slots,v_n),"String","Expr.value"),am_list(v_subject));
am_put(v_l,am_Expr($check($get(v_subject,"offset"),"N","Expr.offset"),"const",$check(v_ty,"String","Expr.ty"),$check($dynamic("+",$get(v_item,"name"),$get($at(v_parts,v_j),"name")),"String","Expr.value"),am_list(v_value)));
}
v_n = $int((v_n+1));
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
}
}

function am_lowerMatch(v_l,v_e,v_targets){
{
const v_source = $at($get(v_e,"args"),0);
let v_subject = am_lowerExpr(v_l,v_source);
if (((v_subject).am_kind!=="var")) {
v_subject = am_keep(v_l,v_subject);
}
const v_found = am_find($get($get(v_l,"world"),"types"),$get(v_source,"ty"));
const v_arms = $at($get(v_e,"args"),1);
let v_chain = am_list();
let v_i = am_len(v_arms);
while ((v_i>0)) {
v_i = $int((v_i-1));
if (v_i<0) $uint(v_i,"i");
const v_arm = $at(v_arms,v_i);
const v_outer = $get(v_l,"out");
const v_body = am_list();
$set(v_l,"out",v_body);
am_armNames(v_l,v_subject,v_found,v_arm);
if ((am_len(v_targets)===0)) {
am_putAll(v_l,am_lowerLines(v_l,$get(v_arm,"nodes")));
}
else {
am_fill(v_l,v_targets,am_lowerParts(v_l,$at($get(v_arm,"nodes"),0)));
}
$set(v_l,"out",v_outer);
if ((v_i===$int((am_len(v_arms)-1)))) {
v_chain = v_body;
}
else {
v_chain = am_list(am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"if","Unit","",am_list(am_armTest(v_l,v_subject,v_found,$get(v_arm,"tests")),v_body,v_chain)));
}
}
if ((am_len(v_arms)===1)) {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"scope","Unit","",am_list(v_chain)));
}
else {
am_putAll(v_l,v_chain);
}
}
}

function am_lowerMatchValue(v_l,v_e){
{
const v_targets = am_blanks(v_l,$get(v_e,"offset"),$get(v_e,"ty"));
am_lowerMatch(v_l,v_e,v_targets);
return v_targets;
}
}

function am_received(v_l,v_at,v_ty,v_made){
{
const v_shape = am_pieces(v_l,v_ty);
const v_parts = am_list();
let v_i = 0;
while ((v_i<am_len(v_shape))) {
const v_id = am_fresh(v_l);
let v_value = v_made;
if ((v_i>0)) {
v_value = am_Expr($check(v_at,"N","Expr.offset"),"slot",$check($get($at(v_shape,v_i),"ty"),"String","Expr.ty"),am_text(v_i),am_list());
}
am_put(v_l,am_Expr($check(v_at,"N","Expr.offset"),"const",$check($get($at(v_shape,v_i),"ty"),"String","Expr.ty"),v_id,am_list(v_value)));
am_push(v_parts,am_Expr($check(v_at,"N","Expr.offset"),"var",$check($get($at(v_shape,v_i),"ty"),"String","Expr.ty"),v_id,am_list()));
v_i = $int((v_i+1));
}
return v_parts;
}
}

function am_firstType(v_l,v_ty){
{
return $check($get($at(am_pieces(v_l,v_ty),0),"ty"),"String","return");
}
}

function am_structNamed(v_l,v_id){
{
const v_def = am_find($get($get(v_l,"world"),"types"),v_id);
return ((v_def!==false)&&($get(v_def,"kind")==="struct"));
}
}

function am_lowerCallParts(v_l,v_e){
{
if (am_structNamed(v_l,$get(v_e,"value"))) {
return am_lowerArgs(v_l,$get(v_e,"args"));
}
if ((($get(v_e,"value")==="pop")&&am_listed($get($at($get(v_e,"args"),0),"ty")))) {
return am_lowerPop(v_l,v_e);
}
const v_target = am_inlined(v_l,v_e);
if ((v_target!==false)) {
return am_lowerInline(v_l,v_e,v_target);
}
const v_args = am_lowerArgs(v_l,$get(v_e,"args"));
return am_received(v_l,$get(v_e,"offset"),$get(v_e,"ty"),am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"call",am_firstType(v_l,$get(v_e,"ty")),am_plainName($get(v_e,"value")),v_args));
}
}

function am_inlined(v_l,v_e){
{
if (((am_len($get(v_l,"inside"))>=6)||am_contains($get(v_l,"inside"),$get(v_e,"value")))) {
return false;
}
const v_f = am_find($get(v_l,"functions"),$get(v_e,"value"));
if ((((((v_f===false)||($get(v_f,"kind")!=="function"))||(am_len($get(v_f,"pre"))>0))||(am_len($get(v_f,"post"))>0))||(am_len($get(v_f,"body"))===0))) {
return false;
}
let v_size = 0;
let v_i = 0;
while ((v_i<am_len($get(v_f,"body")))) {
const v_line = $at($get(v_f,"body"),v_i);
if ((($int((v_i+1))<am_len($get(v_f,"body")))&&($get(v_line,"kind")!=="const"))) {
return false;
}
if ((($int((v_i+1))===am_len($get(v_f,"body")))&&($get(v_line,"kind")!=="return"))) {
return false;
}
v_size = $int((v_size+am_inlineCost($at($get(v_line,"args"),0))));
v_i = $int((v_i+1));
}
if ((v_size>160)) {
return false;
}
return v_f;
}
}

function am_inlineCost(v_e){
{
if ((($get(v_e,"ty")==="Any")||($get(v_e,"ty")==="List"))) {
return 1000;
}
if ((!am_contains(am_list("var","literal","constant","call","field","at","host","binary","unary","check","cases","wide","wideOp","wideNeg","wideCall"),$get(v_e,"kind")))) {
return 1000;
}
if ((($get(v_e,"kind")==="binary")&&am_contains(am_list("&&","||"),$get(v_e,"value")))) {
return 1000;
}
if (($get(v_e,"kind")==="check")) {
return $int((1+am_inlineCost($at($get(v_e,"args"),0))));
}
let v_size = 1;
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
v_size = $int((v_size+am_inlineCost($at($get(v_e,"args"),v_i))));
v_i = $int((v_i+1));
}
return v_size;
}
}

function am_lowerInline(v_l,v_e,v_f){
{
const v_args = am_keepAll(v_l,am_lowerArgs(v_l,$get(v_e,"args")));
const v_count = am_len($get(v_l,"renamed"));
const v_names = am_list();
let v_from = 0;
let v_i = 0;
while ((v_i<am_len($get(v_f,"params")))) {
const v_parts = am_list();
const v_size = am_len(am_pieces(v_l,$get($at($get(v_f,"params"),v_i),"ty")));
let v_j = 0;
while ((v_j<v_size)) {
am_push(v_parts,$at(v_args,$int((v_from+v_j))));
v_j = $int((v_j+1));
}
v_from = $int((v_from+v_size));
am_push(v_names,am_Renamed($check($get($at($get(v_f,"params"),v_i),"name"),"String","Renamed.name"),v_parts));
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len(v_names))) {
am_push($check($get(v_l,"renamed"),"List","push.arg1"),$at(v_names,v_i));
v_i = $int((v_i+1));
}
am_push($check($get(v_l,"inside"),"List","push.arg1"),$get(v_e,"value"));
v_i = 0;
while (($int((v_i+1))<am_len($get(v_f,"body")))) {
am_push($check($get(v_l,"renamed"),"List","push.arg1"),am_Renamed($check($get($at($get(v_f,"body"),v_i),"value"),"String","Renamed.name"),am_keepAll(v_l,am_lowerParts(v_l,$at($get($at($get(v_f,"body"),v_i),"args"),0)))));
v_i = $int((v_i+1));
}
const v_result = am_lowerParts(v_l,$at($get($at($get(v_f,"body"),v_i),"args"),0));
am_pop($check($get(v_l,"inside"),"List","pop.arg1"));
while ((am_len($get(v_l,"renamed"))>v_count)) {
am_pop($check($get(v_l,"renamed"),"List","pop.arg1"));
}
return v_result;
}
}

function am_lowerInvoke(v_l,v_e){
{
const v_def = am_find($get($get(v_l,"world"),"types"),$get($at($get(v_e,"args"),0),"ty"));
const v_args = am_lowerArgs(v_l,$get(v_e,"args"));
const v_ty = am_firstType(v_l,$get(v_e,"ty"));
if ((((am_len($get(v_def,"members"))===1)&&am_plainEnum(v_def))&&am_stable($at(v_args,0)))) {
const v_rest = am_list();
let v_i = 1;
while ((v_i<am_len(v_args))) {
am_push(v_rest,$at(v_args,v_i));
v_i = $int((v_i+1));
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"call",v_ty,am_plainName($get($at($get(v_def,"members"),0),"name")),v_rest);
}
const v_id = (am_plainName($get(v_def,"name"))+"$call");
if ((am_find($get(v_l,"extras"),v_id)===false)) {
am_push($check($get(v_l,"extras"),"List","push.arg1"),am_dispatcher(v_l,v_def,v_id,v_ty));
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"call",v_ty,v_id,v_args);
}
}

function am_dispatcher(v_l,v_def,v_id,v_ty){
{
const v_types = am_typeParts($get(v_def,"name"));
const v_chosenOne = am_Expr($uint(0,"Expr.offset"),"var",am_coreType(v_l,$get(v_def,"name")),"f",am_list());
const v_given = am_list();
let v_i = 0;
while (($int((v_i+1))<am_len(v_types))) {
am_push(v_given,am_Binding(("a"+am_text(v_i)),$check($at(v_types,v_i),"String","Binding.ty"),false));
v_i = $int((v_i+1));
}
const v_rest = am_spread(v_l,v_given);
const v_params = am_list(am_Binding("f",(v_chosenOne).am_ty,false));
v_i = 0;
while ((v_i<am_len(v_rest))) {
am_push(v_params,$at(v_rest,v_i));
v_i = $int((v_i+1));
}
const v_message = (("no function of type "+am_typeName($get(v_def,"name")))+" was made");
let v_chain = am_list(am_failure(0,v_message));
if ((v_ty!=="Unit")) {
am_push(v_chain,am_Expr($uint(0,"Expr.offset"),"return",$check(v_ty,"String","Expr.ty"),"",am_list(am_emptyValue(0,v_ty))));
}
v_i = am_len($get(v_def,"members"));
while ((v_i>0)) {
v_i = $int((v_i-1));
const v_member = $at($get(v_def,"members"),v_i);
const v_held = am_spread(v_l,$get(v_member,"fields"));
const v_slots = am_slotNames(v_held);
const v_args = am_list();
let v_j = 0;
while ((v_j<am_len(v_slots))) {
am_push(v_args,am_Expr($uint(0,"Expr.offset"),"field",$check($get($at(v_held,v_j),"ty"),"String","Expr.ty"),$check($at(v_slots,v_j),"String","Expr.value"),am_list(v_chosenOne)));
v_j = $int((v_j+1));
}
v_j = 1;
while ((v_j<am_len(v_params))) {
am_push(v_args,am_Expr($uint(0,"Expr.offset"),"var",$check($get($at(v_params,v_j),"ty"),"String","Expr.ty"),$check($get($at(v_params,v_j),"name"),"String","Expr.value"),am_list()));
v_j = $int((v_j+1));
}
const v_value = am_Expr($uint(0,"Expr.offset"),"call",$check(v_ty,"String","Expr.ty"),am_plainName($get(v_member,"name")),v_args);
let v_body = am_list(am_Expr($uint(0,"Expr.offset"),"return",$check(v_ty,"String","Expr.ty"),"",am_list(v_value)));
if ((v_ty==="Unit")) {
v_body = am_list(am_Expr($uint(0,"Expr.offset"),"eval",$check(v_ty,"String","Expr.ty"),"",am_list(v_value)));
}
if ((v_i===$int((am_len($get(v_def,"members"))-1)))) {
v_chain = v_body;
}
else {
let v_tag = v_chosenOne;
if ((!am_plainEnum(v_def))) {
v_tag = am_Expr($uint(0,"Expr.offset"),"field","N","tag",am_list(v_chosenOne));
}
v_chain = am_list(am_Expr($uint(0,"Expr.offset"),"if","Unit","",am_list(am_node2(0,"Bool","==",v_tag,am_numeral(0,v_i)),v_body,v_chain)));
}
}
return am_Fn($check($get(v_l,"path"),"String","Fn.path"),$uint(0,"Fn.offset"),$check(v_id,"String","Fn.name"),"function",v_params,$check(v_ty,"String","Fn.ty"),am_list(),am_list(),v_chain,am_list(),"");
}
}

function am_failure(v_at,v_message){
{
const v_told = am_Expr($check(v_at,"N","Expr.offset"),"literal","String",am_quote($check(v_message,"String","quote.arg1")),am_list());
return am_Expr($check(v_at,"N","Expr.offset"),"eval","Unit","",am_list(am_Expr($check(v_at,"N","Expr.offset"),"call","Unit","fail",am_list(v_told))));
}
}

function am_lowerReturn(v_l,v_e){
{
const v_value = $at($get(v_e,"args"),0);
if ((!am_inPieces($get(v_l,"world"),$get(v_value,"ty")))) {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"return",am_coreType(v_l,$get(v_e,"ty")),"",am_list(am_lowerExpr(v_l,v_value))));
return undefined;
}
const v_ty = am_firstType(v_l,$get(v_value,"ty"));
if (($get(v_value,"kind")==="invoke")) {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"return",v_ty,"",am_list(am_lowerInvoke(v_l,v_value))));
return undefined;
}
if ((((($get(v_value,"kind")==="call")&&(!am_structNamed(v_l,$get(v_value,"value"))))&&(!(($get(v_value,"value")==="pop")&&am_listed($get($at($get(v_value,"args"),0),"ty")))))&&(am_inlined(v_l,v_value)===false))) {
const v_args = am_lowerArgs(v_l,$get(v_value,"args"));
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"return",v_ty,"",am_list(am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"call",v_ty,am_plainName($get(v_value,"value")),v_args))));
return undefined;
}
let v_parts = am_lowerParts(v_l,v_value);
if ((!am_quietAll(v_parts))) {
v_parts = am_keepAll(v_l,v_parts);
}
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"return",v_ty,"",v_parts));
}
}

function am_columns(v_l,v_e,v_calm,v_path){
{
const v_names = am_pieces(v_l,$get(v_e,"ty"));
const v_shape = am_alongPath(v_names,v_names,v_path);
const v_parts = am_alongPath(am_lowerParts(v_l,v_e),v_names,v_path);
const v_settled = ($check(v_calm,"Bool","||")||am_steady(v_l,v_e));
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_parts))) {
if (((v_settled&&($get($at(v_parts,v_i),"kind")==="field"))&&($get($at($get($at(v_parts,v_i),"args"),0),"kind")==="var"))) {
am_push(v_out,$at(v_parts,v_i));
}
else {
am_push(v_out,am_keepPiece(v_l,$at(v_parts,v_i),$get($at(v_shape,v_i),"name")));
}
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_steady(v_l,v_e){
{
if (($get(v_e,"kind")==="var")) {
return true;
}
if (($get(v_e,"kind")!=="field")) {
return false;
}
const v_def = am_find($get($get(v_l,"world"),"types"),$get($at($get(v_e,"args"),0),"ty"));
if (((v_def===false)||(!am_steady(v_l,$at($get(v_e,"args"),0))))) {
return false;
}
return (($get(v_def,"kind")==="struct")||(!$check($get(am_find($get(v_def,"members"),$get(v_e,"value")),"writable"),"Bool","!")));
}
}

class $type_Judged extends $Record {constructor(v_name,v_calm){super();this.am_name=v_name;this.am_calm=v_calm;}}
$define($type_Judged,"Judged",{am_calm:"Bool"});
function am_Judged(v_name,v_calm){return new $type_Judged(v_name,v_calm);}

function am_calmly(v_l,v_e){
{
if (am_stable(v_e)) {
return true;
}
if (am_contains(am_list("match","closure","invoke"),$get(v_e,"kind"))) {
return false;
}
if ((($get(v_e,"kind")==="call")&&(!am_gentle(v_l,$get(v_e,"value"))))) {
return false;
}
if (($get(v_e,"kind")==="check")) {
return am_calmly(v_l,$at($get(v_e,"args"),0));
}
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
if ((!am_calmly(v_l,$at($get(v_e,"args"),v_i)))) {
return false;
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_gentle(v_l,v_id){
{
const v_known = am_find($get(v_l,"judged"),v_id);
if ((v_known!==false)) {
return $check($get(v_known,"calm"),"Bool","return");
}
const v_f = am_find($get(v_l,"functions"),v_id);
if (((v_f===false)||($get(v_f,"kind")==="record"))) {
return true;
}
const v_judged = am_Judged($check(v_id,"String","Judged.name"),false);
am_push($check($get(v_l,"judged"),"List","push.arg1"),v_judged);
v_judged.am_calm = ((((am_len($get(v_f,"alternatives"))===0)&&(am_len($get(v_f,"pre"))===0))&&(am_len($get(v_f,"post"))===0))&&am_gentleLines(v_l,$get(v_f,"body")));
return (v_judged).am_calm;
}
}

function am_gentleLines(v_l,v_nodes){
{
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
const v_line = $at(v_nodes,v_i);
if (am_contains(am_list("set","store","match"),$get(v_line,"kind"))) {
return false;
}
const v_inner = am_innerBlocks(v_line);
let v_j = 0;
while ((v_j<am_len(v_inner))) {
if ((!am_gentleLines(v_l,$at(v_inner,v_j)))) {
return false;
}
v_j = $int((v_j+1));
}
if (((($get(v_line,"kind")!=="scope")&&(am_len($get(v_line,"args"))>0))&&(!am_calmly(v_l,$at($get(v_line,"args"),0))))) {
return false;
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_sizeOf(v_at,v_column){
{
return am_Expr($check(v_at,"N","Expr.offset"),"call","N","len",am_list(v_column));
}
}

function am_cellAt(v_at,v_column,v_index,v_ty){
{
if (($get(v_column,"ty")==="IntBuffer")) {
let v_word = "Z";
if (((v_ty!=="Z")&&am_widens(v_ty,"N"))) {
v_word = "N";
}
return am_Expr($check(v_at,"N","Expr.offset"),"host",v_word,"intAt",am_list(v_column,v_index));
}
if (($get(v_column,"ty")==="NumBuffer")) {
return am_Expr($check(v_at,"N","Expr.offset"),"host",$check(v_ty,"String","Expr.ty"),"numAt",am_list(v_column,v_index));
}
if (($get(v_column,"ty")==="Bytes")) {
return am_byteAt(v_at,v_column,v_index);
}
return am_Expr($check(v_at,"N","Expr.offset"),"at",$check(v_ty,"String","Expr.ty"),"",am_list(v_column,v_index));
}
}

function am_loaded(v_cell,v_ty){
{
if (((v_ty==="Bool")&&($get(v_cell,"kind")==="host"))) {
return am_node2($get(v_cell,"offset"),"Bool","==",v_cell,am_numeral($get(v_cell,"offset"),1));
}
return $check(v_cell,"Expr","return");
}
}

function am_worded(v_value){
{
if (($get(v_value,"ty")!=="Bool")) {
return $check(v_value,"Expr","return");
}
return am_Expr($check($get(v_value,"offset"),"N","Expr.offset"),"cases","Z","",am_list(v_value,am_numeral($get(v_value,"offset"),1),am_numeral($get(v_value,"offset"),0)));
}
}

function am_hostLine(v_at,v_id,v_args){
{
return am_Expr($check(v_at,"N","Expr.offset"),"eval","Unit","",am_list(am_Expr($check(v_at,"N","Expr.offset"),"host","Unit",$check(v_id,"String","Expr.value"),$check(v_args,"List","Expr.args"))));
}
}

function am_putElement(v_l,v_at,v_column,v_index,v_value,v_cyclic){
{
let v_item = v_value;
if (($get(v_column,"ty")==="Bytes")) {
am_put(v_l,am_Expr($check(v_at,"N","Expr.offset"),"eval","Unit","",am_list(am_setByte(v_at,v_column,v_index,v_item))));
return undefined;
}
if ((($get(v_column,"ty")==="Vec")&&$check(v_cyclic,"Bool","&&"))) {
v_item = am_keep(v_l,v_item);
am_put(v_l,am_hostLine(v_at,"link",am_list(v_column,v_item)));
}
let v_op = "setAt";
if (($get(v_column,"ty")==="IntBuffer")) {
v_op = "setInt";
v_item = am_worded(v_item);
}
if (($get(v_column,"ty")==="NumBuffer")) {
v_op = "setNum";
}
if ((v_index===false)) {
v_op = "append";
if (($get(v_column,"ty")==="IntBuffer")) {
v_op = "appendInt";
}
if (($get(v_column,"ty")==="NumBuffer")) {
v_op = "appendNum";
}
am_put(v_l,am_hostLine(v_at,v_op,am_list(v_column,v_item)));
}
else {
am_put(v_l,am_hostLine(v_at,v_op,am_list(v_column,v_index,v_item)));
}
}
}

function am_keepIndex(v_l,v_e){
{
if ((((($get(v_e,"kind")==="check")&&($get(v_e,"value")==="buffer index"))&&am_integral($get($at($get(v_e,"args"),0),"ty")))&&am_stable($at($get(v_e,"args"),0)))) {
return $check(v_e,"Expr","return");
}
return am_keep(v_l,v_e);
}
}

function am_elementParts(v_l,v_e,v_path){
{
const v_names = am_pieces(v_l,$get(v_e,"ty"));
const v_shape = am_alongPath(v_names,v_names,v_path);
const v_calm = am_calmly(v_l,$at($get(v_e,"args"),1));
let v_cols = am_list();
if (v_calm) {
v_cols = am_alongPath(am_lowerParts(v_l,$at($get(v_e,"args"),0)),v_names,v_path);
}
else {
v_cols = am_columns(v_l,$at($get(v_e,"args"),0),false,v_path);
}
const v_index = am_apart(v_l,$at($get(v_e,"args"),1));
if ((am_len((v_index).am_before)>0)) {
v_cols = am_keepAll(v_l,v_cols);
am_putAll(v_l,(v_index).am_before);
}
let v_place = $at((v_index).am_values,0);
if ((am_len(v_cols)>1)) {
v_place = am_keepIndex(v_l,v_place);
}
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_cols))) {
am_push(v_out,am_loaded(am_cellAt($get(v_e,"offset"),$at(v_cols,v_i),v_place,$get($at(v_shape,v_i),"ty")),$get($at(v_shape,v_i),"ty")));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_listMade(v_l,v_e){
{
const v_shape = am_pieces(v_l,$get(v_e,"ty"));
let v_items = am_lowerArgs(v_l,$get(v_e,"args"));
if (((am_len(v_shape)===1)&&($get($at(v_shape,0),"ty")==="Vec"))) {
return am_list(am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"array","Vec","",v_items));
}
if (((am_len(v_items)>0)&&(!am_quietAll(v_items)))) {
v_items = am_keepAll(v_l,v_items);
}
const v_cols = am_list();
let v_i = 0;
while ((v_i<am_len(v_shape))) {
let v_made = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"host","IntBuffer","newInts",am_list());
if (($get($at(v_shape,v_i),"ty")==="NumBuffer")) {
v_made = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"host","NumBuffer","newNums",am_list());
}
let v_k = v_i;
if (($get($at(v_shape,v_i),"ty")==="Vec")) {
const v_held = am_list();
while ((v_k<am_len(v_items))) {
am_push(v_held,$at(v_items,v_k));
v_k = $int((v_k+am_len(v_shape)));
}
v_made = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"array","Vec","",v_held);
}
if (((am_len(v_items)>0)||(am_len(v_shape)>1))) {
v_made = am_keepNew(v_l,v_made);
}
while ((v_k<am_len(v_items))) {
am_putElement(v_l,$get(v_e,"offset"),v_made,false,$at(v_items,v_k),false);
v_k = $int((v_k+am_len(v_shape)));
}
am_push(v_cols,v_made);
v_i = $int((v_i+1));
}
return v_cols;
}
}

function am_keepNew(v_l,v_e){
{
const v_id = am_fresh(v_l);
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"const",$check($get(v_e,"ty"),"String","Expr.ty"),v_id,am_list(v_e)));
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"var",$check($get(v_e,"ty"),"String","Expr.ty"),v_id,am_list());
}
}

function am_lowerListCall(v_l,v_e){
{
if (($get(v_e,"value")==="len")) {
return am_sizeOf($get(v_e,"offset"),$at(am_lowerParts(v_l,$at($get(v_e,"args"),0)),0));
}
if (($get(v_e,"value")==="pop")) {
return $at(am_lowerPop(v_l,v_e),0);
}
if (($get(v_e,"value")==="push")) {
return am_lowerPush(v_l,v_e);
}
return false;
}
}

function am_cyclicList(v_l,v_ty){
{
return am_reaches(v_l,am_element(v_ty),v_ty,am_list());
}
}

function am_lowerPush(v_l,v_e){
{
const v_cols = am_columns(v_l,$at($get(v_e,"args"),0),am_calmly(v_l,$at($get(v_e,"args"),1)),"");
let v_values = am_lowerParts(v_l,$at($get(v_e,"args"),1));
if (((am_len(v_values)>1)&&(!am_fixedAll(v_values)))) {
v_values = am_keepAll(v_l,v_values);
}
const v_cyclic = am_cyclicList(v_l,$get($at($get(v_e,"args"),0),"ty"));
let v_i = 0;
while ((v_i<am_len(v_cols))) {
am_putElement(v_l,$get(v_e,"offset"),$at(v_cols,v_i),false,$at(v_values,v_i),v_cyclic);
v_i = $int((v_i+1));
}
return $check($at($get(am_pop($check($get(v_l,"out"),"List","pop.arg1")),"args"),0),"Expr","return");
}
}

function am_lowerPop(v_l,v_e){
{
const v_at = $get(v_e,"offset");
const v_cols = am_columns(v_l,$at($get(v_e,"args"),0),true,"");
const v_shape = am_pieces(v_l,am_element($get($at($get(v_e,"args"),0),"ty")));
const v_size = am_keep(v_l,am_sizeOf(v_at,$at(v_cols,0)));
const v_empty = am_node2(v_at,"Bool","==",v_size,am_numeral(v_at,0));
am_put(v_l,am_Expr($check(v_at,"N","Expr.offset"),"if","Unit","",am_list(v_empty,am_list(am_failure(v_at,"cannot pop an empty list")),am_list())));
const v_less = am_node2(v_at,"Z","-",v_size,am_numeral(v_at,1));
const v_last = am_keep(v_l,am_Expr($check(v_at,"N","Expr.offset"),"check","N","buffer index",am_list(v_less,"N")));
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_cols))) {
am_push(v_out,am_keep(v_l,am_loaded(am_cellAt(v_at,$at(v_cols,v_i),v_last,$get($at(v_shape,v_i),"ty")),$get($at(v_shape,v_i),"ty"))));
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len(v_cols))) {
am_put(v_l,am_hostLine(v_at,"cut",am_list($at(v_cols,v_i),v_last)));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_lowerCut(v_l,v_e){
{
const v_cols = am_columns(v_l,$at($get(v_e,"args"),0),am_calmly(v_l,$at($get(v_e,"args"),1)),"");
const v_size = am_keep(v_l,am_lowerExpr(v_l,$at($get(v_e,"args"),1)));
let v_i = 0;
while (($int((v_i+1))<am_len(v_cols))) {
am_put(v_l,am_hostLine($get(v_e,"offset"),"cut",am_list($at(v_cols,v_i),v_size)));
v_i = $int((v_i+1));
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"host","Unit","cut",am_list($at(v_cols,v_i),v_size));
}
}

function am_lowerEach(v_l,v_e){
{
const v_at = $get(v_e,"offset");
const v_cols = am_columns(v_l,$at($get(v_e,"args"),0),false,"");
const v_shape = am_pieces(v_l,am_element($get($at($get(v_e,"args"),0),"ty")));
const v_id = am_fresh(v_l);
const v_index = am_Expr($check(v_at,"N","Expr.offset"),"var","N",v_id,am_list());
am_put(v_l,am_Expr($check(v_at,"N","Expr.offset"),"let","N",v_id,am_list(am_numeral(v_at,0))));
const v_outer = $get(v_l,"out");
const v_outerSteps = $get(v_l,"steps");
const v_body = am_list();
$set(v_l,"out",v_body);
$set(v_l,"steps",false);
let v_i = 0;
while ((v_i<am_len(v_cols))) {
const v_value = am_loaded(am_cellAt(v_at,$at(v_cols,v_i),v_index,$get($at(v_shape,v_i),"ty")),$get($at(v_shape,v_i),"ty"));
am_put(v_l,am_Expr($check(v_at,"N","Expr.offset"),"const",$check($get($at(v_shape,v_i),"ty"),"String","Expr.ty"),$check($dynamic("+",$get(v_e,"value"),$get($at(v_shape,v_i),"name")),"String","Expr.value"),am_list(v_value)));
v_i = $int((v_i+1));
}
am_putAll(v_l,am_lowerLines(v_l,$at($get(v_e,"args"),1)));
$set(v_l,"out",v_outer);
$set(v_l,"steps",v_outerSteps);
const v_step = am_Expr($check(v_at,"N","Expr.offset"),"assign","N",v_id,am_list(am_node2(v_at,"Z","+",v_index,am_numeral(v_at,1))));
am_put(v_l,am_Expr($check(v_at,"N","Expr.offset"),"while","Unit","",am_list(am_node2(v_at,"Bool","<",v_index,am_sizeOf(v_at,$at(v_cols,0))),v_body,am_list(v_step))));
}
}

function am_placesOf(v_l,v_target,v_calm,v_again){
{
const v_path = am_pathOf(v_l,v_target);
const v_e = (v_path).am_root;
const v_names = am_pieces(v_l,(v_e).am_ty);
const v_shape = am_alongPath(v_names,v_names,(v_path).am_name);
if (((v_e).am_kind==="var")) {
return am_alongPath(am_named(v_l,v_e),v_names,(v_path).am_name);
}
const v_out = am_list();
if (((v_e).am_kind==="field")) {
const v_from = am_keep(v_l,am_lowerExpr(v_l,$at((v_e).am_args,0)));
let v_i = 0;
while ((v_i<am_len(v_shape))) {
am_push(v_out,am_Expr((v_e).am_offset,"field",$check($get($at(v_shape,v_i),"ty"),"String","Expr.ty"),$check($dynamic("+",(v_e).am_value,$get($at(v_shape,v_i),"name")),"String","Expr.value"),am_list(v_from)));
v_i = $int((v_i+1));
}
return v_out;
}
const v_cols = am_columns(v_l,$at((v_e).am_args,0),v_calm,(v_path).am_name);
let v_index = am_lowerExpr(v_l,$at((v_e).am_args,1));
if ((((am_len(v_cols)>1)||$check(v_again,"Bool","||"))||(!$check(v_calm,"Bool","!")))) {
v_index = am_keepIndex(v_l,v_index);
}
let v_i = 0;
while ((v_i<am_len(v_cols))) {
am_push(v_out,am_cellAt((v_e).am_offset,$at(v_cols,v_i),v_index,$get($at(v_shape,v_i),"ty")));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_usesOld(v_e){
{
if (($get(v_e,"kind")==="var")) {
return ($get(v_e,"value")==="$old");
}
if (($get(v_e,"kind")==="check")) {
return am_usesOld($at($get(v_e,"args"),0));
}
if (($get(v_e,"kind")==="match")) {
return am_usesOld($at($get(v_e,"args"),0));
}
if (($get(v_e,"kind")==="closure")) {
return false;
}
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
if (am_usesOld($at($get(v_e,"args"),v_i))) {
return true;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_lowerStore(v_l,v_e){
{
let v_places = am_list();
let v_value = $at($get(v_e,"args"),0);
let v_cyclic = false;
const v_shape = am_pieces(v_l,$get(v_e,"ty"));
let v_i = 0;
if (($get(v_e,"kind")==="assign")) {
v_places = am_named(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"var",$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list()));
}
else {
if (($get(v_e,"kind")==="set")) {
const v_owner = am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"var","Any",$check($get(v_e,"value"),"String","Expr.value"),am_list());
while ((v_i<am_len(v_shape))) {
am_push(v_places,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"field",$check($get($at(v_shape,v_i),"ty"),"String","Expr.ty"),$check($dynamic("+",$at($get(v_e,"args"),0),$get($at(v_shape,v_i),"name")),"String","Expr.value"),am_list(v_owner)));
v_i = $int((v_i+1));
}
v_value = $at($get(v_e,"args"),1);
}
else {
const v_target = $at($get(v_e,"args"),0);
v_value = $at($get(v_e,"args"),1);
v_places = am_placesOf(v_l,v_target,(am_calmly(v_l,v_target)&&am_calmly(v_l,v_value)),am_usesOld(v_value));
const v_root = (am_pathOf(v_l,v_target)).am_root;
v_cyclic = (((v_root).am_kind==="at")&&am_cyclicList(v_l,$get($at((v_root).am_args,0),"ty")));
const v_old = am_list();
while ((v_i<am_len(v_shape))) {
am_push(v_old,am_loaded($at(v_places,v_i),$get($at(v_shape,v_i),"ty")));
v_i = $int((v_i+1));
}
am_push($check($get(v_l,"renamed"),"List","push.arg1"),am_Renamed("$old",v_old));
}
}
let v_values = am_lowerParts(v_l,v_value);
if (($get(v_e,"kind")==="store")) {
am_pop($check($get(v_l,"renamed"),"List","pop.arg1"));
}
if (am_disturbed(v_places,v_values)) {
const v_copies = am_list();
v_i = 0;
while ((v_i<am_len(v_values))) {
am_push(v_copies,am_keepNew(v_l,$at(v_values,v_i)));
v_i = $int((v_i+1));
}
v_values = v_copies;
}
v_i = 0;
while ((v_i<am_len(v_places))) {
const v_place = $at(v_places,v_i);
if (($get(v_place,"kind")==="var")) {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"assign",$check($get(v_place,"ty"),"String","Expr.ty"),$check($get(v_place,"value"),"String","Expr.value"),am_list($at(v_values,v_i))));
}
else {
if (($get(v_place,"kind")==="field")) {
am_put(v_l,am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"set",$check($get(v_place,"ty"),"String","Expr.ty"),$check($get($at($get(v_place,"args"),0),"value"),"String","Expr.value"),am_list($get(v_place,"value"),$at(v_values,v_i))));
}
else {
am_putElement(v_l,$get(v_e,"offset"),$at($get(v_place,"args"),0),$at($get(v_place,"args"),1),$at(v_values,v_i),v_cyclic);
}
}
v_i = $int((v_i+1));
}
}
}

function am_disturbed(v_places,v_values){
{
let v_i = 1;
while ((v_i<am_len(v_values))) {
let v_j = 0;
while ((v_j<v_i)) {
if (am_sees($at(v_values,v_i),$at(v_places,v_j))) {
return true;
}
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_lastPart(v_e){
{
let v_i = am_len($get(v_e,"value"));
while (((v_i>0)&&($at($get(v_e,"value"),$int((v_i-1)))!=="$"))) {
v_i = $int((v_i-1));
if (v_i<0) $uint(v_i,"i");
}
return $check(am_slice($get(v_e,"value"),v_i,am_len($get(v_e,"value"))),"String","return");
}
}

function am_sees(v_e,v_place){
{
if ((($get(v_e,"kind")==="var")&&($get(v_place,"kind")==="var"))) {
return ($get(v_e,"value")===$get(v_place,"value"));
}
if (am_stable(v_e)) {
return false;
}
if ((!am_quiet(v_e))) {
return true;
}
if (($get(v_e,"kind")==="check")) {
return am_sees($at($get(v_e,"args"),0),v_place);
}
if (((($get(v_e,"kind")==="field")&&($get(v_place,"kind")==="field"))&&($get(v_e,"value")===$get(v_place,"value")))) {
return true;
}
if ((((($get(v_e,"kind")==="at")||($get(v_e,"kind")==="host"))&&(($get(v_place,"kind")==="at")||($get(v_place,"kind")==="host")))&&(am_lastPart($at($get(v_e,"args"),0))===am_lastPart($at($get(v_place,"args"),0))))) {
return true;
}
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
if (am_sees($at($get(v_e,"args"),v_i),v_place)) {
return true;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_fixedAll(v_items){
{
let v_i = 0;
while ((v_i<am_len(v_items))) {
if ((!am_fixed($at(v_items,v_i)))) {
return false;
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_fixed(v_e){
{
if (am_stable(v_e)) {
return true;
}
if (($get(v_e,"kind")==="check")) {
return am_fixed($at($get(v_e,"args"),0));
}
if ((!am_contains(am_list("binary","unary","cases"),$get(v_e,"kind")))) {
return false;
}
return am_fixedAll($get(v_e,"args"));
}
}

class $type_Metering extends $Record {constructor(v_functions,v_out,v_names,v_local){super();this.am_functions=v_functions;this.am_out=v_out;this.am_names=v_names;this.am_local=v_local;}}
$define($type_Metering,"Metering",{am_local:"Bool"});
function am_Metering(v_functions,v_out,v_names,v_local){return new $type_Metering(v_functions,v_out,v_names,v_local);}

function am_stepsAt(v_at){
{
return am_Expr($check(v_at,"N","Expr.offset"),"var","IntBuffer","steps$$",am_list());
}
}

function am_stepsLeft(v_at,v_index){
{
return am_Expr($check(v_at,"N","Expr.offset"),"host","Z","intAt",am_list(am_stepsAt(v_at),am_numeral(v_at,v_index)));
}
}

function am_setSteps(v_at,v_index,v_value){
{
return am_Expr($check(v_at,"N","Expr.offset"),"eval","Unit","",am_list(am_Expr($check(v_at,"N","Expr.offset"),"host","Unit","setInt",am_list(am_stepsAt(v_at),am_numeral(v_at,v_index),v_value))));
}
}

function am_leftVar(v_at){
{
return am_Expr($check(v_at,"N","Expr.offset"),"var","Z","left$$",am_list());
}
}

function am_spend(v_m,v_out,v_at,v_count,v_entry){
{
let v_left = am_leftVar(v_at);
let v_kind = "assign";
if ($check(v_entry,"Bool","if")) {
v_kind = "let";
}
if ((!$check($get(v_m,"local"),"Bool","!"))) {
v_left = am_stepsLeft(v_at,0);
}
const v_lines = am_list();
if ($check($get(v_m,"local"),"Bool","if")) {
let v_before = v_left;
if ($check(v_entry,"Bool","if")) {
v_before = am_stepsLeft(v_at,0);
}
am_push($check(v_out,"List","push.arg1"),am_Expr($check(v_at,"N","Expr.offset"),v_kind,"Z","left$$",am_list(am_node2(v_at,"Z","-",v_before,v_count))));
am_push(v_lines,am_setSteps(v_at,0,v_left));
}
else {
am_push($check(v_out,"List","push.arg1"),am_setSteps(v_at,0,am_node2(v_at,"Z","-",v_left,v_count)));
}
am_push(v_lines,am_setSteps(v_at,0,am_Expr($check(v_at,"N","Expr.offset"),"check","N","steps",am_list(v_left,"N"))));
am_push($check(v_out,"List","push.arg1"),am_Expr($check(v_at,"N","Expr.offset"),"if","Unit","",am_list(am_node2(v_at,"Bool","<",v_left,am_numeral(v_at,0)),v_lines,am_list())));
}
}

function am_handOver(v_m,v_out,v_at){
{
if ($check($get(v_m,"local"),"Bool","if")) {
am_push($check(v_out,"List","push.arg1"),am_setSteps(v_at,0,am_leftVar(v_at)));
}
}
}

function am_takeBack(v_m,v_out,v_at){
{
if ($check($get(v_m,"local"),"Bool","if")) {
am_push($check(v_out,"List","push.arg1"),am_Expr($check(v_at,"N","Expr.offset"),"assign","Z","left$$",am_list(am_stepsLeft(v_at,0))));
}
}
}

function am_variables(v_params,v_at){
{
const v_args = am_list();
let v_i = 0;
while ((v_i<am_len(v_params))) {
am_push(v_args,am_Expr($check(v_at,"N","Expr.offset"),"var",$check($get($at(v_params,v_i),"ty"),"String","Expr.ty"),$check($get($at(v_params,v_i),"name"),"String","Expr.value"),am_list()));
v_i = $int((v_i+1));
}
return v_args;
}
}

function am_withSteps(v_params){
{
const v_all = am_list();
let v_i = 0;
while ((v_i<am_len(v_params))) {
am_push(v_all,$at(v_params,v_i));
v_i = $int((v_i+1));
}
am_push(v_all,am_Binding("steps$$","IntBuffer",false));
am_push(v_all,am_Binding("depth$$","Z",false));
return v_all;
}
}

function am_passSteps(v_args,v_at){
{
am_push($check(v_args,"List","push.arg1"),am_stepsAt(v_at));
am_push($check(v_args,"List","push.arg1"),am_node2(v_at,"Z","-",am_Expr($check(v_at,"N","Expr.offset"),"var","Z","depth$$",am_list()),am_numeral(v_at,1)));
}
}

function am_copied(v_m,v_e){
{
const v_k = $get(v_e,"kind");
const v_a = $get(v_e,"args");
if ((v_k==="scope")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list(am_copiedLines(v_m,$at(v_a,0))));
}
if ((v_k==="for")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list(am_copied(v_m,$at(v_a,0)),am_copiedTurn(v_m,$at(v_a,1),$get(v_e,"offset"))));
}
if ((v_k==="while")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list(am_copied(v_m,$at(v_a,0)),am_copiedTurn(v_m,$at(v_a,1),$get(v_e,"offset")),am_copiedAll(v_m,$at(v_a,2))));
}
if ((v_k==="if")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list(am_copied(v_m,$at(v_a,0)),am_copiedSide(v_m,v_e,$at(v_a,1)),am_copiedSide(v_m,v_e,$at(v_a,2))));
}
if ((v_k==="set")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list($at(v_a,0),am_copied(v_m,$at(v_a,1))));
}
if ((v_k==="check")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list(am_copied(v_m,$at(v_a,0)),$at(v_a,1)));
}
const v_args = am_copiedAll(v_m,v_a);
let v_target = $get(v_e,"value");
if ((((v_k==="call")&&(v_m!==false))&&am_counts(v_m,am_find($get(v_m,"functions"),v_target)))) {
am_passSteps(v_args,$get(v_e,"offset"));
v_target = am_metered(v_m,am_find($get(v_m,"functions"),v_target));
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check(v_target,"String","Expr.value"),v_args);
}
}

function am_copiedAll(v_m,v_nodes){
{
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
am_push(v_out,am_copied(v_m,$at(v_nodes,v_i)));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_copiedLines(v_m,v_nodes){
{
const v_out = am_list();
am_copyInto(v_m,v_out,v_nodes);
return v_out;
}
}

function am_copyInto(v_m,v_out,v_nodes){
{
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
const v_line = $at(v_nodes,v_i);
const v_nested = (am_len(am_innerBlocks(v_line))>0);
let v_calls = false;
if (((v_m!==false)&&($get(v_line,"kind")==="if"))) {
v_calls = am_takesSteps(v_m,$at($get(v_line,"args"),0));
}
if (((v_m!==false)&&(!v_nested))) {
v_calls = am_takesSteps(v_m,v_line);
}
if (((v_m!==false)&&(v_calls||($get(v_line,"kind")==="return")))) {
am_handOver(v_m,v_out,$get(v_line,"offset"));
}
am_push($check(v_out,"List","push.arg1"),am_copied(v_m,v_line));
if (((v_calls&&(!v_nested))&&($get(v_line,"kind")!=="return"))) {
am_takeBack(v_m,v_out,$get(v_line,"offset"));
}
v_i = $int((v_i+1));
}
}
}

function am_copiedSide(v_m,v_test,v_nodes){
{
const v_out = am_list();
if (((v_m!==false)&&am_takesSteps(v_m,$at($get(v_test,"args"),0)))) {
am_takeBack(v_m,v_out,$get(v_test,"offset"));
}
am_copyInto(v_m,v_out,v_nodes);
return v_out;
}
}

function am_copiedTurn(v_m,v_body,v_at){
{
const v_out = am_list();
if ((v_m!==false)) {
am_spend(v_m,v_out,v_at,am_numeral(v_at,1),false);
}
am_copyInto(v_m,v_out,v_body);
return v_out;
}
}

function am_takesSteps(v_m,v_e){
{
if (($get(v_e,"kind")==="check")) {
return am_takesSteps(v_m,$at($get(v_e,"args"),0));
}
if (($get(v_e,"kind")==="set")) {
return am_takesSteps(v_m,$at($get(v_e,"args"),1));
}
if ((($get(v_e,"kind")==="call")&&am_counts(v_m,am_find($get(v_m,"functions"),$get(v_e,"value"))))) {
return true;
}
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
if (am_takesSteps(v_m,$at($get(v_e,"args"),v_i))) {
return true;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_keepsLocal(v_m,v_nodes){
{
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
const v_e = $at(v_nodes,v_i);
if (((($get(v_e,"kind")==="while")||($get(v_e,"kind")==="for"))&&am_takesSteps(v_m,$at($get(v_e,"args"),0)))) {
return false;
}
const v_inner = am_innerBlocks(v_e);
let v_j = 0;
while ((v_j<am_len(v_inner))) {
if ((!am_keepsLocal(v_m,$at(v_inner,v_j)))) {
return false;
}
v_j = $int((v_j+1));
}
if (($get(v_e,"kind")==="while")) {
v_j = 0;
while ((v_j<am_len($at($get(v_e,"args"),2)))) {
if (am_takesSteps(v_m,$at($at($get(v_e,"args"),2),v_j))) {
return false;
}
v_j = $int((v_j+1));
}
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_counts(v_m,v_f){
{
if (((v_f===false)||(!am_contains(am_list("function","algorithm"),$get(v_f,"kind"))))) {
return false;
}
return (($get(v_f,"kind")==="algorithm")||am_takesTime(v_m,$get(v_f,"body")));
}
}

function am_takesTime(v_m,v_nodes){
{
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
const v_e = $at(v_nodes,v_i);
if (((($get(v_e,"kind")==="while")||($get(v_e,"kind")==="for"))||am_bulky(v_e))) {
return true;
}
if (((($get(v_e,"kind")==="call")&&(am_find($get(v_m,"functions"),$get(v_e,"value"))!==false))&&($get(am_find($get(v_m,"functions"),$get(v_e,"value")),"kind")!=="record"))) {
return true;
}
const v_inner = am_innerBlocks(v_e);
let v_j = 0;
while ((v_j<am_len(v_inner))) {
if (am_takesTime(v_m,$at(v_inner,v_j))) {
return true;
}
v_j = $int((v_j+1));
}
if (($get(v_e,"kind")==="if")) {
if (am_takesTime(v_m,am_list($at($get(v_e,"args"),0)))) {
return true;
}
}
else {
if (($get(v_e,"kind")==="set")) {
if (am_takesTime(v_m,am_list($at($get(v_e,"args"),1)))) {
return true;
}
}
else {
if (($get(v_e,"kind")==="check")) {
if (am_takesTime(v_m,am_list($at($get(v_e,"args"),0)))) {
return true;
}
}
else {
if (((am_len(v_inner)===0)&&am_takesTime(v_m,$get(v_e,"args")))) {
return true;
}
}
}
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_bulky(v_e){
{
return (($get(v_e,"kind")==="host")&&am_contains(am_list("ints","chunks"),$get(v_e,"value")));
}
}

function am_copies(v_nodes){
{
if (((am_len(v_nodes)!==1)||($get($at(v_nodes,0),"kind")!=="return"))) {
return false;
}
return am_bulky($at($get($at(v_nodes,0),"args"),0));
}
}

function am_metered(v_m,v_f){
{
const v_id = $dynamic("+",$get(v_f,"name"),"$$steps");
if (am_contains($get(v_m,"names"),v_id)) {
return $check(v_id,"String","return");
}
am_push($check($get(v_m,"names"),"List","push.arg1"),v_id);
const v_at = $get(v_f,"offset");
const v_params = am_withSteps($get(v_f,"params"));
let v_body = am_list();
if ((am_len($get(v_f,"alternatives"))===0)) {
v_body = am_countedBody(v_m,v_f,$get(v_f,"body"));
}
else {
v_body = am_dispatched(v_m,v_f);
}
am_push($check($get(v_m,"out"),"List","push.arg1"),am_Fn($check($get(v_f,"path"),"String","Fn.path"),$check(v_at,"N","Fn.offset"),$check(v_id,"String","Fn.name"),"function",v_params,$check($get(v_f,"ty"),"String","Fn.ty"),am_copiedAll(v_m,$get(v_f,"pre")),am_copiedAll(v_m,$get(v_f,"post")),v_body,am_list(),""));
return $check(v_id,"String","return");
}
}

function am_countedBody(v_m,v_f,v_body){
{
const v_at = $get(v_f,"offset");
const v_out = am_list();
const v_outer = $get(v_m,"local");
$set(v_m,"local",am_keepsLocal(v_m,v_body));
let v_count = am_numeral(v_at,1);
if (am_copies(v_body)) {
const v_first = am_Expr($check(v_at,"N","Expr.offset"),"var",$check($get($at($get(v_f,"params"),0),"ty"),"String","Expr.ty"),$check($get($at($get(v_f,"params"),0),"name"),"String","Expr.value"),am_list());
v_count = am_node2(v_at,"Z","+",v_count,am_Expr($check(v_at,"N","Expr.offset"),"call","N","len",am_list(v_first)));
}
const v_deep = am_node2(v_at,"Bool","<",am_Expr($check(v_at,"N","Expr.offset"),"var","Z","depth$$",am_list()),am_numeral(v_at,0));
am_push(v_out,am_Expr($check(v_at,"N","Expr.offset"),"if","Unit","",am_list(v_deep,am_list(am_failure(v_at,"recursion limit exceeded")),am_list())));
am_spend(v_m,v_out,v_at,v_count,true);
am_copyInto(v_m,v_out,v_body);
if (((am_len(v_body)===0)||($get($at(v_body,$int((am_len(v_body)-1))),"kind")!=="return"))) {
am_handOver(v_m,v_out,v_at);
}
$set(v_m,"local",v_outer);
return v_out;
}
}

function am_dispatched(v_m,v_f){
{
const v_at = $get(v_f,"offset");
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_f,"alternatives")))) {
const v_alt = $at($get(v_f,"alternatives"),v_i);
const v_answer = am_Expr($check(v_at,"N","Expr.offset"),"var",$check($get(v_f,"ty"),"String","Expr.ty"),"answer$$",am_list());
const v_same = am_Expr($check(v_at,"N","Expr.offset"),"agree","Bool","",am_list(v_answer,am_bodyCall(v_m,v_f,"reference")));
const v_lines = am_list(am_Expr($check(v_at,"N","Expr.offset"),"const",$check($get(v_f,"ty"),"String","Expr.ty"),"answer$$",am_list(am_bodyCall(v_m,v_f,$get(v_alt,"name")))));
const v_told = am_failure(v_at,$dynamic("+",$dynamic("+",(am_shownName($get(v_f,"name"))+"."),$get(v_alt,"name"))," disagrees with reference"));
am_push(v_lines,am_Expr($check(v_at,"N","Expr.offset"),"if","Unit","",am_list(am_Expr($check(v_at,"N","Expr.offset"),"unary","Bool","!",am_list(v_same)),am_list(v_told),am_list())));
am_push(v_lines,am_Expr($check(v_at,"N","Expr.offset"),"return",$check($get(v_f,"ty"),"String","Expr.ty"),"",am_list(v_answer)));
am_push(v_out,am_Expr($check(v_at,"N","Expr.offset"),"if","Unit","",am_list(am_copied(v_m,$get(v_alt,"guard")),v_lines,am_list())));
v_i = $int((v_i+1));
}
am_push(v_out,am_Expr($check(v_at,"N","Expr.offset"),"return",$check($get(v_f,"ty"),"String","Expr.ty"),"",am_list(am_bodyCall(v_m,v_f,"reference"))));
return v_out;
}
}

function am_bodyOf(v_f,v_method){
{
const v_alt = am_find($get(v_f,"alternatives"),v_method);
if ((v_alt===false)) {
return $check($get(v_f,"body"),"List","return");
}
return $check($get(v_alt,"body"),"List","return");
}
}

function am_bodyCall(v_m,v_f,v_method){
{
const v_id = am_methodName($get(v_f,"name"),v_method,"steps");
if ((!am_contains($get(v_m,"names"),v_id))) {
am_push($check($get(v_m,"names"),"List","push.arg1"),v_id);
const v_made = am_countedBody(v_m,v_f,am_bodyOf(v_f,v_method));
am_push($check($get(v_m,"out"),"List","push.arg1"),am_Fn($check($get(v_f,"path"),"String","Fn.path"),$check($get(v_f,"offset"),"N","Fn.offset"),v_id,"function",am_withSteps($get(v_f,"params")),$check($get(v_f,"ty"),"String","Fn.ty"),am_list(),am_list(),v_made,am_list(),""));
}
const v_args = am_variables($get(v_f,"params"),$get(v_f,"offset"));
am_passSteps(v_args,$get(v_f,"offset"));
return am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"call",$check($get(v_f,"ty"),"String","Expr.ty"),v_id,v_args);
}
}

function am_admits(v_m,v_f,v_method){
{
const v_tests = am_copiedAll(v_m,$get(v_f,"pre"));
const v_alt = am_find($get(v_f,"alternatives"),v_method);
if ((v_alt!==false)) {
am_push(v_tests,am_copied(v_m,$get(v_alt,"guard")));
}
if ((am_len(v_tests)===0)) {
return am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"literal","Bool","true",am_list());
}
let v_all = $at(v_tests,0);
let v_i = 1;
while ((v_i<am_len(v_tests))) {
v_all = am_node2($get(v_f,"offset"),"Bool","&&",v_all,$at(v_tests,v_i));
v_i = $int((v_i+1));
}
return $check(v_all,"Expr","return");
}
}

function am_acceptsOf(v_f,v_method){
{
const v_value = am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"return","Bool","",am_list(am_admits(false,v_f,v_method)));
return am_Fn($check($get(v_f,"path"),"String","Fn.path"),$check($get(v_f,"offset"),"N","Fn.offset"),am_methodName($get(v_f,"name"),v_method,"accepts"),"function",$check($get(v_f,"params"),"List","Fn.params"),"Bool",am_list(),am_list(),am_list(v_value),am_list(),"");
}
}

function am_runOf(v_f,v_method){
{
const v_alt = am_find($get(v_f,"alternatives"),v_method);
const v_body = am_list();
let v_scan = $get(v_f,"scan");
if ((v_alt!==false)) {
const v_refused = am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"unary","Bool","!",am_list(am_copied(false,$get(v_alt,"guard"))));
const v_told = am_failure($get(v_f,"offset"),$dynamic("+",$dynamic("+",(am_shownName($get(v_f,"name"))+"."),v_method)," does not accept this input"));
am_push(v_body,am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"if","Unit","",am_list(v_refused,am_list(v_told),am_list())));
v_scan = "";
}
am_copyInto(false,v_body,am_bodyOf(v_f,v_method));
return am_Fn($check($get(v_f,"path"),"String","Fn.path"),$check($get(v_f,"offset"),"N","Fn.offset"),am_methodName($get(v_f,"name"),v_method,"run"),"function",$check($get(v_f,"params"),"List","Fn.params"),$check($get(v_f,"ty"),"String","Fn.ty"),am_copiedAll(false,$get(v_f,"pre")),am_copiedAll(false,$get(v_f,"post")),v_body,am_list(),$check(v_scan,"String","Fn.scan"));
}
}

function am_triedOf(v_m,v_f,v_method){
{
const v_at = $get(v_f,"offset");
const v_refused = am_Expr($check(v_at,"N","Expr.offset"),"unary","Bool","!",am_list(am_admits(v_m,v_f,v_method)));
const v_lines = am_list(am_setSteps(v_at,1,am_numeral(v_at,1)),am_failure(v_at,"refused"));
const v_body = am_list(am_Expr($check(v_at,"N","Expr.offset"),"if","Unit","",am_list(v_refused,v_lines,am_list())));
if ((v_method==="")) {
const v_args = am_variables($get(v_f,"params"),v_at);
am_passSteps(v_args,v_at);
am_push(v_body,am_Expr($check(v_at,"N","Expr.offset"),"return",$check($get(v_f,"ty"),"String","Expr.ty"),"",am_list(am_Expr($check(v_at,"N","Expr.offset"),"call",$check($get(v_f,"ty"),"String","Expr.ty"),am_metered(v_m,v_f),v_args))));
}
else {
am_push(v_body,am_Expr($check(v_at,"N","Expr.offset"),"return",$check($get(v_f,"ty"),"String","Expr.ty"),"",am_list(am_bodyCall(v_m,v_f,v_method))));
}
let v_post = am_list();
if ((v_method!=="")) {
v_post = am_copiedAll(v_m,$get(v_f,"post"));
}
return am_Fn($check($get(v_f,"path"),"String","Fn.path"),$check(v_at,"N","Fn.offset"),am_methodName($get(v_f,"name"),v_method,"tried"),"function",am_withSteps($get(v_f,"params")),$check($get(v_f,"ty"),"String","Fn.ty"),am_list(),v_post,v_body,am_list(),"");
}
}

function am_attemptOf(v_l,v_f,v_method){
{
const v_at = $get(v_f,"offset");
const v_fault = "std$Algorithms$Fault";
const v_ty = $dynamic("+",$dynamic("+",$dynamic("+","Result|",$get(v_f,"ty")),"|"),am_plainName(v_fault));
const v_params = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_f,"params")))) {
am_push(v_params,$at($get(v_f,"params"),v_i));
v_i = $int((v_i+1));
}
am_push(v_params,am_Binding("limit$$","N",false));
const v_steps = am_stepsAt(v_at);
const v_limit = am_Expr($check(v_at,"N","Expr.offset"),"var","N","limit$$",am_list());
const v_args = am_variables($get(v_f,"params"),v_at);
am_push(v_args,v_steps);
am_push(v_args,am_numeral(v_at,1000));
const v_call = am_Expr($check(v_at,"N","Expr.offset"),"call",$check($get(v_f,"ty"),"String","Expr.ty"),am_methodName($get(v_f,"name"),v_method,"tried"),v_args);
const v_outcome = am_Expr($check(v_at,"N","Expr.offset"),"var",$check($dynamic("+",$dynamic("+","Result|",$get(v_f,"ty")),"|String"),"String","Expr.ty"),"outcome$$",am_list());
const v_body = am_list(am_Expr($check(v_at,"N","Expr.offset"),"const","IntBuffer","steps$$",am_list(am_Expr($check(v_at,"N","Expr.offset"),"host","IntBuffer","newInts",am_list()))),am_Expr($check(v_at,"N","Expr.offset"),"eval","Unit","",am_list(am_Expr($check(v_at,"N","Expr.offset"),"host","Unit","appendInt",am_list(v_steps,v_limit)))),am_Expr($check(v_at,"N","Expr.offset"),"eval","Unit","",am_list(am_Expr($check(v_at,"N","Expr.offset"),"host","Unit","appendInt",am_list(v_steps,am_numeral(v_at,0))))),am_Expr($check(v_at,"N","Expr.offset"),"const",(v_outcome).am_ty,"outcome$$",am_list(am_Expr($check(v_at,"N","Expr.offset"),"attempt",(v_outcome).am_ty,"",am_list(v_call)))),am_Expr($check(v_at,"N","Expr.offset"),"if","Unit","",am_list(am_resultSlot(v_outcome,"0","Bool"),am_list(am_resultGiven(v_at,v_ty,true,am_resultSlot(v_outcome,"1",$get(v_f,"ty")))),am_list())),am_Expr($check(v_at,"N","Expr.offset"),"if","Unit","",am_list(am_node2(v_at,"Bool","<",am_stepsLeft(v_at,0),am_numeral(v_at,0)),am_list(am_resultGiven(v_at,v_ty,false,am_faultOf(v_l,v_at,"OutOfSteps",am_list()))),am_list())),am_Expr($check(v_at,"N","Expr.offset"),"if","Unit","",am_list(am_node2(v_at,"Bool","==",am_stepsLeft(v_at,1),am_numeral(v_at,1)),am_list(am_resultGiven(v_at,v_ty,false,am_faultOf(v_l,v_at,"Refused",am_list()))),am_list())),am_resultGiven(v_at,v_ty,false,am_faultOf(v_l,v_at,"Failed",am_list(am_resultSlot(v_outcome,"1","String")))));
return am_Fn($check($get(v_f,"path"),"String","Fn.path"),$check(v_at,"N","Fn.offset"),am_methodName($get(v_f,"name"),v_method,"attempt"),"function",v_params,$check(v_ty,"String","Fn.ty"),am_list(),am_list(),v_body,am_list(),"");
}
}

function am_resultGiven(v_at,v_ty,v_good,v_value){
{
return am_Expr($check(v_at,"N","Expr.offset"),"return",$check(v_ty,"String","Expr.ty"),"",am_list(am_Expr($check(v_at,"N","Expr.offset"),"array",$check(v_ty,"String","Expr.ty"),"",am_list(am_literalBool(v_at,v_good),v_value))));
}
}

function am_faultOf(v_l,v_at,v_id,v_args){
{
return am_lowerVariant(v_l,am_Expr($check(v_at,"N","Expr.offset"),"variant","std$Algorithms$Fault",$check(v_id,"String","Expr.value"),$check(v_args,"List","Expr.args")));
}
}

function am_addMethods(v_l,v_functions){
{
const v_names = $get($get(v_l,"world"),"inspected");
const v_m = am_Metering($check(v_functions,"List","Metering.functions"),am_list(),am_list(),false);
let v_i = 0;
while ((v_i<am_len(v_names))) {
const v_f = am_find(v_functions,$at(v_names,v_i));
const v_methods = am_list("","reference");
let v_j = 0;
while ((v_j<am_len($get(v_f,"alternatives")))) {
am_push(v_methods,$get($at($get(v_f,"alternatives"),v_j),"name"));
v_j = $int((v_j+1));
}
v_j = 0;
while ((v_j<am_len(v_methods))) {
am_push((v_m).am_out,am_acceptsOf(v_f,$at(v_methods,v_j)));
if ((v_j>0)) {
am_push((v_m).am_out,am_runOf(v_f,$at(v_methods,v_j)));
}
am_push((v_m).am_out,am_triedOf(v_m,v_f,$at(v_methods,v_j)));
am_push((v_m).am_out,am_attemptOf(v_l,v_f,$at(v_methods,v_j)));
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len((v_m).am_out))) {
am_push($check(v_functions,"List","push.arg1"),$at((v_m).am_out,v_i));
v_i = $int((v_i+1));
}
}
}

function am_lowerAlone(v_l,v_f,v_e,v_params){
{
const v_outer = $get(v_l,"out");
const v_lines = am_list();
$set(v_l,"out",v_lines);
const v_value = am_lowerExpr(v_l,v_e);
$set(v_l,"out",v_outer);
if ((am_len(v_lines)===0)) {
return v_value;
}
am_push(v_lines,am_Expr((v_value).am_offset,"return",(v_value).am_ty,"",am_list(v_value)));
const v_id = ((am_plainName($get(v_f,"name"))+"$when")+am_text(am_len($get(v_l,"extras"))));
am_push($check($get(v_l,"extras"),"List","push.arg1"),am_Fn($check($get(v_f,"path"),"String","Fn.path"),(v_value).am_offset,v_id,"function",$check(v_params,"List","Fn.params"),(v_value).am_ty,am_list(),am_list(),v_lines,am_list(),""));
const v_args = am_list();
let v_i = 0;
while ((v_i<am_len(v_params))) {
am_push(v_args,am_Expr((v_value).am_offset,"var",$check($get($at(v_params,v_i),"ty"),"String","Expr.ty"),$check($get($at(v_params,v_i),"name"),"String","Expr.value"),am_list()));
v_i = $int((v_i+1));
}
return am_Expr((v_value).am_offset,"call",(v_value).am_ty,v_id,v_args);
}
}

function am_lowerAll(v_l,v_f,v_items,v_params){
{
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_items))) {
am_push(v_out,am_lowerAlone(v_l,v_f,$at(v_items,v_i),v_params));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_lowerFunction(v_l,v_f){
{
$set(v_l,"path",$get(v_f,"path"));
$set(v_l,"serial",0);
const v_params = am_spread(v_l,$get(v_f,"params"));
if (($get(v_f,"kind")==="record")) {
return am_Fn($check($get(v_f,"path"),"String","Fn.path"),$check($get(v_f,"offset"),"N","Fn.offset"),am_plainName($get(v_f,"name")),$check($get(v_f,"kind"),"String","Fn.kind"),v_params,am_plainName($get(v_f,"name")),am_list(),am_list(),am_list(),am_list(),$check($get(v_f,"scan"),"String","Fn.scan"));
}
const v_ty = am_firstType(v_l,$get(v_f,"ty"));
const v_after = am_list();
let v_i = 0;
while ((v_i<am_len(v_params))) {
am_push(v_after,$at(v_params,v_i));
v_i = $int((v_i+1));
}
am_push(v_after,am_Binding("result",v_ty,false));
const v_pre = am_lowerAll(v_l,v_f,$get(v_f,"pre"),v_params);
const v_post = am_lowerAll(v_l,v_f,$get(v_f,"post"),v_after);
let v_body = am_list();
if (($get(v_f,"kind")==="constant")) {
const v_value = am_lowerAlone(v_l,v_f,$at($get($at($get(v_f,"body"),0),"args"),0),am_list());
v_body = am_list(am_Expr((v_value).am_offset,"return",v_ty,"",am_list(v_value)));
}
else {
v_body = am_pruned(am_lowerLines(v_l,$get(v_f,"body")),am_list());
}
const v_alternatives = am_list();
v_i = 0;
while ((v_i<am_len($get(v_f,"alternatives")))) {
const v_alt = $at($get(v_f,"alternatives"),v_i);
am_push(v_alternatives,am_Alternative($check($get(v_alt,"name"),"String","Alternative.name"),am_lowerAlone(v_l,v_f,$get(v_alt,"guard"),v_params),am_lowerLines(v_l,$get(v_alt,"body"))));
v_i = $int((v_i+1));
}
return am_Fn($check($get(v_f,"path"),"String","Fn.path"),$check($get(v_f,"offset"),"N","Fn.offset"),am_plainName($get(v_f,"name")),$check($get(v_f,"kind"),"String","Fn.kind"),v_params,v_ty,v_pre,v_post,v_body,v_alternatives,$check($get(v_f,"scan"),"String","Fn.scan"));
}
}

function am_ensured(v_l,v_f,v_functions){
{
const v_inner = $dynamic("+",$get(v_f,"name"),"$body");
am_push($check(v_functions,"List","push.arg1"),am_lowerFunction(v_l,am_Fn($check($get(v_f,"path"),"String","Fn.path"),$check($get(v_f,"offset"),"N","Fn.offset"),$check(v_inner,"String","Fn.name"),"function",$check($get(v_f,"params"),"List","Fn.params"),$check($get(v_f,"ty"),"String","Fn.ty"),am_list(),am_list(),$check($get(v_f,"body"),"List","Fn.body"),am_list(),"")));
const v_args = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_f,"params")))) {
am_push(v_args,am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"var",$check($get($at($get(v_f,"params"),v_i),"ty"),"String","Expr.ty"),$check($get($at($get(v_f,"params"),v_i),"name"),"String","Expr.value"),am_list()));
v_i = $int((v_i+1));
}
const v_lines = am_list(am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"const",$check($get(v_f,"ty"),"String","Expr.ty"),"result",am_list(am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"call",$check($get(v_f,"ty"),"String","Expr.ty"),$check(v_inner,"String","Expr.value"),v_args))));
v_i = 0;
while ((v_i<am_len($get(v_f,"post")))) {
const v_wrong = am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"unary","Bool","!",am_list($at($get(v_f,"post"),v_i)));
const v_told = am_failure($get(v_f,"offset"),((am_shownName($get(v_f,"name"))+" failed ensures #")+am_text($int((v_i+1)))));
am_push(v_lines,am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"if","Unit","",am_list(v_wrong,am_list(v_told),am_list())));
v_i = $int((v_i+1));
}
am_push(v_lines,am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"return",$check($get(v_f,"ty"),"String","Expr.ty"),"",am_list(am_Expr($check($get(v_f,"offset"),"N","Expr.offset"),"var",$check($get(v_f,"ty"),"String","Expr.ty"),"result",am_list()))));
return am_Fn($check($get(v_f,"path"),"String","Fn.path"),$check($get(v_f,"offset"),"N","Fn.offset"),$check($get(v_f,"name"),"String","Fn.name"),$check($get(v_f,"kind"),"String","Fn.kind"),$check($get(v_f,"params"),"List","Fn.params"),$check($get(v_f,"ty"),"String","Fn.ty"),$check($get(v_f,"pre"),"List","Fn.pre"),am_list(),v_lines,am_list(),$check($get(v_f,"scan"),"String","Fn.scan"));
}
}

function am_usedNames(v_e,v_used){
{
if (($get(v_e,"kind")==="var")) {
if ((!am_contains(v_used,$get(v_e,"value")))) {
am_push($check(v_used,"List","push.arg1"),$get(v_e,"value"));
}
return undefined;
}
let v_i = 0;
while (((v_i<am_len($get(v_e,"args")))&&(!(($get(v_e,"kind")==="check")&&(v_i===1))))) {
am_usedNames($at($get(v_e,"args"),v_i),v_used);
v_i = $int((v_i+1));
}
}
}

function am_pruned(v_nodes,v_used){
{
const v_kept = am_list();
let v_i = am_len(v_nodes);
while ((v_i>0)) {
v_i = $int((v_i-1));
if (v_i<0) $uint(v_i,"i");
let v_line = $at(v_nodes,v_i);
const v_k = $get(v_line,"kind");
const v_a = $get(v_line,"args");
if ((!(((v_k==="const")&&(!am_contains(v_used,$get(v_line,"value"))))&&am_harmless($at(v_a,0))))) {
if ((v_k==="scope")) {
v_line = am_Expr($check($get(v_line,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_line,"ty"),"String","Expr.ty"),$check($get(v_line,"value"),"String","Expr.value"),am_list(am_pruned($at(v_a,0),v_used)));
}
else {
if ((v_k==="for")) {
v_line = am_Expr($check($get(v_line,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_line,"ty"),"String","Expr.ty"),$check($get(v_line,"value"),"String","Expr.value"),am_list($at(v_a,0),am_pruned($at(v_a,1),v_used)));
}
else {
if (((v_k==="if")||(v_k==="while"))) {
const v_second = am_pruned($at(v_a,2),v_used);
v_line = am_Expr($check($get(v_line,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_line,"ty"),"String","Expr.ty"),$check($get(v_line,"value"),"String","Expr.value"),am_list($at(v_a,0),am_pruned($at(v_a,1),v_used),v_second));
}
}
}
if ((v_k==="set")) {
am_usedNames($at(v_a,1),v_used);
am_push($check(v_used,"List","push.arg1"),$get(v_line,"value"));
}
else {
if ((v_k==="return")) {
let v_j = 0;
while ((v_j<am_len(v_a))) {
am_usedNames($at(v_a,v_j),v_used);
v_j = $int((v_j+1));
}
}
else {
if (((v_k!=="scope")&&(am_len(v_a)>0))) {
am_usedNames($at(v_a,0),v_used);
}
}
}
am_push(v_kept,v_line);
}
}
const v_out = am_list();
while ((am_len(v_kept)>0)) {
am_push(v_out,am_pop(v_kept));
}
return v_out;
}
}

function am_lowering(v_world,v_program){
{
return am_Lower($check(v_world,"World","Lower.world"),$check($get(v_program,"functions"),"List","Lower.functions"),am_list(),am_list(),am_list(),false,0,"",am_list(),am_list(),am_list());
}
}

function am_lowered(v_l,v_program,v_always,v_strict){
{
const v_world = $get(v_l,"world");
let v_high = (($check($get(v_world,"high"),"Bool","||")||$check(v_always,"Bool","||"))||(am_len($get(v_world,"instances"))>0));
let v_i = 0;
while ((v_i<am_len($get(v_world,"types")))) {
const v_def = $at($get(v_world,"types"),v_i);
v_high = ((v_high||$check($get(v_def,"made"),"Bool","||"))||($get(v_def,"kind")!=="record"));
v_i = $int((v_i+1));
}
if ((!v_high)) {
if ($check(v_strict,"Bool","if")) {
am_checkStrict(v_program);
}
return $check(v_program,"Program","return");
}
const v_functions = am_list();
v_i = 0;
while ((v_i<am_len($get(v_world,"types")))) {
const v_def = $at($get(v_world,"types"),v_i);
if ((!am_openType($get(v_def,"name")))) {
const v_id = am_plainName($get(v_def,"name"));
if ((($get(v_def,"kind")==="record")&&$check($get(v_def,"made"),"Bool","&&"))) {
am_push(v_functions,am_lowerFunction(v_l,am_Fn($check($get(v_def,"path"),"String","Fn.path"),$uint(0,"Fn.offset"),v_id,"record",$check($get(v_def,"members"),"List","Fn.params"),v_id,am_list(),am_list(),am_list(),am_list(),"")));
}
else {
if (((($get(v_def,"kind")==="enum")||($get(v_def,"kind")==="fn"))&&(!am_plainEnum(v_def)))) {
am_push(v_functions,am_Fn($check($get(v_def,"path"),"String","Fn.path"),$uint(0,"Fn.offset"),v_id,"record",am_enumLayout(v_l,v_def),v_id,am_list(),am_list(),am_list(),am_list(),"enum"));
}
}
}
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len($get(v_program,"functions")))) {
let v_f = $at($get(v_program,"functions"),v_i);
if (((am_len($get(v_f,"post"))>0)&&am_inPieces(v_world,$get(v_f,"ty")))) {
v_f = am_ensured(v_l,v_f,v_functions);
}
const v_def = am_find($get(v_world,"types"),$get(v_f,"ty"));
if ((!(((v_def!==false)&&($get(v_def,"kind")==="struct"))&&(($get(v_f,"kind")==="record")||($get(v_f,"kind")==="constant"))))) {
am_push(v_functions,am_lowerFunction(v_l,v_f));
}
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len($get(v_l,"extras")))) {
am_push(v_functions,$at($get(v_l,"extras"),v_i));
v_i = $int((v_i+1));
}
am_addMethods(v_l,v_functions);
if ($check(v_strict,"Bool","if")) {
am_checkStrict(am_Program(v_functions,$check($get(v_program,"exports"),"List","Program.exports"),$check($get(v_program,"entry"),"String","Program.entry")));
}
return am_Program(am_openRecords(v_functions,$get(v_program,"exports")),$check($get(v_program,"exports"),"List","Program.exports"),$check($get(v_program,"entry"),"String","Program.entry"));
}
}

class $type_Opening extends $Record {constructor(v_fn,v_index,v_shape,v_fields,v_passes,v_ok,v_snapshot,v_changes){super();this.am_fn=v_fn;this.am_index=v_index;this.am_shape=v_shape;this.am_fields=v_fields;this.am_passes=v_passes;this.am_ok=v_ok;this.am_snapshot=v_snapshot;this.am_changes=v_changes;}}
$define($type_Opening,"Opening",{am_ok:"Bool",am_snapshot:"Bool",am_changes:"Bool"});
function am_Opening(v_fn,v_index,v_shape,v_fields,v_passes,v_ok,v_snapshot,v_changes){return new $type_Opening(v_fn,v_index,v_shape,v_fields,v_passes,v_ok,v_snapshot,v_changes);}

class $type_Pass extends $Record {constructor(v_call,v_index){super();this.am_call=v_call;this.am_index=v_index;}}
$define($type_Pass,"Pass",{});
function am_Pass(v_call,v_index){return new $type_Pass(v_call,v_index);}

function am_openRecords(v_functions,v_exports){
{
const v_shapes = am_list();
const v_openings = am_list();
let v_i = 0;
while ((v_i<am_len(v_functions))) {
if (($get($at(v_functions,v_i),"kind")==="record")) {
am_push(v_shapes,$at(v_functions,v_i));
}
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len(v_functions))) {
const v_f = $at(v_functions,v_i);
let v_j = 0;
while ((($get(v_f,"kind")==="function")&&(v_j<am_len($get(v_f,"params"))))) {
const v_shape = am_find(v_shapes,$get($at($get(v_f,"params"),v_j),"ty"));
if ((v_shape!==false)) {
am_push(v_openings,am_openingOf(v_f,v_j,v_shape));
}
v_j = $int((v_j+1));
}
v_i = $int((v_i+1));
}
am_settleOpenings(v_openings);
const v_out = am_list();
v_i = 0;
while ((v_i<am_len(v_functions))) {
const v_f = $at(v_functions,v_i);
am_push(v_out,am_rewritten(v_f,$get(v_f,"name"),$get(v_f,"params"),v_openings,am_list()));
const v_own = am_openedParams(v_openings,$get(v_f,"name"));
if ((am_len(v_own)>0)) {
am_push(v_out,am_rewritten(v_f,$dynamic("+",$get(v_f,"name"),"$open"),am_openParams(v_f,v_own),v_openings,v_own));
}
v_i = $int((v_i+1));
}
return am_reachable(v_out,v_openings,v_exports);
}
}

function am_openingOf(v_f,v_index,v_shape){
{
const v_opening = am_Opening($check(v_f,"Fn","Opening.fn"),$check(v_index,"Z","Opening.index"),$check(v_shape,"Fn","Opening.shape"),am_list(),am_list(),true,false,false);
const v_blocks = am_list($get(v_f,"pre"),$get(v_f,"post"),$get(v_f,"body"));
let v_i = 0;
while ((v_i<am_len(v_blocks))) {
am_openUses(v_opening,$get($at($get(v_f,"params"),$check(v_index,"Number","index")),"name"),$at(v_blocks,v_i));
v_i = $int((v_i+1));
}
if (((v_opening).am_snapshot&&(v_opening).am_changes)) {
v_opening.am_ok = false;
}
return v_opening;
}
}

function am_openUses(v_opening,v_id,v_nodes){
{
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
am_openUse(v_opening,v_id,$at(v_nodes,v_i));
v_i = $int((v_i+1));
}
}
}

function am_openUse(v_opening,v_id,v_e){
{
const v_inner = am_innerBlocks(v_e);
if ((($get(v_e,"kind")==="set")||(($get(v_e,"kind")==="call")&&(!am_plainCall($get(v_e,"value")))))) {
$set(v_opening,"changes",true);
}
if ((($get(v_e,"kind")==="host")&&(!am_contains(am_list("intAt","numAt","setInt","setNum","codeUnit","load","loadReal","store","storeReal"),$get(v_e,"value"))))) {
$set(v_opening,"changes",true);
}
if ((($get(v_e,"kind")==="var")||($get(v_e,"kind")==="set"))) {
if (($get(v_e,"value")===v_id)) {
$set(v_opening,"ok",false);
}
if (($get(v_e,"kind")==="set")) {
am_openUse(v_opening,v_id,$at($get(v_e,"args"),1));
}
}
else {
if ((am_len(v_inner)>0)) {
if (($get(v_e,"kind")!=="scope")) {
am_openUse(v_opening,v_id,$at($get(v_e,"args"),0));
}
let v_i = 0;
while ((v_i<am_len(v_inner))) {
am_openUses(v_opening,v_id,$at(v_inner,v_i));
v_i = $int((v_i+1));
}
}
else {
if (((($get(v_e,"kind")==="field")&&($get($at($get(v_e,"args"),0),"kind")==="var"))&&($get($at($get(v_e,"args"),0),"value")===v_id))) {
const v_field = am_find($get($get(v_opening,"shape"),"params"),$get(v_e,"value"));
if (((v_field===false)||($check($get(v_field,"writable"),"Bool","&&")&&(!am_nativeScalar($get(v_field,"ty")))))) {
$set(v_opening,"ok",false);
}
else {
if ($check($get(v_field,"writable"),"Bool","if")) {
$set(v_opening,"snapshot",true);
}
if ((am_find($get(v_opening,"fields"),$get(v_e,"value"))===false)) {
am_push($check($get(v_opening,"fields"),"List","push.arg1"),v_field);
}
}
}
else {
if (($get(v_e,"kind")==="check")) {
am_openUse(v_opening,v_id,$at($get(v_e,"args"),0));
}
else {
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
const v_arg = $at($get(v_e,"args"),v_i);
if (((($get(v_e,"kind")==="call")&&($get(v_arg,"kind")==="var"))&&($get(v_arg,"value")===v_id))) {
am_push($check($get(v_opening,"passes"),"List","push.arg1"),am_Pass($check(v_e,"Expr","Pass.call"),v_i));
}
else {
am_openUse(v_opening,v_id,v_arg);
}
v_i = $int((v_i+1));
}
}
}
}
}
}
}

function am_openingFor(v_openings,v_callee,v_index){
{
let v_i = 0;
while ((v_i<am_len(v_openings))) {
const v_o = $at(v_openings,v_i);
if ((($check($get(v_o,"ok"),"Bool","&&")&&($get(v_o,"index")===v_index))&&($get($get(v_o,"fn"),"name")===v_callee))) {
return v_o;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_settleOpenings(v_openings){
{
let v_settled = false;
while ((!v_settled)) {
v_settled = true;
let v_i = 0;
while ((v_i<am_len(v_openings))) {
const v_o = $at(v_openings,v_i);
let v_j = 0;
while (($check($get(v_o,"ok"),"Bool","&&")&&(v_j<am_len($get(v_o,"passes"))))) {
const v_next = am_openingFor(v_openings,$get($get($at($get(v_o,"passes"),v_j),"call"),"value"),$get($at($get(v_o,"passes"),v_j),"index"));
if ((((v_next===false)||$check($get(v_next,"snapshot"),"Bool","||"))||(!am_opens($get($at($get(v_o,"passes"),v_j),"call"),v_openings)))) {
$set(v_o,"ok",false);
v_settled = false;
}
else {
if (am_addFields($get(v_o,"fields"),$get(v_next,"fields"))) {
v_settled = false;
}
}
v_j = $int((v_j+1));
}
if (($check($get(v_o,"ok"),"Bool","&&")&&(am_len($get(v_o,"fields"))>24))) {
$set(v_o,"ok",false);
v_settled = false;
}
v_i = $int((v_i+1));
}
}
}
}

function am_addFields(v_fields,v_more){
{
let v_added = false;
let v_i = 0;
while ((v_i<am_len(v_more))) {
if ((am_find(v_fields,$get($at(v_more,v_i),"name"))===false)) {
am_push($check(v_fields,"List","push.arg1"),$at(v_more,v_i));
v_added = true;
}
v_i = $int((v_i+1));
}
return v_added;
}
}

function am_openedParams(v_openings,v_id){
{
const v_own = am_list();
let v_i = 0;
while ((v_i<am_len(v_openings))) {
if (($check($get($at(v_openings,v_i),"ok"),"Bool","&&")&&($get($get($at(v_openings,v_i),"fn"),"name")===v_id))) {
am_push(v_own,$at(v_openings,v_i));
}
v_i = $int((v_i+1));
}
return v_own;
}
}

function am_openParams(v_f,v_own){
{
const v_params = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_f,"params")))) {
const v_o = am_openingFor(v_own,$get(v_f,"name"),v_i);
let v_j = 0;
while (((v_o!==false)&&(v_j<am_len($get(v_o,"fields"))))) {
am_push(v_params,am_Binding($check($dynamic("+",$dynamic("+",$get($at($get(v_f,"params"),v_i),"name"),"$"),$get($at($get(v_o,"fields"),v_j),"name")),"String","Binding.name"),$check($get($at($get(v_o,"fields"),v_j),"ty"),"String","Binding.ty"),false));
v_j = $int((v_j+1));
}
if ((v_o===false)) {
am_push(v_params,$at($get(v_f,"params"),v_i));
}
v_i = $int((v_i+1));
}
return v_params;
}
}

function am_rewritten(v_f,v_id,v_params,v_openings,v_own){
{
const v_alternatives = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_f,"alternatives")))) {
const v_alt = $at($get(v_f,"alternatives"),v_i);
am_push(v_alternatives,am_Alternative($check($get(v_alt,"name"),"String","Alternative.name"),am_openExpr($get(v_alt,"guard"),v_openings,v_own),am_openLines($get(v_alt,"body"),v_openings,v_own)));
v_i = $int((v_i+1));
}
return am_Fn($check($get(v_f,"path"),"String","Fn.path"),$check($get(v_f,"offset"),"N","Fn.offset"),$check(v_id,"String","Fn.name"),$check($get(v_f,"kind"),"String","Fn.kind"),$check(v_params,"List","Fn.params"),$check($get(v_f,"ty"),"String","Fn.ty"),am_openLines($get(v_f,"pre"),v_openings,v_own),am_openLines($get(v_f,"post"),v_openings,v_own),am_openLines($get(v_f,"body"),v_openings,v_own),v_alternatives,$check($get(v_f,"scan"),"String","Fn.scan"));
}
}

function am_openLines(v_nodes,v_openings,v_own){
{
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
am_push(v_out,am_openExpr($at(v_nodes,v_i),v_openings,v_own));
v_i = $int((v_i+1));
}
return v_out;
}
}

function am_openName(v_own,v_id){
{
let v_i = 0;
while ((v_i<am_len(v_own))) {
if (($get($at($get($get($at(v_own,v_i),"fn"),"params"),$check($get($at(v_own,v_i),"index"),"Number","index")),"name")===v_id)) {
return true;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_openExpr(v_e,v_openings,v_own){
{
const v_k = $get(v_e,"kind");
const v_a = $get(v_e,"args");
if ((v_k==="scope")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list(am_openLines($at(v_a,0),v_openings,v_own)));
}
if ((v_k==="for")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list(am_openExpr($at(v_a,0),v_openings,v_own),am_openLines($at(v_a,1),v_openings,v_own)));
}
if (((v_k==="if")||(v_k==="while"))) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list(am_openExpr($at(v_a,0),v_openings,v_own),am_openLines($at(v_a,1),v_openings,v_own),am_openLines($at(v_a,2),v_openings,v_own)));
}
if ((v_k==="set")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list($at(v_a,0),am_openExpr($at(v_a,1),v_openings,v_own)));
}
if ((v_k==="check")) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_list(am_openExpr($at(v_a,0),v_openings,v_own),$at(v_a,1)));
}
if ((((v_k==="field")&&($get($at(v_a,0),"kind")==="var"))&&am_openName(v_own,$get($at(v_a,0),"value")))) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"var",$check($get(v_e,"ty"),"String","Expr.ty"),$check($dynamic("+",$dynamic("+",$get($at(v_a,0),"value"),"$"),$get(v_e,"value")),"String","Expr.value"),am_list());
}
if ((v_k==="call")) {
return am_openCall(v_e,v_openings,v_own);
}
if ((am_len(v_a)===0)) {
return $check(v_e,"Expr","return");
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check(v_k,"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_openLines(v_a,v_openings,v_own));
}
}

function am_openPath(v_e){
{
let v_root = v_e;
while (($get(v_root,"kind")==="field")) {
v_root = $at($get(v_root,"args"),0);
}
return ($get(v_root,"kind")==="var");
}
}

function am_opens(v_e,v_openings){
{
let v_any = false;
let v_changing = false;
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
const v_o = am_openingFor(v_openings,$get(v_e,"value"),v_i);
if ((v_o!==false)) {
if ((!am_openPath($at($get(v_e,"args"),v_i)))) {
return false;
}
v_any = true;
v_changing = ((v_changing||$check($get(v_o,"snapshot"),"Bool","||"))||($get($at($get(v_e,"args"),v_i),"kind")==="field"));
}
v_i = $int((v_i+1));
}
return (v_any&&((!v_changing)||am_quietAll($get(v_e,"args"))));
}
}

function am_openCall(v_e,v_openings,v_own){
{
if ((!am_opens(v_e,v_openings))) {
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),$check($get(v_e,"kind"),"String","Expr.kind"),$check($get(v_e,"ty"),"String","Expr.ty"),$check($get(v_e,"value"),"String","Expr.value"),am_openLines($get(v_e,"args"),v_openings,v_own));
}
const v_args = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
const v_o = am_openingFor(v_openings,$get(v_e,"value"),v_i);
let v_j = 0;
while (((v_o!==false)&&(v_j<am_len($get(v_o,"fields"))))) {
const v_field = am_Expr($check($get($at($get(v_e,"args"),v_i),"offset"),"N","Expr.offset"),"field",$check($get($at($get(v_o,"fields"),v_j),"ty"),"String","Expr.ty"),$check($get($at($get(v_o,"fields"),v_j),"name"),"String","Expr.value"),am_list($at($get(v_e,"args"),v_i)));
am_push(v_args,am_openExpr(v_field,v_openings,v_own));
v_j = $int((v_j+1));
}
if ((v_o===false)) {
am_push(v_args,am_openExpr($at($get(v_e,"args"),v_i),v_openings,v_own));
}
v_i = $int((v_i+1));
}
return am_Expr($check($get(v_e,"offset"),"N","Expr.offset"),"call",$check($get(v_e,"ty"),"String","Expr.ty"),$check($dynamic("+",$get(v_e,"value"),"$open"),"String","Expr.value"),v_args);
}
}

function am_reachable(v_functions,v_openings,v_exports){
{
const v_wanted = am_list();
let v_i = 0;
while ((v_i<am_len(v_functions))) {
const v_f = $at(v_functions,v_i);
if ((am_contains(v_exports,$get(v_f,"name"))||(am_len(am_openedParams(v_openings,$get(v_f,"name")))===0))) {
if ((!am_openedVersion($get(v_f,"name")))) {
am_push(v_wanted,$get(v_f,"name"));
}
}
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len(v_wanted))) {
const v_f = am_find(v_functions,$at(v_wanted,v_i));
if ((v_f!==false)) {
am_callsIn($get(v_f,"pre"),v_wanted);
am_callsIn($get(v_f,"post"),v_wanted);
am_callsIn($get(v_f,"body"),v_wanted);
let v_j = 0;
while ((v_j<am_len($get(v_f,"alternatives")))) {
am_callsIn(am_list($get($at($get(v_f,"alternatives"),v_j),"guard")),v_wanted);
am_callsIn($get($at($get(v_f,"alternatives"),v_j),"body"),v_wanted);
v_j = $int((v_j+1));
}
}
v_i = $int((v_i+1));
}
const v_kept = am_list();
v_i = 0;
while ((v_i<am_len(v_functions))) {
if (am_contains(v_wanted,$get($at(v_functions,v_i),"name"))) {
am_push(v_kept,$at(v_functions,v_i));
}
v_i = $int((v_i+1));
}
return v_kept;
}
}

function am_openedVersion(v_id){
{
return ((am_len(v_id)>5)&&(am_slice(v_id,$int((am_len(v_id)-5)),am_len(v_id))==="$open"));
}
}

function am_callsIn(v_nodes,v_wanted){
{
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
const v_e = $at(v_nodes,v_i);
const v_inner = am_innerBlocks(v_e);
if ((am_len(v_inner)>0)) {
if (($get(v_e,"kind")!=="scope")) {
am_callsIn(am_list($at($get(v_e,"args"),0)),v_wanted);
}
let v_j = 0;
while ((v_j<am_len(v_inner))) {
am_callsIn($at(v_inner,v_j),v_wanted);
v_j = $int((v_j+1));
}
}
else {
if (($get(v_e,"kind")==="set")) {
am_callsIn(am_list($at($get(v_e,"args"),1)),v_wanted);
}
else {
if (($get(v_e,"kind")==="check")) {
am_callsIn(am_list($at($get(v_e,"args"),0)),v_wanted);
}
else {
if ((($get(v_e,"kind")==="call")&&(!am_contains(v_wanted,$get(v_e,"value"))))) {
am_push($check(v_wanted,"List","push.arg1"),$get(v_e,"value"));
}
am_callsIn($get(v_e,"args"),v_wanted);
}
}
}
v_i = $int((v_i+1));
}
}
}

function am_jsArgs(v_items,v_direct){
{
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_items))) {
am_push(v_out,am_jsValue($at(v_items,v_i),v_direct));
v_i = $int((v_i+1));
}
return am_join(v_out,",");
}
}

function am_js(v_e){
{
return am_jsValue(v_e,false);
}
}

function am_jsView(v_owner){
{
if (($get(v_owner,"kind")==="field")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+","$view_",$get($at($get(v_owner,"args"),0),"value")),"$"),$get(v_owner,"value")),"String","return");
}
return $check($dynamic("+","$view_",$get(v_owner,"value")),"String","return");
}
}

function am_jsIndex(v_e,v_direct){
{
let v_index = v_e;
if (((($get(v_index,"kind")==="check")&&($get(v_index,"value")==="buffer index"))&&am_integral($get($at($get(v_index,"args"),0),"ty")))) {
v_index = $at($get(v_index,"args"),0);
}
if ((($get(v_index,"kind")==="binary")&&($get(v_index,"ty")==="Z"))) {
return $check($dynamic("+",$dynamic("+",am_jsValue($at($get(v_index,"args"),0),v_direct),$get(v_index,"value")),am_jsValue($at($get(v_index,"args"),1),v_direct)),"String","return");
}
return am_jsValue(v_index,v_direct);
}
}

function am_jsList(v_e){
{
const v_names = am_list("newNums","$list","numAt","$item","setNum","$setWord","setAt","$setWord","appendNum","$append","append","$append","link","$checkEdge","cut","$cut","load","$load","loadReal","$loadReal","store","$put","storeReal","$putReal");
let v_i = 0;
while ((v_i<am_len(v_names))) {
if (($at(v_names,v_i)===$get(v_e,"value"))) {
return $check($at(v_names,$int((v_i+1))),"String","return");
}
v_i = $int((v_i+2));
}
return $check($dynamic("+","$sys.",$get(v_e,"value")),"String","return");
}
}

function am_jsSlot(v_ty,v_index){
{
if (am_numeric(v_ty)) {
return $check($dynamic("+",$dynamic("+","$numbers[",v_index),"]"),"String","return");
}
return $check($dynamic("+",$dynamic("+","$others[",v_index),"]"),"String","return");
}
}

function am_jsMemory(v_e,v_direct){
{
const v_a = $get(v_e,"args");
let v_code = (("$store("+am_jsValue($at(v_a,0),v_direct))+"),");
if ($check(v_direct,"Bool","if")) {
v_code = (am_jsView($at(v_a,0))+",");
}
const v_last = $at(v_a,$int((am_len(v_a)-1)));
if ((($get(v_last,"kind")==="var")||($get(v_last,"kind")==="literal"))) {
v_code = (v_code+am_jsIndex($at(v_a,1),v_direct));
}
else {
v_code = (v_code+am_jsValue($at(v_a,1),v_direct));
}
return (((((am_jsList(v_e)+"(")+v_code)+",")+am_jsArgs(am_slice(v_a,2,am_len(v_a)),v_direct))+")");
}
}

function am_jsLimits(v_ty){
{
const v_limits = am_list("i8","-128,127","u8","0,255","i16","-32768,32767","u16","0,65535","i32","-2147483648,2147483647","u32","0,4294967295");
let v_i = 0;
while (($at(v_limits,v_i)!==v_ty)) {
v_i = $int((v_i+2));
}
return $check($at(v_limits,$int((v_i+1))),"String","return");
}
}

function am_jsValue(v_e,v_direct){
{
const v_a = $get(v_e,"args");
const v_v = $get(v_e,"value");
const v_k = $get(v_e,"kind");
if ((v_k==="empty")) {
return "undefined";
}
if ((v_k==="var")) {
return $check($dynamic("+","v_",v_v),"String","return");
}
if ((v_k==="wide")) {
return $check($dynamic("+",$dynamic("+","(",v_v),"n)"),"String","return");
}
if ((v_k==="wideNeg")) {
return (((("$wide(-("+am_jsValue($at(v_a,0),v_direct))+"), ")+am_quote("i64"))+")");
}
if ((v_k==="wideCall")) {
return (((((("$wideOp("+am_quote($check(v_v,"String","quote.arg1")))+",")+am_quote($check($get(v_e,"ty"),"String","quote.arg1")))+",")+am_jsArgs(v_a,v_direct))+")");
}
if ((v_k==="wideOp")) {
return (((((("$wideOp("+am_quote($check(v_v,"String","quote.arg1")))+",")+am_quote($check($get($at(v_a,0),"ty"),"String","quote.arg1")))+",")+am_jsArgs(v_a,v_direct))+")");
}
if ((v_k==="literal")) {
if ((($get(v_e,"ty")==="Z")&&((am_len(v_v)>16)||((am_len(v_v)===16)&&($check(v_v,"String",">")>"9007199254740991"))))) {
return $check($dynamic("+",$dynamic("+","$int(",v_v),")"),"String","return");
}
return $check(v_v,"String","return");
}
if ((v_k==="constant")) {
if ((v_v==="pi")) {
return "Math.PI";
}
if ((v_v==="inf")) {
return "Infinity";
}
return "NaN";
}
if ((v_k==="check")) {
if ((($get(v_e,"ty")==="Number")&&am_numeric($get($at(v_a,0),"ty")))) {
return am_jsValue($at(v_a,0),v_direct);
}
if ((($get(v_e,"ty")==="Z")&&am_integral($get($at(v_a,0),"ty")))) {
return am_jsValue($at(v_a,0),v_direct);
}
const v_plain = (am_numeric($get($at(v_a,0),"ty"))||((($get(v_e,"ty")==="N")&&(!am_wideInteger($get($at(v_a,0),"ty"))))&&($get($at(v_a,0),"ty")!=="Any")));
if ((v_plain&&($get(v_e,"ty")==="N"))) {
return (((("$uint("+am_jsValue($at(v_a,0),v_direct))+",")+am_quote($check(v_v,"String","quote.arg1")))+")");
}
if ((v_plain&&($get(v_e,"ty")==="R"))) {
return (((("$real("+am_jsValue($at(v_a,0),v_direct))+",")+am_quote($check(v_v,"String","quote.arg1")))+")");
}
if ((v_plain&&($get(v_e,"ty")==="f32"))) {
return (((("$f32("+am_jsValue($at(v_a,0),v_direct))+",")+am_quote($check(v_v,"String","quote.arg1")))+")");
}
if ((v_plain&&am_boundedInteger($get(v_e,"ty")))) {
return (((((((("$within("+am_jsValue($at(v_a,0),v_direct))+",")+am_jsLimits($get(v_e,"ty")))+",")+am_quote($check($get(v_e,"ty"),"String","quote.arg1")))+",")+am_quote($check(v_v,"String","quote.arg1")))+")");
}
return (((((("$check("+am_jsValue($at(v_a,0),v_direct))+",")+am_quote($check($at(v_a,1),"String","quote.arg1")))+",")+am_quote($check(v_v,"String","quote.arg1")))+")");
}
if ((((v_k==="host")&&$check(v_direct,"Bool","&&"))&&(v_v==="intAt"))) {
return (((("$wordAt("+am_jsView($at(v_a,0)))+",")+am_jsIndex($at(v_a,1),v_direct))+")");
}
if ((((v_k==="host")&&$check(v_direct,"Bool","&&"))&&(v_v==="setInt"))) {
if ((($get($at(v_a,2),"kind")==="var")||($get($at(v_a,2),"kind")==="literal"))) {
return (((((("$setWordAt("+am_jsView($at(v_a,0)))+",")+am_jsIndex($at(v_a,1),v_direct))+",")+am_jsValue($at(v_a,2),v_direct))+")");
}
return (((((("$setWord("+am_jsView($at(v_a,0)))+",")+am_jsValue($at(v_a,1),v_direct))+",")+am_jsValue($at(v_a,2),v_direct))+")");
}
if (((v_k==="host")&&am_contains(am_list("load","loadReal","store","storeReal"),v_v))) {
return am_jsMemory(v_e,v_direct);
}
if ((v_k==="host")) {
return (((am_jsList(v_e)+"(")+am_jsArgs(v_a,v_direct))+")");
}
if ((v_k==="slot")) {
return am_jsSlot($get(v_e,"ty"),v_v);
}
if ((v_k==="agree")) {
return (("$same("+am_jsArgs(v_a,v_direct))+")");
}
if ((v_k==="attempt")) {
return (("$attempt(()=>"+am_jsValue($at(v_a,0),v_direct))+")");
}
if ((v_k==="call")) {
if ((((v_v==="len")&&$check(v_direct,"Bool","&&"))&&($get($at(v_a,0),"ty")==="IntBuffer"))) {
return (am_jsView($at(v_a,0))+".length");
}
if ((((v_v==="len")&&$check(v_direct,"Bool","&&"))&&($get($at(v_a,0),"ty")==="Bytes"))) {
return (am_jsView($at(v_a,0))+".byteLength");
}
if (((v_v==="len")&&(am_typedList($get($at(v_a,0),"ty"))||am_contains(am_list("String","Vec","NumBuffer"),$get($at(v_a,0),"ty"))))) {
return (("("+am_jsValue($at(v_a,0),v_direct))+").length");
}
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","am_",v_v),"("),am_jsArgs(v_a,v_direct)),")"),"String","return");
}
if ((v_k==="array")) {
const v_code = (("["+am_jsArgs(v_a,v_direct))+"]");
if (am_typedList($get(v_e,"ty"))) {
return (((("$snapshot("+v_code)+",")+am_quote($check($get(v_e,"ty"),"String","quote.arg1")))+")");
}
return v_code;
}
if (((v_k==="field")&&(!am_primitive($get($at(v_a,0),"ty"))))) {
return $check($dynamic("+",(("("+am_jsValue($at(v_a,0),v_direct))+").am_"),v_v),"String","return");
}
if ((v_k==="field")) {
return (((("$get("+am_jsValue($at(v_a,0),v_direct))+",")+am_quote($check(v_v,"String","quote.arg1")))+")");
}
if ((v_k==="at")) {
if ((am_typedList($get($at(v_a,0),"ty"))||($get($at(v_a,0),"ty")==="Vec"))) {
return (("$item("+am_jsArgs(v_a,v_direct))+")");
}
if (($get($at(v_a,0),"ty")==="String")) {
return (("$index("+am_jsArgs(v_a,v_direct))+")");
}
return (("$at("+am_jsArgs(v_a,v_direct))+")");
}
if ((v_k==="letIn")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","((v_",v_v),")=>"),am_jsValue($at(v_a,1),v_direct)),")("),am_jsValue($at(v_a,0),v_direct)),")"),"String","return");
}
if ((v_k==="cases")) {
let v_code = "(";
let v_i = 0;
while (($int((v_i+1))<am_len(v_a))) {
v_code = ((((v_code+am_jsValue($at(v_a,v_i),v_direct))+"?")+am_jsValue($at(v_a,$int((v_i+1))),v_direct))+":");
v_i = $int((v_i+2));
}
return ((v_code+am_jsValue($at(v_a,v_i),v_direct))+")");
}
if (((v_k==="unary")&&(v_v==="~"))) {
return (("$int(-1-"+am_jsValue($at(v_a,0),v_direct))+")");
}
if ((v_k==="unary")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+","(",v_v),am_jsValue($at(v_a,0),v_direct)),")"),"String","return");
}
if (((v_k==="binary")&&am_bitwise(v_v))) {
const v_names = am_list("&","$and","|","$or","xor","$xor","<<","$shl",">>","$shr");
let v_n = 0;
while (($at(v_names,v_n)!==v_v)) {
v_n = $int((v_n+2));
}
return $check($dynamic("+",$dynamic("+",$dynamic("+",$at(v_names,$int((v_n+1))),"("),am_jsArgs(v_a,v_direct)),")"),"String","return");
}
if ((v_k==="binary")) {
let v_op = v_v;
if (((v_v==="==")||(v_v==="!="))) {
v_op = $dynamic("+",v_v,"=");
}
if ((v_v==="^")) {
v_op = "**";
}
if (($get(v_e,"ty")==="Any")) {
return (((("$dynamic("+am_quote($check(v_v,"String","quote.arg1")))+",")+am_jsArgs(v_a,v_direct))+")");
}
const v_code = $dynamic("+",$dynamic("+",$dynamic("+",("("+am_jsValue($at(v_a,0),v_direct)),v_op),am_jsValue($at(v_a,1),v_direct)),")");
if (($get(v_e,"ty")==="Z")) {
return $check($dynamic("+",$dynamic("+","$int(",v_code),")"),"String","return");
}
return $check(v_code,"String","return");
}
am_fail($check($dynamic("+","unknown expression ",v_k),"String","fail.arg1"));
return "";
}
}

function am_jsWhile(v_condition,v_body,v_steps){
{
const v_plan = am_newIntegerLoop();
let v_bindings = "";
if (am_integerLoop(v_plan,v_condition,v_body,v_steps)) {
let v_i = 0;
while ((v_i<am_len((v_plan).am_views))) {
const v_view = $at((v_plan).am_views,v_i);
if ((($get(v_view,"ty")==="IntBuffer")||($get(v_view,"ty")==="Bytes"))) {
v_bindings = (((((v_bindings+"const ")+am_jsView(v_view))+"=$store(")+am_js(v_view))+");");
}
v_i = $int((v_i+1));
}
}
const v_direct = (v_bindings!=="");
let v_head = (("while ("+am_jsValue(v_condition,v_direct))+") ");
if ((am_len(v_steps)>0)) {
const v_parts = am_list();
let v_k = 0;
while ((v_k<am_len(v_steps))) {
am_push(v_parts,am_jsChange($at(v_steps,v_k),v_direct));
v_k = $int((v_k+1));
}
v_head = (((("for (;"+am_jsValue(v_condition,v_direct))+";")+am_join(v_parts,","))+") ");
}
const v_loop = (v_head+am_jsLines(v_body,v_direct));
if (v_direct) {
return ((("{"+v_bindings)+v_loop)+"}");
}
return v_loop;
}
}

function am_jsCompound(v_index,v_write,v_direct){
{
let v_once = am_js(v_index);
if ($check(v_direct,"Bool","if")) {
v_once = am_jsIndex(v_index,v_direct);
}
return (((("{const v_$index = "+v_once)+";")+am_jsValue(v_write,v_direct))+";}\n");
}
}

function am_jsChange(v_item,v_direct){
{
const v_a = $get(v_item,"args");
const v_id = $dynamic("+","v_",$get(v_item,"value"));
if (($get(v_item,"kind")==="assign")) {
return $check($dynamic("+",$dynamic("+",v_id," = "),am_jsValue($at(v_a,0),v_direct)),"String","return");
}
if ((am_scalarType($get(v_item,"ty"))||($get(v_item,"ty")==="Number"))) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_id,".am_"),$at(v_a,0))," = "),am_js($at(v_a,1))),"String","return");
}
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","$set(",v_id),","),am_quote($check($at(v_a,0),"String","quote.arg1"))),","),am_js($at(v_a,1))),")"),"String","return");
}
}

function am_jsBare(v_e,v_direct){
{
if ((am_jsLoose(v_e)==="")) {
return am_jsValue(v_e,v_direct);
}
if (($get(v_e,"kind")==="check")) {
return am_jsValue($at($get(v_e,"args"),0),v_direct);
}
return (((am_jsWords($at($get(v_e,"args"),0),v_direct)+"[")+am_jsIndex($at($get(v_e,"args"),1),v_direct))+"]");
}
}

function am_jsWords(v_e,v_direct){
{
if (($get(v_e,"ty")==="IntBuffer")) {
return (("$store("+am_jsValue(v_e,v_direct))+")");
}
return am_jsValue(v_e,v_direct);
}
}

function am_jsLoose(v_e){
{
if (((($get(v_e,"kind")==="check")&&($get(v_e,"ty")==="R"))&&am_numeric($get($at($get(v_e,"args"),0),"ty")))) {
return "real";
}
if (((($get(v_e,"kind")==="check")&&($get(v_e,"ty")==="N"))&&am_integral($get($at($get(v_e,"args"),0),"ty")))) {
return "uint";
}
const v_reads = ((($get(v_e,"kind")==="host")&&(($get(v_e,"value")==="numAt")||($get(v_e,"value")==="intAt")))||(($get(v_e,"kind")==="at")&&($get($at($get(v_e,"args"),0),"ty")==="Vec")));
if ((v_reads&&am_loopIndexed($at($get(v_e,"args"),1)))) {
return "read";
}
return "";
}
}

function am_loopIndexed(v_e){
{
if (($get(v_e,"kind")==="check")) {
return ((($get(v_e,"value")==="buffer index")&&am_integral($get($at($get(v_e,"args"),0),"ty")))&&am_loopIndexed($at($get(v_e,"args"),0)));
}
return (($get(v_e,"kind")==="var")||($get(v_e,"kind")==="literal"));
}
}

function am_jsGuard(v_id,v_e,v_direct){
{
const v_kind = am_jsLoose(v_e);
if ((v_kind==="real")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","if (",v_id),"-"),v_id),"!==0) $real("),v_id),","),am_quote($check($get(v_e,"value"),"String","quote.arg1"))),");\n"),"String","return");
}
if ((v_kind==="uint")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","if (",v_id),"<0) $uint("),v_id),","),am_quote($check($get(v_e,"value"),"String","quote.arg1"))),");\n"),"String","return");
}
if ((v_kind==="read")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","if (",v_id),"===undefined) $badIndex("),am_jsIndex($at($get(v_e,"args"),1),v_direct)),");\n"),"String","return");
}
return "";
}
}

function am_jsPut(v_e,v_direct){
{
const v_value = $at($get(v_e,"args"),2);
let v_code = (((((("{const $xs="+am_jsWords($at($get(v_e,"args"),0),v_direct))+",$i=")+am_jsIndex($at($get(v_e,"args"),1),v_direct))+",$x=")+am_jsBare(v_value,v_direct))+";");
if ((am_jsLoose(v_value)==="real")) {
v_code = (((v_code+"if ($x-$x!==0) $badValue($i,$x,")+am_quote($check($get(v_value,"value"),"String","quote.arg1")))+");");
}
else {
v_code = (v_code+am_jsGuard("$x",v_value,v_direct));
}
return (v_code+"if (!($i>=0&&$i<$xs.length)) $badIndex($i);$xs[$i]=$x;}\n");
}
}

function am_jsLine(v_item,v_direct){
{
const v_a = $get(v_item,"args");
const v_k = $get(v_item,"kind");
const v_id = $dynamic("+","v_",$get(v_item,"value"));
if ((v_k==="if")) {
let v_line = ((("if ("+am_jsValue($at(v_a,0),v_direct))+") ")+am_jsLines($at(v_a,1),v_direct));
if ((am_len($at(v_a,2))>0)) {
v_line = ((v_line+"else ")+am_jsLines($at(v_a,2),v_direct));
}
return v_line;
}
if ((v_k==="while")) {
return am_jsWhile($at(v_a,0),$at(v_a,1),$at(v_a,2));
}
if ((v_k==="scope")) {
return am_jsLines($at(v_a,0),v_direct);
}
if (((v_k==="break")||(v_k==="continue"))) {
return $check($dynamic("+",v_k,";\n"),"String","return");
}
if (((v_k==="for")&&am_typedList($get($at(v_a,0),"ty")))) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",(("for (let $xs="+am_js($at(v_a,0)))+",$i=0;$i<$xs.length;$i++){const "),v_id),"=$xs[$i];"),am_jsBlock($at(v_a,1))),"}\n"),"String","return");
}
if ((v_k==="for")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","for (const ",v_id)," of $seq("),am_js($at(v_a,0))),")) "),am_jsBlock($at(v_a,1))),"String","return");
}
if ((((v_k==="assign")&&(!$check(v_direct,"Bool","!")))&&(am_jsLoose($at(v_a,0))!==""))) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_id," = "),am_jsBare($at(v_a,0),v_direct)),";\n"),am_jsGuard(v_id,$at(v_a,0),v_direct)),"String","return");
}
if (((v_k==="set")||(v_k==="assign"))) {
return (am_jsChange(v_item,v_direct)+";\n");
}
if ((((v_k==="eval")&&($get($at(v_a,0),"kind")==="letIn"))&&($get($at(v_a,0),"value")==="$index"))) {
return am_jsCompound($at($get($at(v_a,0),"args"),0),$at($get($at(v_a,0),"args"),1),v_direct);
}
if (((v_k==="return")&&(am_len(v_a)>1))) {
let v_code = "return (";
let v_i = 1;
while ((v_i<am_len(v_a))) {
v_code = ((((v_code+am_jsSlot($get($at(v_a,v_i),"ty"),am_text(v_i)))+"=")+am_jsValue($at(v_a,v_i),v_direct))+",");
v_i = $int((v_i+1));
}
return ((v_code+am_jsValue($at(v_a,0),v_direct))+");\n");
}
if ((((v_k==="eval")&&($get($at(v_a,0),"kind")==="host"))&&(($get($at(v_a,0),"value")==="setNum")||($get($at(v_a,0),"value")==="setAt")))) {
return am_jsPut($at(v_a,0),v_direct);
}
if (((((v_k==="const")||(v_k==="let"))&&(!$check(v_direct,"Bool","!")))&&(am_jsLoose($at(v_a,0))!==""))) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_k," "),v_id)," = "),am_jsBare($at(v_a,0),v_direct)),";\n"),am_jsGuard(v_id,$at(v_a,0),v_direct)),"String","return");
}
const v_rhs = (am_jsValue($at(v_a,0),v_direct)+";\n");
if ((v_k==="return")) {
return ("return "+v_rhs);
}
if ((v_k==="eval")) {
return v_rhs;
}
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_k," "),v_id)," = "),v_rhs),"String","return");
}
}

function am_jsBlock(v_nodes){
{
return am_jsLines(v_nodes,false);
}
}

function am_jsLines(v_nodes,v_direct){
{
const v_lines = am_list("{\n");
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
am_push(v_lines,am_jsLine($at(v_nodes,v_i),v_direct));
v_i = $int((v_i+1));
}
return (am_join(v_lines,"")+"}\n");
}
}

function am_jsContracts(v_tests,v_label){
{
let v_code = "";
let v_i = 0;
while ((v_i<am_len(v_tests))) {
v_code = (((((v_code+"$contract(")+am_js($at(v_tests,v_i)))+",")+am_quote($check($dynamic("+",$dynamic("+",v_label," #"),am_text($int((v_i+1)))),"String","quote.arg1")))+");\n");
v_i = $int((v_i+1));
}
return v_code;
}
}

function am_jsBody(v_f,v_body,v_scan){
{
const v_before = am_jsContracts($get(v_f,"pre"),(am_shownName($get(v_f,"name"))+" failed requires"));
const v_after = am_jsContracts($get(v_f,"post"),(am_shownName($get(v_f,"name"))+" failed ensures"));
let v_blockCode = am_jsBlock(v_body);
if ((v_scan!=="")) {
let v_call = $dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","$firstIndex(v_",$get($at($get(v_f,"params"),0),"name")),",v_"),$get($at($get(v_f,"params"),1),"name")),")");
if ((v_scan==="contains")) {
v_call = $dynamic("+",v_call,">=0");
}
v_blockCode = $check($dynamic("+",$dynamic("+","{return ",v_call),";}\n"),"String","blockCode");
}
if ((v_after==="")) {
return ((("{\n"+v_before)+v_blockCode)+"}\n");
}
return (((((("{\n"+v_before)+"const v_result = (() => ")+v_blockCode)+")();\n")+v_after)+"return v_result;\n}\n");
}
}

function am_jsFunction(v_f,v_mode){
{
const v_params = am_list();
const v_fields = am_list();
const v_types = am_list();
const v_inputs = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_f,"params")))) {
const v_param = $at($get(v_f,"params"),v_i);
const v_key = $dynamic("+","am_",$get(v_param,"name"));
const v_argName = $dynamic("+","v_",$get(v_param,"name"));
am_push(v_params,v_argName);
am_push(v_inputs,am_quote($check($get(v_param,"ty"),"String","quote.arg1")));
am_push(v_fields,$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","this.",v_key),"="),v_argName),";"));
if ($check($get(v_param,"writable"),"Bool","if")) {
am_push(v_types,$dynamic("+",$dynamic("+",v_key,":"),am_quote($check($get(v_param,"ty"),"String","quote.arg1"))));
}
v_i = $int((v_i+1));
}
const v_args = (("("+am_join(v_params,","))+")");
const v_head = $dynamic("+",$dynamic("+","function am_",$get(v_f,"name")),v_args);
if (($get(v_f,"kind")==="record")) {
const v_kind = $dynamic("+","$type_",$get(v_f,"name"));
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","class ",v_kind)," extends $Record {constructor"),v_args),"{super();"),am_join(v_fields,"")),"}}\n"),"$define("),v_kind),","),am_quote($check($get(v_f,"name"),"String","quote.arg1"))),",{"),am_join(v_types,",")),"});\n"),v_head),"{return new "),v_kind),v_args),";}\n"),"String","return");
}
if (($get(v_f,"kind")==="constant")) {
const v_kept = $dynamic("+","$constant_",$get(v_f,"name"));
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","let ",v_kept),";\n"),v_head),"{ return "),v_kept)," ??= "),am_js($at($get($at($get(v_f,"body"),0),"args"),0))),"; }\n"),"String","return");
}
let v_scan = $get(v_f,"scan");
if ((v_mode==="probe")) {
v_scan = "";
}
if (($get(v_f,"kind")!=="algorithm")) {
return $check($dynamic("+",v_head,am_jsBody(v_f,$get(v_f,"body"),v_scan)),"String","return");
}
const v_variants = am_list();
v_i = 0;
while ((v_i<am_len($get(v_f,"alternatives")))) {
const v_alt = $at($get(v_f,"alternatives"),v_i);
am_push(v_variants,(((((((((("{name:"+am_quote($check($get(v_alt,"name"),"String","quote.arg1")))+",guard:")+v_args)+"=>")+am_js($get(v_alt,"guard")))+",run:")+v_args)+"=>")+am_jsBody(v_f,$get(v_alt,"body"),""))+"}"));
v_i = $int((v_i+1));
}
const v_valid = am_jsContracts($get(v_f,"pre"),(am_shownName($get(v_f,"name"))+" failed requires"));
let v_dispatch = $dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_head,"{return $dispatch("),am_quote($check($get(v_f,"name"),"String","quote.arg1"))),",["),am_join(v_params,",")),"]);}\n");
if (((am_len($get(v_f,"params"))===2)&&(am_len($get(v_f,"alternatives"))>0))) {
const v_family = $dynamic("+","$family_",$get(v_f,"name"));
v_dispatch = $dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","const ",v_family),"=$families.get("),am_quote($check($get(v_f,"name"),"String","quote.arg1"))),");\n"),v_head),"{return $dispatchPair("),v_family),","),am_join(v_params,",")),");}\n");
}
return $check($dynamic("+",(((((((((((((((("$families.set("+am_quote($check($get(v_f,"name"),"String","quote.arg1")))+",{name:")+am_quote($check($get(v_f,"name"),"String","quote.arg1")))+",types:[")+am_join(v_inputs,","))+"],validate:")+v_args)+"=>{")+v_valid)+"},reference:")+v_args)+"=>")+am_jsBody(v_f,$get(v_f,"body"),v_scan))+",variants:[")+am_join(v_variants,","))+"]});\n"),v_dispatch),"String","return");
}
}

function am_jsNames(v_items){
{
const v_out = am_list();
let v_i = 0;
while ((v_i<am_len(v_items))) {
am_push(v_out,am_quote($check($at(v_items,v_i),"String","quote.arg1")));
v_i = $int((v_i+1));
}
return (("["+am_join(v_out,","))+"]");
}
}

function am_partNamesOf(v_parts){
{
const v_names = am_list();
let v_i = 0;
while ((v_i<am_len(v_parts))) {
am_push(v_names,$get($at(v_parts,v_i),"name"));
v_i = $int((v_i+1));
}
return v_names;
}
}

function am_partTypesOf(v_parts){
{
const v_types = am_list();
let v_i = 0;
while ((v_i<am_len(v_parts))) {
am_push(v_types,$get($at(v_parts,v_i),"ty"));
v_i = $int((v_i+1));
}
return v_types;
}
}

class $type_Library extends $Record {constructor(v_l,v_table,v_seen,v_owner){super();this.am_l=v_l;this.am_table=v_table;this.am_seen=v_seen;this.am_owner=v_owner;}}
$define($type_Library,"Library",{am_owner:"Fn"});
function am_Library(v_l,v_table,v_seen,v_owner){return new $type_Library(v_l,v_table,v_seen,v_owner);}

function am_shareType(v_share,v_ty){
{
const v_l = $get(v_share,"l");
if (am_contains($get(v_share,"seen"),v_ty)) {
return undefined;
}
am_push($check($get(v_share,"seen"),"List","push.arg1"),v_ty);
if (am_fallible(v_ty)) {
am_shareType(v_share,am_payloadType(v_ty,true));
am_shareType(v_share,am_payloadType(v_ty,false));
am_enterShape(v_share,v_ty,"result",("types:"+am_jsNames(am_list(am_payloadType(v_ty,true),am_payloadType(v_ty,false)))));
return undefined;
}
if (am_typedList(v_ty)) {
am_shareType(v_share,am_element(v_ty));
if ((!am_described($get(v_l,"world"),v_ty))) {
am_enterShape(v_share,v_ty,"array",((("types:"+am_jsNames(am_list(am_element(v_ty))))+",core:")+am_quote(am_coreType(v_l,v_ty))));
}
return undefined;
}
const v_def = am_find($get($get(v_l,"world"),"types"),v_ty);
if ((((v_def!==false)&&($get(v_def,"kind")==="fn"))||(am_listed(v_ty)&&(v_ty!=="IntBuffer")))) {
am_refuseType(v_share,v_ty);
}
if ((v_def===false)) {
return undefined;
}
if (($get(v_def,"kind")==="enum")) {
am_shareEnum(v_share,v_def);
}
else {
am_shareFields(v_share,v_def);
}
}
}

function am_refuseType(v_share,v_ty){
{
am_fail($check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$get($get(v_share,"owner"),"path"),": JavaScript cannot check a "),am_typeName(v_ty)),", which "),am_shownName($get($get(v_share,"owner"),"name")))," shares"),"String","fail.arg1"));
}
}

function am_enterShape(v_share,v_ty,v_kind,v_details){
{
am_push($check($get(v_share,"table"),"List","push.arg1"),$dynamic("+",$dynamic("+",(((((am_quote($check(v_ty,"String","quote.arg1"))+":{kind:")+am_quote($check(v_kind,"String","quote.arg1")))+",name:")+am_quote(am_typeName(v_ty)))+","),v_details),"}"));
}
}

function am_shareFields(v_share,v_def){
{
const v_l = $get(v_share,"l");
const v_types = am_partTypesOf($get(v_def,"members"));
let v_i = 0;
while ((v_i<am_len(v_types))) {
if (($check($get($at($get(v_def,"members"),v_i),"writable"),"Bool","||")||(!am_holdsData($get(v_l,"world"),$at(v_types,v_i),am_list())))) {
am_fail($check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$get($get(v_share,"owner"),"path"),": a library shares only records with immutable scalar, typed array or data fields: "),am_typeName($get(v_def,"name"))),"."),$get($at($get(v_def,"members"),v_i),"name")),"String","fail.arg1"));
}
am_shareType(v_share,$at(v_types,v_i));
v_i = $int((v_i+1));
}
let v_parts = am_spread(v_l,$get(v_def,"members"));
if (($get(v_def,"kind")==="struct")) {
v_parts = am_pieces(v_l,$get(v_def,"name"));
}
const v_slots = am_list();
v_i = 0;
while ((v_i<am_len(v_parts))) {
let v_id = $get($at(v_parts,v_i),"name");
if (($get(v_def,"kind")==="struct")) {
v_id = am_slice(v_id,1,am_len(v_id));
}
am_push(v_slots,v_id);
v_i = $int((v_i+1));
}
let v_details = ((((((("fields:"+am_jsNames(am_partNamesOf($get(v_def,"members"))))+",types:")+am_jsNames(v_types))+",slots:")+am_jsNames(v_slots))+",make:am_")+am_coreType(v_l,$get(v_def,"name")));
if (($get(v_def,"kind")==="struct")) {
const v_numbers = am_list();
v_i = 0;
while ((v_i<am_len(v_parts))) {
am_push(v_numbers,am_text(am_numeric($get($at(v_parts,v_i),"ty"))));
v_i = $int((v_i+1));
}
v_details = ((((v_details+",numbers:[")+am_join(v_numbers,","))+"],tuple:")+am_text(am_tupleType($get(v_def,"name"))));
}
am_enterShape(v_share,$get(v_def,"name"),$get(v_def,"kind"),v_details);
}
}

function am_shareEnum(v_share,v_def){
{
const v_l = $get(v_share,"l");
if (am_plainEnum(v_def)) {
am_enterShape(v_share,$get(v_def,"name"),"plain",("tags:"+am_jsNames(am_partNamesOf($get(v_def,"members")))));
return undefined;
}
const v_variants = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_def,"members")))) {
const v_variant = $at($get(v_def,"members"),v_i);
const v_types = am_partTypesOf($get(v_variant,"fields"));
let v_j = 0;
while ((v_j<am_len(v_types))) {
if ((!am_holdsData($get(v_l,"world"),$at(v_types,v_j),am_list()))) {
am_refuseType(v_share,$get(v_def,"name"));
}
if ((am_optional($get(v_def,"name"))&&am_optional($at(v_types,v_j)))) {
am_refuseType(v_share,$get(v_def,"name"));
}
am_shareType(v_share,$at(v_types,v_j));
v_j = $int((v_j+1));
}
am_push(v_variants,(((((("["+am_quote($check($get(v_variant,"name"),"String","quote.arg1")))+",")+am_jsNames(v_types))+",")+am_jsNames(am_slotNames(am_spread(v_l,$get(v_variant,"fields")))))+"]"));
v_i = $int((v_i+1));
}
let v_kind = "enum";
if (am_optional($get(v_def,"name"))) {
v_kind = "option";
}
am_enterShape(v_share,$get(v_def,"name"),v_kind,((((("variants:["+am_join(v_variants,","))+"],slots:")+am_jsNames(am_partNamesOf(am_enumLayout(v_l,v_def))))+",make:am_")+am_plainName($get(v_def,"name"))));
}
}

function am_jsLibrary(v_l,v_program){
{
const v_nobody = am_Fn($check($get(v_l,"path"),"String","Fn.path"),$uint(0,"Fn.offset"),"","",am_list(),"Unit",am_list(),am_list(),am_list(),am_list(),"");
const v_share = am_Library($check(v_l,"Lower","Library.l"),am_list(),am_list(),v_nobody);
const v_names = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_program,"exports")))) {
const v_id = $at($get(v_program,"exports"),v_i);
const v_ty = am_exportedType(v_id);
const v_def = am_find($get($get(v_l,"world"),"types"),v_ty);
const v_f = am_find($get(v_program,"functions"),v_ty);
if (((v_def!==false)&&($get(v_def,"kind")==="enum"))) {
$set(v_share,"owner",am_Fn($check($get(v_def,"path"),"String","Fn.path"),$uint(0,"Fn.offset"),$check(v_id,"String","Fn.name"),"enum",am_list(),v_ty,am_list(),am_list(),am_list(),am_list(),""));
am_shareType(v_share,v_ty);
am_push(v_names,(((("["+am_quote($check(v_id,"String","quote.arg1")))+"]:$members(")+am_quote(v_ty))+")"));
}
else {
if ((v_f!==false)) {
$set(v_share,"owner",$check(v_f,"Fn","owner"));
am_shareType(v_share,$get(v_f,"ty"));
const v_types = am_partTypesOf($get(v_f,"params"));
let v_j = 0;
while ((v_j<am_len(v_types))) {
am_shareType(v_share,$at(v_types,v_j));
v_j = $int((v_j+1));
}
let v_maker = $dynamic("+","am_",$get(v_f,"name"));
if (((v_def!==false)&&($get(v_def,"kind")==="struct"))) {
v_maker = "false";
}
if (($get(v_f,"kind")==="constant")) {
am_push(v_names,$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",(("["+am_quote($check(v_id,"String","quote.arg1")))+"]:$external("),v_maker),",[],"),am_quote($check($get(v_f,"ty"),"String","quote.arg1"))),")()"));
}
else {
am_push(v_names,$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",(("["+am_quote($check(v_id,"String","quote.arg1")))+"]:$external("),v_maker),","),am_jsNames(v_types)),","),am_quote($check($get(v_f,"ty"),"String","quote.arg1"))),")"));
}
}
}
v_i = $int((v_i+1));
}
if ((am_len(v_names)===0)) {
am_fail("library needs an export declaration that is not generic");
}
return (((("$share({"+am_join((v_share).am_table,","))+"});\nmodule.exports = {")+am_join(v_names,","))+"};");
}
}

function am_exportedType(v_id){
{
if ((v_id==="R")) {
return "$R";
}
return $check(v_id,"String","return");
}
}

class $type_XCode extends $Record {constructor(v_lines,v_slots,v_functions,v_resumes,v_natives,v_loops,v_exits,v_serial){super();this.am_lines=v_lines;this.am_slots=v_slots;this.am_functions=v_functions;this.am_resumes=v_resumes;this.am_natives=v_natives;this.am_loops=v_loops;this.am_exits=v_exits;this.am_serial=v_serial;}}
$define($type_XCode,"XCode",{am_serial:"Z"});
function am_XCode(v_lines,v_slots,v_functions,v_resumes,v_natives,v_loops,v_exits,v_serial){return new $type_XCode(v_lines,v_slots,v_functions,v_resumes,v_natives,v_loops,v_exits,v_serial);}

function am_xLabel(v_c){
{
$set(v_c,"serial",$dynamic("+",$get(v_c,"serial"),1));
return ("."+am_text($get(v_c,"serial")));
}
}

function am_xMark(v_c,v_label){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),$dynamic("+",":",v_label));
}
}

function am_xJump(v_c,v_op,v_label){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),v_op);
am_push($check($get(v_c,"lines"),"List","push.arg1"),$dynamic("+","@",v_label));
}
}

function am_xOp(v_c,v_op){
{
am_xJump(v_c,"e8",$dynamic("+","rt_",v_op));
}
}

function am_xString(v_c,v_op,v_value){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488d3d");
am_push($check($get(v_c,"lines"),"List","push.arg1"),$dynamic("+","&",v_value));
am_xOp(v_c,v_op);
}
}

function am_xInt(v_c,v_op,v_value){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"bf");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text(v_value)));
am_xOp(v_c,v_op);
}
}

function am_xSlotIndex(v_c,v_id){
{
let v_i = 0;
while (((v_i<am_len($get(v_c,"slots")))&&($at($get(v_c,"slots"),v_i)!==v_id))) {
v_i = $int((v_i+1));
}
if ((v_i===am_len($get(v_c,"slots")))) {
am_push($check($get(v_c,"slots"),"List","push.arg1"),v_id);
}
return v_i;
}
}

function am_xSlot(v_c,v_op,v_id){
{
am_xInt(v_c,v_op,am_xSlotIndex(v_c,v_id));
}
}

function am_xBranch(v_c,v_label,v_positive){
{
am_xOp(v_c,"condition");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"85c0");
if ($check(v_positive,"Bool","if")) {
am_xJump(v_c,"0f85",v_label);
}
else {
am_xJump(v_c,"0f84",v_label);
}
}
}

function am_xSlotAt(v_c,v_op,v_ty,v_index){
{
let v_kind = "4";
if ((am_numeric(v_ty)||(v_ty==="Bool"))) {
v_kind = am_xKindCode(am_nativeKind(v_ty));
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"be");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+v_kind));
am_xInt(v_c,v_op,v_index);
}
}

function am_xArgs(v_c,v_args){
{
let v_i = 0;
while ((v_i<am_len(v_args))) {
am_xExpr(v_c,$at(v_args,v_i));
v_i = $int((v_i+1));
}
}
}

function am_xExpr(v_c,v_e){
{
const v_k = $get(v_e,"kind");
const v_a = $get(v_e,"args");
const v_v = $get(v_e,"value");
if ((v_k==="empty")) {
am_xOp(v_c,"unit");
}
else {
if ((v_k==="var")) {
am_xSlot(v_c,"load",v_v);
}
else {
if ((v_k==="wide")) {
am_xString(v_c,"literal",$dynamic("+",$dynamic("+",$get(v_e,"ty"),":"),v_v));
}
else {
if ((v_k==="wideCall")) {
am_xArgs(v_c,v_a);
am_xOp(v_c,v_v);
}
else {
if ((v_k==="wideOp")) {
am_xArgs(v_c,v_a);
am_xString(v_c,"binary",v_v);
}
else {
if ((v_k==="wideNeg")) {
am_xExpr(v_c,$at(v_a,0));
am_xString(v_c,"unary",v_v);
}
else {
if (am_wordLiteral(v_e)) {
am_xInt(v_c,"box_i64",v_v);
}
else {
if (((v_k==="literal")||(v_k==="constant"))) {
am_xString(v_c,"literal",v_v);
}
else {
if ((v_k==="check")) {
am_xExpr(v_c,$at(v_a,0));
if ((!(($get(v_e,"ty")==="Number")&&am_numeric($get($at(v_a,0),"ty"))))) {
am_xString(v_c,"check",$at(v_a,1));
}
}
else {
if ((v_k==="slot")) {
am_xSlotAt(v_c,"slot",$get(v_e,"ty"),v_v);
}
else {
if ((v_k==="agree")) {
am_xArgs(v_c,v_a);
am_xOp(v_c,"same");
}
else {
if ((v_k==="attempt")) {
const v_done = am_xLabel(v_c);
const v_failed = am_xLabel(v_c);
am_xOp(v_c,"attempt");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"85c0");
am_xJump(v_c,"0f85",v_failed);
am_xExpr(v_c,$at(v_a,0));
am_xOp(v_c,"attempted");
am_xJump(v_c,"e9",v_done);
am_xMark(v_c,v_failed);
am_xOp(v_c,"attempt_failed");
am_xMark(v_c,v_done);
}
else {
if ((v_k==="host")) {
am_xArgs(v_c,v_a);
am_xOp(v_c,$dynamic("+","sys_",v_v));
}
else {
if ((v_k==="call")) {
am_xArgs(v_c,v_a);
if ((am_find($get(v_c,"functions"),v_v)!==false)) {
am_xJump(v_c,"e8",$dynamic("+","fn_",v_v));
}
else {
if ((v_v==="list")) {
am_xInt(v_c,"list",am_len(v_a));
}
else {
am_xOp(v_c,v_v);
}
}
}
else {
if ((v_k==="array")) {
am_xArgs(v_c,v_a);
am_xInt(v_c,"list",am_len(v_a));
if (am_typedList($get(v_e,"ty"))) {
am_xString(v_c,"check",$get(v_e,"ty"));
}
}
else {
if ((v_k==="at")) {
am_xArgs(v_c,v_a);
am_xOp(v_c,"at");
}
else {
if ((v_k==="field")) {
am_xExpr(v_c,$at(v_a,0));
am_xString(v_c,"field",v_v);
}
else {
if ((v_k==="letIn")) {
am_xExpr(v_c,$at(v_a,0));
am_xSlot(v_c,"store",v_v);
am_xExpr(v_c,$at(v_a,1));
}
else {
if ((v_k==="cases")) {
const v_done = (am_xLabel(v_c)+".end");
let v_i = 0;
while (($int((v_i+1))<am_len(v_a))) {
const v_next = am_xLabel(v_c);
am_xExpr(v_c,$at(v_a,v_i));
am_xBranch(v_c,v_next,false);
am_xExpr(v_c,$at(v_a,$int((v_i+1))));
am_xJump(v_c,"e9",v_done);
am_xMark(v_c,v_next);
v_i = $int((v_i+2));
}
am_xExpr(v_c,$at(v_a,v_i));
am_xMark(v_c,v_done);
}
else {
if ((v_k==="unary")) {
am_xExpr(v_c,$at(v_a,0));
am_xString(v_c,"unary",v_v);
}
else {
if ((v_k==="binary")) {
am_xExpr(v_c,$at(v_a,0));
if (((v_v==="&&")||(v_v==="||"))) {
const v_end = am_xLabel(v_c);
am_xOp(v_c,"dup");
am_xBranch(v_c,v_end,(v_v==="||"));
am_xOp(v_c,"drop");
am_xExpr(v_c,$at(v_a,1));
am_xMark(v_c,v_end);
}
else {
am_xExpr(v_c,$at(v_a,1));
if ((($get(v_e,"ty")==="Z")||($get(v_e,"ty")==="Any"))) {
am_xString(v_c,"checked",v_v);
}
else {
am_xString(v_c,"binary",v_v);
}
}
}
else {
am_fail($check($dynamic("+","x64 expression ",v_k),"String","fail.arg1"));
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}

function am_xByte(v_n){
{
const v_digits = "0123456789abcdef";
return ($index(v_digits,am_half(am_half(am_half(am_half($check(v_n,"N","half.arg1"))))))+$index(v_digits,$check($dynamic("%",$check(v_n,"Number","%"),16),"Number","index")));
}
}

function am_xWord(v_c,v_op,v_slot){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),v_op);
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text($dynamic("*",$check(v_slot,"Number","*"),8))));
}
}

function am_xSlotOf(v_plan,v_id){
{
let v_i = 0;
while (((v_i<am_len($get(v_plan,"names")))&&($at($get(v_plan,"names"),v_i)!==v_id))) {
v_i = $int((v_i+1));
}
if ((v_i===am_len($get(v_plan,"names")))) {
am_fail($check($dynamic("+","missing integer loop slot ",v_id),"String","fail.arg1"));
}
return $check($at($get(v_plan,"slots"),v_i),"LoopSlot","return");
}
}

function am_xResumeSlot(v_plan){
{
return $check($dynamic("-",$check($get(v_plan,"words"),"Number","-"),9),"Z","return");
}
}

function am_xSavedSlot(v_plan,v_register){
{
return $check($dynamic("+",$dynamic("-",$check($get(v_plan,"words"),"Number","-"),8),v_register),"Z","return");
}
}

function am_xAllocate(v_plan,v_params){
{
const v_pushed = am_xPushedWords(v_params);
let v_next = am_len($get(v_plan,"names"));
let v_i = 0;
if (($get(v_plan,"output")==="")) {
v_next = $int((v_next+$int((3*am_len($get(v_plan,"views"))))));
if (v_next<0) $uint(v_next,"next");
}
$set(v_plan,"words",$int((am_half($uint($int((v_next+10)),"half.arg1"))*2)));
while ((v_i<am_len($get(v_plan,"slots")))) {
const v_slot = $at($get(v_plan,"slots"),v_i);
$set(v_slot,"place",v_i);
v_i = $int((v_i+1));
}
v_i = 0;
while ((($get(v_plan,"output")==="")&&(v_i<am_len($get(v_plan,"views"))))) {
am_push($check($get(v_plan,"places"),"List","push.arg1"),$int((am_len($get(v_plan,"names"))+$int((3*v_i)))));
v_i = $int((v_i+1));
}
let v_word = $dynamic("+",$dynamic("+",$get(v_plan,"words"),2),v_pushed);
v_i = 0;
while ((v_i<am_len(v_params))) {
v_word = $dynamic("-",$check(v_word,"Number","-"),1);
if (am_loopViewed($get($at(v_params,v_i),"ty"))) {
v_word = $dynamic("-",$check(v_word,"Number","-"),2);
am_push($check($get(v_plan,"places"),"List","push.arg1"),v_word);
}
else {
const v_slot = am_xSlotOf(v_plan,$get($at(v_params,v_i),"name"));
v_slot.am_place = $check(v_word,"Z","place");
}
v_i = $int((v_i+1));
}
am_xChoose(v_plan,"real",8);
am_xChoose(v_plan,"int",7);
}
}

function am_xPushedWords(v_params){
{
let v_words = 0;
let v_i = 0;
while ((v_i<am_len(v_params))) {
v_words = $int((v_words+1));
if (am_loopViewed($get($at(v_params,v_i),"ty"))) {
v_words = $int((v_words+2));
}
v_i = $int((v_i+1));
}
return v_words;
}
}

function am_xChoose(v_plan,v_kind,v_limit){
{
let v_next = 0;
let v_least = 1;
if (($get(v_plan,"output")!=="")) {
v_least = 5;
}
if (((am_len($get(v_plan,"appends"))>0)||$check($get(v_plan,"building"),"Bool","||"))) {
if ((v_kind==="real")) {
return 0;
}
v_next = 3;
}
if (((v_kind==="real")&&$check($get(v_plan,"calls"),"Bool","&&"))) {
return 0;
}
while ((v_next<$check(v_limit,"Number","<"))) {
let v_best = am_LoopSlot("",$check(v_kind,"String","LoopSlot.kind"),$int((v_least-1)),(-1),0);
let v_i = 0;
while ((v_i<am_len($get(v_plan,"slots")))) {
const v_slot = $at($get(v_plan,"slots"),v_i);
if (((($check($get(v_slot,"register"),"Number","<")<0)&&(($get(v_slot,"kind")==="real")===(v_kind==="real")))&&($check($get(v_slot,"uses"),"Number",">")>(v_best).am_uses))) {
v_best = $check(v_slot,"LoopSlot","best");
}
v_i = $int((v_i+1));
}
if (((v_best).am_id==="")) {
return 0;
}
v_best.am_register = v_next;
v_next = $int((v_next+1));
}
return 0;
}
}

function am_xPick(v_codes,v_slot){
{
return $check($at(v_codes,$check($get(v_slot,"register"),"Number","index")),"String","return");
}
}

function am_xGet(v_c,v_plan,v_id){
{
const v_slot = am_xSlotOf(v_plan,v_id);
if ((((v_slot).am_register<0)||((v_slot).am_kind==="real"))) {
am_xWord(v_c,"488b85",(v_slot).am_place);
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),am_xPick(am_list("4c89d0","4c89d8","4889f8","4889d8","4c89e8","4c89f0","4c89f8"),v_slot));
}
}
}

function am_xGetRight(v_c,v_plan,v_id){
{
const v_slot = am_xSlotOf(v_plan,v_id);
if (((v_slot).am_register<0)) {
am_xWord(v_c,"488b8d",(v_slot).am_place);
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),am_xPick(am_list("4c89d1","4c89d9","4889f9","4889d9","4c89e9","4c89f1","4c89f9"),v_slot));
}
}
}

function am_xPut(v_c,v_plan,v_id){
{
const v_slot = am_xSlotOf(v_plan,v_id);
if ((((v_slot).am_register<0)||((v_slot).am_kind==="real"))) {
am_xWord(v_c,"488985",(v_slot).am_place);
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),am_xPick(am_list("4989c2","4989c3","4889c7","4889c3","4989c5","4989c6","4989c7"),v_slot));
}
}
}

function am_xGetReal(v_c,v_plan,v_id){
{
const v_slot = am_xSlotOf(v_plan,v_id);
if (((v_slot).am_register<0)) {
am_xWord(v_c,"f20f1085",(v_slot).am_place);
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),("66410f28"+am_xByte($int((192+(v_slot).am_register)))));
}
}
}

function am_xGetRealRight(v_c,v_plan,v_id){
{
const v_slot = am_xSlotOf(v_plan,v_id);
if (((v_slot).am_register<0)) {
am_xWord(v_c,"f20f108d",(v_slot).am_place);
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),("66410f28"+am_xByte($int((200+(v_slot).am_register)))));
}
}
}

function am_xPutReal(v_c,v_plan,v_id){
{
const v_slot = am_xSlotOf(v_plan,v_id);
if (((v_slot).am_register<0)) {
am_xWord(v_c,"f20f1185",(v_slot).am_place);
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),("66440f28"+am_xByte($int((192+$int(((v_slot).am_register*8)))))));
}
}
}

function am_xSpill(v_c,v_plan){
{
let v_i = 0;
while ((v_i<am_len($get(v_plan,"slots")))) {
const v_slot = $at($get(v_plan,"slots"),v_i);
if (($check($get(v_slot,"register"),"Number",">=")>=0)) {
if (($get(v_slot,"kind")==="real")) {
am_xWord(v_c,("f2440f11"+am_xByte($dynamic("+",133,$dynamic("*",$check($get(v_slot,"register"),"Number","*"),8)))),$get(v_slot,"place"));
}
else {
am_xWord(v_c,am_xPick(am_xSaves(),v_slot),$get(v_slot,"place"));
}
}
v_i = $int((v_i+1));
}
}
}

function am_xReload(v_c,v_plan){
{
let v_i = 0;
while ((v_i<am_len($get(v_plan,"slots")))) {
const v_slot = $at($get(v_plan,"slots"),v_i);
if (($check($get(v_slot,"register"),"Number",">=")>=0)) {
if (($get(v_slot,"kind")==="real")) {
am_xWord(v_c,("f2440f10"+am_xByte($dynamic("+",133,$dynamic("*",$check($get(v_slot,"register"),"Number","*"),8)))),$get(v_slot,"place"));
}
else {
am_xWord(v_c,am_xPick(am_xLoads(),v_slot),$get(v_slot,"place"));
}
}
v_i = $int((v_i+1));
}
}
}

function am_xSaves(){
{
return am_list("4c8995","4c899d","4889bd","48899d","4c89ad","4c89b5","4c89bd","4c89a5");
}
}

function am_xLoads(){
{
return am_list("4c8b95","4c8b9d","488bbd","488b9d","4c8bad","4c8bb5","4c8bbd","4c8ba5");
}
}

function am_xSaved(v_plan,v_register){
{
if ((v_register===7)) {
return (($get(v_plan,"output")==="")&&$check($get(v_plan,"calls"),"Bool","&&"));
}
if ((($get(v_plan,"output")==="")&&($check(v_register,"Number","<")<3))) {
return false;
}
if (((($get(v_plan,"output")!=="")&&(!$check($get(v_plan,"replay"),"Bool","!")))&&($check(v_register,"Number","<")<3))) {
return true;
}
let v_i = 0;
while ((v_i<am_len($get(v_plan,"slots")))) {
if ((($get($at($get(v_plan,"slots"),v_i),"register")===v_register)&&($get($at($get(v_plan,"slots"),v_i),"kind")!=="real"))) {
return true;
}
v_i = $int((v_i+1));
}
return false;
}
}

function am_xSave(v_c,v_plan,v_codes){
{
let v_i = 0;
while ((v_i<8)) {
if (am_xSaved(v_plan,v_i)) {
am_xWord(v_c,$at(v_codes,v_i),am_xSavedSlot(v_plan,v_i));
}
v_i = $int((v_i+1));
}
}
}

function am_xViewSlot(v_plan,v_owner){
{
let v_i = 0;
while (((v_i<am_len($get(v_plan,"views")))&&(am_loopOwner($at($get(v_plan,"views"),v_i))!==am_loopOwner(v_owner)))) {
v_i = $int((v_i+1));
}
if ((v_i===am_len($get(v_plan,"views")))) {
am_fail(("missing integer view "+am_loopOwner(v_owner)));
}
return $check($at($get(v_plan,"places"),v_i),"Z","return");
}
}

function am_xLoadOwner(v_c,v_owner){
{
if (($get(v_owner,"kind")==="field")) {
am_xSlot(v_c,"load",$get($at($get(v_owner,"args"),0),"value"));
am_xString(v_c,"field",$get(v_owner,"value"));
}
else {
am_xSlot(v_c,"load",$get(v_owner,"value"));
}
}
}

function am_xViewOwner(v_c,v_owner,v_slot){
{
am_xLoadOwner(v_c,v_owner);
if (($get(v_owner,"ty")==="String")) {
am_xWord(v_c,"488dbd",v_slot);
am_xOp(v_c,"view_text");
return undefined;
}
am_xWord(v_c,"488db5",v_slot);
if (($get(v_owner,"ty")==="IntBuffer")) {
am_xInt(v_c,"view_i64",1);
}
else {
if (($get(v_owner,"ty")==="NumBuffer")) {
am_xInt(v_c,"view_i64",2);
}
else {
if (($get(v_owner,"ty")==="Bytes")) {
am_xInt(v_c,"view_i64",3);
}
else {
am_xInt(v_c,"view_i64",0);
}
}
}
}
}

function am_xViews(v_c,v_plan,v_slow){
{
let v_i = 0;
while ((v_i<am_len($get(v_plan,"views")))) {
const v_owner = $at($get(v_plan,"views"),v_i);
const v_slot = am_xViewSlot(v_plan,v_owner);
if ((($get(v_owner,"kind")!=="var")||(!am_contains($get(v_plan,"locals"),$get(v_owner,"value"))))) {
am_xViewOwner(v_c,v_owner,v_slot);
}
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len($get(v_plan,"appends")))) {
let v_k = 0;
while ((v_k<am_len($get(v_plan,"views")))) {
if ((($get($at($get(v_plan,"views"),v_k),"ty")===$get($at($get(v_plan,"appends"),v_i),"ty"))&&(am_loopOwner($at($get(v_plan,"views"),v_k))!==am_loopOwner($at($get(v_plan,"appends"),v_i))))) {
am_xLoadOwner(v_c,$at($get(v_plan,"appends"),v_i));
am_xLoadOwner(v_c,$at($get(v_plan,"views"),v_k));
am_xOp(v_c,"alias_i64");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"85c0");
am_xJump(v_c,"0f85",v_slow);
}
v_k = $int((v_k+1));
}
v_i = $int((v_i+1));
}
}
}

function am_xCheckedIndex(v_c,v_plan,v_args,v_slow){
{
const v_slot = am_xViewSlot(v_plan,$at(v_args,0));
let v_index = $at(v_args,1);
if (((($get(v_index,"kind")==="check")&&($get(v_index,"value")==="buffer index"))&&am_integer($get($at($get(v_index,"args"),0),"ty")))) {
v_index = $at($get(v_index,"args"),0);
}
am_xLoopInteger(v_c,v_plan,v_index,v_slow,false);
am_xWord(v_c,"483b85",$int((v_slot+1)));
am_xJump(v_c,"0f83",v_slow);
am_xWord(v_c,"488b8d",v_slot);
}
}

function am_xReadWord(v_c,v_plan,v_args,v_slow){
{
am_xCheckedIndex(v_c,v_plan,v_args,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488b04c14883f801");
am_xJump(v_c,"0f80",v_slow);
}
}

function am_xLoopEffect(v_c,v_plan,v_e,v_slow){
{
if (($get(v_e,"kind")==="set")) {
const v_kind = am_loopKind(v_plan,$get(v_e,"ty"));
const v_cell = ("&"+am_loopOwner(am_loopTarget(v_e)));
if ((v_kind==="flag")) {
am_xLoopFlag(v_c,v_plan,$at($get(v_e,"args"),1),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"89c1");
am_xGet(v_c,v_plan,v_cell);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"8808");
return undefined;
}
if ((v_kind==="int")) {
am_xLoopValue(v_c,v_plan,$at($get(v_e,"args"),1),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"660fefc0f2480f2ac0");
}
else {
am_xLoopReal(v_c,v_plan,$at($get(v_e,"args"),1),v_slow);
}
am_xGet(v_c,v_plan,v_cell);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f1100");
return undefined;
}
if (($get(v_e,"kind")==="letIn")) {
am_xLoopLet(v_c,v_plan,v_e,v_slow);
am_xLoopEffect(v_c,v_plan,$at($get(v_e,"args"),1),v_slow);
return undefined;
}
if (am_loopCalls(v_e,"assert")) {
am_xLoopGuard(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,v_slow);
return undefined;
}
if (am_loopCalls(v_e,"std$Arrays$swap")) {
am_xCheckedIndex(v_c,v_plan,am_list($at($get(v_e,"args"),0),$at($get(v_e,"args"),1)),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488d0cc151");
am_xCheckedIndex(v_c,v_plan,am_list($at($get(v_e,"args"),0),$at($get(v_e,"args"),2)),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488d14c159");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488b01488b32488931488902");
return undefined;
}
if (am_loopCalls(v_e,"std$Arrays$appendString")) {
const v_pieces = am_textJoined($at($get(v_e,"args"),1));
am_xPushPieces(v_c,v_plan,v_pieces,v_slow);
am_xSlot(v_c,"load",$get($at($get(v_e,"args"),0),"value"));
am_xBoxPieces(v_c,v_plan,v_pieces);
let v_joined = 1;
while ((v_joined<am_len(v_pieces))) {
am_xString(v_c,"binary","+");
v_joined = $int((v_joined+1));
}
am_xOp(v_c,"sys_appendString");
am_xOp(v_c,"drop");
am_xBuilt(v_c);
return undefined;
}
if ((($get(v_e,"kind")==="call")&&(!am_loopAppends(v_e)))) {
const v_target = am_find($get(v_plan,"natives"),$get(v_e,"value"));
const v_inlined = am_loopInlined(v_plan,v_e);
if ((v_inlined===v_e)) {
am_xLoopCall(v_c,v_plan,v_e,"none",v_slow,true);
}
else {
if ($check($get(v_target,"writes"),"Bool","if")) {
am_xLoopEffect(v_c,v_plan,v_inlined,v_slow);
}
else {
am_xLoopScalar(v_c,v_plan,v_inlined,am_nativeKind($get($get(v_target,"fn"),"ty")),v_slow);
}
}
return undefined;
}
if ((am_loopAppends(v_e)||($get(v_e,"value")==="cut"))) {
if ((am_loopAppends(v_e)&&($get($at($get(v_e,"args"),0),"ty")==="NumBuffer"))) {
am_xLoopReal(v_c,v_plan,$at($get(v_e,"args"),1),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f7ec6");
}
else {
am_xLoopValue(v_c,v_plan,$at($get(v_e,"args"),1),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c6");
}
am_xWord(v_c,"488dbd",am_xViewSlot(v_plan,$at($get(v_e,"args"),0)));
if (($get(v_e,"value")==="cut")) {
am_xOp(v_c,"cut_words");
}
else {
am_xOp(v_c,"append_word");
}
am_xConstants(v_c);
return undefined;
}
if ((($get(v_e,"value")==="store")||($get(v_e,"value")==="storeReal"))) {
am_xStoreBytes(v_c,v_plan,v_e,v_slow);
return undefined;
}
am_xCheckedIndex(v_c,v_plan,$get(v_e,"args"),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488d0cc1");
if (($get(v_e,"value")==="setNum")) {
const v_plain = ((am_loopNamed($at($get(v_e,"args"),2))&&(!am_loopCell(v_plan,$at($get(v_e,"args"),2))))&&(!am_integral($get($at($get(v_e,"args"),2),"ty"))));
if ((!v_plain)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"51");
}
am_xLoopReal(v_c,v_plan,$at($get(v_e,"args"),2),v_slow);
if ((!v_plain)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"59");
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f1101");
return undefined;
}
const v_value = am_xPlain($at($get(v_e,"args"),2));
if ((am_xNamedWord(v_plan,v_value)||am_wordLiteral(v_value))) {
am_xLoopValue(v_c,v_plan,v_value,v_slow);
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"51");
am_xLoopValue(v_c,v_plan,v_value,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"59");
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488901");
}
}

function am_xBytesIndex(v_c,v_plan,v_args,v_width,v_slow){
{
if ((v_width===1)) {
am_xCheckedIndex(v_c,v_plan,v_args,v_slow);
return undefined;
}
const v_slot = am_xViewSlot(v_plan,$at(v_args,0));
am_xLoopInteger(v_c,v_plan,$at(v_args,1),v_slow,false);
am_push($check($get(v_c,"lines"),"List","push.arg1"),("488d50"+am_xByte($dynamic("-",$check(v_width,"Number","-"),1))));
am_xWord(v_c,"483b95",$int((v_slot+1)));
am_xJump(v_c,"0f83",v_slow);
am_xWord(v_c,"488b8d",v_slot);
}
}

function am_xBytesWidth(v_kind){
{
return $int((am_digitsOf(v_kind)%16));
}
}

function am_xLoadBytes(v_c,v_plan,v_e,v_slow){
{
const v_kind = $get($at($get(v_e,"args"),2),"value");
am_xBytesIndex(v_c,v_plan,$get(v_e,"args"),am_xBytesWidth(v_kind),v_slow);
if ((v_kind==="1")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"0fb60401");
}
else {
if ((v_kind==="2")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"0fb70401");
}
else {
if ((v_kind==="4")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"8b0401");
}
else {
if ((v_kind==="17")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480fbe0401");
}
else {
if ((v_kind==="18")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480fbf0401");
}
else {
if ((v_kind==="20")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48630401");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488b0401");
am_xCheckMagnitude(v_c,v_slow);
if ((v_kind==="8")) {
am_xCheckKind(v_c,"N",v_slow);
}
}
}
}
}
}
}
}
}

function am_xFitsBytes(v_e,v_width){
{
const v_limits = am_list("255","65535","4294967295");
const v_most = $at(v_limits,am_half($check(v_width,"N","half.arg1")));
let v_value = am_xPlain(v_e);
if (am_matchesNode(v_value,"binary","&")) {
v_value = am_xPlain($at((v_value).am_args,1));
}
if (am_matchesNode(v_value,"host","load")) {
return (am_digitsOf($get($at((v_value).am_args,2),"value"))<=$check(v_width,"Number","<="));
}
if ((!am_wordLiteral(v_value))) {
return false;
}
return ((((v_value).am_value).length<am_len(v_most))||((((v_value).am_value).length===am_len(v_most))&&((v_value).am_value<=$check(v_most,"String","<="))));
}
}

function am_xStoreBytes(v_c,v_plan,v_e,v_slow){
{
const v_kind = $get($at($get(v_e,"args"),2),"value");
const v_width = am_xBytesWidth(v_kind);
const v_value = am_xPlain($at($get(v_e,"args"),3));
const v_real = ($get(v_e,"value")==="storeReal");
const v_plain = ((!v_real)&&(am_xNamedWord(v_plan,v_value)||am_wordLiteral(v_value)));
am_xBytesIndex(v_c,v_plan,$get(v_e,"args"),v_width,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4801c1");
if ((!v_plain)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"51");
}
if (v_real) {
am_xLoopReal(v_c,v_plan,v_value,v_slow);
}
else {
am_xLoopInteger(v_c,v_plan,v_value,v_slow,false);
}
if ((!v_plain)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"59");
}
if (v_real) {
if ((v_width===4)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f5ac0660f7ec0");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"89c281e20000807f");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"81fa0000807f");
am_xJump(v_c,"0f84",v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"8901");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f1101");
}
return undefined;
}
if ((v_kind==="8")) {
am_xCheckKind(v_c,"N",v_slow);
}
else {
if (((am_digitsOf(v_kind)<8)&&(!am_xFitsBytes(v_value,v_width)))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),("4889c248c1ea"+am_xByte($int((v_width*8)))));
am_xJump(v_c,"0f85",v_slow);
}
else {
if ((v_kind==="17")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480fbed04839c2");
}
else {
if ((v_kind==="18")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480fbfd04839c2");
}
else {
if ((v_kind==="20")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4863d04839c2");
}
}
}
}
}
if (am_contains(am_list("17","18","20"),v_kind)) {
am_xJump(v_c,"0f85",v_slow);
}
if ((v_width===1)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"8801");
}
else {
if ((v_width===2)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"668901");
}
else {
if ((v_width===4)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"8901");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488901");
}
}
}
}
}

function am_xCheckMagnitude(v_c,v_slow){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"498d14004c39ca");
am_xJump(v_c,"0f87",v_slow);
}
}

function am_xCheckZeroSign(v_c,v_slow){
{
const v_done = am_xLabel(v_c);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885c0");
am_xJump(v_c,"0f85",v_done);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885f6");
am_xJump(v_c,"0f88",v_slow);
am_xMark(v_c,v_done);
}
}

function am_xCheckKind(v_c,v_ty,v_slow){
{
if ((v_ty==="N")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885c0");
am_xJump(v_c,"0f88",v_slow);
}
else {
if (am_boundedInteger(v_ty)) {
if ((v_ty==="i8")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480fbed0");
}
if ((v_ty==="u8")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480fb6d0");
}
if ((v_ty==="i16")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480fbfd0");
}
if ((v_ty==="u16")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480fb7d0");
}
if ((v_ty==="i32")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4863d0");
}
if ((v_ty==="u32")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"89c2");
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4839d0");
am_xJump(v_c,"0f85",v_slow);
}
}
}
}

function am_xPlain(v_e){
{
let v_value = v_e;
while (((($get(v_value,"kind")==="check")&&($get(v_value,"ty")==="Number"))||am_loopCalls(v_value,"floor"))) {
v_value = $at($get(v_value,"args"),0);
}
return $check(v_value,"Expr","return");
}
}

function am_xNamedWord(v_plan,v_e){
{
return ((am_integral($get(v_e,"ty"))&&am_loopNamed(v_e))&&(!am_loopCell(v_plan,v_e)));
}
}

function am_xLoopPair(v_c,v_plan,v_args,v_slow,v_exactLeft,v_exactRight){
{
am_xLoopInteger(v_c,v_plan,$at(v_args,0),v_slow,v_exactLeft);
const v_rhs = am_xPlain($at(v_args,1));
if (am_xNamedWord(v_plan,v_rhs)) {
am_xGetRight(v_c,v_plan,am_loopOwner(v_rhs));
return 0;
}
if (am_wordLiteral(v_rhs)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"b9");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+(v_rhs).am_value));
return 0;
}
if (am_loopCalls(v_rhs,"len")) {
am_xWord(v_c,"488b8d",$int((am_xViewSlot(v_plan,$at((v_rhs).am_args,0))+1)));
return 0;
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"50");
am_xLoopInteger(v_c,v_plan,$at(v_args,1),v_slow,v_exactRight);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c158");
return 0;
}
}

function am_xReturned(v_c,v_index){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488d0d");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"@rt_slots");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4881c1");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text($int((am_digitsOf(v_index)*8)))));
}
}

function am_digitsOf(v_value){
{
let v_n = 0;
let v_i = 0;
while ((v_i<am_len(v_value))) {
v_n = $int(($int((v_n*10))+am_digitValue($check($at(v_value,v_i),"String","digitValue.c"))));
v_i = $int((v_i+1));
}
return v_n;
}
}

function am_xLoopValue(v_c,v_plan,v_e,v_slow){
{
am_xLoopInteger(v_c,v_plan,v_e,v_slow,true);
}
}

function am_xLoopInteger(v_c,v_plan,v_e,v_slow,v_exact){
{
const v_op = $get(v_e,"value");
if (am_loopCell(v_plan,v_e)) {
am_xGet(v_c,v_plan,("&"+am_loopOwner(v_e)));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488b00");
if ($check(v_exact,"Bool","if")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4883f801");
am_xJump(v_c,"0f80",v_slow);
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f6ec0f2480f2cc0");
}
else {
if (am_loopNamed(v_e)) {
am_xGet(v_c,v_plan,am_loopOwner(v_e));
}
else {
if (($get(v_e,"kind")==="slot")) {
am_xReturned(v_c,v_op);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488b014883f801");
am_xJump(v_c,"0f80",v_slow);
}
else {
if (($get(v_e,"kind")==="letIn")) {
am_xLoopLet(v_c,v_plan,v_e,v_slow);
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),1),v_slow,v_exact);
}
else {
if ((($get(v_e,"kind")==="call")&&(v_op==="len"))) {
am_xWord(v_c,"488b85",$int((am_xViewSlot(v_plan,$at($get(v_e,"args"),0))+1)));
}
else {
if ((($get(v_e,"kind")==="call")&&(v_op==="abs"))) {
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,false);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48994831d04829d0");
}
else {
if ((($get(v_e,"kind")==="call")&&(v_op==="floor"))) {
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,v_exact);
}
else {
if ((($get(v_e,"kind")==="call")&&(v_op==="half"))) {
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,v_exact);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48d1e8");
}
else {
if ((($get(v_e,"kind")==="call")&&((v_op==="min")||(v_op==="max")))) {
am_xLoopPair(v_c,v_plan,$get(v_e,"args"),v_slow,v_exact,v_exact);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4839c1");
if ((v_op==="min")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480f4cc1");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480f4fc1");
}
}
else {
if (($get(v_e,"kind")==="call")) {
am_xLoopCall(v_c,v_plan,v_e,"int",v_slow,v_exact);
}
else {
if (am_matchesNode(v_e,"host","codeUnit")) {
am_xCheckedIndex(v_c,v_plan,$get(v_e,"args"),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"0fb70441");
}
else {
if (am_matchesNode(v_e,"host","load")) {
am_xLoadBytes(v_c,v_plan,v_e,v_slow);
}
else {
if ((($get(v_e,"kind")==="at")||($get(v_e,"kind")==="host"))) {
am_xReadWord(v_c,v_plan,$get(v_e,"args"),v_slow);
}
else {
if (($get(v_e,"kind")==="literal")) {
if (am_wordLiteral(v_e)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"b8");
am_push($check($get(v_c,"lines"),"List","push.arg1"),$dynamic("+","#",v_op));
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48b8");
am_push($check($get(v_c,"lines"),"List","push.arg1"),$dynamic("+","$",v_op));
am_xCheckMagnitude(v_c,v_slow);
}
}
else {
if (am_loopQuotient(v_plan,v_e)) {
am_xLoopQuotient(v_c,v_plan,$get($at($get(v_e,"args"),0),"args"),v_slow,v_exact);
am_xCheckKind(v_c,$get(v_e,"ty"),v_slow);
}
else {
if (($get(v_e,"kind")==="check")) {
if (am_loopWhole(v_plan,$at($get(v_e,"args"),0))) {
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,v_exact);
}
else {
am_xLoopIntegral(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,v_exact);
}
am_xCheckKind(v_c,$get(v_e,"ty"),v_slow);
}
else {
if (($get(v_e,"kind")==="cases")) {
am_xLoopChoice(v_c,v_plan,v_e,"int",v_slow,v_exact);
}
else {
if ((($get(v_e,"kind")==="unary")&&(v_op==="~"))) {
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,false);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48f7d0");
am_xCheckMagnitude(v_c,v_slow);
}
else {
if (($get(v_e,"kind")==="unary")) {
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,v_exact);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48f7d8");
if ($check(v_exact,"Bool","if")) {
am_xJump(v_c,"0f84",v_slow);
}
}
else {
am_xLoopBinary(v_c,v_plan,v_e,v_slow,v_exact);
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}

function am_xLoopChoice(v_c,v_plan,v_e,v_kind,v_slow,v_exact){
{
const v_done = am_xLabel(v_c);
let v_i = 0;
while ((v_i<am_len($get(v_e,"args")))) {
const v_next = am_xLabel(v_c);
const v_last = ($int((v_i+1))===am_len($get(v_e,"args")));
let v_value = $at($get(v_e,"args"),v_i);
if ((!v_last)) {
am_xLoopGuard(v_c,v_plan,$at($get(v_e,"args"),v_i),v_slow,v_next);
v_value = $at($get(v_e,"args"),$int((v_i+1)));
}
if ((v_kind==="int")) {
am_xLoopInteger(v_c,v_plan,v_value,v_slow,v_exact);
}
else {
if ((v_kind==="real")) {
am_xLoopReal(v_c,v_plan,v_value,v_slow);
}
else {
am_xLoopFlag(v_c,v_plan,v_value,v_slow);
}
}
if ((!v_last)) {
am_xJump(v_c,"e9",v_done);
}
am_xMark(v_c,v_next);
v_i = $int((v_i+2));
}
am_xMark(v_c,v_done);
}
}

function am_xLoopBits(v_c,v_plan,v_e,v_slow){
{
const v_op = $get(v_e,"value");
const v_rhs = am_xPlain($at($get(v_e,"args"),1));
const v_small = (am_wordLiteral(v_rhs)&&(((v_rhs).am_value).length<10));
if ((v_small&&(((v_op==="&")||(v_op==="|"))||(v_op==="xor")))) {
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,false);
if ((v_op==="&")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4825");
}
else {
if ((v_op==="|")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480d");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4835");
}
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+(v_rhs).am_value));
if ((v_op==="xor")) {
am_xCheckMagnitude(v_c,v_slow);
}
return undefined;
}
am_xLoopPair(v_c,v_plan,$get(v_e,"args"),v_slow,false,false);
if ((v_op==="&")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4821c8");
}
else {
if ((v_op==="|")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4809c8");
}
else {
if ((v_op==="xor")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4831c8");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4883f93f");
am_xJump(v_c,"0f87",v_slow);
if ((v_op===">>")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48d3f8");
return undefined;
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c248d3e04889c648d3fe4839d6");
am_xJump(v_c,"0f85",v_slow);
}
}
}
am_xCheckMagnitude(v_c,v_slow);
}
}

function am_xLoopBinary(v_c,v_plan,v_e,v_slow,v_exact){
{
const v_op = $get(v_e,"value");
if (am_bitwise(v_op)) {
am_xLoopBits(v_c,v_plan,v_e,v_slow);
return 0;
}
if ((v_op==="%")) {
am_xLoopRemainder(v_c,v_plan,$get(v_e,"args"),v_slow,v_exact);
return 0;
}
if ((v_op==="*")) {
am_xLoopPair(v_c,v_plan,$get(v_e,"args"),v_slow,v_exact,v_exact);
if ($check(v_exact,"Bool","if")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c64809ce");
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"480fafc1");
am_xJump(v_c,"0f80",v_slow);
if ($check(v_exact,"Bool","if")) {
am_xCheckZeroSign(v_c,v_slow);
}
am_xCheckMagnitude(v_c,v_slow);
return 0;
}
const v_rhs = am_xPlain($at($get(v_e,"args"),1));
if ((am_wordLiteral(v_rhs)&&(((v_rhs).am_value).length<10))) {
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,($check(v_exact,"Bool","&&")&&(v_op==="-")));
if ((v_op==="+")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4805");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"482d");
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+(v_rhs).am_value));
}
else {
am_xLoopPair(v_c,v_plan,$get(v_e,"args"),v_slow,($check(v_exact,"Bool","&&")&&((v_op==="-")||(!am_xNamedWord(v_plan,v_rhs)))),false);
if ((v_op==="+")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4801c8");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4829c8");
}
}
am_xCheckMagnitude(v_c,v_slow);
return 0;
}
}

function am_xPower(v_e){
{
if (((!am_wordLiteral(v_e))||(am_len($get(v_e,"value"))>10))) {
return 0;
}
let v_power = 2;
let v_exponent = 1;
while ((v_exponent<=30)) {
if ((am_text(v_power)===$get(v_e,"value"))) {
return v_exponent;
}
v_power = $int((v_power*2));
v_exponent = $int((v_exponent+1));
}
return 0;
}
}

function am_xDivide(v_c){
{
const v_wide = am_xLabel(v_c);
const v_done = am_xLabel(v_c);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c24809ca48c1ea20");
am_xJump(v_c,"0f85",v_wide);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f7f1");
am_xJump(v_c,"e9",v_done);
am_xMark(v_c,v_wide);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"489948f7f9");
am_xMark(v_c,v_done);
}
}

function am_xLoopRemainder(v_c,v_plan,v_args,v_slow,v_exact){
{
const v_power = am_xPower(am_xPlain($at(v_args,1)));
if ((v_power>0)) {
am_xLoopInteger(v_c,v_plan,$at(v_args,0),v_slow,v_exact);
am_push($check($get(v_c,"lines"),"List","push.arg1"),("4889c64889c248c1fa3f48c1ea"+am_xByte($int((64-v_power)))));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4801d04825");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_xMask(v_power)));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4829d0");
}
else {
am_xLoopPair(v_c,v_plan,v_args,v_slow,v_exact,false);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885c9");
am_xJump(v_c,"0f84",v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c6");
am_xDivide(v_c);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889d0");
}
if ($check(v_exact,"Bool","if")) {
am_xCheckZeroSign(v_c,v_slow);
}
}
}

function am_xMask(v_power){
{
let v_mask = 1;
let v_i = 0;
while ((v_i<$check(v_power,"Number","<"))) {
v_mask = $int((v_mask*2));
v_i = $int((v_i+1));
}
return am_text($int((v_mask-1)));
}
}

function am_xLoopQuotient(v_c,v_plan,v_args,v_slow,v_exact){
{
const v_power = am_xPower(am_xPlain($at(v_args,1)));
if ((v_power>0)) {
am_xLoopInteger(v_c,v_plan,$at(v_args,0),v_slow,v_exact);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48a9");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_xMask(v_power)));
am_xJump(v_c,"0f85",v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),("48c1f8"+am_xByte(v_power)));
return 0;
}
am_xLoopPair(v_c,v_plan,v_args,v_slow,v_exact,false);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885c9");
am_xJump(v_c,"0f84",v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889ce");
am_xDivide(v_c);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885d2");
am_xJump(v_c,"0f85",v_slow);
if ($check(v_exact,"Bool","if")) {
am_xCheckZeroSign(v_c,v_slow);
}
return 0;
}
}

function am_xLoopReal(v_c,v_plan,v_e,v_slow){
{
const v_op = $get(v_e,"value");
if (am_loopWhole(v_plan,v_e)) {
const v_whole = am_xPlain(v_e);
if (((v_whole).am_kind==="literal")) {
am_xRealLiteral(v_c,(v_whole).am_value);
return 0;
}
am_xLoopValue(v_c,v_plan,v_e,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"660fefc0f2480f2ac0");
return 0;
}
if (am_loopCell(v_plan,v_e)) {
am_xGet(v_c,v_plan,("&"+am_loopOwner(v_e)));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f1000");
}
else {
if (am_loopNamed(v_e)) {
am_xGetReal(v_c,v_plan,am_loopOwner(v_e));
}
else {
if (($get(v_e,"kind")==="slot")) {
am_xReturned(v_c,v_op);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f1001");
}
else {
if (am_matchesNode(v_e,"host","numAt")) {
am_xCheckedIndex(v_c,v_plan,$get(v_e,"args"),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f1004c1");
}
else {
if (am_matchesNode(v_e,"host","loadReal")) {
const v_width = $get($at($get(v_e,"args"),2),"value");
am_xBytesIndex(v_c,v_plan,$get(v_e,"args"),am_digitValue($check(v_width,"String","digitValue.c")),v_slow);
if ((v_width==="4")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f30f100401f30f5ac0");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f100401");
}
}
else {
if (($get(v_e,"kind")==="letIn")) {
am_xLoopLet(v_c,v_plan,v_e,v_slow);
am_xLoopReal(v_c,v_plan,$at($get(v_e,"args"),1),v_slow);
}
else {
if ((($get(v_e,"kind")==="literal")||($get(v_e,"kind")==="constant"))) {
am_xRealLiteral(v_c,v_op);
}
else {
if (($get(v_e,"kind")==="check")) {
am_xLoopReal(v_c,v_plan,$at($get(v_e,"args"),0),v_slow);
if (($get(v_e,"ty")==="f32")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f5ac0f30f5ac0");
am_xCheckFinite(v_c,v_slow);
}
else {
if ((($get(v_e,"ty")==="R")&&(!am_contains(am_list("R","f32"),$get($at($get(v_e,"args"),0),"ty"))))) {
am_xCheckFinite(v_c,v_slow);
}
}
}
else {
if (($get(v_e,"kind")==="cases")) {
am_xLoopChoice(v_c,v_plan,v_e,"real",v_slow,true);
}
else {
if (($get(v_e,"kind")==="unary")) {
am_xLoopReal(v_c,v_plan,$at($get(v_e,"args"),0),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f7ec0480fbaf83f66480f6ec0");
}
else {
if (($get(v_e,"kind")==="binary")) {
am_xRealPair(v_c,v_plan,$get(v_e,"args"),v_slow);
if ((v_op==="+")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f58c1");
}
else {
if ((v_op==="-")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f5cc1");
}
else {
if ((v_op==="*")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f59c1");
}
else {
if ((v_op==="/")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f5ec1");
}
else {
am_xRealRemainder(v_c);
}
}
}
}
}
else {
if ((am_loopCalls(v_e,"min")||am_loopCalls(v_e,"max"))) {
am_xRealPair(v_c,v_plan,$get(v_e,"args"),v_slow);
am_xRealExtreme(v_c,(v_op==="min"));
}
else {
if (am_loopCalls(v_e,"abs")) {
am_xLoopReal(v_c,v_plan,$at($get(v_e,"args"),0),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f7ec048d1e048d1e866480f6ec0");
}
else {
if (am_loopCalls(v_e,"sqrt")) {
am_xLoopReal(v_c,v_plan,$at($get(v_e,"args"),0),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f51c0");
}
else {
if (am_loopCalls(v_e,"floor")) {
am_xLoopReal(v_c,v_plan,$at($get(v_e,"args"),0),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"660f3a0bc009");
}
else {
am_xLoopCall(v_c,v_plan,v_e,"real",v_slow,true);
}
}
}
}
}
}
}
}
}
}
}
}
}
}
}
return 0;
}
}

function am_xRealRemainder(v_c){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4883ec10f20f110424f20f114c2408");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"dd442408dd0424");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"d9f8dfe0f6c40475f7");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"dd1c24ddd8f20f1004244883c410");
}
}

function am_xRealExtreme(v_c,v_least){
{
const v_differ = am_xLabel(v_c);
const v_unordered = am_xLabel(v_c);
const v_done = am_xLabel(v_c);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"660f2ec1");
am_xJump(v_c,"0f85",v_differ);
am_xJump(v_c,"0f8a",v_unordered);
if ($check(v_least,"Bool","if")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"660f56c1");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"660f54c1");
}
am_xJump(v_c,"e9",v_done);
am_xMark(v_c,v_unordered);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f58c1");
am_xJump(v_c,"e9",v_done);
am_xMark(v_c,v_differ);
if ($check(v_least,"Bool","if")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f5dc1");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f5fc1");
}
am_xMark(v_c,v_done);
}
}

function am_xRealLiteral(v_c,v_value){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48b8");
am_push($check($get(v_c,"lines"),"List","push.arg1"),$dynamic("+","%",v_value));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f6ec0");
}
}

function am_xRealPair(v_c,v_plan,v_args,v_slow){
{
am_xLoopReal(v_c,v_plan,$at(v_args,0),v_slow);
const v_rhs = $at(v_args,1);
if (((am_loopNamed(v_rhs)&&(!am_integral($get(v_rhs,"ty"))))&&(!am_loopCell(v_plan,v_rhs)))) {
am_xGetRealRight(v_c,v_plan,am_loopOwner(v_rhs));
return 0;
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4883ec08f20f110424");
am_xLoopReal(v_c,v_plan,v_rhs,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"660f28c8f20f1004244883c408");
return 0;
}
}

function am_xCheckFinite(v_c,v_slow){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f7ec048d1e048c1e8353dff070000");
am_xJump(v_c,"0f84",v_slow);
}
}

function am_xLoopIntegral(v_c,v_plan,v_e,v_slow,v_exact){
{
am_xLoopReal(v_c,v_plan,v_e,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f2480f2cc0660fefc9f2480f2ac8660f2ec1");
am_xJump(v_c,"0f85",v_slow);
am_xJump(v_c,"0f8a",v_slow);
am_xCheckMagnitude(v_c,v_slow);
if ($check(v_exact,"Bool","if")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f7ec6");
am_xCheckZeroSign(v_c,v_slow);
}
}
}

function am_xLoopExit(v_op){
{
if ((v_op==="<")) {
return "0f8d";
}
if ((v_op==="<=")) {
return "0f8f";
}
if ((v_op===">")) {
return "0f8e";
}
if ((v_op===">=")) {
return "0f8c";
}
if ((v_op==="==")) {
return "0f85";
}
return "0f84";
}
}

function am_xLoopHolds(v_op){
{
if ((v_op==="<")) {
return "0f8c";
}
if ((v_op==="<=")) {
return "0f8e";
}
if ((v_op===">")) {
return "0f8f";
}
if ((v_op===">=")) {
return "0f8d";
}
if ((v_op==="==")) {
return "0f84";
}
return "0f85";
}
}

function am_xLoopBranch(v_c,v_plan,v_e,v_slow,v_target,v_when){
{
if (($get(v_e,"kind")==="letIn")) {
am_xLoopLet(v_c,v_plan,v_e,v_slow);
am_xLoopBranch(v_c,v_plan,$at($get(v_e,"args"),1),v_slow,v_target,v_when);
return 0;
}
if (($get(v_e,"kind")==="unary")) {
am_xLoopBranch(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,v_target,(!$check(v_when,"Bool","!")));
return 0;
}
if ((($get(v_e,"kind")==="binary")&&(($get(v_e,"value")==="&&")||($get(v_e,"value")==="||")))) {
const v_decisive = ($get(v_e,"value")==="||");
if ((v_when===v_decisive)) {
am_xLoopBranch(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,v_target,v_when);
am_xLoopBranch(v_c,v_plan,$at($get(v_e,"args"),1),v_slow,v_target,v_when);
}
else {
const v_skip = am_xLabel(v_c);
am_xLoopBranch(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,v_skip,v_decisive);
am_xLoopBranch(v_c,v_plan,$at($get(v_e,"args"),1),v_slow,v_target,v_when);
am_xMark(v_c,v_skip);
}
return 0;
}
if (($get(v_e,"kind")==="literal")) {
if ((($get(v_e,"value")==="true")===v_when)) {
am_xJump(v_c,"e9",v_target);
}
return 0;
}
if (am_textMember(v_e)) {
am_xTextMember(v_c,v_plan,v_e,v_slow,v_target,v_when);
return 0;
}
if ((($get(v_e,"kind")==="binary")&&($get($at($get(v_e,"args"),0),"ty")==="String"))) {
am_xTextBranch(v_c,v_plan,v_e,v_slow,v_target,v_when);
return 0;
}
if (($get(v_e,"kind")!=="binary")) {
if (($get(v_e,"kind")==="call")) {
const v_inlined = am_loopInlined(v_plan,v_e);
if ((v_inlined!==v_e)) {
am_xLoopBranch(v_c,v_plan,v_inlined,v_slow,v_target,v_when);
return 0;
}
}
am_xLoopFlag(v_c,v_plan,v_e,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"85c0");
if ($check(v_when,"Bool","if")) {
am_xJump(v_c,"0f85",v_target);
}
else {
am_xJump(v_c,"0f84",v_target);
}
return 0;
}
const v_a = $at($get(v_e,"args"),0);
const v_b = $at($get(v_e,"args"),1);
if (($get(v_a,"ty")==="Bool")) {
am_xLoopFlag(v_c,v_plan,v_a,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"50");
am_xLoopFlag(v_c,v_plan,v_b,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c158");
}
else {
if ((am_loopWhole(v_plan,v_a)&&am_loopWhole(v_plan,v_b))) {
const v_rhs = am_xPlain(v_b);
if ((am_wordLiteral(v_rhs)&&(((v_rhs).am_value).length<10))) {
am_xLoopInteger(v_c,v_plan,v_a,v_slow,false);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"483d");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+(v_rhs).am_value));
am_xCompared(v_c,$get(v_e,"value"),v_target,v_when);
return 0;
}
am_xLoopPair(v_c,v_plan,$get(v_e,"args"),v_slow,false,false);
}
else {
am_xRealPair(v_c,v_plan,$get(v_e,"args"),v_slow);
am_xRealCompared(v_c,$get(v_e,"value"),v_target,v_when);
return 0;
}
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4839c8");
am_xCompared(v_c,$get(v_e,"value"),v_target,v_when);
return 0;
}
}

function am_xCompared(v_c,v_op,v_target,v_when){
{
if ($check(v_when,"Bool","if")) {
am_xJump(v_c,am_xLoopHolds(v_op),v_target);
}
else {
am_xJump(v_c,am_xLoopExit(v_op),v_target);
}
}
}

function am_xRealCompared(v_c,v_op,v_target,v_when){
{
if (((v_op==="==")||(v_op==="!="))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"660f2ec1");
if (((v_op==="==")===v_when)) {
const v_skip = am_xLabel(v_c);
am_xJump(v_c,"0f8a",v_skip);
am_xJump(v_c,"0f84",v_target);
am_xMark(v_c,v_skip);
}
else {
am_xJump(v_c,"0f8a",v_target);
am_xJump(v_c,"0f85",v_target);
}
return 0;
}
if (((v_op==="<")||(v_op==="<="))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"660f2ec8");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"660f2ec1");
}
const v_strict = ((v_op==="<")||(v_op===">"));
if (($check(v_when,"Bool","&&")&&v_strict)) {
am_xJump(v_c,"0f87",v_target);
}
else {
if ($check(v_when,"Bool","if")) {
am_xJump(v_c,"0f83",v_target);
}
else {
if (v_strict) {
am_xJump(v_c,"0f86",v_target);
}
else {
am_xJump(v_c,"0f82",v_target);
}
}
}
return 0;
}
}

function am_xLoopGuard(v_c,v_plan,v_condition,v_slow,v_other){
{
am_xLoopBranch(v_c,v_plan,v_condition,v_slow,v_other,false);
}
}

function am_xLoopFlag(v_c,v_plan,v_e,v_slow){
{
if (am_loopCell(v_plan,v_e)) {
am_xGet(v_c,v_plan,("&"+am_loopOwner(v_e)));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"0fb600");
return 0;
}
if (am_loopNamed(v_e)) {
am_xGet(v_c,v_plan,am_loopOwner(v_e));
return 0;
}
if (($get(v_e,"kind")==="slot")) {
am_xReturned(v_c,$get(v_e,"value"));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488b01");
return 0;
}
if (((($get(v_e,"kind")==="call")&&(!am_textMember(v_e)))&&(am_loopInlined(v_plan,v_e)===v_e))) {
am_xLoopCall(v_c,v_plan,v_e,"flag",v_slow,true);
return 0;
}
const v_no = am_xLabel(v_c);
const v_done = am_xLabel(v_c);
am_xLoopGuard(v_c,v_plan,v_e,v_slow,v_no);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"b801000000");
am_xJump(v_c,"e9",v_done);
am_xMark(v_c,v_no);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"31c0");
am_xMark(v_c,v_done);
return 0;
}
}

function am_xLoopScalar(v_c,v_plan,v_e,v_kind,v_slow){
{
if ((v_kind==="int")) {
am_xLoopValue(v_c,v_plan,v_e,v_slow);
}
else {
if ((v_kind==="flag")) {
am_xLoopFlag(v_c,v_plan,v_e,v_slow);
}
else {
if ((v_kind==="unit")) {
am_xLoopUnit(v_c,v_plan,v_e,v_slow);
}
else {
am_xLoopReal(v_c,v_plan,v_e,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f7ec0");
}
}
}
}
}

function am_xLoopStoreName(v_c,v_plan,v_id,v_e,v_slow){
{
const v_kind = (am_xSlotOf(v_plan,v_id)).am_kind;
if ((v_kind==="real")) {
am_xLoopReal(v_c,v_plan,v_e,v_slow);
am_xPutReal(v_c,v_plan,v_id);
}
else {
am_xLoopScalar(v_c,v_plan,v_e,v_kind,v_slow);
am_xPut(v_c,v_plan,v_id);
}
}
}

function am_xLoopLet(v_c,v_plan,v_e,v_slow){
{
am_xLoopStoreName(v_c,v_plan,$get(v_e,"value"),$at($get(v_e,"args"),0),v_slow);
}
}

function am_xLoopUnit(v_c,v_plan,v_e,v_slow){
{
if (($get(v_e,"kind")==="literal")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"b8");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text($at(am_textCodes(v_e),0))));
}
else {
if (($get(v_e,"kind")==="at")) {
am_xCheckedIndex(v_c,v_plan,$get(v_e,"args"),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"0fb70441");
if (($get(v_e,"value")==="codePoint")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"8d880028ffff81f9ff030000");
am_xJump(v_c,"0f86",v_slow);
}
}
else {
if (am_matchesNode(v_e,"host","character")) {
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,false);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"483d");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"#55296");
am_xJump(v_c,"0f83",v_slow);
}
else {
if (($get(v_e,"kind")==="var")) {
am_xGet(v_c,v_plan,$get(v_e,"value"));
}
else {
if (($get(v_e,"kind")==="letIn")) {
am_xLoopLet(v_c,v_plan,v_e,v_slow);
am_xLoopUnit(v_c,v_plan,$at($get(v_e,"args"),1),v_slow);
}
else {
am_xLoopUnit(v_c,v_plan,am_loopInlined(v_plan,v_e),v_slow);
}
}
}
}
}
}
}

function am_xTextKey(v_c,v_plan,v_e,v_slow){
{
if (($get(v_e,"kind")==="literal")) {
const v_codes = am_textCodes(v_e);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48c7c0");
if ((am_len(v_codes)===0)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"#4294967295");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text($dynamic("*",$check($at(v_codes,0),"Number","*"),2))));
}
}
else {
if (am_loopIsUnit(v_plan,v_e)) {
am_xLoopUnit(v_c,v_plan,v_e,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"01c0");
}
else {
const v_slot = am_xViewSlot(v_plan,v_e);
const v_done = am_xLabel(v_c);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48c7c0");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"#4294967295");
am_xWord(v_c,"488b95",$int((v_slot+1)));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885d2");
am_xJump(v_c,"0f84",v_done);
am_xWord(v_c,"488b8d",v_slot);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"0fb70101c0");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4883fa01");
am_xJump(v_c,"0f84",v_done);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"ffc0");
am_xMark(v_c,v_done);
}
}
}
}

function am_xTextBranch(v_c,v_plan,v_e,v_slow,v_target,v_when){
{
const v_a = $at($get(v_e,"args"),0);
const v_b = $at($get(v_e,"args"),1);
if (((((!am_loopIsUnit(v_plan,v_a))&&(!am_loopIsUnit(v_plan,v_b)))&&am_loopTextView(v_a))&&am_loopTextView(v_b))) {
const v_left = am_xViewSlot(v_plan,v_a);
const v_right = am_xViewSlot(v_plan,v_b);
const v_done = am_xLabel(v_c);
am_xWord(v_c,"488b8d",$int((v_left+1)));
am_xWord(v_c,"483b8d",$int((v_right+1)));
am_xJump(v_c,"0f85",v_done);
am_xWord(v_c,"488bb5",v_left);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"57");
am_xWord(v_c,"488bbd",v_right);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f366a75f");
am_xMark(v_c,v_done);
am_xCompared(v_c,$get(v_e,"value"),v_target,v_when);
return 0;
}
if (am_textLong(v_a)) {
am_xTextEqual(v_c,v_plan,v_b,v_a,v_slow,v_target,(($get(v_e,"value")==="==")===v_when));
return 0;
}
if (am_textLong(v_b)) {
am_xTextEqual(v_c,v_plan,v_a,v_b,v_slow,v_target,(($get(v_e,"value")==="==")===v_when));
return 0;
}
if (((am_loopIsUnit(v_plan,v_a)&&($get(v_b,"kind")==="literal"))&&(am_len(am_textCodes(v_b))===1))) {
am_xLoopUnit(v_c,v_plan,v_a,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"483d");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text($at(am_textCodes(v_b),0))));
}
else {
am_xTextKey(v_c,v_plan,v_a,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"50");
am_xTextKey(v_c,v_plan,v_b,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c1584839c8");
}
am_xCompared(v_c,$get(v_e,"value"),v_target,v_when);
return 0;
}
}

function am_xTextEqual(v_c,v_plan,v_e,v_literal,v_slow,v_target,v_when){
{
const v_codes = am_textCodes(v_literal);
const v_differ = am_xLabel(v_c);
if (($get(v_e,"kind")==="literal")) {
if (((am_join(am_textSpelled(v_e),",")===am_join(am_textSpelled(v_literal),","))===v_when)) {
am_xJump(v_c,"e9",v_target);
}
return 0;
}
if (am_loopIsUnit(v_plan,v_e)) {
am_xLoopUnit(v_c,v_plan,v_e,v_slow);
if ((!$check(v_when,"Bool","!"))) {
am_xJump(v_c,"e9",v_target);
}
return 0;
}
let v_no = v_target;
if ($check(v_when,"Bool","if")) {
v_no = v_differ;
}
const v_slot = am_xViewSlot(v_plan,v_e);
am_xWord(v_c,"488b85",$int((v_slot+1)));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"483d");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text(am_len(v_codes))));
am_xJump(v_c,"0f85",v_no);
am_xWord(v_c,"488b8d",v_slot);
let v_i = 0;
while ((v_i<am_len(v_codes))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),(("0fb741"+am_xByte($int((v_i*2))))+"3d"));
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text($at(v_codes,v_i))));
am_xJump(v_c,"0f85",v_no);
v_i = $int((v_i+1));
}
if ($check(v_when,"Bool","if")) {
am_xJump(v_c,"e9",v_target);
}
am_xMark(v_c,v_differ);
return 0;
}
}

function am_xTextMember(v_c,v_plan,v_e,v_slow,v_target,v_when){
{
const v_codes = am_textCodes($at($get(v_e,"args"),0));
const v_yes = am_xLabel(v_c);
am_xLoopUnit(v_c,v_plan,$at($get(v_e,"args"),1),v_slow);
let v_i = 0;
while ((v_i<am_len(v_codes))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"3d");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text($at(v_codes,v_i))));
if ($check(v_when,"Bool","if")) {
am_xJump(v_c,"0f84",v_target);
}
else {
am_xJump(v_c,"0f84",v_yes);
}
v_i = $int((v_i+1));
}
if ((!$check(v_when,"Bool","!"))) {
am_xJump(v_c,"e9",v_target);
}
am_xMark(v_c,v_yes);
}
}

function am_xTextArgument(v_c,v_plan,v_e,v_slow){
{
if (am_loopIsUnit(v_plan,v_e)) {
am_xLoopUnit(v_c,v_plan,v_e,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"50488d042468");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"#1");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"50");
return 0;
}
const v_slot = am_xViewSlot(v_plan,v_e);
am_xWord(v_c,"ffb5",$int((v_slot+2)));
am_xWord(v_c,"ffb5",$int((v_slot+1)));
am_xWord(v_c,"ffb5",v_slot);
return 0;
}
}

function am_xBuild(v_c,v_id,v_count,v_keep){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"be");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text(v_count)));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"ba");
if ($check(v_keep,"Bool","if")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"#1");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"#0");
}
am_xSlot(v_c,"build",v_id);
}
}

function am_xLoopBuild(v_c,v_plan,v_line,v_slow){
{
let v_pieces = am_textPieces(v_line);
const v_keep = (am_len(v_pieces)>0);
if ((!v_keep)) {
v_pieces = am_textJoined($at($get(v_line,"args"),0));
}
if (((v_keep&&(am_len(v_pieces)===1))&&(am_xPieceKind(v_plan,$at(v_pieces,0))==="unit"))) {
am_xLoopUnit(v_c,v_plan,$at(v_pieces,0),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c6");
am_xSlot(v_c,"append_unit",$get(v_line,"value"));
}
else {
am_xPushPieces(v_c,v_plan,v_pieces,v_slow);
am_xBoxPieces(v_c,v_plan,v_pieces);
am_xBuild(v_c,$get(v_line,"value"),am_len(v_pieces),v_keep);
}
let v_i = 0;
while ((v_i<am_len($get(v_plan,"views")))) {
if ((am_loopOwner($at($get(v_plan,"views"),v_i))===$get(v_line,"value"))) {
am_xWord(v_c,"488985",$at($get(v_plan,"places"),v_i));
am_xWord(v_c,"488995",$dynamic("+",$at($get(v_plan,"places"),v_i),1));
}
v_i = $int((v_i+1));
}
am_xBuilt(v_c);
}
}

function am_xBuilt(v_c){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889ec");
am_xConstants(v_c);
}
}

function am_xPushPieces(v_c,v_plan,v_pieces,v_slow){
{
let v_words = 0;
let v_i = 0;
while ((v_i<am_len(v_pieces))) {
const v_e = $at(v_pieces,v_i);
const v_kind = am_xPieceKind(v_plan,v_e);
if ((v_kind==="slice")) {
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),1),v_slow,false);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"50");
am_xLoopInteger(v_c,v_plan,$at($get(v_e,"args"),2),v_slow,false);
v_words = $int((v_words+1));
}
else {
if ((v_kind==="unit")) {
am_xLoopUnit(v_c,v_plan,v_e,v_slow);
}
else {
if ((v_kind!=="whole")) {
am_xLoopScalar(v_c,v_plan,$at($get(v_e,"args"),0),v_kind,v_slow);
}
}
}
if ((v_kind!=="whole")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"50");
v_words = $int((v_words+1));
}
v_i = $int((v_i+1));
}
if (($int((v_words%2))===1)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"50");
}
}
}

function am_xBoxPieces(v_c,v_plan,v_pieces){
{
let v_words = 0;
let v_i = 0;
while ((v_i<am_len(v_pieces))) {
const v_e = $at(v_pieces,v_i);
const v_kind = am_xPieceKind(v_plan,v_e);
if ((v_kind==="whole")) {
if (($get(v_e,"kind")==="literal")) {
am_xExpr(v_c,v_e);
}
else {
am_xLoadOwner(v_c,v_e);
}
}
else {
if ((v_kind==="slice")) {
am_xLoadOwner(v_c,$at($get(v_e,"args"),0));
am_xBoxPushed(v_c,v_words,"int");
am_xBoxPushed(v_c,$int((v_words+1)),"int");
am_xOp(v_c,"slice");
v_words = $int((v_words+2));
}
else {
am_xBoxPushed(v_c,v_words,v_kind);
if ((v_kind!=="unit")) {
am_xOp(v_c,"text");
}
v_words = $int((v_words+1));
}
}
v_i = $int((v_i+1));
}
}
}

function am_xPieceKind(v_plan,v_e){
{
if (($get(v_e,"kind")==="literal")) {
if ((am_textPlain(v_e)&&(am_len(am_textCodes(v_e))===1))) {
return "unit";
}
return "whole";
}
if (am_loopCalls(v_e,"text")) {
return am_loopKind(v_plan,$get($at($get(v_e,"args"),0),"ty"));
}
if (am_textSlice(v_e)) {
return "slice";
}
if (am_loopIsUnit(v_plan,v_e)) {
return "unit";
}
return "whole";
}
}

function am_xBoxPushed(v_c,v_before,v_kind){
{
const v_place = ("#"+am_text($dynamic("-",4294967288,$check($dynamic("*",8,$check(v_before,"Number","*")),"Number","-"))));
if ((v_kind==="real")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f20f1085");
am_push($check($get(v_c,"lines"),"List","push.arg1"),v_place);
am_xOp(v_c,"box_f64");
return 0;
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488bbd");
am_push($check($get(v_c,"lines"),"List","push.arg1"),v_place);
if ((v_kind==="int")) {
am_xOp(v_c,"box_i64");
}
else {
if ((v_kind==="unit")) {
am_xOp(v_c,"box_unit");
}
else {
am_xOp(v_c,"box_flag");
}
}
return 0;
}
}

function am_xLoopCall(v_c,v_plan,v_e,v_kind,v_slow,v_exact){
{
const v_inlined = am_loopInlined(v_plan,v_e);
if ((v_inlined!==v_e)) {
if ((v_kind==="int")) {
am_xLoopInteger(v_c,v_plan,v_inlined,v_slow,v_exact);
}
else {
if ((v_kind==="unit")) {
am_xLoopUnit(v_c,v_plan,v_inlined,v_slow);
}
else {
am_xLoopReal(v_c,v_plan,v_inlined,v_slow);
}
}
return 0;
}
const v_params = $get($get(am_find($get(v_plan,"natives"),$get(v_e,"value")),"fn"),"params");
let v_i = 0;
while ((v_i<am_len(v_params))) {
if (($get($at(v_params,v_i),"ty")==="String")) {
am_xTextArgument(v_c,v_plan,$at($get(v_e,"args"),v_i),v_slow);
}
else {
if (am_loopViewed($get($at(v_params,v_i),"ty"))) {
const v_slot = am_xViewSlot(v_plan,$at($get(v_e,"args"),v_i));
am_xWord(v_c,"ffb5",$int((v_slot+2)));
am_xWord(v_c,"ffb5",$int((v_slot+1)));
am_xWord(v_c,"ffb5",v_slot);
}
else {
am_xLoopScalar(v_c,v_plan,$at($get(v_e,"args"),v_i),am_loopKind(v_plan,$get($at(v_params,v_i),"ty")),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"50");
}
}
v_i = $int((v_i+1));
}
am_xJump(v_c,"e8",$dynamic("+","n_",$get(v_e,"value")));
am_xJump(v_c,"0f82",v_slow);
am_xWord(v_c,"4881c4",am_xPushedWords(v_params));
if ((v_kind==="real")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f6ec0");
}
return 0;
}
}

function am_xNativeConditions(v_c,v_plan,v_tests,v_failed){
{
let v_i = 0;
while ((v_i<am_len(v_tests))) {
am_xLoopGuard(v_c,v_plan,$at(v_tests,v_i),v_failed,v_failed);
v_i = $int((v_i+1));
}
}
}

function am_xNativeFunction(v_c,v_item){
{
const v_f = $get(v_item,"fn");
const v_plan = am_nativePlan(v_item,$get(v_c,"natives"),am_list());
const v_deep = am_xLabel(v_c);
const v_leave = am_xLabel(v_c);
const v_failed = am_xLabel(v_c);
const v_stubs = am_list();
if ((v_plan).am_replay) {
v_plan.am_failed = v_failed;
}
v_plan.am_exit = am_xLabel(v_c);
am_xAllocate(v_plan,$get(v_f,"params"));
am_xMark(v_c,$dynamic("+","n_",$get(v_f,"name")));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"49ffcc");
am_xJump(v_c,"0f88",v_deep);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"55");
am_xWord(v_c,"4881ec",(v_plan).am_words);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889e5");
am_xSave(v_c,v_plan,am_xSaves());
if ((!(v_plan).am_replay)) {
am_xClearNames(v_c,v_plan);
}
am_xReload(v_c,v_plan);
am_xNativeConditions(v_c,v_plan,$get(v_f,"pre"),v_failed);
am_xLoopBlock(v_c,v_plan,$get(v_f,"body"),v_stubs);
if (($get(v_f,"ty")==="Unit")) {
am_xJump(v_c,"e9",(v_plan).am_exit);
}
am_xMark(v_c,v_failed);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f9");
am_xJump(v_c,"e9",v_leave);
if ((!(v_plan).am_replay)) {
am_xBail(v_c,v_plan,v_stubs,0);
}
am_xMark(v_c,(v_plan).am_exit);
if ((am_len($get(v_f,"post"))>0)) {
if ((am_nativeKind($get(v_f,"ty"))==="real")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f6ec0");
am_xPutReal(v_c,v_plan,"result");
}
else {
am_xPut(v_c,v_plan,"result");
}
am_xNativeConditions(v_c,v_plan,$get(v_f,"post"),v_failed);
if ((am_nativeKind($get(v_f,"ty"))==="real")) {
am_xGetReal(v_c,v_plan,"result");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f7ec0");
}
else {
am_xGet(v_c,v_plan,"result");
}
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"f8");
am_xMark(v_c,v_leave);
am_xSave(v_c,v_plan,am_xLoads());
am_xWord(v_c,"488da5",(v_plan).am_words);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"5d49ffc4c3");
am_xMark(v_c,v_deep);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"49ffc4f9c3");
}
}

function am_xClearNames(v_c,v_plan){
{
let v_i = 0;
while ((v_i<am_len($get(v_plan,"slots")))) {
const v_slot = $at($get(v_plan,"slots"),v_i);
if (($check($get(v_slot,"place"),"Number","<")<$check($get(v_plan,"words"),"Number","<"))) {
am_xWord(v_c,"48c785",$get(v_slot,"place"));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"#0");
}
v_i = $int((v_i+1));
}
}
}

function am_xContinueFunction(v_c,v_plan,v_id){
{
const v_resume = am_xLabel(v_c);
const v_back = am_xLabel(v_c);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4883e4f0");
am_xOp(v_c,"enter");
am_xBoxNames(v_c,v_plan,true);
am_xStoreSign(v_c,v_id);
let v_i = 0;
while ((v_i<am_len($get(v_plan,"views")))) {
const v_view = $at($get(v_plan,"views"),v_i);
if (($get(v_view,"ty")==="String")) {
am_xWord(v_c,"488bbd",$at($get(v_plan,"places"),v_i));
am_xWord(v_c,"488bb5",$dynamic("+",$at($get(v_plan,"places"),v_i),1));
am_xOp(v_c,"box_text");
}
else {
am_xWord(v_c,"488bbd",$dynamic("+",$at($get(v_plan,"places"),v_i),2));
if ((am_loopWords($get(v_view,"ty"))||($get(v_view,"ty")==="Bytes"))) {
am_xOp(v_c,"box_buffer");
}
else {
am_xOp(v_c,"box_list");
}
}
am_xSlot(v_c,"store",$get(v_view,"value"));
v_i = $int((v_i+1));
}
am_xJump(v_c,"e8",v_resume);
am_xJump(v_c,"e9",v_back);
am_xMark(v_c,v_resume);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"55");
am_xWord(v_c,"ffa5",am_xResumeSlot(v_plan));
am_xMark(v_c,v_back);
const v_kind = am_nativeKind($get(v_plan,"output"));
if ((v_kind==="none")) {
am_xOp(v_c,"drop");
}
else {
if ((v_kind==="int")) {
am_xOp(v_c,"unbox_i64");
}
else {
if ((v_kind==="real")) {
am_xOp(v_c,"unbox_f64");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"66480f7ec0");
}
else {
am_xOp(v_c,"condition");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"89c0");
}
}
}
am_xConstants(v_c);
am_xJump(v_c,"e9",$get(v_plan,"exit"));
}
}

function am_xNativeEntry(v_c,v_item){
{
const v_f = $get(v_item,"fn");
const v_slow = am_xLabel(v_c);
let v_kinds = "";
let v_i = 0;
while ((v_i<am_len($get(v_f,"params")))) {
const v_ty = $get($at($get(v_f,"params"),v_i),"ty");
if ((v_ty==="IntBuffer")) {
v_kinds = (v_kinds+"b");
}
else {
if ((v_ty==="NumBuffer")) {
v_kinds = (v_kinds+"n");
}
else {
if ((v_ty==="String")) {
v_kinds = (v_kinds+"s");
}
else {
if ((v_ty==="Bytes")) {
v_kinds = (v_kinds+"y");
}
else {
if (am_loopViewed(v_ty)) {
v_kinds = (v_kinds+"l");
}
else {
v_kinds = (v_kinds+$index(am_nativeKind(v_ty),0));
}
}
}
}
}
v_i = $int((v_i+1));
}
const v_words = $int(($int((am_half($uint(am_xPushedWords($get(v_f,"params")),"half.arg1"))*2))+1));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4154");
am_xWord(v_c,"4881ec",v_words);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889e7488d35");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("&"+v_kinds));
am_xOp(v_c,"args_native");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4989c44885c0");
am_xJump(v_c,"0f8e",v_slow);
am_xConstants(v_c);
am_xJump(v_c,"e8",$dynamic("+","n_",$get(v_f,"name")));
am_xJump(v_c,"0f82",v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c6");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"bf");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text(am_len($get(v_f,"params")))));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"ba");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_xKindCode(am_nativeKind($get(v_f,"ty")))));
am_xOp(v_c,"return_native");
am_xWord(v_c,"4881c4",v_words);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"415c5dc3");
am_xMark(v_c,v_slow);
am_xWord(v_c,"4881c4",v_words);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"415c");
}
}

function am_xKindCode(v_kind){
{
if ((v_kind==="int")) {
return "0";
}
if ((v_kind==="real")) {
return "1";
}
if ((v_kind==="flag")) {
return "2";
}
return "3";
}
}

function am_xLoopBlock(v_c,v_plan,v_body,v_stubs){
{
let v_i = 0;
while ((v_i<am_len(v_body))) {
const v_line = $at(v_body,v_i);
let v_slow = $get(v_plan,"failed");
if ((v_slow==="")) {
v_slow = am_xStub(v_c,v_stubs,am_xResume(v_c,v_line));
}
if (am_contains($get(v_plan,"cold"),v_line)) {
am_xJump(v_c,"e9",v_slow);
return 0;
}
if (($get(v_line,"kind")==="if")) {
const v_other = am_xLabel(v_c);
const v_done = am_xLabel(v_c);
am_xLoopGuard(v_c,v_plan,$at($get(v_line,"args"),0),v_slow,v_other);
am_xLoopBlock(v_c,v_plan,$at($get(v_line,"args"),1),v_stubs);
if ((am_len($at($get(v_line,"args"),2))>0)) {
am_xJump(v_c,"e9",v_done);
}
am_xMark(v_c,v_other);
am_xLoopBlock(v_c,v_plan,$at($get(v_line,"args"),2),v_stubs);
am_xMark(v_c,v_done);
}
else {
if (($get(v_line,"kind")==="while")) {
am_xLoopNested(v_c,v_plan,$get(v_line,"args"),v_slow,v_stubs);
}
else {
if (($get(v_line,"kind")==="scope")) {
am_xLoopBlock(v_c,v_plan,$at($get(v_line,"args"),0),v_stubs);
}
else {
if ((($get(v_line,"kind")==="break")||($get(v_line,"kind")==="continue"))) {
am_xJump(v_c,"e9",am_xExit($get(v_plan,"exits"),$get(v_line,"kind")));
return 0;
}
else {
if (($get(v_line,"kind")==="for")) {
const v_index = am_forLoopIndex(v_line);
const v_shape = am_forLoopShape(v_line,$at($get(v_line,"args"),0),v_index);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"31c0");
am_xPut(v_c,v_plan,v_index);
am_xLoopNested(v_c,v_plan,v_shape,v_slow,v_stubs);
}
else {
if (($get(v_line,"kind")==="set")) {
am_xLoopEffect(v_c,v_plan,v_line,v_slow);
}
else {
if (($get(v_line,"kind")==="eval")) {
am_xLoopEffect(v_c,v_plan,$at($get(v_line,"args"),0),v_slow);
}
else {
if (($get(v_line,"kind")==="return")) {
if (am_loopWriter(v_plan,$at($get(v_line,"args"),0))) {
am_xLoopCall(v_c,v_plan,$at($get(v_line,"args"),0),"none",v_slow,true);
}
else {
if (($get(v_plan,"output")!=="Unit")) {
let v_k = 1;
while ((v_k<am_len($get(v_line,"args")))) {
am_xLoopScalar(v_c,v_plan,$at($get(v_line,"args"),v_k),am_nativeKind($get($at($get(v_line,"args"),v_k),"ty")),v_slow);
am_xReturned(v_c,am_text(v_k));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488901");
v_k = $int((v_k+1));
}
am_xLoopScalar(v_c,v_plan,$at($get(v_line,"args"),0),am_nativeKind($get(v_plan,"output")),v_slow);
}
}
am_xJump(v_c,"e9",$get(v_plan,"exit"));
return 0;
}
else {
if (am_contains($get(v_plan,"builds"),$get(v_line,"value"))) {
am_xLoopBuild(v_c,v_plan,v_line,v_slow);
}
else {
if (am_loopWriter(v_plan,$at($get(v_line,"args"),0))) {
const v_kind = (am_xSlotOf(v_plan,$get(v_line,"value"))).am_kind;
am_xLoopCall(v_c,v_plan,$at($get(v_line,"args"),0),v_kind,v_slow,true);
if ((v_kind==="int")) {
const v_sign = am_xLabel(v_c);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4883f801");
am_xJump(v_c,"0f80",v_sign);
am_push($check($get(v_plan,"signs"),"List","push.arg1"),v_sign);
am_push($check($get(v_plan,"signs"),"List","push.arg1"),$get(v_line,"value"));
am_push($check($get(v_plan,"signs"),"List","push.arg1"),am_xResume(v_c,$get(v_line,"args")));
}
if ((v_kind==="real")) {
am_xPutReal(v_c,v_plan,$get(v_line,"value"));
}
else {
am_xPut(v_c,v_plan,$get(v_line,"value"));
}
}
else {
am_xLoopStoreName(v_c,v_plan,$get(v_line,"value"),$at($get(v_line,"args"),0),v_slow);
}
}
}
}
}
}
}
}
}
}
v_i = $int((v_i+1));
}
return 0;
}
}

function am_xLoopNested(v_c,v_plan,v_shape,v_slow,v_stubs){
{
const v_done = am_xLabel(v_c);
am_xLoopGuard(v_c,v_plan,$at(v_shape,0),v_slow,v_done);
am_xLoopPasses(v_c,v_plan,v_shape,v_slow,v_done,v_stubs);
am_xMark(v_c,v_done);
}
}

function am_xLoopPasses(v_c,v_plan,v_shape,v_slow,v_done,v_stubs){
{
const v_again = am_xLabel(v_c);
const v_next = am_xLabel(v_c);
am_xMark(v_c,v_again);
am_push($check($get(v_plan,"exits"),"List","push.arg1"),v_done);
am_push($check($get(v_plan,"exits"),"List","push.arg1"),v_next);
am_xLoopBlock(v_c,v_plan,$at(v_shape,1),v_stubs);
am_pop($check($get(v_plan,"exits"),"List","pop.arg1"));
am_pop($check($get(v_plan,"exits"),"List","pop.arg1"));
am_xMark(v_c,v_next);
am_xLoopBlock(v_c,v_plan,$at(v_shape,2),v_stubs);
am_xLoopBranch(v_c,v_plan,$at(v_shape,0),v_slow,v_again,true);
}
}

function am_xStub(v_c,v_stubs,v_resume){
{
const v_stub = am_xLabel(v_c);
am_push($check(v_stubs,"List","push.arg1"),v_stub);
am_push($check(v_stubs,"List","push.arg1"),v_resume);
return v_stub;
}
}

function am_xConstants(v_c){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"49b8ffffffffffff1f0049b9feffffffffff3f00");
}
}

function am_xLoopRestore(v_c,v_plan){
{
am_xSave(v_c,v_plan,am_xLoads());
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889ec");
am_xWord(v_c,"4881c4",$get(v_plan,"words"));
}
}

function am_xBoxNames(v_c,v_plan,v_declared){
{
let v_i = 0;
while ((v_i<am_len($get(v_plan,"names")))) {
const v_slot = $at($get(v_plan,"slots"),v_i);
const v_id = $get(v_slot,"id");
if ((am_contains($get(v_plan,"writes"),v_id)||(($check(v_declared,"Bool","&&")&&($at(v_id,0)!=="$"))&&(($get(v_plan,"output")!=="")||am_contains($get(v_plan,"locals"),v_id))))) {
if (($get(v_slot,"kind")==="real")) {
am_xWord(v_c,"f20f1085",$get(v_slot,"place"));
am_xOp(v_c,"box_f64");
}
else {
am_xWord(v_c,"488bbd",$get(v_slot,"place"));
if (($get(v_slot,"kind")==="int")) {
am_xOp(v_c,"box_i64");
}
else {
if (($get(v_slot,"kind")==="unit")) {
am_xOp(v_c,"box_unit");
}
else {
am_xOp(v_c,"box_flag");
}
}
}
am_xSlot(v_c,"store",v_id);
}
v_i = $int((v_i+1));
}
}
}

function am_xBail(v_c,v_plan,v_stubs,v_loop){
{
const v_bail = am_xLabel(v_c);
let v_i = 0;
while ((v_i<am_len(v_stubs))) {
am_xMark(v_c,$at(v_stubs,v_i));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488d05");
am_push($check($get(v_c,"lines"),"List","push.arg1"),$dynamic("+","@",$at(v_stubs,$int((v_i+1)))));
am_xJump(v_c,"e9",v_bail);
v_i = $int((v_i+2));
}
am_xMark(v_c,v_bail);
am_xContinue(v_c,v_plan,v_loop,"");
v_i = 0;
while ((v_i<am_len($get(v_plan,"signs")))) {
am_xMark(v_c,$at($get(v_plan,"signs"),v_i));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488d05");
am_push($check($get(v_c,"lines"),"List","push.arg1"),$dynamic("+","@",$at($get(v_plan,"signs"),$int((v_i+2)))));
am_xContinue(v_c,v_plan,v_loop,$at($get(v_plan,"signs"),$int((v_i+1))));
v_i = $int((v_i+3));
}
}
}

function am_xContinue(v_c,v_plan,v_loop,v_id){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889ec");
am_xWord(v_c,"488985",am_xResumeSlot(v_plan));
am_xSpill(v_c,v_plan);
if (($get(v_plan,"output")!=="")) {
am_xContinueFunction(v_c,v_plan,v_id);
return 0;
}
am_xInt(v_c,"bail",v_loop);
am_xBoxNames(v_c,v_plan,true);
am_xStoreSign(v_c,v_id);
am_xWord(v_c,"488b85",am_xResumeSlot(v_plan));
am_xLoopRestore(v_c,v_plan);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"ffe0");
return 0;
}
}

function am_xStoreSign(v_c,v_id){
{
if ((v_id==="")) {
return 0;
}
am_xRealLiteral(v_c,"-0");
am_xOp(v_c,"box_f64");
am_xSlot(v_c,"store",v_id);
return 0;
}
}

function am_xLoadName(v_c,v_plan,v_id){
{
let v_i = 0;
while ((v_i<am_len($get(v_plan,"fields")))) {
if ((am_loopOwner($at($get(v_plan,"fields"),v_i))===v_id)) {
am_xLoadOwner(v_c,$at($get(v_plan,"fields"),v_i));
return undefined;
}
v_i = $int((v_i+1));
}
am_xSlot(v_c,"load",v_id);
}
}

function am_xFindCell(v_c,v_plan,v_slot){
{
let v_i = 0;
while ((("&"+am_loopOwner($at($get(v_plan,"cells"),v_i)))!==$get(v_slot,"id"))) {
v_i = $int((v_i+1));
}
const v_field = $at($get(v_plan,"cells"),v_i);
am_xSlot(v_c,"load",$get($at($get(v_field,"args"),0),"value"));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"be");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_xKindCode(am_nativeKind($get(v_field,"ty")))));
am_xString(v_c,"cell",$get(v_field,"value"));
am_xWord(v_c,"488985",$get(v_slot,"place"));
}
}

function am_xUnbox(v_c,v_plan,v_slot){
{
am_xLoadName(v_c,v_plan,$get(v_slot,"id"));
if (($get(v_slot,"kind")==="real")) {
am_xOp(v_c,"unbox_f64");
am_xWord(v_c,"f20f1185",$get(v_slot,"place"));
return 0;
}
if (($get(v_slot,"kind")==="int")) {
am_xOp(v_c,"unbox_i64");
}
else {
if (($get(v_slot,"kind")==="unit")) {
am_xOp(v_c,"unbox_unit");
}
else {
am_xOp(v_c,"condition");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"89c0");
}
}
am_xWord(v_c,"488985",$get(v_slot,"place"));
return 0;
}
}

function am_xIntegerLoop(v_c,v_condition,v_body,v_steps,v_start,v_end){
{
const v_plan = am_newPlan($get(v_c,"natives"),am_list(),true,"");
if ((!am_integerLoop(v_plan,v_condition,v_body,v_steps))) {
return "";
}
const v_enter = am_xLabel(v_c);
const v_slow = am_xLabel(v_c);
const v_commit = am_xLabel(v_c);
const v_stubs = am_list();
$set(v_c,"serial",$dynamic("+",$get(v_c,"serial"),1));
const v_loop = $get(v_c,"serial");
am_xAllocate(v_plan,am_list());
am_xMark(v_c,v_enter);
am_xWord(v_c,"4881ec",(v_plan).am_words);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889e5");
am_xSave(v_c,v_plan,am_xSaves());
let v_i = 0;
while ((v_i<am_len((v_plan).am_names))) {
const v_slot = $at((v_plan).am_slots,v_i);
if (am_contains((v_plan).am_locals,$get(v_slot,"id"))) {
am_xWord(v_c,"48c785",$get(v_slot,"place"));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"#0");
}
else {
if (($get(v_slot,"kind")==="cell")) {
am_xFindCell(v_c,v_plan,v_slot);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885c0");
am_xJump(v_c,"0f84",v_slow);
}
else {
am_xUnbox(v_c,v_plan,v_slot);
if ((($get(v_slot,"kind")==="int")||($get(v_slot,"kind")==="unit"))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4883f801");
am_xJump(v_c,"0f80",v_slow);
}
}
}
v_i = $int((v_i+1));
}
am_xViews(v_c,v_plan,v_slow);
if ((v_plan).am_calls) {
am_xOp(v_c,"depth");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4989c4");
}
am_xReload(v_c,v_plan);
am_xConstants(v_c);
const v_header = am_xStub(v_c,v_stubs,v_start);
am_xLoopGuard(v_c,v_plan,v_condition,v_header,v_commit);
am_xLoopPasses(v_c,v_plan,am_list(v_condition,v_body,v_steps),v_header,v_commit,v_stubs);
am_xMark(v_c,v_commit);
am_xSpill(v_c,v_plan);
am_xBoxNames(v_c,v_plan,false);
am_xLoopRestore(v_c,v_plan);
am_xJump(v_c,"e9",v_end);
am_xBail(v_c,v_plan,v_stubs,v_loop);
am_xMark(v_c,v_slow);
am_xInt(v_c,"bail",v_loop);
am_xLoopRestore(v_c,v_plan);
am_push($check($get(v_c,"loops"),"List","push.arg1"),v_enter);
am_push($check($get(v_c,"loops"),"List","push.arg1"),v_loop);
return v_enter;
}
}

function am_xLoopAgain(v_c,v_enter,v_start){
{
let v_i = 0;
while (((v_enter!=="")&&(v_i<am_len($get(v_c,"loops"))))) {
if (($at($get(v_c,"loops"),v_i)===v_enter)) {
am_xInt(v_c,"retry",$at($get(v_c,"loops"),$int((v_i+1))));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"85c0");
am_xJump(v_c,"0f85",v_enter);
}
v_i = $int((v_i+2));
}
am_xJump(v_c,"e9",v_start);
}
}

function am_xFindResume(v_c,v_node){
{
let v_i = 0;
while ((v_i<am_len($get(v_c,"resumes")))) {
if (($at($get(v_c,"resumes"),v_i)===v_node)) {
return $check($at($get(v_c,"resumes"),$int((v_i+1))),"String","return");
}
v_i = $int((v_i+2));
}
return "";
}
}

function am_xResume(v_c,v_node){
{
let v_label = am_xFindResume(v_c,v_node);
if ((v_label==="")) {
v_label = am_xLabel(v_c);
am_push($check($get(v_c,"resumes"),"List","push.arg1"),v_node);
am_push($check($get(v_c,"resumes"),"List","push.arg1"),v_label);
}
return v_label;
}
}

function am_xResumeHere(v_c,v_node){
{
const v_label = am_xFindResume(v_c,v_node);
if ((v_label!=="")) {
am_xMark(v_c,v_label);
}
}
}

function am_xBlock(v_c,v_nodes,v_exitLabel){
{
let v_i = 0;
while ((v_i<am_len(v_nodes))) {
if (($get($at(v_nodes,v_i),"kind")!=="while")) {
am_xResumeHere(v_c,$at(v_nodes,v_i));
}
am_xStatement(v_c,$at(v_nodes,v_i),v_exitLabel);
am_xResumeHere(v_c,$get($at(v_nodes,v_i),"args"));
v_i = $int((v_i+1));
}
}
}

function am_xFor(v_c,v_item,v_exitLabel){
{
const v_start = am_xLabel(v_c);
const v_end = am_xLabel(v_c);
const v_data = (v_start+".data");
const v_index = (v_start+".index");
am_xExpr(v_c,$at($get(v_item,"args"),0));
am_xSlot(v_c,"store",v_data);
am_xInt(v_c,"box_i64",0);
am_xSlot(v_c,"store",v_index);
let v_shape = am_list();
let v_enter = "";
if (am_forLoopEligible(v_item)) {
v_shape = am_forLoopShape(v_item,am_forLoopData(v_item,v_data),v_index);
v_enter = am_xIntegerLoop(v_c,$at(v_shape,0),$at(v_shape,1),$at(v_shape,2),v_start,v_end);
}
am_xMark(v_c,v_start);
am_xSlot(v_c,"load",v_index);
am_xSlot(v_c,"load",v_data);
am_xOp(v_c,"len");
am_xString(v_c,"binary","<");
am_xBranch(v_c,v_end,false);
if ((am_len(v_shape)>0)) {
am_xResumeHere(v_c,$at($at(v_shape,1),0));
}
am_xSlot(v_c,"load",v_data);
am_xSlot(v_c,"load",v_index);
if ((($get($at($get(v_item,"args"),0),"ty")==="String")||($get($at($get(v_item,"args"),0),"ty")==="Any"))) {
am_xSlot(v_c,"iterate",v_index);
}
else {
am_xOp(v_c,"at");
}
am_xSlot(v_c,"store",$get(v_item,"value"));
const v_next = am_xLabel(v_c);
am_xLoopBody(v_c,$at($get(v_item,"args"),1),v_exitLabel,v_end,v_next);
am_xMark(v_c,v_next);
if ((am_len(v_shape)>0)) {
am_xResumeHere(v_c,$at($at(v_shape,2),0));
}
am_xSlot(v_c,"load",v_index);
am_xInt(v_c,"box_i64",1);
am_xString(v_c,"checked","+");
am_xSlot(v_c,"store",v_index);
am_xLoopAgain(v_c,v_enter,v_start);
am_xMark(v_c,v_end);
}
}

function am_xExit(v_exits,v_kind){
{
if ((v_kind==="break")) {
return $check($at(v_exits,$int((am_len(v_exits)-2))),"String","return");
}
return $check($at(v_exits,$int((am_len(v_exits)-1))),"String","return");
}
}

function am_xLoopBody(v_c,v_body,v_exitLabel,v_end,v_next){
{
am_push($check($get(v_c,"exits"),"List","push.arg1"),v_end);
am_push($check($get(v_c,"exits"),"List","push.arg1"),v_next);
am_xBlock(v_c,v_body,v_exitLabel);
am_pop($check($get(v_c,"exits"),"List","pop.arg1"));
am_pop($check($get(v_c,"exits"),"List","pop.arg1"));
}
}

function am_xStatement(v_c,v_item,v_exitLabel){
{
const v_k = $get(v_item,"kind");
const v_id = $get(v_item,"value");
const v_a = $get(v_item,"args");
if ((v_k==="if")) {
const v_other = am_xLabel(v_c);
const v_done = am_xLabel(v_c);
am_xExpr(v_c,$at(v_a,0));
am_xBranch(v_c,v_other,false);
am_xBlock(v_c,$at(v_a,1),v_exitLabel);
am_xJump(v_c,"e9",v_done);
am_xMark(v_c,v_other);
am_xBlock(v_c,$at(v_a,2),v_exitLabel);
am_xMark(v_c,v_done);
}
else {
if ((v_k==="while")) {
let v_start = am_xFindResume(v_c,v_item);
if ((v_start==="")) {
v_start = am_xLabel(v_c);
}
const v_end = am_xLabel(v_c);
const v_enter = am_xIntegerLoop(v_c,$at(v_a,0),$at(v_a,1),$at(v_a,2),v_start,v_end);
const v_next = am_xLabel(v_c);
am_xMark(v_c,v_start);
am_xExpr(v_c,$at(v_a,0));
am_xBranch(v_c,v_end,false);
am_xLoopBody(v_c,$at(v_a,1),v_exitLabel,v_end,v_next);
am_xMark(v_c,v_next);
am_xBlock(v_c,$at(v_a,2),v_exitLabel);
am_xLoopAgain(v_c,v_enter,v_start);
am_xMark(v_c,v_end);
}
else {
if ((v_k==="scope")) {
am_xBlock(v_c,$at(v_a,0),v_exitLabel);
}
else {
if (((v_k==="break")||(v_k==="continue"))) {
am_xJump(v_c,"e9",am_xExit($get(v_c,"exits"),v_k));
}
else {
if ((v_k==="for")) {
am_xFor(v_c,v_item,v_exitLabel);
}
else {
if ((v_k==="set")) {
am_xSlot(v_c,"load",v_id);
am_xExpr(v_c,$at(v_a,1));
am_xString(v_c,"set",$at(v_a,0));
}
else {
if ((am_len(am_textPieces(v_item))>0)) {
const v_pieces = am_textPieces(v_item);
am_xArgs(v_c,v_pieces);
am_xBuild(v_c,v_id,am_len(v_pieces),true);
}
else {
if ((v_k==="return")) {
let v_i = 1;
while ((v_i<am_len(v_a))) {
am_xExpr(v_c,$at(v_a,v_i));
am_xSlotAt(v_c,"put_slot",$get($at(v_a,v_i),"ty"),v_i);
v_i = $int((v_i+1));
}
}
am_xExpr(v_c,$at(v_a,0));
if ((v_k==="return")) {
am_xJump(v_c,"e9",v_exitLabel);
}
else {
if ((v_k==="eval")) {
am_xOp(v_c,"drop");
}
else {
if ((((v_k==="assign")||(v_k==="let"))||(v_k==="const"))) {
am_xSlot(v_c,"store",v_id);
}
else {
am_fail($check($dynamic("+","x64 statement ",v_k),"String","fail.arg1"));
}
}
}
}
}
}
}
}
}
}
}
}

function am_xContracts(v_c,v_tests,v_label){
{
let v_i = 0;
while ((v_i<am_len(v_tests))) {
am_xExpr(v_c,$at(v_tests,v_i));
am_xString(v_c,"require",$dynamic("+",$dynamic("+",v_label," #"),am_text($int((v_i+1)))));
v_i = $int((v_i+1));
}
}
}

function am_xBody(v_c,v_body){
{
const v_end = am_xLabel(v_c);
am_xBlock(v_c,v_body,v_end);
am_xOp(v_c,"unit");
am_xMark(v_c,v_end);
}
}

function am_xAlgorithm(v_c,v_f){
{
am_xContracts(v_c,$get(v_f,"pre"),(am_shownName($get(v_f,"name"))+" failed requires"));
am_xBody(v_c,$get(v_f,"body"));
if ((am_len($get(v_f,"alternatives"))>0)) {
const v_done = am_xLabel(v_c);
let v_i = 0;
while ((v_i<am_len($get(v_f,"alternatives")))) {
const v_alt = $at($get(v_f,"alternatives"),v_i);
const v_next = am_xLabel(v_c);
am_xExpr(v_c,$get(v_alt,"guard"));
am_xBranch(v_c,v_next,false);
am_xOp(v_c,"dup");
am_xBody(v_c,$get(v_alt,"body"));
am_xOp(v_c,"same");
am_xString(v_c,"require",$dynamic("+",$dynamic("+",$dynamic("+",$get(v_f,"name"),"."),$get(v_alt,"name"))," disagrees with reference"));
am_xJump(v_c,"e9",v_done);
am_xMark(v_c,v_next);
v_i = $int((v_i+1));
}
am_xMark(v_c,v_done);
}
if ((am_len($get(v_f,"post"))>0)) {
am_xOp(v_c,"dup");
am_xSlot(v_c,"store","result");
am_xContracts(v_c,$get(v_f,"post"),(am_shownName($get(v_f,"name"))+" failed ensures"));
}
}
}

function am_xConstant(v_c,v_f){
{
if ((!am_typedList($get(v_f,"ty")))) {
return undefined;
}
const v_known = am_xLabel(v_c);
am_xMark(v_c,$dynamic("+","fn_",$get(v_f,"name")));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"55");
am_xString(v_c,"constant",$get(v_f,"name"));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"85c0");
am_xJump(v_c,"0f85",v_known);
am_xOp(v_c,"enter");
am_xExpr(v_c,$at($get($at($get(v_f,"body"),0),"args"),0));
am_xOp(v_c,"leave");
am_xString(v_c,"keep",$get(v_f,"name"));
am_xMark(v_c,v_known);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"5dc3");
}
}

function am_xRecord(v_c,v_f){
{
let v_layout = $get(v_f,"name");
let v_i = 0;
while ((v_i<am_len($get(v_f,"params")))) {
const v_field = $at($get(v_f,"params"),v_i);
v_layout = $dynamic("+",$dynamic("+",$dynamic("+",v_layout,"\t"),$get(v_field,"name"))," ");
if ($check($get(v_field,"writable"),"Bool","if")) {
v_layout = $dynamic("+",v_layout,$get(v_field,"ty"));
}
v_i = $int((v_i+1));
}
am_xMark(v_c,$dynamic("+","fn_",$get(v_f,"name")));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"55");
am_xString(v_c,"record",v_layout);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"5dc3");
}
}

function am_xFunction(v_c,v_f){
{
while ((am_len($get(v_c,"slots"))>0)) {
am_pop($check($get(v_c,"slots"),"List","pop.arg1"));
}
while ((am_len($get(v_c,"resumes"))>0)) {
am_pop($check($get(v_c,"resumes"),"List","pop.arg1"));
}
if (($get(v_f,"kind")==="constant")) {
am_xConstant(v_c,v_f);
return undefined;
}
if (($get(v_f,"kind")==="record")) {
am_xRecord(v_c,v_f);
return undefined;
}
const v_native = am_find($get(v_c,"natives"),$get(v_f,"name"));
const v_compiled = ((v_native!==false)&&(!$check($get(v_native,"inlineOnly"),"Bool","!")));
if (v_compiled) {
am_xNativeFunction(v_c,v_native);
}
am_xMark(v_c,$dynamic("+","fn_",$get(v_f,"name")));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"55");
if (v_compiled) {
am_xNativeEntry(v_c,v_native);
}
am_xOp(v_c,"enter");
let v_i = am_len($get(v_f,"params"));
while ((v_i>0)) {
v_i = $int((v_i-1));
if (v_i<0) $uint(v_i,"i");
am_xSlot(v_c,"store",$get($at($get(v_f,"params"),v_i),"name"));
}
am_xAlgorithm(v_c,v_f);
am_xOp(v_c,"leave");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"5dc3");
}
}

function am_xProgram(v_program,v_mode){
{
const v_c = am_XCode(am_list("AM64-1"),am_list(),$check($get(v_program,"functions"),"List","XCode.functions"),am_list(),am_nativeFunctions($get(v_program,"functions"),am_list()),am_list(),am_list(),0);
let v_i = 0;
if ((v_mode==="x64-test")) {
am_push((v_c).am_lines,"55");
let v_count = 0;
while ((v_i<am_len($get(v_program,"functions")))) {
const v_f = $at($get(v_program,"functions"),v_i);
if ((($get(v_f,"kind")==="test")&&(!am_contains($get(v_f,"name"),"$")))) {
am_xJump(v_c,"e8",$dynamic("+","fn_",$get(v_f,"name")));
am_xOp(v_c,"drop");
am_xString(v_c,"passed",$get(v_f,"name"));
v_count = $int((v_count+1));
}
v_i = $int((v_i+1));
}
if ((v_count===0)) {
am_fail("no test blocks");
}
am_push((v_c).am_lines,"5dc3");
}
else {
if (((((v_mode==="x64-check")||(v_mode==="x64-strict"))&&($get(v_program,"entry")===""))&&(am_len($get(v_program,"exports"))>0))) {
am_push((v_c).am_lines,"c3");
}
else {
if (($get(v_program,"entry")==="")) {
am_fail("expected a main() function without parameters");
}
am_push((v_c).am_lines,"55");
am_xJump(v_c,"e8",$dynamic("+","fn_",$get(v_program,"entry")));
if (($get(v_program,"entry")==="Main")) {
am_xOp(v_c,"print");
}
am_xOp(v_c,"drop");
am_push((v_c).am_lines,"5dc3");
}
}
v_i = 0;
while ((v_i<am_len($get(v_program,"functions")))) {
const v_f = $at($get(v_program,"functions"),v_i);
if ((($get(v_f,"kind")!=="test")||(v_mode==="x64-test"))) {
am_xFunction(v_c,v_f);
}
v_i = $int((v_i+1));
}
return am_join((v_c).am_lines,"\n");
}
}

function am_compile(v_path,v_source,v_mode){
{
const v_world = am_World(am_list(),am_list(),am_list(),am_list(),am_list(),am_list(),am_list(),v_path,false);
const v_checkedProgram = am_Program(am_list(),am_list(),"");
am_unit(v_world,v_path,v_source,"",am_list(),v_checkedProgram);
am_gather(v_world,v_checkedProgram);
const v_l = am_lowering(v_world,v_checkedProgram);
let v_library = "";
if ((v_mode==="library")) {
if ((am_len((v_checkedProgram).am_exports)===0)) {
am_fail("library needs an export declaration");
}
v_library = am_jsLibrary(v_l,v_checkedProgram);
}
const v_program = am_lowered(v_l,v_checkedProgram,(v_mode==="library"),((v_mode==="ir-strict")||(v_mode==="x64-strict")));
if (((v_mode==="ir")||(v_mode==="ir-strict"))) {
return am_encode(v_program);
}
if ((v_mode==="loops")) {
return am_loopReport(v_program);
}
if (am_contains(am_list("x64","x64-test","x64-check","x64-strict"),v_mode)) {
return am_xProgram(v_program,v_mode);
}
const v_pieces = am_list();
const v_tests = am_list();
let v_i = 0;
while ((v_i<am_len((v_program).am_functions))) {
const v_f = $at((v_program).am_functions,v_i);
if (($get(v_f,"kind")==="test")) {
if (((v_mode==="test")&&(!am_contains($get(v_f,"name"),"$")))) {
am_push(v_tests,(((("["+am_quote($check($get(v_f,"name"),"String","quote.arg1")))+",()=>")+am_jsBlock($get(v_f,"body")))+"]"));
}
}
else {
am_push(v_pieces,am_jsFunction(v_f,v_mode));
}
v_i = $int((v_i+1));
}
if ((v_mode==="test")) {
if ((am_len(v_tests)===0)) {
am_fail(("no test blocks in "+v_path));
}
am_push(v_pieces,(("$tests(["+am_join(v_tests,","))+"]);"));
}
else {
if ((v_mode==="tune")) {
if (((v_program).am_entry!=="main")) {
am_fail("tuning requires function main()");
}
am_push(v_pieces,"module.exports = {families:$families,prepare:$probe,start:am_main};");
}
else {
if ((v_mode==="library")) {
am_push(v_pieces,v_library);
}
else {
if ((v_mode==="probe")) {
am_push(v_pieces,"module.exports = {families:$families,prepare:$probe};");
}
else {
if (((v_program).am_entry==="")) {
am_fail((v_path+": expected a main() function without parameters"));
}
if ((v_mode==="trust")) {
am_push(v_pieces,"$trust = true;");
}
if (((v_program).am_entry==="main")) {
am_push(v_pieces,"$run(am_main);");
}
else {
am_push(v_pieces,"$run(() => am_print(am_Main()));");
}
}
}
}
}
return am_join(v_pieces,"\n");
}
}

function am_main(){
{
const v_path = am_arg($uint(0,"arg.arg1"));
if ((v_path==="")) {
am_fail("usage: amc <source.am>");
}
am_print(am_compile(v_path,am_read(v_path),am_arg($uint(1,"arg.arg1"))));
}
}

$run(am_main);
