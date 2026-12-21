"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { temporary, compile, out } = require("../tools/host.cjs");
const root = path.dirname(__dirname);
const cli = path.join(root, "am.cjs");

function run(cwd, args, env = process.env) {
    const result = spawnSync(process.execPath, args, { cwd, env, encoding:"utf8", timeout:15000 });
    if (result.error) throw result.error;
    return result;
}
function ok(result) {
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
}
function fixture(files, check) {
    temporary(dir => {
        for (const [name, text] of Object.entries(files)) {
            const file = path.join(dir, name + ".am");
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, text);
        }
        check(dir, path.join(dir, "app.am"));
    });
}

test("parts share forward calls, imports and private records across both passes", () => fixture({
    app: "import Operations use Operations.answer record Value(flag:boolean); function main(){print(answer());}",
    Operations: "module Operations import Extra use Extra.inc export answer part Code; part Data;",
    Code: "function answer():int{return unwrap(Value(inc(41)));}",
    Data: "record Value(n:int); function unwrap(x:Value):int{return x.n;}",
    Extra: "module Extra export inc function inc(n:int):int{return n+1;}"
}, (dir, input) => {
    assert.equal(compile(input), compile(input, path.join(out, "stage1.cjs")));
    const ir = JSON.parse(ok(run(dir,[cli,"ir",input])));
    const answer = ir.functions.find(f => f.name === "Operations$answer");
    assert.equal(answer.path, path.join(dir,"Code.am"));
    assert.equal(ok(run(dir,[cli,"run",input])), "42");
    const exe = path.join(dir, process.platform === "win32" ? "app.exe" : "app");
    ok(run(dir,[cli,"native",input,exe]));
    assert.equal(ok(spawnSync(exe,[],{encoding:"utf8",timeout:5000})), "42");
}));

test("dotted part names read from subfolders in both compiler generations", () => fixture({
    app: "part pricing.Rules; part pricing.tax.Rate; function main(){print(total(3));}",
    "pricing/Rules": "function total(n:int):int{return n*price();}",
    "pricing/tax/Rate": "function price():int{return 125;}"
}, (dir, input) => {
    assert.equal(compile(input), compile(input, path.join(out, "stage1.cjs")));
    const ir = JSON.parse(ok(run(dir,[cli,"ir",input])));
    assert.equal(ir.functions.find(f => f.name === "price").path, path.join(dir,"pricing","tax","Rate.am"));
    assert.equal(ok(run(dir,[cli,"run",input])), "375");
}));

test("parts may call the root and contribute test blocks", () => fixture({
    app: "part Specs; function twice(x:int):int{return x*2;}",
    Specs: "test checkDouble {assert(twice(2)==4);}"
}, dir => assert.match(ok(run(dir,[cli,"test","app.am"])),/PASS checkDouble/)));

for (const [name, files, pattern] of [
    ["type error in a part", {app:"part Bad;",Bad:'\nfunction f():int{\n    return "bad";\n}'}, /Bad\.am:3:12:.*expected int/],
    ["repeated part", {app:"part More; part More;",More:""}, /duplicate part More/],
    ["nested part", {app:"part More;",More:"part More;"}, /More\.am:1:1:.*root file/],
    ["duplicate declaration", {app:"part A; part B;",A:"function f(){}",B:"function f(){}"}, /B\.am:.*duplicate or reserved definition f/],
    ["missing file", {app:"part Missing;"}, /Missing\.am/],
    ["missing subfolder file", {app:"part lib.Missing;"}, /lib[\\/]Missing\.am/],
    ["repeated dotted part", {app:"part lib.More; part lib.More;","lib/More":""}, /duplicate part lib\.More/],
    ["empty part segment", {app:"part lib.;"}, /expected an identifier/],
    ["parent folder part", {app:"part ..Escape;"}, /expected an identifier/],
    ["part visibility", {app:"import Lib use Lib.hidden",Lib:"module Lib part Private;",Private:"function hidden(){}"}, /does not export hidden/]
]) test(name, () => fixture(files, dir => {
    const result = run(dir,[cli,"ir","app.am"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr,pattern);
}));

function copy(dir, files) {
    for (const file of files) {
        const dest = path.join(dir,file);
        fs.mkdirSync(path.dirname(dest),{recursive:true});
        fs.copyFileSync(path.join(root,file),dest);
    }
}

test("bundled compiler runs without a seed, compiler sources, Rust or build output writes", () => temporary(dir => {
    copy(dir,["am.cjs","tools/host.cjs","runtime/node/runtime.cjs","runtime/node/system.cjs","compiler/out/amc.cjs",
        "examples/stats.am","std/Stats.am","std/Search.am"]);
    const bundled = path.join(dir,"compiler/out/amc.cjs");
    const before = fs.statSync(bundled).mtimeMs;
    const env = {...process.env,PATH:dir};
    assert.equal(ok(run(dir,["am.cjs","run","examples/stats.am"],env)),"100\n12\n3\n8");
    assert.deepEqual(fs.readdirSync(path.dirname(bundled)),["amc.cjs"]);
    assert.equal(fs.statSync(bundled).mtimeMs,before);
}));

test("verification neither executes nor replaces a mismatched snapshot", () => temporary(dir => {
    copy(dir,["am.cjs","tools/host.cjs","tools/bootstrap.cjs","runtime/node/runtime.cjs","runtime/node/system.cjs",
        "bootstrap/seed.rs","bootstrap/lexer.rs","bootstrap/token.rs","compiler/out/amc.cjs",
        ...fs.readdirSync(path.join(root,"compiler"),{recursive:true})
            // Local SDKs in compiler/out contain their own std/*.am files.
            .filter(file => !file.startsWith("out"+path.sep) && file.endsWith(".am"))
            .map(file => path.join("compiler",file))]);
    const bundled = path.join(dir,"compiler/out/amc.cjs");
    const marker = 'require("node:fs").writeFileSync("executed", "unexpected");';
    fs.writeFileSync(bundled,marker);
    const result = run(dir,["am.cjs","verify-compiler"]);
    assert.notEqual(result.status,0);
    assert.match(result.stderr,/differs from the Rust build/);
    assert.equal(fs.existsSync(path.join(dir,"executed")),false);
    assert.equal(fs.readFileSync(bundled,"utf8"), marker);
    assert.deepEqual(fs.readdirSync(path.dirname(bundled)),["amc.cjs"]);
}));
