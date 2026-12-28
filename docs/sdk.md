# AMLang preview for Linux x86-64

The extracted SDK includes the compiler, runtime, standard library, examples and tests. You can compile, run and rebuild AMLang without installing Node, Rust or a C++ compiler. Keep `am`, `amc`, `runtime.elf`, `runtime.map` and `std/` together. Use a Linux x86-64 machine with /proc mounted and an executable temporary directory. Run only trusted programs.

Run `./am --version` to see the version embedded in this driver. `VERSION` contains the same string and `REVISION` identifies the source commit. Keep the packaged standard library and runtime together. Use `./am test examples/frames.am` to check buffer transfers, slices and event payloads.

## Play Lantern Run

From the extracted folder, run the following command.

```sh
./am run examples/arena/lantern.am
```

Move @ with WASD, light all three stars and reach the right gate within 40 turns. X marks a patrol and + shows which tiles will be dangerous after your next move. Crossing paths is safe if you land on different tiles. Use a period to wait, U to rewind, R to restart and Q to quit. Press Enter after one move or a sequence. Paste a replay into a new game to repeat it.

## Build a program

```sh
./am check examples/arena/simulate.am --strict
./am build examples/arena/simulate.am simulation
./simulation
./am loops examples/town/Town.am
./am run examples/hello.am Jason
```

`am loops` shows which loops run as native integer loops and the first reason each other loop stays on the checked path. The default simulation advances 4,096 bodies for 144 ticks and prints checksum 3224072085804. Pass body and tick counts as arguments to change the workload. The compiled executable can run by itself on a compatible host. Builds require a new output path.

## Replay collisions

```sh
./am run examples/arena/collide.am
./am run examples/arena/collide.am 8 3 trace
./am run examples/arena/collide.am 128 frames 16666 1 33333 50000
```

The default run prints `128 bodies, 120 ticks, 1159 exchanges, 0 dropped ticks`. The first two arguments select 1–4,096 bodies and 1–10,000 ticks. With `trace`, each tick prints five JSON lines containing x, y, horizontal speed, vertical speed and the number of exchanges. The last line is a human-readable summary.

Each tick moves all bodies and reflects them at the walls. `Spatial.nearbyFlat` finds centers up to eight units apart. Pairs are processed in ascending index order. Equal masses swap the velocity component along the axis with the larger gap if they are closing on that axis. Ties choose x. Coincident centers do nothing. This preserves the sum of squared speeds. It models discrete contacts and can miss crossings between ticks. Overlapping bodies are never moved apart by the contact rule.

To see where a tick spends its time, run `./am run examples/arena/profile.am 1024 crowded 120 20`. It plays the same tick in a 128 × 96 arena, or a 1,024 × 768 arena with `sparse`, discards 20 warmup ticks and prints JSON lines: the scene, the microseconds spent in wall motion, the checked query and contact resolution for each timed tick, the pair and exchange counts of every tick and the final state. [The benchmark](../benchmarks/README.md#collision-tick) replays that output independently.

In `frames` mode, give one or more elapsed intervals in microseconds, each between zero and one hour. The scheduler accumulates time at 60 Hz using integer arithmetic. After a stall it runs up to four ticks, counts excess whole ticks as dropped and keeps the fractional remainder. A one-second frame on an empty clock runs four ticks and drops 56. These rules make a replay independent of how fast the host executes it.

## Verify the SDK

```sh
sha256sum -c SHA256SUMS
./am test tests/standard.am
./am test tests/buffer-loops.am
./am test examples/arena/lantern.am
./am test examples/arena/collide.am
./am rebuild compiler/compiler.am next-amc
cmp amc next-amc
```

`REVISION` identifies the checkout used for the build. The checksums detect changes to the downloaded files. The [main branch](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/main) includes the language guide and full test suite. See `std/README.md` for the available APIs. This experimental build has no graphics backend or ownership checker.
