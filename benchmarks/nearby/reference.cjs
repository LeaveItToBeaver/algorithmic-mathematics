"use strict";
// The fixture is small enough for exact integer arithmetic and Int32 positions.
function scene(n, layout, t) {
    const xs = new Int32Array(n), ys = new Int32Array(n);
    const columns = Math.ceil(Math.sqrt(n));
    const position = v => layout === "uniform" ? v*10 : v*4 + Math.floor(v/8)*48;
    for (let i=0; i<n; i++) {
        xs[i] = position(i%columns) + (i*37 + t*(i%3+1))%7 - 3;
        ys[i] = position(Math.floor(i/columns)) + (i*13 + t*(i%5+1))%7 - 3;
    }
    return [xs,ys];
}

function allPairs(xs, ys) {
    const pairs = [];
    for (let i=0; i<xs.length; i++) {
        for (let j=i+1; j<xs.length; j++) {
            const dx = xs[i]-xs[j], dy = ys[i]-ys[j];
            if (dx*dx + dy*dy <= 64) pairs.push([i,j]);
        }
    }
    return pairs;
}

// Build a sparse grid, then visit later neighbors in sorted order.
// The fixture spans fewer than 1,024 cells on either axis.
function grid(xs, ys, flat) {
    const bins = new Map(), pairs = [];
    const cell = i => Math.floor(xs[i]/8)*1024 + Math.floor(ys[i]/8);
    for (let i=0; i<xs.length; i++) {
        const key = cell(i);
        if (!bins.has(key)) bins.set(key, []);
        bins.get(key).push(i);
    }
    for (let i=0; i<xs.length; i++) {
        const key = cell(i), matches = [];
        for (let x=-1; x<=1; x++) {
            for (let y=-1; y<=1; y++) {
                const bin = bins.get(key + 1024*x + y);
                if (!bin) continue;
                for (const j of bin) {
                    if (j <= i) continue;
                    const dx = xs[i]-xs[j], dy = ys[i]-ys[j];
                    if (dx*dx + dy*dy <= 64) matches.push(j);
                }
            }
        }
        matches.sort((a,b)=>a-b);
        for (const j of matches) {
            if (flat) pairs.push(i,j);
            else pairs.push([i,j]);
        }
    }
    return pairs;
}
module.exports = {scene, allPairs};

if (require.main === module) {
    const [count,layout,frames,rounds,shape] = process.argv.slice(2);
    const times = [], lengths = [];
    for (let r=0; r<=Number(rounds); r++) {
        for (let t=0; t<Number(frames); t++) {
            const [xs,ys] = scene(Number(count), layout, t);
            const start = process.hrtime.bigint();
            const pairs = grid(xs,ys,shape === "flat");
            const elapsed = Number(process.hrtime.bigint()-start)/1000;
            if (rounds === "0") {
                for (const row of [[...xs],[...ys],pairs]) console.log(JSON.stringify(row));
            } else if (r > 0) {
                times.push(elapsed);
                lengths.push(pairs.length);
            }
        }
    }
    if (rounds !== "0") {
        console.log(JSON.stringify(times));
        console.log(JSON.stringify(lengths));
    }
}
