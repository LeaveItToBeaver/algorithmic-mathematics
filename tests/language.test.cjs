"use strict";
// Rules of the core language: programs that must run, on every backend that is
// present, and programs that must be refused with a message that says why.
// Set AMLANG_SDK to a built SDK to run the same programs on Linux.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const cli = path.join(__dirname, "../am.cjs");
const sdk = process.env.AMLANG_SDK && path.resolve(process.env.AMLANG_SDK, "am");

function run(command, args) {
    const r = spawnSync(command, args, { encoding: "utf8", timeout: 60000 });
    if (r.error) throw r.error;
    return r;
}
const node = (...args) => run(process.execPath, [cli, ...args]);
// Each backend by name with a function that calls its command line.
const backends = [["Node", node]];
if (sdk) backends.push(["Linux", (...args) => run(sdk, args)]);

function fixture(files, use) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "amlang-language-"));
    try {
        for (const [name, code] of Object.entries(files)) {
            fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
            fs.writeFileSync(path.join(dir, name), code);
        }
        return use(path.join(dir, "test.am"), dir);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const files = (src, others) => ({ "test.am": src, ...others });

for (const file of ["language.am", "math.am", "types.am", "lists.am", "collections.am", "vectors.am", "bytes.am", "widths.am", "algorithms.am"]) for (const [name, backend] of backends) {
    test(`${file} passes on ${name}`, () => {
        const r = backend("test", path.join(__dirname, file));
        assert.equal(r.status, 0, r.stderr);
        assert.doesNotMatch(r.stdout, /FAIL/);
    });
}

// The same text on every backend.
function prints(label, src, expected, others) {
    for (const [name, backend] of backends) test(`${label} on ${name}`, () => fixture(files(src, others), file => {
        const r = backend("run", file);
        assert.equal(r.status, 0, r.stderr);
        assert.equal(r.stdout.trim(), expected);
    }));
}
// Refused by the compiler, whichever build of it runs.
function rejects(label, src, pattern, others) {
    for (const [name, backend] of backends) test(`reject ${label} on ${name}`, () => fixture(files(src, others), file => {
        const r = backend("check", file);
        assert.notEqual(r.status, 0, "accepted");
        assert.match(r.stderr, pattern);
    }));
}
// Compiles, then stops with the message.
function fails(label, src, pattern) {
    for (const [name, backend] of backends) test(`${label} fails on ${name}`, () => fixture(files(src), file => {
        const r = backend("run", file);
        assert.notEqual(r.status, 0, "ran to the end");
        assert.match(r.stderr, pattern);
    }));
}
const main = body => `function main() { ${body} }`;

// Constants cross files and folders, and can be read before they are declared.
prints("exported constants", `import game.Config as C
import game.Config use Config.HEIGHT
import game.world.Map
const AREA = C.WIDTH * HEIGHT;
function main() { print(AREA); print(C.NAME); print(len(C.STEPS) + C.STEPS[1]); print(Map.size()); }`, "12\nLantern\n4\n12",
{ "game/Config.am": `module game.Config
export WIDTH, HEIGHT, NAME, STEPS
const HEIGHT = WIDTH - 1;
const WIDTH = 4;
const NAME = "Lantern";
const STEPS: Array<int> = [1, 2];`,
  // Map.am finds Grid next to it and Config from the folder of the program.
  "game/world/Map.am": `module game.world.Map
import Grid
import game.Config as C
export size
function size(): int { return Grid.cells(C.WIDTH, C.HEIGHT); }`,
  "game/world/Grid.am": `module game.world.Grid
export cells
function cells(w: int, h: int): int { return w * h; }` });

rejects("a module with the wrong name", "import game.Map function main() {}", /expected module game\.Map/,
    { "game/Map.am": "module Map\nexport f\nfunction f() {}" });
rejects("modules in folders that import each other", "import a.One function main() {}", /circular import of a\.One/,
    { "a/One.am": "module a.One import Two", "a/Two.am": "module a.Two import a.One" });
rejects("a constant that is not exported", "import A as A\nfunction main() { print(A.HIDDEN); }",
    /HIDDEN/, { "A.am": "module A\nexport f\nfunction f() {}\nconst HIDDEN = 1;" });
rejects("constants that need each other", `const A = B + 1; const B = A + 1; ${main("print(A);")}`, /constant A depends on itself/);
rejects("a constant that calls a function", `function f(): int { return 1; } const A = f(); ${main("print(A);")}`, /cannot call f/);
rejects("a constant list without a type", `const A = [1, 2]; ${main("print(A[0]);")}`, /a constant needs a scalar or a typed array/);
rejects("a constant of the wrong type", `const A: int = "x"; ${main("print(A);")}`, /expected int, got string/);
rejects("assignment to a constant", `const A = 1; ${main("A = 2;")}`, /A/);
rejects("a constant declared twice", `const A = 1; const A = 2; ${main("print(A);")}`, /duplicate/);

prints("enums from another module", `import game.Tiles use Tiles.Tile, Tiles.at
import game.Tiles as T
function cost(t: Tile): int { return match (t) { Water(depth) => depth, Grass => 1 }; }
function main() { print(cost(at(0)) + cost(T.Tile.Water(5)) + cost(Tile.Grass)); print(T.Kind.Soft); }`, "9\nSoft", { "game/Tiles.am": `module game.Tiles
export Tile, Kind, at
enum Tile { Grass, Water(depth: int) }
enum Kind { Hard, Soft }
function at(i: int): Tile { return i == 0 ? Tile.Water(3) : Tile.Grass; }` });
const E = "enum E { A, B, C } enum P { One(n: int), Two(a: int, b: string) } enum Bag { Of(xs: List<int>) } ";
for (const [label, body, pattern] of [
    ["a match that forgets a case", "const e = E.A; match (e) { A {} C {} }", /missing match arm B/],
    ["a match with a case twice", "const e = E.A; match (e) { A {} B {} A {} C {} }", /duplicate match arm A/],
    ["a case after else", "const e = E.A; match (e) { else {} A {} }", /else has to be the last case/],
    ["a match on a number without else", "match (3) { 1 {} 2 {} }", /match on int needs an else case/],
    ["a case of another type", 'match (3) { "a" {} else {} }', /expected int, got string/],
    ["a variant that does not exist", "print(E.D);", /unknown enum member E\.D/],
    ["a case for a variant that does not exist", "const e = E.A; match (e) { D {} else {} }", /unknown enum member E\.D/],
    ["missing data", "const p = P.One();", /One expects 1 payload values, got 0/],
    ["data of the wrong type", 'const p = P.One("x");', /One.n expected int, got string/],
    ["the wrong number of names", "const p = P.One(1); match (p) { One(a, b) {} Two(a, b) {} }", /One expects 1 payload values, got 2/],
    ["names in a case with several patterns", "const p = P.One(1); match (p) { One(a), Two(a, b) {} }", /several patterns cannot bind/],
    ["an enum used as a number", "const n: int = E.A;", /expected int, got E/],
    ["a number used as an enum", "let e = E.A; e = 1;", /expected E, got int/],
    ["enums of two kinds compared", "print(E.A == P.One(1));", /cannot compare E with P/],
    ["enums compared with a number", "print(E.A == 0);", /cannot compare E with int/],
    ["enums with lists compared", "print(Bag.Of([1]) == Bag.Of([1]));", /cannot compare Bag because of its field xs/],
    ["an unknown value used as an enum", "const e: E = [1][0];", /unknown type/],
    ["a field of an enum", "print(E.A.name);", /E has no fields/],
    ["arms of two types", 'const x = match (1) { 1 => 2, else => "a" };', /every choice needs one type/]
]) rejects(label, E + main(body), pattern);
rejects("a variant declared twice", "enum E { A, A } " + main(""), /duplicate enum member A/);

// Generic declarations and function values.
prints("generics from other modules", `import lib.Boxes as B
import lib.Boxes use Boxes.Box, Boxes.open, Boxes.Maybe
import lib.Other
record Own(n: int);
function show<T>(b: Box<T>, f: (T) => string): string { return f(open(b)); }
function main() {
    const own = Box(Own(4));
    print(show(own, o => text(o.n)));
    print(show(B.wrap("t"), s => s + "!"));
    print(B.wrap(B.wrap(5)).open().open());
    print(own.open().n + Other.five().open());
    const m: Maybe<Own> = Maybe.No;
    print(match (m) { Yes(o) => o.n, No => -1 });
    print(B.twice(x => x * 3)(2));
}`, "4\nt!\n5\n9\n-1\n18", { "lib/Boxes.am": `module lib.Boxes
export Box, open, wrap, Maybe, twice
record Box<T>(item: T);
enum Maybe<T> { Yes(value: T), No }
function open<T>(b: Box<T>): T { return inner(b); }
function inner<T>(b: Box<T>): T { return b.item; }
function wrap<T>(x: T): Box<T> { return Box(x); }
function twice(f: (int) => int): (int) => int { return x => f(f(x)); }`,
    "lib/Other.am": `module lib.Other
import Boxes use Boxes.Box
export five
function five(): Box<int> { return Box(5); }` });
prints("Results with records, enums and functions", `record Body(x: int);
enum Fault { Missing(name: string), Broken }
function load(id: int): Result<Body, Fault> {
    if (id == 0) { return Err(Fault.Missing("zero")); }
    if (id < 0) { return Err(Fault.Broken); }
    return Ok(Body(id));
}
function again(id: int): Result<Body, Fault> { return load(id); }
function pick<T>(ok: boolean, x: T): Result<T, string> {
    if (ok) { return Ok(x); }
    return Err("no");
}
function show(id: int): string {
    match (again(id)) {
        Ok(b) { return text(b.x); }
        Err(f) { return match (f) { Missing(s) => s, Broken => "broken" }; }
    }
}
function run(f: (int) => Result<Body, Fault>): string {
    match (f(3)) { Ok(b) { return "ok " + text(b.x); } Err(f2) { return "bad"; } }
}
function main() {
    print(show(1) + show(0) + show(-1) + run(load) + run(n => Err(Fault.Broken)) + run(n => load(n + 1)));
    match (pick(true, (x: int) => x + 1)) { Ok(f) { print(f(1)); } Err(e) { print(e); } }
    match (pick(false, 1)) { Ok(n) { print(n); } Err(e) { print(e); } }
}`, "1zerobrokenok 3badok 4\n2\nno");
const G = `record Own(n: int); enum Kind { X, Y } record Pair<A, B>(a: A, b: B); enum Tree<T> { Leaf(value: T), Node(left: Tree<T>, right: Tree<T>) }
function id<T>(x: T): T { return x; } function make<T>(): Option<T> { return Option.None; }
function apply<T, U>(x: T, f: (T) => U): U { return f(x); } function add(a: int, b: int): int { return a + b; }
function count<T>(x: T, n: int): int { return n == 0 ? 0 : count(Pair(x, x), n - 1); } `;
for (const [label, body, pattern] of [
    ["a parameter nothing tells", "const o = make();", /cannot infer T of make\. Write it, as in make<int>/],
    ["a variant nothing tells", "const o = Option.None;", /cannot infer T of Option/],
    ["too many types", "print(id<int, int>(1));", /wrong number of type arguments for id: expected 1, got 2/],
    ["a generic record without types", "const f = (p: Pair) => 1;", /missing type arguments for Pair, as in Pair<int>/],
    ["two types for one parameter", 'const t = Tree.Node(Tree.Leaf(1), Tree.Leaf("a"));', /Leaf\.value expected int, got string/],
    ["an argument that does not fit the types given", 'print(id<int>("a"));', /id\.x expected int, got string/],
    ["a mistake inside a generic function", "print(apply(Own(1), o => o.m));", /unknown field Own\.m/],
    ["types that grow without end", "print(count(1, 3));", /needs itself with ever larger types/],
    ["a function value nothing tells", "const f = x => x;", /cannot tell the type of x/],
    ["a function value with the wrong count", "print(apply(1, (a, b) => a));", /expected \(int\) => U, got a function of 2 parameters/],
    ["a function value of another type", 'const f: (int) => int = (s: string) => 1;', /expected \(int\) => int, got \(string\) => int/],
    ["a named function of another type", "const f: (string) => int = id<int>;", /expected \(string\) => int, got \(int\) => int/],
    ["a call with the wrong count", "const f = add; print(f(1));", /expects 2 arguments, got 1/],
    ["a call of a number", "const n = 3; print(n(1));", /int is not a function/],
    ["a let inside a function value", "let k = 1; const f = (x: int) => x + k; k = 2;", /can only use constants of the code around it\. Copy k/],
    ["a change to a let around a function value", "let k = 1; const f = (x: int) => { k += x; };", /can only use constants/],
    ["a parameter named like a binding around it", "const x = 1; const f = (x: int) => x;", /duplicate binding x/],
    ["a function value that forgets to return", "const f = (x: int) => { if (x > 0) { return 1; } };", /must return int on every path/],
    ["a function value with two result types", 'const f = (x: int) => { if (x > 0) { return 1; } return "a"; };', /every choice needs one type/],
    ["break out of a function value", "while (true) { const f = (x: int) => { break; }; }", /break outside a loop/],
    ["functions compared", "const f = add; print(f == f);", /cannot compare functions/],
    ["text of a function", "print(add);", /a function has no text/],
    ["a builtin as a value", "const f = text;", /text is not a value/],
    ["an unknown value as a function", "const f: (int) => int = list(1)[0];", /value of unknown type/],
    ["an unknown method", "print(Own(1).size());", /Own has no function size/],
    ["a Result that a function value drops", "const f = (x: int) => { g(x); };", /unknown function g/]
]) rejects(label, G + main(body), pattern);
rejects("a type parameter declared twice", "function f<T, T>(x: T) {} " + main(""), /duplicate or reserved type parameter T/);
rejects("a generic algorithm", "algorithm f<T>(x: int): int { return x; } " + main(""), /an algorithm cannot have type parameters/);
rejects("a function value in an algorithm", "function g(x: int): int { return x; } algorithm f(x: int): int { const h = g; return h(x); } " + main(""), /cannot call a function value/);
rejects("a call of an untyped parameter", "function f(g) { return g(1); } " + main(""), /g has no type\. To call it/);
rejects("a mistake that shows the types", 'function f<T>(x: T): int { return x * 2; } ' + main('print(f("a"));'), /expected number, got string \(in f<string>\)/);

// JavaScript can only hold values that a check at the boundary covers.
for (const [label, src, pattern] of [
    ["a record with a let field", "export Rec record Rec(let n: int);", /immutable scalar/],
    ["a function that returns such a record", "export f, Rec record Rec(let n: int); function f(): Rec { return Rec(1); }", /immutable scalar/],
    ["a record with a collection", "export Rec record Rec(m: StringMap);", /immutable scalar/],
    ["a generic function", "export f function f<T>(x: T): T { return x; }", /generic/],
    ["a function that takes a function", "export f function f(g: (int) => int): int { return g(1); }", /cannot check a \(int\) => int/],
    ["a list", "export f function f(xs: List<string>): int { return len(xs); }", /cannot check a List<string>/],
    ["an enum with a list inside", "export f, E enum E { A(xs: List<string>) } function f(e: E): int { return 1; }", /cannot check a E/]
]) test("a library cannot share " + label, () => fixture(files(src), (file, dir) => {
    const r = node("library", file, path.join(dir, "lib.cjs"));
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, pattern);
}));

