// SPDX-License-Identifier: GPL-2.0-only

// Keyboard and mouse. The engine wants two things: which keys are down in the
// tic it builds, by its own key numbers, and a queue of key events for menus,
// cheats and the automap. Movement follows the physical keys. Letters in
// events come from the typed character, so that names and cheats work on any
// keyboard layout.

import {
  DisableCursor,
  EnableCursor,
  GetCharPressed,
  GetKeyPressed,
  GetMouseDelta,
  GetMouseWheelMove,
  IsKeyDown,
  IsKeyPressedRepeat,
  IsMouseButtonDown,
  IsMouseButtonPressed,
  KEY_A,
  KEY_APOSTROPHE,
  KEY_BACKSLASH,
  KEY_BACKSPACE,
  KEY_COMMA,
  KEY_DELETE,
  KEY_DOWN,
  KEY_END,
  KEY_ENTER,
  KEY_EQUAL,
  KEY_ESCAPE,
  KEY_F1,
  KEY_F11,
  KEY_GRAVE,
  KEY_HOME,
  KEY_INSERT,
  KEY_KP_ENTER,
  KEY_LEFT,
  KEY_LEFT_ALT,
  KEY_LEFT_BRACKET,
  KEY_LEFT_CONTROL,
  KEY_LEFT_SHIFT,
  KEY_MINUS,
  KEY_PAGE_DOWN,
  KEY_PAGE_UP,
  KEY_PAUSE,
  KEY_PERIOD,
  KEY_RIGHT,
  KEY_RIGHT_ALT,
  KEY_RIGHT_BRACKET,
  KEY_RIGHT_CONTROL,
  KEY_RIGHT_SHIFT,
  KEY_SEMICOLON,
  KEY_SLASH,
  KEY_SPACE,
  KEY_TAB,
  KEY_UP,
  KEY_ZERO,
  MOUSE_BUTTON_LEFT,
  MOUSE_BUTTON_RIGHT,
} from "../../../bindings/raylib.ts";
import { DOOM_KEY, eventOfCharacter, keysOfCharacters } from "./keys.ts";

// raylib key -> the engine's key numbers; every key that m_config.ts has a
// name for is here, because the settings file can give it any action
const engineKeys = new Map([
  [KEY_UP, [19]],
  [KEY_DOWN, [20]],
  [KEY_LEFT, [21]],
  [KEY_RIGHT, [22]],
  // the right-hand modifiers also do what the left-hand ones are bound to
  [KEY_LEFT_CONTROL, [129]],
  [KEY_RIGHT_CONTROL, [129, 130]],
  [KEY_LEFT_SHIFT, [59]],
  [KEY_RIGHT_SHIFT, [59, 60]],
  [KEY_LEFT_ALT, [57]],
  [KEY_RIGHT_ALT, [57, 58]],
  [KEY_SPACE, [62]],
  [KEY_TAB, [61]],
  [KEY_ENTER, [66]],
  [KEY_KP_ENTER, [66]],
  [KEY_BACKSPACE, [67]],
  [KEY_DELETE, [67]], // the settings call it by the same number
  [KEY_ESCAPE, [111]],
  [KEY_COMMA, [55]],
  [KEY_PERIOD, [56]],
  [KEY_GRAVE, [68]],
  [KEY_MINUS, [69]],
  [KEY_EQUAL, [70]],
  [KEY_LEFT_BRACKET, [71]],
  [KEY_RIGHT_BRACKET, [72]],
  [KEY_BACKSLASH, [73]],
  [KEY_SEMICOLON, [74]],
  [KEY_APOSTROPHE, [75]],
  [KEY_SLASH, [76]],
  [KEY_HOME, [3]],
  [KEY_PAGE_UP, [92]],
  [KEY_PAGE_DOWN, [93]],
  [KEY_END, [123]],
  [KEY_INSERT, [124]],
]);
for (let letter = 0; letter < 26; letter += 1) {
  engineKeys.set(KEY_A + letter, [29 + letter]);
}
for (let digit = 0; digit < 10; digit += 1) {
  engineKeys.set(KEY_ZERO + digit, [7 + digit]);
}

// raylib key -> DOOM's event number, for the keys that type nothing
const eventKeys = new Map([
  [KEY_UP, DOOM_KEY.up],
  [KEY_DOWN, DOOM_KEY.down],
  [KEY_LEFT, DOOM_KEY.left],
  [KEY_RIGHT, DOOM_KEY.right],
  [KEY_ENTER, DOOM_KEY.enter],
  [KEY_KP_ENTER, DOOM_KEY.enter],
  [KEY_ESCAPE, DOOM_KEY.escape],
  [KEY_BACKSPACE, DOOM_KEY.backspace],
  [KEY_TAB, DOOM_KEY.tab],
  [KEY_SPACE, DOOM_KEY.space],
  [KEY_PAUSE, DOOM_KEY.pause],
  [KEY_GRAVE, DOOM_KEY.showRate],
  [KEY_LEFT_CONTROL, DOOM_KEY.control],
  [KEY_RIGHT_CONTROL, DOOM_KEY.control],
  [KEY_LEFT_SHIFT, DOOM_KEY.shift],
  [KEY_RIGHT_SHIFT, DOOM_KEY.shift],
  [KEY_LEFT_ALT, DOOM_KEY.alt],
  [KEY_RIGHT_ALT, DOOM_KEY.alt],
]);
for (let index = 0; index < 12; index += 1) {
  eventKeys.set(KEY_F1 + index, DOOM_KEY.f1 + index);
}
eventKeys.set(KEY_F11, DOOM_KEY.fullScreen);
const repeatingKeys = [
  KEY_UP,
  KEY_DOWN,
  KEY_LEFT,
  KEY_RIGHT,
  KEY_BACKSPACE,
];

