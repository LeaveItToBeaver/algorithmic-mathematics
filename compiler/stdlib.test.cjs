"use strict";
// Repeat the same user-facing tests with AMLANG_SDK=/path/to/sdk. The native
// child processes get neither a usable PATH nor the Node host environment.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");
const {temporary} = require("./host.cjs");
const root = path.dirname(__dirname);
const sdk = process.env.AMLANG_SDK && path.resolve(process.env.AMLANG_SDK);
const examples = name => path.join(__dirname, "examples", name);
const env = {PATH: "/nonexistent", AM_TEST: "café", AM_EMPTY: ""};

function run(dir, args, input = "") {
    const [command, ...options] = sdk ? [path.join(sdk, "am"), ...args]
        : [process.execPath, path.join(root, "am.cjs"), ...args];
    const r = spawnSync(command, options, {cwd:dir, env, input, encoding:"utf8", timeout:30000});
    if (r.error) throw r.error;
    return r;
}
function ok(r) {
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "");
    return r.stdout;
}
function reject(r, pattern) {
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, pattern);
}
function fixture(files, action) {
    temporary(dir => {
        for (const [name, src] of Object.entries(files)) fs.writeFileSync(path.join(dir, name + ".am"), src);
        action(dir);
    });
}

test("public modules, typed snapshots and examples pass strict checking", () => temporary(dir => {
    for (const file of [path.join(__dirname, "tests/standard.am"), examples("review.am"), examples("rollup.am")]) {
        ok(run(dir, ["check", file, "--strict"]));
        assert.match(ok(run(dir, ["test", file])), /PASS/);
    }
}));
test("aliases, use and qualified record types resolve to the same constructor", () => fixture({
    Lib:"module Lib export Result, make, value record Result(n:int); function make(n:int):Result{return Result(n);} function value(r:Result):int{return r.n;}",
    app:"import Lib as A import Lib as B use B.Result, A.value record Box(let r:A.Result);" +
        "function main(){const v:Result=A.make(8); const b=Box(v); b.r=B.Result(9); print(value(b.r));}"
}, dir => {
    ok(run(dir, ["check", "app.am", "--strict"]));
    assert.equal(ok(run(dir, ["run", "app.am"])), "9\n");
}));
test("compound field assignment evaluates the RHS once and checks every write", () => fixture({
    app:'record Box(let n:int); function add():int{print("called");return 2;}' +
        'function main(){const b=Box(8);b.n+=add();b.n-=2;b.n*=3;b.n/=2;b.n%=5;print(b.n);}'
}, dir => assert.equal(ok(run(dir, ["run", "app.am"])), "called\n2\n")));

for (const [label, src, pattern, lib] of [
    ["private qualified call", "import Lib function main(){Lib.hidden();}", /unknown function Lib.hidden/, "function hidden(){}"],
    ["private record leak", "import Lib function main(){}", /cannot export a local record/, "export make record Result(n:int);function make():Result{return Result(1);}"],
    ["mutable export", "import Lib function main(){}", /immutable scalar/, "export Result record Result(let n:int);"],
    ["opaque mutable field", "import Lib function main(){}", /immutable scalar/, "export Result record Result(m:StringMap);"],
    ["same spelling in another module", "import Lib record Result(n:int);function main(){const r:Result=Lib.Result(1);}", /expected Result/, "export Result record Result(n:int);"],
    ["read-only compound write", "import Lib function main(){const r=Lib.Result(1);r.n+=1;}", /read-only field/, "export Result record Result(n:int);"],
    ["no global system hooks", "function main(){sys.stdin();}", /unknown function sys.stdin/],
    ["qualified call inside contract", "import std.Cli function main() requires(Cli.hasFlag(\"x\")){}", /contract cannot call/],
    ["strict rejection inside branch", "function main(){if(true){const x=[1];}}", /concrete type/],
    ["cross-collection type mismatch", "import std.Map import std.Set function main(){Map.size(Set.create());}", /expected StringMap/]
]) test(label, () => fixture(lib ? {app:src, Lib:"module Lib " + lib} : {app:src}, dir =>
    reject(run(dir, ["check", "app.am", "--strict"]), pattern)));

for (const [label, src, pattern] of [
    ["compound overflow", "record Box(let n:int);function main(){const b=Box(9007199254740991); b.n+=1;}", /safe range/],
    ["compound unsigned underflow", "record Box(let n:uint);function main(){const b=Box(0);b.n-=1;}", /expected uint/],
    ["immutable typed slice through alias", "function main(){const a:Array<int>=[1];const b:Array=slice(a,0,1);push(b,2);}", /cannot mutate|not extensible/],
    ["invalid scalar", "import std.Text function main(){Text.character(55296);}", /invalid Unicode scalar/],
    ["invalid exit status", "import std.Cli function main(){Cli.exit(256);}", /exit status/],
    ["invalid date", "import std.Time function main(){Time.isoUtc(253402300800000);}", /timestamp/],
    ["zero random seed", "import std.Random function main(){Random.next(0);}", /failed requires/],
    ["malformed JSON member", 'import std.Json function main(){Json.object(["key"],["1,2"]);}', /trailing input/]
]) test(label, () => fixture({app:src}, dir => reject(run(dir, ["run", "app.am"]), pattern)));

