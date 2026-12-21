"use strict";
// Isolate each method in a fresh process for peak RSS. Verify every timed
// and warm-up result in the parent, independently of the worker.
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {compile, compiler, temporary} = require("../tools/host.cjs");
const {sorted, inserted} = require("./ranking-baselines.cjs");
const n = 16384, warmup = 25, samples = 51, rounds = warmup + samples;
const kinds = ["votes","bursts","longTail"], counts = [10,50];

function feed(kind) {
    let seed = 1297;
    return Array.from({length:n}, (_,i) => {
        seed = seed * 48271 % 2147483647;
        if (kind === "bursts") return i % 1024 + seed % 31 + (i % 127 ? 0 : 1000);
        if (kind === "longTail") return seed % 30 + (seed % 100 < 3 ? seed % 100000 : 0);
        return seed % 15 - 7;
    });
}
function worker(mode, file) {
    const js = {sort:sorted, insertion:inserted}[mode];
    const lib = js ? null : require(file);
    const now = () => Number(process.hrtime.bigint()) / 1000;
    for (const kind of kinds) {
        const scores = feed(kind);
        const saved = mode === "reuse" ? lib.snapshot(scores) : scores;
        for (const k of counts) for (let i=0;i<rounds;i++) {
            const start = now();
            const xs = mode === "fresh" ? lib.snapshot(scores) : saved;
            const copied = now();
            const result = js ? js(xs,k) : lib.tryTop(xs,k);
            const end = now();
            if (!js && !result.ok) throw Error(result.error);
            console.log(JSON.stringify([copied-start,end-start]));
            console.log(JSON.stringify(js ? result : result.indices));
        }
    }
}
const monitor = [
    "import resource, subprocess, sys",
    "subprocess.run(sys.argv[1:], check=True)",
    "print(resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss)"
].join("\n");
function median(values) {
    return Number(values.sort((a,b)=>a-b)[Math.floor(values.length/2)].toFixed(2));
}
function measure(command, fresh) {
    const output = execFileSync("python3",["-c",monitor,...command],{encoding:"utf8",timeout:120000});
    const lines = output.trim().split("\n").map(line=>JSON.parse(line));
    const peakKiB = lines.pop();
    assert.ok(peakKiB > 0);
    const rows = [];
    let at = 0;
    for (const kind of kinds) for (const k of counts) {
        const expected = sorted(feed(kind), k);
        const copies = [], totals = [];
        for (let i=0;i<rounds;i++) {
            const [copy,total] = lines[at++];
            assert.ok(total>=copy && copy>=0);
            assert.deepEqual(lines[at++],expected,kind+" / "+k+" / "+i);
            if (i>=warmup) { copies.push(copy); totals.push(total); }
        }
        rows.push({kind,k,medianUs:median(totals),...(fresh ? {snapshotUs:median(copies)} : {})});
    }
    assert.equal(at,lines.length);
    return {peakKiB,rows};
}
function run(dir, sdk, baseline) {
    if (!sdk || process.platform !== "linux") throw Error("usage on Linux: node benchmarks/feeds.cjs SDK [BASELINE_SDK]");
    const lib = path.join(dir,"ranking.cjs");
    fs.writeFileSync(lib,compile(path.join(__dirname,"../std/Ranking.am"),compiler,"library"));
    const methods = {};
    for (const mode of ["sort","insertion","fresh","reuse"]) {
        methods[mode] = measure([process.execPath,__filename,"worker",mode,lib],mode==="fresh");
    }
    // Use the same public tryTop API and source even on older SDKs.
    for (const [label,dirName] of [["linux",sdk],["baseline",baseline]]) {
        if (!dirName) continue;
        const binary = path.join(dir,label);
        execFileSync(path.resolve(dirName,"am"),["build",path.join(__dirname,"feeds.am"),binary]);
        for (const mode of ["fresh","reuse"]) {
            methods[label+"_"+mode] = measure([binary,mode,String(n),String(rounds)],mode==="fresh");
        }
    }
    console.log(JSON.stringify({cpu:os.cpus()[0].model,node:process.version,arch:os.arch(),
        n,warmup,samples,methods},null,2));
}
if (process.argv[2]==="worker") worker(process.argv[3],process.argv[4]);
else temporary(dir=>run(dir,process.argv[2],process.argv[3]));
