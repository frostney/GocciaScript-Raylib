// SPDX-License-Identifier: GPL-2.0-only

import engine from "./.cache/goccia-engine/registry.ts";
import iwad from "./.cache/iwad.wad" with { type: "bytes" };
import {
  GetTime,
  IsWindowFocused,
  PollInputEvents,
  WaitTime,
  WindowShouldClose,
} from "../../bindings/raylib.ts";
import { createGame } from "./src/game.ts";
import { openStorage } from "./src/storage.ts";

const secondsPerTic = 1 / 35;
const mostTicsPerFrame = 4;
// raylib misses a mouse button that goes down and up between two polls, as a
// tap on a trackpad does
const secondsPerPoll = 0.005;

// The Makefile writes its settings to a file, because a script cannot read the
// command line. A script that imports this one sets them itself.
const options = globalThis.DOOM_EXAMPLE_OPTIONS ??
  (await import("./.cache/options.json", { with: { type: "json" } })).default;

// Only for tests: a hidden window never has the focus, "fast" does not wait
// for the clock, and "drive" runs after each time raylib polls, where it can
// press keys and end the game by returning false.
const hasFocus = (): boolean => options.hidden === true || IsWindowFocused();
let stopped = false;
const collect = (): void => {
  if (options.drive?.() === false) stopped = true;
  game.collect();
};

const storage = await openStorage(options.game ?? "doom");
const game = createGame(engine, iwad, storage, options);

try {
  let nextTic = GetTime();
  const now = options.fast === true ? (): number => nextTic : GetTime;
  const limit = options.fast === true ? 1 : mostTicsPerFrame;
  while (!stopped && !WindowShouldClose() && !game.isFinished()) {
    let due = 0;
    while (now() >= nextTic && due < limit) {
      game.tic();
      nextTic += secondsPerTic;
      due += 1;
    }
    // after a long stall, such as a level load, go on from here
    if (now() > nextTic) nextTic = now();
    if (due > 0) {
      game.setFocus(hasFocus());
      game.draw();
      game.updateSound();
    }
    // drawing polls the input, and so does the wait for the next tic
    collect();
    do {
      const spare = nextTic - now();
      if (spare > 0) WaitTime(Math.min(spare, secondsPerPoll));
      PollInputEvents();
      collect();
    } while (!stopped && now() < nextTic);
  }
} finally {
  game.shutdown();
}