test("pipes, exact output, flags, options, environment and process status", () => fixture({
    app: 'import std.Cli function main(){assert(Cli.hasFlag("-v") && !Cli.hasFlag("-x"));' +
        'assert(Cli.env("MISSING","ok")=="ok" && Cli.env("AM_EMPTY","fallback")=="");' +
        'assert(Cli.argument(1,"?")=="--tag=a" && Cli.argument(10,"?")=="?");' +
        'Cli.write(Cli.option("--tag","") + Cli.stdin());Cli.error(Cli.env("AM_TEST",""));Cli.exit(7);}'
}, dir => {
    const r = run(dir, ["run", "app.am", "-v", "--tag=a", "--", "-x"], "input\n");
    assert.equal(r.status, 7);
    assert.equal(r.stdout, "ainput\n");
    assert.equal(r.stderr, "café");
}));
test("recoverable UTF-8 reads, sorted entries and exclusive creation", () => fixture({
    app: 'import std.Fs import std.Text function main(){assert(!Fs.tryRead("missing").ok);' +
        'assert(!Fs.tryRead("data/bad").ok && !Fs.tryRead("data").ok);' +
        'assert(!Fs.tryCreate("data/bad"+Text.character(0)+"suffix","oops").ok);' +
        'Fs.createText("data/a","hé😀"); assert(Fs.isFile("data/a"));' +
        'assert(!Fs.tryCreate("data/a","oops").ok); print(Fs.readText("data/a"));print(join(Fs.entries("data"),","));}'
}, dir => {
    fs.mkdirSync(path.join(dir, "data"));
    fs.writeFileSync(path.join(dir, "data/bad"), Buffer.from([0xe2, 0x82]));
    assert.equal(ok(run(dir, ["run", "app.am"])), "hé😀\na,bad\n");
}));
test("review input, stable ranking, binary files and malformed counts", () => temporary(dir => {
    const cmd = ["run", examples("review.am"), "-", "bundle"];
    assert.equal(ok(run(dir, cmd, "2\t1\tb\r\n3\t0\ta\n-\t-\tlogo\n7\t1\tbundle")),
        '3 files  +5  -1  binary 1  excluded 1\nLargest changes by lines added and removed\n  3  "b"\n  3  "a"\n');
    reject(run(dir, cmd, "-1\t0\tbad"), /Invalid Git counts/);
    reject(run(dir, cmd, "0\t-\tbad"), /Invalid Git counts/);
    reject(run(dir, cmd, "bad"), /Expected git diff/);
}));
test("CSV to JSON, exact integers, error handling and no overwrite", () => temporary(dir => {
    const cmd = ["run", examples("rollup.am")];
    const expected = '{"Food, groceries":2999,"Transit":550}\n';
    const target = path.join(dir, "out.json");
    assert.equal(ok(run(dir, [...cmd, "--input", examples("expenses.csv"), "--output", target])), "");
    assert.equal(fs.readFileSync(target, "utf8"), expected);
    reject(run(dir, [...cmd, "--output", target], "category,cents\na,1\n"), /cannot create file/);
    assert.equal(fs.readFileSync(target, "utf8"), expected);
    reject(run(dir, cmd, "category,cents\na,9007199254740991\na,1"), /safe range/);
    reject(run(dir, cmd, "category,cents\nx,1.5"), /record 2/);
    reject(run(dir, cmd, 'category,cents\n"x,2'), /unterminated/);
}));

if (!sdk) test("a JavaScript client can construct a checked result but cannot spoof its type", () => fixture({
    Lib: "module Lib export Result, value record Result(n:int);function value(r:Result):int{return r.n;}"
}, dir => {
    ok(run(dir, ["library", "Lib.am", "lib.cjs"]));
    const lib = require(path.join(dir, "lib.cjs"));
    const r = lib.Result(42);
    assert.equal(lib.value(r), 42);
    assert.ok(Object.isFrozen(r));
    assert.throws(() => lib.Result(1.5), /expected int/);
    assert.throws(() => lib.value({$type:"Result", am_n:42}), /expected Result/);
}));

test("process arguments are passed literally, with child exit status", {skip:process.platform !== "linux"}, () => fixture({
    app:'import std.Process function main(){assert(!Process.run("printf",[]).started);' +
        'assert(!Process.run("./missing",[]).started);' +
        'const child=Process.run("/bin/false",[]);assert(child.started && !child.ok && child.status==1);' +
        'assert(Process.run("/usr/bin/printf",["%s","hello $HOME ; *"]).ok);}'
}, dir => assert.equal(ok(run(dir, ["run", "app.am"])), "hello $HOME ; *")));
