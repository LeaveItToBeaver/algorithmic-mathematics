"use strict";
const data = Array.from({ length: 512 }, (_, i) => Math.floor(i / 2));
let state = 7, checksum = 0;
for (let i = 0; i < 100000; i++) {
    state = (state * 16807) % 2147483647;
    const needle = state % 512;
    let lo = 0, hi = data.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (data[mid] < needle) lo = mid + 1;
        else hi = mid;
    }
    checksum += data[lo] === needle ? lo : -1;
}
console.log(checksum);
