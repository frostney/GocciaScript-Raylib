// SPDX-License-Identifier: GPL-2.0-only

// Walks through the game's menus with key presses: a new game from the title
// page, saving and loading, the pause, the map, the options and the way back
// to the title page.

import engine from "../../.cache/goccia-engine/registry.ts";
import {
  KEY_COMMA,
  KEY_DOWN,
  KEY_ENTER,
  KEY_ESCAPE,
  KEY_F1,
  KEY_HOME,
  KEY_LEFT,
  KEY_LEFT_ALT,
  KEY_PAUSE,
  KEY_RIGHT,
  KEY_TAB,
  KEY_UP,
  MakeDirectory,
  SaveFileText,
} from "../../../../bindings/raylib.ts";
import { createScript, finish } from "./driver.ts";

const { state } = engine.g_game;
const { GS } = engine.defs;
const menu = engine.m_menu;
const player = () => state.players[0];
const startX = -416 * 65536; // where Freedoom's E1M1 puts the player
let saved = { x: 0, y: 0, bullets: 0 };
const remember = (): boolean => {
  const { x, y, momx, momy } = player().mo;
  saved = { x, y, bullets: player().ammo[0] };
  return momx === 0 && momy === 0;
};

const altEnter = [KEY_ENTER, 4, KEY_LEFT_ALT];
// full screen would show the hidden window, so this only counts the switches
let switches = 0;
engine.i_video.I_ToggleFullscreen = (): void => {
  switches += 1;
};

const steps = [
  {
    name: "Alt and Enter ask for full screen and open no menu",
    keys: [altEnter],
    holds: () => switches === 1 && !menu.isMenuActive(),
  },
  {
    name: "a key on the title page opens the menu",
    keys: [KEY_ENTER],
    holds: () => menu.isMenuActive(),
  },
  {
    name: "New Game, first episode, third skill starts E1M1",
    keys: [KEY_ENTER, KEY_ENTER, KEY_ENTER],
    holds: () =>
      state.usergame && state.gamestate === GS.LEVEL && state.leveltime > 2 &&
      state.gameepisode === 1 && state.gamemap === 1 && state.gameskill === 2,
  },
  {
    name: "a key from the settings walks",
    keys: [[KEY_COMMA, 20]],
    holds: () => player().mo.x > startX,
  },
  { name: "and the player comes to rest", keys: [], holds: remember },
  {
    name: "and do so in a level, where Enter alone fires",
    keys: [altEnter],
    holds: () => switches === 2 && player().ammo[0] === saved.bullets,
  },
  {
    name: "Escape stops the game",
    keys: [KEY_ESCAPE],
    holds: () => state.menuactive,
  },
  {
    name: "and lets it go on",
    keys: [KEY_ESCAPE],
    holds: () => !state.menuactive,
  },
  {
    name: "F2 saves, under the level's name when none is typed",
    keys: [KEY_F1 + 1, KEY_ENTER, KEY_ENTER],
    holds: () => menu.getSaveSlotNames()[0] === "E1M1" && !state.menuactive,
  },
  {
    name: "and another walks back",
    keys: [[KEY_HOME, 20]],
    holds: () => player().mo.x < saved.x,
  },
  {
    name: "F3 loads the saved game",
    keys: [KEY_F1 + 2, KEY_ENTER],
    holds: () => player().mo.x === saved.x && player().mo.y === saved.y,
  },
  {
    name: "Tab shows the map",
    keys: [KEY_TAB],
    holds: () => state.automapactive,
  },
  {
    name: "and hides it",
    keys: [KEY_TAB],
    holds: () => !state.automapactive,
  },
  { name: "Pause pauses", keys: [KEY_PAUSE], holds: () => state.paused },
  { name: "and goes on", keys: [KEY_PAUSE], holds: () => !state.paused },
  {
    name: "the options set the mouse",
    keys: [KEY_ESCAPE, KEY_DOWN, KEY_ENTER, KEY_UP, KEY_UP, KEY_RIGHT],
    holds: () => menu.getMouseSensitivity() === 6,
  },
  {
    name: "and the volume of the sounds",
    keys: [KEY_DOWN, KEY_ENTER, KEY_LEFT],
    holds: () => menu.getSfxVolume() === 7,
  },
  {
    name: "Escape closes them",
    keys: [KEY_ESCAPE],
    holds: () => !state.menuactive,
  },
];

// The settings name keys of their own for walking. They replace those of an
// earlier run, which would change what the option steps expect.
const folder = decodeURIComponent(
  new URL("../../saves/test-menus/", import.meta.url).pathname,
);
const settings =
  "[keys]\naltforward = COMMA\naltback = home\nfire = enter\n";
MakeDirectory(folder);
SaveFileText(`${folder}doom.cfg`, settings);

globalThis.DOOM_EXAMPLE_OPTIONS = {
  hidden: true,
  fast: true,
  sound: false,
  shader: false, // the level test covers the shader
  game: "test-menus",
  drive: createScript(steps),
};
await import("../../run.ts");
finish();
