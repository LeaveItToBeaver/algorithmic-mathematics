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
function am_print(value) { console.log(value); }
function am_read(path) { return $fs.readFileSync(path, "utf8"); }
function am_arg(i) { return process.argv[2 + i] ?? ""; }
function am_text(value) { return String(value); }
function am_quote(value) { return JSON.stringify(value); }
function am_list(...items) { return items; }
function am_len(xs) { return $seq(xs).length; }
function am_push(xs, x) { $check(xs, "List", "push").push(x); }
function am_pop(xs) {
    if (!$check(xs, "List", "pop").length) am_fail("cannot pop an empty list");
    return xs.pop();
}
function am_slice(xs, start, end) { return $seq(xs).slice(start, end); }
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
function $at(xs, i) {
    if (!Number.isInteger(i) || i < 0 || i >= $seq(xs).length)
        am_fail("index out of bounds: " + i);
    return xs[i];
}
function $check(x, ty, where) {
    switch (ty) {
        case "Any": return x;
        case "Number": if (typeof x === "number") return x; break;
        case "R": if (Number.isFinite(x)) return x; break;
        case "N": if (Number.isSafeInteger(x) && x >= 0) return x; break;
        case "Z": if (Number.isSafeInteger(x)) return x; break;
        case "String": if (typeof x === "string") return x; break;
        case "Bool": if (typeof x === "boolean") return x; break;
        case "List": if (Array.isArray(x)) return x; break;
        case "Unit": if (x === undefined) return x; break;
        default: if (x?.$type === ty) return x;
    }
    const names = { N: "uint", Z: "int", R: "number", Number: "number", Bool: "boolean",
        String: "string", List: "Array", Unit: "void" };
    am_fail(where + " expected " + (Object.hasOwn(names, ty) ? names[ty] : ty));
}
function $contract(ok, message) { if (ok !== true) am_fail(message); }
function $plus(a, b) {
    if (typeof a === typeof b && (typeof a === "string" || typeof a === "number"))
        return a + b;
    am_fail("+ expects two numbers or two strings");
}
function $get(obj, key) {
    if (obj == null || !Object.hasOwn(obj, "am_" + key)) am_fail("unknown field " + key);
    return obj["am_" + key];
}
function $set(obj, key, value) {
    $get(obj, key);
    if (!Object.hasOwn(obj.$writable, "am_" + key)) am_fail("read-only field " + obj.$type + "." + key);
    obj["am_" + key] = $check(value, obj.$writable["am_" + key], obj.$type + "." + key);
}
function am_sibling(path, file) { return require("node:path").resolve(require("node:path").dirname(path), file); }
function $int(value) {
    if (!Number.isSafeInteger(value)) am_fail("integer outside the safe range or invalid integer operation");
    return value;
}
