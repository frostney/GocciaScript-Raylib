// SPDX-License-Identifier: GPL-2.0-only

// Plays Freedoom's first level from start to end with recorded commands and
// checks the result. e1m1.lmp is an ordinary DOOM demo: Chocolate Doom 3.1.0
// ends the level with the same kills, items, secrets and time, so any
// difference here is a fault of this port or of the engine running it.

import engine from "../../.cache/goccia-engine/registry.ts";
import replay from "./e1m1.lmp" with { type: "bytes" };
import { FileExists, FileRemove } from "../../../../bindings/raylib.ts";
import { check, finish } from "./driver.ts";

const { state } = engine.g_game;
const { GS } = engine.defs;
const { screens } = engine.v_video;
const ticsPerSecond = 35;
const pictureTic = 420;

const picture = decodeURIComponent(
  new URL("../../.cache/test-level.png", import.meta.url).pathname,
);
if (FileExists(picture)) FileRemove(picture);

const player = () => state.players[0];
let result = null;
let saved = false;
const coloursInPlay = new Set();
const observe = (): void => {
  if (result !== null) return;
  if (state.gamestate === GS.INTERMISSION) {
    const { killcount, itemcount, secretcount, health } = player();
    result = {
      kills: `${killcount} of ${state.totalkills}`,
      items: `${itemcount} of ${state.totalitems}`,
      secrets: `${secretcount} of ${state.totalsecret}`,
      health,
      seconds: Math.floor(state.leveltime / ticsPerSecond),
    };
  } else if (state.leveltime === pictureTic && coloursInPlay.size === 0) {
    for (const colour of screens[0]) coloursInPlay.add(colour);
    engine.i_video.I_SaveScreenshot(picture);
    saved = FileExists(picture);
  }
};

globalThis.DOOM_EXAMPLE_OPTIONS = {
  hidden: true,
  fast: true,
  game: "test-level",
  replay,
  drive: observe,
};
await import("../../run.ts");

check(coloursInPlay.size > 40, "the level is drawn");
check(saved, "and saved as .cache/test-level.png");
check(result !== null, "the player reaches the exit");
check(result?.kills === "15 of 17", `kills: ${result?.kills}`);
check(result?.items === "6 of 53", `items: ${result?.items}`);
check(result?.secrets === "0 of 4", `secrets: ${result?.secrets}`);
check(result?.seconds === 78, `seconds: ${result?.seconds}`);
check(
  state.gamestate === GS.LEVEL && state.gamemap === 2 &&
    player().health === result?.health,
  `the next level starts with the health left: ${player().health}`,
);
finish();
