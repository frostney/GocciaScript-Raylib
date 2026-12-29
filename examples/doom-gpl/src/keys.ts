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
  showRate: 0x100, // not one of DOOM's: the host's frame-rate key
};

/** The event for a typed character, or 0 for one that DOOM has no use for. */
export const eventOfCharacter = (character: number): number => {
  if (character === 43) return 61; // "+" zooms the map in as "=" does
  if (character === 96) return 0; // the frame-rate key
  if (character >= 65 && character <= 90) return character + 32;
  return character > 32 && character < 127 ? character : 0;
};
