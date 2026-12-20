"use strict";
// Generate a host-local Python package using the same scalar ABI as WebAssembly.
const fs = require("node:fs");
const path = require("node:path");

function build(program, target, temporary, invoke) {
    const lib = process.platform === "win32" ? "kernels.dll" :
        process.platform === "darwin" ? "kernels.dylib" : "kernels.so";
    const source = require("./native.cjs").lower(program, false, "python");
    const signatures = program.exports.map(id => {
        const f = program.functions.find(item => item.name === id);
        return [id, f.params.map(p => p.ty), f.ty];
    });
    const wrapper = `"""Compiled AMLang exports. This package is local to the target architecture."""
import ctypes as _ct
from pathlib import Path as _Path

_module = _ct.CDLL(str(_Path(__file__).resolve().with_name("${lib}")))
_max = 9007199254740991
_public = {}


def _argument(value, ty):
    if ty == "Bool":
        if type(value) is not bool:
            raise TypeError("expected a boolean")
        return int(value)
    if type(value) is not int:
        raise TypeError("expected an integer")
    if not (-_max <= value <= _max) or (ty == "N" and value < 0):
        raise ValueError("integer outside the declared range")
    return value


def _bind(name, params, ty):
    native = getattr(_module, "am_" + name)
    native.argtypes = [_ct.c_int64] * len(params)
    native.restype = _ct.c_int64

    def run(*args):
        if len(args) != len(params):
            raise TypeError(f"{name} expects {len(params)} arguments")
        result = native(*(_argument(x, t) for x, t in zip(args, params)))
        if result == -(1 << 63):
            raise ValueError(f"{name} failed an AMLang runtime check")
        return bool(result) if ty == "Bool" else result

    run.__name__ = name
    return run


for _name, _params, _ty in ${JSON.stringify(signatures)}:
    _public[_name] = _bind(_name, _params, _ty)

__all__ = list(_public)


def __getattr__(name):
    if name in _public:
        return _public[name]
    raise AttributeError(name)
`;
    temporary(temp => {
        const rs = path.join(temp, "kernels.rs");
        const built = path.join(temp, lib);
        fs.writeFileSync(rs, source);
        invoke("rustc", ["--edition=2024", "--crate-type=cdylib", "-C", "panic=unwind",
            "-C", "overflow-checks=yes", "-O", rs, "-o", built]);
        fs.mkdirSync(target);
        fs.copyFileSync(built, path.join(target, lib), fs.constants.COPYFILE_EXCL);
        fs.writeFileSync(path.join(target, "__init__.py"), wrapper, {flag:"wx"});
        console.log("Built " + target);
    });
}
module.exports = { build };
