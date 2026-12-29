// SPDX-License-Identifier: GPL-2.0-only

import {
  EVENT_BEND,
  EVENT_NOTE_OFF,
  EVENT_NOTE_ON,
  EVENT_PAN,
  EVENT_PROGRAM,
  EVENT_VOLUME,
  parseSong,
  PERCUSSION_CHANNEL,
} from "../../src/song.ts";

const text = (value: string): number[] =>
  [...value].map((character) => character.charCodeAt(0));

const eventsOf = (song) =>
  song.times.map((time, index) => [
    Math.round(time * 1000),
    song.kinds[index],
    song.channels[index],
    song.a[index],
    song.b[index],
  ]);

const track = (bytes: number[]): number[] => [
  ...text("MTrk"), 0, 0, 0, bytes.length, ...bytes,
];

describe("DOOM songs", () => {
  test("reads a Standard MIDI File, its tempo and its tracks", () => {
    const song = parseSong(
      new Uint8Array([
        ...text("MThd"), 0, 0, 0, 6, 0, 1, 0, 2, 0, 100, // 100 ticks a quarter
        ...track([
          0, 0xff, 0x51, 3, 0x0f, 0x42, 0x40, // one second a quarter
          100, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, // half a second from here on
          0, 0xff, 0x2f, 0,
        ]),
        ...track([
          0, 0xc2, 30,
          0, 0xb2, 7, 90,
          0, 10, 20, // running status
          50, 0x92, 60, 100,
          50, 60, 0, // a note on without velocity ends the note
          0x81, 0x48, 0xe2, 0, 96, // 200 ticks later
          0, 0xff, 0x2f, 0,
        ]),
      ]),
    );
    expect(eventsOf(song)).toEqual([
      [0, EVENT_PROGRAM, 2, 30, 0],
      [0, EVENT_VOLUME, 2, 90, 0],
      [0, EVENT_PAN, 2, 20, 0],
      [500, EVENT_NOTE_ON, 2, 60, 100],
      [1000, EVENT_NOTE_OFF, 2, 60, 0],
      [2000, EVENT_BEND, 2, 96, 0],
    ]);
    expect(song.length).toBeCloseTo(2, 6);
  });

  test("skips system messages", () => {
    for (const status of [0xf0, 0xf7]) {
      const song = parseSong(
        new Uint8Array([
          ...text("MThd"), 0, 0, 0, 6, 0, 0, 0, 1, 0, 100,
          ...track([
            0, status, 5, 0x7e, 0x7f, 9, 1, 0xf7,
            0, 0xc0, 12,
            0, 0xff, 0x2f, 0,
          ]),
        ]),
      );
      expect(eventsOf(song)).toEqual([[0, EVENT_PROGRAM, 0, 12, 0]]);
      expect(song.length).toBe(0);
    }
  });

  test("reads MUS and moves its percussion to MIDI's channel", () => {
    const score = [
      0x40, 0, 12, // instrument 12 on channel 0
      0x40, 3, 80, // volume
      0x10, 0x80 | 64, 111, // note 64 at velocity 111
      0x90, 65, // note 65 at the same one, then a delay
      70,
      0x9f, 36, 0x81, 12, // percussion, then 140 ticks
      0x00, 64,
      0x60,
    ];
    const song = parseSong(
      new Uint8Array([...text("MUS"), 0x1a, score.length, 0, 8, 0, ...score]),
    );
    expect(eventsOf(song)).toEqual([
      [0, EVENT_PROGRAM, 0, 12, 0],
      [0, EVENT_VOLUME, 0, 80, 0],
      [0, EVENT_NOTE_ON, 0, 64, 111],
      [0, EVENT_NOTE_ON, 0, 65, 111],
      [500, EVENT_NOTE_ON, PERCUSSION_CHANNEL, 36, 127],
      [1500, EVENT_NOTE_OFF, 0, 64, 0],
    ]);
    expect(song.length).toBeCloseTo(1.5, 6);
  });

  test("refuses anything else", () => {
    expect(parseSong(new Uint8Array(text("RIFFWAVE")))).toBe(null);
  });
});
