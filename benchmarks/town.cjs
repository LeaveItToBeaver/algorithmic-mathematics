"use strict";
// node benchmarks/town.cjs SDK
// The town from examples/town/Town.am: 10,000 residents for 168 hourly ticks,
// once with normal deliveries and once with half deliveries on day four.
// Adapted from the original AMLang-Town comparison. Every round compares all
// daily totals and the complete final state with the handwritten model below.
// Timings are informational and never decide success.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const {temporary, compile} = require("../tools/host.cjs");

function simulate(cut) {
    const n = 10000;
    const cash = new Int32Array(n), hunger = new Int32Array(n);
    const payday = new Int32Array(n), wages = new Int32Array(n), district = new Int32Array(n);
    const stock = new Int32Array(100), meals = [], waits = [];
    for (let i=0; i<n; i++) {
        cash[i] = 8 + i*31%13;
        hunger[i] = (i*11 + Math.floor(i/2))%8;
        payday[i] = i*13%24;
        wages[i] = 12 + (i*73%997)%8;
        district[i] = i%100;
    }
    let sold = 0;
    const start = process.hrtime.bigint();
    for (let tick=0; tick<168; tick++) {
        const hour = tick%24;
        if (hour===0) {
            stock.fill(cut && tick===72 ? 150 : 300);
            sold = 0;
        }
        // Different residents' earnings are independent. Fuse payday and
        // shopping into one pass while keeping the same customer order.
        let id = tick*137%n;
        for (let j=0; j<n; j++) {
            if (payday[id]===hour) cash[id] += wages[id];
            const store = district[id];
            if (++hunger[id]>=8 && cash[id]>=5 && stock[store]>0) {
                stock[store]--;
                cash[id] -= 5;
                hunger[id] = 0;
                sold++;
            }
            if (++id===n) id = 0;
        }
        if (hour===23) {
            meals.push(sold);
            let count = 0;
            for (let i=0; i<n; i++) count += Number(hunger[i]>=12);
            waits.push(count);
        }
    }
    const micros = Number((process.hrtime.bigint()-start)/1000n);
    return {micros, state:[meals,waits,Array.from(cash),Array.from(hunger),Array.from(stock)]};
}

if (process.argv[2]==="--js") {
    console.log(JSON.stringify([simulate(false),simulate(true)]));
} else {
    const sdk = process.argv[2];
    if (!sdk) throw Error("usage: node benchmarks/town.cjs SDK");
    const run = (exe,...args)=>execFileSync(exe,args,{encoding:"utf8",maxBuffer:4*1024*1024,timeout:60000});
    // Each AMLang run prints seven lines per scenario. See main() in Town.am.
    function readAM(output) {
        const lines = output.trim().split(/\r?\n/);
        assert.equal(lines.length,14);
        return [0,7].map(k=>({
            micros:Number(lines[k+3].split(" ").at(-1)),
            state:[1,2,4,5,6].map(i=>JSON.parse(lines[k+i].slice(lines[k+i].indexOf("["))))
        }));
    }
    const source = path.resolve(__dirname,"../examples/town/Town.am");
    temporary(tmp => {
        const native = path.join(tmp,"town");
        const script = path.join(tmp,"town.cjs");
        run(path.join(path.resolve(sdk),"am"),"build",source,native);
        fs.writeFileSync(script, compile(source));
        const targets = {
            nativeAMLang:()=>readAM(run(native,"check")),
            handwrittenJS:()=>JSON.parse(run(process.execPath,__filename,"--js")),
            AMLangOnNode:()=>readAM(run(process.execPath,script,"check"))
        };
        const expected = [simulate(false).state,simulate(true).state];
        const names = Object.keys(targets);
        const samples = Object.fromEntries(names.map(name=>[name,[[],[]]]));
        // Discard round 0, then rotate the order across nine measured rounds.
        for (let round=0; round<=9; round++) {
            for (let j=0; j<names.length; j++) {
                const key = names[(round+j)%names.length];
                const pair = targets[key]();
                assert.equal(pair.length,2);
                for (let i=0; i<2; i++) {
                    assert.deepEqual(pair[i].state,expected[i],key+" differs in scenario "+i);
                    assert.ok(Number.isSafeInteger(pair[i].micros) && pair[i].micros>0);
                    if (round) samples[key][i].push(pair[i].micros);
                }
            }
        }
        const medianMs = xs=>[...xs].sort((a,b)=>a-b)[4]/1000;
        console.log(JSON.stringify({
            cpu:os.cpus()[0].model, node:process.version, os:os.platform(), arch:os.arch(),
            scenarios:["normal","half on day 4"], residents:10000, hours:168, rounds:9,
            daily:expected.map(s=>({meals:s[0],waitingAtMidnight:s[1]})),
            medianWeekMs:Object.fromEntries(names.map(key=>[key,samples[key].map(medianMs)])),
            stateAgrees:true, samplesUs:samples
        },null,2));
    });
}
