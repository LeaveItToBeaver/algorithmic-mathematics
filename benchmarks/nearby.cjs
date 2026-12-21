"use strict";
// Always compare the complete ordered output of every distinct frame against
// an independent all-pairs scan before collecting timings in fresh processes.
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {temporary} = require("../tools/host.cjs");
const {scene, allPairs} = require("./nearby/reference.cjs");

const [sdk,...flags] = process.argv.slice(2);
if (!sdk || flags.some(f=>!["--quick","--flat"].includes(f)) || process.platform !== "linux") {
    throw Error("usage on Linux: node benchmarks/nearby.cjs SDK [--quick] [--flat]");
}
const quick = flags.includes("--quick"), flat = flags.includes("--flat");
const frames = quick ? 2 : 5, rounds = quick ? 3 : 20;
const sizes = quick ? [256,1024] : [256,512,1024,2048,4096];
const shape = flat ? "flat" : "rows", node = process.execPath;
const run = args => execFileSync(args[0],args.slice(1),{
    encoding:"utf8", timeout:180000, maxBuffer:32*1024*1024
});
const parse = raw => raw.trim().split("\n").map(line=>JSON.parse(line));

// Isolate the flat experiment from the shipped API and compiler. Change only
// the result type and remove the final row allocations in both implementations.
function sourceFile(dir) {
    const source = path.join(__dirname,"nearby/scene.am");
    if (!flat) return source;
    const spatial = fs.readFileSync(path.join(__dirname,"../std/Spatial.am"),"utf8");
    const rows = /Arrays\.chunks\((Arrays\.toInts\(\w+\)), 2\)/g;
    assert.equal(spatial.match(rows)?.length, 2);
    fs.writeFileSync(path.join(dir,"Spatial.am"),spatial
        .replace("Array<Array<int>>","Array<int>").replace(rows,"$1"));
    const file = path.join(dir,"scene.am");
    fs.writeFileSync(file,fs.readFileSync(source,"utf8").replace("import std.Spatial","import Spatial"));
    return file;
}

function buildTargets(dir) {
    const source = sourceFile(dir), cli = path.join(__dirname,"../am.cjs");
    const commands = {}, buildMs = {};
    function build(name, compiler, flags = []) {
        const file = path.join(dir,name + (compiler[0] === node ? ".cjs" : ""));
        const start = process.hrtime.bigint();
        run([...compiler,"build",source,file,...flags]);
        buildMs[name] = Number(process.hrtime.bigint()-start)/1e6;
        commands[name] = compiler[0] === node ? [node,file] : [file];
    }
    build("nodeChecked",[node,cli]);
    build("nodeTrusted",[node,cli],["--trust-variants"]);
    build("linuxChecked",[path.resolve(sdk,"am")]);
    commands.handwrittenJS = [node,path.join(__dirname,"nearby/reference.cjs")];
    buildMs.handwrittenJS = null;
    return {commands,buildMs};
}

// One wrapper per timed child, so the high-water mark excludes the build,
// the independent oracle and the serialization of the preflight results.
const monitor = [
    "import resource, subprocess, sys",
    "subprocess.run(sys.argv[1:], check=True)",
    "print(resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss)"
].join("\n");
function measure(command, inputs, lengths) {
    const [us,actual,peakKiB] = parse(run(["python3","-c",monitor,...command,...inputs,String(rounds),shape]));
    assert.ok(peakKiB > 0 && us.length === frames*rounds && us.every(x=>Number.isFinite(x) && x>=0));
    assert.deepEqual(actual,Array(rounds).fill(lengths).flat());
    us.sort((a,b)=>a-b);
    const p = k => us[Math.ceil(us.length*k/100)-1];
    return {peakKiB,p50Us:p(50),p95Us:p(95),p99Us:p(99)};
}

temporary(dir=>{
    const {commands,buildMs} = buildTargets(dir);
    const cases = [];
    for (const count of sizes) {
        for (const layout of ["uniform","clustered"]) {
            const inputs = [String(count),layout,String(frames)];
            const expected = [], pairsPerFrame = [];
            for (let t=0; t<frames; t++) {
                const [xs,ys] = scene(count,layout,t);
                const pairs = allPairs(xs,ys);
                expected.push([...xs],[...ys],flat ? pairs.flat() : pairs);
                pairsPerFrame.push(pairs.length);
            }
            for (const [name,command] of Object.entries(commands)) {
                const actual = parse(run([...command,...inputs,"0",shape]));
                assert.deepEqual(actual,expected,name+" "+inputs+" positions or ordered pairs differ");
            }
            cases.push({count,layout,pairsPerFrame,results:{}});
        }
    }
    const names = Object.keys(commands);
    for (const item of cases) {
        const {count,layout,pairsPerFrame,results} = item;
        for (const name of names) {
            results[name] = measure(commands[name],[String(count),layout,String(frames)],
                pairsPerFrame.map(n=>flat ? n*2 : n));
        }
        names.push(names.shift());
    }
    console.log(JSON.stringify({cpu:os.cpus()[0].model,os:os.platform()+" "+os.arch(),node:process.version,
        shape,radius:8,frames,rounds,warmup:frames,samples:frames*rounds,buildMs,cases},null,2));
});
