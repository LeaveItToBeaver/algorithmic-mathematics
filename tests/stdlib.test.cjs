"use strict";
// Repeat the same user-facing tests with AMLANG_SDK=/path/to/sdk. The native
// child processes get neither a usable PATH nor the Node host environment.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");
const {temporary} = require("../tools/host.cjs");
const root = path.dirname(__dirname);
const sdk = process.env.AMLANG_SDK && path.resolve(process.env.AMLANG_SDK);
const examples = name => path.join(root, "examples", name);
const env = {PATH: "/nonexistent", AM_TEST: "café", AM_EMPTY: ""};
// CI sets AMLANG_REQUIRE_OPTIONAL=1, so a missing optional tool fails the run.
const requireOptional = process.env.AMLANG_REQUIRE_OPTIONAL === "1";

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

test("drivers and milestone notes agree with VERSION", () => temporary(dir => {
    const read = name => fs.readFileSync(path.join(root, name), "utf8");
    const version = read("VERSION").trim();
    assert.match(version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
    for (const flag of ["--version","version"]) {
        assert.equal(ok(run(dir,[flag])), "AMLang " + version + "\n");
    }
    reject(run(dir,["--version","extra"]), /am\.cjs --version|invalid arguments/i);
    if (sdk) assert.equal(fs.readFileSync(path.join(sdk,"VERSION"),"utf8"),read("VERSION"));
    for (const file of ["README.md","HANDOFF.md","CHANGELOG.md"]) {
        assert.ok(read(file).includes("Current development version **[" + version + "](VERSION)**"),file);
    }
}));

test("public modules, typed snapshots and examples pass strict checking", () => temporary(dir => {
    for (const file of [path.join(__dirname, "standard.am"), examples("review.am"), examples("rollup.am"),
            examples("rank.am"), examples("palette.am"), examples("arena/simulate.am"), examples("arena/collide.am"),
            examples("arena/profile.am"), examples("arena/lantern.am"), examples("common.am")]) {
        ok(run(dir, ["check", file, "--strict"]));
        assert.match(ok(run(dir, ["test", file])), /PASS/);
    }
    for (const name of ["Algorithms", "Trial"]) ok(run(dir, ["check", path.join(root, "std", name + ".am"), "--strict"]));
}));
test("compile, score, revise and replay bounded rules", () => temporary(dir => {
    const example = examples("inquiry.am");
    ok(run(dir, ["check", example, "--strict"]));
    const first = "ask v1 (x0 * x1) = 28\n";
    assert.equal(ok(run(dir, ["run", example])), first + "ask v2 ((x1 - x0) * x2) = 3\n" + first);
    const tests = ok(run(dir, ["test", path.join(__dirname, "rules.am")]));
    assert.match(tests, /PASS pinAnAlgorithm/);
    fs.writeFileSync(path.join(dir, "bad.am"),
        'import std.Rules as R function main() { const bad = R.add(R.always(), R.literal(1)); }');
    reject(run(dir, ["check", "bad.am"]), /expected .*Expr, got .*Predicate/);
}));
test("whole text comparisons and stable scalar fields use native loops", () => temporary(dir => {
    const file = path.join(__dirname, "native-views.am");
    assert.match(ok(run(dir, ["test", file])), /PASS snapshotOnlyWhenStable/);
    const report = ok(run(dir, ["loops", file]));
    assert.equal((report.match(/native integer loop/g) || []).length, 2, report);
    assert.match(report, /checked loop: orders two strings/);
}));

test("loop reports include the nearbyPairs reference and its grid variant", () => temporary(dir => {
    const file = path.join(root, "std/Spatial.am");
    const lines = fs.readFileSync(file,"utf8").split("\n");
    const report = ok(run(dir, ["loops",file])).trim().split("\n");
    for (const loop of ["while (j < len(xs)) {", "while (i >= 0) {"]) {
        const line = lines.findIndex(s=>s.trim() === loop);
        assert.ok(line >= 0);
        const location = file+":"+(line+1)+":"+(lines[line].indexOf("while")+1);
        assert.ok(report.includes(location+": native integer loop"),location);
    }
}));

test("headless contacts match an all-pairs replay after every tick", () => temporary(dir => {
    const n = 128, ticks = 40;
    const output = ok(run(dir,["run",examples("arena/collide.am"),String(n),String(ticks),"trace"]));
    const lines = output.trim().split("\n");
    const summary = lines.pop();
    assert.equal(lines.length,ticks*5);
    const bodies = Array.from({length:n},(_,i)=>({
        x:(37*i+17)%257, y:(83*i+5)%193, vx:(13*i)%7-3, vy:(17*i)%5-2
    }));
    const energy = () => bodies.reduce((sum,b)=>sum+b.vx*b.vx+b.vy*b.vy,0);
    const initial = energy();
    let total = 0;
    for (let t=0; t<ticks; t++) {
        for (const b of bodies) {
            for (const [axis,limit] of [["x",256],["y",192]]) {
                const v = "v"+axis;
                const next = b[axis]+b[v];
                b[axis] = limit-Math.abs(limit-Math.abs(next));
                if (next<=0 || next>=limit) b[v] = -b[v] || 0;
            }
        }
        let hits = 0;
        for (let i=0; i<n; i++) for (let j=i+1; j<n; j++) {
            const a = bodies[i], b = bodies[j];
            const dx = b.x-a.x, dy = b.y-a.y;
            if (dx*dx+dy*dy > 64) continue;
            const axis = dx*dx >= dy*dy ? "x" : "y";
            const v = "v"+axis;
            if ((a[axis]-b[axis])*(a[v]-b[v]) < 0) {
                [a[v],b[v]] = [b[v],a[v]];
                hits++;
            }
        }
        assert.equal(energy(),initial);
        for (const key of ["x","y","vx","vy"]) {
            assert.deepEqual(JSON.parse(lines.shift()),bodies.map(b=>b[key]),key+" at tick "+(t+1));
        }
        assert.equal(JSON.parse(lines.shift()),hits);
        total += hits;
    }
    assert.ok(total > 0);
    assert.equal(summary,n+" bodies, "+ticks+" ticks, "+total+" exchanges, 0 dropped ticks");
}));

test("frame replay preserves fractional time and bounds catch-up after a stall", () => temporary(dir => {
    const play = (...args) => run(dir,["run",examples("arena/collide.am"),"64",...args]);
    assert.equal(ok(play("frames","16666","1","33333","50000")),ok(play("6")));
    assert.equal(ok(play("frames","1000000")),ok(play("4")).replace("0 dropped","56 dropped"));
    reject(play("frames","-1"),/expected 0\.\.3600000000/);
}));

test("Lantern Run can rewind a hit, reset and play a winning sequence", () => temporary(dir => {
    const win = "dddwwddddssssddddwwwwdddss";
    const game = ["run",examples("arena/lantern.am")];
    const log = ok(run(dir,game,"!\n....dddd\nu\nr\n"+win.toUpperCase()+"\n"));
    assert.match(log,/Try W, A, S, D/);
    assert.match(log,/A patrol caught you[\s\S]*33 turns/);
    assert.ok(log.endsWith("Gate reached! Replay "+win+"\n"));
    assert.match(ok(run(dir,game,"ddq\n")),/Replay dd\n$/);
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

test("an IntBuffer index runs once before a compound RHS, aliases share writes, snapshots stay independent", () => fixture({
    app: `import std.Arrays
        function offset():uint {print("index");return 0;}
        function change(b:IntBuffer):int {print("rhs");b[0]=54;return 2;}
        function main(){
            const b=Arrays.filled(2,8);
            const a=b;
            const frozen=Arrays.toInts(a);
            b[offset()]+=change(a);
            assert(a[0]==10 && len(b)==2 && frozen[0]==8);
            b[1]-=2; b[1]*=3; b[1]/=2; b[1]%=5;
            Arrays.appendInt(a,42);
            assert(b[1]==4 && b[2]==42 && len(a)==3 && len(frozen)==2);
        }`
}, dir => {
    ok(run(dir, ["check","app.am","--strict"]));
    assert.equal(ok(run(dir, ["run","app.am"])), "index\nrhs\n");
}));
// The reference appends to a scratch buffer and the variant writes a filled
// one. Their rows are fresh allocations, so dispatch must compare contents.
const indexed = second => `import std.Arrays
    algorithm pairs(xs: IntBuffer): Array<Array<int>> {
        const out = Arrays.ints();
        let i = 0;
        while (i < len(xs)) { Arrays.appendInt(out, i); Arrays.appendInt(out, xs[i]); i += 1; }
        return Arrays.chunks(Arrays.toInts(out), 2);
    }
    variant direct when (len(xs) > 1) {
        const out = Arrays.filled(2 * len(xs), 0);
        let i = 0;
        while (i < len(xs)) { out[2 * i] = i; out[2 * i + 1] = ${second}; i += 1; }
        return Arrays.chunks(Arrays.toInts(out), 2);
    }
    function main() {
        const xs = Arrays.filled(3, -0);
        xs[0] = 7;
        print(encode(pairs(xs)));
    }`;
test("checked dispatch compares nested results by contents, with negative zero equal to zero", () => fixture({
    good: indexed("xs[i] + 0"),
    reordered: indexed("xs[len(xs) - 1 - i]")
}, dir => {
    ok(run(dir, ["check", "good.am", "--strict"]));
    assert.equal(ok(run(dir, ["run", "good.am"])), "[[0,7],[1,0],[2,0]]\n");
    reject(run(dir, ["run", "reordered.am"]), /direct disagrees with reference/);
}));

for (const [label, src, pattern, lib] of [
    ["immutable snapshot write", "function main(){const a:Array<int>=[1];a[0]=9;}", /typed arrays are immutable/],
    ["bad indexed type", 'import std.Arrays function main(){const a=Arrays.ints();a[0]="str";}', /expected int/],
    ["bad index type", 'import std.Arrays function main(){const a=Arrays.ints();print(a["str"]);}', /expected uint/],
    ["private qualified call", "import Lib function main(){Lib.hidden();}", /unknown function Lib.hidden/, "function hidden(){}"],
    ["private record leak", "import Lib function main(){}", /cannot export make without the local record/, "export make record Result(n:int);function make():Result{return Result(1);}"],
    ["same spelling in another module", "import Lib record Result(n:int);function main(){const r:Result=Lib.Result(1);}", /expected Result/, "export Result record Result(n:int);"],
    ["read-only compound write", "import Lib function main(){const r=Lib.Result(1);r.n+=1;}", /read-only field/, "export Result record Result(n:int);"],
    ["no global system hooks", "function main(){sys.stdin();}", /unknown function sys.stdin/],
    ["qualified call inside contract", "import std.Cli function main() requires(Cli.hasFlag(\"x\")){}", /contract cannot call/],
    ["strict rejection inside branch", "function main(){if(true){const x=[1];}}", /concrete type/],
    ["cross-collection type mismatch", "import std.Map import std.Set function main(){Map.size(Set.create());}", /expected StringMap/]
]) test(label, () => fixture(lib ? {app:src, Lib:"module Lib " + lib} : {app:src}, dir =>
    reject(run(dir, ["check", "app.am", "--strict"]), pattern)));

// One comparison stands for every check of a buffer index inside a loop. It
// has to report the same first failure as the separate checks.
const loop = body => "import std.Arrays function main(){const b=Arrays.filled(4,2);" +
    "const top=9007199254740991;let i=0;let n=0;while(i<9){" + body + "i+=1;}}";
for (const [label, src, pattern] of [
    ["negative buffer index", "import std.Arrays function main(){const b=Arrays.filled(1,0);print(b[-1]);}", /expected uint/],
    ["fractional buffer index", "import std.Arrays function main(){const b=Arrays.filled(2,0);b[1.5]=3;}", /expected uint|safe range/],
    ["buffer compound overflow", "import std.Arrays function main(){const b=Arrays.filled(1,9007199254740991);b[0]+=1;}", /safe range/],
    ["negative buffer compound index", "import std.Arrays function main(){const b=Arrays.filled(1,0);let i=0;b[i-1]+=1;}", /expected uint/],
    ["end buffer write", "import std.Arrays function main(){const b=Arrays.filled(2,3);b[len(b)]=1;}", /index out of bounds/],
    ["indexed intermediate overflow", "function main(){const a:Array<int>=[1,9007199254740991];let i=0;let n=0;while(i<len(a)){n=(a[i]+1)-1;i+=1;}}", /safe range/],
    ["indexed loop invalid negative offset", "function main(){const a:Array<int>=[3,2];let i=1;let n=0;while(i>=-1){n+=a[i];i-=1;}}", /index out of bounds: -1/],
    ["indexed loop unsigned boundary", "function main(){const a:Array<uint>=[3,2];let i=0;let n:uint=4;while(i<len(a)){n-=a[i];i+=1;}}", /expected uint/],
    ["read failure after store", "import std.Arrays function main(){const a=Arrays.filled(3,2);let i=0;while(i<len(a)){a[i]+=1;a[i]=2+a[i+1];i+=1;}}", /index out of bounds: 3/],
    ["first error on write is RHS", "import std.Arrays function main(){const a=Arrays.filled(2,2);let i=0;while(i<3){a[i]=1%(2-i);i+=1;}}", /safe range/],
    ["overflow after multiple stores", "import std.Arrays function main(){const a=Arrays.filled(2,4503599627370494);let i=0;while(i<2){a[i]+=i;a[i]+=1;a[i]*=2;i+=1;}}", /safe range/],
    ["loop index below zero", loop("n+=b[2-i];"), /expected uint/],
    ["loop index past the end", loop("n+=b[i+1];"), /index out of bounds: 4/],
    ["loop index sum beyond the safe range", loop("n+=b[top+i+1];"), /safe range/],
    ["loop index product beyond the safe range", loop("n+=b[top*(i+2)];"), /safe range/],
    ["loop index at the largest safe integer", loop("n+=b[top+i];"), /index out of bounds: 9007199254740991/],
    ["loop index remainder by zero", loop("n+=b[i%(3-i)];"), /safe range/],
    ["loop write below zero", loop("b[2-i]=i;"), /expected uint/],
    ["loop write past the end", loop("b[i+1]=i;"), /index out of bounds: 4/],
    ["loop write sum beyond the safe range", loop("b[top+i+1]=i;"), /safe range/],
    ["loop write at a remainder by zero", loop("b[i%(3-i)]=i;"), /safe range/],
    ["loop compound write below zero", loop("b[2-i]+=1;"), /expected uint/],
    ["loop compound write past the end", loop("b[i+1]-=1;"), /index out of bounds: 4/],
    ["loop compound write sum beyond the safe range", loop("b[top+i+1]+=1;"), /safe range/],
    ["loop compound write at a remainder by zero", loop("b[i%(3-i)]*=2;"), /safe range/],
    // The old value is read before the new one is computed.
    ["a compound read before a bad value", loop("b[i+1]+=top-4+i;"), /index out of bounds: 4/],
    ["a bad compound index before a bad value", loop("b[2-i]+=top-4+i;"), /expected uint/],
    ["a bad index before a bad value", loop("b[2-i]=top-2+i;"), /expected uint/],
    ["empty snapshot inside loop", "function main(){const a:Array<int>=[];let i=0;while(i<1){i+=a[i];}}", /index out of bounds: 0/],
    ["compound overflow", "record Box(let n:int);function main(){const b=Box(9007199254740991); b.n+=1;}", /safe range/],
    ["compound unsigned underflow", "record Box(let n:uint);function main(){const b=Box(0);b.n-=1;}", /expected uint/],
    ["immutable typed slice through alias", "function main(){const a:Array<int>=[1];const b:Array=slice(a,0,1);push(b,2);}", /cannot mutate|not extensible/],
    ["out of bounds buffer write", "import std.Arrays function main(){Arrays.setInt(Arrays.ints(),0,1);}", /index out of bounds/],
    ["out of bounds buffer read", "import std.Arrays function main(){Arrays.intAt(Arrays.ints(),0);}", /index out of bounds/],
    ["invalid scalar", "import std.Text function main(){Text.character(55296);}", /invalid Unicode scalar/],
    ["invalid exit status", "import std.Cli function main(){Cli.exit(256);}", /exit status/],
    ["invalid date", "import std.Time function main(){Time.isoUtc(253402300800000);}", /timestamp/],
    ["zero random seed", "import std.Random function main(){Random.next(0);}", /failed requires/],
    ["malformed JSON member", 'import std.Json function main(){Json.object(["key"],["1,2"]);}', /trailing input/],
    ["rows of zero width", "import std.Arrays function main(){print(len(Arrays.chunks([1,2],0)));}", /failed requires/],
    ["a partial final row", "import std.Arrays function main(){print(len(Arrays.chunks([1,2,3],2)));}", /failed requires/],
    ["a swap past the end", "import std.Arrays function main(){const b=Arrays.filled(3,7);let i=0;" +
        "while(i<4){Arrays.swap(b,0,i);i+=1;}}", /index out of bounds: 3/],
    ["a swap at a negative index", "import std.Arrays function main(){const b=Arrays.filled(3,7);let i=2;" +
        "while(i>-2){Arrays.swap(b,i,0);i-=1;}}", /expected uint/],
    ["flat pairs with unequal axes", "import std.Arrays import std.Spatial function main(){" +
        "print(len(Spatial.nearbyFlat(Arrays.filled(2,0),Arrays.filled(1,0),1)));}", /failed requires/],
    ["bodies with unequal axes", "import std.Arrays import std.Spatial function main(){" +
        "print(len(Spatial.nearbyPairs(Arrays.filled(2,0),Arrays.filled(1,0),1)));}", /failed requires/],
    ["a radius beyond the limit", "import std.Arrays import std.Spatial function main(){" +
        "const xs=Arrays.filled(2,0);print(len(Spatial.nearbyPairs(xs,xs,1048577)));}", /failed requires/],
    ["y overflow even when x is out of range", "import std.Arrays import std.Spatial function main(){" +
        "const xs=Arrays.filled(2,0);xs[1]=5;const ys=Arrays.filled(2,4503599627370496);ys[1]=-4503599627370496;" +
        "print(len(Spatial.nearbyPairs(xs,ys,1)));}", /safe range/],
    // The grid fails on the span exactly where all pairs fails on a difference.
    ["a scene wider than the safe range", "import std.Arrays import std.Spatial function main(){" +
        "const xs=Arrays.filled(2,4503599627370496);xs[1]=-4503599627370496;" +
        "print(len(Spatial.nearbyPairs(xs,Arrays.filled(2,0),1)));}", /safe range/]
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
test("bounded input handles split UTF-8, CRLF, blank, final and overlong lines", () => fixture({
    app: `import std.Cli
        function main(){
            const split = Cli.readLine(4099);
            assert(split.ok && !split.eof && len(split.value)==4097 && slice(split.value,4095,4097)=="😀");
            const blank = Cli.readLine(1);
            assert(blank.ok && !blank.eof && blank.value=="");
            assert(Cli.readLine(4).value=="😀");
            const long = Cli.readLine(3);
            assert(!long.ok && !long.eof && long.error=="line exceeds 3 bytes");
            const invalid = Cli.readLine(8);
            assert(!invalid.ok && invalid.error=="invalid UTF-8 line");
            assert(Cli.readLine(5).value=="final");
            const end=Cli.readLine(1);
            assert(end.ok && end.eof && Cli.readLine(1).eof);
        }`
}, dir => {
    const bytes = Buffer.concat([Buffer.from("a".repeat(4095)+"😀\r\n\n😀\r\n"+"x".repeat(18000)+"\n"),
        Buffer.from([0xe2,0x82,10]), Buffer.from("final")]);
    ok(run(dir, ["run","app.am"], bytes));
}));
test("whole stdin continues after buffered line reads", () => fixture({
    app: 'import std.Cli function main(){assert(Cli.readLine(4095).value!="");Cli.write(Cli.stdin());}'
}, dir => {
    const rest = "abc😀\r\n".repeat(800);
    assert.equal(ok(run(dir, ["run","app.am"], "a".repeat(4095)+"\r\n"+rest)), rest);
    assert.equal(ok(run(dir, ["run","app.am"], "a\nhello")), "hello");
}));
test("bounded input rejects unreasonable limits", () => fixture({
    app: "import std.Cli function main(){Cli.readLine(1048577);}"
}, dir => reject(run(dir, ["run","app.am"]), /failed requires/)));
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
    assert.deepEqual(r, {n:42});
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

// Generate one batch per backend. Use full sorting with explicit tie breaks
// as the oracle for the insertion, heap and ordered lookup implementations.
test("stable top K and position agree with an independent sort on 256 inputs", () => fixture({
    app: 'import std.Arrays import std.Cli import std.Text import std.Numbers import std.Ranking ' +
        'function main(){for(const row of Text.lines(Cli.stdin())){' +
        'const cols=Text.split(row,",");const b=Arrays.ints();let i=2;' +
        'while(i<len(cols)){Arrays.appendInt(b,Numbers.parseInt(cols[i]));i+=1;}' +
        'const scores=Arrays.toInts(b);print(encode(Ranking.top(scores,Numbers.parseInt(cols[0]))));' +
        'print(Ranking.position(scores,Numbers.parseInt(cols[1])));}}'
}, dir => {
    let seed = 5009;
    const next = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0);
    const lines = [], expected = [];
    for (let i = 0; i < 256; i++) {
        const n = 1 + next() % 96;
        const xs = Array.from({length:n}, () => next() % 23 - 11);
        if (i % 4 === 0) xs.fill(5);
        if (i % 4 === 1) xs.sort((a,b) => a-b);
        if (i % 4 === 2) { xs[0] = Number.MIN_SAFE_INTEGER; xs[n-1] = Number.MAX_SAFE_INTEGER; }
        const k = Math.min(n, [0,1,15,16,17,n,next()%(n+1)][i%7]);
        const j = next() % n;
        const order = xs.map((v,index) => index).sort((a,b) => (xs[b]-xs[a]) || (a-b));
        lines.push([k,j,...xs].join(","));
        expected.push(JSON.stringify(order.slice(0,k)), String(order.indexOf(j)));
    }
    const out = ok(run(dir, ["run", "app.am"], lines.join("\n")));
    assert.deepEqual(out.trim().split("\n"), expected);
}));

test("ranking CLI keeps original objects and diagnoses the offending line", () => temporary(dir => {
    const cmd = ["run", examples("rank.am"), "--limit", "2"];
    const result = ok(run(dir, cmd, fs.readFileSync(examples("feed.ndjson"))));
    assert.deepEqual(result.trim().split("\n").map(JSON.parse),
        [{id:"evening",score:11}, {id:"morning",score:8}]);
    reject(run(dir, cmd, '{"score":1}\n{"score":"2"}'), /integer score on line 2/);
    reject(run(dir, cmd, '{"score":1}\n{"score":2,"score":3}'), /line 2 JSON duplicate/);
}));

if (!sdk) test("checked JS ranking library accepts ordinary arrays and returns public fields", () => temporary(dir => {
    ok(run(dir, ["library", path.join(root, "std/Ranking.am"), "rank.cjs"]));
    const lib = require(path.join(dir, "rank.cjs"));
    const scores = [7, 5, 7];
    const result = lib.tryTop(scores, 2);
    scores[0] = -1;
    assert.deepEqual(result, {ok:true, indices:[0,2], error:""});
    assert.ok(Object.isFrozen(result) && Object.isFrozen(result.indices));
    assert.equal(lib.tryTop(scores, 4).ok, false);
    assert.throws(() => lib.top(scores, 4), /failed requires/);
    assert.throws(() => lib.top([3.5], 1), /expected int/);
    assert.throws(() => lib.top([1,Number.MAX_SAFE_INTEGER + 1], 1), /argument 1\[1\] expected int/);
    assert.throws(() => lib.top(new Array(2), 1), /expected int/);
    let reads = 0;
    const external = [1,2];
    Object.defineProperty(external, "0", {get() { reads++; return 7; }});
    assert.deepEqual(lib.top(external, 1), [0]);
    assert.equal(reads, 1);
    assert.throws(() => lib.position(scores, 3), /failed requires/);
}));

// Typed snapshots carry a private stamp. A JS caller can pass one back but
// cannot make an unchecked array or handle pass for one.
if (!sdk) test("JS callers cannot forge nested snapshots or buffers", () => fixture({
    lib: "module lib import std.Arrays export pairs, total, size " +
        "function pairs(n: uint): Array<Array<int>> { return Arrays.chunks(Arrays.range(0, 2 * n), 2); } " +
        "function total(rows: Array<Array<int>>): int { let t = 0; for (const row of rows) { t += row[0] * row[1]; } return t; } " +
        "function size(b: IntBuffer): int { return len(b); }"
}, dir => {
    ok(run(dir, ["library", "lib.am", "lib.cjs"]));
    const lib = require(path.join(dir, "lib.cjs"));
    const rows = lib.pairs(3);
    assert.deepEqual(rows, [[0,1],[2,3],[4,5]]);
    assert.ok(Object.isFrozen(rows) && rows.every(row => Object.isFrozen(row)));
    assert.equal(lib.total(rows), 26);
    assert.equal(lib.total([[1,2],[3,4]]), 14);
    assert.throws(() => lib.total([[1,2],[3,"4"]]), /argument 1\[1\]\[1\] expected int/);
    assert.throws(() => lib.total([rows[0], [1.5, 2]]), /argument 1\[1\]\[0\] expected int/);
    const copy = rows.map(row => [...row]);
    copy[1][1] = 2 ** 53;
    assert.throws(() => lib.total(copy), /argument 1\[1\]\[1\] expected int/);
    assert.throws(() => lib.size({$type: "IntBuffer"}), /expected IntBuffer/);
    assert.throws(() => lib.size(Object.create(Object.getPrototypeOf(rows))), /expected IntBuffer/);
}));

test("bounded capture returns UTF-8 and handles missing tools and oversized output",
    {skip:process.platform !== "linux"}, () => fixture({
        app:'import std.Process function main(){' +
            'assert(Process.capture("/usr/bin/printf",["%s","hé😀"]).output=="hé😀");' +
            'assert(Process.capture("./missing",[]).status == -1);' +
            'assert(!Process.capture("/usr/bin/head",["-c","4194305","/dev/zero"]).ok);' +
            'assert(Process.capture("/bin/false",[]).status == 1);}'
    }, dir => ok(run(dir, ["run", "app.am"]))));

test("optional HTTP adapter preserves HTTP failures, body bytes and redirect status",
    {skip:!requireOptional && !fs.existsSync("/usr/bin/curl")}, async () => {
        assert.ok(fs.existsSync("/usr/bin/curl"), "required in CI: /usr/bin/curl");
        const http = require("node:http");
        const {once} = require("node:events");
        const exec = require("node:util").promisify(require("node:child_process").execFile);
        const server = http.createServer((req, res) => {
            if (req.url === "/found") res.end("café\n200");
            else if (req.url === "/redirect") { res.writeHead(302, {Location:"/found"}); res.end(); }
            else { res.writeHead(404); res.end("missing"); }
        });
        const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "amlang-http-"));
        try {
            server.listen(0, "127.0.0.1");
            await once(server, "listening");
            fs.writeFileSync(path.join(dir, "app.am"), 'import std.Http function main(){' +
                'const good=Http.get(arg(0)+"/found");assert(good.ok && good.status==200 && good.body=="café\\n200");' +
                'const missing=Http.get(arg(0)+"/missing");assert(!missing.ok && missing.status==404 && missing.body=="missing");' +
                'assert(Http.get(arg(0)+"/redirect").status==302);assert(Http.get("file:///missing").status==0);' +
                'assert(!Http.getWith("./missing",arg(0)).ok);print("OK");}');
            const cmd = sdk ? [path.join(sdk, "am")] : [process.execPath, path.join(root, "am.cjs")];
            const args = [...cmd.slice(1), "run", "app.am", "http://127.0.0.1:" + server.address().port];
            const result = await exec(cmd[0], args, {cwd:dir, env, timeout:20000});
            assert.equal(result.stdout, "OK\n");
        } finally {
            server.close();
            fs.rmSync(dir, {force:true,recursive:true});
        }
    });

test("typed replay keeps adjacent ticks and produces the same position", () => temporary(dir => {
    const file = examples("replay.am");
    ok(run(dir, ["check",file,"--strict"]));
    assert.match(ok(run(dir, ["test",file])), /PASS exactTicks/);
    assert.equal(ok(run(dir, ["run",file])), "tick 9007199254740994 Wait\n[1,1]\n");
}));

test("enum matches evaluate once, including imported, aliased and forward types", () => fixture({
    Controls: `module Controls export Key, readKey
        function readKey():Key{print("read");return Key.Jump;}
        enum Key { Left, Jump, }`,
    app: `import Controls as C use C.Key
        function nameOf(k:C.Key):string {
            match(k){Key.Jump{return "jump";} C.Key.Left{return "left";}}
        }
        function main(){
            match(C.readKey()){Key.Left{fail("wrong");}Key.Jump{print(nameOf(C.Key.Jump));}}
            match(only()){Single.Unique{print(text(Single.Unique));}}
            const keys:Array<Key> = [Key.Left, C.Key.Jump];
            assert(keys[0]==C.Key.Left && keys[1]!=Key.Left);
            print(encode(keys));
        }
        function only():Single{return Single.Unique;}
        enum Single {Unique}`
},dir=>{
    ok(run(dir,["check","app.am","--strict"]));
    assert.equal(ok(run(dir,["run","app.am"])), 'read\njump\nUnique\n["Left","Jump"]\n');
}));

test("destructuring evaluates once and keeps each slot's type and mutability", () => fixture({
    app: `function main(){
        const (key, value)=later();
        assert(key=="key" && value==255);
        let (x, y):(int,int) = (1,2);
        x+=y;
        assert((x+y)>=5);
        const rows:Array<(int,string)>=[(x,key)];
        const (numberPart,textPart)=rows[0];
        print(text((numberPart,textPart)));
    }
    function later():(string,u8){print("once");return ("key",255);}`
},dir=>{
    ok(run(dir,["check","app.am","--strict"]));
    assert.equal(ok(run(dir,["run","app.am"])),'once\n[3,"key"]\n');
}));

test("type parameters, enum declarations and calls may span parts", () => fixture({
    app: `part Helpers; part Data;
        function main(){assert(choice()==Mode.End);print(id(9007199254740993u64));}`,
    Helpers: `function choice():Mode{return id(Mode.End);}`,
    Data: `enum Mode{Start,End} function id<T>(x:T):T{return x;}`
},dir=>assert.equal(ok(run(dir,["run","app.am"])),"9007199254740993\n")));

test("tuple snapshots, structural equality, optional results and checked tuple writes", () => fixture({
    app: `import std.Arrays
        record State(let pos:(i8, (string, f32)));
        function get(t:(u8, char)):Result<(byte, char),string>{return Ok(t);}
        function main(){
            const s=State((127,("a",16777217)));
            assert(s.pos[1][1]==16777216);
            s.pos=(0,("b",1));
            const xs:Array<(u8,char)> = [(0,"A"),(255,"β")];
            match(Arrays.at(xs,1)){
                Some(t){match(get(t)){Ok(pair){assert(pair==xs[1] && pair!=xs[0]);}Err(e){fail(e);}}}
                None{fail("expected pair");}
            }
            match(Arrays.at(xs,2)){None{}Some(t){fail("expected absence");}}
            const a=(xs, (true, "x"));
            const b=(slice(xs,0,2), (true, "x"));
            assert(a==b);
            print(encode(s.pos));
        }`
},dir=>{
    ok(run(dir,["check","app.am","--strict"]));
    assert.equal(ok(run(dir,["run","app.am"])),'[0,["b",1]]\n');
}));

test("generic calls specialize in their declaring module and reuse recursive instances", () => fixture({
    Tools: `module Tools export pair, swap, keep, repeated
        function pair<A,B>(a:A,b:B):(A,B){return (a,b);}
        function swap<X,Y>(p:(X,Y)):(Y,X){return pair(p[1], p[0]);}
        function keep<T>(value:T,n:uint):T{
            if(n==0){return local(value);}return keep(value,n-1);
        }
        function local<T>(x:T):T{return x;}
        function repeated<T>(x:T):Array<T>{return [x,x];}`,
    app: `import Tools as T import std.Arrays use T.swap
        enum Direction{North,South}
        function local(x:int):int{return x+1;}
        function main(){
            const p=T.pair<u8,Direction>(5,Direction.North);
            const q=swap(p);
            assert(q[0]==Direction.North && q[1]==5);
            assert(T.keep(5,10)==5 && T.keep("text",1)=="text");
            const a=T.repeated(q);
            match(Arrays.first(a)){Some(item){assert(item==q);}None{fail("empty");}}
            match(Arrays.first([4,5])){Some(n){assert(n==4);}None{fail("empty");}}
            match(Arrays.last<char>([])){None{}Some(c){fail(c);}}
            print(copy(10u64));
        }
        function copy<T>(x:T):T{return x;}`
},dir=>{
    ok(run(dir,["check","app.am","--strict"]));
    assert.equal(ok(run(dir,["run","app.am"])), "10\n");
    const ir=JSON.parse(ok(run(dir,["ir","app.am"])));
    const keep=ir.functions.filter(f=> f.name.startsWith("Tools$keep$0") && f.kind==="function");
    assert.equal(keep.length,2);
    assert.deepEqual(new Set(keep.map(f=>f.ty)),new Set(["String","Z"]));
}));

test("generated 64-bit integer cases agree with BigInt on both runtimes", () => {
    const lines = [];
    let state = 1487521n;
    const next = () => state = BigInt.asUintN(64,state*6364136223846793005n+1442695040888963407n);
    for (let i=0; i<48; i++) {
        const signed = i%2 === 1;
        const kind = signed ? "i64" : "u64";
        const narrow = signed ? BigInt.asIntN : BigInt.asUintN;
        const a=narrow(64,next()), b=narrow(32,next()) || 1n, c=narrow(32,next());
        for (const [left,op,right,answer] of [[a,"/",b,a/b],[a,"%",b,a%b],[c,"*",b,c*b]]) {
            lines.push(`assert((${left}${kind}) ${op} (${right}${kind}) == (${answer}${kind}));`);
        }
    }
    fixture({app:"function main(){\n"+lines.join("\n")+"\n}"},dir=>ok(run(dir,["run","app.am"])));
});

test("64-bit limits, exact arithmetic, narrowing and decimal JSON", () => fixture({
    app: `function main(){
        const top:u64=18446744073709551615;
        const bottom:i64=-9223372036854775808;
        assert(top==18446744073709551615u64 && bottom == -9223372036854775808i64);
        assert(top>9007199254740993u64 && top>=0 && bottom<0 && bottom<=-1);
        assert(top/3 == 6148914691236517205u64 && top%10==5);
        assert(bottom % -1 == 0 && -9i64 / 2 == -4 && -9i64 % 2 == -1);
        assert(4294967295u64 * 4294967295u64 == 18446744065119617025u64);
        let n:u64=9007199254740992;
        let count=0;
        while(count<3){n+=1;count+=1;}
        assert(n==9007199254740995u64);
        const xs:Array<i64> = [bottom,9223372036854775807,42];
        const asInt:int=xs[2];
        const asUint:uint=xs[2];
        const asByte:byte=xs[2];
        const asWide:u64=xs[2];
        assert(asInt==42 && asUint==42 && asByte==42 && asWide==42);
        print(encode((n,top,bottom)));
        print(-(bottom+1));
    }`
},dir=>{
    ok(run(dir,["check","app.am","--strict"]));
    assert.equal(ok(run(dir,["run","app.am"])),
        '["9007199254740995","18446744073709551615","-9223372036854775808"]\n9223372036854775807\n');
}));

for (const [label,body,pattern] of [
    ["empty enum","enum E{} function main(){}",/at least one member/],
    ["duplicate member","enum E{A,A} function main(){}",/duplicate enum member/],
    ["unknown member","enum E{A} function main(){print(E.B);}",/unknown enum member/],
    ["wrong enum","enum A{X} enum B{X} function main(){const x:A=B.X;}",/expected A, got B/],
    ["different enums","enum A{X} enum B{X} function main(){print(A.X==B.X);}",/cannot compare/],
    ["missing tag","enum E{A,B} function main(){match(E.A){E.A{}}}",/missing match arm B/],
    ["repeated tag","enum E{A,B} function main(){match(E.A){E.A{}E.A{}}}",/duplicate match arm/],
    ["foreign arm","enum A{X} enum B{X} function main(){match(A.X){B.X{}}}",/expected a member of A/],
    ["nonliteral index","function main(){const i=0;print((1,2)[i]);}",/tuple index must be/],
    ["invalid index","function main(){print((1,2)[2]);}",/tuple index out of bounds/],
    ["destructuring arity","function main(){const (a,b)=(1,2,3);}",/tuple binding needs 2/],
    ["duplicate names","function main(){const (a,a)=(1,2);}",/duplicate binding/],
    ["typed destructured write",'function main(){let (x,y)=(0,1);x="wrong";}',/expected int/],
    ["tuple arity","function main(){const p:(int,int)=(1,2,3);}",/wrong tuple arity/],
    ["tuple item",'function main(){const p:(int,bool)=(1,"true");}',/expected boolean/],
    ["invalid generic body","function f<T>(x:T):T{return 0;} function main(){f(true);}",/expected boolean, got int \(in f<boolean>\)/],
    ["generic arithmetic","function f<T>(x:T):T{return x+1;} function main(){f(true);}",/expected number, got boolean \(in f<boolean>\)/],
    ["repeated parameter","function f<T,T>(x:T):T{return x;} function main(){}",/duplicate or reserved/],
    ["tuple without a type","function alias(v){push(v,3);} function main(){alias((1,2));}",/alias\.v has no type, and a value of type \(int, int\) needs one/],
    ["inference conflict",'function f<T>(x:T,y:T):T{return x;} function main(){f(1,"1");}',/conflicting types/],
    ["unknown type","function f<T>(x:T):T{return x;} function main(){f<Bad>(1);}",/type argument/],
    ["extra type","function f<T>(x:T):T{return x;} function main(){f<int,int>(1);}",/wrong number of type/],
    ["empty array inference","import std.Arrays function main(){match(Arrays.first([])){None{}Some(n){}}}",/cannot infer/],
    ["discard generic option","import std.Arrays function main(){Arrays.first([1]);}",/handle Arrays.first/],
    ["unhandled wide mixing","function main(){print(1u64+1i64);}",/common type/],
    ["floating operand","function main(){print(1i64+1.5);}",/expected i64/],
    ["signed high","function main(){print(9223372036854775808i64);}",/i64 literal out of range/],
    ["signed low","function main(){const n:i64=-9223372036854775809;}",/i64 literal out of range/],
    ["unsigned high","function main(){const n:u64=18446744073709551616;}",/u64 literal out of range/],
    ["unsigned negative","function main(){print(-1u64);}",/negative u64/]
]) test("data types reject " + label, () => fixture({app:body},dir=>reject(run(dir,["check","app.am"]),pattern)));

for (const [label,body,pattern] of [
    ["tuple narrowing","const t:(byte,int)=(256,1);",/expected u8/],
    ["generic narrowing","identity<u8>(300);",/expected u8/],
    ["unsigned addition","print(18446744073709551615u64+1);",/u64 overflow/],
    ["unsigned subtraction","print(0u64-1);",/u64 overflow/],
    ["unsigned multiplication","const m=18446744073709551615u64;print(m*m);",/u64 overflow/],
    ["signed multiplication","print(9223372036854775807i64*2);",/i64 overflow/],
    ["intermediate overflow","print((9223372036854775807i64+1)-1);",/i64 overflow/],
    ["most negative negation","const x=-9223372036854775808i64;print(-x);",/i64 overflow/],
    ["most negative quotient","print(-9223372036854775808i64 / -1);",/i64 overflow/],
    ["zero division","print(1u64/0);",/division by zero/],
    ["zero remainder","print(10i64%0);",/division by zero/],
    ["large narrowing","const unsafe:int=9007199254740992u64;",/outside the safe range/],
    ["unsigned to signed","const n:i64=18446744073709551615u64;",/i64 overflow/],
    ["signed to unsigned","const n:u64=-1i64;",/u64 overflow/]
]) test("runtime guards catch " + label, () => fixture({
    app:"function identity<T>(v:T):T{return v;} function alias(v){push(v,3);} function main(){"+body+"}"
},dir=>reject(run(dir,["run","app.am"]),pattern)));

// These use the same source and expectations on Node and the standalone SDK.
for (const [ty, lo, hi] of [
    ["i8",-128,127], ["u8",0,255], ["i16",-32768,32767], ["u16",0,65535],
    ["i32",-2147483648,2147483647], ["u32",0,4294967295]
]) test(ty + " checks both bounds and widens intermediate integer arithmetic", () => fixture({
    app: `function keep(n:${ty}):${ty}{return n;}
        function main(){
            const xs:Array<${ty}> = [${lo}, ${hi}];
            assert(keep(xs[0]) == ${lo});
            assert(keep(xs[1]) == ${hi});
            const sum:int=xs[1]+1;
            assert(sum == ${hi+1});
            assert(keep(sum-1) == xs[1]);
        }`,
    below: `function narrow(n:int):${ty}{return n;} function main(){print(narrow(${lo-1}));}`,
    above: `function main(){let n:${ty}=${hi};while(n<=${hi}){n+=1;}}`
}, dir => {
    ok(run(dir, ["check","app.am","--strict"]));
    ok(run(dir, ["run","app.am"]));
    for (const bad of ["below", "above"]) reject(run(dir, ["run",bad+".am"]),new RegExp("expected "+ty));
}));

test("typed fields, binary32 assignments, aliases and nested snapshots", () => fixture({
    app: `record Sprite(let channel:byte, let x:f32, visible:bool);
        function round(x:f64):f32{return x;}
        function id(xs:Array<Array<u8>>):Array<Array<byte>>{return xs;}
        function main(){
            const s=Sprite(250,16777216,true);
            s.channel+=5;
            assert(s.channel==255 && s.visible);
            let i=0;
            while(i<3){s.x+=1;i+=1;}
            assert(s.x==16777216);
            assert(round(16777219)==16777220);
            assert(round(1/3)==0.3333333432674408);
            const xs:Array<f32> = [16777217, -16777219];
            assert(xs[0]==16777216 && xs[1]==-16777220);
            const rows:Array<Array<u8>>=id([[0],[s.channel]]);
            assert(rows[1][0]==255);
        }`
}, dir => {
    ok(run(dir, ["check","app.am","--strict"]));
    ok(run(dir, ["run","app.am"]));
}));

test("game data rejects overflowing components at module boundaries", () => fixture({
    color: "import std.Color function main(){Color.Rgba(0,1,2,256);}",
    packed: "import std.Color function main(){Color.unpack(-1);}",
    geometry: "import std.Geometry as G function main(){const p=G.Vec2(2^127,0);G.add2(p,p);}"
}, dir => {
    reject(run(dir, ["run","color.am"]),/expected u8/);
    reject(run(dir, ["run","packed.am"]),/expected u32/);
    reject(run(dir, ["run","geometry.am"]),/expected f32/);
}));

test("char accepts one scalar and interoperates with string and Result", () => fixture({
    app: `function pick(s:string):Result<char,u8>{if(s==""){return Err(255);}return Ok(s);}
        function main(){
            const cs:Array<char> = ["é","🦫","a"];
            let all="";
            for(const c of cs){all+=c;}
            assert(all=="é🦫a" && cs[2]<"b");
            match(pick(cs[1])){Ok(c){assert(c+"!"=="🦫!");}Err(e){fail("missing");}}
            match(pick("")){Err(n){assert(n==255);}Ok(c){fail(c);}}
        }`
}, dir => {
    ok(run(dir, ["check","app.am","--strict"]));
    ok(run(dir, ["run","app.am"]));
}));

for (const [label,body,pattern] of [
    ["fractional integer", "const n:u8=3/2;", /expected u8/],
    ["mutable field", "const s=Sprite(255);s.channel+=1;", /expected u8/],
    ["negative byte", "const n:byte=-1;", /expected u8/],
    ["overflow during multiplication", "const n:u32=4294967295;print(n*n);", /safe range/],
    ["untyped snapshot", "const raw=list(list(256));const xs:Array<Array<u8>>=raw;", /expected u8/],
    ["f32 overflow", "const x:f32=2^128;", /expected f32/],
    ["nonfinite f32", "const x:f32=NaN;", /expected f32/],
    ["empty char", 'const c:char="";', /expected char/],
    ["two scalars", 'const c:char="ab";', /expected char/],
    ["combining sequence", 'const c:char="e\u0301";', /expected char/],
    ["unpaired surrogate", 'const c:char="🦫"[0];', /expected char/],
    ["out-of-range Some", 'match(bad()){Some(n){}None{}}', /expected u8/]
]) test("scalar guard rejects " + label, () => fixture({
    app: "record Sprite(let channel:u8);function bad():Option<u8>{return Some(256);}function main(){"+body+"}"
}, dir => reject(run(dir, ["run","app.am"]),pattern)));

test("Option matches forward calls once, forwards across modules and preserves false", () => fixture({
    Lib: `module Lib export lookup
        function lookup(n:i8):Option<Array<Array<byte>>>{
            if(n<0){return None;}return Some([[n,255]]);
        }`,
    app: `import Lib
        function main(){
            match(next(0)){None{fail("missing");}Some(xs){assert(xs[0][1]==255);}}
            match(next(-1)){Some(xs){fail("unexpected");}None{print("none");}}
            match(flag()){Some(b){assert(!b);}None{fail("false is present");}}
        }
        function next(n:i8):Option<Array<Array<u8>>>{print(n);return Lib.lookup(n);}
        function flag():Option<bool>{return Some(false);}`
}, dir => {
    ok(run(dir, ["check","app.am","--strict"]));
    assert.equal(ok(run(dir, ["run","app.am"])), "0\n-1\nnone\n");
}));

for (const [label,body,pattern] of [
    ["discard", "function main(){get();}", /handle get with match/],
    ["erasure", "function main(){const x:Any=get();}", /handle get with match/],
    ["missing None", "function main(){match(get()){Some(x){}}}", /missing match arm None/],
    ["duplicate None", "function main(){match(get()){None{}None{}}}", /duplicate match arm None/],
    ["payload for None", "function main(){match(get()){Some(x){}None(e){}}}", /None expects 0 payload values, got 1/],
    ["Result arms", "function main(){match(get()){Ok(x){}Err(e){}}}", /unknown enum member Option<u8>\.Ok/],
    ["wrong payload", 'function f():Option<u8>{return Some("a");} function main(){}', /Some\.value expected u8/],
    ["untyped payload", "function f():Option<Array>{return None;}function main(){}", /Option payload/],
    ["widened forwarding", "function f():Option<int>{return get();} function main(){}", /forwarded Option types/],
    ["wrong family", "function f():Result<u8,bool>{return get();} function main(){}", /forwarded Result types/],
    ["entry", "function main():Option<u8>{return None;}", /Option requires/]
]) test("Option rejects " + label, () => fixture({
    app: "function get():Option<u8>{return Some(0);}"+body
}, dir => reject(run(dir, ["check","app.am"]),pattern)));

test("Result calls are exhaustive, evaluated once and forwarded across modules", () => fixture({
    Lib: `module Lib import std.Numbers export parse
        function parse(s:string):Result<int,string>{return Numbers.integer(s);}`,
    app: `import Lib import std.Numbers import std.Fs import std.Ranking
        function main(){
            match (Lib.parse("-9007199254740991")) {
                Err(e){fail(e);} Ok(n){assert(n == -9007199254740991);}
            }
            match (Lib.parse("9007199254740992")) {
                Ok(n){fail("overflow");} Err(e){assert(contains(e,"safe range"));}
            }
            match (Numbers.decimal("1e5000")) {
                Ok(n){fail("infinity");} Err(e){assert(contains(e,"finite"));}
            }
            match (Fs.create("out","hello")) { Ok(done){assert(done);} Err(e){fail(e);} }
            match (Fs.create("out","oops")) { Ok(done){fail("overwrite");} Err(e){assert(e!="");} }
            match (Fs.openText("out")) { Ok(data){assert(data=="hello");} Err(e){fail(e);} }
            match (Fs.openText("missing")) { Err(e){assert(e!="");} Ok(data){fail("missing");} }
            match (Ranking.select([1,3,3],2)) {
                Ok(ids){assert(ids[0]==1 && ids[1]==2);} Err(e){fail(e);}
            }
            match (later()) { Ok(value){fail("expected error");} Err(code){print(code);} }
        }
        function later():Result<boolean,uint>{return Err(7);}`
}, dir => {
    ok(run(dir, ["check","app.am","--strict"]));
    assert.equal(ok(run(dir, ["run","app.am"])), "7\n");
}));

for (const [label, body, pattern] of [
    ["discard", "readIt();", /handle readIt with match/],
    ["erasure", "const x:Any=readIt();", /handle readIt/],
    ["nested", "print(readIt());", /handle readIt/],
    ["missing arm", "match(readIt()){Ok(n){print(n);}}", /expected 'Err'/],
    ["duplicate arm", "match(readIt()){Err(e){} Err(e){}}", /expected 'Ok'/],
    ["payload", "match(readIt()){Ok(n){const x:string=n;} Err(e){}}", /expected string/],
    ["ordinary value", "match(len([])){Ok(n){}Err(e){}}", /expected a Result call/]
]) test("Result rejects " + label, () => fixture({
    app: 'function readIt():Result<int,string>{return Ok(4);} function main(){' + body + '}'
}, dir => reject(run(dir,["check","app.am"]),pattern)));

for (const [body, pattern] of [
    ['return Ok("x");',/Ok expected int/], ['return Err(false);',/Err expected string/],
    ['return other();',/forwarded Result types/], ['return list(true,1);',/expected a Result call/]
]) test("Result construction rejects " + body, () => fixture({
    app: 'function other():Result<string,int>{return Err(1);} function f():Result<int,string>{'+body+'} function main(){}'
}, dir => reject(run(dir,["check","app.am"]),pattern)));

test("aliases share writes while snapshots outlive the originating frame", () => fixture({
    app: `import std.Arrays
        function freeze(b:IntBuffer):Array<int>{
            const alias=b;
            const old=Arrays.toInts(b);
            alias[0]=9;
            Arrays.appendInt(alias,4);
            return old;
        }
        function main(){
            const b=Arrays.filled(2,5);
            const old=freeze(b);
            assert(len(old)==2 && old[0]==5 && len(b)==3 && b[0]==9);
            const s=Arrays.strings();
            const alias=s;
            Arrays.appendString(s,"first");
            const prior=Arrays.toStrings(alias);
            Arrays.appendString(alias,"next");
            assert(len(prior)==1 && len(Arrays.toStrings(s))==2);
            const child=list(1);
            const both=list(child);
            push(both,child);
            assert(len(both)==2);
        }`
}, dir => ok(run(dir,["run","app.am"]))));

for (const [label, src, pattern] of [
    ["write via alias", "import std.Arrays function main(){const b=Arrays.filled(1,2);const a=b;a[1]=0;}", /out of bounds/],
    ["list cycle", "function main(){const a=list();const b=list(a);push(a,b);}", /cyclic reference/],
    ["record cycle", "record Box(let item);function main(){const a=Box(1);const b=list(a);a.item=b;}", /cyclic reference/]
]) test("reject " + label, () => fixture({app:src}, dir => reject(run(dir,["run","app.am"]),pattern)));

test("bounded UTF-8 and CSV across every small window including escaped quotes and CRLF", () => fixture({
    app: `import std.Csv import std.Fs
        function main(){
            let width=4;
            while(width<30){
                let pos=0;
                let rows=0;
                let batch=Csv.start();
                while(!batch.done){
                    const chunk=Fs.readChunk("data",pos,width);
                    assert(chunk.ok && chunk.next-pos<=width && (chunk.eof || chunk.next>pos));
                    pos=chunk.next;
                    batch=Csv.feed(batch,chunk.value,chunk.eof,64);
                    assert(batch.error=="");
                    for(const raw of batch.records){
                        const row=Csv.next(raw,0);
                        assert(row.ok);
                        if(rows==0){assert(row.fields[0]=="a😀é" && row.fields[1]=="b\\\"c\\r\\nd");}
                        if(rows==1){assert(len(row.fields)==1 && row.fields[0]=="");}
                        if(rows==2){assert(row.fields[0]=="終" && row.fields[1]=="x");}
                        rows+=1;
                    }
                }
                assert(rows==3);
                width+=1;
            }
            assert(!Fs.readChunk("bad",0,4).ok && !Fs.readChunk("cut",0,4).ok);
            assert(!Fs.readChunk("data",2,8).ok && !Fs.readChunk("data",0,3).ok);
            assert(!Fs.readChunk("data",9007199254740991,4).ok && !Fs.readChunk(".",0,4).ok);
            const first=Csv.feed(Csv.start(),"abcd",false,4);
            assert(first.error=="" && Csv.feed(first,"x",true,4).error!="");
            assert(Csv.feed(Csv.start(),"\\\"oops",true,8).error!="");
        }`
}, dir => {
    fs.writeFileSync(path.join(dir,"data"), 'a😀é,"b""c\r\nd"\r\n\r\n終,x');
    fs.writeFileSync(path.join(dir,"bad"), Buffer.from([0xed,0xa0,0x80]));
    fs.writeFileSync(path.join(dir,"cut"), Buffer.from([0x61,0x62,0xf0,0x90]));
    ok(run(dir,["run","app.am"]));
}));

test("oversized stream drains to the next line and preserves a bare CR", () => fixture({
    app: 'import std.Cli function main(){assert(!Cli.readLine(8).ok);assert(Cli.readLine(3).value=="a\\r");}'
}, dir => ok(run(dir,["run","app.am"],"x".repeat(2**21)+"\na\r"))));

test("Cli.write reports a closed pipe without a signal or stack trace", () => fixture({
    app: 'import std.Cli function main(){Cli.write("hello");}'
}, dir => {
    ok(run(dir,["build","app.am","writer.cjs"]));
    const writer = path.join(dir,"writer.cjs");
    const code = 'import os,sys\nr,w=os.pipe()\nos.close(r)\nos.dup2(w,1)\nos.execv(sys.argv[1],sys.argv[1:])';
    const r = spawnSync("python3",["-c",code,...(sdk ? [writer] : [process.execPath,writer])],
        {cwd:dir,encoding:"utf8",timeout:10000});
    reject(r,/^short write\n$/);
}));

if (!sdk) test("leaderboard retains a checked snapshot and agrees with stable full sort", () => temporary(dir => {
    ok(run(dir, ["library",path.join(root,"std/Ranking.am"),"ranking.cjs"]));
    const ranking = require(path.join(dir,"ranking.cjs"));
    const leaderboard = require(examples("leaderboard.cjs"));
    const items = Array.from({length:513},(_,i) => ({id:String(i),score:i%11-5}));
    const expected = structuredClone(items).sort((a,b) => b.score-a.score).slice(0,39);
    const selected = leaderboard(ranking, items, 39);
    items[10].score = -100;
    items.reverse();
    assert.deepEqual(selected,expected);
    assert.ok(Object.isFrozen(selected) && selected.every(Object.isFrozen));
    assert.throws(() => leaderboard(ranking,items,-1), RangeError);
    assert.throws(() => leaderboard(ranking,[{id:"x",score:1.25}],1),/expected int/);
    const hostile = new Proxy([], {get:(_,key) => key==="length" ? Infinity : 1});
    assert.throws(() => ranking.select(hostile,1),/array length/);
    const error = ranking.select([],1);
    assert.ok(Object.isFrozen(error) && !error.ok && !("value" in error));
}));

test("native register values survive normal exit, nested loops and a mid-expression fallback", () => fixture({
    app: `import std.Arrays
        function main(){
            const b=Arrays.filled(5,0);
            let i=0;
            let sum=0;
            while(i<5){
                sum+=i+4294967295;
                b[i]=sum;
                let j=0;
                while(j<2){sum+=j;j+=1;}
                const sign=(2-i)*0;
                sum+=sign;
                i+=1;
            }
            assert(sum==21474836490 && i==5 && b[4]==21474836489);
            let k=0;
            let total=0;
            while(k<5){total+=b[k]-b[k]+k%3+k%2;k+=1;}
            assert(total==6 && k==5);
        }`
}, dir => ok(run(dir,["run","app.am"]))));

test("ranking preserves ties, safe endpoints and rejected counts after changing strategies", () => fixture({
    app: `import std.Arrays import std.Cli import std.Numbers import std.Ranking import std.Text
        function main(){
            const b=Arrays.ints();
            for (const v of Text.split(Cli.stdin(),",")){Arrays.appendInt(b,Numbers.parseInt(v));}
            const scores=Arrays.toInts(b);
            const counts:Array<int>=[-1,0,1,10,16,17,50,256,1024,1025];
            for (const k of counts) {
                match (Ranking.select(scores,k)){
                    Err(e){print(e);}
                    Ok(ids){print(encode(ids));}
                }
            }
        }`
}, dir => {
    const bad = "count must be between zero and the number of scores";
    for (const xs of [
        Array.from({length:1024},(_,i)=>i<80 ? 90-i : i%97),
        Array.from({length:1024},(_,i)=>i<400 ? i%5 : 100+i%9),
        Array.from({length:1024},(_,i)=>i%17===0 ? Number.MIN_SAFE_INTEGER : Number.MAX_SAFE_INTEGER)
    ]) {
        const sorted = xs.map((_,i)=>i).sort((a,b)=>xs[b]-xs[a] || a-b);
        const expected = [bad,...[0,1,10,16,17,50,256,1024].map(k=>JSON.stringify(sorted.slice(0,k))),bad];
        assert.deepEqual(ok(run(dir,["run","app.am"],xs.join(","))).trim().split("\n"),expected);
    }
}));

if (!sdk) test("reusing a ranking snapshot never re-reads a mutable source", () => temporary(dir => {
    ok(run(dir,["library",path.join(root,"std/Ranking.am"),"ranking.cjs"]));
    const lib = require(path.join(dir,"ranking.cjs"));
    const raw = [8,11,8];
    const saved = lib.snapshot(raw);
    raw[1] = NaN;
    assert.ok(Object.isFrozen(saved));
    assert.equal(lib.snapshot(saved),saved);
    assert.deepEqual(lib.select(saved,2),{ok:true,value:[1,0]});
    assert.throws(()=>lib.select(raw,2),/expected int/);
    assert.throws(()=>lib.select([1,NaN],-1),/expected int/);
}));

test("numbers print the same way on both targets", () => fixture({
    main: `function main() {
    print(1 / 100000000); print(1 / 10000000000); print(1 / 1000000);
    const zero = 0 * -1;
    print(zero); print(1 / zero);
}
`
}, dir => assert.equal(ok(run(dir,["run","main.am"])),"1e-8\n1e-10\n0.000001\n0\n-Infinity\n")));

if (!sdk) test("a variant that throws is named with its input", () => fixture({
    main: `algorithm first(xs: Array<int>, n: int): int { return len(xs) - len(xs); }
variant peek when (len(xs) >= 0) { return xs[0] - xs[0]; }
function main() { print(first([], 1)); }
`
}, dir => reject(run(dir,["run","main.am"]),/first\.peek failed on \[\[\],1\]: index out of bounds: 0/)));

// Snapshots are only frozen when they leave a library, so every way out needs
// a case here. A caller that could write to one would change checked data.
if (!sdk) test("no snapshot leaves a library unfrozen, however it is wrapped", () => temporary(dir => {
    fs.writeFileSync(path.join(dir,"exits.am"), `module Exits
        import std.Arrays
        export plain, rows, ok, failure, keep, Box, box, bag, back, total
        record Box(items: Array<int>, more: Array<int>, name: string);
        record Inner(items: Array<int>);
        function plain(n: uint): Array<int> { return Arrays.range(0, n); }
        function rows(n: uint): Array<Array<int>> { return Arrays.chunks(Arrays.range(0, n), 3); }
        function ok(n: uint): Result<Array<int>, string> { return Ok(Arrays.range(0, n)); }
        function failure(n: uint): Result<int, Array<int>> { return Err(Arrays.range(0, n)); }
        function keep(xs: Array<int>): Array<int> { return xs; }
        function box(n: uint): Box { return Box(Arrays.range(0, n), Arrays.range(1, n), "b"); }
        function back(b: Box): Array<int> { return b.items; }
        function total(xs: Array<int>): int { let t = 0; let i = 0; while (i < len(xs)) { t += xs[i]; i += 1; } return t; }
        function bag(n: uint) {
            const inner = list(Arrays.range(0, n), "text", Inner(Arrays.range(2, n)));
            return list(inner, Arrays.chunks(Arrays.range(0, n), 4), inner);
        }
    `);
    ok(run(dir,["library","exits.am","exits.cjs"]));
    const lib = require(path.join(dir,"exits.cjs"));
    const visit = (value, found, seen = new Set()) => {
        if (value === null || typeof value !== "object" || seen.has(value)) return found;
        seen.add(value);
        if (Array.isArray(value) && value.length && value.every(x => typeof x === "number")) found.push(value);
        for (const key of Reflect.ownKeys(value)) visit(value[key], found, seen);
        return found;
    };
    for (const n of [12, 120]) {
        const boxed = lib.box(n), made = {plain:lib.plain(n), rows:lib.rows(n), ok:lib.ok(n), failure:lib.failure(n),
            box:boxed, back:lib.back(boxed), bag:lib.bag(n), keep:lib.keep(Array.from({length:n},(_,i) => i))};
        for (const [name, value] of Object.entries(made)) {
            const arrays = visit(value, []);
            assert.ok(arrays.length > 0, name);
            for (const xs of arrays) {
                assert.ok(Object.isFrozen(xs), name + " " + n);
                assert.throws(() => { xs[0] = 99; }, TypeError);
                assert.throws(() => xs.push(1), TypeError);
            }
        }
        assert.ok(Object.isFrozen(made.rows) && Object.isFrozen(made.bag[1]));
        // A snapshot that comes back keeps its identity on every trip.
        const saved = made.plain;
        for (let i = 0; i < 3; i++) {
            assert.equal(lib.total(saved), n * (n - 1) / 2);
            assert.equal(lib.keep(saved), saved);
        }
        assert.equal(lib.back(boxed), boxed.items);
        // Another library's snapshot is ordinary input: checked and copied.
        ok(run(dir,["library","exits.am","other" + n + ".cjs"]));
        const other = require(path.join(dir,"other" + n + ".cjs"));
        assert.notEqual(other.keep(saved), saved);
        assert.deepEqual(other.keep(saved), saved);
    }
}));
test("a snapshot stays immutable through an untyped alias", () => fixture({
    push: "function main() { const xs: Array<int> = [1, 2]; const any = list(xs); push(any[0], 3); }",
    pop: "function main() { const xs: Array<int> = [1, 2]; const any = list(xs); pop(any[0]); }",
    bounds: `import std.Arrays
function main() { const xs = Arrays.range(0, 4); let i = 0; while (i < 9) { print(xs[i]); i += 1; } }`,
    below: `import std.Arrays
function main() { const xs = Arrays.range(0, 4); let i = 1; while (i > -3) { print(xs[i]); i -= 1; } }`,
}, dir => {
    reject(run(dir,["run","push.am"]),/typed array/);
    reject(run(dir,["run","pop.am"]),/typed array/);
    reject(run(dir,["run","bounds.am"]),/index out of bounds: 4/);
    reject(run(dir,["run","below.am"]),/index out of bounds: -1/);
}));

test("for visits code points on checked and native paths while indexing uses code units", () => fixture({
    app: `function count(s:string):int{
        let n=0;
        for(const c of s){n+=1;}
        return n;
    }
    function dynamic(xs):int{let n=0;for(const c of xs){n+=1;}return n;}
    function main(){
        const s="x🦫𝄞😀a🦫";
        assert(len(s)==10 && len(s[1])==1 && len(s[2])==1);
        assert(count(s)==6 && count("")==0 && count("x🦫")==2);
        assert(dynamic(s)==6 && dynamic(["🦫", "ab"])==2);
        let seen=0;
        let copy="";
        for(const c of s){
            const d:char=c;
            if(d=="🦫"){seen+=1;}
            copy=copy+d;
        }
        assert(seen==2 && copy==s);
        let n=0;
        for(const c of s){n+=1;if(c=="a"){n+=10;}}
        assert(n==16);
        assert(count(slice(s,1,2)+"b"+slice(s,2,3))==3);
        assert(count("é")==2);
        print(copy);
    }`
},dir=>{
    const report=ok(run(dir,["loops","app.am"]));
    assert.ok((report.match(/native integer loop/g)||[]).length>=2);
    assert.equal(ok(run(dir,["run","app.am"])),"x🦫𝄞😀a🦫\n");
}));

test("tag ordinals survive argument passing, return, cold exits, re-entry and reassignment", () => fixture({
    app: `enum Action { Left, Right, Jump, Wait }
    function next(a:Action):Action{
        match(a) {
            Action.Wait{return Action.Left;}
            Action.Right{return Action.Jump;}
            Action.Left{return Action.Right;}
            Action.Jump{return Action.Wait;}
        }
    }
    function main(){
        let a=Action.Left;
        let score=0;
        let i=0;
        while(i<101){
            a=next(a);
            match(a){
                Action.Jump{score+=10;}
                Action.Right{score+=1;}
                Action.Left{score-=1;}
                Action.Wait{if(i==6){print(a);}}
            }
            if(i==13){print(a);}
            if(a!=Action.Wait && a==Action.Right){score+=2;}
            i+=1;
        }
        assert(score==303);
        print(a);
        print(next(a));
    }`
},dir=>{
    assert.match(ok(run(dir,["loops","app.am"])),/native integer loop, except a branch/);
    assert.equal(ok(run(dir,["run","app.am"])),"Wait\nJump\nRight\nJump\n");
}));

test("type benchmark keeps all eight loops native and checks every answer", () => temporary(dir=>{
    const file=path.join(root,"benchmarks","types.am");
    ok(run(dir,["check",file,"--strict"]));
    const report=ok(run(dir,["loops",file]));
    assert.equal((report.match(/native integer loop/g)||[]).length,8,report);
    assert.equal(ok(run(dir,["run",file])).trim().split("\n").length,8);
}));

test("bounded words and binary32 round on each write through variables, aliased cells and calls", () => fixture({
    app: `record P(let x:f32, let n:i16);
    function step(x:f32):f32{return x+1;}
    function small(n:i32):i32{return n-1;}
    function main(){
        const p=P(16777216,7);
        const alias=p;
        let x:f32=16777216;
        let i:u16=0;
        let n:i32=80;
        while(i<80){
            p.x+=1;
            x=step(x);
            alias.n+=1;
            n=small(n);
            assert(x==p.x && p.n==8+i);
            i+=1;
        }
        assert(n==0 && x==16777216 && p.x==16777216 && p.n==87);
        const xs:Array<u32>=[0,4294967295,3];
        let sum=0;
        for(const item of xs){sum+=item;}
        assert(sum==4294967298);
        let j=0;
        let z:f32=-1;
        while(j<160){z=z/2;j+=1;}
        assert(1/z<0);
        print("ok");
    }`
},dir=>{
    const report=ok(run(dir,["loops","app.am"]));
    assert.equal((report.match(/native integer loop/g)||[]).length,3,report);
    assert.equal(ok(run(dir,["run","app.am"])),"ok\n");
}));

for (const [ty,lo,hi] of [["i8",-128,127],["u8",0,255],["i16",-32768,32767],["u16",0,65535],
    ["i32",-2147483648,2147483647],["u32",0,4294967295]]) {
    for (const side of ["low","high"]) test(ty+" "+side+" guard preserves the first failed write",()=>fixture({
        app:`record Cell(let value:${ty});
        function main(){
            const c=Cell(${lo+4});
            let x:${ty}=${hi-4};
            let i=0;
            while(i<10){
                ${side==="low"?"c.value-=1;":"x+=1;"}
                i+=1;
            }
        }`
    }, dir=>{
        assert.match(ok(run(dir,["loops","app.am"])),/native integer loop/);
        reject(run(dir,["run","app.am"]),new RegExp("expected "+ty));
    }));
}
test("native f32 catches overflow before an aliased write and rejects NaN",()=>fixture({
    overflow:'record P(let x:f32); function main(){const p=P(1);let i=0;while(i<130){p.x*=2;i+=1;}}',
    nan:"function main(){let x:f32=1;let i=0;while(i<2){x=0/(1-i);i+=1;}}"
},dir=>{
    for(const name of ["overflow.am","nan.am"]){
        assert.match(ok(run(dir,["loops",name])),/native integer loop/);
        reject(run(dir,["run",name]),/expected f32/);
    }
}));

test("frame playback retains moved data across functions, matches and slices",()=>temporary(dir=>{
    const file=examples("frames.am");
    ok(run(dir,["check",file,"--strict"]));
    assert.match(ok(run(dir,["test",file])),/PASS retainedFrame/);
    assert.equal(ok(run(dir,["run",file])),'{"x":5.5,"y":1.25}\n');
    const report=ok(run(dir,["loops",file]));
    assert.doesNotMatch(report,/\$\d|t\$\$/);
}));

test("records, payloads and a type parameter named R work across parts and aliases", () => fixture({
    Domain:`module Domain
        export Pair, Entry, R, pack, choose
        part API;
        part Data;`,
    API:`function pack<T>(a:T,b:R):Pair<T,R>{return Pair(a,b);}
        function choose<R>(p:Pair<R,int>):R{return p.key;}`,
    Data:`enum Entry{Reset, Tag(R), Move(f32,f32), Batch(Array<(u64,char)>)}
        record R(n:int);
        record Pair<K,V>(key:K,value:V);`,
    app:`import Domain as D import Domain as Other
        import std.Arrays
        use D.Pair, Other.R, D.Entry
        record Body(let x:f32, player:R);
        function readEvent():Entry{print("read");return Entry.Move(1.25,-2);}
        function pick(xs:Array<Body>):Option<Body>{return Arrays.first(xs);}
        function identity<R>(x:R):R{return x;}
        function main(){
            const r:R=R(13);
            const p:D.Pair<R,int>=Pair(r,1);
            assert(D.choose(p).n==13);
            assert(p==Other.Pair(r,1));
            const q=Other.pack(Entry.Tag(r),r);
            assert(q.value.n==13 && D.pack(Entry.Reset,r).key==Entry.Reset);
            match(readEvent()){
                D.Entry.Reset{fail("reset");}
                Other.Entry.Move(dx,dy){assert(dx+dy==-0.75);}
                Entry.Batch(xs){fail("batch");}
                Entry.Tag(t){fail("tag");}
            }
            match(q.key){
                Entry.Reset{}
                Entry.Move(dx,dy){}
                Entry.Tag(t){print(t.n);}
                Entry.Batch(xs){}
            }
            const xs:Array<Array<Body>>=[[Body(2,r)]];
            match(pick(xs[0])){
                Some(b){const saved=identity(b);saved.x+=3;}
                None{fail("empty");}
            }
            assert(xs[0][0].x==5 && xs[0][0].player==r);
            const big=9007199254740993u64;
            const item=Entry.Batch([(big,"🦫")]);
            assert(item==Entry.Batch([(big,"🦫")]) && item!=Entry.Batch([]));
            const items:Array<Entry>=[item];
            assert(contains(items,Entry.Batch([(big,"🦫")])));
            print(encode(item));
        }`
},dir=>{
    ok(run(dir,["check","app.am","--strict"]));
    assert.equal(ok(run(dir,["run","app.am"])),`read\n13\n{"tag":"Batch","values":[[["9007199254740993","🦫"]]]}\n`);
    const ir=JSON.parse(ok(run(dir,["ir","app.am"])));
    assert.equal(ir.functions.filter(f=>f.kind==="record" && f.name.startsWith("Domain$Pair$0")).length,2);
}));

test("drain resets every alias, preserves signed zero and re-enters loops after storage moves",()=>fixture({
    app:`import std.Arrays import std.Slices
    algorithm copy(n:uint):Array<int>{
        const b=Arrays.filled(n,2);
        return Arrays.drainInts(b);
    }
    function make():Slices.Slice<int>{
        const b=Arrays.filled(5,-0);
        const alias=b;
        b[3]=7;
        const original=Arrays.toInts(alias);
        const saved=Arrays.drainInts(alias);
        assert(len(b)==0 && len(Arrays.drainInts(b))==0);
        Arrays.appendInt(b,100);
        assert(alias[0]==100 && 1/saved[0]<0 && original[3]==7);
        return Slices.all(saved);
    }
    function main(){
        const s=make();
        match(Slices.window(s,2,5)){
            Some(w){
                match(Slices.window(w,1,2)){
                    Some(z){match(Slices.copy(z)){Some(xs){print(encode(xs));}None{fail("copy");}}}
                    None{fail("window");}
                }
                match(Slices.at(w,9007199254740991)){Some(n){fail("oversize");}None{}}
                match(Slices.window(w,3,3)){Some(empty){assert(empty.start==empty.end);}None{fail("end");}}
            }
            None{fail("window");}
        }
        const invalid=Slices.Slice(s.items,5,2);
        match(Slices.copy(invalid)){Some(xs){fail("bad bounds");}None{}}
        const names=Arrays.strings();
        Arrays.appendString(names,"kept");
        const key=Arrays.drainStrings(names);
        Arrays.appendString(names,"new");
        assert(key[0]=="kept" && Arrays.toStrings(names)[0]=="new");
        const b=Arrays.filled(2,1);
        const alias=b;
        let i=0;
        while(i<50){
            b[0]+=1;
            if(i==19){
                const old=Arrays.drainInts(alias);
                assert(old[0]==21);
                Arrays.appendInt(alias,0);
            }
            i+=1;
        }
        assert(b[0]==30 && copy(3)[2]==2);
    }`
},dir=>{
    ok(run(dir,["check","app.am","--strict"]));
    assert.equal(ok(run(dir,["run","app.am"])),"[7]\n");
}));

test("64-bit extrema and abs preserve exact type, order and one evaluation",()=>fixture({
    app:`function signed(n:i64):i64{print(n);return n;}
    function main(){
        assert(abs(-9223372036854775807i64)==9223372036854775807i64);
        assert(abs(18446744073709551615u64)==18446744073709551615u64);
        assert(max(0,9007199254740993u64)==9007199254740993u64);
        assert(min(-9223372036854775808i64,0)==-9223372036854775808i64);
        assert(max(signed(1),signed(2))==2);
        assert(min(1,2)==1 && max(2.5,3)==3);
    }`
},dir=>assert.equal(ok(run(dir,["run","app.am"])),"1\n2\n")));

for (const [label,body,pattern] of [
    ["missing arguments","record Box<T>(v:T); function f(x:Box){}",/missing type arguments/],
    ["wrong arity","record Box<T>(v:T); function f(x:Box<int,int>){}",/wrong number/],
    ["mutable template","record Box<T>(let v:T); function f(xs:Array<Box<Array<int>>>){}",/data record/],
    ["bound type","record Box<T>(v:T); function f(){const x:Box<int>=Box(true);}",/expected Box<int>/],
    ["element mismatch","record A(x:int);record B(x:int);function f(){const xs:Array<A>=[B(1)];}",/expected A/],
    ["dynamic field","record Bad(v);function f():Option<Array<Bad>>{return None;}",/data record/],
    ["mutable back edge","record Bad(let xs:Array<Bad>);",/data record/],
    ["private record","export f record A(x:int);function f():Option<A>{return None;}",/cannot export/],
    ["private generic","export f record A<T>(x:T);function f():Array<A<int>>{return [];}",/cannot export/],
    ["wrong payload","enum E{X(int)} function f(){const v=E.X(true);}",/expected int/],
    ["missing payload","enum E{X(int)} function f(){const v=E.X;}",/expects 1 payload/],
    ["extra payload","enum E{X} function f(){const v=E.X(1);}",/expects 0 payload/],
    ["binding count","enum E{X(int,int)} function f(e:E){match(e){E.X(x){}}}",/expects 2 payload/],
    ["binding scope","enum E{X(int)} function f(e:E){match(e){E.X(x){}} print(x);}",/unknown binding/],
    ["binding twice","enum E{X(int,int)} function f(e:E){match(e){E.X(x,x){}}}",/duplicate binding/],
    ["binding write","enum E{X(int)} function f(e:E){match(e){E.X(x){x=0;}}}",/immutable binding/],
    ["buffer parameter","import std.Arrays algorithm f(x:IntBuffer):Array<int>{return Arrays.drainInts(x);}",/only drain a scratch/],
    ["mixed wide signs","function f(){print(max(1i64,1u64));}",/common type/]
]) test("data boundary rejects "+label,()=>fixture({app:body+" function main(){}"},dir=>reject(run(dir,["check","app.am"]),pattern)));

for(const [label,body,pattern] of [
    ["abs minimum","print(abs(-9223372036854775808i64));",/i64 overflow/],
    ["empty moved buffer","const b=Arrays.filled(1,9);const c=b;Arrays.drainInts(c);print(b[0]);",/index out of bounds/],
    ["narrow payload","print(Event.Byte(256));",/expected u8/],
    ["erased record","const xs=list(Box(true));const y:Array<Box<int>>=xs;",/expected Box/]
]) test("data runtime rejects "+label,()=>fixture({app:"import std.Arrays enum Event{Byte(u8)} record Box<T>(value:T); function main(){"+body+"}"},dir=>reject(run(dir,["run","app.am"]),pattern)));

test("enum arrays preserve tag order and identity through indexing, for, slicing and a cold branch",()=>fixture({
    app:`enum A{West,North,East,South}
    enum B{West,North,East,South}
    function reverse(a:A):A{
        match(a){A.South{return A.North;} A.North{return A.South;} A.West{return A.East;} A.East{return A.West;}}
    }
    function main(){
        const all:Array<A>=[A.North,A.South,A.West,A.East];
        const pair=slice(all,1,3);
        let count=0;
        for(const a of all){
            match(a){
                A.West{count+=100;}
                A.South{count+=10;print(a);}
                A.East{count+=1000;}
                A.North{count+=1;}
            }
        }
        let i=0;
        while(i<len(pair)){
            const a=reverse(pair[i]);
            if(a==A.East){count+=1;}
            i+=1;
        }
        assert(count==1112 && contains(pair,A.South) && !contains(pair,B.South) && !contains(pair,3));
        print(encode(pair));
    }`
},dir=>{
    const report=ok(run(dir,["loops","app.am"]));
    assert.equal((report.match(/native integer loop/g)||[]).length,2,report);
    assert.equal(ok(run(dir,["run","app.am"])),'South\n["South","West"]\n');
}));
