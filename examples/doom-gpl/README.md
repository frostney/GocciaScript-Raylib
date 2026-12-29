# DOOM in GocciaScript

DOOM's level setup, monsters, physics, renderer, menus, saved games and music
synthesizer run as JavaScript and TypeScript inside GocciaScript. There is no
native DOOM engine and no WebAssembly. raylib, through this repository's
bindings, opens the window, reads the keyboard and mouse, shows one 320x200
picture per frame and plays the finished sound.

The engine is the pure-JavaScript LinuxDoom port
[`curioustorvald/tsvm-doom`](https://github.com/curioustorvald/tsvm-doom).
`UPSTREAM.json` pins its commit, `patches/` holds this example's changes to it,
and `src/` replaces its platform modules and its host.

## Play

You need:

- GocciaScript 0.23.0 on Linux. On macOS, a release after 0.23.0 that fixes
  [windows on macOS](../../README.md#windows-on-macos); 0.17.0 opens the window
  there but is [too slow to play](#speed)
- raylib 6.2 as a dynamic library, for example from `brew install raylib`
- Node.js, Git, Make, curl, shasum and unzip

From the repository root:

```sh
make -C examples/doom-gpl run-freedoom
```

The first run downloads the pinned engine source and
[Freedoom](https://freedoom.github.io/) 0.13.0, a free game made for this
engine, and checks both. To play a DOOM of your own instead:

```sh
make -C examples/doom-gpl run IWAD=/absolute/path/to/doom.wad
```

Any DOOM 1 IWAD works: the shareware one, the registered one, The Ultimate DOOM
and Freedoom Phase 1. DOOM II and Freedoom Phase 2 do not.

`GOCCIA_RUNNER=/path/to/GocciaRunner` selects another runner. The Makefile
accepts the requests in `goccia.json`, native calls and read access to the
bindings and the saved games, for that one run. Pass `GOCCIA_FLAGS=` to use
GocciaScript's trust store instead.

### Controls

| Key | Does |
|---|---|
| W, S, up, down | walk |
| A, D | step sideways |
| left, right, mouse | turn |
| Control, left button | fire |
| Space, E, right button | open doors, press switches |
| Shift | run |
| Alt | step sideways with left and right |
| 1 to 7, wheel | choose a weapon |
| Tab | map; F follows the player, + and - zoom |
| Escape | menu |
| Pause | pause |
| F2, F3 | save, load |
| F6, F9 | quick save, quick load |
| F1, F4, F7, F8, F10 | help, volume, end game, messages, quit |
| Alt and Enter, or F11 | full screen; macOS keeps F11 for showing the desktop |
| ` | frame rate |

The options menu sets the size of the picture, the speed of the mouse and the
volumes. The game waits in its menu when its window loses the focus.

### Options

| Setting | Does |
|---|---|
| `LEVEL=E1M3` | starts in a level instead of the title page |
| `SKILL=4` | difficulty from 1 to 5 for that level, 3 by default |
| `FULLSCREEN=1` | starts in full screen |
| `ASPECT=16:10` | shape of the picture; DOOM was made for 4:3, the default |
| `MUSIC=0`, `SOUND=0` | without music, without any sound |
| `MOUSE=0` | leaves the mouse alone |

```sh
make -C examples/doom-gpl run-freedoom LEVEL=E1M3 SKILL=4 FULLSCREEN=1
```

Saved games and settings are in `saves/`, one folder per IWAD. `doom.cfg` in it
also holds the keys, which you can change with a text editor.

## What is there

- all four episodes with their intermissions and endings, the demos of the
  title sequence, six saved games, the automap and the cheats
- sound effects with DOOM's distance and direction
- music in both formats, MUS and MIDI, played by a synthesizer modelled on the
  Sound Blaster's OPL3 chip with the IWAD's own instruments
- Freedoom's own level names, messages, par times and ending texts

Multiplayer and DOOM II are missing.

## Speed

The game has 35 tics a second, so a tic and its picture may take 28.6 ms.
Measured on 2026-12-29 over the first 600 tics of the recorded level, with sound
and music, as processor time per tic on an Apple M5 Max:

| GocciaScript | Upstream renderer | With `patches/0001` |
|---|---:|---:|
| 0.17.0 | 74 ms | 56 ms |
| 0.23.0 with a fix for [#3895](https://github.com/frostney/GocciaScript/issues/3895) | 9.6 ms | 7.3 ms |

Most of the difference is GocciaScript's own: 0.23.0's code runs the same script
almost eight times as fast as 0.17.0. All four runs draw the same pictures. The last row is
a build of 0.23.0's code with that fix, because the released 0.23.0 opens no
window on macOS.

When a machine cannot keep up, the game draws fewer pictures, down to one in
four tics, before it slows down.

## Tests

```sh
make -C examples/doom-gpl test-unit
make -C examples/doom-gpl test-play
```

`test-unit` covers the song formats, the synthesizer, the sound effects, the
palette, recordings and Freedoom's text patches. `test-play` runs the whole
example in a hidden window. One part presses keys through the menus, a saved
game and the options. The other plays Freedoom's first level from start to end
with recorded commands, `tests/play/e1m1.lmp`. The recording is an ordinary
DOOM demo, and Chocolate Doom 3.1.0 ends it with the same time, kills, items and
secrets.

## License boundary

Everything in this directory is GPL-2.0-only and is excluded from the npm
package. The rest of the repository stays MIT. [NOTICE.md](NOTICE.md) names the
sources.

No game data is committed or packaged. The checkout of the engine leaves out
the shareware IWAD and the music that its repository contains.
