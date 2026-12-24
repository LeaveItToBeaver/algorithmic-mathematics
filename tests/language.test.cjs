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

for (const file of ["language.am", "math.am", "types.am"]) for (const [name, backend] of backends) {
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
const E = "enum E { A, B, C } enum P { One(n: int), Two(a: int, b: string) } ";
for (const [label, body, pattern] of [
    ["a match that forgets a case", "const e = E.A; match (e) { A {} C {} }", /match has no case for B/],
    ["a match with a case twice", "const e = E.A; match (e) { A {} B {} A {} C {} }", /two cases for A/],
    ["a case after else", "const e = E.A; match (e) { else {} A {} }", /else has to be the last case/],
    ["a match on a number without else", "match (3) { 1 {} 2 {} }", /match on int needs an else case/],
    ["a case of another type", 'match (3) { "a" {} else {} }', /expected int, got string/],
    ["a variant that does not exist", "print(E.D);", /E has no variant D/],
    ["a case for a variant that does not exist", "const e = E.A; match (e) { D {} else {} }", /E has no variant D/],
    ["missing data", "const p = P.One();", /One expects 1 values, got 0/],
    ["data of the wrong type", 'const p = P.One("x");', /One.n expected int, got string/],
    ["the wrong number of names", "const p = P.One(1); match (p) { One(a, b) {} Two(a, b) {} }", /One has 1 values, got 2/],
    ["names in a case with several patterns", "const p = P.One(1); match (p) { One(a), Two(a, b) {} }", /several patterns cannot bind/],
    ["an enum used as a number", "const n: int = E.A;", /expected int, got E/],
    ["a number used as an enum", "let e = E.A; e = 1;", /expected E, got int/],
    ["enums of two kinds compared", "print(E.A == P.One(1));", /cannot compare E with P/],
    ["enums compared with a number", "print(E.A == 0);", /cannot compare E with int/],
    ["enums with data compared", "print(P.One(1) == P.One(1));", /use match to look into P/],
    ["an unknown value used as an enum", "const e: E = [1][0];", /unknown type/],
    ["a field of an enum", "print(E.A.name);", /E has no fields/],
    ["arms of two types", 'const x = match (1) { 1 => 2, else => "a" };', /every choice needs one type/]
]) rejects(label, E + main(body), pattern);
rejects("a variant declared twice", "enum E { A, A } " + main(""), /duplicate variant A/);

// JavaScript can only hold values that a check at the boundary covers.
for (const [label, src, pattern] of [
    ["a record with a let field", "export Rec record Rec(let n: int);", /immutable scalar/],
    ["a function that returns such a record", "export f, Rec record Rec(let n: int); function f(): Rec { return Rec(1); }", /immutable scalar/],
    ["a record with a collection", "export Rec record Rec(m: StringMap);", /immutable scalar/],
    ["an enum", "export f, E enum E { A } function f(e: E): int { return 1; }", /cannot check a E/]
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
fails("a negative shift", main("let n = 2; while (n > -3) { n -= 1; print(8 >> n); }"), /shift/);
fails("a shift by 64", main("let n = 60; while (n < 70) { n += 1; print(8 >> n); }"), /shift/);
fails("a bitwise result assigned to uint", main("let u: uint = 5; let i = 0; while (i < 3) { u = ~i; i += 1; } print(u);"), /expected uint/);
fails("bits of a fraction", main("print(1.5 & 1);"), /expected int|invalid integer/);
fails("bits of an untyped fraction", "function f(x) { return x & 1; } " + main("print(f(1.5));"), /expected int|invalid integer/);

for (const call of ["log(0)", "log(-1)", "asin(1.5)", "pow(-8, 0.5)", "pow(0, -1)", "exp(710)"]) {
    fails("Math." + call, "import std.Math\n" + main(`print(Math.${call});`), /requires|expected number|finite/);
}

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
