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
function $item(xs, i) {
    if (!Number.isInteger(i) || i < 0 || i >= xs.length)
        am_fail("index out of bounds: " + i);
    return xs[i];
}
function $word(xs, i) {
    if (!Number.isInteger(i) || i < 0 || i >= xs.length)
        am_fail("index out of bounds: " + i);
    return xs[i];
}
function $setWord(xs, i, value) {
    if (!Number.isInteger(i) || i < 0 || i >= xs.length) am_fail("index out of bounds: " + i);
    xs[i] = value;
}
function $uint(value, where) {
    if (!Number.isSafeInteger(value) || value < 0) am_fail(where + " expected uint");
    return value;
}
// A type tag alone does not establish the origin of a record or collection
// passed into a compiled library by JavaScript.
const $records = new WeakSet();
function $record(value) {
    $records.add(value);
    Object.freeze(value.$writable);
    return Object.keys(value.$writable).length ? Object.seal(value) : Object.freeze(value);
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
        case "List": if (Array.isArray(x)) return x; break;
        case "Unit": if (x === undefined) return x; break;
        default: if ($records.has(x) && x.$type === ty) return x;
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
    if (!Array.isArray(value) && !$records.has(value)) return;
    const seen = new Set(), pending = [value];
    while (pending.length) {
        const next = pending.pop();
        if (next === owner) am_fail("cyclic reference");
        if (seen.has(next)) continue;
        if (Array.isArray(next) && !$Typed.of(next)) {
            seen.add(next);
            for (const child of next) pending.push(child);
        } else if ($records.has(next)) {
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
function $int(value) {
    if (!Number.isSafeInteger(value)) am_fail("integer outside the safe range or invalid integer operation");
    return value;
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
    constructor(target, type) { super(target); this.#type = type; }
    static of(xs) { return xs !== null && typeof xs === "object" && #type in xs ? xs.#type : undefined; }
}
// Stamp, then freeze, an array this runtime built from checked elements.
function $typed(xs, ty) {
    new $Typed(xs, ty);
    return Object.freeze(xs);
}
const $sorted = new WeakMap();
function $snapshot(xs, ty, where = "array") {
    if ($Typed.of(xs) === ty) return xs;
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
        if (!returnsRecord) return result;
        if (returnsRecord === "result") return Object.freeze(result[0]
            ? {ok:true, value:result[1]} : {ok:false, error:result[1]});
        const view = Object.freeze(Object.fromEntries(Object.keys(result)
            .filter(key => key.startsWith("am_")).map(key => [key.slice(3), result[key]])));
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

// Opaque handles carry no user-accessible mutable fields. The storage is a
// private field that only this runtime can read. Only a typed immutable copy
// crosses into array operations and adaptive algorithms.
class $Handle {
    #storage;
    constructor(type, storage) {
        this.$type = type;
        this.$writable = {};
        this.#storage = storage;
    }
    static storage(handle) { return handle.#storage; }
    static is(value) { return value !== null && typeof value === "object" && #storage in value; }
}
const $handle = (type, storage) => $record(new $Handle(type, storage));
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
    strings: b => $strings($store(b)),
    newInts: () => $handle("IntBuffer", []),
    appendInt(b, v) { $store(b).push(v); },
    intAt: (b, i) => $word($store(b), i),
    setInt(b, i, v) { $setWord($store(b), i, v); },
    ints: b => $snapshot($store(b), "List:Z"),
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

function am_Token(v_raw,v_offset) {
return $record({$type:"Token",$writable:{},am_raw:v_raw,am_offset:v_offset});
}

function am_Expr(v_offset,v_kind,v_ty,v_value,v_args) {
return $record({$type:"Expr",$writable:{},am_offset:v_offset,am_kind:v_kind,am_ty:v_ty,am_value:v_value,am_args:v_args});
}

function am_Fn(v_path,v_offset,v_name,v_kind,v_params,v_ty,v_pre,v_post,v_body,v_alternatives,v_scan) {
return $record({$type:"Fn",$writable:{},am_path:v_path,am_offset:v_offset,am_name:v_name,am_kind:v_kind,am_params:v_params,am_ty:v_ty,am_pre:v_pre,am_post:v_post,am_body:v_body,am_alternatives:v_alternatives,am_scan:v_scan});
}

function am_Alternative(v_name,v_guard,v_body) {
return $record({$type:"Alternative",$writable:{},am_name:v_name,am_guard:v_guard,am_body:v_body});
}

function am_Program(v_functions,v_exports,v_entry) {
return $record({$type:"Program",$writable:{am_entry:"String"},am_functions:v_functions,am_exports:v_exports,am_entry:v_entry});
}

function am_Binding(v_name,v_ty,v_writable) {
return $record({$type:"Binding",$writable:{},am_name:v_name,am_ty:v_ty,am_writable:v_writable});
}

function am_Signature(v_name,v_params,v_ty,v_kind) {
return $record({$type:"Signature",$writable:{},am_name:v_name,am_params:v_params,am_ty:v_ty,am_kind:v_kind});
}

function am_Block(v_nodes,v_returns) {
return $record({$type:"Block",$writable:{},am_nodes:v_nodes,am_returns:v_returns});
}

function am_Module(v_name,v_exports,v_ready) {
return $record({$type:"Module",$writable:{am_ready:"Bool"},am_name:v_name,am_exports:v_exports,am_ready:v_ready});
}

function am_Link(v_name,v_target) {
return $record({$type:"Link",$writable:{},am_name:v_name,am_target:v_target});
}

function am_Parser(v_path,v_source,v_tokens,v_pos,v_defs,v_locals,v_checking,v_math,v_output,v_prefix,v_uses,v_pure,v_scratch) {
return $record({$type:"Parser",$writable:{am_pos:"N",am_locals:"List",am_checking:"Bool",am_math:"Bool",am_output:"String",am_prefix:"String",am_pure:"Bool",am_scratch:"List"},am_path:v_path,am_source:v_source,am_tokens:v_tokens,am_pos:v_pos,am_defs:v_defs,am_locals:v_locals,am_checking:v_checking,am_math:v_math,am_output:v_output,am_prefix:v_prefix,am_uses:v_uses,am_pure:v_pure,am_scratch:v_scratch});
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
return (($check(v_c,"String",">=")>="0")&&($check(v_c,"String","<=")<="9"));
}
}

function am_letter(v_c){
{
return (((($check(v_c,"String",">=")>="a")&&($check(v_c,"String","<=")<="z"))||(($check(v_c,"String",">=")>="A")&&($check(v_c,"String","<=")<="Z")))||(v_c==="_"));
}
}

function am_lex(v_path,v_src){
{
const v_tokens = am_list();
const v_pairs = am_list("+=","-=","*=","/=","%=","->",":=","==","!=","<=",">=","&&","||");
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
while (((v_i<v_n)&&am_digit($index(v_src,v_i)))) {
v_i = $int((v_i+1));
}
if (((v_c==="0")&&(v_i>$int((v_start+1))))) {
am_diagnostic(v_path,v_src,v_start,"leading zero");
}
if (((($int((v_i+1))<v_n)&&($index(v_src,v_i)==="."))&&am_digit($index(v_src,$int((v_i+1)))))) {
v_i = $int((v_i+1));
while (((v_i<v_n)&&am_digit($index(v_src,v_i)))) {
v_i = $int((v_i+1));
}
}
}
else {
if ((v_c==="\"")) {
while (((v_i<v_n)&&($index(v_src,v_i)!=="\""))) {
if (($index(v_src,v_i)==="\\")) {
v_i = $int((v_i+1));
if (((v_i===v_n)||(!am_contains("\"\\nrt",$index(v_src,v_i))))) {
am_diagnostic(v_path,v_src,$int((v_i-1)),"unsupported escape");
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
if (((v_pair===">=")&&((((am_len(v_tokens)>=3)&&($get($at(v_tokens,$int((am_len(v_tokens)-3))),"raw")==="Array"))&&($get($at(v_tokens,$int((am_len(v_tokens)-2))),"raw")==="<"))||((am_len(v_tokens)>0)&&($get($at(v_tokens,$int((am_len(v_tokens)-1))),"raw")===">"))))) {
am_push(v_tokens,am_Token(">",$uint(v_start,"Token.offset")));
v_emit = false;
}
else {
if (am_contains(v_pairs,v_pair)) {
v_i = $int((v_i+1));
}
else {
if ((!am_contains("@(){}[],;.:+-*/%^!=<>",v_c))) {
am_diagnostic(v_path,v_src,v_start,("unexpected character "+v_c));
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
return $uint($get($at($get(v_p,"tokens"),$check($get(v_p,"pos"),"Number","index")),"offset"),"return");
}
}

function am_previous(v_p){
{
return $uint($get($at($get(v_p,"tokens"),$check($dynamic("-",$check($get(v_p,"pos"),"Number","-"),1),"Number","index")),"offset"),"return");
}
}

function am_error(v_p,v_message){
{
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),$get($at($get(v_p,"tokens"),$check($get(v_p,"pos"),"Number","index")),"offset"),v_message);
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

function am_name(v_p){
{
const v_word = am_peek(v_p);
const v_reserved = am_list("function","record","const","let","of","return","if","else","while","for","true","false","requires","ensures","mod","in");
if ((((v_word==="")||(!am_letter($index(v_word,0))))||am_contains(v_reserved,v_word))) {
am_error(v_p,"expected an identifier");
}
return am_take(v_p);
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
am_push($check(v_defs,"List","push.arg1"),am_Signature($check(v_id,"String","Signature.name"),v_params,$check(v_ty,"String","Signature.ty"),"builtin"));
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
am_builtin(v_defs,"sys.strings",am_list("StringBuffer"),"List:String");
am_builtin(v_defs,"sys.newInts",am_list(),"IntBuffer");
am_builtin(v_defs,"sys.appendInt",am_list("IntBuffer","Z"),"Unit");
am_builtin(v_defs,"sys.intAt",am_list("IntBuffer","N"),"Z");
am_builtin(v_defs,"sys.setInt",am_list("IntBuffer","N","Z"),"Unit");
am_builtin(v_defs,"sys.ints",am_list("IntBuffer"),"List:Z");
am_builtin(v_defs,"sys.chunks",am_list("List:Z","N"),"List:List:Z");
}
}

function am_find(v_items,v_id){
{
let v_i = am_len(v_items);
while ((v_i>0)) {
v_i = $uint($int((v_i-1)),"i");
if (($get($at(v_items,v_i),"name")===v_id)) {
return $at(v_items,v_i);
}
}
return false;
}
}

function am_numeric(v_ty){
{
return am_contains(am_list("N","Z","R","Number"),v_ty);
}
}

function am_typedList(v_ty){
{
return (am_slice(v_ty,0,5)==="List:");
}
}

function am_element(v_ty){
{
if ((v_ty==="String")) {
return "String";
}
if (am_typedList(v_ty)) {
return $check(am_slice(v_ty,5,am_len(v_ty)),"String","return");
}
return "Any";
}
}

function am_collection(v_ty){
{
return am_contains(am_list("StringMap","StringSet","StringBuffer","IntBuffer"),v_ty);
}
}

function am_primitive(v_ty){
{
return ((((am_fallible(v_ty)||am_typedList(v_ty))||am_numeric(v_ty))||am_collection(v_ty))||am_contains(am_list("String","Bool","List","Any","Unit"),v_ty));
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
if ((v_ty==="number")) {
return "R";
}
if ((v_ty==="string")) {
return "String";
}
if ((v_ty==="boolean")) {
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
return $check(v_ty,"String","return");
}
}

function am_annotation(v_p,v_marker){
{
if ((!am_eat(v_p,v_marker))) {
return "Any";
}
let v_ty = am_name(v_p);
if (am_eat(v_p,".")) {
v_ty = ((v_ty+".")+am_name(v_p));
}
v_ty = am_canonical(v_ty);
if (((v_ty==="List")&&am_eat(v_p,"<"))) {
return ("List:"+am_arrayItem(v_p));
}
if ((!am_primitive(v_ty))) {
const v_def = am_find($get(v_p,"defs"),v_ty);
if (((v_def!==false)&&($get(v_def,"kind")==="struct"))) {
return $check($get(v_def,"ty"),"String","return");
}
if ($check($get(v_p,"checking"),"Bool","if")) {
am_error(v_p,("unknown type "+v_ty));
}
}
return v_ty;
}
}

function am_arrayItem(v_p){
{
let v_item = am_canonical(am_name(v_p));
if (((v_item==="List")&&am_eat(v_p,"<"))) {
v_item = ("List:"+am_arrayItem(v_p));
}
else {
if ((!am_contains(am_list("Z","N","R","Bool","String"),v_item))) {
am_error(v_p,"expected a scalar or typed array element type");
}
}
am_expect(v_p,">");
return v_item;
}
}

function am_runtimeType(v_p,v_ty){
{
if ((am_primitive(v_ty)||am_contains(v_ty,"$"))) {
return $check(v_ty,"String","return");
}
return $check($dynamic("+",$get(v_p,"prefix"),v_ty),"String","return");
}
}

function am_checked(v_p,v_value,v_target,v_where){
{
if (((v_target==="Any")||($get(v_value,"ty")===v_target))) {
return $check(v_value,"Expr","return");
}
if (((v_target==="List")&&am_typedList($get(v_value,"ty")))) {
return $check(v_value,"Expr","return");
}
if ((am_typedList(v_target)&&($get(v_value,"kind")==="array"))) {
const v_items = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_value,"args")))) {
am_push(v_items,am_checked(v_p,$at($get(v_value,"args"),v_i),am_element(v_target),$dynamic("+",v_where," element")));
v_i = $int((v_i+1));
}
return am_Expr($uint($get(v_value,"offset"),"Expr.offset"),"array",$check(v_target,"String","Expr.ty"),"",v_items);
}
if (((($check($get(v_p,"checking"),"Bool","&&")&&($get(v_value,"ty")!=="Any"))&&(!(am_typedList(v_target)&&($get(v_value,"ty")==="List"))))&&(!(am_numeric($get(v_value,"ty"))&&am_numeric(v_target))))) {
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),$get(v_value,"offset"),$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_where," expected "),am_typeName(v_target)),", got "),am_typeName($get(v_value,"ty"))));
}
return am_Expr($uint($get(v_value,"offset"),"Expr.offset"),"check",$check(v_target,"String","Expr.ty"),$check(v_where,"String","Expr.value"),am_list(v_value,am_runtimeType(v_p,v_target)));
}
}

function am_bind(v_p,v_id,v_ty,v_writable){
{
if ((am_find($get(v_p,"locals"),v_id)!==false)) {
am_error(v_p,$dynamic("+","duplicate binding ",v_id));
}
am_push($check($get(v_p,"locals"),"List","push.arg1"),am_Binding($check(v_id,"String","Binding.name"),$check(v_ty,"String","Binding.ty"),$check(v_writable,"Bool","Binding.writable")));
}
}

function am_lookup(v_p,v_id){
{
const v_local = am_find($get(v_p,"locals"),v_id);
if ((v_local===false)) {
am_error(v_p,$dynamic("+","unknown binding ",v_id));
}
return v_local;
}
}

function am_integer(v_ty){
{
return ((v_ty==="Z")||(v_ty==="N"));
}
}

function am_binary(v_p,v_left,v_op,v_right){
{
if ((((v_op==="=")||(v_op==="=="))||(v_op==="!="))) {
let v_compared = "==";
if ((v_op==="!=")) {
v_compared = "!=";
}
return am_Expr($uint($get(v_left,"offset"),"Expr.offset"),"binary","Bool",v_compared,am_list(v_left,v_right));
}
if (((v_op==="&&")||(v_op==="||"))) {
return am_Expr($uint($get(v_left,"offset"),"Expr.offset"),"binary","Bool",$check(v_op,"String","Expr.value"),am_list(am_checked(v_p,v_left,"Bool",v_op),am_checked(v_p,v_right,"Bool",v_op)));
}
if (((v_op==="+")&&(($get(v_left,"ty")==="Any")||($get(v_right,"ty")==="Any")))) {
return am_Expr($uint($get(v_left,"offset"),"Expr.offset"),"binary","Any",$check(v_op,"String","Expr.value"),am_list(v_left,v_right));
}
let v_operator = v_op;
if ((v_op==="mod")) {
v_operator = "%";
}
let v_ty = "Number";
const v_comparison = (am_precedence(v_op,false)===4);
if ((((v_op==="+")||v_comparison)&&(($get(v_left,"ty")==="String")||($get(v_right,"ty")==="String")))) {
v_ty = "String";
}
const v_a = am_checked(v_p,v_left,v_ty,v_op);
const v_b = am_checked(v_p,v_right,v_ty,v_op);
if (v_comparison) {
v_ty = "Bool";
}
if (((((am_integer($get(v_left,"ty"))&&am_integer($get(v_right,"ty")))&&(!v_comparison))&&(v_op!=="/"))&&(v_op!=="^"))) {
return am_Expr($uint($get(v_left,"offset"),"Expr.offset"),"binary","Z",$check(v_operator,"String","Expr.value"),am_list(v_left,v_right));
}
if (((v_ty==="Number")&&(($get(v_left,"ty")==="Any")||($get(v_right,"ty")==="Any")))) {
return am_Expr($uint($get(v_left,"offset"),"Expr.offset"),"binary","Any",$check(v_operator,"String","Expr.value"),am_list(v_a,v_b));
}
return am_Expr($uint($get(v_left,"offset"),"Expr.offset"),"binary",v_ty,$check(v_operator,"String","Expr.value"),am_list(v_a,v_b));
}
}

function am_fieldType(v_p,v_ty,v_key,v_writing){
{
if (((!$check($get(v_p,"checking"),"Bool","!"))||(v_ty==="Any"))) {
return "Any";
}
const v_def = am_find($get(v_p,"defs"),v_ty);
if (((v_def===false)||($get(v_def,"kind")!=="struct"))) {
am_error(v_p,$dynamic("+",v_ty," has no fields"));
}
const v_field = am_find($get(v_def,"params"),v_key);
if ((v_field===false)) {
am_error(v_p,$dynamic("+",$dynamic("+",$dynamic("+","unknown field ",v_ty),"."),v_key));
}
if (($check(v_writing,"Bool","&&")&&(!$check($get(v_field,"writable"),"Bool","!")))) {
am_error(v_p,$dynamic("+",$dynamic("+",$dynamic("+","read-only field ",v_ty),"."),v_key));
}
return $check($get(v_field,"ty"),"String","return");
}
}

function am_precedence(v_op,v_math){
{
if ((v_op==="||")) {
return $check(1,"R","return");
}
if ((v_op==="&&")) {
return $check(2,"R","return");
}
if ((((v_op==="==")||(v_op==="!="))||($check(v_math,"Bool","&&")&&(v_op==="=")))) {
return $check(3,"R","return");
}
if (am_contains(am_list("<",">","<=",">="),v_op)) {
return $check(4,"R","return");
}
if (((v_op==="+")||(v_op==="-"))) {
return $check(5,"R","return");
}
if (((((v_op==="*")||(v_op==="/"))||(v_op==="%"))||(v_op==="mod"))) {
return $check(6,"R","return");
}
if ((v_op==="^")) {
return $check(8,"R","return");
}
return $check(0,"R","return");
}
}

function am_expression(v_p,v_minimum){
{
let v_left = am_atom(v_p);
while ((am_precedence(am_peek(v_p),$get(v_p,"math"))>=$check(v_minimum,"Number",">="))) {
const v_op = am_take(v_p);
let v_next = (am_precedence(v_op,$get(v_p,"math"))+1);
if ((v_op==="^")) {
v_next = (v_next-1);
}
const v_right = am_expression(v_p,v_next);
v_left = am_binary(v_p,v_left,v_op,v_right);
}
return v_left;
}
}

function am_pureCall(v_target){
{
return am_contains(am_list("len","lowerBound","isSorted","half","min","max","abs","floor","sqrt","std$Arrays$ints","std$Arrays$filled","std$Arrays$appendInt","std$Arrays$toInts","std$Arrays$chunks"),v_target);
}
}

function am_scratch(v_p,v_e){
{
return (($get(v_e,"kind")==="var")&&am_contains($get(v_p,"scratch"),am_find($get(v_p,"locals"),$get(v_e,"value"))));
}
}

function am_call(v_p,v_id){
{
return am_resolvedCall(v_p,v_id,false);
}
}

function am_resolvedCall(v_p,v_id,v_handled){
{
const v_start = am_previous(v_p);
const v_def = am_find($get(v_p,"defs"),v_id);
if (($check($get(v_p,"checking"),"Bool","&&")&&(v_def===false))) {
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_start,$dynamic("+","unknown function ",v_id));
}
if (((v_def!==false)&&($get(v_def,"kind")==="test"))) {
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_start,"test blocks are not callable");
}
const v_imported = am_find($get(v_p,"uses"),v_id);
let v_target = v_id;
if ((v_imported!==false)) {
v_target = $get(v_imported,"target");
}
else {
if (((v_def!==false)&&($get(v_def,"kind")!=="builtin"))) {
v_target = $dynamic("+",$get(v_p,"prefix"),v_id);
}
}
if (((($check($get(v_p,"pure"),"Bool","&&")&&$check($get(v_p,"checking"),"Bool","&&"))&&(!am_pureCall(v_target)))&&(!((v_def!==false)&&($get(v_def,"kind")==="algorithm"))))) {
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_start,$dynamic("+","algorithm or contract cannot call ",v_id));
}
const v_args = am_list();
am_expect(v_p,"(");
if ((!am_eat(v_p,")"))) {
let v_more = true;
while (v_more) {
const v_value = am_expression(v_p,1);
if (((v_def!==false)&&(am_len(v_args)<am_len($get(v_def,"params"))))) {
const v_param = $at($get(v_def,"params"),am_len(v_args));
am_push(v_args,am_checked(v_p,v_value,$get(v_param,"ty"),$dynamic("+",$dynamic("+",v_id,"."),$get(v_param,"name"))));
}
else {
am_push(v_args,v_value);
}
v_more = am_eat(v_p,",");
}
am_expect(v_p,")");
}
let v_ty = "Any";
if ((v_def!==false)) {
if (((v_id!=="list")&&(am_len(v_args)!==am_len($get(v_def,"params"))))) {
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_start,$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_id," expects "),am_text(am_len($get(v_def,"params"))))," arguments, got "),am_text(am_len(v_args))));
}
v_ty = $check($get(v_def,"ty"),"String","ty");
if (((!$check(v_handled,"Bool","!"))&&am_fallible(v_ty))) {
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_start,$dynamic("+",$dynamic("+","handle ",v_id)," with match or return its Result"));
}
}
if (((v_id==="push")||(v_id==="pop"))) {
if (((am_len(v_args)>0)&&am_typedList($get($at(v_args,0),"ty")))) {
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_start,"cannot mutate a typed array");
}
}
if (((($check($get(v_p,"pure"),"Bool","&&")&&(v_target==="std$Arrays$appendInt"))&&(am_len(v_args)>0))&&(!am_scratch(v_p,$at(v_args,0))))) {
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_start,"an algorithm can only append to a scratch buffer it allocated");
}
if ((v_imported!==false)) {
return am_Expr(v_start,"call",v_ty,$check($get(v_imported,"target"),"String","Expr.value"),v_args);
}
if (((v_def!==false)&&($get(v_def,"kind")==="builtin"))) {
if (((v_id==="slice")&&(($get($at(v_args,0),"ty")==="String")||am_typedList($get($at(v_args,0),"ty"))))) {
v_ty = $check($get($at(v_args,0),"ty"),"String","ty");
}
if ((am_slice(v_id,0,4)==="sys.")) {
return am_Expr(v_start,"host",v_ty,$check(am_slice(v_id,4,am_len(v_id)),"String","Expr.value"),v_args);
}
return am_Expr(v_start,"call",v_ty,$check(v_id,"String","Expr.value"),v_args);
}
return am_Expr(v_start,"call",v_ty,$check($dynamic("+",$get(v_p,"prefix"),v_id),"String","Expr.value"),v_args);
}
}

