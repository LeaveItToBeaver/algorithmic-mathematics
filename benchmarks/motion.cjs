"use strict";
// Fixed-step updates, with no timing thresholds. Compare all four arrays
// against a closed-form solution independent of the per-tick collision code.
const {execFileSync} = require("node:child_process");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const {temporary} = require("../tools/host.cjs");
const [sdk, baseline] = process.argv.slice(2);
if (!sdk) throw Error("usage: node benchmarks/motion.cjs SDK [boxed-SDK]");
const source = path.resolve(__dirname, "../examples/arena/simulate.am");
const bodies = 4096, warmup = 24, frames = 120, ticks = frames + warmup, rounds = 3;
const run = (file, ...args) => execFileSync(file, args, {encoding:"utf8", timeout:60000, maxBuffer:4*1024*1024});

function fold(start, speed, wall, t) {
    const period = 2 * wall;
    const phase = ((start + t * speed) % period + period) % period;
    const position = Math.min(phase, period - phase);
    // An exact hit points inward on the next tick.
    if (phase === 0) return [position, Math.abs(speed)];
    if (phase === wall) return [position, -Math.abs(speed)];
    return [position, phase < wall ? speed : -speed];
}
function expected(n, t) {
    const x = [], y = [], vx = [], vy = [];
    let checksum = 0;
    for (let i=0; i<n; i++) {
        [x[i],vx[i]] = fold((37*i+17)%1025, 1+(i*13)%23, 1024, t);
        [y[i],vy[i]] = fold((83*i+5)%769, (i*7)%19-19, 768, t);
        checksum += (x[i]+1024*y[i])*(i+1);
    }
    return [x,y,vx,vy,checksum];
}
function measure(cmd, mode, n, t, state) {
    const raw = run(...cmd, String(n), String(t), mode);
    const [times,...actual] = raw.trim().split("\n").map(line=>JSON.parse(line));
    assert.deepEqual(actual, state, cmd.join(" ")+" "+mode+" state mismatch");
    assert.equal(times.length, mode === "frames" ? t : 1);
    assert.ok(times.every(v=>Number.isSafeInteger(v) && v>=0));
    return times;
}
function stats(samples) {
    const sorted = [...samples].sort((a,b)=>a-b);
    const percentile = p=>sorted[Math.ceil(samples.length*p/100)-1];
    return {count:samples.length, median:percentile(50), p95:percentile(95), p99:percentile(99), max:sorted.at(-1)};
}

temporary(dir=>{
    const node = process.execPath;
    const js = path.join(dir,"simulation.cjs");
    run(node, path.resolve(__dirname,"../am.cjs"), "build", source, js);
    const targets = {node:[node,js], handwrittenJS:[node,path.join(__dirname,"motion-reference.cjs")]};
    function build(name, root) {
        const file = path.join(dir,name);
        run(path.resolve(root,"am"), "build", source, file);
        targets[name] = [file];
    }
    build("linuxX64",sdk);
    if (baseline) build("baselineX64",baseline);
    const names = Object.keys(targets);
    const state = expected(bodies,ticks);
    const data = {};
    for (const name of names) {
        data[name] = {frames:[],scalar:[]};
        for (const t of [1,2,17,73]) measure(targets[name],"frames",83,t,expected(83,t));
    }
    for (let round=0; round<rounds; round++) {
        for (let j=0; j<names.length; j++) {
            const name = names[(round+j)%names.length];
            const sample = data[name];
            sample.frames.push(...measure(targets[name],"frames",bodies,ticks,state).slice(warmup));
            if (name !== "handwrittenJS") sample.scalar.push(...measure(targets[name],"scalar",bodies,ticks,state));
        }
    }
    const results = {};
    for (const [name,d] of Object.entries(data)) {
        results[name] = {tickUs:stats(d.frames)};
        if (d.scalar.length) results[name].scalarBatchUs = d.scalar;
    }
    console.log(JSON.stringify({bodies,ticks,warmup,frames,rounds,checksum:state.at(-1),
        cpu:os.cpus()[0].model, node:process.version, results},null,2));
});
