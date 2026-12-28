"use strict";
// Executed in a time-limited subprocess. Only run trusted compiler output.
const fs = require("node:fs");
const { performance } = require("node:perf_hooks");

const widths = require("./widths.cjs");
const wideProbes = new Map([
    ["i64", ["-9223372036854775808","9223372036854775807","-9007199254740993","9007199254740993"]],
    ["u64", ["0","18446744073709551615","9007199254740992","9007199254740993"]]
]);
function decimal(_, x) { return typeof x === "bigint" ? String(x) : x; }
function generatedInt(ty, value) {
    if (ty === "N" || ty === "u64") return Math.abs(value);
    const bounds = widths.get(ty);
    if (!bounds) return value;
    const [lo, hi] = bounds;
    return Math.max(lo, Math.min(hi, value));
}
function generated(types) {
    if (types.includes("IntBuffer")) return scenes(types);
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
            const sequences = types.map(ty => {
                if (!ty.startsWith("List:")) return null;
                const item = ty.slice(5);
                return item === "Z" ? data : data.map(x => generatedInt(item, x));
            });
            for (let k = 0; k < probes.length; k++) {
                let index = 0;
                out.push(types.map((ty, i) => {
                    if (sequences[i]) return sequences[i];
                    const v = probes[(k + index++) % probes.length];
                    if (ty === "Bool") return v % 2 === 0;
                    const extremes = wideProbes.get(ty);
                    if (extremes && n === 0 && k < extremes.length)
                        return extremes[(k + pattern * (index-1)) % extremes.length];
                    const bounds = widths.get(ty);
                    if (bounds && n === 0 && k < 2) return bounds[k];
                    return generatedInt(ty, v);
                }));
            }
        }
    }
    return out;
}

// Bodies for algorithms over parallel buffers. Each sequence parameter is one
// coordinate axis of the same bodies, so all of them have the same length.
// The layouts are a uniform spread with negative values, clusters with
// duplicates, points on and beside multiples of 4, a dense line and mixed
// signs. Scalars such as a radius take small values.
function scenes(types) {
    const sizes = [0,1,2,3,4,5,8,9,16,17,32,33,64,65];
    const scalars = [0,1,2,3,4,5,8,16];
    const layouts = [
        (i, n, axis) => (i * (29 + 24 * axis) + 3 + 7 * axis) % (2 * n + 7) - n - 3,
        (i, n, axis) => (i % 3) * (40 - 23 * axis) + Math.floor(i / 3) % 3,
        (i, n, axis) => ((i * 5 + 3 * axis) % 6) * 4 + [-1, 0, 0, 1][(i + axis) % 4],
        (i, n, axis) => axis % 2 ? i % 2 : i + Math.floor(i / 2),
        (i, n, axis) => (i * 13 + 7 * axis + 7) % 19 - 9
    ];
    const out = [];
    for (const n of sizes) {
        for (const layout of layouts) {
            for (let k = 0; k < scalars.length; k++) {
                let axis = 0;
                let index = 0;
                out.push(types.map(ty => {
                    if (ty === "IntBuffer" || ty.startsWith("List:")) {
                        const a = axis++;
                        const item = ty === "IntBuffer" ? "Z" : ty.slice(5);
                        return Array.from({ length: n }, (_, i) => generatedInt(item, layout(i, n, a)));
                    }
                    const v = scalars[(k + index++) % scalars.length];
                    return ty === "Bool" ? v % 2 === 0 : v;
                }));
            }
        }
    }
    return out;
}

