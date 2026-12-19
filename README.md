# AMLang — Algorithmic Mathematics

AMLang is an experimental programming language with familiar JavaScript-style functions, optional types, checked integers and executable contracts. Its compiler is written in AMLang.

## Self-hosted compiler preview

```am
function square(x: int): int {
    return x * x;
}

function main() {
    let total = 0;
    for (const n of [1, 2, 3]) {
        total += square(n);
    }
    print(total);  // 14
}
```

With Node.js 22 or 24 and a Rust compiler supporting edition 2024, run these commands from the repository root.

```sh
node am.cjs bootstrap
node am.cjs run compiler/examples/hello.am Jason
node am.cjs run examples/Main.am
node am.cjs test
```

The [compiler written in AMLang](compiler/compiler.am) emits JavaScript for Node. The Rust seed starts the first build. The compiler then builds itself twice and compares the results byte for byte. After bootstrap, use `node am.cjs rebuild` to rebuild without Rust.

See the [compiler guide](compiler/README.md) for types, syntax, modules, runtime contracts and the bootstrap process. The original Rust interpreter below remains available for interactive use and SymPy checks. The two implementations currently support different subsets of the language.

---

## Rust interpreter layout

```
src/        # Core crate: lexer/parser, AST, and execution engine
examples/   # AM programs demonstrating the language
tests/      # Initial smoke test(s) for the engine
Cargo.toml  # Package manifest
```

> Exact module names may evolve as the language stabilizes, but the public entrypoint and engine are usable today.

---

## Getting started with the interpreter

### Prerequisites
- Rust (stable) with Cargo — install via https://rustup.rs
- macOS, Linux, or Windows

### Build
```bash
git clone https://github.com/LeaveItToBeaver/algorithmic-mathematics.git
cd algorithmic-mathematics
cargo build
# or for an optimized binary
cargo build --release
```

### Run
The CLI runs AM source files from the `examples/` directory or any path you provide.
```bash
# Print CLI usage
cargo run -- --help

# Run an example (replace with an actual file from examples/)
cargo run -- examples/<example-file>

# Using the release build
./target/release/algorithmic-mathematics examples/<example-file>
```

### Proof Mode (external checker)

`amlang` supports a pragmatic `--mode proof` execution mode that runs an **external checker** on a concrete call.
Today this uses **SymPy** via `python3`.

- Install dependency (pick one):
	- System package manager (openSUSE example): `sudo zypper install python313-sympy` (or run `zypper search sympy` to find the right package)
	- Virtualenv (recommended if you hit PEP 668 `externally-managed-environment`):
		- `python3 -m venv .venv`
		- `. .venv/bin/activate`
		- `python -m pip install sympy`
- Run:
	- If SymPy is installed system-wide: `cargo run -- examples/quadratic.am --mode proof --call "Quadratic(1,-5,6)"`
	- If using a venv without activating it: `AMLANG_PYTHON=.venv/bin/python cargo run -- examples/quadratic.am --mode proof --call "Quadratic(1,-5,6)"`

Notes:
- Proof mode currently expects **integer numeric arguments/literals** for exact checking.
- If an algorithm has `requires:` / `ensures:` clauses, proof mode will check them.

> If your CLI accepts flags (e.g., `--trace`, `--pretty`, `--json`), they can be passed after `--`. Use `--help` to see the authoritative options supported by the current build.

### Test
There is currently **one** test in `tests/`:
```bash
cargo test
```

---

## What Works Today

- **Parsing** of the core AM syntax used in `examples/`
- **Execution** of parsed programs (conditionals, recursion, and composition patterns present in the examples)
- **CLI** that evaluates a file and prints results (formatting depends on flags/help)

> The examples directory is the ground truth for supported syntax and features. If it runs there, it’s supported by the current engine.

---

## Interpreter roadmap

Short‑term
- Expand the standard library of built‑in algorithmic combinators
- Better diagnostics (error spans, pretty printing, traces)
- More tests covering recursion, branching, and failure modes
- Clearer result types (numeric, set‑like, complex) and conversions

Medium‑term
- Imports/modules for multi‑file AM programs
- Deterministic evaluation traces for debugging and pedagogy
- Benchmarks and profiling to guide engine optimizations
- Optional JSON output mode for tooling integration

Long‑term
- Typed algorithmic objects and contracts (pre/postconditions)
- Interop with conventional math libraries and external solvers
- REPL and web playground

---

## Original interpreter design

- **Explicit over implicit** — decisions and branches should be visible in the math.
- **Composable** — small pieces combine into larger methods (sequential, parallel, conditional).
- **Mathematical notation** — the original interpreter uses notation for cases and composition. The compiler preview prioritizes familiar programming syntax and retains a compatible subset of the original definitions.

---

## Contributing

Issues and PRs are welcome. Useful contributions include:
- Additional examples in `examples/`
- Tests in `tests/` that capture edge‑cases and semantics
- Improvements to parser/engine ergonomics and error messages

---

## License

MIT
