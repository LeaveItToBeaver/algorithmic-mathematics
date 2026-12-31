# The road to a game engine

This is the full list of what AMLang needs before someone can build a game engine in it, and before it can stand on nothing but itself. [HANDOFF.md](../HANDOFF.md) says what is being worked on now. This page says what is left.

## The rule

**Everything above the Linux kernel is written in AMLang.** That covers the compiler, the linker, the runtime, the window system client, the rasterizer, the image, font and sound decoders, the mixer, the physics and the engine. There is no C or C++ in the finished stack, no SDL, no GLFW, no Mesa, no stb. If something is missing, we build it or we wait.

Two boundaries remain, because they belong to other people's machines:

- **The kernel.** Programs talk to it with system calls. Windows, sound and the GPU are reached through sockets and device files.
- **The CPU and GPU.** We emit their machine code ourselves.

Rust, Node and C++ are still used to build and check the compiler today. Section 4 removes them.

## How to read the lists

| Mark | Meaning |
| --- | --- |
| ✅ | Works on Node and Linux and has tests |
| 🟡 | Works in part. The note says what is missing |
| ⬜ | Does not exist |

An item is done when a real program in this repository uses it, a test covers its failures and the two backends agree. A feature that only makes sense on Linux, such as a system call, says so.

## Milestones

| Version | You can | Needs |
| --- | --- | --- |
| **0.4 The language feels complete** | Write a game's logic without working around the language | Section 1, typed mutable data from section 2, the math library |
| **0.5 A window of our own** | Play Lantern Run in a window at 60 fps, drawn in software | Bytes, system calls, X11, a rasterizer, keyboard and mouse |
| **0.6 Pictures and sound** | Load a PNG, draw text in a font, play a WAV | Section 6 formats, the sound device, sprites and tile maps |
| **0.7 No C++** | Build an SDK with no other compiler on the machine | Section 4: runtime, linker and stage 0 in AMLang |
| **0.8 A 2D engine** | Make a small 2D game from the engine alone | Section 8 for two dimensions, threads, Wayland, gamepads |
| **0.9 Three dimensions in software** | Walk around a textured, lit scene | 3D math, software 3D, models, animation |
| **1.0 Our own GPU path** | Draw that scene on a GPU with our driver code | Section 7 GPU: kernel graphics interface, shader language, shader compiler |

The GPU is last because it is the largest single piece. It means speaking to the kernel's graphics driver directly and compiling shaders to the GPU's own instructions, one GPU family at a time. Everything before it runs without a GPU.

## 1. Language core

