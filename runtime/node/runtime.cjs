"use strict";
// Linked into each Node executable. All source-level names live under am_.
const $fs = require("node:fs");
function am_fail(message) { throw new Error(String(message)); }
function $run(main) {
    try { main(); }
    catch (error) {
        if (process.env.AMLANG_DEBUG) throw error;
        console.error(error.message);
        process.exitCode = 1;
    }
}
// console.log shows negative zero as -0, unlike text and the Linux target.
function am_print(value) { console.log(value === 0 ? 0 : value); }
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
function $check(x, ty, where) {
    if (ty.startsWith("List:")) return $snapshot(x, ty, where);
    switch (ty) {
        case "Any": return x;
        case "Number": if (typeof x === "number") return x; break;
        case "R": if (Number.isFinite(x)) return x; break;
        case "N": return $uint(x, where);
        case "Z": if (Number.isSafeInteger(x)) return x; break;
        case "String": if (typeof x === "string") return x; break;
        case "Bool": if (typeof x === "boolean") return x; break;
        case "List": case "Vec": case "NumBuffer": if (Array.isArray(x)) return x; break;
        case "Unit": if (x === undefined) return x; break;
        default: if ($Record.has(x) && x.$type === ty) return x;
    }
    const names = { N: "uint", Z: "int", R: "number", Number: "number", Bool: "boolean",
        String: "string", List: "Array", Unit: "void" };
    am_fail(where + " expected " + (Object.hasOwn(names, ty) ? names[ty] : ty));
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
function $unsafe() { am_fail("integer outside the safe range or invalid integer operation"); }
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
function $probe(types, row) {
    return $prepare(types, row.map((value, i) => {
        if (types[i] !== "IntBuffer" || !Array.isArray(value)) return value;
        const buffer = $sys.newInts();
        value.forEach((x, j) => $sys.appendInt(buffer, $check(x, "Z", "argument " + (i + 1) + "[" + j + "]")));
        return buffer;
    }));
}
// Expose public records as ordinary frozen JS data. Only this instance of
// the compiled library can unwrap its own record for a subsequent call.
const $publicRecords = new WeakMap();
function $external(fn, types, returnsRecord = false) {
    return (...args) => {
        const inputs = args.map(item => $publicRecords.get(item) ?? item);
        const result = fn(...$prepare(types, inputs));
        if (!returnsRecord) return $leave(result);
        if (returnsRecord === "result") return Object.freeze(result[0]
            ? {ok:true, value:$leave(result[1])} : {ok:false, error:$leave(result[1])});
        const view = Object.freeze(Object.fromEntries(Object.keys(result)
            .filter(key => key.startsWith("am_")).map(key => [key.slice(3), $leave(result[key])])));
        $publicRecords.set(view, result);
        return view;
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
    return JSON.stringify(args, (_, value) => $Handle.is(value) && value.$type === "IntBuffer" ? $store(value) : value);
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
