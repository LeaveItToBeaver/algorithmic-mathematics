"use strict";
// Whole-process measurements. Compile once per backend and rotate the start
// order. An optional earlier SDK gives an apples-to-apples local comparison.
const {execFileSync} = require("node:child_process");
const {performance} = require("node:perf_hooks");
const {temporary} = require("../tools/host.cjs");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");

const [sdk, baseline] = process.argv.slice(2);
if (!sdk) throw new Error("usage: node benchmarks/arithmetic.cjs SDK [earlier-SDK]");
const run = (file, ...args) => execFileSync(file, args, {encoding:"utf8", timeout:60000}).trim();
const input = path.join(__dirname, "arithmetic.am");
const n = Number(fs.readFileSync(input, "utf8").match(/print\(checksum\((\d+)\)\)/)[1]);
// Every 97 terms sum to 97*48. Only evaluate the remainder.
let expected = Math.floor(n/97) * 97 * 48;
for (let i=0; i<n%97; i++) expected += (i*17+3)%97;

temporary(dir => {
    const node = process.execPath;
    const js = path.join(dir, "loop.cjs");
    run(node, path.resolve(__dirname, "../am.cjs"), "build", input, js);
    const commands = {node:[node, js]};
    function build(name, home) {
        const binary = path.join(dir, name);
        run(path.resolve(home, "am"), "build", input, binary);
        commands[name] = [binary];
    }
    build("linuxX64", sdk);
    if (baseline) build("baselineX64", baseline);
    const names = Object.keys(commands);
    const samplesMs = Object.fromEntries(names.map(name => [name, []]));
    for (let round=0; round<=5; round++) {
        for (let j=0; j<names.length; j++) {
            const name = names[(round+j)%names.length];
            const start = performance.now();
            const actual = run(...commands[name]);
            const elapsed = performance.now()-start;
            if (actual !== String(expected)) throw new Error(name + " checksum " + actual + " != " + expected);
            if (round) samplesMs[name].push(+elapsed.toFixed(3));
        }
    }
    const medianMs = Object.fromEntries(names.map(name => [name, [...samplesMs[name]].sort((a,b)=>a-b)[2]]));
    console.log(JSON.stringify({iterations:n, checksum:expected, platform:process.platform, arch:process.arch,
        cpu:os.cpus()[0].model, node:process.version, includesStartup:true, medianMs, samplesMs}, null, 2));
});
