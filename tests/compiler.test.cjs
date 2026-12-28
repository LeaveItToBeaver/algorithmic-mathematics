"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { compile, compiler, temporary, source, out } = require("../am.cjs");
// CI sets AMLANG_REQUIRE_OPTIONAL=1, so a missing optional tool fails the run
// instead of silently skipping its tests. Local runs still skip.
function optional(t, reason) {
    if (process.env.AMLANG_REQUIRE_OPTIONAL === "1") assert.fail("required in CI: " + reason);
    return t.skip(reason);
}
const seedOutput = path.join(out, "stage1.cjs");
const cli = path.resolve(__dirname, "../am.cjs");

function node(...args) {
    const r = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 10000 });
    if (r.error) throw r.error;
    return r;
}
function ok(r) {
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
}
function program(src, modules, check) {
    temporary(tmp => {
        for (const [id, code] of Object.entries(modules)) {
            fs.writeFileSync(path.join(tmp, id + ".am"), code);
        }
        const input = path.join(tmp, "test.am");
        fs.writeFileSync(input, src);
        check(input, tmp);
    });
}
function sample(label, src, expected, modules = {}) {
    test(label, () => program(src, modules, (input, tmp) => {
        const js = compile(input);
        assert.equal(js, compile(input, seedOutput));
        const file = path.join(tmp, "test.cjs");
        fs.writeFileSync(file, js);
        assert.equal(ok(node(file)), expected);
    }));
}

test("a fourth generation is identical", () => {
    assert.equal(compile(source), fs.readFileSync(compiler, "utf8"));
});
test("the compiled compiler can evolve beyond the Rust seed grammar", () => {
    // @ definitions are outside the Rust seed. Change actual code generation too.
    const modified = fs.readFileSync(source, "utf8")
        .replace('return join(pieces, "\\n");', 'return @Banner() + join(pieces, "\\n");')
        + '\n@Banner() := "// new generation\\n"\n';
    program(modified, {}, (input, tmp) => {
        // Copy the compiler's part folders beside the modified root.
        const parts = path.dirname(source);
        for (const entry of fs.readdirSync(parts, { withFileTypes: true })) {
            if (entry.isDirectory() && entry.name !== "out") {
                fs.cpSync(path.join(parts, entry.name), path.join(tmp, entry.name), { recursive: true });
            }
        }
        const first = path.join(tmp, "new.cjs");
        const second = path.join(tmp, "again.cjs");
        fs.writeFileSync(first, compile(input));
        const next = compile(input, first);
        assert.match(next, /^\/\/ new generation$/m);
        fs.writeFileSync(second, next);
        assert.equal(compile(input, second), next);
        const app = path.join(tmp, "app.cjs");
        fs.writeFileSync(app, compile(path.join(__dirname, "../examples/gcd.am"), second));
        assert.equal(ok(node(app)), "6");
    });
});
for (const [file, result] of [["../examples/notation/Main.am", "175"], ["../examples/gcd.am", "6"],
    ["../examples/cart.am", "Total in cents: 900"], ["../examples/hello.am", "Hello, Jason!"]]) {
    test(file, () => {
        const input = path.resolve(__dirname, file);
        assert.equal(compile(input), compile(input, seedOutput));
        assert.equal(ok(node(cli, "run", input, "Jason")), result);
    });
}

sample("JS-style operators and strict equality",
    'function main(){ let x = 3; x *= 3; x -= 1; x /= 2; x %= 3; print(x === 1 && x !== "1"); }', "true");
sample("existing Add math source", fs.readFileSync(path.join(__dirname, "../examples/notation/add.am"), "utf8")
    + "\nfunction main() { print(@Add(5, -3)); }", "2");
sample("existing math definitions, nested cases and lists",
    fs.readFileSync(path.join(__dirname, "../examples/notation/math_basics.am"), "utf8")
    + "\nfunction main() { print(Pythagoras(3,4)); print(QuadraticRoots(1,-5,6)[0]); }", "5\n3");
sample("operator precedence, right associativity and let-in",
    "@F(x) := let y = x^3^2 in y + -2^2\nfunction main() { print(F(2)); }", "508");
sample("forward mutual recursion and short-circuiting",
    "function even(n:N):boolean { if n == 0 { return true; } return odd(n-1); }\n" +
    "function odd(n:N):boolean { return n != 0 && even(n-1); }\nfunction main(){print(even(10));}", "true");
sample("records and block scopes",
    "record Point(let x: int, y: int); function main(){ let p = Point(3,4); " +
    "if true { let z = 4; p.x = z; } let z = 2; print(p.x + p.y + z); }", "10");
sample("a contract checks returns from either branch",
    "function abs2(x: Z): uint requires(true) ensures(result >= 0) {" +
    " if x < 0 { return -x; } else { return x; } } function main(){print(abs2(-3));print(abs2(4));}", "3\n4");
sample("nested comments, strings and Unicode",
    '/* a /* b */ c */ function main(){ print("hi \\"AMD\\" 🌍"); }', 'hi "AMD" 🌍');
sample("private names stay local to their modules",
    "import A as X import B use X.a, B.b function main(){print(a()+b());}", "3",
    { A: "module A export a @helper():=1 @a():=helper()",
      B: "module B export b @helper():=2 @b():=helper()" });

for (const [label, src, pattern, modules] of [
    ["no entry", "function f(){}", /expected a main/],
    ["unknown call", "function main(){oops();}", /unknown function oops/],
    ["bad arity", "function main(){print();}", /expects 1 arguments/],
    ["missing return", "function f():uint{if true{return 1;}} function main(){}", /every path/],
    ["immutable const", "function main(){const i=0;i=3;}", /immutable binding/],
    ["unknown name", "function main(){print(missing);}", /unknown binding/],
    ["annotation", 'function main(){let x:Bool = "yes";}', /expected boolean, got string/],
    ["bad branch", "function main(){if 1 {}}", /expected boolean/],
    ["type of forward call", 'function main(){f("bad");} function f(x: N){}', /expected uint, got string/],
    ["fixed field", "record X(a:uint); function main(){const x=X(1); x.a=2;}", /read-only field/],
    ["bad field", "record T(x:uint); function main(){let t=T(1);print(t.y);}", /unknown field/],
    ["duplicate", "function main(){} function main(){}", /duplicate/],
    ["bad token", "function main(){\n  #\n}", /test.am:2:3: unexpected character/],
    ["unclosed string", 'function main(){print("oops);}', /unclosed string/],
    ["bad escape", 'function main(){print("\\q");}', /unsupported escape/],
    ["unclosed comment", "/*", /unclosed comment/],
    ["missing brace", "function main(){", /expected '}'/],
    ["hidden symbol", "import A use A.f function main(){}", /does not export/, { A: "module A function f(){}" }],
    ["cycle", "import A function main(){}", /circular import/, { A: "module A import B", B: "module B import A" }]
]) {
    test("reject " + label, () => program(src, modules || {}, input => {
        const result = node(compiler, input);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, pattern);
        assert.equal(result.stdout, "");
    }));
}
for (const [label, src, pattern] of [
    ["overflow", "function main(){ const x:int=9007199254740991; print(x+1); }", /safe range/],
    ["invalid integer division", "function main(){let x:int=5; x/=2;}", /expected int/],
    ["bounds", "function main(){print([1][1]);}", /index out of bounds/],
    ["natural number", "function main(){let n:N=-1;}", /expected uint/],
    ["precondition", "@F(n) requires: n>0 := n function main(){F(0);}", /F failed requires/],
    ["postcondition", "function f() ensures(result>3) {return 2;} function main(){f();}", /f failed ensures/],
    ["read-only via array", "record X(a:uint); function main(){const x=[X(1)][0]; x.a=2;}", /read-only field/],
    ["dynamic field", 'record X(let a:uint); function main(){let x=[X(1)][0]; x.a="bad";}', /expected uint/]
]) {
    test("runtime " + label, () => program(src, {}, (input, tmp) => {
        const app = path.join(tmp, "app.cjs");
        fs.writeFileSync(app, compile(input));
        const result = node(app);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, pattern);
    }));
}
test("a private struct with the same spelling has a distinct runtime type", () => {
    const src = "import Lib use Lib.make record T(x:uint); function main(){let t:T=make();}";
    program(src, { Lib: "module Lib export make record T(x:uint); function make(){return T(1);}" }, (input, tmp) => {
        const app = path.join(tmp, "app.cjs");
        fs.writeFileSync(app, compile(input));
        const r = node(app);
        assert.notEqual(r.status, 0);
        assert.match(r.stderr, /expected T/);
    });
});
test("check does not run user code, build is standalone and refuses overwrites", () => {
    program('function main(){print("hello");}', {}, (input, tmp) => {
        const app = path.join(tmp, "output file.cjs");
        assert.equal(ok(node(cli, "check", input)), "OK " + input);
        ok(node(cli, "build", input, app));
        assert.notEqual(node(cli, "build", input, app).status, 0);
        fs.unlinkSync(input);
        assert.equal(ok(node(app)), "hello");
    });
});