for (const [label, src, pattern] of [
    ["a binary digit out of range", "print(0b102);", /invalid digit 2 in base 2/],
    ["a letter in a hexadecimal number", "print(0xfg);", /invalid digit g in base 16/],
    ["an empty hexadecimal number", "print(0x);", /expected digits/],
    ["a literal beyond the largest int", "print(0x20000000000000);", /beyond the largest int/],
    ["a leading zero", "print(017);", /leading zero/],
    ["a huge exponent", "print(1e999);", /exponent is out of range/],
    ["text without an end", "print(`score ${1}", /unclosed text|unclosed/],
    ["an unknown escape in text", "print(`a\\q`);", /unsupported escape/],
    ["break outside a loop", "break;", /break.*loop/],
    ["continue outside a loop", "if (true) { continue; }", /continue.*loop/],
    ["a statement after break", "while (true) { break; print(1); }", /unreachable|never runs/],
    ["two types in a conditional", 'const x = 3 > 2 ? 1 : "a"; print(x);', /every choice needs one type, got int and string/],
    ["a condition that is not a boolean", "print(1 ? 2 : 3);", /expected boolean/],
    ["bits of text", 'print("a" | 1);', /expected int/],
    ["the counter of a loop after it", "for (let i = 0; i < 3; i += 1) {} print(i);", /unknown binding i/],
    ["a name from a block after it", "{ const x = 1; } print(x);", /unknown binding x/]
]) rejects(label, main(src), pattern);

