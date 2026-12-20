"use strict";
const {readFileSync} = require("node:fs");

// Offsets and columns are UTF-16 code units, matching the self-hosted lexer.
function located(fn, offset, message) {
    if (!fn?.path) return new Error(message);
    let source;
    try { source = readFileSync(fn.path, "utf8"); }
    catch { return new Error(fn.path + ": " + message); }
    const index = offset ?? fn.offset ?? 0;
    const prefix = source.slice(0,index);
    const line = prefix.split("\n").length;
    const start = prefix.lastIndexOf("\n") + 1;
    const column = index - start + 1;
    const content = source.slice(start).split(/\r?\n/,1)[0];
    const pad = source.slice(start,index).replace(/[^\t]/g," ");
    return new Error(fn.path + ":" + line + ":" + column + ": " + message +
        "\n" + content + "\n" + pad + "^");
}
module.exports = {located};
