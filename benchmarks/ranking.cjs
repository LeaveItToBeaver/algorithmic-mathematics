"use strict";
// Public library calls. Include validation, snapshots, selection and output.
// Compare the same items and stable ties. No tuning, no trusted variants.
const {performance} = require("node:perf_hooks");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {compile, compiler, temporary} = require("../tools/host.cjs");

function sorted(xs, k) {
    return xs.map((x, i) => i).sort((i,j) => xs[j]-xs[i] || i-j).slice(0,k);
}
// Specialized insertion baseline, without input checks.
function inserted(xs, k) {
    const order = [];
    for (let i = 0; i < xs.length; ++i) {
        if (order.length === k && xs[i] <= xs[order[k-1]]) continue;
        let j = Math.min(k-1, order.length);
        while (j && xs[order[j-1]] < xs[i]) {
            order[j] = order[j-1];
            j--;
        }
        order[j] = i;
    }
    return order;
}
function fixture(n, kind) {
    let seed = 0x123456;
    const xs = Array.from({length:n}, (_,i) => {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        if (kind === "ties") return seed % 7;
        if (kind === "rising") return (seed % 11) + i;
        return seed >>> 10;
    });
    if (kind === "ascending") xs.sort((a,b) => a-b);
    if (kind === "descending") xs.sort((a,b) => b-a);
    return xs;
}
function benchmark(lib, n, k, kind) {
    const xs = fixture(n,kind);
    const methods = [lib.top, lib.insertionTop, lib.heapTop, sorted, inserted];
    const expected = sorted(xs,k);
    for (const fn of methods) assert.deepEqual(fn(xs,k), expected);
    const times = methods.map(() => []);
    const repeats = Math.ceil(32768/n);
    const sums = methods.map(() => 0);
    // Rotate measurement order, warm up four batches, then report medians.
    for (let round=0;round<15;round++) {
        for (let j=0;j<methods.length;j++) {
            const i = (round+j)%methods.length;
            let sum = 0;
            const start = performance.now();
            for (let rep=0;rep<repeats;++rep) {
                const result = methods[i](xs,k);
                for (const id of result) sum += id;
            }
            const elapsed = performance.now()-start;
            if (round>=4) times[i].push(elapsed*1000/repeats);
            sums[i] += sum;
        }
    }
    assert.ok(sums.every(sum => sum === sums[0]));
    const [amlangUs, amInsertionWithFallbackUs, amHeapUs, jsSortUs, jsInsertUs] = times.map(samples =>
        Number(samples.sort((a,b) => a-b)[5].toFixed(2)));
    return {n,k,kind,amlangUs,amInsertionWithFallbackUs,amHeapUs,jsSortUs,jsInsertUs,checksum:sums[0]};
}
temporary(dir => {
    // Export private candidates only in the temporary benchmark module.
    // All three pay the same typed JS boundary and fresh snapshot cost.
    const std = path.join(__dirname, "../std");
    const src = path.join(dir, "Ranking.am");
    const source = fs.readFileSync(path.join(std, "Ranking.am"), "utf8");
    fs.writeFileSync(src, source.replace(/^export .+$/m, "export top, insertionTop, heapTop"));
    fs.copyFileSync(path.join(std, "RankingHeap.am"), path.join(dir, "RankingHeap.am"));
    const file = path.join(dir, "ranking.cjs");
    fs.writeFileSync(file, compile(src, compiler, "library"));
    const lib = require(file);
    const rows = [];
    for (const n of [1024,16384]) for (const k of [10,50]) {
        for (const kind of ["random","ties","ascending","descending","rising"]) {
            rows.push(benchmark(lib,n,k,kind));
        }
    }
    console.log(JSON.stringify({node:process.version,flags:process.execArgv,cpu:os.cpus()[0].model,
        platform:process.platform,arch:process.arch,medianOf:11,rows},null,2));
});
