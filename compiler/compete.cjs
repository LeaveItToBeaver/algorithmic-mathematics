"use strict";
// Executed in a time-limited subprocess. Only run trusted compiler output.
const fs = require("node:fs");
const { performance } = require("node:perf_hooks");

function generated(types) {
    const sizes = [0,1,2,3,7,8,9,15,16,17,31,32,33,64,127,256,1024,4096];
    const out = [];
    for (const n of sizes) {
        for (let pattern = 0; pattern < 4; pattern++) {
            const data = Array.from({ length: n }, (_, i) => {
                if (pattern === 1) return Math.floor(i / 3);
                if (pattern === 2) return n - i;
                if (pattern === 3) return ((i * 13 + 7) % 19) - 9;
                return i - Math.floor(n / 2);
            });
            const probes = [0, 1, -1, n, n + 1, data[0] ?? 0, data[n-1] ?? 0, data[n>>1] ?? 0];
            for (let k = 0; k < probes.length; k++) {
                let index = 0;
                out.push(types.map(ty => {
                    if (ty === "List:Z") return data;
                    const v = probes[(k + index++) % probes.length];
                    if (ty === "Bool") return v % 2 === 0;
                    return ty === "N" ? Math.abs(v) : v;
                }));
            }
        }
    }
    return out;
}

// Enumerate exactly the product specified by the caller, never an implicit sample.
function exhaustive(domains, arity) {
    if (!Array.isArray(domains) || domains.length !== arity ||
        domains.some(d => !Array.isArray(d) || !d.length)) throw new Error("one nonempty domain per parameter required");
    let rows = [[]];
    for (const d of domains) {
        if (d.length * rows.length > 100000) throw new Error("domain exceeds 100000 combinations");
        rows = rows.flatMap(row => d.map(value => [...row, value]));
    }
    return rows;
}
function failure(f, alt, args) {
    let expected;
    try {
        f.validate(...args);
        expected = f.reference(...args);
    } catch { return null; }
    try {
        if (!alt.guard(...args)) return null;
        const actual = alt.run(...args);
        return actual === expected ? null : {expected, actual};
    } catch (e) { return {expected, error: e.message}; }
}
function shrink(f, alt, initial, prepare) {
    let row = initial;
    let budget = 256;
    function tryValue(i, candidate) {
        const next = row.slice();
        next[i] = candidate;
        if (budget-- <= 0) return false;
        let args;
        try { args = prepare(f.types, next); } catch { return false; }
        if (!failure(f, alt, args)) return false;
        row = args;
        return true;
    }
    for (let i = 0; i < row.length && budget > 0; i++) {
        if (Array.isArray(row[i])) {
            for (let width = row[i].length; width && budget > 0; width = Math.floor(width / 2)) {
                let start = 0;
                while (start + width <= row[i].length && budget > 0) {
                    if (!tryValue(i, [...row[i].slice(0,start), ...row[i].slice(start + width)])) start += width;
                }
            }
        } else if (typeof row[i] === "number") {
            for (const n of [0,1,-1]) if (Math.abs(n) < Math.abs(row[i]) && tryValue(i,n)) break;
        }
    }
    return {args: row, ...failure(f, alt, row)};
}

// Compare the same eligible rows. Include the guard, exclude input preparation.
// Use multiple samples and consume results so work stays observable.
function measure(rows, run) {
    const times = [];
    let sink = 0;
    const loops = Math.max(1, Math.ceil(2048 / rows.length));
    for (let sample = 0; sample < 7; sample++) {
        const start = performance.now();
        for (let round = 0; round < loops; round++) {
            for (const args of rows) sink ^= Number(run(...args));
        }
        if (sample >= 2) times.push((performance.now() - start) * 1e6 / (rows.length * loops));
    }
    return {medianNs: Math.round(times.sort((a,b) => a-b)[2]), sink};
}
function compete({families, prepare}, name, inputs, verify) {
    const f = families.get(name);
    if (!f) throw new Error("unknown algorithm " + name + ". Available: " + [...families.keys()].join(", "));
    if (!f.variants.length) throw new Error("no variants for " + name);
    const rows = verify ? exhaustive(inputs, f.types.length) : (inputs ?? generated(f.types));
    if (!Array.isArray(rows) || !rows.length) throw new Error("expected a nonempty JSON array of argument tuples");
    const report = {algorithm:name, mode:verify ? "finite domain" : "differential test",
        cases:rows.length, excluded:0, variants:[], ok:true};
    const valid = [];
    for (const row of rows) {
        if (!Array.isArray(row)) throw new Error("each case must be an array of arguments");
        const args = prepare(f.types, row);
        try { f.validate(...args); }
        catch (e) {
            if (!e.message.startsWith(name + " failed requires")) throw e;
            report.excluded++;
            continue;
        }
        try { valid.push({args, expected:f.reference(...args)}); }
        catch (e) { throw new Error("reference failed on " + JSON.stringify(row) + ": " + e.message); }
    }
    if (!valid.length) throw new Error("no inputs satisfy the preconditions");
    for (const alt of f.variants) {
        const eligible = [];
        const result = {name:alt.name, eligible:0};
        for (const {args, expected} of valid) {
            try {
                if (!alt.guard(...args)) continue;
                eligible.push(args);
                if (alt.run(...args) === expected) continue;
            } catch { /* shrink guard errors and candidate errors as well */ }
            result.counterexample = shrink(f, alt, args, prepare);
            break;
        }
        result.eligible = eligible.length;
        if (result.counterexample || !eligible.length) {
            report.ok = false;
            result.status = result.counterexample ? "disagreed" : "uncovered";
        } else {
            result.status = "matched";
            if (!verify) {
                const ref = measure(eligible, f.reference);
                const candidate = measure(eligible, (...args) => alt.guard(...args) ? alt.run(...args) : f.reference(...args));
                if (ref.sink !== candidate.sink) throw new Error("inconsistent timing run");
                result.referenceNs = ref.medianNs;
                result.guardedNs = candidate.medianNs;
            }
        }
        report.variants.push(result);
    }
    return report;
}
if (require.main === module) {
    const [modulePath,name,mode,input] = process.argv.slice(2);
    try {
        const data = input ? JSON.parse(fs.readFileSync(input, "utf8")) : undefined;
        const report = compete(require(modulePath), name, data, mode === "verify");
        console.log(JSON.stringify(report, null, 2));
        if (!report.ok) process.exitCode = 1;
    } catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { compete, exhaustive };