// New compiler paths. Every fixture has a fresh directory, including native builds.
const example = id => path.join(__dirname, "..", "examples", id);
const search = example("search.am");
const broken = example("broken-search.am");
const fixture = (code, testCase) => program(code, {}, testCase);
function rejects(result, pattern) {
    assert.notEqual(result.status, 0, result.stdout);
    assert.match(result.stderr, pattern);
}
for (const [label, programText, message] of [
    ["dynamic index addition", "print([9007199254740991][0] + 2);", /safe range/],
    ["dynamic minus", "print([-9007199254740991][0] - 1);", /safe range/],
    ["dynamic multiplication", "print([9007199254740991][0] * 2);", /safe range/],
    ["invalid array literal", 'const a: Array<int> = ["a"];', /expected int/],
    ["bad array element", "const a: Array<uint> = [-1];", /expected uint/],
    ["typed push", "const a: Array<int> = [1]; push(a,2);", /cannot mutate/],
    ["bad dynamic operand", 'print([1][0] + "3");', /matching operands/]
]) {
    test(label, () => fixture("function main() {" + programText + "}", file =>
        rejects(node(cli, "run", file), message)));
}
sample("typed snapshot remains stable across mutable aliases", [
    "function main(){const raw = [2,3]; const copy:Array<int>=raw;",
    "print(isSorted(copy));push(raw,1);print(isSorted(copy));print(isSorted(raw));",
    "print(len(copy));print(sorted(raw)[0]);}"
].join("\n"), "true\ntrue\nfalse\n2\n1");
sample("generic boolean and string arrays",
    'function main(){ const xs:Array<boolean>=[true]; const ys:Array<string>=["ok"]; if(xs[0]){ print(ys[0]); }}', "ok");
sample("multiple postconditions",
    "function f(x:int):int ensures(result>=x) ensures(result==x+1){return x+1;} function main(){print(f(3));}", "4");