// Enumerate exactly the product specified by the caller, never an implicit sample.
function* domainRows(domains, arity) {
    if (!Array.isArray(domains) || domains.length !== arity ||
        domains.some(d => !Array.isArray(d) || !d.length)) throw new Error("one nonempty domain per parameter required");
    let count = 1;
    for (const d of domains) {
        count *= d.length;
        if (count > 100000) throw new Error("domain exceeds 100000 combinations");
    }
    // Advance the last parameter first, preserving the first counterexample.
    for (let i = 0; i < count; i++) {
        const row = new Array(arity);
        let index = i;
        for (let k = arity - 1; k >= 0; k--) {
            const d = domains[k];
            row[k] = d[index % d.length];
            index = Math.floor(index / d.length);
        }
        yield row;
    }
}
// Preserve the array-returning helper for callers that need the whole product.
function exhaustive(domains, arity) {
    return Array.from(domainRows(domains, arity));
}
// Results agree when scalars are equal or arrays have equal elements at every
// depth, as in the checked dispatcher.
function same(a, b) {
    if (a === b) return true;
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => same(x, b[i]));
}
// Entries of the first list that the second lacks, counting repeats.
function without(xs, ys) {
    const counts = new Map();
    for (const y of ys) {
        const key = JSON.stringify(y, decimal);
        counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return xs.filter(x => {
        const key = JSON.stringify(x, decimal);
        const left = counts.get(key) ?? 0;
        counts.set(key, left - 1);
        return left <= 0;
    });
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
        if (same(actual, expected)) return null;
        // For lists such as pairs, also name what each side lacks. Two empty
        // differences mean the same entries in another order.
        if (!Array.isArray(expected) || !Array.isArray(actual)) return {expected, actual};
        return {expected, actual, missing: without(expected, actual), unexpected: without(actual, expected)};
    } catch (e) { return {expected, error: e.message}; }
}
// Candidates closer to zero, nearest to zero first.
function simpler(x) {
    if (typeof x === "string") {
        const n = BigInt(x);
        const abs = m => m < 0n ? -m : m;
        return [...new Set([0n, 1n, -1n, n/2n, n+(n<0n?1n:-1n)])]
            .filter(m => abs(m) < abs(n)).map(String);
    }
    if (!Number.isSafeInteger(x)) return [];
    return [...new Set([0, 1, -1, Math.trunc(x / 2), x - Math.sign(x)])]
        .filter(n => Math.abs(n) < Math.abs(x)).sort((a, b) => Math.abs(a) - Math.abs(b));
}
// Shrink the JSON row while the candidate still disagrees, within a fixed
// number of attempts. Sequences of equal length are parallel columns, so a cut
// at index k removes body k from each of them. Then cut single sequences,
// move scalars toward zero, shift whole sequences toward zero and simplify
// their elements. Repeat while anything changes.
function shrink(f, alt, initial, prepare) {
    let row = initial;
    let budget = 512;
    function attempt(i, value) {
        const next = row.slice();
        next[i] = value;
        return accept(next);
    }
    function accept(next) {
        if (budget <= 0) return false;
        budget--;
        let args;
        try { args = prepare(f.types, next); } catch { return false; }
        if (!failure(f, alt, args)) return false;
        row = next;
        return true;
    }
    function cut(columns) {
        let progress = false;
        for (let width = row[columns[0]].length; width && budget > 0; width = Math.floor(width / 2)) {
            let start = 0;
            while (start + width <= row[columns[0]].length && budget > 0) {
                const next = row.slice();
                for (const i of columns) next[i] = [...row[i].slice(0, start), ...row[i].slice(start + width)];
                if (accept(next)) progress = true;
                else start += width;
            }
        }
        return progress;
    }
    let progress = true;
    while (progress && budget > 0) {
        progress = false;
        const columns = new Map();
        row.forEach((x, i) => {
            if (Array.isArray(x) && x.length) columns.set(x.length, [...(columns.get(x.length) ?? []), i]);
        });
        for (const group of columns.values()) if (group.length > 1 && cut(group)) progress = true;
        for (let i = 0; i < row.length; i++) if (Array.isArray(row[i]) && cut([i])) progress = true;
        for (let i = 0; i < row.length; i++) {
            if (typeof row[i] === "number" || typeof row[i] === "string") {
                for (const n of simpler(row[i])) if (attempt(i, n)) { progress = true; break; }
            }
            if (!Array.isArray(row[i]) || !row[i].length) continue;
            if (row[i].every(Number.isSafeInteger)) {
                const low = row[i].reduce((a, b) => Math.min(a, b));
                const high = row[i].reduce((a, b) => Math.max(a, b));
                const shift = low > 0 ? low : high < 0 ? high : 0;
                if (shift && attempt(i, row[i].map(x => x - shift))) progress = true;
            }
            for (let j = 0; j < row[i].length; j++) {
                for (const n of simpler(row[i][j])) {
                    const values = row[i].slice();
                    values[j] = n;
                    if (attempt(i, values)) { progress = true; break; }
                }
            }
        }
    }
    return {args: row, ...failure(f, alt, prepare(f.types, row))};
}
// Fold scalar and list results into a number so timed work stays observable.
function digest(value) {
    if (typeof value === "bigint") return Number(BigInt.asIntN(32, value ^ (value >> 32n)));
    if (!Array.isArray(value)) return Number(value);
    let hash = value.length;
    for (const x of value) hash = (Math.imul(hash, 31) + digest(x)) | 0;
    return hash;
}

