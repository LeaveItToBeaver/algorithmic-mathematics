"use strict";
// Common Node host for the CLI, self-compilation and benchmark harnesses.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");

const root = path.dirname(__dirname);
const out = path.join(root, "compiler", "out");
const compiler = path.join(out, "amc.cjs");
const source = path.join(root, "compiler", "compiler.am");
const std = path.join(root, "std", "index");
const runtime = ["runtime.cjs", "system.cjs"]
    .map(file => fs.readFileSync(path.join(root, "runtime", "node", file), "utf8").replace(/\r\n/g, "\n")).join("\n");

function invoke(command, args, inherit = false) {
    const proc = spawnSync(command, args, {
        encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
        stdio: inherit ? "inherit" : ["ignore", "pipe", "pipe"]
    });
    if (proc.error) throw proc.error;
    if (proc.status !== 0) {
        throw new Error(proc.stderr?.trim() || "command failed: " + command + " (" + proc.status + ")");
    }
    return proc.stdout;
}
function link(body) { return runtime + "\n" + body; }
function compile(input, using = compiler, mode = "") {
    return link(invoke(process.execPath, [using, input, mode, std]));
}
function intermediate(input, strict = false) {
    return JSON.parse(invoke(process.execPath, [compiler, input, strict ? "ir-strict" : "ir", std]));
}
function loops(input) {
    return invoke(process.execPath, [compiler, input, "loops", std]);
}
function temporary(work) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "amlang-"));
    try { return work(temp); }
    finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

module.exports = { compiler, source, out, temporary, invoke, link, compile, intermediate, loops };
