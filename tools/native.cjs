"use strict";
// Lower the checked, portable subset to safe Rust. No runtime JS or Rust
// dependencies beyond the standard library are needed by the resulting binary.
const { located } = require("./diagnostics.cjs");
const prelude = String.raw`
#![forbid(unsafe_code)]
#![allow(non_snake_case, non_camel_case_types, unused, unused_parens)]
use std::{cell::{Cell, OnceCell}, rc::Rc};

const MAX: i64 = 9_007_199_254_740_991;
#[inline] fn integer(x: i64) -> i64 {
    assert!((-MAX..=MAX).contains(&x), "integer outside the safe range");
    x
}
#[inline] fn natural(x: i64) -> i64 {
    assert!(x >= 0, "expected uint");
    x
}
#[inline] fn mul(a: i64, b: i64) -> i64 {
    integer(a.checked_mul(b).expect("integer outside the safe range"))
}
#[inline] fn rem(a: i64, b: i64) -> i64 {
    assert!(b != 0, "invalid integer operation");
    a % b
}
fn shift(n: i64) -> u32 {
    assert!((0..=63).contains(&n), "shift count must be 0 to 63");
    n as u32
}
fn shl(a: i64, n: i64) -> i64 {
    let n = shift(n);
    assert!((a << n) >> n == a, "integer outside the safe range");
    integer(a << n)
}
fn shr(a: i64, n: i64) -> i64 { a >> shift(n) }
// Dense tables store one-based positions so zero represents a miss.
// Both endpoints are safe integers, so their difference fits i64.
enum Index {
    Dense { base: i64, positions: Vec<u32> },
    Sparse(std::collections::HashMap<i64, i64>),
}
impl Index {
    fn build(xs: &[i64]) -> Self {
        let low = *xs.iter().min().unwrap();
        let span = *xs.iter().max().unwrap() - low + 1;
        if span <= 2 * xs.len() as i64 {
            let mut positions = vec![0; span as usize];
            for (i, &x) in xs.iter().enumerate().rev() {
                positions[(x - low) as usize] = i as u32 + 1;
            }
            Self::Dense { base: low, positions }
        } else {
            let mut index = std::collections::HashMap::new();
            for (i, &x) in xs.iter().enumerate() { index.entry(x).or_insert(i as i64); }
            Self::Sparse(index)
        }
    }
    fn find(&self, key: i64) -> i64 {
        match self {
            Self::Dense { base, positions } => usize::try_from(key - base).ok()
                .and_then(|i| positions.get(i)).copied().unwrap_or(0) as i64 - 1,
            Self::Sparse(map) => map.get(&key).copied().unwrap_or(-1),
        }
    }
}
#[derive(Default)]
struct Snapshot {
    values: Vec<i64>,
    ordered: OnceCell<bool>,
    work: Cell<usize>,
    first: OnceCell<Box<Index>>,
}
#[derive(Clone)]
struct Ints(Rc<Snapshot>);
impl Ints {
    fn new(values: Vec<i64>) -> Self { Self(Rc::new(Snapshot { values, ..Snapshot::default() })) }
    fn first_index(&self, key: i64) -> i64 {
        let scan = self.0.as_ref();
        let xs = &scan.values;
        let eligible = (64..=65536).contains(&xs.len());
        if !eligible || scan.work.get() < 8 * xs.len() {
            let hit = xs.iter().position(|x| *x == key);
            if eligible { scan.work.set(scan.work.get() + hit.map_or(xs.len(), |i| i + 1)); }
            return hit.map_or(-1, |i| i as i64);
        }
        scan.first.get_or_init(|| Box::new(Index::build(xs))).find(key)
    }
    fn lower_bound(&self, key: i64) -> i64 {
        assert!(self.ordered(), "lowerBound requires sorted input");
        self.0.values.partition_point(|x| *x < key) as i64
    }
    fn sorted(&self) -> Self {
        let mut values = self.0.values.clone();
        values.sort_unstable();
        let result = Self::new(values);
        result.0.ordered.set(true).unwrap();
        result
    }
    fn ordered(&self) -> bool { *self.0.ordered.get_or_init(|| self.0.values.is_sorted()) }
    fn at(&self, i:i64) -> i64 {
        let index = usize::try_from(i).expect("index out of bounds");
        *self.0.values.get(index).expect("index out of bounds")
    }
}
`;