// Alt and Enter do what F11 does, which macOS keeps for itself
const eventOfPress = (key: number) => {
  const enter = key === KEY_ENTER || key === KEY_KP_ENTER;
  return enter && (IsKeyDown(KEY_LEFT_ALT) || IsKeyDown(KEY_RIGHT_ALT))
    ? DOOM_KEY.fullScreen
    : eventKeys.get(key);
};

let game = null;
let definitions = null;

const queue = [];
const held = new Set();
// keys that went down since the last tic, so that a tap shorter than one still
// counts
const tapped = new Set();
const typedBy = new Map(); // held key -> the character event it caused

let captured = false;
let skipMotion = 0;
let turn = 0;
let wheel = 0;
let fireTapped = false;
let useTapped = false;
let buttonsArmed = false;

const send = (type, data1: number): void => {
  queue.push({ type, data1 });
};

const I_SetMouseCapture = (capture: boolean): void => {
  if (capture === captured) return;
  captured = capture;
  if (capture) DisableCursor();
  else EnableCursor();
  // the cursor jumps when it is caught, and the click that brought the player
  // back is no shot
  skipMotion = 2;
  buttonsArmed = false;
  turn = 0;
  wheel = 0;
  fireTapped = false;
  useTapped = false;
};

const collectMouse = (inMenu: boolean): void => {
  const { keydown } = definitions.Ev;
  const scrolled = GetMouseWheelMove();
  if (!captured) {
    if (inMenu && scrolled !== 0) {
      send(keydown, scrolled > 0 ? DOOM_KEY.up : DOOM_KEY.down);
    }
    if (IsMouseButtonPressed(MOUSE_BUTTON_LEFT)) send(keydown, DOOM_KEY.enter);
    if (inMenu && IsMouseButtonPressed(MOUSE_BUTTON_RIGHT)) {
      send(keydown, DOOM_KEY.backspace);
    }
    return;
  }
  wheel += scrolled;
  if (skipMotion > 0) skipMotion -= 1;
  else turn += GetMouseDelta().x;
  if (buttonsArmed) {
    if (IsMouseButtonPressed(MOUSE_BUTTON_LEFT)) fireTapped = true;
    if (IsMouseButtonPressed(MOUSE_BUTTON_RIGHT)) useTapped = true;
  } else {
    buttonsArmed = !IsMouseButtonDown(MOUSE_BUTTON_LEFT) &&
      !IsMouseButtonDown(MOUSE_BUTTON_RIGHT);
  }
};

/** Reads what raylib saw; call it after each time raylib polls. */
const I_CollectInput = (inMenu: boolean): void => {
  const { keydown, keyup } = definitions.Ev;
  for (const key of held) {
    if (IsKeyDown(key)) continue;
    held.delete(key);
    const event = eventKeys.get(key) ?? typedBy.get(key);
    typedBy.delete(key);
    if (event !== undefined) send(keyup, event);
  }

  const pressed = [];
  for (let key = GetKeyPressed(); key !== 0; key = GetKeyPressed()) {
    pressed.push(key);
    held.add(key);
    tapped.add(key);
    const event = eventOfPress(key);
    if (event !== undefined) send(keydown, event);
  }
  const characters = [];
  for (
    let character = GetCharPressed();
    character !== 0;
    character = GetCharPressed()
  ) characters.push(character);
  const sources = keysOfCharacters(pressed, characters.length);
  for (const [index, character] of characters.entries()) {
    const event = eventOfCharacter(character);
    const key = sources[index];
    // a held letter repeats while a name is typed, but is one press in play
    if (event === 0 || (key === 0 && !inMenu)) continue;
    send(keydown, event);
    if (key !== 0) typedBy.set(key, event);
  }
  if (inMenu) {
    for (const key of repeatingKeys) {
      if (IsKeyPressedRepeat(key)) send(keydown, eventKeys.get(key));
    }
  }
  collectMouse(inMenu);
};

const I_NextEvent = () => queue.shift() ?? null;

/** Fills the engine's key table and returns the mouse's part of one tic. */
const I_SampleTic = () => {
  const table = game.gamekeydown;
  table.fill(0);
  for (const keys of [held, tapped]) {
    for (const key of keys) {
      for (const code of engineKeys.get(key) ?? []) table[code] = 1;
    }
  }
  tapped.clear();

  const down = captured && buttonsArmed;
  const sample = {
    turn,
    wheel: Math.sign(wheel),
    fire: fireTapped || (down && IsMouseButtonDown(MOUSE_BUTTON_LEFT)),
    use: useTapped || (down && IsMouseButtonDown(MOUSE_BUTTON_RIGHT)),
  };
  turn = 0;
  wheel = 0;
  fireTapped = false;
  useTapped = false;
  return sample;
};

export default {
  I_CollectInput,
  I_NextEvent,
  I_SampleTic,
  I_SetMouseCapture,
  init: (modules): void => {
    game = modules.g_game;
    definitions = modules.defs;
  },
};