test("indexed loops, aliasing and snapshot conversions agree on Node", () => {
    const file = path.resolve(__dirname, "buffer-loops.am");
    assert.match(ok(node(cli,"test",file)), /PASS aliasesAndCheckpoints/);
});
test("Node resolves stable IntBuffer storage once and leaves rebinding on the ordinary path", () => {
    const source = body => "import std.Arrays function main(){let b=Arrays.filled(3,0);let i=0;" +
        "while(i<len(b)){" + body + "i+=1;}print(b[2]);}";
    fixture(source("b[i]+=2;"), file => {
        assert.match(compile(file), /const \$view_b=\$store\(v_b\)/);
        assert.equal(ok(node(cli,"run",file)), "2");
    });
    fixture(source("b=Arrays.filled(3,i);b[i]+=2;"), file => {
        assert.doesNotMatch(compile(file), /const \$view_b=/);
        assert.equal(ok(node(cli,"run",file)), "4");
    });
});
test("a compound buffer write binds its index once without creating a function on Node", () => {
    // The value reads the element that the index names and one beside it.
    fixture("import std.Arrays function main(){const b=Arrays.filled(5,0);let i=0;while(i<5){b[i]=i+1;i+=1;}i=0;" +
        "while(i<4){b[i+1]+=b[i]*b[i+1];b[b[0]]-=1;b[0]+=1;i+=1;}print(encode(Arrays.toInts(b)));}", file => {
        const js = compile(file);
        assert.match(js, /\{const v_\$index = v_i\+1;\$setWord\(\$view_b,v_\$index,/);
        assert.doesNotMatch(js, /v_\$index\)=>/);
        assert.equal(ok(node(cli,"run",file)), "[5,3,11,47,239]");
    });
    // Outside such a loop the index can call a function, which runs once.
    fixture("import std.Arrays function next(c:IntBuffer):uint{c[0]+=1;return abs(c[0]);} function main(){" +
        "const c=Arrays.filled(1,0);const b=Arrays.filled(4,10);b[next(c)]+=next(c);b[next(c)]*=c[0];" +
        "print(encode(Arrays.toInts(b)));print(c[0]);}", file => {
        assert.doesNotMatch(compile(file), /v_\$index\)=>/);
        assert.equal(ok(node(cli,"run",file)), "[10,12,10,30]\n3");
    });
});
test("conditional buffer writes and && keep Node's direct storage binding", () => {
    const source = "import std.Arrays function main(){const b=Arrays.filled(4,1);let i=0;" +
        "while(i<len(b)&&!(b[0]>9||i==9)){if(i%2==0){b[i]+=i;}else{b[0]+=1;}i+=1;}print(encode(Arrays.toInts(b)));}";
    fixture(source, file => {
        assert.match(compile(file), /const \$view_b=\$store\(v_b\)/);
        assert.equal(ok(node(cli,"run",file)), "[3,1,3,1]");
    });
});
test("am loops names native loops and the first reason others stay checked", () => {
    fixture([
        "import std.Arrays",
        "function a(b:IntBuffer):int{let s=0;let i=0;while(i<len(b)&&b[i]>=0){if(b[i]>2){b[i]-=1;s+=1;}i+=1;}return s;}",
        "function c(n:int):int{let i=0;while(i<n){print(i);i+=1;}return i;}",
        "function d(xs:Array<string>):int{let k=0;for(const x of xs){k+=1;}return k;}",
        "function e(xs:Array<int>,b:IntBuffer):int{for(const x of xs){b[x]+=1;}return b[2];}",
        "function main(){print(a(Arrays.filled(2,5))+c(1)+d([\"x\"])+e([0,2,2],Arrays.filled(3,0)));}"
    ].join("\n"), file => {
        const lines = ok(node(cli,"loops",file)).trim().split("\n").map(line => line.slice(file.length + 1));
        assert.deepEqual(lines, [
            "2:45: native integer loop",
            "3:31: checked loop: calls print",
            "4:42: checked loop: iterates over Array<string> rather than an integer array",
            "5:43: native integer loop"
        ]);
        assert.equal(ok(node(cli,"run",file)), "0\n6");
        rejects(node(cli,"loops",file,"extra"), /Usage|usage|node am\.cjs/);
    });
    fixture("function main(){print(1);}", file => {
        assert.equal(ok(node(cli,"loops",file)).trim(), "No loops found.");
    });
});
test("integer loop reference and fallback agree on Node", () => {
    const file = path.resolve(__dirname, "integer-loops.am");
    assert.match(ok(node(cli,"test",file)), /PASS replayRetainsNegativeZero/);
});
test("native regions agree with their checked twins on Node", () => {
    const file = path.resolve(__dirname, "native-regions.am");
    const output = ok(node(cli,"test",file));
    assert.match(output, /10\/10 passed/);
    assert.match(output, /PASS appendingToAnAliasOfAViewUsesTheCheckedPath/);
    assert.match(output, /PASS appendingToAnAliasOfAFieldViewUsesTheCheckedPath/);
});
test("a direct Node loop reads views and appends through the buffer itself", () => {
    fixture("import std.Arrays function main(){const xs=Arrays.range(0,6);const b=Arrays.filled(6,0);" +
        "const out=Arrays.ints();let i=0;while(i<len(b)){b[i]=xs[i]*2;let j=0;while(j<i){if(b[j]%4==0){" +
        "Arrays.appendInt(out,b[j]);}j+=1;}i+=1;}print(encode(Arrays.toInts(out)));}", file => {
        const js = compile(file);
        assert.match(js, /const \$view_b=\$store\(v_b\)/);
        assert.match(js, /am_std\$Arrays\$appendInt\(v_out,\$wordAt\(\$view_b,/);
        assert.doesNotMatch(js, /\$view_out/);
        assert.equal(ok(node(cli,"run",file)), "[0,0,0,4,0,4,0,4,8]");
    });
});
test("a direct Node loop views read-only record fields and swaps through the buffer", () => {
    fixture("import std.Arrays record P(xs:IntBuffer,w:int); function main(){const p=P(Arrays.filled(4,0),3);" +
        "let i=0;while(i<len(p.xs)){p.xs[i]=i*p.w;if(i>0&&abs(p.xs[i-1]-p.xs[i])>=3){Arrays.swap(p.xs,i-1,i);}i+=1;}" +
        "print(encode(Arrays.toInts(p.xs)));}", file => {
        const js = compile(file);
        assert.match(js, /const \$view_p\$xs=\$store\(/);
        assert.match(js, /\$setWord\(\$view_p\$xs,/);
        assert.equal(ok(node(cli,"run",file)), "[3,6,9,0]");
    });
});
test("am loops accepts record fields, abs and swaps, and rejects appends to a field", () => {
    fixture([
        "import std.Arrays record P(xs:IntBuffer,w:int);",
        "function a(p:P):int{let s=0;let i=0;while(i<len(p.xs)){if(abs(p.xs[i])>p.w){s+=1;}i+=1;}return s;}",
        "function b(p:P):int{let i=1;while(i<len(p.xs)){if(p.xs[i-1]>p.xs[i]){Arrays.swap(p.xs,i-1,i);}i+=1;}return i;}",
        "function c(p:P):int{let i=0;while(i<p.w){Arrays.appendInt(p.xs,i);i+=1;}return i;}",
        "function d(p:P):int{let s=0;let i=0;while(i<len(p.xs)){s+=abs(p.xs[i]);i+=1;}return s;}",
        "function e(p:P):int{let s=0;let i=0;while(i<len(p.xs)){const m:int=abs(p.xs[i]);s+=m;i+=1;}return s;}",
        "function main(){const p=P(Arrays.filled(3,-2),1);print(a(p)+b(p)+c(p)+d(p)+e(p));}"
    ].join("\n"), file => {
        const lines = ok(node(cli,"loops",file)).trim().split("\n").map(line => line.slice(file.length + 1));
        assert.deepEqual(lines, [
            "2:37: native integer loop",
            "3:29: native integer loop",
            "4:29: checked loop: calls Arrays.appendInt",
            "5:37: native integer loop",
            "6:37: native integer loop"
        ]);
        assert.equal(ok(node(cli,"run",file)), "19");
    });
});
test("am loops follows calls, numbers and rare branches, and names what a callee does", () => {
    fixture([
        "import std.Arrays record P(xs:IntBuffer,w:int);",
        "function mix(x:int,i:int):int{return (x*31+i)%1009;} function wave(x:number):number{return x*0.5+1.5;}",
        "function at(p:P,i:int):int{return p.xs[i%p.w];} function put(b:IntBuffer,i:int):void{b[i]+=1;b[0]-=1;}",
        "function label(x:int):int{return len(text(x));} function odd(x:int):boolean{if(x<0){return false;}return x%2==1;}",
        "function a(p:P):int{let s=0;let i=0;while(i<p.w){s=mix(s,i)+at(p,i);put(p.xs,i);i+=1;}return s;}",
        "function b(n:int):int{let s=0;let z:number=0.5;let i=0;while(i<n){z=wave(z);if(odd(i)){s+=1;}i+=1;}return s;}",
        "function c(n:int):int{let s=0;let i=0;while(i<n){s+=label(i);i+=1;}return s;}",
        "function d(n:int):int{let i=0;while(i<n){if(i==2){print(i);}i+=1;}return i;}",
        "function main(){const p=P(Arrays.filled(3,1),3);print(a(p)+b(4)+c(11)+d(3));print(encode(Arrays.toInts(p.xs)));}"
    ].join("\n"), file => {
        const lines = ok(node(cli,"loops",file)).trim().split("\n").map(line => line.slice(file.length + 1));
        assert.deepEqual(lines, [
            "5:37: native integer loop",
            "6:56: native integer loop",
            "7:39: checked loop: calls label, which calls text",
            "8:31: native integer loop, except a branch that calls print"
        ]);
    });
});
test("native functions agree with their checked twins on Node", () => {
    const file = path.resolve(__dirname, "native-functions.am");
    assert.match(ok(node(cli,"test",file)), /14\/14 passed/);
});
test("native strings and record writes agree with their checked twins on Node", () => {
    const run = name => ok(node(cli,"test",path.resolve(__dirname,name)));
    assert.match(run("native-text.am"), /9\/9 passed/);
    assert.match(run("native-records.am"), /11\/11 passed/);
    assert.match(run("native-build.am"), /14\/14 passed/);
});
test("am loops accepts nested loops, appends and exact quotients, and names what it rejects", () => {
    fixture([
        "import std.Arrays",
        "function a(n:int):int{let s=0;let i=0;while(i<n){let j=0;while(j<i){if(j%2==0){let t=j;s+=t;}j+=1;}i+=1;}return s;}",
        "function b(xs:IntBuffer,out:IntBuffer):int{let i=0;while(i<len(xs)){Arrays.appendInt(out,xs[i]);i+=1;}return i;}",
        "function c(xs:IntBuffer):int{let i=0;while(i<len(xs)){Arrays.appendInt(xs,i);i+=1;}return i;}",
        "function d(n:int):int{let s=0;let i=1;while(i<n){let q:int=(i*6)/3;s+=q;i+=1;}return s;}",
        "function e(n:int):int{let s=0;let i=1;while(i<n){s=s+i/3;i+=1;}return s;}",
        "function f(n:int):int{let i=0;while(i<n){i+=1;if(i>3){return i;}}return i;}",
        "function main(){print(a(4)+b(Arrays.filled(2,1),Arrays.ints())+c(Arrays.ints())+d(3)+e(1)+f(9));}"
    ].join("\n"), file => {
        const lines = ok(node(cli,"loops",file)).trim().split("\n").map(line => line.slice(file.length + 1));
        assert.deepEqual(lines, [
            "2:39: native integer loop",
            "2:58: native integer loop",
            "3:52: native integer loop",
            "4:38: checked loop: appends to xs while reading it",
            "5:39: native integer loop",
            "6:39: native integer loop",
            "7:31: native integer loop, except a branch that contains a return statement"
        ]);
        assert.equal(ok(node(cli,"run",file)), "14");
    });
});
test("strict checking and statically false precondition", () => {
    fixture("function pay(a:uint,b:uint):uint requires(b>0) requires(a>=b) {return a-b;} " +
        "function main(){const x=100; print(pay(x,150));}", file => {
        rejects(node(cli, "check", file), /pay\(100, 150\) violates requires #2/);
        rejects(node(cli, "run", file), /pay failed requires #2/);
    });
    fixture("function identity(x){return x;} function main(){print(identity(3));}", file => {
        ok(node(cli,"check",file));
        rejects(node(cli,"check",file,"--strict"),/concrete type/);
    });
    ok(node(cli,"check",search,"--strict"));
});
test("IR exposes the algorithm and typed guard", () => {
    const ir = JSON.parse(ok(node(cli, "ir", search)));
    const fn = ir.functions.find(f => f.name === "hasValue");
    assert.equal(fn.kind, "algorithm");
    assert.equal(fn.params[0].ty, "List:Z");
    assert.equal(fn.alternatives[0].guard.ty, "Bool");
    assert.equal(fn.alternatives[0].guard.kind, "binary");
});
test("adaptive search falls back on unsorted input and respects duplicates", () => {
    assert.equal(compile(search, seedOutput), compile(search));
    assert.equal(ok(node(cli,"run",search)), "true\ntrue\nfalse");
    temporary(dir => {
        const dest = path.join(dir,"lib.cjs");
        ok(node(cli,"library",search,dest));
        const {hasValue} = require(dest);
        assert.equal(hasValue([1,2,2,2,2,3,4,5],2), true);
        const xs = [1,2,3,4,5,6,7,8];
        assert.equal(hasValue(xs,8), true);
        xs.unshift(9);
        assert.equal(hasValue(xs,9), true);
        assert.throws(() => hasValue([1,"two"], 1),/expected int/);
        assert.throws(() => hasValue([]),/arguments/);
    });
});
test("compiled library skips main and checks host boundary", () => fixture(
    'export triple function triple(x:int):int {return 3*x;} function main(){fail("main ran");}', (file, dir) => {
        const dest = path.join(dir,"lib.cjs");
        ok(node(cli,"library",file,dest));
        const lib = require(dest);
        assert.deepEqual(Object.keys(lib), ["triple"]);
        assert.equal(lib.triple(14),42);
        assert.throws(() => lib.triple(1.5), /expected int/);
    }));
test("library checks widths, floats and Unicode, and unwraps Option safely", () => fixture(
    `export identity, pixel, letter, readByte, data, tiny
    function identity(n:u32):u32{return n;}
    function pixel(x:f32):f32{return x;}
    function letter(c:char):char{return c;}
    function readByte(x:byte):Option<bool>{if(x==0){return None;}return Some(x>1);}
    function data(xs:Array<Array<u8>>):Option<Array<Array<byte>>>{return Some(xs);}
    function tiny(n:i8):Option<i8>{return Some(n);}`, (file,dir) => {
    const dest = path.join(dir,"lib.cjs");
    ok(node(cli,"library",file,dest));
    const lib = require(dest);
    assert.equal(lib.identity(4294967295),4294967295);
    for (const x of [-1,4294967296,NaN,1.5,"1",true]) assert.throws(() => lib.identity(x),/expected u32/);
    for (const x of [1/3,-0,2**-149,2**-150,2**128 - 2**104]) assert.equal(lib.pixel(x),Math.fround(x));
    for (const x of [Infinity,NaN,2**128,"1"]) assert.throws(() => lib.pixel(x),/expected f32/);
    assert.equal(lib.letter("🦫"),"🦫");
    for (const x of ["\ud800","\udc00","a🦫","🦫a",null]) assert.throws(() => lib.letter(x),/expected char/);
    assert.equal(lib.readByte(0),null);
    assert.equal(lib.readByte(1),false);
    assert.equal(lib.readByte(2),true);
    assert.equal(lib.tiny(0),0);
    const input = [[2,3]];
    const saved = lib.data(input);
    input[0][0] = 9;
    assert.deepEqual(saved,[[2,3]]);
    assert.ok(Object.isFrozen(saved) && Object.isFrozen(saved[0]));
    assert.throws(() => lib.data([[256]]),/expected u8/);
}));

test("libraries validate enum identity, nested tuple snapshots and exact wide inputs", () => fixture(
    `export Kind, Other, checkpoint, state, increment, signed
    enum Kind{Walk,Jump}
    enum Other{Walk,Jump}
    function increment(t:u64):u64{return t+1;}
    function signed(n:i64):i64{return n;}
    function checkpoint(t:u64,k:Kind):(u64,Kind){return (t,k);}
    function state(p:(Kind,Array<(u64,char)>)):Option<(Kind,Array<(u64,char)>)>{return Some(p);}`,
    (file,dir) => {
        const dest = path.join(dir,"lib.cjs");
        ok(node(cli,"library",file,dest));
        const lib = require(dest);
        assert.equal(lib.increment(9007199254740992n),9007199254740993n);
        assert.equal(lib.increment(23),24n);
        assert.equal(lib.signed(-(1n<<63n)),-(1n<<63n));
        assert.throws(()=>lib.signed(1n<<63n),/i64 overflow/);
        assert.throws(()=>lib.increment((1n<<64n)-1n),/u64 overflow/);
        for (const invalid of [-1n,2**53,1.5,NaN,"5",null]) {
            assert.throws(()=>lib.increment(invalid),/u64/);
        }
        const k = lib.Kind.Walk;
        assert.ok(Object.isFrozen(lib.Kind) && Object.isFrozen(k));
        assert.equal(lib.checkpoint(0,k)[1],k);
        for (const fake of ["Walk", {Walk:true}, lib.Other.Walk, {...k}]) {
            assert.throws(()=>lib.checkpoint(0,fake),/expected Kind/);
        }
        const input = [k,[[18446744073709551615n,"歩"]]];
        const saved = lib.state(input);
        input[1][0][0] = 0;
        assert.equal(saved[1][0][0],18446744073709551615n);
        assert.ok([saved,saved[1],saved[1][0]].every(Object.isFrozen));
        assert.equal(lib.state(saved),saved);
        assert.throws(()=>lib.state([k]),/tuple of length 2/);
        assert.throws(()=>lib.state([k,[[5,"ab"]]]),/expected char/);
        assert.throws(()=>lib.state([k,[[2**53,"a"]]]),/expected u64/);
    }));

test("generic instantiation checks the original body and preserves argument order", () => fixture(
    `function flip<A,B>(x:A,y:B):(B,A){return (y,x);}
    function side(n:int):int{print(n);return n;}
    function main(){const t=flip(side(1),side(2));print(encode(t));}`, file => {
        assert.equal(ok(node(cli,"run",file)),"1\n2\n[2,1]");
        assert.equal(compile(file),compile(file,seedOutput));
    }));

test("known constants respect bounded integer limits and binary32 rounding", () => fixture(
    "function main(){const x:f32=16777217;const tooLarge:i16=x-16744448;}", file => {
        rejects(node(cli,"check",file),/tooLarge expected i16, got 32768/);
    }));

test("palette shade agrees on every byte and rejects invalid domains", () => temporary(dir => {
    const source = example("palette.am");
    const domain = path.join(dir,"channels.json");
    fs.writeFileSync(domain,JSON.stringify([Array.from({length:256},(_,i) => i)]));
    const result = JSON.parse(ok(node(cli,"verify",source,"shade",domain)));
    assert.deepEqual([result.cases,result.excluded,result.variants[0].eligible,result.variants[0].status],
        [256,0,256,"matched"]);
    fs.writeFileSync(domain,"[[256]]");
    rejects(node(cli,"verify",source,"shade",domain),/expected u8/);
}));

test("generated algorithm probes fit each bounded integer and array type", () => {
    const {generated} = require("../tools/compete.cjs");
    const types = ["i8","u8","i16","u16","i32","u32"];
    const maxima = [127,255,32767,65535,2147483647,4294967295];
    const rows = generated([...types,"List:u8","List:i8","List:N"]);
    for (const [i, hi] of maxima.entries()) {
        const lo = i%2 ? 0 : -hi-1;
        assert.ok(rows.some(row => row[i] === lo) && rows.some(row => row[i] === hi));
        assert.ok(rows.every(row => row[i] >= lo && row[i] <= hi));
    }
    for (const row of rows) {
        assert.ok(row[6].every(x => x>=0 && x<=255));
        assert.ok(row[7].every(x => x>=-128 && x<=127));
        assert.ok(row[8].every(x => x>=0));
    }
    assert.ok(generated(["IntBuffer","List:u8"]).every(([xs,ys]) =>
        xs.length === ys.length && ys.every(x => x>=0 && x<=255)));
});

test("adaptive algorithms compare bounded array results", () => fixture(
    `algorithm mirror(xs:Array<u8>, n:u8):Array<u8>{return [n,xs[0]];}
    variant opposite when(true){return [n,255-xs[0]];}
    function main(){print(mirror([0], 255));}`, file => {
        rejects(node(cli,"run",file),/disagree/);
    }));

test("wide algorithm domains preserve adjacent ticks, exact answers and counterexamples", () => temporary(dir => {
    const file=example("replay.am");
    const verified=JSON.parse(ok(node(cli,"verify",file,"middleTick",example("replay.domains.json"))));
    assert.deepEqual([verified.cases,verified.excluded,verified.variants[0].eligible,verified.ok],[36,15,21,true]);
    const run=JSON.parse(ok(node(cli,"compete",file,"middleTick")));
    assert.equal(run.ok,true);
    assert.ok(run.variants[0].eligible>0 && run.excluded>0);
    const bad=path.join(dir,"miss.am"), data=path.join(dir,"inputs.json");
    fs.writeFileSync(bad,`algorithm f(xs:Array<i64>):Array<i64>{return xs;}
        variant miss when(len(xs)>0 && xs[0] >= 9007199254740993i64){return [xs[0]-1];}
        function main(){print(f([9007199254740993i64]));}`);
    rejects(node(cli,"run",bad),/disagrees with reference on .*9007199254740993/);
    fs.writeFileSync(data,'[[["9007199254740993","7"]]]');
    const result=node(cli,"verify",bad,"f",data);
    assert.equal(result.status,1);
    const failure=JSON.parse(result.stdout).variants[0].counterexample;
    assert.deepEqual(failure.args,[["9007199254740993"]]);
    assert.deepEqual(failure.expected,["9007199254740993"]);
    assert.deepEqual(failure.actual,["9007199254740992"]);
    assert.deepEqual(failure.missing,failure.expected);
    assert.deepEqual(failure.unexpected,failure.actual);
    for (const [value,message] of [
        ["9007199254740992",/expected u64/], ['"1e3"',/invalid u64 decimal/],
        ['"18446744073709551616"',/u64 overflow/], ['"-1"',/u64 overflow/]
    ]) {
        fs.writeFileSync(data,"[[0],["+value+"]]");
        rejects(node(cli,"verify",file,"middleTick",data),message);
    }
}));
test("generic scalar specialization also runs on the optional Rust target", () => fixture(
    "function id<T>(x:T):T{return x;} function main(){print(id(42));}", (file,dir) => {
        assert.equal(ok(nativeProgram(file,dir)),"42");
    }));

test("generated and finite input sets are distinct", () => {
    const run = JSON.parse(ok(node(cli,"compete",search,"hasValue")));
    assert.equal(run.cases,576);
    assert.equal(run.variants[0].status, "matched");
    assert.ok(run.variants[0].guardedNs >= 0);
    const verified = JSON.parse(ok(node(cli,"verify",search,"hasValue",example("search.domains.json"))));
    assert.equal(verified.cases,120);
    assert.equal(verified.variants[0].eligible,48);
    assert.equal(verified.variants[0].guardedNs,undefined);
});
test("differential testing shrinks a large custom input", () => temporary(dir => {
    const file = path.join(dir, "cases.json");
    fs.writeFileSync(file,JSON.stringify([[[1,2,3,4,5,6,7,8],8]]));
    const result = node(cli,"compete",broken,"hasValue",file);
    assert.equal(result.status,1);
    const report = JSON.parse(result.stdout);
    assert.deepEqual(report.variants[0].counterexample,{args:[[8],8],expected:true,actual:false});
    assert.equal(report.variants[0].guardedNs,undefined);
}));
test("an ineligible variant cannot win", () => fixture(
    "algorithm f(n:int):int {return n;} variant never when(false) {return n;}",file => {
        const result = node(cli,"compete",file,"f");
        assert.equal(result.status,1);
        assert.equal(JSON.parse(result.stdout).variants[0].status,"uncovered");
    }));
test("tuning requires opt-in and rejects disagreement before installing", () => temporary(dir => {
    const dest = path.join(dir,"tuned.cjs");
    rejects(node(cli,"tune",search,"hasValue",dest),/trust-variants/);
    const src = path.join(dir,"bad.am");
    fs.writeFileSync(src,fs.readFileSync(broken,"utf8")+"\nfunction main(){print(hasValue([1],1));}");
    assert.equal(node(cli,"tune",src,"hasValue",dest,"--trust-variants").status,1);
    assert.equal(fs.existsSync(dest),false);
    ok(node(cli,"tune",search,"hasValue",dest,"--trust-variants"));
    assert.equal(ok(node(dest)), "true\ntrue\nfalse");
}));
sample("algorithms, guards and contracts call algorithms, including later ones",
    "algorithm f(n:int):int requires(g(n)>=0){return g(n)+1;} variant big when(g(n)>4){return n*n+1;}" +
    " algorithm g(n:int):int{return n*n;} variant same when(n>1){return n*n;}" +
    " algorithm steps(n:int):int{if(n<=1){return 0;}if(n%2==0){return 1+steps(n/2);}return 1+steps(3*n+1);}" +
    " function main(){print(f(3));print(f(-2));print(f(1));print(steps(27));}",
    "10\n5\n2\n111");
for (const [label,code,pattern] of [
    ["effects", "algorithm f(n:int):int{print(n);return n;}", /cannot call print/],
    ["impure helper", "function leak():int{return 1;} algorithm f(n:int):int{return leak();}", /cannot call leak/],
    ["later impure helper", "algorithm f(n:int):int{return leak();} function leak():int{return 1;}", /cannot call leak/],
    ["impure guard", "algorithm f(n:int):int{return n;} variant x when(leak()>0){return n;} function leak():int{return 1;}",
        /cannot call leak/],
    ["impure contract", "algorithm f(n:int):int requires(leak()>0){return n;} function leak():int{return 1;}", /cannot call leak/],
    ["guard", "algorithm f(n:int):int{return n;} variant x when(2){return n;}", /expected boolean/],
    ["duplicate variant", "algorithm f(n:int):int{return n;} variant x when(true){return n;} variant x when(false){return n;}", /duplicate/],
    ["variant missing return", "algorithm f(n:int):int{return n;} variant x when(true){}", /every path/],
    ["unsafe input", "algorithm f(x:Array):int{return 0;}", /algorithm parameter/]
]) {
    test("reject " + label, () => fixture(code + " function main(){}", file => rejects(node(compiler,file),pattern)));
}
function nativeProgram(file,dir,...opts) {
    const exe = path.join(dir,"app" + (process.platform === "win32" ? ".exe" : ""));
    ok(node(cli,"native",file,exe,...opts));
    return spawnSync(exe, ["Jason"], {encoding:"utf8",timeout:5000});
}
for (const name of ["search.am","hello.am","gcd.am"]) {
    test("native output agrees with Node for " + name, () => temporary(dir => {
        const src = example(name);
        assert.equal(ok(nativeProgram(src,dir)),ok(node(cli,"run",src,"Jason")));
    }));
}
test("native trust flag preserves guard and fallback", () => temporary(dir => {
    assert.equal(ok(nativeProgram(search,dir,"--trust-variants")), "true\ntrue\nfalse");
}));
for (const [label,code,pattern] of [
    ["overflow", "function main(){print(9007199254740991+1);}", /safe range/],
    ["bounds", "function main(){const a:Array<int>=[1];print(a[1]);}", /index out of bounds/],
    ["postcondition", "function f(n:int):int ensures(result>n){return n;} function main(){print(f(1));}", /failed ensures/],
    ["wrong variant", "algorithm f(n:int):int{return n;} variant bad when(true){return n+1;} function main(){print(f(2));}", /disagrees/]
]) {
    test("both targets reject " + label, () => fixture(code,(file,dir) => {
        rejects(node(cli,"run",file),pattern);
        rejects(nativeProgram(file,dir),pattern);
    }));
}
test("native target rejects unsupported programs without writing output", () => fixture(
    "function main(){print(1.5);}", (src,dir) => {
        const target = path.join(dir,"app");
        rejects(node(cli,"native",src,target), /native target/);
        assert.equal(fs.existsSync(target),false);
    }));
test("wasm scalar ABI preserves contracts", t => {
    const libdir = spawnSync("rustc",["--print","target-libdir","--target=wasm32-unknown-unknown"],{encoding:"utf8"});
    if (libdir.status || !fs.existsSync(libdir.stdout.trim())) return optional(t, "install wasm32-unknown-unknown");
    temporary(dir => {
        const wasm = path.join(dir,"gcd.wasm");
        ok(node(cli,"wasm",example("gcd.am"), wasm));
        const {am_gcd} = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(wasm))).exports;
        assert.equal(am_gcd(48n,18n),6n);
        assert.throws(() => am_gcd(0n,0n),WebAssembly.RuntimeError);
        assert.throws(() => am_gcd(-1n,3n),WebAssembly.RuntimeError);
    });
});

test("standard modules resolve outside the working directory on Node and native", () => {
    const input = example("stats.am");
    const expected = "100\n12\n3\n8";
    assert.equal(compile(input,seedOutput),compile(input));
    assert.equal(ok(node(cli,"run",input)),expected);
    ok(node(cli,"check",input,"--strict"));
    temporary(dir => assert.equal(ok(nativeProgram(input,dir)),expected));
});
test("indexOf agrees with the first occurrence, including duplicates and misses", () => temporary(dir => {
    const sourceFile = path.resolve(__dirname,"../std/Search.am");
    const dest = path.join(dir,"search.cjs");
    ok(node(cli,"library",sourceFile,dest));
    const {indexOf} = require(dest);
    for (let length = 0; length < 40; length++) {
        const xs = Array.from({length}, (_,i) => Math.floor(i/3)-2);
        for (let n = -4; n < 16; n++) assert.equal(indexOf(xs,n),xs.indexOf(n));
    }
}));
test("a failed precondition is excluded from a finite domain, never counted as matched", () => temporary(dir => {
    const inputs = path.join(dir,"domain.json");
    fs.writeFileSync(inputs, JSON.stringify([[[],[1],[2,1],[1,2]]]));
    const report = JSON.parse(ok(node(cli,"verify",path.resolve(__dirname,"../std/Stats.am"),"maximum",inputs)));
    assert.equal(report.cases,4);
    assert.equal(report.excluded,1);
    assert.equal(report.variants[0].eligible,2);
}));
test("Python package validates host integers and survives a failing contract", t => {
    if (spawnSync("python3",["--version"]).status !== 0) return optional(t, "python3 not installed");
    temporary(dir => {
        const target = path.join(dir, "numbers_am");
        ok(node(cli,"python",example("gcd.am"),target));
        const py = spawnSync("python3",["-c",[
            "import numbers_am as am",
            "assert am.gcd(48,18) == 6",
            "for a, b in [(0,0),(-1,0),(2**64,1),(True,2)]:",
            "    try: am.gcd(a,b)",
            "    except (TypeError,ValueError): continue",
            "    raise AssertionError((a,b))",
            "print(am.gcd(42,21))"
        ].join("\n")],{cwd:dir,encoding:"utf8",timeout:5000});
        assert.equal(ok(py),"21");
    });
});
test("guard failure is not classified as out of domain", () => fixture(
    "algorithm a(xs:Array<int>):int{return 0;} variant unsafeGuard when(xs[0]>0){return 0;}", file => {
        const result = node(cli,"compete",file,"a");
        assert.equal(result.status,1);
        assert.match(JSON.parse(result.stdout).variants[0].counterexample.error,/index out of bounds/);
    }));
test("check can inspect an exported library without executing it", () => {
    ok(node(cli,"check",path.resolve(__dirname,"../std/Search.am"),"--strict"));
});

test("named AMLang tests run separately from main and report every failure", () => {
    assert.match(ok(node(cli,"test",search)), /3\/3 passed/);
    assert.match(ok(node(cli,"test",example("ledger.am"))), /2\/2 passed/);
    fixture('test first {assert(false);} test second {assert(true);} function main(){print("app");}', file => {
        const r = node(cli,"test",file);
        rejects(r,/FAIL first/);
        assert.match(r.stdout,/PASS second/);
        assert.doesNotMatch(r.stdout,/app/);
        assert.equal(ok(node(cli,"run",file)),"app");
    });
});
test("test blocks cannot be called like functions", () => fixture(
    "test foo {} function main(){foo();}",file => rejects(node(compiler,file),/not callable/)));
test("multiple contracts are preserved on native and Node", () => temporary(dir => {
    const file = example("ledger.am");
    assert.equal(ok(nativeProgram(file,dir)), "60");
    assert.equal(ok(node(cli,"run",file)), "60");
}));
test("checked literal optimization preserves boundary", () => fixture(
    "function main(){print(9007199254740991);print(9007199254740992);}",file => {
        const result = node(cli,"run",file);
        assert.equal(result.stdout.trim(),"9007199254740991");
        rejects(result,/safe range/);
    }));
test("imported private record checks use the declaring namespace", () => program(
    "import Lib use Lib.make function main(){print(make());}",
    {Lib:'module Lib export make record T(n:int); function take(x:T):int{return x.n;} function make():int{return take([T(8)][0]);}'},
    file => assert.equal(ok(node(cli,"run",file)),"8")));
test("an empty domain cannot certify a variant", () => temporary(dir => {
    const data = path.join(dir,"empty.json");
    fs.writeFileSync(data,JSON.stringify([[],[1]]));
    rejects(node(cli,"verify",search,"hasValue",data),/nonempty domain/);
}));

test("type and call errors point at the original offending token", () => {
    fixture('function main(){\n    const value: int = "hello";\n}', file =>
        rejects(node(cli,"check",file), /test.am:2:24: value expected int/));
    fixture('function main(){\n    print(missing(42));\n}', file =>
        rejects(node(cli,"check",file), /test.am:2:11: unknown function missing/));
});
test("constant call analysis locates an imported module's failed requirement", () => program(
    "import M use M.start function main(){start();}",
    {M:"module M export start\nfunction need(n:int):int requires(n>0){return n;}\nfunction start(){\n    print(need(0));\n}"},
    file => rejects(node(cli,"check",file), /M.am:4:11: M\$start: M\$need\(0\) violates requires #1/)));
for (const [label,source,pattern] of [
    ["negative uint","const x:uint=-4;", /expected uint, got -4/],
    ["constant overflow","print(9007199254740991 + 1);", /safe range/],
    ["constant bounds","const xs:Array<int>=[1,2]; print(xs[2]);", /index 2 outside array of length 2/]
]) {
    test("check rejects " + label + " before running", () => fixture("function main(){\n  " + source + "\n}",
        file => rejects(node(cli,"check",file), pattern)));
}
test("constant analysis preserves short circuiting", () => fixture(
    "function main(){const xs:Array<int>=[];print(false && xs[0]==3);}",
    file => assert.match(ok(node(cli,"check",file)),/OK/)));
test("generated integer kernels agree across native and JS", () => {
    // Multiple operators, signs, overflow-safe ranges and wrapping input patterns.
    let state = 42;
    const next = () => (state = (state * 48271) % 2147483647) % 10001 - 5000;
    const rows = [], expected = [];
    for (let i = 0; i < 128; i++) {
        const a = next(), b = next(), m = Math.abs(next()) + 1;
        rows.push("print(kernel(" + [a,b,m].join(",") + "));");
        expected.push(String((a*b + a - b) % m));
    }
    const text = "function kernel(a:int,b:int,m:uint):int requires(m>0){return (a*b+a-b)%m;}" +
        "function main(){" + rows.join("\n") + "}";
    fixture(text, (file, dir) => {
        assert.equal(ok(node(cli,"run",file)),expected.join("\n"));
        assert.equal(ok(nativeProgram(file,dir)),expected.join("\n"));
    });
});

const scanSource = `function locate(xs:Array<int>, key:int):int {
    let pos = 0;
    for (const item of xs) {
        if (item == key) { return pos; }
        pos += 1;
    }
    return -1;
}
function present(xs:Array<int>, key:int):boolean {
    for (const item of xs) {
        if (item == key) { return true; }
    }
    return false;
}`;
test("only complete membership and first-index loops qualify", () => {
    for (const [src, expected] of [
        [scanSource, ["firstIndex","contains"]],
        [scanSource.replace("pos += 1","pos += 2").replace("return false","return true"), ["",""]],
        [scanSource.replace("return -1","return -2").replaceAll("item == key","item != key"), ["",""]],
        [scanSource.replace("pos = 0","pos = 1").replace("return true","return false"), ["",""]],
        [scanSource.replace("return pos","return key").replace("return true; }","return true; } else {return false;}"), ["",""]]
    ]) fixture(src + " function main(){}", file => {
        const ir = JSON.parse(ok(node(cli,"ir",file)));
        assert.deepEqual(ir.functions.slice(0,2).map(f => f.scan),expected);
    });
    assert.doesNotMatch(compile(search, compiler, "probe"), /return \$firstIndex\(v_/);
});
const scanValues = Array.from({length:96}, (_,i) => (i*17)%31 - 15);
scanValues[2] = 9007199254740991;
scanValues[3] = -9007199254740991;
const scanFixture = `import std.Search
use Search.indexOf
export batch
${scanSource}
function batch(key:int):int {
    const data:Array<int> = ${JSON.stringify(scanValues)};
    const ordered = sorted(data);
    const dense:Array<int> = ${JSON.stringify(Array.from({length:64}, (_,i) => 2*(i%9)-8))};
    let i = 0;
    while (i < 12) {
        assert(indexOf(data, 1000) == -1);
        assert(indexOf(ordered, 1000) == -1);
        assert(!present(dense,1000));
        i += 1;
    }
    assert(locate(dense,-8) == 0);
    assert(locate(dense,8) == 8);
    assert(locate(dense,-7) == -1);
    assert(locate(dense,4294967288) == -1);
    assert(!present(dense,-9007199254740991));
    assert(present(data,key) == (locate(data,key) >= 0));
    assert(indexOf(data,key) == locate(data,key));
    assert(indexOf(ordered,key) == locate(ordered,key));
    return locate(data,key)*1000 + indexOf(ordered,key);
}
function main(){
    const keys:Array<int> = ${JSON.stringify([...new Set([...scanValues, 1000, -1000])])};
    for (const key of keys) {
        print(batch(key));
    }
}`;
test("hot indexes agree per query with an independent oracle on both execution targets", () => {
    const sorted = [...scanValues].sort((a,b) => a-b);
    const expected = [...new Set([...scanValues,1000,-1000])].map(key =>
        scanValues.indexOf(key)*1000 + sorted.indexOf(key)).join("\n");
    fixture(scanFixture, (file,dir) => {
        assert.equal(compile(file),compile(file,seedOutput));
        const js = path.join(dir,"indexed.cjs");
        fs.writeFileSync(js,compile(file));
        const traced = spawnSync(process.execPath,[js],{
            encoding:"utf8",env:{...process.env,AMLANG_TRACE:"1"},timeout:5000
        });
        assert.equal(ok(traced),expected);
        // One index per snapshot shared by three different lookup functions.
        const batches = expected.split("\n").length;
        assert.equal(traced.stderr.match(/firstIndex built for 96 items \(sparse\)/g)?.length,2 * batches);
        assert.equal(traced.stderr.match(/firstIndex built for 64 items \(dense\)/g)?.length,batches);
        assert.equal(ok(nativeProgram(file,dir)),expected);
    });
});
test("Wasm scalar entry can build and reuse indexes", t => {
    const lib = spawnSync("rustc",["--print","target-libdir","--target=wasm32-unknown-unknown"],{encoding:"utf8"});
    if (lib.status || !fs.existsSync(lib.stdout.trim())) return optional(t, "install wasm32-unknown-unknown");
    fixture(scanFixture, (file,dir) => {
        const dest = path.join(dir,"scan.wasm");
        ok(node(cli,"wasm",file,dest));
        const {am_batch} = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(dest))).exports;
        assert.equal(am_batch(1000n), -1001n);
        assert.equal(am_batch(9007199254740991n), 2095n);
    });
});
test("wrong candidate still fails for a fresh key after index construction", () => fixture(
    scanSource.replace("function present","algorithm present") + `
    variant faulty when(true) { return false; }
    function main(){
        const data:Array<int> = ${JSON.stringify(scanValues)};
        let i = 0;
        while(i < 12){ assert(!present(data,1000)); i += 1; }
        print(present(data,0));
    }`, (file,dir) => {
        rejects(node(cli,"run",file),/faulty disagrees with reference/);
        rejects(nativeProgram(file,dir),/faulty disagrees with reference/);
    }));
test("lowerBound handles empty input, duplicates, gaps and endpoints", () => fixture(
    `function main(){
        const xs:Array<int> = [-4,0,0,5];
        print(lowerBound([],2));
        print(lowerBound(xs,-5));
        print(lowerBound(xs,0));
        print(lowerBound(xs,1));
        print(lowerBound(xs,6));
    }`, (file,dir) => {
        const expected = "0\n0\n1\n3\n4";
        assert.equal(ok(node(cli,"run",file)),expected);
        assert.equal(ok(nativeProgram(file,dir)),expected);
    }));
test("lowerBound rejects unsorted input even without a guard", () => fixture(
    "function main(){print(lowerBound([1,0],1));}", (file,dir) => {
        rejects(node(cli,"run",file),/lowerBound requires sorted input/);
        rejects(nativeProgram(file,dir,"--trust-variants"),/lowerBound requires sorted input/);
    }));
sample("typed loops evaluate each collection once and keep nested cursors separate",
    'function values():Array<int>{print(9);return [1,2];} function main(){' +
    'for(const a of values()){for(const b of values()){print(a*b);}}}',"9\n9\n1\n2\n9\n2\n4");

// Spatial pairs: buffer inputs, list-of-pair results and shrinking.
const spatial = path.resolve(__dirname, "../std/Spatial.am");
const nearbyDomains = example("nearby.domains.json");
// A 16 by 16 lattice of bodies, jittered so pairs cross many cell boundaries.
const lattice = Array.from({length:256}, (_, i) => i);
const latticeScene = [lattice.map(i => i % 16 * 4 + i * 7 % 3 - 1),
    lattice.map(i => Math.floor(i / 16) * 4 + i * 5 % 3 - 1), 4];
function slow(...args) {
    const r = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 60000 });
    if (r.error) throw r.error;
    return r;
}
// Plant a cell-boundary bug: each body skips the column to its right, so a
// pair that straddles a vertical cell boundary goes missing.
function plantBoundaryBug(dir) {
    const text = fs.readFileSync(spatial, "utf8");
    const line = "        while (nx <= cx + 1 && nx < wide) {\n";
    assert.equal(text.split(line).length, 2, "the planted line must occur exactly once");
    const file = path.join(dir, "Spatial.am");
    fs.writeFileSync(file, text.replace(line, "        while (nx <= cx && nx < wide) {\n"));
    return file;
}
// The shrunk scene has two bodies within the radius whose pair the grid drops.
function missedPair(result) {
    assert.equal(result.status, 1, result.stderr);
    const variant = JSON.parse(result.stdout).variants[0];
    assert.equal(variant.status, "disagreed");
    const {args, expected, actual, missing, unexpected} = variant.counterexample;
    assert.deepEqual([args[0].length, args[1].length], [2, 2]);
    assert.deepEqual({expected, actual, missing, unexpected},
        {expected:[[0,1]], actual:[], missing:[[0,1]], unexpected:[]});
    return args;
}
test("finite products preserve domain order and enforce the limit before enumeration", () => {
    const {exhaustive} = require("../tools/compete.cjs");
    assert.deepEqual(exhaustive([],0),[[]]);
    assert.deepEqual(exhaustive([[1,2],["a","b"],[3]],3),
        [[1,"a",3],[1,"b",3],[2,"a",3],[2,"b",3]]);
    assert.throws(()=>exhaustive([Array(500),Array(201)],2),/exceeds 100000/);
});

test("verify checks each row once across variants and keeps the first failure per variant", () => {
    const {compete} = require("../tools/compete.cjs");
    const events = [];
    const family = {
        types:["Z"],
        validate(x) { if (x < 0) throw Error("f failed requires"); },
        reference(x) { events.push("ref"+x); return x; },
        variants:[
            {name:"bad",guard:()=>true,run:x=>x===1 ? 0 : x},
            {name:"copy",guard:()=>true,run(x) { events.push("copy"+x); return x; }},
            {name:"empty",guard:()=>false,run:()=>0}
        ]
    };
    const probe = {families:new Map([["f",family]]),prepare:(_,row)=>row};
    const report = compete(probe,"f",[[-1,0,1,2]],true);
    assert.deepEqual(events.slice(0,6),["ref0","copy0","ref1","copy1","ref2","copy2"]);
    assert.deepEqual([report.cases,report.excluded,report.ok],[4,1,false]);
    assert.deepEqual(report.variants,[
        {name:"bad",eligible:2,status:"disagreed",counterexample:{args:[1],expected:1,actual:0}},
        {name:"copy",eligible:3,status:"matched"},
        {name:"empty",eligible:0,status:"uncovered"}
    ]);
    assert.throws(()=>compete(probe,"f",[[-1]],true),/no inputs satisfy/);
});

test("the nearbyPairs grid matches all pairs on generated scenes, a lattice and a finite domain", () => temporary(dir => {
    const run = JSON.parse(ok(slow(cli,"compete",spatial,"nearbyPairs")));
    assert.deepEqual([run.cases, run.excluded, run.variants[0].eligible, run.variants[0].status],
        [560, 0, 480, "matched"]);
    assert.ok(run.variants[0].guardedNs >= 0);
    const cases = path.join(dir, "lattice.json");
    fs.writeFileSync(cases, JSON.stringify([latticeScene]));
    assert.equal(JSON.parse(ok(slow(cli,"compete",spatial,"nearbyPairs",cases))).variants[0].status, "matched");
    const verified = JSON.parse(ok(slow(cli,"verify",spatial,"nearbyPairs",nearbyDomains)));
    assert.deepEqual([verified.cases, verified.excluded, verified.variants[0].eligible, verified.variants[0].status],
        [97344, 32240, 65000, "matched"]);
    assert.equal(verified.variants[0].guardedNs, undefined);
    // The flat query shares both implementations and covers the same scenes.
    const flat = JSON.parse(ok(slow(cli,"compete",spatial,"nearbyFlat")));
    assert.deepEqual([flat.cases, flat.excluded, flat.variants[0].eligible, flat.variants[0].status],
        [560, 0, 480, "matched"]);
}));
test("compete and verify shrink a planted cell-boundary bug to two bodies", () => temporary(dir => {
    const file = plantBoundaryBug(dir);
    // The first failing generated scene has three bodies.
    assert.deepEqual(missedPair(slow(cli,"compete",file,"nearbyPairs")), [[4,0],[0,0],4]);
    // The flat query calls the same grid, so it finds the same scene.
    const flat = slow(cli,"compete",file,"nearbyFlat");
    assert.equal(flat.status, 1, flat.stderr);
    const variant = JSON.parse(flat.stdout).variants[0];
    assert.deepEqual([variant.status, variant.counterexample.args, variant.counterexample.expected, variant.counterexample.actual],
        ["disagreed", [[4,0],[0,0],4], [0,1], []]);
    const cases = path.join(dir, "lattice.json");
    fs.writeFileSync(cases, JSON.stringify([latticeScene]));
    missedPair(slow(cli,"compete",file,"nearbyPairs",cases));
    missedPair(slow(cli,"verify",file,"nearbyPairs",nearbyDomains));
}));
test("generated scenes align parallel buffers and include empty, single and duplicate bodies", () => {
    const {generated} = require("../tools/compete.cjs");
    const rows = generated(["IntBuffer","IntBuffer","N"]);
    assert.equal(rows.length, 560);
    assert.ok(rows.every(([xs, ys, r]) => xs.length === ys.length && Number.isSafeInteger(r) && r >= 0));
    for (const n of [0, 1, 65]) assert.ok(rows.some(([xs]) => xs.length === n));
    assert.ok(rows.some(([xs, ys]) => new Set(xs.map((x, i) => x + "," + ys[i])).size < xs.length));
    assert.ok(rows.some(([xs, ys]) => xs.some(x => x < 0) && ys.some(y => y < 0)));
    assert.equal(generated(["List:Z","Z"]).length, 576);
});
test("list results disagree on order even when no entry is missing", () => fixture(
    "algorithm order(n:uint):Array<Array<int>>{return [[0,1],[2,3]];} variant swapped when(n>3){return [[2,3],[0,1]];}",
    file => {
        const result = node(cli,"compete",file,"order");
        assert.equal(result.status,1);
        assert.deepEqual(JSON.parse(result.stdout).variants[0].counterexample,
            {args:[4], expected:[[0,1],[2,3]], actual:[[2,3],[0,1]], missing:[], unexpected:[]});
    }));
test("buffer cases must be arrays of safe integers", () => fixture(
    "algorithm total(xs:IntBuffer):int{let t=0;let i=0;while(i<len(xs)){t+=xs[i];i+=1;}return t;}" +
    " variant backward when(true){let t=0;let i=len(xs);while(i>0){i-=1;t+=xs[i];}return t;}",
    (file, dir) => {
        const cases = path.join(dir, "cases.json");
        fs.writeFileSync(cases, JSON.stringify([[[1, 2.5]]]));
        rejects(node(cli,"compete",file,"total",cases), /argument 1\[1\] expected int/);
        fs.writeFileSync(cases, JSON.stringify([[7]]));
        rejects(node(cli,"compete",file,"total",cases), /argument 1 expected IntBuffer/);
        fs.writeFileSync(cases, JSON.stringify([[[], [9007199254740991], [-3, 3]]]));
        assert.equal(JSON.parse(ok(node(cli,"verify",file,"total",cases))).variants[0].eligible, 3);
    }));
sample("indexed writes through read-only buffer fields of a variable",
    "import std.Arrays record P(xs:IntBuffer,let n:int); function main(){const p=P(Arrays.filled(3,1),2);" +
    "p.xs[0]=5;p.xs[1]+=p.xs[0];p.xs[p.n]*=-4;p.n=0;p.xs[p.n]-=1;print(encode(Arrays.toInts(p.xs)));}",
    "[4,6,-4]");
sample("nested typed arrays close with >= and keep their element types",
    "function main(){const rows:Array<Array<int>>=[[1,-2],[],[3]];let total=0;" +
    "for(const row of rows){for(const x of row){total+=x;}}print(len(rows));print(rows[0][1]);print(total);}",
    "3\n-2\n2");
for (const [label, code, pattern] of [
    ["an algorithm writing its buffer input", "algorithm f(xs:IntBuffer):int{xs[0]=1;return 0;}",
        /only write to a scratch buffer/],
    ["an algorithm appending to its buffer input",
        "import std.Arrays algorithm f(xs:IntBuffer):int{Arrays.appendInt(xs,1);return 0;}", /only append to a scratch buffer/],
    ["an alias of a scratch buffer",
        "import std.Arrays algorithm f(n:int):int{const a=Arrays.ints();const b=a;Arrays.appendInt(b,n);return 0;}",
        /only append to a scratch buffer/],
    ["a rebindable scratch buffer",
        "import std.Arrays algorithm f(n:int):int{let a=Arrays.ints();Arrays.appendInt(a,n);return 0;}",
        /only append to a scratch buffer/],
    ["other standard calls in an algorithm",
        "import std.Arrays algorithm f(n:int):int{const a=Arrays.range(0,n);return 0;}", /cannot call Arrays.range/],
    ["a string list result", 'algorithm f(n:int):Array<string>{return ["a"];}', /an integer, boolean or a typed array/],
    ["a string buffer input", "algorithm f(s:StringBuffer):int{return 0;}", /algorithm parameter/],
    ["a dynamic record array element", "record Foo(n:Any); function g(){const a:Array<Array<Foo>>=[];}",
        /scalar or typed array element/],
    ["an untyped inner array", "function g(){const a:Array<Array>=[];}", /scalar or typed array element/],
    ["a mixed nested literal", 'function g(){const a:Array<Array<int>>=[[1,"x"]];}', /expected int, got string/],
    ["a write through a let buffer field", "record P(let xs:IntBuffer); function g(p:P){p.xs[0]=1;}", /read-only field of one/],
    ["a write through a nested field", "record P(xs:IntBuffer); record Q(p:P); function g(q:Q){q.p.xs[0]=1;}",
        /read-only field of one/],
    ["a write through a typed array field", "record Row(xs:Array<int>); function g(r:Row){r.xs[0]=1;}", /typed arrays are immutable/],
    ["an algorithm writing a field of its scratch record", "import std.Arrays record P(xs:IntBuffer);" +
        " algorithm f(n:int):int{const a=Arrays.ints();const p=P(a);p.xs[0]=n;return 0;}", /cannot call P|scratch buffer/]
]) {
    test("reject " + label, () => fixture(code + " function main(){}", file => rejects(node(cli,"check",file),pattern)));
}
test("an algorithm cannot allocate through a local module named Arrays", () => program(
    "import Arrays algorithm f(n:int):int{const a=Arrays.ints();return n;} function main(){print(f(1));}",
    {Arrays:'module Arrays import std.Arrays as Real export ints function ints():IntBuffer{print("effect");return Real.ints();}'},
    file => rejects(node(cli,"check",file), /cannot call Arrays.ints/)));
test("the Rust emitter rejects buffer algorithms and array results without writing output", () => {
    for (const [code, pattern] of [
        ["import std.Arrays import std.Spatial function main(){const xs=Arrays.filled(2,0);print(len(Spatial.nearbyPairs(xs,xs,1)));}",
            /native target/],
        ["algorithm f(n:int):Array<Array<int>>{return [[n]];} function main(){print(len(f(1)));}", /native target/],
        ["algorithm f(xs:Array<int>):Array<int> requires(len(xs)>0){return [xs[0]];} variant g when(len(xs)>1){return [xs[0]];}" +
            " function main(){const xs:Array<int>=[4,5];print(len(f(xs)));}",
            /native target \(f\): algorithm results must be int, uint or boolean/]
    ]) {
        fixture(code, (src, dir) => {
            const target = path.join(dir, "app");
            rejects(node(cli,"native",src,target), pattern);
            assert.equal(fs.existsSync(target), false);
        });
    }
});

test("libraries retain nominal records inside snapshots, options, generic instances and payload factories",()=>fixture(
    `import std.Arrays
    export Player, Frame, Event, pick, frame, unwrap, roster, score
    record Player(name:string, stats:Array<u8>);
    record Frame<T>(t:u64,item:T);
    enum Event{Wait, Join(Player), Move(f32,f32), Batch(Array<Player>)}
    function pick(xs:Array<Player>):Option<Player>{return Arrays.first(xs);}
    function roster(p:Player):Array<Player>{return [p];}
    function frame(p:Player):Frame<Player>{return Frame(1u64,p);}
    function unwrap(f:Frame<Player>):Player{return f.item;}
    function score(e:Event):int{
        match(e){
            Event.Wait{return 0;}
            Event.Join(p){return p.stats[0];}
            Event.Move(dx,dy){return dx+dy;}
            Event.Batch(players){return players[0].stats[0];}
        }
    }`,
    (file,dir)=>{
        const dest=path.join(dir,"game.cjs");
        ok(node(cli,"library",file,dest));
        const game=require(dest);
        assert.equal(game.Frame,undefined);
        const stats=[7,11], p=game.Player("Ada",stats);
        stats[0]=3;
        const event=game.Event.Join(p), party=game.Event.Batch([p]);
        assert.equal(game.score(party),7);
        assert.equal(game.score(event),7);
        assert.equal(game.score(game.Event.Move(1.5,2.5)),4);
        assert.equal(game.score(game.Event.Wait),0);
        assert.equal(game.pick([]),null);
        assert.equal(game.pick([p]),p);
        const roster=game.roster(p), frame=game.frame(p);
        assert.equal(game.pick(roster),p);
        assert.equal(game.unwrap(frame),p);
        assert.deepEqual(frame,{t:1n,item:{name:"Ada",stats:[7,11]}});
        assert.deepEqual(event.values,[p]);
        for (const item of [roster,frame,frame.item.stats,event,event.values,party.values[0]])
            assert.ok(Object.isFrozen(item));
        assert.throws(()=>game.score({...event}),/expected Event/);
        assert.throws(()=>game.Event.Join({...p}),/expected Player/);
        assert.throws(()=>game.pick([{...p}]),/expected Player/);
        assert.throws(()=>game.unwrap({...frame}),/expected Rec:Frame/);
        assert.throws(()=>game.Event.Move(1),/tuple of length 2/);
        assert.throws(()=>game.Event.Move(Infinity,2),/expected f32/);
    }));

test("drained typed snapshots never expose a writable storage alias to JavaScript",()=>fixture(
    `import std.Arrays export make, append, finish, readAll
    function make():IntBuffer{return Arrays.ints();}
    function append(b:IntBuffer,n:int):void{Arrays.appendInt(b,n);}
    function finish(b:IntBuffer):Array<int>{return Arrays.drainInts(b);}
    function readAll(b:IntBuffer):Array<int>{return Arrays.toInts(b);}`,
    (file,dir)=>{
        const dest=path.join(dir,"arrays.cjs");
        ok(node(cli,"library",file,dest));
        const lib=require(dest), b=lib.make();
        assert.equal(b.constructor.storage,undefined);
        for(let i=0;i<90;i++) lib.append(b,i);
        const snapshot=lib.finish(b);
        assert.ok(Object.isFrozen(snapshot));
        assert.deepEqual(lib.readAll(b),[]);
        assert.throws(()=>lib.append(b,2**53),/expected int/);
        lib.append(b,10);
        assert.equal(snapshot[0],0);
        assert.equal(snapshot[89],89);
        assert.throws(()=>lib.finish({...b}),/expected IntBuffer/);
    }));
