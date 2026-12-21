# AMLang preview for Linux x86-64

The extracted SDK includes the compiler, runtime, standard library, examples and tests. You can compile, run and rebuild AMLang without installing Node, Rust or a C++ compiler. Keep `am`, `amc`, `runtime.elf`, `runtime.map` and `std/` together. Use a Linux x86-64 machine with /proc mounted and an executable temporary directory. Run only trusted programs.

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

## Verify the SDK

```sh
sha256sum -c SHA256SUMS
./am test tests/standard.am
./am test tests/buffer-loops.am
./am test examples/arena/lantern.am
./am rebuild compiler/compiler.am next-amc
cmp amc next-amc
```

`REVISION` identifies the checkout used for the build. The checksums detect changes to the downloaded files. The [compiler branch](https://github.com/LeaveItToBeaver/algorithmic-mathematics/tree/feature/self-hosted-compiler) includes the language guide and full test suite. See `std/README.md` for the available APIs. This experimental build has no graphics backend or ownership checker.