fails("a shift past the largest int", main("let x = 1; for (let i = 0; i < 60; i += 1) { x = x << 1; } print(x);"), /safe range/);
fails("a shift that loses every bit", main("let x = 1; let n = 38; while (n < 41) { x = (1 << 40) << n; n += 1; } print(x);"), /safe range/);
fails("a flipped bit below the least int", main("let x = 0; for (let i = 3; i > -1; i -= 1) { x = (i * 4 - 9007199254740991) xor 1; } print(x);"), /safe range/);
// The least int with its lowest bit masked off. Checked code gets it from an
// untyped call, and from a native loop that gives up on the same expression.
fails("a masked bit below the least int", "function low(a, b) { const x: int = a; const y: int = b; return x & y; }\n" + main("print(low(-9007199254740991, -2));"), /safe range/);
fails("a mask that a native loop hands over", main("let n = 0; const u = -9007199254740991; for (let i = -2; i < 1; i += 1) { if ((u & i) < 0) { n += 1; } } print(n);"), /safe range/);
fails("a negative shift", main("let n = 2; while (n > -3) { n -= 1; print(8 >> n); }"), /shift/);
fails("a shift by 64", main("let n = 60; while (n < 70) { n += 1; print(8 >> n); }"), /shift/);
fails("a bitwise result assigned to uint", main("let u: uint = 5; let i = 0; while (i < 3) { u = ~i; i += 1; } print(u);"), /expected uint/);
fails("bits of a fraction", main("print(1.5 & 1);"), /expected int|invalid integer/);
fails("bits of an untyped fraction", "function f(x) { return x & 1; } " + main("print(f(1.5));"), /expected int|invalid integer/);

