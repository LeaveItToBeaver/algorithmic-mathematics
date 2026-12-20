"use strict";
// Optional analysis over the same checked IR as the native emitter. Never run
// arbitrary AMLang to decide a predicate. Unknown facts leave the guard intact.
const { located } = require("./diagnostics.cjs");
const unknown = Symbol("unknown");
function constant(e, env, calls) {
    const {kind:k, value:v, args:a, ty} = e;
    const sub = i => constant(a[i], env, calls);
    const invalid = message => {
        if (calls.context) throw located(calls.context, e.offset, message);
        return unknown;
    };
    switch (k) {
        case "literal":
            if (ty === "Bool") return v === "true";
            if (ty === "String") return unknown;
            if (ty !== "Z") return unknown;
            if (!Number.isSafeInteger(Number(v))) return invalid("integer literal outside the safe range");
            return Number(v);
        case "var": return env.has(v) ? env.get(v) : unknown;
        case "array": {
            if (!ty.startsWith("List:")) return unknown;
            const values = a.map(x => constant(x, env, calls));
            return values.includes(unknown) ? unknown : values;
        }
        case "at": {
            const xs = sub(0), i = sub(1);
            if (!Array.isArray(xs) || i === unknown) return unknown;
            if (i < 0 || i >= xs.length) return invalid("index " + i + " outside array of length " + xs.length);
            return xs[i];
        }
        case "check": {
            const x = sub(0);
            if (x === unknown) return unknown;
            if (ty === "N" && x < 0) return invalid(v + " expected uint, got " + x);
            if (["Z","N","Number","R"].includes(ty) && Number.isSafeInteger(x)) return x;
            return unknown;
        }
        case "unary": {
            const x = sub(0);
            if (x === unknown) return unknown;
            return v === "!" ? !x : -x;
        }
        case "binary": {
            const x = sub(0);
            if (v === "&&" || v === "||") {
                if (x === unknown) return unknown;
                return v === "&&" ? x && sub(1) : x || sub(1);
            }
            const y = sub(1);
            if (x === unknown || y === unknown || Array.isArray(x) || Array.isArray(y)) return unknown;
            let n;
            switch (v) {
                case "==": return x === y;
                case "!=": return x !== y;
                case "<": return x < y;
                case "<=": return x <= y;
                case ">": return x > y;
                case ">=": return x >= y;
                case "+": n = x + y; break;
                case "-": n = x - y; break;
                case "*": n = x * y; break;
                case "%": n = x % y; break;
                default: return unknown;
            }
            if (ty === "Z" && !Number.isSafeInteger(n))
                return invalid("integer outside the safe range or invalid integer operation");
            return Number.isSafeInteger(n) ? n : unknown;
        }
        case "call": {
            const args = a.map(x => constant(x, env, calls));
            if (v === "len" && Array.isArray(args[0])) return args[0].length;
            if (v === "half" && args[0] !== unknown) return Math.floor(args[0] / 2);
            calls(v,args,e.offset);
            return unknown;
        }
        default: return unknown;
    }
}
function check(program, strict) {
    const defs = new Map(program.functions.map(f => [f.name, f]));
    function inspect(node, context) {
        if (Array.isArray(node)) { for (const child of node) inspect(child, context); return; }
        if (!node || typeof node !== "object") return;
        if (node.ty === "Any" || node.ty === "List")
            throw located(context, node.offset, context.name + ": strict mode requires a concrete type for " + (node.value || node.name || node.kind));
        if (node.args) inspect(node.args, context);
    }
    for (const f of defs.values()) {
        if (strict) {
            if (f.name !== program.entry) inspect(f, f);
            inspect(f.params, f);
            inspect([f.pre, f.post, f.body], f);
            for (const alt of f.alternatives) inspect([alt.guard, alt.body], f);
        }
        // Limit local propagation to straight-line code with immutable facts.
        const env = new Map();
        function call(name, values, offset) {
            const callee = defs.get(name);
            if (!callee || !callee.pre.length) return;
            const args = new Map(callee.params.map((p,i) => [p.name,values[i]]));
            for (const [i, predicate] of callee.pre.entries()) {
                const result = constant(predicate, args, () => {});
                if (result === false) {
                    const input = values.map(x => x === unknown ? "?" : JSON.stringify(x)).join(", ");
                    throw located(f, offset, f.name + ": " + name + "(" + input + ") violates requires #" + (i+1));
                }
                if (result === unknown) break;
            }
        }
        call.context = f;
        for (const line of f.body) {
            if (!["const","let","return","eval","assign"].includes(line.kind)) break;
            const result = constant(line.args[0], env, call);
            if (line.kind === "const") env.set(line.value, result);
        }
    }
}
module.exports = {check};
