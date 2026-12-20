"use strict";
// Measure batches through public library interfaces, after process startup.
const { execFileSync } = require("node:child_process");
const { performance } = require("node:perf_hooks");
const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const { temporary } = require("../am.cjs");
const root = path.resolve(process.argv[2] || path.join(__dirname, ".."));
const cli = path.join(root, "am.cjs");
const queries = 100000;
const rounds = 5;
const warmups = 2;
const expected = {};
const functions = ["repeated", "unique"].map(name => {
    const repeated = name === "repeated";
    const data = Array.from({length:512}, (_,i) => Math.floor(i/2) * (repeated ? 1 : 390));
    let state = 7, checksum = 0;
    const keys = new Set();
    for (let i = 0; i < queries; i++) {
        state = repeated ? state * 16807 % 2147483647 : (state + 7919) % queries;
        const key = repeated ? state % 512 : state;
        keys.add(key);
        checksum += data.indexOf(key);
    }
    if (keys.size !== (repeated ? 512 : queries)) throw Error("unexpected key distribution");
    expected[name] = checksum;
    return `function ${name}(seed: int): int {
    const data: Array<int> = ${JSON.stringify(data)};
    let state = seed;
    let checksum = 0;
    let i = 0;
    while (i < ${queries}) {
        state = ${repeated ? "(state * 16807) % 2147483647" : "(state + 7919) % " + queries};
        checksum += indexOf(data, ${repeated ? "state % 512" : "state"});
        i += 1;
    }
    return checksum;
}`;
});
// Like the Rust baseline this assumes sorted input and uses no contracts.
function lowerBoundBatch(state, repeated) {
    const data = Array.from({length:512}, (_,i) => Math.floor(i/2) * (repeated ? 1 : 390));
    let checksum = 0;
    for (let i = 0; i < queries; i++) {
        state = repeated ? state * 16807 % 2147483647 : (state + 7919) % queries;
        const key = repeated ? state % 512 : state;
        let lo = 0, hi = data.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (data[mid] < key) lo = mid + 1;
            else hi = mid;
        }
        checksum += data[lo] === key ? lo : -1;
    }
    return checksum;
}
function measure(fn, checksum) {
    const times = [];
    for (let i = -warmups; i < rounds; i++) {
        const start = performance.now();
        const actual = fn();
        const ms = performance.now() - start;
        if (actual !== checksum) throw Error("returned " + actual + ", expected " + checksum);
        if (i >= 0) times.push(ms);
    }
    return +times.sort((a,b) => a-b)[Math.floor(rounds/2)].toFixed(3);
}
temporary(tmp => {
    const run = (file,...args) => execFileSync(file,args,{cwd:tmp,encoding:"utf8",timeout:90000}).trim();
    const source = path.join(tmp,"batch.am");
    fs.writeFileSync(source, "import std.Search\nuse Search.indexOf\nexport repeated, unique\n" + functions.join("\n"));
    const js = path.join(tmp,"batch.cjs");
    run(process.execPath,cli,"library",source,js);
    run(process.execPath,cli,"python",source,path.join(tmp,"kernels"));
    const native = JSON.parse(run("python3","-c",`
import json, time, statistics, kernels
results = {}
for name, expected in ${JSON.stringify(expected)}.items():
    fn = getattr(kernels, name)
    times = []
    for i in range(-${warmups}, ${rounds}):
        start = time.perf_counter_ns()
        actual = fn(7)
        elapsed = time.perf_counter_ns() - start
        if actual != expected:
            raise ValueError((name, actual, expected))
        if i >= 0:
            times.append(elapsed / 1e6)
    results[name] = round(statistics.median(times), 3)
print(json.dumps(results))`));
    const bin = path.join(tmp, process.platform === "win32" ? "baseline.exe" : "baseline");
    run("rustc","--edition=2024","-O","-C","overflow-checks=yes",path.join(__dirname,"hot.rs"),"-o",bin);
    const [repeated,unique] = run(bin,...[warmups,rounds,expected.repeated,expected.unique].map(String))
        .split(/\s+/).map(Number);
    const lib = require(js);
    const node = {}, javascript = {};
    for (const [name,checksum] of Object.entries(expected)) {
        javascript[name] = measure(() => lowerBoundBatch(7, name === "repeated"), checksum);
        node[name] = measure(() => lib[name](7), checksum);
    }
    console.log(JSON.stringify({platform:process.platform,cpu:os.cpus()[0].model,node:process.version,
        rust:run("rustc","-V"),queries,checksums:expected,warmups,rounds,includesStartup:false,
        handwrittenMedianMs:{rust:{repeated,unique},javascript},checkedMedianMs:{native,node}}, null, 2));
});