function am_bracket(v_p){
{
const v_start = am_previous(v_p);
if (am_eat(v_p,"]")) {
return am_Expr(v_start,"array","List","",am_list());
}
const v_first = am_expression(v_p,1);
if ((!am_eat(v_p,"->"))) {
const v_items = am_list(v_first);
while (am_eat(v_p,",")) {
am_push(v_items,am_expression(v_p,1));
}
am_expect(v_p,"]");
return am_Expr(v_start,"array","List","",v_items);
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
return am_Expr(v_start,"cases","Any","",v_cases);
}
}

function am_primary(v_p){
{
const v_start = am_position(v_p);
const v_token = am_peek(v_p);
if ((v_token==="")) {
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_start,"expected an expression");
}
if (am_eat(v_p,"(")) {
const v_value = am_expression(v_p,1);
am_expect(v_p,")");
return v_value;
}
if (am_eat(v_p,"[")) {
return am_bracket(v_p);
}
if (am_eat(v_p,"!")) {
return am_Expr(v_start,"unary","Bool","!",am_list(am_checked(v_p,am_expression(v_p,7),"Bool","!")));
}
if (am_eat(v_p,"-")) {
const v_operand = am_expression(v_p,7);
if (am_integer((v_operand).am_ty)) {
return am_Expr(v_start,"unary","Z","-",am_list(v_operand));
}
return am_Expr(v_start,"unary","Number","-",am_list(am_checked(v_p,v_operand,"Number","-")));
}
if (am_digit($index(v_token,0))) {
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
return am_call(v_p,am_name(v_p));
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
const v_id = am_name(v_p);
if ((am_peek(v_p)==="(")) {
return am_call(v_p,v_id);
}
if ((((am_peek(v_p)===".")&&($check($dynamic("+",$get(v_p,"pos"),2),"Number","<")<am_len($get(v_p,"tokens"))))&&($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),2),"Number","index")),"raw")==="("))) {
am_take(v_p);
return am_call(v_p,((v_id+".")+am_name(v_p)));
}
const v_local = am_find($get(v_p,"locals"),v_id);
if ((v_local!==false)) {
return am_Expr(v_start,"var",$check($get(v_local,"ty"),"String","Expr.ty"),v_id,am_list());
}
if (am_contains(am_list("pi","inf","NaN"),v_id)) {
return am_Expr(v_start,"constant","Number",v_id,am_list());
}
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_start,("unknown binding "+v_id));
return am_Expr(v_start,"empty","Unit","",am_list());
}
}

