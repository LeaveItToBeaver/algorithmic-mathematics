"use strict";
// Bounds for the Node constant checker and generated algorithm inputs.
// Actual arguments always go through the compiled program's runtime checks.
const widths = new Map();
for (const bits of [8, 16, 32]) {
    const size = 2 ** bits;
    widths.set("u" + bits, [0, size - 1]);
    widths.set("i" + bits, [-size / 2, size / 2 - 1]);
}
module.exports = widths;