for (const call of ["log(0)", "log(-1)", "asin(1.5)", "pow(-8, 0.5)", "pow(0, -1)", "exp(710)"]) {
    fails("Math." + call, "import std.Math\n" + main(`print(Math.${call});`), /requires|expected number|finite/);
}

// Structs, lists, operators and assignments to longer paths.
const V = `struct Vec2(x: number, y: number);
record Body(let at: Vec2, id: int, name: string);
record World(bodies: List<Body>, let spots: List<Vec2>, ids: List<int>);
enum Item { Sword(power: int), Shield }
operator +(a: Vec2, b: Vec2): Vec2 { return Vec2(a.x + b.x, a.y + b.y); }
operator *(a: Vec2, k: number): Vec2 { return Vec2(a.x * k, a.y * k); }
`;
prints("collections show their contents", V + main(`const w = World([Body(Vec2(1, 2), 3, "a")], [], [4]);
    print(w); print(encode(w)); print([Item.Sword(2), Item.Shield][0] == 1);`.replace("[Item.Sword(2), Item.Shield][0] == 1", "w.ids")),
    'World(bodies: [Body(at: Vec2(x: 1, y: 2), id: 3, name: "a")], spots: [], ids: [4])\n'
    + '{"bodies":[{"at":{"x":1,"y":2},"id":3,"name":"a"}],"spots":[],"ids":[4]}\n[4]');
prints("lists of every kind of element", V + main(`const xs: List<Item> = [Item.Shield]; push(xs, Item.Sword(3)); print(xs);
    const fs: List<(int) => int> = [x => x + 1]; push(fs, x => x * 10); let n = 1; for (const f of fs) { n = f(n); } print(n);
    const os: List<Option<Vec2>> = [Option.None, Option.Some(Vec2(1, 2))]; print(os);`),
    '[Shield, Sword(3)]\n20\n[None, Some(Vec2(x: 1, y: 2))]');

rejects("a field of a constant struct", V + main("const v = Vec2(1, 2); v.x = 3;"), /immutable binding v \(use let\)/);
rejects("a field of a struct parameter", V + "function f(v: Vec2) { v.x = 1; } " + main(""), /immutable binding v/);
rejects("a field of a struct in a read-only field", "struct V(x: int); record P(at: V); " + main("const p = P(V(1)); p.at.x = 2;"), /read-only field P\.at/);
rejects("a field of a copy", V + "function f(): Vec2 { return Vec2(1, 2); } " + main("f().x = 2;"), /would change a copy/);
rejects("an element of a typed array", main("const xs: Array<int> = [1]; xs[0] = 2;"), /typed arrays are immutable/);
rejects("a value of another type in a list", main("const xs: List<int> = [1]; push(xs, true);"), /push\.arg2 expected int, got boolean/);
rejects("a mixed list", main('const xs: List<int> = [1, "a"];'), /expected int, got string/);
rejects("a list for another list", main("const xs: List<int> = [1]; const ys: List<number> = xs;"), /expected List<number>, got IntBuffer|expected List<number>, got List<int>/);
rejects("a list without a type", main("const xs = List();"), /List/);
prints("a literal list of structs has their type", V + "function first(vs: List<Vec2>): Vec2 { return vs[0]; } "
    + main("const vs = [Vec2(1, 2), Vec2(3, 4)]; push(vs, Vec2(5, 6)); vs[0].x = 7; print(first(vs)); print(len(vs));"), "Vec2(x: 7, y: 2)\n3");
