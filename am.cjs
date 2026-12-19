#!/usr/bin/env node
"use strict";
// Driver only. Parsing, checking, resolving imports and generating JS live in compiler.am.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");

const dir = path.join(__dirname, "compiler");
const out = path.join(dir, "out");
const compiler = path.join(out, "amc.cjs");
const source = path.join(dir, "compiler.am");
const runtime = fs.readFileSync(path.join(dir, "runtime.cjs"), "utf8").replace(/\r\n/g, "\n");
const usage = [
    "node am.cjs run <source.am> [arguments...]",
    "node am.cjs check <source.am>",
    "node am.cjs build <source.am> [output.cjs]",
    "node am.cjs bootstrap    Build from Rust and verify self-compilation",
    "node am.cjs rebuild      Recompile with the installed AMLang compiler",
    "node am.cjs test         Bootstrap and run the compiler suite",
].join("\n");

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
function compile(input, using = compiler) {
    return link(invoke(process.execPath, [using, input]));
}
function temporary(work) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "amlang-"));
    try { return work(temp); }
    finally { fs.rmSync(temp, { recursive: true, force: true }); }
}
function install(file, contents) {
    const tmp = file + "." + process.pid + ".tmp";
    fs.writeFileSync(tmp, contents, { flag: "wx" });
    try { fs.renameSync(tmp, file); }
    finally { fs.rmSync(tmp, { force: true }); }
}
function bootstrap(useRust) {
    temporary(temp => {
        const first = path.join(temp, "stage1.cjs");
        const second = path.join(temp, "stage2.cjs");
        if (useRust) {
            const seed = path.join(temp, process.platform === "win32" ? "seed.exe" : "seed");
            invoke("rustc", ["--edition=2024", path.join(dir, "seed.rs"), "-o", seed]);
            fs.writeFileSync(first, link(invoke(seed, [source])));
        } else {
            if (!fs.existsSync(compiler)) throw new Error("No compiler installed. Run node am.cjs bootstrap first.");
            fs.writeFileSync(first, compile(source));
        }
        const stage2 = compile(source, first);
        fs.writeFileSync(second, stage2);
        const stage3 = compile(source, second);
        if (stage2 !== stage3) throw new Error("Stage 2 and 3 differ. Previous compiler kept.");
        fs.mkdirSync(out, { recursive: true });
        install(path.join(out, "stage1.cjs"), fs.readFileSync(first));
        install(compiler, stage2);
        console.error((useRust ? "Rust" : "AMLang") + " bootstrap passed. Stages 2 and 3 are identical.");
        console.error("SHA-256 " + createHash("sha256").update(stage2).digest("hex"));
    });
}
function main([command, file, ...args]) {
    if (!command || command === "--help" || command === "help") return console.log(usage);
    if (command === "bootstrap" || command === "rebuild") return bootstrap(command === "bootstrap");
    if (command === "test") {
        bootstrap(true);
        return invoke(process.execPath, ["--test", path.join(dir, "test.cjs")], true);
    }
    if (!file || !["check", "build", "run"].includes(command) ||
        (command === "build" && args.length > 1) || (command === "check" && args.length)) {
        throw new Error(usage);
    }
    if (!fs.existsSync(compiler)) bootstrap(true);
    const js = compile(file);
    if (command === "build") {
        const target = args[0] || file.replace(/\.am$/, "") + ".cjs";
        if (!target.endsWith(".cjs")) throw new Error("Output must end in .cjs");
        fs.writeFileSync(target, js, { flag: "wx" });
        return console.log("Built " + target);
    }
    temporary(temp => {
        const program = path.join(temp, "program.cjs");
        fs.writeFileSync(program, js);
        if (command === "check") {
            invoke(process.execPath, ["--check", program]);
            return console.log("OK " + file);
        }
        const proc = spawnSync(process.execPath, [program, ...args], { stdio: "inherit" });
        if (proc.error) throw proc.error;
        process.exitCode = proc.status ?? 1;
    });
}
if (require.main === module) {
    try { main(process.argv.slice(2)); }
    catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { compile, temporary, compiler, source, out };