function am_atom(v_p){
{
let v_value = am_primary(v_p);
while (((am_peek(v_p)===".")||(am_peek(v_p)==="["))) {
if (am_eat(v_p,".")) {
const v_key = am_name(v_p);
const v_ty = am_fieldType(v_p,(v_value).am_ty,v_key,false);
v_value = am_Expr((v_value).am_offset,"field",v_ty,v_key,am_list(v_value));
}
else {
am_expect(v_p,"[");
const v_offset = am_expression(v_p,1);
am_expect(v_p,"]");
if (((v_value).am_ty==="IntBuffer")) {
const v_index = am_checked(v_p,v_offset,"N","buffer index");
v_value = am_Expr((v_value).am_offset,"host","Z","intAt",am_list(v_value,v_index));
}
else {
const v_index = am_checked(v_p,v_offset,"Number","index");
if ((($check($get(v_p,"checking"),"Bool","&&")&&(!am_typedList((v_value).am_ty)))&&(!am_contains(am_list("String","List","Any"),(v_value).am_ty)))) {
am_error(v_p,("cannot index "+(v_value).am_ty));
}
v_value = am_Expr((v_value).am_offset,"at",am_element((v_value).am_ty),"",am_list(v_value,v_index));
}
}
}
return v_value;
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
while (($at(v_ty,v_i)!=="|")) {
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
const v_ty = am_canonical(am_name(v_p));
if (((v_ty==="List")&&am_eat(v_p,"<"))) {
return ("List:"+am_arrayItem(v_p));
}
if ((!am_contains(am_list("Z","N","R","String","Bool"),v_ty))) {
am_error(v_p,"Result payload must be a scalar or typed array");
}
return v_ty;
}
}

function am_functionOutput(v_p,v_marker){
{
if (((((am_peek(v_p)!==v_marker)||($check($dynamic("+",$get(v_p,"pos"),2),"Number",">=")>=am_len($get(v_p,"tokens"))))||($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),1),"Number","index")),"raw")!=="Result"))||($get($at($get(v_p,"tokens"),$check($dynamic("+",$get(v_p,"pos"),2),"Number","index")),"raw")!=="<"))) {
return am_annotation(v_p,v_marker);
}
am_expect(v_p,v_marker);
am_expect(v_p,"Result");
am_expect(v_p,"<");
const v_success = am_payloadAnnotation(v_p);
am_expect(v_p,",");
const v_failure = am_payloadAnnotation(v_p);
am_expect(v_p,">");
return ((("Result|"+v_success)+"|")+v_failure);
}
}

function am_handledCall(v_p){
{
let v_id = am_name(v_p);
if (am_eat(v_p,".")) {
v_id = ((v_id+".")+am_name(v_p));
}
const v_value = am_resolvedCall(v_p,v_id,true);
if (($check($get(v_p,"checking"),"Bool","&&")&&(!am_fallible((v_value).am_ty)))) {
am_error(v_p,"expected a Result call");
}
return v_value;
}
}

function am_resultReturn(v_p){
{
const v_start = am_position(v_p);
if (((am_peek(v_p)!=="Ok")&&(am_peek(v_p)!=="Err"))) {
const v_next = am_handledCall(v_p);
if (($check($get(v_p,"checking"),"Bool","&&")&&((v_next).am_ty!==$get(v_p,"output")))) {
am_error(v_p,"forwarded Result types must agree");
}
return v_next;
}
const v_tag = am_take(v_p);
am_expect(v_p,"(");
const v_value = am_checked(v_p,am_expression(v_p,1),am_payloadType($get(v_p,"output"),(v_tag==="Ok")),v_tag);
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
const v_at = am_Expr($uint($get(v_pair,"offset"),"Expr.offset"),"literal","Z",$check(v_index,"String","Expr.value"),am_list());
return am_Expr($uint($get(v_pair,"offset"),"Expr.offset"),"at",$check(v_ty,"String","Expr.ty"),"",am_list(v_pair,v_at));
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

function am_matchResult(v_p,v_start){
{
am_expect(v_p,"(");
const v_value = am_handledCall(v_p);
am_expect(v_p,")");
am_expect(v_p,"{");
const v_key = ("$result"+am_text(v_start));
const v_pair = am_Expr($uint(v_start,"Expr.offset"),"var",(v_value).am_ty,v_key,am_list());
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
const v_save = am_Expr($uint(v_start,"Expr.offset"),"const",(v_value).am_ty,v_key,am_list(v_value));
const v_branchNode = am_Expr($uint(v_start,"Expr.offset"),"if","Unit","",am_list(am_resultSlot(v_pair,"0","Bool"),v_yes,v_no));
return am_Block(am_list(v_save,v_branchNode),((v_a).am_returns&&(v_b).am_returns));
}
}

function am_single(v_start,v_kind,v_ty,v_key,v_args,v_returns){
{
return am_Block(am_list(am_Expr($uint(v_start,"Expr.offset"),$check(v_kind,"String","Expr.kind"),$check(v_ty,"String","Expr.ty"),$check(v_key,"String","Expr.value"),$check(v_args,"List","Expr.args"))),$check(v_returns,"Bool","Block.returns"));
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
const v_def = am_find($get(v_p,"defs"),$get($at($get(v_e,"args"),0),"ty"));
if (((v_def===false)||($get(v_def,"kind")!=="struct"))) {
return false;
}
const v_field = am_find($get(v_def,"params"),$get(v_e,"value"));
return ((v_field!==false)&&(!$check($get(v_field,"writable"),"Bool","!")));
}
}

function am_bufferWrite(v_p,v_start,v_target){
{
if (($check($get(v_p,"pure"),"Bool","&&")&&(!((($get(v_target,"kind")==="host")&&($get(v_target,"value")==="intAt"))&&am_scratch(v_p,$at($get(v_target,"args"),0)))))) {
am_error(v_p,"an algorithm can only write to a scratch buffer it allocated");
}
const v_op = am_take(v_p);
const v_value = am_expression(v_p,1);
am_expect(v_p,";");
if ((!$check($get(v_p,"checking"),"Bool","!"))) {
return am_single(v_start,"eval",(v_value).am_ty,"",am_list(v_value),false);
}
if (((($get(v_target,"kind")!=="host")||($get(v_target,"value")!=="intAt"))||(!am_bufferOwner(v_p,$at($get(v_target,"args"),0))))) {
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_start,"indexed assignment requires an IntBuffer variable or read-only field of one (typed arrays are immutable)");
}
const v_buffer = $at($get(v_target,"args"),0);
const v_index = $at($get(v_target,"args"),1);
let v_slot = v_index;
let v_rhs = v_value;
if ((v_op!=="=")) {
v_slot = am_Expr($uint(v_start,"Expr.offset"),"var","N","$index",am_list());
const v_old = am_Expr($uint(v_start,"Expr.offset"),"host","Z","intAt",am_list(v_buffer,v_slot));
v_rhs = am_binary(v_p,v_old,$index(v_op,0),v_value);
}
let v_write = am_Expr($uint(v_start,"Expr.offset"),"host","Unit","setInt",am_list(v_buffer,v_slot,am_checked(v_p,v_rhs,"Z","buffer element")));
if ((v_op!=="=")) {
v_write = am_Expr($uint(v_start,"Expr.offset"),"letIn","Unit","$index",am_list(v_index,v_write));
}
return am_single(v_start,"eval","Unit","",am_list(v_write),false);
}
}

function am_statement(v_p){
{
const v_start = am_position(v_p);
if (am_eat(v_p,"match")) {
return am_matchResult(v_p,v_start);
}
if (am_eat(v_p,"if")) {
return am_branch(v_p);
}
if (am_eat(v_p,"for")) {
am_expect(v_p,"(");
am_expect(v_p,"const");
const v_id = am_name(v_p);
am_expect(v_p,"of");
const v_items = am_expression(v_p,1);
am_expect(v_p,")");
if ((($check($get(v_p,"checking"),"Bool","&&")&&(!am_typedList((v_items).am_ty)))&&(!am_contains(am_list("String","List","Any"),(v_items).am_ty)))) {
am_error(v_p,"expected List or String in for loop");
}
const v_ty = am_element((v_items).am_ty);
am_bind(v_p,v_id,v_ty,false);
const v_body = am_block(v_p);
am_pop($check($get(v_p,"locals"),"List","pop.arg1"));
return am_single(v_start,"for",v_ty,v_id,am_list(v_items,(v_body).am_nodes),false);
}
if (am_eat(v_p,"while")) {
const v_test = am_checked(v_p,am_expression(v_p,1),"Bool","while");
return am_single(v_start,"while","Unit","",am_list(v_test,(am_block(v_p)).am_nodes),false);
}
if (am_eat(v_p,"return")) {
let v_value = am_Expr(v_start,"empty","Unit","",am_list());
if (am_fallible($get(v_p,"output"))) {
v_value = am_resultReturn(v_p);
}
else {
if ((am_peek(v_p)!==";")) {
v_value = am_expression(v_p,1);
}
}
const v_result = am_checked(v_p,v_value,$get(v_p,"output"),"return");
am_expect(v_p,";");
return am_single(v_start,"return",$get(v_p,"output"),"",am_list(v_result),true);
}
if (((am_peek(v_p)==="const")||(am_peek(v_p)==="let"))) {
const v_writable = (am_take(v_p)==="let");
const v_id = am_name(v_p);
let v_ty = am_annotation(v_p,":");
am_expect(v_p,"=");
const v_value = am_expression(v_p,1);
if ((v_ty==="Any")) {
v_ty = (v_value).am_ty;
}
const v_code = am_checked(v_p,v_value,v_ty,v_id);
am_expect(v_p,";");
am_bind(v_p,v_id,v_ty,v_writable);
if (((($check($get(v_p,"pure"),"Bool","&&")&&(!v_writable))&&((v_value).am_kind==="call"))&&(((v_value).am_value==="std$Arrays$ints")||((v_value).am_value==="std$Arrays$filled")))) {
am_push($check($get(v_p,"scratch"),"List","push.arg1"),am_lookup(v_p,v_id));
}
let v_keyword = "const";
if (v_writable) {
v_keyword = "let";
}
return am_single(v_start,v_keyword,v_ty,v_id,am_list(v_code),false);
}
const v_i = $get(v_p,"pos");
const v_assignment = am_list("=","+=","-=","*=","/=","%=");
if (am_contains(v_assignment,$get($at($get(v_p,"tokens"),$check($dynamic("+",v_i,1),"Number","index")),"raw"))) {
const v_id = am_name(v_p);
const v_local = am_lookup(v_p,v_id);
if ((!$check($get(v_local,"writable"),"Bool","!"))) {
am_diagnostic($get(v_p,"path"),$get(v_p,"source"),v_start,(("immutable binding "+v_id)+" (use let)"));
}
const v_op = am_take(v_p);
let v_rhs = am_expression(v_p,1);
if ((v_op!=="=")) {
v_rhs = am_binary(v_p,am_Expr(v_start,"var",$check($get(v_local,"ty"),"String","Expr.ty"),v_id,am_list()),$index(v_op,0),v_rhs);
}
const v_code = am_checked(v_p,v_rhs,$get(v_local,"ty"),v_id);
am_expect(v_p,";");
return am_single(v_start,"assign",$get(v_local,"ty"),v_id,am_list(v_code),false);
}
if (((($check($dynamic("+",v_i,3),"Number","<")<am_len($get(v_p,"tokens")))&&($get($at($get(v_p,"tokens"),$check($dynamic("+",v_i,1),"Number","index")),"raw")==="."))&&am_contains(v_assignment,$get($at($get(v_p,"tokens"),$check($dynamic("+",v_i,3),"Number","index")),"raw")))) {
if ($check($get(v_p,"pure"),"Bool","if")) {
am_error(v_p,"algorithm cannot mutate a field");
}
const v_id = am_name(v_p);
const v_local = am_lookup(v_p,v_id);
am_expect(v_p,".");
const v_key = am_name(v_p);
const v_ty = am_fieldType(v_p,$get(v_local,"ty"),v_key,true);
const v_op = am_take(v_p);
let v_rhs = am_expression(v_p,1);
if ((v_op!=="=")) {
const v_owner = am_Expr(v_start,"var",$check($get(v_local,"ty"),"String","Expr.ty"),v_id,am_list());
v_rhs = am_binary(v_p,am_Expr(v_start,"field",v_ty,v_key,am_list(v_owner)),$index(v_op,0),v_rhs);
}
const v_code = am_checked(v_p,v_rhs,v_ty,v_key);
am_expect(v_p,";");
return am_single(v_start,"set",v_ty,v_id,am_list(v_key,v_code),false);
}
const v_value = am_expression(v_p,1);
if ((($get($at($get(v_p,"tokens"),$check($dynamic("-",$check($get(v_p,"pos"),"Number","-"),1),"Number","index")),"raw")==="]")&&am_contains(v_assignment,am_peek(v_p)))) {
return am_bufferWrite(v_p,v_start,v_value);
}
am_expect(v_p,";");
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
if ((am_primitive(am_canonical($get(v_sig,"name")))||(am_find($get(v_p,"defs"),$get(v_sig,"name"))!==false))) {
am_error(v_p,$dynamic("+","duplicate or reserved definition ",$get(v_sig,"name")));
}
am_push($check($get(v_p,"defs"),"List","push.arg1"),v_sig);
}
}
}

