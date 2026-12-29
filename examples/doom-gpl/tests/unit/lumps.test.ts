// SPDX-License-Identifier: GPL-2.0-only

import { parseDehacked } from "../../src/dehacked.ts";
import { createEffectWave } from "../../src/effect.ts";
import { eventOfCharacter, keysOfCharacters } from "../../src/keys.ts";
import { createRecorder, createReplay } from "../../src/recording.ts";

describe("DOOM sound effects", () => {
  test("become a WAV file without DMX's padding", () => {
    const samples = Array.from({ length: 40 }, (_, index) => 100 + index);
    const file = createEffectWave(
      new Uint8Array([3, 0, 0x11, 0x2b, 40, 0, 0, 0, ...samples]),
    );
    const view = new DataView(file.buffer);
    expect(String.fromCharCode(...file.subarray(0, 4))).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(file.length - 8);
    expect(view.getUint32(24, true)).toBe(11025);
    expect([...file.subarray(44)]).toEqual(samples.slice(16, 24));
  });

  test("that are none give no file", () => {
    expect(createEffectWave(new Uint8Array([0, 0, 1, 0, 9, 9, 9, 9])))
      .toBe(null);
    expect(createEffectWave(new Uint8Array(3))).toBe(null);
  });
});

describe("a DEHACKED lump", () => {
  test("gives its strings, par times and frames", () => {
    const { strings, pars, frames } = parseDehacked(
      [
        "Patch File for DeHackEd v3.0",
        "Frame 12",
        "Sprite subnumber = 32771",
        "Duration = -1",
        "Thing 3 (Something)",
        "Duration = 4",
        "[PARS]",
        "par 1 2 95",
        "[STRINGS]",
        "HUSTR_E1M1 = E1M1: Outer Prison",
        "E1TEXT = One\\n\\",
        "         and two",
      ].join("\r\n"),
    );
    expect(strings.get("HUSTR_E1M1")).toBe("E1M1: Outer Prison");
    expect(strings.get("E1TEXT")).toBe("One\nand two");
    expect(pars).toEqual([[1, 2, 95]]);
    expect(frames[0]).toEqual({
      frame: 12,
      subnumber: 32771,
      duration: -1,
    });
    expect(frames.some(({ duration }) => duration === 4)).toBe(false);
  });
});

describe("a recording", () => {
  test("gives back the commands the player saw", () => {
    const recorder = createRecorder(2, 1, 3);
    const commands = [
      { forwardmove: 50, sidemove: -40, angleturn: -640, buttons: 3 },
      { forwardmove: -25, sidemove: 24, angleturn: 1300, buttons: 0 },
    ];
    for (const command of commands) recorder.write(command);

    const replay = createReplay(recorder.finish());
    expect([replay.skill, replay.episode, replay.map]).toEqual([2, 1, 3]);
    for (const { forwardmove, sidemove, angleturn, buttons } of commands) {
      expect(replay.ended()).toBe(false);
      const command = {};
      replay.read(command);
      expect(command.forwardmove).toBe(forwardmove);
      expect(command.sidemove).toBe(sidemove);
      expect(command.angleturn & 0xffff).toBe(angleturn & 0xffff);
      expect(command.buttons).toBe(buttons);
    }
    expect(replay.ended()).toBe(true);
  });
});

describe("typed characters", () => {
  test("are lower case and leave out what DOOM has no use for", () => {
    expect(eventOfCharacter("Q".charCodeAt(0))).toBe("q".charCodeAt(0));
    expect(eventOfCharacter("7".charCodeAt(0))).toBe("7".charCodeAt(0));
    expect(eventOfCharacter("+".charCodeAt(0))).toBe("=".charCodeAt(0));
    expect(eventOfCharacter(0xe9)).toBe(0);
  });

  test("belong to the keys pressed with them", () => {
    const [equal, w, shift, padAdd] = [61, 87, 340, 334];
    expect(keysOfCharacters([equal, w], 2)).toEqual([equal, w]);
    expect(keysOfCharacters([shift, equal], 1)).toEqual([equal]);
    expect(keysOfCharacters([padAdd], 1)).toEqual([padAdd]);
    // the first character repeats a key held since earlier
    expect(keysOfCharacters([w], 2)).toEqual([0, w]);
    expect(keysOfCharacters([], 1)).toEqual([0]);
  });
});