rejects("a list of records where a dynamic list is expected", "record P(x: int); function f(xs: Array) {} " + main("const ps = [P(1)]; f(ps);"),
    /f\.xs expected Array, got List<P>\. Write that type/);
rejects("a list of dynamic values", main("const xs = List<Array>();"), /a List needs one type for its elements/);
const D = "struct V(x: int = 1, y: int); record Other(n: int); function f(a: int, b: int = 2, c: int = 3): int { return a + b + c; } ";
for (const [label, src, pattern] of [
    ["a name that is no parameter", "f(1, d: 2);", /f has no parameter d/],
    ["named arguments out of order", "f(1, c: 2, b: 3);", /name arguments in the order of f\(a, b, c\)/],
    ["two values for a parameter", "f(1, a: 2);", /two values for a/],
    ["a value after a named one", "f(1, b: 2, 3);", /after a named one needs a name/],
    ["a missing argument", "f(b: 2);", /f needs a value for a/],
    ["a missing last argument", "V(1);", /V expects 2 arguments, got 1/],
    ["too many arguments beside defaults", "f(1, 2, 3, 4);", /f expects 3 arguments, got 4/],
    ["a pattern of another type", "const Other(n) = V(y: 2);", /expected V\(x, y\)/],
    ["a pattern with too few names", "const V(x) = V(y: 2);", /V has 2 fields, got 1 names/],
    ["a pattern for a number", "const V(x, y) = 3;", /only a struct or a record can be opened, got uint|got int/],
    ["a name twice in a pattern", "const V(x, x) = V(y: 2);", /duplicate binding x/],
    ["an assignment to an opened constant", "const V(x, _) = V(y: 2); x = 3;", /immutable binding x/]
]) rejects(label, D + main(src), pattern);
rejects("a default of the wrong type", 'function f(a: int = "x") {} ' + main(""), /a expected int, got string/);
rejects("a default that reads a file", 'function f(a: string = read("x")) {} ' + main(""), /cannot call read/);
rejects("a default that uses another parameter", "function f(a: int, b: int = a) {} " + main("f(1);"), /unknown binding a/);
rejects("comparing lists", main("const xs: List<string> = []; print(xs == xs);"), /compare the elements/);
rejects("comparing structs with lists inside", "struct S(xs: List<int>); " + main("const a = S([1]); print(a == a);"), /because of its field xs/);
rejects("an operator without a meaning", V + main("print(Vec2(1, 2) - Vec2(1, 2));"), /no operator - for Vec2 and Vec2/);
rejects("an operator on a record", V + main('const b = Body(Vec2(1, 2), 3, "a"); print(b + b);'), /no operator \+ for Body and Body/);
rejects("an operator for scalars", "operator +(a: int, b: int): int { return a; } " + main(""), /type from its own module/);
rejects("an operator that cannot have a meaning", V + "operator ==(a: Vec2, b: Vec2): boolean { return true; } " + main(""), /only \+ - \* \/ and %/);
rejects("an operator with one operand", V + "operator *(a: Vec2): Vec2 { return a; } " + main(""), /needs two parameters/);
rejects("a struct that contains itself", "struct Node(n: int, next: List<Node>); " + main(""), /struct Node contains itself\. Make it a record/);
rejects("structs that contain each other", "struct A(b: B); struct B(a: A); " + main(""), /contains itself/);
rejects("a struct without fields", "struct Empty(); " + main(""), /a struct needs a field/);
rejects("a record as a key", "import std.HashMap\nrecord P(x: int); " + main("const m = HashMap.create<P, int>(); m.set(P(1), 2);"), /P cannot be a key/);
rejects("a key with a list inside", "import std.HashSet\nenum K { A(xs: List<int>), B } " + main("const s = HashSet.create<K>(); s.add(K.B);"), /K cannot be a key because of its field xs/);
const PROMISE = V + "function shrink(v: Vec2, k: int): Vec2 requires(k > 0) ensures(result.x < v.x) ensures(result.y != 7) { if (v.y > 9) { return v; } return Vec2(v.x / k, v.y); } "
    + "function part(n: int): (int, List<int>) ensures(len(result[1]) == result[0]) { const xs: List<int> = []; for (let i = 0; i < n; i += 1) { push(xs, i); } return (n > 3 ? 3 : n, xs); } ";