| Item | State | Done when |
| --- | --- | --- |
| `if`, `while`, `for` over a list or string, `return` | ✅ | |
| `break` and `continue` | ✅ | Both work in every loop and in native loops |
| Counting loops, `for (let i = 0; i < n; i += 1)` | ✅ | `continue` runs the step. The loop compiles natively |
| Bare blocks | ✅ | `{ ... }` opens a scope |
| Conditional expression, `a ? b : c` | ✅ | Typed on both sides, evaluates one |
| Bitwise `&`, `\|`, `xor`, `~`, `<<`, `>>` | ✅ | Exact on every safe integer, checked for overflow, native. `^` stays a power |
| Hexadecimal, binary, `1_000_000` and `1e-3` literals | ✅ | |
| Constants outside functions | ✅ | `const WIDTH = 640;` at the top of a file, exported like a function |
| Modules in folders, `import game.world.Map` | ✅ | |
| Enums, with and without data | ✅ | `enum Shape { Circle(r: number), Empty }`. A plain enum costs no more than an integer |
| `match` over enums and scalars, checked for missing cases | ✅ | A statement and an expression |
| Function values and lambdas | ✅ | Pass, store and call functions. `(x) => x * 2` infers its types |
| Algorithms as values | ✅ | [A program can list its methods, run one alone and survive its failure](adaptive.md#judge-methods-inside-a-program) |
| Runtime rules and method versions | ✅ | [Build, inspect, bound and replay integer rules](adaptive.md#build-a-rule-at-run-time) |
| Generic functions, records and enums | ✅ | `function first<T>(xs: Array<T>): T`. No cost at run time |
| Optional values | ✅ | An `Option` that `match` must open. No null |
| `Result<T, E>` | ✅ | Any concrete payload |
| Default and named arguments | ✅ | `spawn("bat", count: 3)` |
| Text with values in it, `` `score ${n}` `` | ✅ | |
| Destructuring, `const Point(x, y) = p` and `const (x, y) = pair` | ✅ | |
| Tuples, `(int, string)` | ✅ | Values that cost nothing over their items |
| Methods, `p.length()` | ✅ | A call syntax for ordinary functions. No inheritance |
| Operators on user types | ✅ | `a + b` for vectors, resolved at compile time |
| Interfaces or traits | ⬜ | Only if generics alone turn out not to be enough |
| `defer` or scoped cleanup | ⬜ | Files, mappings and sockets close on every path |
| Compile-time evaluation | ⬜ | Tables computed by AMLang while compiling |
| Files with bytes in them, `embed` | ⬜ | A game ships as one executable |
| Stack traces and line numbers in failures | ⬜ | A failed check names its file, line and callers |

## 2. Types and data

| Item | State | Done when |
| --- | --- | --- |
| Checked 53-bit `int` and `uint`, `number`, `boolean`, `string` | ✅ | |
| Immutable `Array<T>` of scalars | ✅ | |
| Immutable `Array<T>` of structs, tuples, enums and data records | ✅ | |
| Mutable `IntBuffer` | ✅ | |
| Mutable typed list, `List<T>` | ✅ | Read, write, append, remove. Holds numbers, records, enums and functions |
| Packed lists of `number` and `boolean` | ✅ | Native loops read and write them without boxing |
| Structs, stored inline in lists and records | ✅ | 10,000 moving bodies update in well under a millisecond. They take 0.1 ms |
| Raw memory, `Bytes` | ✅ | Reads and writes of 8 to 64 bits and floats, bounds checked, native |
| Slices that share storage | 🟡 | `Bytes.span` and `std.Slices` over arrays. None over a `List` |
| Fixed-width numbers: `i8` to `u32`, `f32` | ✅ | Checked, and native in loops |
| Wrapping arithmetic | 🟡 | `std.Bits` for 32 bits, as calls |
| `HashMap<K, V>` and `HashSet<T>` for any key | ✅ | The same order in every run |
| Queue, stack, heap, grid, handles with generations | ✅ | In `std`, generic |
| Strings as UTF-8 bytes with fast scanning | 🟡 | UTF-16 text, no byte access |
| 64-bit integers | 🟡 | `i64` and `u64` are exact and checked, but boxed in every loop |

## 3. Speed and memory

| Item | State | Done when |
| --- | --- | --- |
| Native integer, number and string loops | ✅ | |
| Native access to records in lists | 🟡 | Structs only |
| Native code for whole programs, not only eligible loops | ⬜ | The boxed value stack is gone from typed code |
| Register allocation across a function | 🟡 | Per loop, no spilling policy |
| Common subexpressions, invariant code motion, inlining across modules | 🟡 | Small functions only |
| Bounds-check removal where the range is proven | ⬜ | Checked by the same tests as the checked version |
| SIMD: 4 and 8 lanes of `f32`, `i32`, `u8` | ⬜ | A type, not a compiler guess. SSE2 baseline, AVX2 when present |
| Arenas and per-frame allocation | ⬜ | A frame that allocates nothing from the general heap |
| Our own allocator | ⬜ | Written in AMLang on `mmap` |
| Ownership or borrowing | ⬜ | Large values move without reference counts. Races are compile errors |
| Threads, atomics, a job system | ⬜ | Physics and drawing use every core. Results stay deterministic |
| Native programs above 1 MiB | ✅ | [Linux sizes the final executable segment to fit](native.md). Relative references still have signed 32-bit range |

## 4. Standing on nothing else

| Item | State | Done when |
| --- | --- | --- |
| Compiler written in AMLang | ✅ | |
| x86-64 code generation in AMLang | ✅ | |
| System calls from AMLang | 🟡 | One primitive, `sys.call`, under `std.System` and `std.Fs`. Processes, folders and the clock still use C++ |
| Runtime in AMLang: strings, lists, maps, numbers to text, reference counts | ⬜ | `runtime/linux/*.hpp` is deleted |
| Linker and `am` command in AMLang | ⬜ | `link.hpp` and `driver.cpp` are deleted. Writes ELF directly |
| Stage 0 in AMLang | ⬜ | A committed native compiler builds the next one. The Rust seed is deleted |
| Build, test and benchmark tooling in AMLang | ⬜ | Node is a checking oracle and an output target, not a dependency |
| Reproducible builds from a documented trust root | 🟡 | Three-stage convergence today |

## 5. Platform layer

| Item | State | Done when |
| --- | --- | --- |
| Files, folders, processes, clock, environment | ✅ | |
| Memory mapping, sockets, polling, pipes, signals, timers | 🟡 | Unix sockets and polling. On system calls, in `std` |
| X11 window over its socket | ⬜ | Open, resize, close, title, present a frame |
| Shared-memory frames | ⬜ | Presenting a 1920×1080 frame copies it once |
| Wayland window | ⬜ | Native on a Wayland desktop, with decorations of our own |
| Direct display without a window system | ⬜ | Full screen through the kernel's mode setting |
| Keyboard, mouse, text input, clipboard, cursor | ⬜ | Key down, key up, layout, focus loss |
| Gamepads and rumble | ⬜ | Through `/dev/input` |
| Sound output and capture | ⬜ | Low latency through the kernel's sound device |
| Frame pacing | 🟡 | A 60 Hz scheduler exists. Needs vertical sync and a late-frame policy |
| TCP, UDP, HTTP without curl, TLS | ⬜ | Needs our own cryptography |
| ARM64, Windows, macOS, browser canvas | ⬜ | Each is a backend and a platform layer |

## 6. File formats, all decoded in AMLang

| Item | State |
| --- | --- |
| JSON, CSV | ✅ |
| DEFLATE, zlib, gzip, CRC-32, Adler-32 | ⬜ |
| PNG read and write, BMP, TGA, QOI | ⬜ |
| JPEG | ⬜ |
| TrueType fonts: outlines, spacing, hinting optional | ⬜ |
| WAV, QOA, Ogg Vorbis, FLAC | ⬜ |
| OBJ, glTF, our own packed model format | ⬜ |
| Tiled maps, our own scene and save formats | ⬜ |
| An asset pack with an index and compression | ⬜ |

## 7. Drawing

**Software, two dimensions**

- ⬜ Frame buffer in 32-bit color, clear, clipping
- ⬜ Pixels, lines, rectangles, circles, triangles and polygons
- ⬜ Alpha blending, premultiplied color, sRGB
- ⬜ Sprites with source rectangles, flips, scale and rotation
- ⬜ Text: a built-in bitmap font, then TrueType with a glyph atlas
- ⬜ Anti-aliased paths, strokes, gradients
- ⬜ Tile maps, layers, parallax, cameras
- ⬜ Dirty rectangles and multi-threaded tiles

**Software, three dimensions**

- ⬜ Triangle rasterizer with a depth buffer, perspective-correct textures
- ⬜ Clipping, culling, mipmaps, filtering
- ⬜ Lighting, normal maps, shadows, fog
- ⬜ Skinned meshes

**GPU**

- ⬜ Open the kernel's graphics device, allocate buffers, submit commands, wait on fences
- ⬜ Command streams for one GPU family, then a second
- ⬜ A shader language that is a subset of AMLang
- ⬜ A shader compiler from the same typed IR to GPU instructions
- ⬜ Pipelines, textures, render targets, compute
- ⬜ A renderer interface that the software and GPU paths both satisfy, so each checks the other

## 8. The engine

- ✅ Elementary functions with the same bits on every backend, 32-bit hashes
- ✅ Vectors, matrices, quaternions, rectangles
- ⬜ Transforms with parents, rays, curves, easing, noise
- 🟡 Seeded random numbers. Needs distributions and independent streams
- 🟡 Fixed-step loop and scheduler. Needs interpolation and the window
- 🟡 Broad-phase collision for equal circles. Needs shapes, layers and queries
- ⬜ Rigid bodies: contacts, friction, stacking, joints, sleeping, continuous collision
- ⬜ Three-dimensional physics
- ⬜ Entities and components with fast iteration, prefabs, scenes, events
- ⬜ Input actions with rebinding
- ⬜ Sprite and skeletal animation, blending, state machines, tweens
- ⬜ Particles
- ⬜ Mixer: channels, volume, pan, pitch, streaming, buses, effects, positional sound
- ⬜ User interface: layout, text entry, focus, themes, immediate-mode debug tools
- ⬜ Pathfinding, steering, behavior trees
- ⬜ Save games with versions, settings
- ⬜ Asset loading in the background, hot reload
- 🟡 Deterministic replay. Works in the arena examples. Needs to be an engine feature
- ⬜ Networking: snapshots, prediction, rollback
- ⬜ Localization
- ⬜ An editor, written with the engine's own interface

## 9. Working in the language

| Item | State | Done when |
| --- | --- | --- |
| Tests, differential checks, fuzzing, benchmarks | ✅ | |
| Checked error messages with a location | 🟡 | Compile errors only. Report more than one at a time |
| Formatter | ⬜ | One style, no options |
| Language server and editor highlighting | ⬜ | Go to definition, hover, rename, completion |
| Debugger | ⬜ | Line tables and variables that `gdb` understands |
| Profiler | ⬜ | Function names in `perf`, a frame timeline |
| Incremental builds | ⬜ | Only changed modules are checked again |
| Packages and versions | ⬜ | |
| Generated library reference | ⬜ | From comments in `std` |
| A tutorial that ends in a small game | ⬜ | |

## Order of work

Each step makes the next one possible.

1. ✅ Control flow, operators, literals and constants
2. ✅ The math library, so sine and cosine give the same bits everywhere
3. ✅ Enums and `match`, then function values, then generics
4. ✅ `List<T>` with packed numbers and records, native
5. ✅ `Bytes` and system calls
6. X11, a rasterizer, input, and Lantern Run in a window
7. Images, fonts and sound
8. The runtime, linker and stage 0
9. The rest of the engine list, driven by an actual game

When an item is finished, change its mark here and record the evidence in the handoff.
