// SPDX-License-Identifier: GPL-2.0-only

import {
  EVENT_NOTE_OFF,
  EVENT_NOTE_ON,
  EVENT_PAN,
} from "../../src/song.ts";
import { createSongPlayer, createSynth } from "../../src/synth.ts";

const rate = 32000;
const frames = rate / 4;

// One instrument, a plain sine: the modulator is silent, the carrier attacks
// and releases at once and keeps its level while the note is held.
const createInstruments = (): Uint8Array => {
  const lump = new Uint8Array(8 + 175 * 36);
  lump.set([...'#OPL_II#'].map((character) => character.charCodeAt(0)));
  const voice = 8 + 4;
  lump[voice] = 0x21;
  lump[voice + 1] = 0xf0;
  lump[voice + 2] = 0x0f;
  lump[voice + 5] = 63;
  lump[voice + 7] = 0x21;
  lump[voice + 8] = 0xf0;
  lump[voice + 9] = 0x0f;
  new DataView(lump.buffer).setInt16(voice + 14, -12, true);
  return lump;
};

const measure = (samples: Float32Array, side: number) => {
  let crossings = 0;
  let peak = 0;
  for (let frame = 1; frame < samples.length / 2; frame += 1) {
    const last = samples[(frame - 1) * 2 + side];
    const value = samples[frame * 2 + side];
    if (last < 0 && value >= 0) crossings += 1;
    if (value > peak) peak = value;
  }
  return { hertz: crossings * rate / (samples.length / 2), peak };
};

describe("the OPL synthesizer", () => {
  test("plays a note at its pitch until it is released", () => {
    const synth = createSynth(createInstruments(), rate);
    const samples = new Float32Array(frames * 2);
    synth.send(EVENT_NOTE_ON, 0, 69, 127);
    synth.render(samples, 0, frames, 1);
    const { hertz, peak } = measure(samples, 0);
    expect(Math.abs(hertz - 440)).toBeLessThan(5);
    expect(peak).toBeGreaterThan(0.5);
    expect(peak).toBeLessThan(1.01);

    synth.send(EVENT_NOTE_OFF, 0, 69, 0);
    synth.render(samples, 0, frames, 1);
    synth.render(samples, 0, frames, 1);
    expect(measure(samples, 0).peak).toBe(0);
  });

  test("moves a sounding note to the other side", () => {
    const synth = createSynth(createInstruments(), rate);
    const samples = new Float32Array(frames * 2);
    synth.send(EVENT_PAN, 0, 0, 0);
    synth.send(EVENT_NOTE_ON, 0, 69, 127);
    synth.render(samples, 0, frames, 1);
    expect(measure(samples, 1).peak).toBe(0);
    synth.send(EVENT_PAN, 0, 127, 0);
    synth.render(samples, 0, frames, 1);
    expect(measure(samples, 0).peak).toBe(0);
    expect(measure(samples, 1).peak).toBeGreaterThan(0.5);
  });

  test("puts a channel on one side", () => {
    const synth = createSynth(createInstruments(), rate);
    const samples = new Float32Array(frames * 2);
    synth.send(EVENT_PAN, 0, 127, 0);
    synth.send(EVENT_NOTE_ON, 0, 69, 127);
    synth.render(samples, 0, frames, 1);
    expect(measure(samples, 0).peak).toBe(0);
    expect(measure(samples, 1).peak).toBeGreaterThan(0.5);
  });

  test("a looping song starts again, any other ends", () => {
    const song = {
      times: [0, 0.05],
      kinds: [EVENT_NOTE_ON, EVENT_NOTE_OFF],
      channels: [0, 0],
      a: [69, 69],
      b: [127, 0],
      length: 0.1,
    };
    const samples = new Float32Array(frames * 2);
    const player = createSongPlayer(
      createSynth(createInstruments(), rate),
      rate,
    );
    player.play(song, true);
    player.render(samples, frames, 1);
    expect(player.isPlaying()).toBe(true);
    // the third round began at 0.2 s
    expect(measure(samples.subarray(rate * 0.21 * 2), 0).peak)
      .toBeGreaterThan(0.5);

    player.play(song, false);
    player.render(samples, frames, 1);
    expect(player.isPlaying()).toBe(false);
  });
});