prints("ensures about a struct and a tuple", PROMISE + main("print(shrink(Vec2(4, 1), 2)); const (n, xs) = part(3); print(n + len(xs));"), "Vec2(x: 2, y: 1)\n6");
fails("the first ensures of a struct", PROMISE + main("print(shrink(Vec2(4, 10), 2));"), /shrink failed ensures #1/);
fails("the second ensures of a struct", PROMISE + main("print(shrink(Vec2(4, 7), 2));"), /shrink failed ensures #2/);
fails("requires of such a function", PROMISE + main("print(shrink(Vec2(4, 7), 0));"), /shrink failed requires #1/);
fails("ensures about a tuple with a list", PROMISE + main("print(part(4)[0]);"), /part failed ensures #1/);
rejects("ensures that use a struct wrongly", V + "function f(): Vec2 ensures(result == 1) { return Vec2(1, 2); } " + main(""), /cannot compare Vec2 with int/);
rejects("a struct from an untyped value", V + "function id(x) { return x; } function f(v: Vec2) {} " + main("f(id(1));"), /value of unknown type/);

// Only the compiler knows these types, so no value of one can lose it.
const H = "struct P(x: int, y: int); enum C { Red, Blue } enum E { A(n: int), B } record Q(at: P); record R(let v: Any); function same(x) { return x; } ";
for (const [label, body, message] of [
    ["a struct for a parameter", "same(P(1, 2));", /same\.x has no type, and a value of type P needs one/],
    ["an enum for a parameter", "same(C.Red);", /a value of type C needs one/],
    ["a tuple for a parameter", "same((1, 2));", /a value of type \(int, int\) needs one/],
    ["an Option for a parameter", "same(Some(1));", /a value of type Option<int> needs one/],
    ["a record with a struct inside", "same(Q(P(1, 2)));", /a value of type Q needs one/],
    ["a list of structs for a parameter", "same([P(1, 2)]);", /a value of type List<P> needs one/],
    ["a struct in a field", "const r = R(1); r.v = P(1, 2);", /v has no type, and a value of type P needs one/],
    ["an enum in a variable", "let x = same(1); x = C.Red;", /x has no type, and a value of type C needs one/],
    ["an enum beside a number", "const xs = [1, C.Red];", /a mixed list has no type, and a value of type C needs one/],
    ["enums in an Array", "const xs: Array = [C.Red];", /a value of type C needs one/],
    ["a struct in list()", "const xs = list(P(1, 2));", /list has no type, and a value of type P needs one/],
    ["a push of an enum", "const xs = [1]; push(xs, E.B);", /push\.arg2 has no type, and a value of type E needs one/],
    ["an array of enums as an Array", "const xs: Array<C> = [C.Red]; const ys: Array = xs;", /a value of type Array<C> needs one/],
    ["a search for an enum", "print(contains([1], C.Red));", /contains has no type, and a value of type C needs one/],
    ["a comparison with an unknown value", "print(same(1) == C.Red);", /a value of type C needs one/],
    ["a choice between an unknown value and an enum", "const x = same(1) > 0 ? same(1) : C.Red;", /a value of type C needs one/],
]) rejects("without a type: " + label, H + main(body), message);
rejects("without a type: a result", H + "function f() { return P(1, 2); } " + main("f();"), /return has no type, and a value of type P needs one/);
rejects("a list of handles as an array", "function f(xs: Array<List<int>>) {} " + main("const xs: List<List<int>> = []; f(xs);"), /Array element expected/);

fails("an index past the end of a list", main("const xs: List<number> = [1.5]; print(xs[1]);"), /index out of bounds: 1/);
fails("a write past the end of a list", V + main("const xs: List<Vec2> = []; xs[0].x = 1;"), /index out of bounds: 0/);
fails("a negative index", main("const xs: List<string> = [\"a\"]; let i = 0; i -= 1; print(xs[i]);"), /expected uint/);
fails("pop from an empty list", V + main("const xs: List<Vec2> = []; print(pop(xs));"), /cannot pop an empty list/);
fails("an infinite number in a list", main("const xs: List<number> = [1]; let i = 0; while (i < 2) { xs[0] = 1 / xs[0] - i; xs[0] = 1 / (xs[0] - xs[0]); i += 1; }"),
    /expected (finite )?number/);
fails("a cycle through a list", "record Node(kids: List<Node>); " + main("const n = Node([]); push(n.kids, n);"), /cyclic reference/);
fails("a cycle through a function value", "record Hook(let run: List<() => int>); "
    + main("const h = Hook([]); push(h.run, () => len(h.run)); print(1);"), /cyclic reference/);

test("the Rust emitter runs the same control flow and bits", t => {
    if (spawnSync("rustc", ["--version"]).error) return t.skip("rustc is not installed");
    fixture(files(`const LIMIT = 0x20;
function churn(seed: int, rounds: int): int {
    let x = seed; let acc = 0;
    for (let i = 0; i < rounds; i += 1) {
        x = (x xor x << 7) & 0xffffff;
        x = x xor x >> 9;
        if (x & 3 == 0) { continue; }
        for (let k = 0; k < LIMIT; k += 1) {
            if (k > (x & 7)) { break; }
            acc = acc + (x >> k & 1 == 1 ? k : -1) & 0xfffff;
        }
    }
    return acc xor ~x;
}
function main() { print(churn(12345, 4000)); let n = 0; while (true) { n += 1; if (n == 5) { break; } } print(\`n is \${n}\`); }`),
    (file, dir) => {
        const exe = path.join(dir, "native-app");
        const built = node("native", file, exe);
        assert.equal(built.status, 0, built.stderr);
        assert.equal(run(exe, []).stdout, node("run", file).stdout);
    });
});

// Bytes and characters by number.
const B = "import std.Bytes\n";
prints("a list of Bytes and a chained Result", B + main(`const all = [Bytes.of([104, 105]), Bytes.make(2)];
    match (all[0].copyOf(0, 2).toText()) { Ok(s) { print(s + text(len(all))); } Err(e) { fail(e); } }
    for (const b of all) { print(b[0]); }`), "hi2\n104\n0");
prints("characters by number", main("print(\"\\u{48}\\u{69}\\u{1F600}\"); print(`\\u{41}${len(\"\\u{1F600}\\u{0}\")}\\u{10ffff}` == \"A3\\u{10FFFF}\"); print(\"\\u{61}\" < \"b\");"), "Hi😀\ntrue\ntrue");
rejects("a character without a number", main("print(\"\\u0041\");"), /expected a character as in \\u\{1F600\}/);
rejects("an empty character", main("print(\"\\u{}\");"), /expected a character as in/);
rejects("half of a surrogate pair", main("print(\"\\u{D800}\");"), /no character has this number/);
rejects("a character past the last one", main("print(`\\u{110000}`);"), /no character has this number/);
rejects("Bytes where text is expected", B + "function f(s: string) {} " + main("f(Bytes.make(1));"), /expected string, got Bytes/);
rejects("Bytes as a key", B + "import std.HashSet\n" + main("const s = HashSet.create<Bytes>(); s.add(Bytes.make(1));"), /cannot be a key/);
rejects("a system call outside std", main("print(sys.call(39, []));"), /unknown function sys\.call|only std/);
fails("a byte above 255", B + main("const b = Bytes.make(1); b[0] = 256;"), /256 does not fit in a uint8/);
fails("a negative byte", B + main("const b = Bytes.make(1); let n = 0; n -= 1; b[0] = n;"), /-1 does not fit in a uint8/);
fails("a signed number that is too large", B + main("const b = Bytes.make(4); b.setI16(0, 32768);"), /32768 does not fit in an int16/);
fails("a uint32 that is too large", B + main("const b = Bytes.make(4); b.setU32(0, 4294967296);"), /4294967296 does not fit in a uint32/);
fails("a read across the end", B + main("const b = Bytes.make(6); for (let i = 0; i < 6; i += 1) { print(b.u32(i)); }"), /index out of bounds: 3/);
fails("a write across the end", B + main("const b = Bytes.make(7); b.setF64(0, 1);"), /index out of bounds: 0/);
fails("eight bytes that hold no int", B + main("const b = Bytes.make(8); b.fill(0, 8, 255); print(b.i64(0)); print(b.u64(0));"), /the 8 bytes hold no int/);
fails("a number that is not finite", B + main("const b = Bytes.make(4); b.setU32(0, 0x7f800000); print(b.f32(0));"), /expected (finite )?number/);
fails("a number too large for 4 bytes", B + main("const b = Bytes.make(4); b.setF32(0, 1e39);"), /does not fit in 4 bytes/);
fails("a span past the end", B + main("const b = Bytes.make(4); print(len(b.span(2, 5)));"), /no bytes from 2 to 5 in 4/);
fails("a copy without room", B + main("const b = Bytes.make(4); b.copy(2, Bytes.make(3));"), /no room for 3 bytes at 2 in 4/);

// Algorithms as values, inspection and attempts.
const HAS = `import std.Algorithms
algorithm hasValue(xs: Array<int>, key: int): bool requires (key >= 0) {
    for (const x of xs) { if (x == key) { return true; } }
    return false;
}
variant binary when (isSorted(xs)) { const i = lowerBound(xs, key); return i < len(xs) && xs[i] == key; }
variant wrong when (len(xs) == 2) { return false; }
algorithm one(): int { return 1; }
function plain(xs: Array<int>, key: int): bool { return false; }
const UP: Array<int> = [1, 2, 3];
const DOWN: Array<int> = [3, 2];
`;
prints("algorithms and functions across modules", `import std.Algorithms
import game.Finders
import game.Rules
const XS: Array<int> = [5, 6];
function apply(f: (Array<int>, int) => int, key: int): int { return f(XS, key); }
function main() {
    print(apply(Finders.position, 6) + apply(Rules.chosen(true), 5) * 10 + Rules.RUN(1));
    const family = Algorithms.inspect(Finders.position);
    print(family.name + " " + family.variants[0].name + " " + text(family.variants[0].run((XS, 6))));
    const theirs = Finders.family();
    print(theirs.name + " " + text(len(theirs.variants)) + " " + text(theirs.reference.accepts(([2, 1], 1))));
    match (theirs.variants[0].attempt((XS, 7), 100)) { Ok(i) { print(i); } Err(fault) { print("failed"); } }
}`, "100\ngame.Finders.position binary 1\ngame.Finders.position 1 true\n-1", {
    "game/Finders.am": `module game.Finders
export position, family
import std.Algorithms
algorithm position(xs: Array<int>, key: int): int {
    let i = 0;
    while (i < len(xs)) { if (xs[i] == key) { return i; } i += 1; }
    return -1;
}
variant binary when (isSorted(xs)) { const i = lowerBound(xs, key); return i < len(xs) && xs[i] == key ? i : -1; }
function family(): Algorithms.Algorithm<(Array<int>, int), int> { return Algorithms.inspect(position); }`,
    "game/Rules.am": `module game.Rules
export chosen, RUN
import Finders
function late(xs: Array<int>, key: int): int { return len(xs) + key; }
function chosen(own: bool): (Array<int>, int) => int { return own ? late : Finders.position; }
function RUN(n: int): int { const all: List<(Array<int>, int) => int> = [late]; return all[0]([], n) + n * 28; }`
});
prints("a module of the program called Algorithms", "import Algorithms\n" + main("print(Algorithms.inspect(3));"), "4",
    { "Algorithms.am": "module Algorithms\nexport inspect\nfunction inspect(n: int): int { return n + 1; }" });
for (const [label, body, pattern] of [
    ["an algorithm as a value of another type", "const f: (Array<int>, int) => int = hasValue;", /f expected \(Array<int>, int\) => int, got \(Array<int>, int\) => boolean/],
    ["an algorithm of another type as an argument", "const f = (g: (int) => bool) => g(1); f(hasValue);", /expected \(int\) => boolean, got \(Array<int>, int\) => boolean/],
    ["a call of an algorithm value without an argument", "const f = hasValue; f(UP);", /the function expects 2 arguments, got 1/],
    ["a call of an algorithm value with another type", 'const f = hasValue; f(UP, "a");', /argument\.2 expected int, got string/],
    ["an algorithm in a list without types", "const f = list(hasValue);", /list has no type, and a value of type \(Array<int>, int\) => boolean needs one/],
    ["an array of functions of two types", "const fs: Array<(Array<int>, int) => bool> = [hasValue, one];", /expected \(Array<int>, int\) => boolean, got \(\) => int/],
    ["inspection of a function", "Algorithms.inspect(plain);", /inspect needs the name of an algorithm/],
    ["inspection of a built-in function", "Algorithms.inspect(len);", /inspect needs the name of an algorithm/],
    ["inspection of an unknown name", "Algorithms.inspect(nothing);", /inspect needs the name of an algorithm/],
    ["inspection of a value", "const f = hasValue; Algorithms.inspect(f);", /inspect needs the name of an algorithm/],
    ["inspection of a call", "Algorithms.inspect(hasValue(UP, 1));", /inspect needs the name of an algorithm/],
    ["inspection of a method", "hasValue.inspect();", /unknown function hasValue\.inspect/],
    ["inspection of nothing", "Algorithms.inspect();", /inspect needs the name of an algorithm/],
    ["inspection of two algorithms", "Algorithms.inspect(hasValue, one);", /inspect needs the name of an algorithm/],
    ["inspection without parameters", "Algorithms.inspect(one);", /one has no parameters, so there is no input to try/],
    ["inspect as a value", "const f: (Array<int>, int) => bool = Algorithms.inspect;", /inspect is not a value/],
    ["inspect with types", "Algorithms.inspect<int, int>(hasValue);", /inspect takes its types from the algorithm/],
    ["an input without its tuple", "Algorithms.inspect(hasValue).whole.run(UP, 1);", /argument\.1 expected \(Array<int>, int\), got Array<int>/],
    ["an input of another type", "Algorithms.inspect(hasValue).whole.run((UP, UP));", /expected int, got Array<int>/],
    ["an attempt without a limit", "match (Algorithms.inspect(hasValue).whole.attempt((UP, 1))) { Ok(v) {} Err(e) {} }", /expects 2 arguments, got 1/],
    ["an attempt whose Result is dropped", "Algorithms.inspect(hasValue).whole.attempt((UP, 1), 9);", /handle the function's Result with match or return it/],
    ["a change of a method", 'const m = Algorithms.inspect(hasValue).whole; m.name = "x";', /immutable binding m \(use let\)/],
    ["methods of two types in one list", "const all = [Algorithms.inspect(hasValue).whole, Algorithms.inspect(square).whole];", /a mixed list has no type/]
]) rejects(label, HAS + "algorithm square(n: int): int { return n * n; }\n" + main(body), pattern);
rejects("inspection inside an algorithm", HAS + "algorithm f(x: int): int { const g = Algorithms.inspect(hasValue); return x; } " + main(""), /algorithm or contract cannot call/);
rejects("an attempt inside an algorithm", HAS + "algorithm f(x: int, m: Algorithms.Method<int, int>): int { return x; } " + main(""), /for an algorithm parameter/);
rejects("an algorithm that another module keeps to itself", "import std.Algorithms\nimport M\n" + main("Algorithms.inspect(M.hidden);"), /inspect needs the name of an algorithm/,
    { "M.am": "module M\nexport other\nalgorithm hidden(n: int): int { return n; }\nfunction other(): int { return 1; }" });
rejects("an array of functions that could close a cycle", `record Box(let items: Array<() => int>);
function main() { const b = Box([]); b.items = [() => len(b.items)]; }`, /an Array can only hold functions that use data, and one of these uses b: Box/);
rejects("a library that exports methods", HAS + "function f(): Algorithms.Algorithm<int, int> { return Algorithms.inspect(square); } algorithm square(n: int): int { return n * n; } "
    + "export f", /expected 'function'|cannot/);
fails("a method on an input that its guard refuses", HAS + main("print(Algorithms.inspect(hasValue).variants[0].run((DOWN, 2)));"), /hasValue\.binary does not accept this input/);
fails("a method on an input outside the contract", HAS + main("print(Algorithms.inspect(hasValue).variants[0].run((UP, 0 - 1)));"), /hasValue failed requires #1/);
fails("an algorithm value outside its contract", HAS + main("const f = hasValue; print(f(UP, 0 - 1));"), /hasValue failed requires #1/);
fails("an algorithm value whose variant is wrong", HAS + main("const fs: List<(Array<int>, int) => bool> = [hasValue]; print(fs[0](DOWN, 2));"), /hasValue\.wrong disagrees with reference/);
fails("a whole algorithm whose variant is wrong", HAS + main("print(Algorithms.inspect(hasValue).whole.run((DOWN, 2)));"), /hasValue\.wrong disagrees with reference/);
fails("recursion through a value without an end", "function down(n: int, self: List<(int) => int>): int { return self[0](n + 1) + 1; } "
    + "function start(n: int): int { return down(n, [start]); } " + main("print(start(0));"), /recursion limit exceeded|Maximum call stack size exceeded/);
fails("a failure after an attempt", HAS + main("match (Algorithms.inspect(hasValue).whole.attempt((DOWN, 2), 100)) { Ok(v) {} Err(e) {} } print(UP[len(UP)]);"), /index out of bounds: 3/);
