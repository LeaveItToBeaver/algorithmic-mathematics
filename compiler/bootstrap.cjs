"use strict";
// A fresh checkout already has a compiler. Only contributor commands and
// recovery of a missing snapshot need to load the build machinery.
const fs = require("node:fs");
const path = require("node:path");
const { source, compiler, out, temporary, invoke, compile, link } = require("./host.cjs");
const { createHash } = require("node:crypto");

function install(file, contents) {
    const tmp = file + "." + process.pid + ".tmp";
    fs.writeFileSync(tmp, contents, { flag: "wx" });
    try { fs.renameSync(tmp, file); }
    finally { fs.rmSync(tmp, { force: true }); }
}

function build(mode) {
    const useRust = mode !== "rebuild";
    temporary(temp => {
        const first = path.join(temp, "stage1.cjs");
        const second = path.join(temp, "stage2.cjs");
        if (useRust) {
            const seed = path.join(temp, process.platform === "win32" ? "seed.exe" : "seed");
            invoke("rustc", ["--edition=2024", path.join(__dirname, "..", "bootstrap", "seed.rs"), "-o", seed]);
            fs.writeFileSync(first, link(invoke(seed, [source])));
        } else {
            if (!fs.existsSync(compiler)) throw new Error("No compiler installed. Run node am.cjs bootstrap first.");
            fs.writeFileSync(first, compile(source));
        }
        const stage2 = compile(source, first);
        fs.writeFileSync(second, stage2);
        const stage3 = compile(source, second);
        if (stage2 !== stage3) throw new Error("Stage 2 and 3 differ. Previous compiler kept.");
        if (mode === "verify-compiler") {
            // Never execute the committed snapshot when verifying its provenance.
            if (!fs.existsSync(compiler) || !fs.readFileSync(compiler).equals(Buffer.from(stage2))) {
                throw new Error("Bundled compiler differs from the Rust build. Run node am.cjs bootstrap to regenerate it.");
            }
            console.error("Bundled compiler matches the independent Rust build.");
        } else {
            fs.mkdirSync(out, { recursive: true });
            install(path.join(out, "stage1.cjs"), fs.readFileSync(first));
            install(compiler, stage2);
        }
        console.error((useRust ? "Rust" : "AMLang") + " bootstrap passed. Stages 2 and 3 are identical.");
        console.error("SHA-256 " + createHash("sha256").update(stage2).digest("hex"));
    });
}

module.exports = { build };
