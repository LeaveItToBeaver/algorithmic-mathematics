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
const std = path.join(__dirname, "std", "index");
const runtime = fs.readFileSync(path.join(dir, "runtime.cjs"), "utf8").replace(/\r\n/g, "\n");
const usage = [
    "node am.cjs run <source.am> [arguments...]",
    "node am.cjs check <source.am> [--strict]",
    "node am.cjs ir <source.am>",
    "node am.cjs library <source.am> <output.cjs>",
    "node am.cjs python <source.am> <new-package-directory>",
    "node am.cjs wasm <source.am> <output.wasm>",
    "node am.cjs native <source.am> <output> [--trust-variants]",
    "node am.cjs compete <source.am> <algorithm> [cases.json]",
    "node am.cjs tune <source.am> <algorithm> <output.cjs> [cases.json] --trust-variants",
    "node am.cjs verify <source.am> <algorithm> <domains.json>",
    "node am.cjs build <source.am> [output.cjs] [--trust-variants]",
    "node am.cjs bootstrap    Build from Rust and verify self-compilation",
    "node am.cjs rebuild      Recompile with the installed AMLang compiler",
    "node am.cjs test <source.am>    Run named AMLang tests",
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
function compile(input, using = compiler, mode = "") {
    return link(invoke(process.execPath, [using, input, mode, std]));
}
function intermediate(input) {
    return JSON.parse(invoke(process.execPath, [compiler, input, "ir", std]));
}
function native(file, target, trust, wasm = false) {
    const code = require("./compiler/native.cjs").lower(intermediate(file), trust, wasm);
    temporary(temp => {
        const rs = path.join(temp, "program.rs");
        const exe = path.join(temp, process.platform === "win32" ? "program.exe" : "program");
        fs.writeFileSync(rs, code);
        const options = wasm ? ["--target=wasm32-unknown-unknown", "--crate-type=cdylib", "-C", "strip=symbols"] : [];
        invoke("rustc", ["--edition=2024", ...options, "-O", "-C", "overflow-checks=yes", rs, "-o", exe]);
        fs.copyFileSync(exe, target, fs.constants.COPYFILE_EXCL);
        console.log("Built " + target);
    });
}
function competition(file, name, mode, cases, target) {
    temporary(temp => {
        const probe = path.join(temp, "probe.cjs");
        const tuning = mode === "tune";
        const code = compile(file, compiler, tuning ? "tune" : "probe");
        fs.writeFileSync(probe, code);
        const args = [path.join(dir, "compete.cjs"), probe, name, mode];
        if (cases) args.push(path.resolve(cases));
        const proc = spawnSync(process.execPath, args, {
            stdio:["ignore","pipe","inherit"], encoding:"utf8", timeout:30000, maxBuffer:16*1024*1024
        });
        if (proc.stdout) process.stdout.write(proc.stdout);
        if (tuning && proc.status === 0) {
            const report = JSON.parse(proc.stdout);
            // Decide on this machine only. Keep other families in checked mode.
            const picked = report.variants.filter(v => v.guardedNs < 0.95 * v.referenceNs)
                .sort((a,b) => a.guardedNs / a.referenceNs - b.guardedNs / b.referenceNs)
                .map(v => v.name);
            const suffix = [
                "const selected = $families.get(" + JSON.stringify(report.algorithm) + ");",
                "const order = " + JSON.stringify(picked) + ";",
                "selected.variants = order.map(id => selected.variants.find(v => v.name === id));",
                "selected.trust = true;",
                "$run(module.exports.start);"
            ].join("\n");
            fs.writeFileSync(target, code + "\n" + suffix + "\n", {flag:"wx"});
            console.error("Selected " + (picked.join(", ") || "reference") + " on " + process.arch + " " + process.version);
        }
        if (proc.error) throw proc.error;
        process.exitCode = proc.status ?? 1;
    });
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
    if (command === "test" && !file) {
        bootstrap(true);
        return invoke(process.execPath, ["--test", path.join(dir, "test.cjs")], true);
    }
    const trust = ["build", "native", "tune"].includes(command) && args.at(-1) === "--trust-variants";
    if (trust) args.pop();
    const strict = command === "check" && args[0] === "--strict";
    if (strict) args.shift();
    if (!file || !["check","build","run","test","tune","library","native","wasm","python","ir","compete","verify"].includes(command) ||
        (["library", "native", "wasm", "python"].includes(command) && args.length !== 1) ||
        (["ir","test"].includes(command) && args.length) ||
        (command === "tune" && (!trust || args.length < 2 || args.length > 3 || !args[1].endsWith(".cjs"))) ||
        (command === "verify" && args.length !== 2) ||
        (command === "compete" && (args.length < 1 || args.length > 2)) ||
        (command === "build" && args.length > 1) || (command === "check" && args.length)) {
        throw new Error(usage);
    }
    if (!fs.existsSync(compiler)) bootstrap(true);
    if (command === "ir") return console.log(JSON.stringify(intermediate(file), null, 2));
    if (command === "python") return require("./compiler/python.cjs").build(intermediate(file), args[0], temporary, invoke);
    if (command === "wasm") {
        if (!args[0].endsWith(".wasm")) throw new Error("Expected a .wasm filename");
        return native(file, args[0], false, true);
    }
    if (command === "native") return native(file, args[0], trust);
    if (command === "tune") return competition(file, args[0], command, args[2], args[1]);
    if (command === "compete" || command === "verify") return competition(file, args[0], command, args[1]);
    if (command === "check") {
        const program = intermediate(file);
        require("./compiler/analyze.cjs").check(program, strict);
        if (!program.entry && program.exports.length) {
            const lib = compile(file, compiler, "library");
            return temporary(temp => {
                const moduleFile = path.join(temp, "lib.cjs");
                fs.writeFileSync(moduleFile, lib);
                invoke(process.execPath, ["--check", moduleFile]);
                console.log("OK " + file);
            });
        }
    }
    const js = compile(file, compiler, ["library","test"].includes(command) ? command : trust ? "trust" : "");
    if (command === "build" || command === "library") {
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
