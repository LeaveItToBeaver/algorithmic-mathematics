// Private host operations behind std/*.am. Keep compiler/linux/system.hpp
// in sync. Scalar validation, parsing and CLI policy live in AMLang.
const $strings = items => $snapshot(items, "List:String");
const $decode = bytes => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
function $writeAll(fd, contents) {
    const data = Buffer.from(contents);
    let at = 0;
    while (at < data.length) {
        const size = $fs.writeSync(fd, data, at, data.length - at);
        if (!size) am_fail("short write");
        at += size;
    }
}
const $sys = {
    split: (s, sep) => $strings(s.split(sep)),
    lines(s) {
        const lines = s.split("\n");
        if (lines.at(-1) === "") lines.pop();
        return $strings(lines.map(line => line.endsWith("\r") ? line.slice(0, -1) : line));
    },
    indexOf: (s, needle, start) => start > s.length ? -1 : s.indexOf(needle, start),
    asciiCase: (s, upper) => upper
        ? s.replace(/[a-z]/g, c => c.toUpperCase())
        : s.replace(/[A-Z]/g, c => c.toLowerCase()),
    decimal: s => Number(s),
    codeUnit: (s, i) => $index(s, i).charCodeAt(0),
    character: n => String.fromCodePoint(n),
    capture(file, args) {
        const proc = require("node:child_process").spawnSync(file, args, {
            stdio:["ignore","pipe","ignore"], shell:false, maxBuffer:4194304, killSignal:"SIGKILL"
        });
        if (proc.error) return $strings(["-1", "", "cannot capture child output"]);
        const status = proc.signal ? 128 + require("node:os").constants.signals[proc.signal] : proc.status;
        try { return $strings([String(status), $decode(proc.stdout), ""]); }
        catch { return $strings([String(status), "", "invalid UTF-8 from child"]); }
    },
    run(file, args) {
        const proc = require("node:child_process").spawnSync(file, args, {stdio:"inherit", shell:false});
        if (proc.error) return -1;
        if (proc.signal) return 128 + require("node:os").constants.signals[proc.signal];
        return proc.status;
    },
    args: () => $strings(process.argv.slice(2)),
    stdin() {
        try { return $decode($fs.readFileSync(0)); }
        catch { am_fail("cannot read UTF-8 from stdin"); }
    },
    write: (s, err) => $writeAll(err ? 2 : 1, s),
    exit: status => process.exit(status),
    env: (key, fallback) => process.env[key] ?? fallback,
    tryRead(path) {
        try {
            if ($fs.statSync(path).isFile()) return $strings([$decode($fs.readFileSync(path)), ""]);
        } catch { /* return a portable error */ }
        return $strings(["", "cannot read UTF-8 file: " + path]);
    },
    create(path, data) {
        try { $fs.writeFileSync(path, data, { flag: "wx", mode: 0o600 }); return ""; }
        catch { return "cannot create file: " + path; }
    },
    isFile(path) {
        try { return $fs.statSync(path).isFile(); }
        catch { return false; }
    },
    entries(path) {
        try { return $strings($fs.readdirSync(path, {encoding: "buffer"}).map($decode).sort()); }
        catch { am_fail("cannot list directory: " + path); }
    },
    clock: monotonic => monotonic ? Number(process.hrtime.bigint() / 1000000n) : Date.now(),
    iso: ms => new Date(ms).toISOString()
};

// Opaque handles carry no user-accessible mutable fields. Only a typed
// immutable copy crosses into array operations and adaptive algorithms.
const $collections = new WeakMap();
function $handle(type, storage) {
    const value = $record({$type:type, $writable:{}});
    $collections.set(value, storage);
    return value;
}
const $store = handle => $collections.get(handle);
Object.assign($sys, {
    newMap: () => $handle("StringMap", new Map()),
    mapSize: m => $store(m).size,
    mapHas: (m, k) => $store(m).has(k),
    mapSet(m, k, v) { $store(m).set(k, v); },
    mapGet: (m, k, fallback) => $store(m).get(k) ?? fallback,
    mapRemove: (m, k) => $store(m).delete(k),
    mapKeys: m => $strings([...$store(m).keys()].sort()),
    newSet: () => $handle("StringSet", new Set()),
    setSize: s => $store(s).size,
    setHas: (s, v) => $store(s).has(v),
    setAdd(s, v) {
        if ($store(s).has(v)) return false;
        $store(s).add(v);
        return true;
    },
    setRemove: (s, v) => $store(s).delete(v),
    setValues: s => $strings([...$store(s)].sort()),
    newStrings: () => $handle("StringBuffer", []),
    appendString(b, v) { $store(b).push(v); },
    strings: b => $strings($store(b)),
    newInts: () => $handle("IntBuffer", []),
    appendInt(b, v) { $store(b).push(v); },
    intAt: (b, i) => $index($store(b), i),
    setInt(b, i, v) {
        const items = $store(b);
        if (i >= items.length) am_fail("index out of bounds: " + i);
        items[i] = v;
    },
    ints: b => $snapshot($store(b), "List:Z")
});
