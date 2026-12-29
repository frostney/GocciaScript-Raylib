// SPDX-License-Identifier: GPL-2.0-only

/** The key numbers in DOOM's events (doomdef.h). Letters are their ASCII. */
export const DOOM_KEY = {
  right: 0xae,
  left: 0xac,
  up: 0xad,
  down: 0xaf,
  escape: 27,
  enter: 13,
  tab: 9,
  space: 32,
  backspace: 127,
  pause: 0xff,
  control: 0x80 + 0x1d,
  shift: 0x80 + 0x36,
  alt: 0x80 + 0x38,
  f1: 0x80 + 0x3b, // F2 to F12 follow
  // not DOOM's but the host's: the frame rate and full screen
  showRate: 0x100,
  fullScreen: 0x101,
};

const lastPrintingKey = 162; // raylib numbers printing keys as GLFW does
const firstPadKey = 320;
const lastPadKey = 336;
const padEnterKey = 335;

const isPrinting = (key: number): boolean =>
  key <= lastPrintingKey ||
  (key >= firstPadKey && key <= lastPadKey && key !== padEnterKey);

/**
 * Finds the key behind each of the characters that arrived together with some
 * pressed keys, or 0 for one that a key held since earlier repeats. raylib
 * lists both in the order of the presses but does not say what belongs
 * together.
 */
export const keysOfCharacters = (
  pressed: number[],
  characterCount: number,
): number[] => {
  const printing = pressed.filter(isPrinting);
  const repeats = characterCount - printing.length;
  return Array.from(
    { length: characterCount },
    (_, index) => printing[index - Math.max(0, repeats)] ?? 0,
  );
};

/** The event for a typed character, or 0 for one that DOOM has no use for. */
export const eventOfCharacter = (character: number): number => {
  if (character === 43) return 61; // "+" zooms the map in as "=" does
  if (character === 96) return 0; // the frame-rate key
  if (character >= 65 && character <= 90) return character + 32;
  return character > 32 && character < 127 ? character : 0;
};
