"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { compile, compiler, temporary, source, out } = require("../am.cjs");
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
        const first = path.join(tmp, "new.cjs");
        const second = path.join(tmp, "again.cjs");
        fs.writeFileSync(first, compile(input));
        const next = compile(input, first);
        assert.match(next, /^\/\/ new generation$/m);
        fs.writeFileSync(second, next);
        assert.equal(compile(input, second), next);
        const app = path.join(tmp, "app.cjs");
        fs.writeFileSync(app, compile(path.join(__dirname, "examples/gcd.am"), second));
        assert.equal(ok(node(app)), "6");
    });
});
for (const [file, result] of [["../examples/Main.am", "175"], ["examples/gcd.am", "6"],
    ["examples/cart.am", "Total in cents: 900"], ["examples/hello.am", "Hello, Jason!"]]) {
    test(file, () => {
        const input = path.resolve(__dirname, file);
        assert.equal(compile(input), compile(input, seedOutput));
        assert.equal(ok(node(cli, "run", input, "Jason")), result);
    });
}

sample("JS-style operators and strict equality",
    'function main(){ let x = 3; x *= 3; x -= 1; x /= 2; x %= 3; print(x === 1 && x !== "1"); }', "true");
sample("existing Add math source", fs.readFileSync(path.join(__dirname, "../examples/add.am"), "utf8")
    + "\nfunction main() { print(@Add(5, -3)); }", "2");
sample("existing math definitions, nested cases and lists",
    fs.readFileSync(path.join(__dirname, "../examples/math_basics.am"), "utf8")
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
