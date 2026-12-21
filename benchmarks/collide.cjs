"use strict";
// Profile complete collision ticks: wall motion, the checked nearby-pairs
// query and contact resolution, timed separately inside AMLang. Every run is
// replayed by an independent all-pairs model before its timings are used.
// The pair and exchange counts of every tick and the final positions and
// velocities must match. Timings never decide success.
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {temporary} = require("../tools/host.cjs");

const args = process.argv.slice(2);
const quick = args.includes("--quick");
const sdk = args.find(a => !a.startsWith("--"));
if (args.some(a => a.startsWith("--") && a !== "--quick") || args.filter(a => !a.startsWith("--")).length > 1 ||
    (sdk && process.platform !== "linux")) {
    throw Error("usage: node benchmarks/collide.cjs [SDK on Linux] [--quick]");
}
const sizes = quick ? [128, 1024] : [128, 256, 512, 1024];
const ticks = quick ? 30 : 120, warmup = quick ? 5 : 20;
const budgetUs = 16667;
const root = path.dirname(__dirname), node = process.execPath;
const run = command => execFileSync(command[0], command.slice(1), {
    encoding: "utf8", timeout: 600000, maxBuffer: 64 * 1024 * 1024
});

// Scene layout and tick rules, written independently of the AMLang sources.
function replay(count, width, height, total) {
    const bodies = Array.from({length: count}, (_, i) => ({
        x: (37 * i + 17) % (width + 1), y: (83 * i + 5) % (height + 1),
        vx: (13 * i) % 7 - 3, vy: (17 * i) % 5 - 2
    }));
    const pairs = [], hits = [];
    for (let t = 0; t < total; t++) {
        for (const b of bodies) {
            for (const [axis, limit] of [["x", width], ["y", height]]) {
                const v = "v" + axis, next = b[axis] + b[v];
                b[axis] = limit - Math.abs(limit - Math.abs(next));
                if (next <= 0 || next >= limit) b[v] = -b[v] || 0;
            }
        }
        let found = 0, swapped = 0;
        for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
            const a = bodies[i], b = bodies[j];
            const dx = b.x - a.x, dy = b.y - a.y;
            if (dx * dx + dy * dy > 64) continue;
            found++;
            const axis = dx * dx >= dy * dy ? "x" : "y", v = "v" + axis;
            if ((a[axis] - b[axis]) * (a[v] - b[v]) < 0) {
                [a[v], b[v]] = [b[v], a[v]];
                swapped++;
            }
        }
        pairs.push(found);
        hits.push(swapped);
    }
    return {pairs, hits, state: ["x", "y", "vx", "vy"].map(key => bodies.map(b => b[key]))};
}

// reference: a private copy of std.Spatial without its grid variants, so the
// checked query is the all-pairs scan alone. Nothing else changes.
function sources(dir) {
    const arena = path.join(root, "examples/arena");
    const copy = path.join(dir, "reference");
    fs.mkdirSync(copy);
    for (const file of fs.readdirSync(arena)) fs.copyFileSync(path.join(arena, file), path.join(copy, file));
    const spatial = fs.readFileSync(path.join(root, "std/Spatial.am"), "utf8");
    const variants = /^variant grid when \(len\(xs\) > 1\) \{ return [^\n]* \}\n/gm;
    assert.equal(spatial.match(variants)?.length, 2);
    fs.writeFileSync(path.join(copy, "Spatial.am"), spatial.replace(variants, ""));
    const profile = path.join(copy, "profile.am");
    const text = fs.readFileSync(profile, "utf8");
    assert.ok(text.includes("import std.Spatial\n"));
    fs.writeFileSync(profile, text.replace("import std.Spatial\n", "import Spatial\n"));
    return {shipped: path.join(arena, "profile.am"), reference: profile};
}

function buildTargets(dir) {
    const {shipped, reference} = sources(dir), cli = path.join(root, "am.cjs");
    const commands = {}, buildMs = {};
    function build(name, source, compiler, flags = []) {
        const onNode = compiler[0] === node;
        const file = path.join(dir, name + (onNode ? ".cjs" : ""));
        const start = process.hrtime.bigint();
        run([...compiler, "build", source, file, ...flags]);
        buildMs[name] = Number(process.hrtime.bigint() - start) / 1e6;
        commands[name] = onNode ? [node, file] : [file];
    }
    build("nodeChecked", shipped, [node, cli]);
    build("nodeTrusted", shipped, [node, cli], ["--trust-variants"]);
    build("nodeReference", reference, [node, cli]);
    if (sdk) {
        build("linuxChecked", shipped, [path.resolve(sdk, "am")]);
        build("linuxReference", reference, [path.resolve(sdk, "am")]);
    }
    return {commands, buildMs};
}

// Peak resident memory of the child alone, reported by the kernel.
const monitor = [
    "import resource, subprocess, sys",
    "subprocess.run(sys.argv[1:], check=True)",
    "peak = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss",
    "print(peak // 1024 if sys.platform == 'darwin' else peak)"
].join("\n");
const rank = (sorted, k) => sorted[Math.ceil(sorted.length * k / 100) - 1];
function summary(us) {
    const sorted = [...us].sort((a, b) => a - b);
    return {p50Us: rank(sorted, 50), p95Us: rank(sorted, 95), p99Us: rank(sorted, 99), maxUs: sorted.at(-1)};
}
function measure(command, count, layout, expected) {
    const lines = run(["python3", "-c", monitor, ...command, String(count), layout, String(ticks), String(warmup)])
        .trim().split("\n").map(line => JSON.parse(line));
    const peakKiB = lines.pop();
    const [scene, motion, query, contact, pairs, hits, ...state] = lines;
    assert.deepEqual(scene.slice(3), [ticks, warmup]);
    assert.deepEqual(pairs, expected.pairs, "pairs per tick");
    assert.deepEqual(hits, expected.hits, "exchanges per tick");
    assert.deepEqual(state, expected.state, "final positions and velocities");
    for (const phase of [motion, query, contact]) {
        assert.ok(phase.length === ticks && phase.every(x => Number.isInteger(x) && x >= 0));
    }
    const tick = motion.map((us, i) => us + query[i] + contact[i]);
    return {peakKiB, overBudget: tick.filter(us => us > budgetUs).length,
        tick: summary(tick), motion: summary(motion), query: summary(query), contact: summary(contact)};
}

temporary(dir => {
    const {commands, buildMs} = buildTargets(dir);
    const names = Object.keys(commands), cases = [];
    for (const count of sizes) {
        for (const layout of ["crowded", "sparse"]) {
            let side = 1;
            while (side * side < count) side++;
            const [width, height] = layout === "crowded" ? [4 * side, 3 * side] : [32 * side, 24 * side];
            const expected = replay(count, width, height, ticks + warmup);
            const results = {};
            for (const name of names) results[name] = measure(commands[name], count, layout, expected);
            cases.push({count, layout, width, height,
                pairsPerTick: [Math.min(...expected.pairs), Math.max(...expected.pairs)], results});
            names.push(names.shift());
        }
    }
    console.log(JSON.stringify({cpu: os.cpus()[0].model, os: os.platform() + " " + os.arch(), node: process.version,
        budgetUs, ticks, warmup, buildMs, cases}, null, 2));
});
