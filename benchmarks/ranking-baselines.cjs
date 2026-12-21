"use strict";
function sorted(xs, k) {
    return xs.map((x, i) => i).sort((i,j) => xs[j]-xs[i] || i-j).slice(0,k);
}
// Specialized insertion baseline, without input checks.
function inserted(xs, k) {
    const order = [];
    for (let i = 0; i < xs.length; ++i) {
        if (order.length === k && xs[i] <= xs[order[k-1]]) continue;
        let j = Math.min(k-1, order.length);
        while (j && xs[order[j-1]] < xs[i]) {
            order[j] = order[j-1];
            j--;
        }
        order[j] = i;
    }
    return order;
}
module.exports = {sorted, inserted};
