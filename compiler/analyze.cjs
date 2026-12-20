"use strict";
// Optional analysis over the same checked IR as the native emitter. Never run
// arbitrary AMLang to decide a predicate. Unknown facts leave the guard intact.
const unknown = Symbol("unknown");
function constant(e, env, calls) {
    const {kind:k, value:v, args:a, ty} = e;
    const sub = i => constant(a[i], env, calls);
    switch (k) {
        case "literal":
            if (ty === "Bool") return v === "true";
            if (ty === "String") return unknown;
            return ty === "Z" && Number.isSafeInteger(Number(v)) ? Number(v) : unknown;
        case "var": return env.has(v) ? env.get(v) : unknown;
        case "array": {
            if (!ty.startsWith("List:")) return unknown;
            const values = a.map(x => constant(x, env, calls));
            return values.includes(unknown) ? unknown : values;
        }
        case "check": {
            const x = sub(0);
            if (x === unknown || (ty === "N" && x < 0)) return unknown;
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
            return Number.isSafeInteger(n) ? n : unknown;
        }
        case "call": {
            const args = a.map(x => constant(x, env, calls));
            if (v === "len" && Array.isArray(args[0])) return args[0].length;
            if (v === "half" && args[0] !== unknown) return Math.floor(args[0] / 2);
            calls(v,args);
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
            throw new Error(context + ": strict mode requires a concrete type for " + (node.value || node.name || node.kind));
        if (node.args) inspect(node.args, context);
    }
    for (const f of defs.values()) {
        if (strict) {
            if (f.name !== program.entry) inspect(f, f.name);
            inspect(f.params, f.name);
            inspect([f.pre, f.post, f.body], f.name);
            for (const alt of f.alternatives) inspect([alt.guard, alt.body], f.name + "." + alt.name);
        }
        // Limit local propagation to straight-line code with immutable facts.
        const env = new Map();
        function call(name, values) {
            const callee = defs.get(name);
            if (!callee || !callee.pre.length) return;
            const args = new Map(callee.params.map((p,i) => [p.name,values[i]]));
            for (const [i, predicate] of callee.pre.entries()) {
                const result = constant(predicate, args, () => {});
                if (result === false) {
                    const input = values.map(x => x === unknown ? "?" : JSON.stringify(x)).join(", ");
                    throw new Error(f.name + ": " + name + "(" + input + ") violates requires #" + (i+1));
                }
                if (result === unknown) break;
            }
        }
        for (const line of f.body) {
            if (!["const","let","return","eval","assign"].includes(line.kind)) break;
            const result = constant(line.args[0], env, call);
            if (line.kind === "const") env.set(line.value, result);
        }
    }
}
module.exports = {check};