// Repeat the rows in each batch for about 10 ms of reference work, at most
// 2048 calls and at least one pass. Large inputs such as scenes with hundreds
// of bodies would otherwise spend minutes on timing alone.
function repeats(rows, run) {
    const start = performance.now();
    for (const args of rows) digest(run(...args));
    const pass = Math.max(performance.now() - start, 0.001);
    return Math.max(1, Math.min(Math.ceil(2048 / rows.length), Math.ceil(10 / pass)));
}
// Compare the same eligible rows. Include the guard, exclude input preparation.
// Use multiple samples and consume results so work stays observable. Both
// sides use the same repeats, so their sinks must agree.
function measure(rows, run, loops) {
    const times = [];
    let sink = 0;
    for (let sample = 0; sample < 7; sample++) {
        const start = performance.now();
        for (let round = 0; round < loops; round++) {
            for (const args of rows) sink ^= digest(run(...args));
        }
        if (sample >= 2) times.push((performance.now() - start) * 1e6 / (rows.length * loops));
    }
    return {medianNs: Math.round(times.sort((a,b) => a-b)[2]), sink};
}
function compete({families, prepare}, name, inputs, verify) {
    const f = families.get(name);
    if (!f) throw new Error("unknown algorithm " + name + ". Available: " + [...families.keys()].join(", "));
    if (!f.variants.length) throw new Error("no variants for " + name);
    const rows = verify ? domainRows(inputs, f.types.length) : (inputs ?? generated(f.types));
    if (!verify && (!Array.isArray(rows) || !rows.length)) throw new Error("expected a nonempty JSON array of argument tuples");
    const report = {algorithm:name, mode:verify ? "finite domain" : "differential test",
        cases:0, excluded:0, variants:[], ok:true};
    // Evaluate the reference once per row. Keep only the first failing input
    // per variant and, for timed runs only, the arguments needed for repeats.
    const checks = f.variants.map(alt => ({alt, result:{name:alt.name, eligible:0}, samples:[]}));
    for (const row of rows) {
        report.cases++;
        if (!Array.isArray(row)) throw new Error("each case must be an array of arguments");
        const args = prepare(f.types, row);
        try { f.validate(...args); }
        catch (e) {
            if (!e.message.startsWith(name + " failed requires")) throw e;
            report.excluded++;
            continue;
        }
        let expected;
        try { expected = f.reference(...args); }
        catch (e) { throw new Error("reference failed on " + JSON.stringify(row) + ": " + e.message); }
        for (const check of checks) {
            if (check.failed) continue;
            const {alt, result, samples} = check;
            try {
                if (!alt.guard(...args)) continue;
                result.eligible++;
                if (!verify) samples.push(args);
                if (same(alt.run(...args), expected)) continue;
            } catch { /* shrink guard errors and candidate errors as well */ }
            check.failed = row;
            samples.length = 0;
        }
    }
    if (report.cases === report.excluded) throw new Error("no inputs satisfy the preconditions");
    for (const {alt, result, samples, failed} of checks) {
        if (failed) result.counterexample = shrink(f, alt, failed, prepare);
        if (failed || !result.eligible) {
            report.ok = false;
            result.status = result.counterexample ? "disagreed" : "uncovered";
        } else {
            result.status = "matched";
            if (!verify) {
                const loops = repeats(samples, f.reference);
                const ref = measure(samples, f.reference, loops);
                const candidate = measure(samples, (...args) => alt.guard(...args) ? alt.run(...args) : f.reference(...args), loops);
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
        console.log(JSON.stringify(report, decimal, 2));
        if (!report.ok) process.exitCode = 1;
    } catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { compete, exhaustive, generated };
