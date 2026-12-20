"use strict";
// Whole-process, same answers, inclusive of process startup. Never a CI speed gate.
const { temporary } = require("../am.cjs");
const { execFileSync } = require("node:child_process");
const { performance } = require("node:perf_hooks");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");

const node = process.execPath;
const cli = path.resolve(__dirname, "../am.cjs");
const run = (file, ...args) => execFileSync(file, args, {encoding:"utf8",timeout:60000}).trim();
temporary(tmp => {
    const trials = [];
    const bin = name => path.join(tmp, name + (process.platform === "win32" ? ".exe" : ""));
    const input = path.join(tmp,"search.am");
    const data = Array.from({length:512}, (_,i) => Math.floor(i/2));
    const source = fs.readFileSync(path.join(__dirname,"search.am"),"utf8");
    fs.writeFileSync(input,source.replace("[0]; // replaced by the harness",JSON.stringify(data)+";"));
    run("rustc", "--edition=2024", "-O", "-C", "overflow-checks=yes", path.join(__dirname,"search.rs"), "-o",bin("rust"));
    trials.push(["rust partition_point",[bin("rust")]],["js lower bound",[node,path.join(__dirname,"search.cjs")]]);
    for (const flag of [[],["--trust-variants"]]) {
        const mode = flag.length ? "trusted" : "checked";
        const js = path.join(tmp, mode + ".cjs");
        run(node,cli,"build",input,js,...flag);
        run(node,cli,"native",input,bin(mode),...flag);
        trials.push(["AMLang node " + mode,[node,js]],["AMLang native " + mode,[bin(mode)]]);
    }
    const expected = run(...trials[0][1]);
    const results = Object.fromEntries(trials.map(([name]) => [name, []]));
    // Rotate the start position to distribute drift across targets.
    for (let round = -1; round < 6; round++) {
        for (let i = 0; i < trials.length; i++) {
            const [name,cmd] = trials[(i + round + trials.length) % trials.length];
            const start = performance.now();
            const answer = run(...cmd);
            const elapsed = performance.now() - start;
            if (answer !== expected) throw new Error(name + " returned " + answer + ", expected " + expected);
            if (round >= 0) results[name].push(elapsed);
        }
    }
    console.log(JSON.stringify({platform:process.platform,cpu:os.cpus()[0].model,node:process.version,
        rust:run("rustc","-V"),checksum:expected,queries:100000,includesStartup:true,
        medianMs:Object.fromEntries(Object.entries(results).map(([name,times]) => {
            times.sort((x,y) => x-y);
            return [name,+(0.5*(times[2]+times[3])).toFixed(3)];
        }))}, null, 2));
});