const scalar = new Map([["Z", "i64"], ["N", "i64"], ["Bool", "bool"],
    ["String", "String"], ["Unit", "()"], ["List:Z", "Ints"]]);
function ident(name) { return "am_" + name.replaceAll("$", "__module__"); }
function variable(name) { return "v_" + name; }
function int(ty) { return ty === "Z" || ty === "N"; }
function lower(program, trust = false, abi = null) {
    if (!abi && !program.entry) throw new Error("native target requires main()");
    const defs = new Map(program.functions.map(f => [f.name, f]));
    const names = new Set();
    let current, offset;
    function unsupported(msg) {
        throw located(current, offset, "native target (" + current.name + "): " + msg + ". Use the Node target for this program.");
    }
    function type(ty) {
        if (scalar.has(ty)) return scalar.get(ty);
        // Type annotations are local to the module. Constructor names in
        // the IR already carry the prefix, including across sibling parts.
        const qualified = ty.includes("$") ? ty : current.name.slice(0, current.name.lastIndexOf("$") + 1) + ty;
        if (defs.get(qualified)?.kind === "record") return ident(qualified);
        unsupported("unsupported type " + ty + ", use explicit scalar or Array<int> annotations");
    }
    function operand(e) {
        return e.kind === "check" && e.ty === "Number" ? e.args[0] : e;
    }
    function expression(e) {
        offset = e.offset;
        const {kind:k, args:a, value:v, ty} = e;
        const arg = i => expression(a[i]);
        // Read-only operations borrow a local buffer, avoiding a reference count
        // update per element. Expressions producing temporaries still own them.
        const receiver = () => a[0].kind === "var" ? variable(a[0].value) : arg(0);
        if (k === "empty") return "()";
        if (k === "var") return variable(v) + ".clone()";
        if (k === "literal") {
            if (ty === "String") return "String::from(" + v + ")";
            if (ty === "Bool") return v;
            if (ty !== "Z" || !Number.isSafeInteger(Number(v))) unsupported("use safe integer literals");
            return v + "_i64";
        }
        if (k === "array") {
            if (ty !== "List:Z" && !(ty === "List" && a.every(x => int(x.ty))))
                unsupported("only integer array literals are supported");
            return "Ints::new(vec![" + a.map(expression).join(",") + "])";
        }
        if (k === "check") {
            const inner = a[0];
            if (ty === "Number" && int(inner.ty)) return arg(0);
            if (int(ty) && int(inner.ty)) return ty === "N" ? "natural(" + arg(0) + ")" : arg(0);
            if (ty === "List:Z" && inner.ty === "List" && inner.kind === "array") return arg(0);
            unsupported("cannot convert " + inner.ty + " to " + ty);
        }
        if (k === "at") {
            if (a[0].ty !== "List:Z" || !int(operand(a[1]).ty)) unsupported("index requires Array<int> and integer");
            return "(" + receiver() + ").at(" + arg(1) + ")";
        }
        if (k === "field") return "(" + arg(0) + ")." + variable(v);
        if (k === "unary") {
            if (!int(ty) && ty !== "Bool") unsupported("unsupported unary operand");
            if (v === "~") return "integer(!" + arg(0) + ")";
            return "(" + v + arg(0) + ")";
        }
        if (k === "cases" && scalar.has(ty)) {
            let code = "";
            for (let i = 0; i + 1 < a.length; i += 2) code += "if " + arg(i) + " {" + arg(i + 1) + "} else ";
            return "(" + code + "{" + arg(a.length - 1) + "})";
        }
        if (k === "binary") {
            const l = operand(a[0]).ty, r = operand(a[1]).ty;
            const numeric = int(l) && int(r);
            const x = arg(0), y = arg(1);
            if (v === "+" && l === "String" && r === "String")
                return "format!(\"{}{}\", " + x + "," + y + ")";
            if (["==","!="].includes(v) && !(numeric || (l === r && ["String","Bool"].includes(l))))
                unsupported("incompatible comparison");
            if (["+", "-", "*", "%"].includes(v) && numeric) {
                if (v === "*") return "mul(" + x + "," + y + ")";
                if (v === "%") return "rem(" + x + "," + y + ")";
                return "integer(" + x + v + y + ")";
            }
            if (["&","|","xor"].includes(v)) return "integer(" + x + (v === "xor" ? "^" : v) + y + ")";
            if (v === "<<" || v === ">>") return (v === "<<" ? "shl(" : "shr(") + x + "," + y + ")";
            if (["<","<=",">",">="].includes(v) && !numeric) unsupported("ordering requires integers");
            if (!["==","!=","<","<=",">",">=","&&","||"].includes(v)) unsupported("unsupported operator " + v);
            return "(" + x + " " + v + " " + y + ")";
        }
        if (k === "call") {
            if (v === "assert") return 'assert!(' + arg(0) + ', "assertion failed")';
            if (v === "print") {
                if (!["String","Z","N","Bool"].includes(a[0].ty)) unsupported("print requires a scalar");
                return "println!(\"{}\", " + arg(0) + ")";
            }
            if (v === "text" && ["Z","N","Bool","String"].includes(a[0].ty)) return "(" + arg(0) + ").to_string()";
            if (v === "arg") return "std::env::args().skip(1).nth(" + arg(0) + " as usize).unwrap_or_default()";
            if (v === "len" && a[0].ty === "List:Z") return "(" + receiver() + ").0.values.len() as i64";
            if (v === "half") return "(" + arg(0) + "/2)";
            if (v === "lowerBound") return "(" + receiver() + ").lower_bound(" + arg(1) + ")";
            if (v === "isSorted") return "(" + receiver() + ").ordered()";
            if (v === "sorted") return "(" + receiver() + ").sorted()";
            if (!defs.has(v)) unsupported("unsupported builtin " + v);
            const args = a.map(expression);
            if (defs.get(v).kind === "record") {
                const fields = defs.get(v).params.map((p,i) => variable(p.name) + ":" + args[i]);
                return ident(v) + "{" + fields.join(",") + "}";
            }
            return ident(v) + "(" + args.join(",") + ")";
        }
        unsupported("unsupported expression " + k);
    }
    // Every loop has a label of its own. The steps of a counting loop follow a
    // labeled block, which continue leaves.
    const loops = [];
    let labels = 0;
    function loop(head, items, steps) {
        const label = "'l" + labels++;
        const pass = steps.length > 0 && "'p" + labels++;
        loops.push([label, pass]);
        const body = block(items);
        loops.pop();
        if (!pass) return label + ": " + head + body;
        return label + ": " + head + "{" + pass + ": " + body + block(steps).trim().slice(1, -1) + "}";
    }
    function block(items) {
        return "{\n" + items.map(s => {
            const {kind:k, args:a, value:v} = s;
            const id = variable(v);
            if (k === "set") unsupported("native records are immutable");
            if (k === "scope") return block(a[0]);
            if (k === "break") return "break " + loops.at(-1)[0] + ";";
            if (k === "continue") {
                const [label, pass] = loops.at(-1);
                return pass ? "break " + pass + ";" : "continue " + label + ";";
            }
            const x = expression(a[0]);
            switch(k) {
                case "const": case "let":
                    return "let " + (k === "let" ? "mut " : "") + id + ":" + type(s.ty) + "=" + x + ";";
                case "assign": return id + "=" + x + ";";
                case "eval": return x + ";";
                case "return": return "return " + x + ";";
                case "if": return "if (" + x + ")" + block(a[1]) + (a[2].length ? "else " + block(a[2]) : "");
                case "while": return loop("while (" + x + ")", a[1], a[2]);
                case "for":
                    if (a[0].ty !== "List:Z") unsupported("for expects Array<int>");
                    return loop("for " + id + " in (" + x + ").0.values.iter().copied() ", a[1], []);
                default: unsupported("unsupported statement " + k);
            }
        }).join("\n") + "\n}\n";
    }
    function emit(f) {
        current = f;
        offset = f.offset;
        const name = ident(f.name);
        if (names.has(name)) unsupported("symbol collision");
        names.add(name);
        const params = f.params.map(p => variable(p.name) + ":" + type(p.ty)).join(",");
        if (f.kind === "record") {
            if (f.params.some(p => p.writable)) unsupported("native records are immutable");
            return "#[derive(Clone)] struct " + name + "{" + params + "}";
        }
        if (f.kind === "constant") {
            return "fn " + name + "()->" + type(f.ty) + "{" + expression(f.body[0].args[0]) + "}";
        }
        const output = f.ty === "Any" && f.name === program.entry ? "()" : type(f.ty);
        // Candidate and reference are compared with ==, defined here for scalars only.
        if (f.kind === "algorithm" && !["Z", "N", "Bool"].includes(f.ty)) {
            unsupported("algorithm results must be int, uint or boolean");
        }
        const contracts = (tests, label) => tests.map((t, i) =>
            "assert!(" + expression(t) + ", \"" + f.name + " failed " + label + " #" + (i+1) + "\");\n").join("");
        const run = body => "(|| -> " + output + " " + block(body) + ")()";
        let code = "fn " + name + "(" + params + ")->" + output + "{\n" + contracts(f.pre, "requires");
        const reference = f.scan
            ? variable(f.params[0].name) + ".first_index(" + variable(f.params[1].name) + ")" +
                (f.scan === "contains" ? " >= 0" : "")
            : run(f.body);
        if (!trust || !f.alternatives.length) code += "let reference=" + reference + ";\n";
        code += "let v_result = ";
        for (const alt of f.alternatives) {
            code += "if (" + expression(alt.guard) + "){let candidate=" + run(alt.body) + ";";
            if (!trust) code += "assert!(candidate == reference, \"" + f.name + "." + alt.name + " disagrees with reference\");";
            code += "candidate} else ";
        }
        code += "{" + (trust && f.alternatives.length ? reference : "reference") + "};\n";
        return code + contracts(f.post, "ensures") + "v_result\n}";
    }
    const functions = program.functions
        .filter(f => f.kind !== "test" && (f.kind !== "constant" || f.ty === "List:Z")).map(emit);
    if (abi) {
        if (!program.exports.length) throw new Error("library needs an export declaration");
        // Rust requires a link-name attribute for the external ABI. Deny unsafe
        // operations everywhere, including the generated function bodies.
        const wrappers = program.exports.map((id, i) => {
            const f = defs.get(id);
            const scalar = t => int(t) || t === "Bool";
            if (!scalar(f.ty) || !f.params.every(p => scalar(p.ty)))
                throw new Error("library export " + id + " needs int, uint or boolean inputs and output");
            const params = f.params.map((_, j) => "x" + j + ":i64");
            const values = f.params.map((p, j) => {
                const x = "x" + j;
                if (p.ty === "Bool") return "match " + x + " {0=>false,1=>true,_=>panic!(\"invalid boolean\")}";
                if (p.ty === "N") return "natural(integer(" + x + "))";
                return "integer(" + x + ")";
            });
            const call = ident(id) + '(' + values.join(",") + ') as i64';
            // i64::MIN is outside both AMLang's safe integer and boolean ranges.
            const guarded = abi === "python" ? "std::panic::catch_unwind(|| " + call + ").unwrap_or(i64::MIN)" : call;
            return '#[allow(unsafe_code)] #[unsafe(export_name="am_' + id + '")]\n' +
                'pub extern "C" fn bridge_' + i + '(' + params.join(",") + ')->i64 { ' +
                guarded + " }";
        });
        return prelude.replace("forbid(unsafe_code)", "deny(unsafe_code)") + functions.join("\n") + wrappers.join("\n");
    }
    if (program.entry !== "main") throw new Error("native target requires function main()");
    return prelude + functions.join("\n") + "\nfn main(){am_main();}\n";
}
module.exports = { lower };
