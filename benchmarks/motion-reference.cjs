"use strict";
// Handwritten, workload-specific JS. All positions and velocities here fit
// Int32Array. This has no general AMLang safe-integer or contract checks.
const count = Number(process.argv[2]);
const ticks = Number(process.argv[3]);
const x = new Int32Array(count), y = new Int32Array(count);
const vx = new Int32Array(count), vy = new Int32Array(count);
for (let i=0; i<count; i++) {
    x[i] = (37*i+17)%1025;
    y[i] = (83*i+5)%769;
    vx[i] = 1+(i*13)%23;
    vy[i] = (i*7)%19-19;
}

function step(p, v, limit) {
    for (let i=0; i<p.length; i++) {
        let speed = v[i], next = p[i] + speed;
        if (next <= 0) {
            next = -next;
            speed = -speed;
        } else if (next >= limit) {
            next = limit - (next - limit);
            speed = -speed;
        }
        p[i] = next;
        v[i] = speed;
    }
}

const samples = [];
const micros = ()=>Number(process.hrtime.bigint()/1000n);
for (let t=0; t<ticks; t++) {
    const start = micros();
    step(x,vx,1024);
    step(y,vy,768);
    samples.push(micros()-start);
}
let checksum = 0;
for (let i=0; i<count; i++) checksum += (x[i]+1024*y[i])*(i+1);
for (const a of [samples,x,y,vx,vy]) console.log(JSON.stringify([...a]));
console.log(checksum);