function am_recordDef(v_p){
{
const v_start = am_position(v_p);
const v_id = am_name(v_p);
am_expect(v_p,"(");
const v_fields = am_parameters(v_p,true);
am_expect(v_p,";");
am_declare(v_p,am_Signature(v_id,v_fields,v_id,"struct"));
return am_Fn($check($get(v_p,"path"),"String","Fn.path"),v_start,$check($dynamic("+",$get(v_p,"prefix"),v_id),"String","Fn.name"),"record",v_fields,v_id,am_list(),am_list(),am_list(),am_list(),"");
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

function am_comparable(v_ty){
{
if (am_typedList(v_ty)) {
return am_comparable(am_element(v_ty));
}
return am_contains(am_list("Z","N","Bool"),v_ty);
}
}

function am_functionDef(v_p){
{
const v_start = am_position(v_p);
if (am_eat(v_p,"test")) {
const v_testName = am_name(v_p);
am_declare(v_p,am_Signature(v_testName,am_list(),"Unit","test"));
$set(v_p,"output","Unit");
$set(v_p,"math",false);
return am_Fn($check($get(v_p,"path"),"String","Fn.path"),v_start,$check($dynamic("+",$get(v_p,"prefix"),v_testName),"String","Fn.name"),"test",am_list(),"Unit",am_list(),am_list(),(am_block(v_p)).am_nodes,am_list(),"");
}
const v_math = am_eat(v_p,"@");
const v_adaptive = ((!v_math)&&am_eat(v_p,"algorithm"));
if (((!v_math)&&(!v_adaptive))) {
am_expect(v_p,"function");
}
const v_id = am_name(v_p);
am_expect(v_p,"(");
const v_params = am_parameters(v_p,false);
let v_marker = ":";
if (v_math) {
v_marker = "->";
}
const v_ty = am_functionOutput(v_p,v_marker);
if ((am_fallible(v_ty)&&(((v_math||v_adaptive)||(v_id==="main"))||(v_id==="Main")))) {
am_error(v_p,"Result requires an ordinary non-entry function");
}
let v_callable = "fn";
if (v_adaptive) {
v_callable = "algorithm";
}
am_declare(v_p,am_Signature(v_id,v_params,v_ty,v_callable));
let v_kind = "function";
if (v_adaptive) {
v_kind = "algorithm";
if ((!am_comparable(v_ty))) {
am_error(v_p,"algorithm must return int, uint, boolean or a typed array of them");
}
}
let v_i = 0;
while ((v_i<am_len(v_params))) {
const v_param = $at(v_params,v_i);
if ((v_adaptive&&(!am_contains(am_list("Z","N","Bool","List:Z","IntBuffer"),$get(v_param,"ty"))))) {
am_error(v_p,"use int, uint, boolean, Array<int> or IntBuffer for an algorithm parameter");
}
am_bind(v_p,$get(v_param,"name"),$get(v_param,"ty"),false);
v_i = $int((v_i+1));
}
$set(v_p,"output",v_ty);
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
return am_Fn($check($get(v_p,"path"),"String","Fn.path"),v_start,$check($dynamic("+",$get(v_p,"prefix"),v_id),"String","Fn.name"),v_kind,v_params,v_ty,v_before,v_after,v_body,v_alternatives,v_scan);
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

function am_IntegerLoop(v_names,v_locals,v_writes,v_views,v_appends,v_fields,v_nodes,v_reason) {
return $record({$type:"IntegerLoop",$writable:{am_nodes:"Z",am_reason:"String"},am_names:v_names,am_locals:v_locals,am_writes:v_writes,am_views:v_views,am_appends:v_appends,am_fields:v_fields,am_nodes:v_nodes,am_reason:v_reason});
}

function am_newIntegerLoop(){
{
return am_IntegerLoop(am_list(),am_list(),am_list(),am_list(),am_list(),am_list(),0,"");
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
if (am_typedList(v_ty)) {
return (("Array<"+am_loopType(am_element(v_ty)))+">");
}
return $check(v_ty,"String","return");
}
}

function am_loopCallee(v_e){
{
let v_id = $get(v_e,"value");
if ((am_slice(v_id,0,4)==="std$")) {
v_id = am_slice(v_id,4,am_len(v_id));
}
let v_shown = "";
let v_i = 0;
while ((v_i<am_len(v_id))) {
if (($at(v_id,v_i)==="$")) {
v_shown = (v_shown+".");
}
else {
v_shown = $check($dynamic("+",v_shown,$at(v_id,v_i)),"String","shown");
}
v_i = $int((v_i+1));
}
return v_shown;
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

function am_loopName(v_plan,v_id){
{
if ((!am_contains($get(v_plan,"names"),v_id))) {
am_push($check($get(v_plan,"names"),"List","push.arg1"),v_id);
}
}
}

function am_wordLiteral(v_e){
{
return ((($get(v_e,"kind")==="literal")&&($get(v_e,"ty")==="Z"))&&((am_len($get(v_e,"value"))<10)||((am_len($get(v_e,"value"))===10)&&($check($get(v_e,"value"),"String","<=")<="4294967295"))));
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

function am_loopView(v_plan,v_owner){
{
if ((!am_loopNamed(v_owner))) {
return am_loopReject(v_plan,"indexes an expression instead of a named buffer or list");
}
if ((!am_contains(am_list("IntBuffer","List:Z","List:N"),$get(v_owner,"ty")))) {
return am_loopReject(v_plan,(((("indexes "+am_loopOwner(v_owner))+", ")+am_loopTyped($get(v_owner,"ty")))+" rather than an IntBuffer or integer array"));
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
am_push($check($get(v_plan,"views"),"List","push.arg1"),v_owner);
if ((am_len($get(v_plan,"views"))<=8)) {
return true;
}
return am_loopReject(v_plan,"uses more than 8 buffers or lists");
}
}

function am_loopOperand(v_plan,v_e){
{
$set(v_plan,"nodes",$dynamic("+",$get(v_plan,"nodes"),1));
if (($check($get(v_plan,"nodes"),"Number",">")>1024)) {
return am_loopReject(v_plan,"has more than 1024 operations in its expressions");
}
if (((($get(v_e,"kind")==="check")&&am_integer($get(v_e,"ty")))&&am_matchesNode($at($get(v_e,"args"),0),"binary","/"))) {
return (am_loopOperand(v_plan,$at($get($at($get(v_e,"args"),0),"args"),0))&&am_loopOperand(v_plan,$at($get($at($get(v_e,"args"),0),"args"),1)));
}
if ((($get(v_e,"kind")==="check")&&(am_integer($get(v_e,"ty"))||($get(v_e,"ty")==="Number")))) {
return am_loopOperand(v_plan,$at($get(v_e,"args"),0));
}
if ((am_matchesNode(v_e,"call","abs")&&(am_len($get(v_e,"args"))===1))) {
return am_loopOperand(v_plan,$at($get(v_e,"args"),0));
}
if ((($get(v_e,"kind")==="call")&&($get(v_e,"value")!=="len"))) {
return am_loopReject(v_plan,("calls "+am_loopCallee(v_e)));
}
if ((!am_integer($get(v_e,"ty")))) {
if (am_loopDivides(v_e)) {
return am_loopReject(v_plan,"divides with /, which produces a number rather than an integer");
}
return am_loopReject(v_plan,(("uses "+am_loopTyped($get(v_e,"ty")))+" value"));
}
if (am_matchesNode(v_e,"call","len")) {
return am_loopView(v_plan,$at($get(v_e,"args"),0));
}
if ((($get(v_e,"kind")==="at")||am_matchesNode(v_e,"host","intAt"))) {
return (am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)));
}
if (($get(v_e,"kind")==="var")) {
am_loopName(v_plan,$get(v_e,"value"));
return true;
}
if ((($get(v_e,"kind")==="field")&&am_loopNamed(v_e))) {
if ((!am_contains($get(v_plan,"names"),am_loopOwner(v_e)))) {
am_push($check($get(v_plan,"fields"),"List","push.arg1"),v_e);
}
am_loopName(v_plan,am_loopOwner(v_e));
return true;
}
if (($get(v_e,"kind")==="literal")) {
if (am_wordLiteral(v_e)) {
return true;
}
return am_loopReject(v_plan,$dynamic("+",$dynamic("+","uses the literal ",$get(v_e,"value")),", which is larger than 4294967295"));
}
if ((($get(v_e,"kind")==="unary")&&($get(v_e,"value")==="-"))) {
return am_loopOperand(v_plan,$at($get(v_e,"args"),0));
}
if ((($get(v_e,"kind")==="binary")&&am_contains(am_list("+","-","*","%"),$get(v_e,"value")))) {
return (am_loopOperand(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)));
}
if (($get(v_e,"kind")==="host")) {
return am_loopReject(v_plan,("calls "+am_loopCallee(v_e)));
}
if ((($get(v_e,"kind")==="binary")||($get(v_e,"kind")==="unary"))) {
return am_loopReject(v_plan,$dynamic("+",$dynamic("+","uses the ",$get(v_e,"value"))," operator on integers"));
}
return am_loopReject(v_plan,$dynamic("+",$dynamic("+","uses a ",$get(v_e,"kind"))," expression"));
}
}

function am_loopStore(v_plan,v_e){
{
if ((am_matchesNode(v_e,"call","std$Arrays$appendInt")&&($get($at($get(v_e,"args"),0),"kind")==="var"))) {
if ((!am_loopOperand(v_plan,$at($get(v_e,"args"),1)))) {
return false;
}
if ((!am_contains($get(v_plan,"appends"),$get($at($get(v_e,"args"),0),"value")))) {
am_push($check($get(v_plan,"appends"),"List","push.arg1"),$get($at($get(v_e,"args"),0),"value"));
}
return true;
}
if (am_matchesNode(v_e,"call","std$Arrays$swap")) {
return ((am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)))&&am_loopOperand(v_plan,$at($get(v_e,"args"),2)));
}
if (am_matchesNode(v_e,"letIn","$index")) {
if ((!am_loopOperand(v_plan,$at($get(v_e,"args"),0)))) {
return false;
}
am_loopName(v_plan,"$index");
am_push($check($get(v_plan,"locals"),"List","push.arg1"),"$index");
return am_loopStore(v_plan,$at($get(v_e,"args"),1));
}
if (((!am_matchesNode(v_e,"host","setInt"))||($get($at($get(v_e,"args"),0),"ty")!=="IntBuffer"))) {
if ((($get(v_e,"kind")==="call")||($get(v_e,"kind")==="host"))) {
return am_loopReject(v_plan,("calls "+am_loopCallee(v_e)));
}
return am_loopReject(v_plan,$dynamic("+",$dynamic("+","evaluates a ",$get(v_e,"kind"))," expression for its effects"));
}
return ((am_loopView(v_plan,$at($get(v_e,"args"),0))&&am_loopOperand(v_plan,$at($get(v_e,"args"),1)))&&am_loopOperand(v_plan,$at($get(v_e,"args"),2)));
}
}

function am_loopCondition(v_plan,v_condition){
{
if ((($get(v_condition,"kind")==="binary")&&(($get(v_condition,"value")==="&&")||($get(v_condition,"value")==="||")))) {
return (am_loopCondition(v_plan,$at($get(v_condition,"args"),0))&&am_loopCondition(v_plan,$at($get(v_condition,"args"),1)));
}
if ((($get(v_condition,"kind")==="unary")&&($get(v_condition,"value")==="!"))) {
return am_loopCondition(v_plan,$at($get(v_condition,"args"),0));
}
if ((($get(v_condition,"kind")==="binary")&&am_contains(am_list("<","<=",">",">=","==","!="),$get(v_condition,"value")))) {
return (am_loopOperand(v_plan,$at($get(v_condition,"args"),0))&&am_loopOperand(v_plan,$at($get(v_condition,"args"),1)));
}
if (($get(v_condition,"kind")==="var")) {
return am_loopReject(v_plan,$dynamic("+",$dynamic("+","tests the boolean ",$get(v_condition,"value"))," instead of an integer comparison"));
}
if ((($get(v_condition,"kind")==="call")||($get(v_condition,"kind")==="host"))) {
return am_loopReject(v_plan,("calls "+am_loopCallee(v_condition)));
}
return am_loopReject(v_plan,"has a condition that is not built from integer comparisons");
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
if ((!am_integer($get(v_line,"ty")))) {
return am_loopReject(v_plan,$dynamic("+",(("stores "+am_loopTyped($get(v_line,"ty")))+" in "),$get(v_line,"value")));
}
if ((!am_loopOperand(v_plan,$at($get(v_line,"args"),0)))) {
return false;
}
const v_id = $get(v_line,"value");
am_loopName(v_plan,v_id);
if (($get(v_line,"kind")!=="assign")) {
am_push($check($get(v_plan,"locals"),"List","push.arg1"),v_id);
}
if (((!am_contains($get(v_plan,"locals"),v_id))&&(!am_contains($get(v_plan,"writes"),v_id)))) {
am_push($check($get(v_plan,"writes"),"List","push.arg1"),v_id);
}
return true;
}
}

function am_loopStatements(v_plan,v_body){
{
let v_i = 0;
while ((v_i<am_len(v_body))) {
const v_line = $at(v_body,v_i);
if (($get(v_line,"kind")==="if")) {
if ((((!am_loopCondition(v_plan,$at($get(v_line,"args"),0)))||(!am_loopStatements(v_plan,$at($get(v_line,"args"),1))))||(!am_loopStatements(v_plan,$at($get(v_line,"args"),2))))) {
return false;
}
}
else {
if (($get(v_line,"kind")==="while")) {
if (((!am_loopCondition(v_plan,$at($get(v_line,"args"),0)))||(!am_loopStatements(v_plan,$at($get(v_line,"args"),1))))) {
return false;
}
}
else {
if (($get(v_line,"kind")==="eval")) {
if ((!am_loopStore(v_plan,$at($get(v_line,"args"),0)))) {
return false;
}
}
else {
if (((($get(v_line,"kind")==="let")||($get(v_line,"kind")==="const"))||($get(v_line,"kind")==="assign"))) {
if ((!am_loopAssign(v_plan,v_line))) {
return false;
}
}
else {
return am_loopReject(v_plan,("contains "+am_loopStatementName($get(v_line,"kind"))));
}
}
}
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_integerLoop(v_plan,v_condition,v_body){
{
if (((!am_loopCondition(v_plan,v_condition))||(!am_loopStatements(v_plan,v_body)))) {
return false;
}
if ((am_len($get(v_plan,"writes"))===0)) {
return am_loopReject(v_plan,"does not update an integer variable declared outside the loop");
}
if ((am_len($get(v_plan,"names"))>64)) {
return am_loopReject(v_plan,"uses more than 64 integer variables");
}
let v_i = 0;
while ((v_i<am_len($get(v_plan,"views")))) {
if (am_contains($get(v_plan,"appends"),am_loopOwner($at($get(v_plan,"views"),v_i)))) {
return am_loopReject(v_plan,(("appends to "+am_loopOwner($at($get(v_plan,"views"),v_i)))+" while reading it"));
}
v_i = $int((v_i+1));
}
return true;
}
}

function am_forLoopShape(v_item,v_data,v_index){
{
const v_here = $get(v_item,"offset");
const v_xs = am_Expr($uint(v_here,"Expr.offset"),"var",$check($get($at($get(v_item,"args"),0),"ty"),"String","Expr.ty"),$check(v_data,"String","Expr.value"),am_list());
const v_cursor = am_Expr($uint(v_here,"Expr.offset"),"var","Z",$check(v_index,"String","Expr.value"),am_list());
const v_size = am_Expr($uint(v_here,"Expr.offset"),"call","N","len",am_list(v_xs));
const v_condition = am_Expr($uint(v_here,"Expr.offset"),"binary","Bool","<",am_list(v_cursor,v_size));
const v_readItem = am_Expr($uint(v_here,"Expr.offset"),"at",$check($get(v_item,"ty"),"String","Expr.ty"),"",am_list(v_xs,v_cursor));
const v_body = am_list(am_Expr($uint(v_here,"Expr.offset"),"const",$check($get(v_item,"ty"),"String","Expr.ty"),$check($get(v_item,"value"),"String","Expr.value"),am_list(v_readItem)));
let v_i = 0;
while ((v_i<am_len($at($get(v_item,"args"),1)))) {
am_push(v_body,$at($at($get(v_item,"args"),1),v_i));
v_i = $int((v_i+1));
}
const v_one = am_Expr($uint(v_here,"Expr.offset"),"literal","Z","1",am_list());
const v_next = am_Expr($uint(v_here,"Expr.offset"),"binary","Z","+",am_list(v_cursor,v_one));
am_push(v_body,am_Expr($uint(v_here,"Expr.offset"),"assign","Z",$check(v_index,"String","Expr.value"),am_list(v_next)));
return am_list(v_condition,v_body);
}
}

function am_forLoopEligible(v_item){
{
return (am_typedList($get($at($get(v_item,"args"),0),"ty"))&&am_integer($get(v_item,"ty")));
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
am_push($check(v_lines,"List","push.arg1"),$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_path,":"),am_loopPlace(v_source,$get(v_item,"offset"))),": "),v_verdict));
}
}

function am_reportLoops(v_lines,v_path,v_source,v_body){
{
let v_i = 0;
while ((v_i<am_len(v_body))) {
const v_item = $at(v_body,v_i);
if (($get(v_item,"kind")==="while")) {
const v_plan = am_newIntegerLoop();
am_loopVerdict(v_lines,v_path,v_source,v_item,v_plan,am_integerLoop(v_plan,$at($get(v_item,"args"),0),$at($get(v_item,"args"),1)));
am_reportLoops(v_lines,v_path,v_source,$at($get(v_item,"args"),1));
}
else {
if (($get(v_item,"kind")==="for")) {
const v_plan = am_newIntegerLoop();
let v_fast = false;
if (am_forLoopEligible(v_item)) {
const v_shape = am_forLoopShape(v_item,".report.data",".report.index");
v_fast = am_integerLoop(v_plan,$at(v_shape,0),$at(v_shape,1));
}
else {
am_loopReject(v_plan,(("iterates over "+am_loopType($get($at($get(v_item,"args"),0),"ty")))+" rather than an integer array"));
}
am_loopVerdict(v_lines,v_path,v_source,v_item,v_plan,v_fast);
am_reportLoops(v_lines,v_path,v_source,$at($get(v_item,"args"),1));
}
else {
if (($get(v_item,"kind")==="if")) {
am_reportLoops(v_lines,v_path,v_source,$at($get(v_item,"args"),1));
am_reportLoops(v_lines,v_path,v_source,$at($get(v_item,"args"),2));
}
}
}
v_i = $int((v_i+1));
}
}
}

function am_loopReport(v_program){
{
const v_lines = am_list();
const v_paths = am_list();
const v_sources = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_program,"functions")))) {
const v_f = $at($get(v_program,"functions"),v_i);
if ((am_slice($get(v_f,"name"),0,4)!=="std$")) {
let v_k = 0;
while (((v_k<am_len(v_paths))&&($at(v_paths,v_k)!==$get(v_f,"path")))) {
v_k = $int((v_k+1));
}
if ((v_k===am_len(v_paths))) {
am_push(v_paths,$get(v_f,"path"));
am_push(v_sources,am_read($check($get(v_f,"path"),"String","read.arg1")));
}
am_reportLoops(v_lines,$get(v_f,"path"),$at(v_sources,v_k),$get(v_f,"body"));
let v_j = 0;
while ((v_j<am_len($get(v_f,"alternatives")))) {
am_reportLoops(v_lines,$get(v_f,"path"),$at(v_sources,v_k),$get($at($get(v_f,"alternatives"),v_j),"body"));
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

function am_memberType(v_dep,v_ty){
{
if (am_primitive(v_ty)) {
return $check(v_ty,"String","return");
}
return $check($dynamic("+",$dynamic("+",$get(v_dep,"name"),"$"),v_ty),"String","return");
}
}

function am_importMember(v_p,v_dep,v_sig,v_key){
{
const v_params = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_sig,"params")))) {
const v_field = $at($get(v_sig,"params"),v_i);
am_push(v_params,am_Binding($check($get(v_field,"name"),"String","Binding.name"),am_memberType(v_dep,$get(v_field,"ty")),false));
v_i = $int((v_i+1));
}
const v_ty = am_memberType(v_dep,$get(v_sig,"ty"));
am_declare(v_p,am_Signature($check(v_key,"String","Signature.name"),v_params,v_ty,$check($get(v_sig,"kind"),"String","Signature.kind")));
am_push($check($get(v_p,"uses"),"List","push.arg1"),am_Link($check(v_key,"String","Link.name"),$check($dynamic("+",$dynamic("+",$get(v_dep,"name"),"$"),$get(v_sig,"name")),"String","Link.target")));
if ((($get(v_sig,"kind")==="struct")&&(am_find($get(v_p,"defs"),v_ty)===false))) {
am_declare(v_p,am_Signature(v_ty,v_params,v_ty,$check($get(v_sig,"kind"),"String","Signature.kind")));
}
}
}

function am_checkExport(v_p,v_exports,v_sig,v_key){
{
if ((((v_sig===false)||(!am_contains(am_list("fn","algorithm","struct"),$get(v_sig,"kind"))))||(am_find($get(v_p,"uses"),v_key)!==false))) {
am_error(v_p,$dynamic("+","expected a local function to export: ",v_key));
}
if (((!am_primitive($get(v_sig,"ty")))&&(!am_contains(v_exports,$get(v_sig,"ty"))))) {
am_error(v_p,"cannot export a local record type");
}
let v_i = 0;
while ((v_i<am_len($get(v_sig,"params")))) {
const v_param = $at($get(v_sig,"params"),v_i);
if (($get(v_sig,"kind")==="struct")) {
if (((($check($get(v_param,"writable"),"Bool","||")||am_collection($get(v_param,"ty")))||(!am_primitive($get(v_param,"ty"))))||am_contains(am_list("Any","List","Unit"),$get(v_param,"ty")))) {
am_error(v_p,$dynamic("+",$dynamic("+",$dynamic("+","exported records need immutable scalar or typed array fields: ",v_key),"."),$get(v_param,"name")));
}
}
else {
if (((!am_primitive($get(v_param,"ty")))&&(!am_contains(v_exports,$get(v_param,"ty"))))) {
am_error(v_p,"cannot export a local record type");
}
}
v_i = $int((v_i+1));
}
}
}

function am_pass(v_p,v_program){
{
while ((am_peek(v_p)!=="")) {
if (am_eat(v_p,"record")) {
am_push($check($get(v_program,"functions"),"List","push.arg1"),am_recordDef(v_p));
}
else {
am_push($check($get(v_program,"functions"),"List","push.arg1"),am_functionDef(v_p));
}
}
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
const v_child = am_Parser(v_file,v_contents,am_lex(v_file,v_contents),$uint(0,"Parser.pos"),$check($get(v_root,"defs"),"List","Parser.defs"),am_list(),false,false,"Any",$check($get(v_root,"prefix"),"String","Parser.prefix"),$check($get(v_root,"uses"),"List","Parser.uses"),false,am_list());
if (am_contains(am_list("module","part","import","use","export"),am_peek(v_child))) {
am_error(v_child,"put the module header and part declarations in the root file");
}
am_push(v_files,v_child);
}
am_push(v_files,v_root);
let v_i = 0;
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

function am_dependency(v_path,v_id,v_modules,v_program){
{
const v_known = am_find(v_modules,v_id);
if ((v_known!==false)) {
if ((!$check($get(v_known,"ready"),"Bool","!"))) {
am_fail($check($dynamic("+",$dynamic("+",v_path,": circular import of "),v_id),"String","fail.arg1"));
}
return v_known;
}
let v_file = am_sibling($check(v_path,"String","sibling.arg1"),$check($dynamic("+",v_id,".am"),"String","sibling.arg2"));
if ((am_slice(v_id,0,4)==="std$")) {
v_file = am_sibling(am_arg($uint(2,"arg.arg1")),$check($dynamic("+",am_slice(v_id,4,am_len(v_id)),".am"),"String","sibling.arg2"));
}
return am_unit(v_file,am_read(v_file),v_id,v_modules,v_program);
}
}

function am_header(v_p,v_modules,v_program){
{
const v_imports = am_list();
const v_exports = am_list();
while (am_contains(am_list("import","use","export"),am_peek(v_p))) {
if (am_eat(v_p,"import")) {
let v_id = am_name(v_p);
let v_alias = v_id;
if (((v_id==="std")&&am_eat(v_p,"."))) {
v_alias = am_name(v_p);
v_id = ("std$"+v_alias);
}
if (am_eat(v_p,"as")) {
v_alias = am_name(v_p);
}
if ((am_find(v_imports,v_alias)!==false)) {
am_error(v_p,("duplicate import "+v_alias));
}
const v_dep = am_dependency($get(v_p,"path"),v_id,v_modules,v_program);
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

function am_unit(v_path,v_source,v_requested,v_modules,v_program){
{
const v_p = am_Parser($check(v_path,"String","Parser.path"),$check(v_source,"String","Parser.source"),am_lex($check(v_path,"String","lex.path"),$check(v_source,"String","lex.src")),$uint(0,"Parser.pos"),am_builtins(),am_list(),false,false,"Any","",am_list(),false,am_list());
let v_id = "";
if (am_eat(v_p,"module")) {
v_id = am_name(v_p);
am_eat(v_p,";");
}
if ((v_requested!=="")) {
if ((am_slice(v_requested,0,4)==="std$")) {
v_id = ("std$"+v_id);
}
if ((v_id!==v_requested)) {
am_error(v_p,$dynamic("+","expected module ",v_requested));
}
$set(v_p,"prefix",(v_id+"$"));
}
if (((am_slice(v_id,0,4)==="std$")||(((v_id!=="")&&(am_arg($uint(2,"arg.arg1"))!==""))&&(am_sibling($check(v_path,"String","sibling.arg1"),(v_id+".am"))===am_sibling(am_arg($uint(2,"arg.arg1")),(v_id+".am")))))) {
am_systemBindings((v_p).am_defs);
}
const v_current = am_Module(v_id,am_list(),false);
am_push($check(v_modules,"List","push.arg1"),v_current);
const v_exports = am_header(v_p,v_modules,v_program);
am_checkParts(v_p,v_program);
let v_i = 0;
while ((v_i<am_len(v_exports))) {
const v_key = $at(v_exports,v_i);
const v_sig = am_find((v_p).am_defs,v_key);
am_checkExport(v_p,v_exports,v_sig,v_key);
am_push((v_current).am_exports,v_sig);
v_i = $int((v_i+1));
}
$set(v_current,"ready",true);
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
am_concrete(v_f,$get(v_node,"ty"),v_label,$get(v_node,"offset"));
if ((((v_kind==="if")||(v_kind==="while"))||(v_kind==="for"))) {
am_inspectNode(v_f,$at(v_children,0));
am_inspectNodes(v_f,$at(v_children,1));
if ((v_kind==="if")) {
am_inspectNodes(v_f,$at(v_children,2));
}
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
am_inspectNodes(v_f,v_children);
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
while ((v_j<am_len($get(v_f,"params")))) {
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
if ((($get(v_e,"ty")==="Z")&&($get($at(v_a,0),"ty")==="N"))) {
return am_jsValue($at(v_a,0),v_direct);
}
if (($get(v_e,"ty")==="N")) {
return (((("$uint("+am_jsValue($at(v_a,0),v_direct))+",")+am_quote($check(v_v,"String","quote.arg1")))+")");
}
return (((((("$check("+am_jsValue($at(v_a,0),v_direct))+",")+am_quote($check($at(v_a,1),"String","quote.arg1")))+",")+am_quote($check(v_v,"String","quote.arg1")))+")");
}
if ((((v_k==="host")&&$check(v_direct,"Bool","&&"))&&(v_v==="intAt"))) {
return (((("$word("+am_jsView($at(v_a,0)))+",")+am_jsValue($at(v_a,1),v_direct))+")");
}
if ((((v_k==="host")&&$check(v_direct,"Bool","&&"))&&(v_v==="setInt"))) {
return (((((("$setWord("+am_jsView($at(v_a,0)))+",")+am_jsValue($at(v_a,1),v_direct))+",")+am_jsValue($at(v_a,2),v_direct))+")");
}
if ((v_k==="host")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","$sys.",v_v),"("),am_jsArgs(v_a,v_direct)),")"),"String","return");
}
if ((v_k==="call")) {
if ((((v_v==="len")&&$check(v_direct,"Bool","&&"))&&($get($at(v_a,0),"ty")==="IntBuffer"))) {
return (am_jsView($at(v_a,0))+".length");
}
if (((v_v==="len")&&(am_typedList($get($at(v_a,0),"ty"))||($get($at(v_a,0),"ty")==="String")))) {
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
if (am_typedList($get($at(v_a,0),"ty"))) {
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
if ((v_k==="unary")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+","(",v_v),am_jsValue($at(v_a,0),v_direct)),")"),"String","return");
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

function am_jsWhile(v_condition,v_body){
{
const v_plan = am_newIntegerLoop();
let v_bindings = "";
if (am_integerLoop(v_plan,v_condition,v_body)) {
let v_i = 0;
while ((v_i<am_len((v_plan).am_views))) {
const v_view = $at((v_plan).am_views,v_i);
if (($get(v_view,"ty")==="IntBuffer")) {
v_bindings = (((((v_bindings+"const ")+am_jsView(v_view))+"=$store(")+am_js(v_view))+");");
}
v_i = $int((v_i+1));
}
}
const v_direct = (v_bindings!=="");
const v_loop = ((("while ("+am_jsValue(v_condition,v_direct))+") ")+am_jsLines(v_body,v_direct));
if (v_direct) {
return ((("{"+v_bindings)+v_loop)+"}");
}
return v_loop;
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
return am_jsWhile($at(v_a,0),$at(v_a,1));
}
if (((v_k==="for")&&am_typedList($get($at(v_a,0),"ty")))) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",(("for (let $xs="+am_js($at(v_a,0)))+",$i=0;$i<$xs.length;$i++){const "),v_id),"=$xs[$i];"),am_jsBlock($at(v_a,1))),"}\n"),"String","return");
}
if ((v_k==="for")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","for (const ",v_id)," of $seq("),am_js($at(v_a,0))),")) "),am_jsBlock($at(v_a,1))),"String","return");
}
if ((v_k==="set")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","$set(",v_id),","),am_quote($check($at(v_a,0),"String","quote.arg1"))),","),am_js($at(v_a,1))),");\n"),"String","return");
}
const v_rhs = (am_jsValue($at(v_a,0),v_direct)+";\n");
if ((v_k==="return")) {
return ("return "+v_rhs);
}
if ((v_k==="eval")) {
return v_rhs;
}
if ((v_k==="assign")) {
return $check($dynamic("+",$dynamic("+",v_id," = "),v_rhs),"String","return");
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
const v_before = am_jsContracts($get(v_f,"pre"),$dynamic("+",$get(v_f,"name")," failed requires"));
const v_after = am_jsContracts($get(v_f,"post"),$dynamic("+",$get(v_f,"name")," failed ensures"));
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
const v_split = $int((am_len($get(v_f,"name"))-am_len($get(v_f,"ty"))));
let v_i = 0;
while ((v_i<am_len($get(v_f,"params")))) {
const v_param = $at($get(v_f,"params"),v_i);
const v_key = $dynamic("+","am_",$get(v_param,"name"));
const v_argName = $dynamic("+","v_",$get(v_param,"name"));
am_push(v_params,v_argName);
am_push(v_inputs,am_quote($check($get(v_param,"ty"),"String","quote.arg1")));
am_push(v_fields,$dynamic("+",$dynamic("+",v_key,":"),v_argName));
if ($check($get(v_param,"writable"),"Bool","if")) {
let v_t = $get(v_param,"ty");
if (((!am_primitive(v_t))&&(!am_contains(v_t,"$")))) {
v_t = $dynamic("+",am_slice($get(v_f,"name"),0,v_split),v_t);
}
am_push(v_types,$dynamic("+",$dynamic("+",v_key,":"),am_quote($check(v_t,"String","quote.arg1"))));
}
v_i = $int((v_i+1));
}
const v_args = (("("+am_join(v_params,","))+")");
const v_head = $dynamic("+",$dynamic("+","function am_",$get(v_f,"name")),v_args);
if (($get(v_f,"kind")==="record")) {
return $check($dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_head," {\nreturn $record({$type:"),am_quote($check($get(v_f,"name"),"String","quote.arg1"))),",$writable:{"),am_join(v_types,",")),"},"),am_join(v_fields,",")),"});\n}\n"),"String","return");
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
const v_valid = am_jsContracts($get(v_f,"pre"),$dynamic("+",$get(v_f,"name")," failed requires"));
let v_dispatch = $dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",v_head,"{return $dispatch("),am_quote($check($get(v_f,"name"),"String","quote.arg1"))),",["),am_join(v_params,",")),"]);}\n");
if (((am_len($get(v_f,"params"))===2)&&(am_len($get(v_f,"alternatives"))>0))) {
const v_family = $dynamic("+","$family_",$get(v_f,"name"));
v_dispatch = $dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+","const ",v_family),"=$families.get("),am_quote($check($get(v_f,"name"),"String","quote.arg1"))),");\n"),v_head),"{return $dispatchPair("),v_family),","),am_join(v_params,",")),");}\n");
}
return $check($dynamic("+",(((((((((((((((("$families.set("+am_quote($check($get(v_f,"name"),"String","quote.arg1")))+",{name:")+am_quote($check($get(v_f,"name"),"String","quote.arg1")))+",types:[")+am_join(v_inputs,","))+"],validate:")+v_args)+"=>{")+v_valid)+"},reference:")+v_args)+"=>")+am_jsBody(v_f,$get(v_f,"body"),v_scan))+",variants:[")+am_join(v_variants,","))+"]});\n"),v_dispatch),"String","return");
}
}

function am_jsLibrary(v_program){
{
const v_names = am_list();
let v_i = 0;
while ((v_i<am_len($get(v_program,"exports")))) {
const v_id = $at($get(v_program,"exports"),v_i);
const v_f = am_find($get(v_program,"functions"),v_id);
const v_args = am_list();
let v_j = 0;
while ((v_j<am_len($get(v_f,"params")))) {
am_push(v_args,am_quote($check($get($at($get(v_f,"params"),v_j),"ty"),"String","quote.arg1")));
v_j = $int((v_j+1));
}
let v_options = "";
if (am_fallible($get(v_f,"ty"))) {
v_options = ",\"result\"";
}
else {
if ((!am_primitive($get(v_f,"ty")))) {
v_options = ",true";
}
}
am_push(v_names,$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",$dynamic("+",(("["+am_quote($check(v_id,"String","quote.arg1")))+"]:$external(am_"),v_id),",["),am_join(v_args,",")),"]"),v_options),")"));
v_i = $int((v_i+1));
}
return (("module.exports = {"+am_join(v_names,","))+"};");
}
}

function am_XCode(v_lines,v_slots,v_functions,v_resumes,v_serial) {
return $record({$type:"XCode",$writable:{am_serial:"Z"},am_lines:v_lines,am_slots:v_slots,am_functions:v_functions,am_resumes:v_resumes,am_serial:v_serial});
}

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

function am_xWord(v_c,v_op,v_slot){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),v_op);
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text($dynamic("*",$check(v_slot,"Number","*"),8))));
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
return $int((am_len($get(v_plan,"names"))+$int((2*v_i))));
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

function am_xResumeSlot(v_plan){
{
return $int((am_len($get(v_plan,"names"))+$int((2*am_len($get(v_plan,"views"))))));
}
}

function am_xLoopWords(v_plan){
{
return $int((am_xResumeSlot(v_plan)+1));
}
}

function am_xViews(v_c,v_plan,v_slow){
{
let v_i = 0;
while ((v_i<am_len($get(v_plan,"views")))) {
const v_owner = $at($get(v_plan,"views"),v_i);
const v_slot = am_xViewSlot(v_plan,v_owner);
am_xLoadOwner(v_c,v_owner);
if (($get(v_owner,"ty")==="IntBuffer")) {
am_xInt(v_c,"view_i64",1);
}
else {
am_xInt(v_c,"view_i64",0);
}
am_xWord(v_c,"488985",v_slot);
am_xWord(v_c,"488995",$int((v_slot+1)));
v_i = $int((v_i+1));
}
v_i = 0;
while ((v_i<am_len($get(v_plan,"appends")))) {
let v_k = 0;
while ((v_k<am_len($get(v_plan,"views")))) {
if (($get($at($get(v_plan,"views"),v_k),"ty")==="IntBuffer")) {
am_xSlot(v_c,"load",$at($get(v_plan,"appends"),v_i));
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
am_xLoopValue(v_c,v_plan,$at(v_args,1),v_slow);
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
if (($get(v_e,"kind")==="letIn")) {
am_xLoopValue(v_c,v_plan,$at($get(v_e,"args"),0),v_slow);
am_xLoopSlot(v_c,v_plan,"488985","$index");
am_xLoopEffect(v_c,v_plan,$at($get(v_e,"args"),1),v_slow);
return undefined;
}
if (am_matchesNode(v_e,"call","std$Arrays$swap")) {
am_xCheckedIndex(v_c,v_plan,am_list($at($get(v_e,"args"),0),$at($get(v_e,"args"),1)),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488d0cc151");
am_xCheckedIndex(v_c,v_plan,am_list($at($get(v_e,"args"),0),$at($get(v_e,"args"),2)),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488d14c159");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488b01488b32488931488902");
return undefined;
}
if (($get(v_e,"kind")==="call")) {
am_xLoopValue(v_c,v_plan,$at($get(v_e,"args"),1),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c6bf");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text(am_xSlotIndex(v_c,$get($at($get(v_e,"args"),0),"value")))));
am_xOp(v_c,"append_i64");
am_xConstants(v_c);
return undefined;
}
am_xCheckedIndex(v_c,v_plan,$get(v_e,"args"),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"488d0cc151");
am_xLoopValue(v_c,v_plan,$at($get(v_e,"args"),2),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"59488901");
}
}

function am_xLoopSlot(v_c,v_plan,v_op,v_id){
{
let v_i = 0;
while (((v_i<am_len($get(v_plan,"names")))&&($at($get(v_plan,"names"),v_i)!==v_id))) {
v_i = $int((v_i+1));
}
if ((v_i===am_len($get(v_plan,"names")))) {
am_fail($check($dynamic("+","missing integer loop slot ",v_id),"String","fail.arg1"));
}
if (((am_len($get(v_plan,"appends"))===0)&&(v_i<2))) {
if (((v_i===0)&&(v_op==="488b85"))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4c89d0");
return undefined;
}
if (((v_i===1)&&(v_op==="488b85"))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4c89d8");
return undefined;
}
if (((v_i===0)&&(v_op==="488b8d"))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4c89d1");
return undefined;
}
if (((v_i===1)&&(v_op==="488b8d"))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4c89d9");
return undefined;
}
if (((v_i===0)&&(v_op==="488985"))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4989c2");
return undefined;
}
if (((v_i===1)&&(v_op==="488985"))) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4989c3");
return undefined;
}
}
am_xWord(v_c,v_op,v_i);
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

function am_xLoopPair(v_c,v_plan,v_args,v_slow){
{
am_xLoopValue(v_c,v_plan,$at(v_args,0),v_slow);
const v_rhs = $at(v_args,1);
if (am_loopNamed(v_rhs)) {
am_xLoopSlot(v_c,v_plan,"488b8d",am_loopOwner(v_rhs));
return undefined;
}
if (am_wordLiteral(v_rhs)) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"b9");
am_push($check($get(v_c,"lines"),"List","push.arg1"),$dynamic("+","#",$get(v_rhs,"value")));
return undefined;
}
if (am_matchesNode(v_rhs,"call","len")) {
am_xWord(v_c,"488b8d",$int((am_xViewSlot(v_plan,$at($get(v_rhs,"args"),0))+1)));
return undefined;
}
am_push($check($get(v_c,"lines"),"List","push.arg1"),"50");
am_xLoopValue(v_c,v_plan,$at(v_args,1),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c158");
}
}

function am_xLoopValue(v_c,v_plan,v_e,v_slow){
{
const v_op = $get(v_e,"value");
if (($get(v_e,"kind")==="var")) {
am_xLoopSlot(v_c,v_plan,"488b85",v_op);
}
else {
if (($get(v_e,"kind")==="field")) {
am_xLoopSlot(v_c,v_plan,"488b85",am_loopOwner(v_e));
}
else {
if ((($get(v_e,"kind")==="call")&&(v_op==="abs"))) {
am_xLoopValue(v_c,v_plan,$at($get(v_e,"args"),0),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48994831d04829d0");
}
else {
if (($get(v_e,"kind")==="call")) {
am_xWord(v_c,"488b85",$int((am_xViewSlot(v_plan,$at($get(v_e,"args"),0))+1)));
}
else {
if ((($get(v_e,"kind")==="at")||($get(v_e,"kind")==="host"))) {
am_xReadWord(v_c,v_plan,$get(v_e,"args"),v_slow);
}
else {
if (($get(v_e,"kind")==="literal")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"b8");
am_push($check($get(v_c,"lines"),"List","push.arg1"),$dynamic("+","#",v_op));
}
else {
if ((($get(v_e,"kind")==="check")&&am_matchesNode($at($get(v_e,"args"),0),"binary","/"))) {
am_xLoopQuotient(v_c,v_plan,$get($at($get(v_e,"args"),0),"args"),v_slow);
if (($get(v_e,"ty")==="N")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885c0");
am_xJump(v_c,"0f88",v_slow);
}
}
else {
if (($get(v_e,"kind")==="check")) {
am_xLoopValue(v_c,v_plan,$at($get(v_e,"args"),0),v_slow);
if (($get(v_e,"ty")==="N")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885c0");
am_xJump(v_c,"0f88",v_slow);
}
}
else {
if (($get(v_e,"kind")==="unary")) {
am_xLoopValue(v_c,v_plan,$at($get(v_e,"args"),0),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"48f7d8");
am_xJump(v_c,"0f84",v_slow);
}
else {
am_xLoopPair(v_c,v_plan,$get(v_e,"args"),v_slow);
if ((v_op==="%")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885c9");
am_xJump(v_c,"0f84",v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c6489948f7f94889d0");
am_xCheckZeroSign(v_c,v_slow);
}
else {
if ((v_op==="+")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4801c8");
}
else {
if ((v_op==="-")) {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4829c8");
}
else {
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889c64809ce480fafc1");
am_xJump(v_c,"0f80",v_slow);
am_xCheckZeroSign(v_c,v_slow);
}
}
am_xCheckMagnitude(v_c,v_slow);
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

function am_xLoopQuotient(v_c,v_plan,v_args,v_slow){
{
am_xLoopPair(v_c,v_plan,v_args,v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4885c9");
am_xJump(v_c,"0f84",v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889ce489948f7f94885d2");
am_xJump(v_c,"0f85",v_slow);
am_xCheckZeroSign(v_c,v_slow);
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
if (($get(v_e,"kind")==="unary")) {
am_xLoopBranch(v_c,v_plan,$at($get(v_e,"args"),0),v_slow,v_target,(!$check(v_when,"Bool","!")));
return undefined;
}
if ((($get(v_e,"value")==="&&")||($get(v_e,"value")==="||"))) {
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
return undefined;
}
am_xLoopPair(v_c,v_plan,$get(v_e,"args"),v_slow);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4839c8");
if ($check(v_when,"Bool","if")) {
am_xJump(v_c,am_xLoopHolds($get(v_e,"value")),v_target);
}
else {
am_xJump(v_c,am_xLoopExit($get(v_e,"value")),v_target);
}
}
}

function am_xLoopGuard(v_c,v_plan,v_condition,v_slow,v_other){
{
am_xLoopBranch(v_c,v_plan,v_condition,v_slow,v_other,false);
}
}

function am_xLoopBlock(v_c,v_plan,v_body,v_stubs){
{
let v_i = 0;
while ((v_i<am_len(v_body))) {
const v_line = $at(v_body,v_i);
const v_slow = am_xStub(v_c,v_stubs,am_xResume(v_c,v_line));
if (($get(v_line,"kind")==="if")) {
const v_other = am_xLabel(v_c);
const v_done = am_xLabel(v_c);
am_xLoopGuard(v_c,v_plan,$at($get(v_line,"args"),0),v_slow,v_other);
am_xLoopBlock(v_c,v_plan,$at($get(v_line,"args"),1),v_stubs);
am_xJump(v_c,"e9",v_done);
am_xMark(v_c,v_other);
am_xLoopBlock(v_c,v_plan,$at($get(v_line,"args"),2),v_stubs);
am_xMark(v_c,v_done);
}
else {
if (($get(v_line,"kind")==="while")) {
const v_head = am_xLabel(v_c);
const v_done = am_xLabel(v_c);
am_xMark(v_c,v_head);
am_xLoopGuard(v_c,v_plan,$at($get(v_line,"args"),0),v_slow,v_done);
am_xLoopBlock(v_c,v_plan,$at($get(v_line,"args"),1),v_stubs);
am_xJump(v_c,"e9",v_head);
am_xMark(v_c,v_done);
}
else {
if (($get(v_line,"kind")==="eval")) {
am_xLoopEffect(v_c,v_plan,$at($get(v_line,"args"),0),v_slow);
}
else {
am_xLoopValue(v_c,v_plan,$at($get(v_line,"args"),0),v_slow);
am_xLoopSlot(v_c,v_plan,"488985",$get(v_line,"value"));
}
}
}
v_i = $int((v_i+1));
}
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

function am_xLoopRestore(v_c,v_bytes){
{
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889ec4881c4");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text(v_bytes)));
}
}

function am_xBoxNames(v_c,v_plan,v_declared){
{
if ((am_len($get(v_plan,"appends"))===0)) {
if ((am_len($get(v_plan,"names"))>0)) {
am_xWord(v_c,"4c8995",0);
}
if ((am_len($get(v_plan,"names"))>1)) {
am_xWord(v_c,"4c899d",1);
}
}
let v_i = 0;
while ((v_i<am_len($get(v_plan,"names")))) {
const v_id = $at($get(v_plan,"names"),v_i);
if ((am_contains($get(v_plan,"writes"),v_id)||(($check(v_declared,"Bool","&&")&&(v_id!=="$index"))&&am_contains($get(v_plan,"locals"),v_id)))) {
am_xLoopSlot(v_c,v_plan,"488bbd",v_id);
am_xOp(v_c,"box_i64");
am_xSlot(v_c,"store",v_id);
}
v_i = $int((v_i+1));
}
}
}

function am_xBail(v_c,v_plan,v_stubs,v_bytes){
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
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889ec");
am_xWord(v_c,"488985",am_xResumeSlot(v_plan));
am_xBoxNames(v_c,v_plan,true);
am_xWord(v_c,"488b85",am_xResumeSlot(v_plan));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4881c4");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text(v_bytes)));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"ffe0");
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

function am_xIntegerLoop(v_c,v_condition,v_body,v_start,v_end){
{
const v_plan = am_newIntegerLoop();
if ((!am_integerLoop(v_plan,v_condition,v_body))) {
return undefined;
}
const v_slow = am_xLabel(v_c);
const v_header = am_xLabel(v_c);
const v_commit = am_xLabel(v_c);
const v_stubs = am_list();
const v_bytes = $int((am_half($uint($int((am_xLoopWords(v_plan)+1)),"half.arg1"))*16));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4881ec");
am_push($check($get(v_c,"lines"),"List","push.arg1"),("#"+am_text(v_bytes)));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4889e5");
let v_i = 0;
while ((v_i<am_len((v_plan).am_names))) {
const v_id = $at((v_plan).am_names,v_i);
if (am_contains((v_plan).am_locals,v_id)) {
am_xLoopSlot(v_c,v_plan,"48c785",v_id);
am_push($check($get(v_c,"lines"),"List","push.arg1"),"#0");
}
else {
am_xLoadName(v_c,v_plan,v_id);
am_xOp(v_c,"unbox_i64");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"4883f801");
am_xJump(v_c,"0f80",v_slow);
am_xWord(v_c,"488985",v_i);
}
v_i = $int((v_i+1));
}
am_xViews(v_c,v_plan,v_slow);
if ((am_len((v_plan).am_appends)===0)) {
if ((am_len((v_plan).am_names)>0)) {
am_xWord(v_c,"4c8b95",0);
}
if ((am_len((v_plan).am_names)>1)) {
am_xWord(v_c,"4c8b9d",1);
}
}
am_xConstants(v_c);
am_xMark(v_c,v_header);
am_xLoopGuard(v_c,v_plan,v_condition,am_xStub(v_c,v_stubs,v_start),v_commit);
am_xLoopBlock(v_c,v_plan,v_body,v_stubs);
am_xJump(v_c,"e9",v_header);
am_xMark(v_c,v_commit);
am_xBoxNames(v_c,v_plan,false);
am_xLoopRestore(v_c,v_bytes);
am_xJump(v_c,"e9",v_end);
am_xBail(v_c,v_plan,v_stubs,v_bytes);
am_xMark(v_c,v_slow);
am_xLoopRestore(v_c,v_bytes);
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
if (am_forLoopEligible(v_item)) {
v_shape = am_forLoopShape(v_item,v_data,v_index);
am_xIntegerLoop(v_c,$at(v_shape,0),$at(v_shape,1),v_start,v_end);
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
am_xOp(v_c,"at");
am_xSlot(v_c,"store",$get(v_item,"value"));
am_xBlock(v_c,$at($get(v_item,"args"),1),v_exitLabel);
if ((am_len(v_shape)>0)) {
am_xResumeHere(v_c,$at($at(v_shape,1),$int((am_len($at(v_shape,1))-1))));
}
am_xSlot(v_c,"load",v_index);
am_xInt(v_c,"box_i64",1);
am_xString(v_c,"checked","+");
am_xSlot(v_c,"store",v_index);
am_xJump(v_c,"e9",v_start);
am_xMark(v_c,v_end);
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
am_xIntegerLoop(v_c,$at(v_a,0),$at(v_a,1),v_start,v_end);
am_xMark(v_c,v_start);
am_xExpr(v_c,$at(v_a,0));
am_xBranch(v_c,v_end,false);
am_xBlock(v_c,$at(v_a,1),v_exitLabel);
am_xJump(v_c,"e9",v_start);
am_xMark(v_c,v_end);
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
am_xContracts(v_c,$get(v_f,"pre"),$dynamic("+",$get(v_f,"name")," failed requires"));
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
am_xContracts(v_c,$get(v_f,"post"),$dynamic("+",$get(v_f,"name")," failed ensures"));
}
}
}

function am_xFunction(v_c,v_f){
{
am_xMark(v_c,$dynamic("+","fn_",$get(v_f,"name")));
am_push($check($get(v_c,"lines"),"List","push.arg1"),"55");
am_xOp(v_c,"enter");
while ((am_len($get(v_c,"slots"))>0)) {
am_pop($check($get(v_c,"slots"),"List","pop.arg1"));
}
while ((am_len($get(v_c,"resumes"))>0)) {
am_pop($check($get(v_c,"resumes"),"List","pop.arg1"));
}
let v_i = am_len($get(v_f,"params"));
while ((v_i>0)) {
v_i = $uint($int((v_i-1)),"i");
am_xSlot(v_c,"store",$get($at($get(v_f,"params"),v_i),"name"));
}
if (($get(v_f,"kind")==="record")) {
am_xString(v_c,"record",$get(v_f,"name"));
const v_prefix = am_slice($get(v_f,"name"),0,$int((am_len($get(v_f,"name"))-am_len($get(v_f,"ty")))));
while ((v_i<am_len($get(v_f,"params")))) {
const v_field = $at($get(v_f,"params"),v_i);
am_xSlot(v_c,"load",$get(v_field,"name"));
let v_ty = $get(v_field,"ty");
if (((!am_primitive(v_ty))&&(!am_contains(v_ty,"$")))) {
v_ty = $dynamic("+",v_prefix,v_ty);
}
if ((!$check($get(v_field,"writable"),"Bool","!"))) {
v_ty = "";
}
am_xString(v_c,"define",$dynamic("+",$dynamic("+",$get(v_field,"name")," "),v_ty));
v_i = $uint($int((v_i+1)),"i");
}
}
else {
am_xAlgorithm(v_c,v_f);
}
am_xOp(v_c,"leave");
am_push($check($get(v_c,"lines"),"List","push.arg1"),"5dc3");
}
}

function am_xProgram(v_program,v_mode){
{
const v_c = am_XCode(am_list("AM64-1"),am_list(),$check($get(v_program,"functions"),"List","XCode.functions"),am_list(),0);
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
const v_program = am_Program(am_list(),am_list(),"");
am_unit(v_path,v_source,"",am_list(),v_program);
if (((v_mode==="ir-strict")||(v_mode==="x64-strict"))) {
am_checkStrict(v_program);
}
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
if ((am_len((v_program).am_exports)===0)) {
am_fail("library needs an export declaration");
}
am_push(v_pieces,am_jsLibrary(v_program));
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
