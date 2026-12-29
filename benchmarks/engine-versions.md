# Bunnymark on newer GocciaScript releases

Measured on 2026-12-29 while moving the pin from GocciaScript 0.14.0 to
0.23.0.

- Apple M5 Max, macOS 27.0, raylib 6.2 from Homebrew
- `tests/fixtures/bunnymark-benchmark.ts`: 10,000 fixed-seed sprites, instanced
  drawing, uncapped, 25 frames after startup
- three rounds, each running the versions one after the other
- 0.14.0 with `--mode=bytecode`, which 0.15.0 made the only mode

| GocciaScript | 25-frame times | Mean | FPS from the mean |
|---|---|---:|---:|
| 0.14.0 | 827, 863, 769 ms | 820 ms | 30.5 |
| 0.17.0 | 550, 348, 404 ms | 434 ms | 57.6 |
| 0.23.0 with a fix for [#3895](https://github.com/frostney/GocciaScript/issues/3895) | 339, 302, 345 ms | 329 ms | 76.1 |

The released 0.23.0 cannot open a window on macOS, so the last row is a build
of 0.23.0's code with that fix, not a release.

The machine was busy with other work during the runs. Compare the versions with
each other here, not with the absolute numbers in
[the earlier comparison](import-binding-aliases.md#across-machines), where
0.14.0 reached 62.0 FPS on the same chip.
