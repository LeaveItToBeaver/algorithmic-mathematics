// Private host operations behind std/*.am. Keep runtime/linux/system.hpp
// in sync. Scalar validation, parsing and CLI policy live in AMLang.
const $strings = items => $snapshot(items, "List:String");
const $decode = bytes => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
// Share unread input between bounded reads and the whole-stream API.
let $pending = Buffer.alloc(0);
function $readLine(limit) {
    let bytes = Buffer.allocUnsafe(Math.min(4096,limit+1));
    let size = 0;
    let terminated = false;
    for (;;) {
        if (!$pending.length) {
            const block = Buffer.allocUnsafe(4096);
            let n;
            try { n = $fs.readSync(0, block, 0, block.length, null); }
            catch { return $strings(["io"]); }
            if (!n) break;
            $pending = block.subarray(0,n);
        }
        const lf = $pending.indexOf(10);
        const part = lf < 0 ? $pending : $pending.subarray(0,lf);
        $pending = $pending.subarray(lf < 0 ? part.length : lf+1);
        if (size+part.length <= limit+1) {
            if (size+part.length > bytes.length) {
                const larger = Buffer.allocUnsafe(Math.min(limit+1,bytes.length*2));
                bytes.copy(larger,0,0,size);
                bytes = larger;
            }
            part.copy(bytes,size);
        }
        size += part.length;
        if (lf >= 0) { terminated = true; break; }
    }
    if (!terminated && size === 0) return $strings(["eof"]);
    if (size > limit + 1) return $strings(["limit"]);
    if (terminated && size && bytes[size-1] === 13) size--;
    if (size > limit) return $strings(["limit"]);
    try { return $strings(["ok",$decode(bytes.subarray(0,size))]); }
    catch { return $strings(["utf8"]); }
}
function $writeAll(fd, contents) {
    const data = Buffer.from(contents);
    let at = 0;
    while (at < data.length) {
        let size;
        try { size = $fs.writeSync(fd, data, at, data.length - at); }
        catch { am_fail("short write"); }
        if (!size) am_fail("short write");
        at += size;
    }
}
const $sys = {
    split: (s, sep) => $strings(s.split(sep)),
    indexOf: (s, needle, start) => start > s.length ? -1 : s.indexOf(needle, start),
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
    readLine: $readLine,
    stdin() {
        const prefix = $pending;
        $pending = Buffer.alloc(0);
        try {
            const rest = $fs.readFileSync(0);
            return $decode(prefix.length ? Buffer.concat([prefix,rest]) : rest);
        }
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
    chunk(path, offset, limit) {
        let fd;
        try {
            fd = $fs.openSync(path, $fs.constants.O_RDONLY | $fs.constants.O_NONBLOCK);
            const stat = $fs.fstatSync(fd);
            if (!stat.isFile() || offset > stat.size) return $strings(["", ""]);
            const bytes = Buffer.allocUnsafe(Math.min(limit, stat.size - offset));
            let n = 0;
            while (n < bytes.length) {
                const got = $fs.readSync(fd, bytes, n, bytes.length - n, offset + n);
                if (!got) return $strings(["", ""]);
                n += got;
            }
            // Leave an incomplete final scalar for the next window. Decode
            // strictly even at EOF so truncation cannot masquerade as EOF.
            if (offset + n < stat.size) {
                let i = n - 1;
                while (i > 0 && (bytes[i] & 192) === 128) --i;
                const width = bytes[i] >= 240 ? 4 : bytes[i] >= 224 ? 3 : bytes[i] >= 192 ? 2 : 1;
                if (i + width > n) n = i;
            }
            return $strings([$decode(bytes.subarray(0,n)), String(n)]);
        } catch { return $strings(["", ""]); }
        finally { if (fd !== undefined) $fs.closeSync(fd); }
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
    clock: monotonic => monotonic ? Number(process.hrtime.bigint() / 1000n) : Date.now(),
    iso: ms => new Date(ms).toISOString()
};

// The few Linux system calls that files, output and clocks need, with the same
// results. Any other call fails as an unknown one does.
const $calls = {
    0: (fd, b, n) => $fs.readSync(fd, b, 0, n, null),
    1: (fd, b, n) => $fs.writeSync(fd, b, 0, n),
    2: (path, flags, mode) => $fs.openSync($cText(path), $openFlags(flags), mode),
    3: fd => { $fs.closeSync(fd); return 0; },
    17: (fd, b, n, at) => $fs.readSync(fd, b, 0, n, at),
    18: (fd, b, n, at) => $fs.writeSync(fd, b, 0, n, at),
    82: (from, to) => { $fs.renameSync($cText(from), $cText(to)); return 0; },
    83: (path, mode) => { $fs.mkdirSync($cText(path), mode); return 0; },
    84: path => { $fs.rmdirSync($cText(path)); return 0; },
    87: path => { $fs.unlinkSync($cText(path)); return 0; }
};
function $openFlags(flags) {
    const names = [[64, "O_CREAT"], [128, "O_EXCL"], [512, "O_TRUNC"], [1024, "O_APPEND"]];
    let out = flags & 3;
    for (const [bit, name] of names) if (flags & bit) out |= $fs.constants[name];
    return out;
}
const $cText = b => b.subarray(0, b.indexOf(0));
function $call(number, args) {
    if (!$calls[number]) return -38;
    const given = args.map(x => {
        if (!$Handle.is(x)) return x;
        const b = $store(x);
        return Buffer.from(b.buffer, b.byteOffset, b.byteLength);
    });
    try { return $calls[number](...given); }
    catch (error) {
        if (error.errno === undefined) throw error;
        return error.errno;
    }
}

// Opaque handles carry no user-accessible mutable fields. The storage is a
// private field that only this runtime can read. Only a typed immutable copy
// crosses into array operations and adaptive algorithms. A handle that leaves
// a library must not lead to the storage accessor through its constructor.
class $Handle extends $Record {
    #storage;
    constructor(type, storage) {
        super();
        this.$type = type;
        this.#storage = storage;
        Object.freeze(this);
    }
    static storage(handle) { return handle.#storage; }
    static snapshot(handle, ty, drain) {
        const data = handle.#storage;
        if (!drain) return $snapshot(data, ty);
        // All aliases keep the handle. Only the old backing store leaves.
        handle.#storage = [];
        return $typed(data, ty);
    }
    static is(value) { return value !== null && typeof value === "object" && #storage in value; }
}
Object.defineProperty($Handle.prototype, "$writable", { value: Object.freeze({}) });
Object.defineProperty($Handle.prototype, "constructor", { value: Object });
const $handle = (type, storage) => new $Handle(type, storage);
const $store = handle => $Handle.storage(handle);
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
    strings: (b, drain) => $Handle.snapshot(b, "List:String", drain),
    newBytes(size) {
        try { return $handle("Bytes", new DataView(new ArrayBuffer(size))); }
        catch { am_fail("out of memory"); }
    },
    span(b, from, to) {
        const all = $store(b);
        if (from > to || to > all.byteLength) am_fail("no bytes from " + from + " to " + to + " in " + all.byteLength);
        return $handle("Bytes", new DataView(all.buffer, all.byteOffset + from, to - from));
    },
    copyBytes(b, at, from) {
        const to = $store(b), part = $store(from);
        if (at + part.byteLength > to.byteLength) am_fail("no room for " + part.byteLength + " bytes at " + at + " in " + to.byteLength);
        new Uint8Array(to.buffer, to.byteOffset + at, part.byteLength).set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength));
    },
    call: (number, args) => $call(number, args),
    newInts: () => $handle("IntBuffer", []),
    appendInt(b, v) { $store(b).push(v); },
    intAt: (b, i) => $word($store(b), i),
    setInt(b, i, v) { $setWord($store(b), i, v); },
    ints: (b, drain) => $Handle.snapshot(b, "List:Z", drain),
    // std.Arrays checks the width. Each row is its own immutable snapshot of
    // elements that were checked when the integer snapshot was made.
    chunks(values, width) {
        if (!(width > 0)) am_fail("expected an integer snapshot and a positive width");
        const xs = $snapshot(values, "List:Z");
        const rows = [];
        for (let i = 0; i < xs.length; i += width) {
            const row = [];
            for (let k = i; k < i + width && k < xs.length; k++) row.push(xs[k]);
            rows.push($typed(row, "List:Z"));
        }
        return $typed(rows, "List:List:Z");
    }
});
