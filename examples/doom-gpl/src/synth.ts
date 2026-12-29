// SPDX-License-Identifier: GPL-2.0-only

// A two-operator FM synthesizer modelled on the Yamaha YMF262 of a Sound
// Blaster 16, driven by the instruments of the WAD's GENMIDI lump the way
// DOOM's sound library drives it. Voice allocation, the volume curve and the
// note-to-pitch rules follow Chocolate Doom's i_oplmusic.c, Copyright (C)
// 1993-1996 id Software, Inc. and (C) 2005-2014 Simon Howard, GPL-2.0-or-later.

import {
  EVENT_BEND,
  EVENT_NOTES_OFF,
  EVENT_NOTE_OFF,
  EVENT_NOTE_ON,
  EVENT_PAN,
  EVENT_PROGRAM,
  EVENT_VOLUME,
  PERCUSSION_CHANNEL,
} from "./song.ts";

const instrumentBytes = 36;
const instrumentsOffset = 8; // after "#OPL_II#"
const percussionInstruments = 128;
const flagFixedNote = 1;
const flagTwoVoices = 4;

const chipRate = 49716;
const blockFrames = 32;

// Attenuation is counted in the chip's steps of 0.1875 dB: 32 are 6 dB.
const silent = 511;
const phaseUnits = 4084; // a full modulator, in 1024ths of a cycle
const envelopeStepsPerSecond = 13.035; // at the slowest rate

const attacking = 1;
const decaying = 2;
const sustaining = 3;
const releasing = 4;

const volumeCurve = [
  0, 1, 3, 5, 6, 8, 10, 11, 13, 14, 16, 17, 19, 20, 22, 23,
  25, 26, 27, 29, 30, 32, 33, 34, 36, 37, 39, 41, 43, 45, 47, 49,
  50, 52, 54, 55, 57, 59, 60, 61, 63, 64, 66, 67, 68, 69, 71, 72,
  73, 74, 75, 76, 77, 79, 80, 81, 82, 83, 84, 84, 85, 86, 87, 88,
  89, 90, 91, 92, 92, 93, 94, 95, 96, 96, 97, 98, 99, 99, 100, 101,
  101, 102, 103, 103, 104, 105, 105, 106, 107, 107, 108, 109, 109, 110, 110, 111,
  112, 112, 113, 113, 114, 114, 115, 115, 116, 117, 117, 118, 118, 119, 119, 120,
  120, 121, 121, 122, 122, 123, 123, 123, 124, 124, 125, 125, 126, 126, 127, 127,
];

const multiples = [
  0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 12, 12, 15, 15,
];
const keyScale = [
  0, 32, 40, 45, 48, 51, 53, 55, 56, 58, 59, 60, 61, 62, 63, 64,
];
const keyScaleWeight = [0, 0.5, 0.25, 1];

const createWaves = () => {
  const waves = [];
  for (let kind = 0; kind < 8; kind += 1) {
    const wave = new Float64Array(1024);
    for (let index = 0; index < 1024; index += 1) {
      const value = Math.sin(((index + 0.5) * Math.PI) / 512);
      if (kind === 0) wave[index] = value;
      else if (kind === 1) wave[index] = value > 0 ? value : 0;
      else if (kind === 2) wave[index] = Math.abs(value);
      else if (kind === 3) wave[index] = index & 256 ? 0 : Math.abs(value);
      else if (kind < 6) {
        // a full cycle in the first half
        const double = Math.sin(((index + 0.5) * Math.PI) / 256);
        wave[index] = index > 511 ? 0 : kind === 4 ? double : Math.abs(double);
      } else if (kind === 6) wave[index] = index < 512 ? 1 : -1;
      else {
        wave[index] = index < 512
          ? Math.pow(2, index / -32)
          : -Math.pow(2, (index - 1023) / 32);
      }
    }
    waves.push(wave);
  }
  return waves;
};
const waves = createWaves();

const createOperator = () => ({
  wave: waves[0],
  tremolo: false,
  vibrato: false,
  hold: false,
  keyScaled: false,
  multiple: 1,
  attack: 0,
  decay: 0,
  sustain: 0,
  release: 0,
  keyScaleLevel: 0,
  level: 0,
  // running state
  state: 0,
  envelope: silent,
  phase: 0,
  increment: 0,
  offset: 0,
  rateOffset: 0,
  gain: 0,
});

const loadOperator = (operator, bytes, offset): void => {
  const flags = bytes[offset];
  operator.tremolo = (flags & 128) !== 0;
  operator.vibrato = (flags & 64) !== 0;
  operator.hold = (flags & 32) !== 0;
  operator.keyScaled = (flags & 16) !== 0;
  operator.multiple = multiples[flags & 15];
  operator.attack = bytes[offset + 1] >> 4;
  operator.decay = bytes[offset + 1] & 15;
  const sustain = bytes[offset + 2] >> 4;
  operator.sustain = sustain === 15 ? 496 : sustain * 16;
  operator.release = bytes[offset + 2] & 15;
  operator.wave = waves[bytes[offset + 3] & 7];
  operator.keyScaleLevel = keyScaleWeight[bytes[offset + 4] >> 6];
  operator.level = bytes[offset + 5] & 63;
};

const envelopeSteps = (rate, rateOffset, seconds): number => {
  if (rate === 0) return 0;
  const effective = Math.min(63, rate * 4 + rateOffset);
  return envelopeStepsPerSecond * ((4 + (effective & 3)) / 4) *
    (1 << ((effective >> 2) - 1)) * seconds;
};

const advanceEnvelope = (operator, seconds): void => {
  const { rateOffset } = operator;
  if (operator.state === attacking) {
    if (operator.attack * 4 + rateOffset >= 60) operator.envelope = 0;
    else {
      operator.envelope *= Math.pow(
        0.875,
        envelopeSteps(operator.attack, rateOffset, seconds),
      );
    }
    if (operator.envelope < 1) {
      operator.envelope = 0;
      operator.state = decaying;
    }
  } else if (operator.state === decaying) {
    operator.envelope += envelopeSteps(operator.decay, rateOffset, seconds);
    if (operator.envelope >= operator.sustain) {
      operator.envelope = operator.sustain;
      operator.state = sustaining;
    }
  } else if (
    operator.state === releasing ||
    (operator.state === sustaining && !operator.hold)
  ) {
    operator.envelope += envelopeSteps(operator.release, rateOffset, seconds);
    if (operator.envelope >= silent) {
      operator.envelope = silent;
      operator.state = 0;
    }
  }
};

export const createSynth = (genmidi: Uint8Array, sampleRate: number, voiceCount = 18) => {
  const view = new DataView(
    genmidi.buffer,
    genmidi.byteOffset,
    genmidi.byteLength,
  );
  const blockSeconds = blockFrames / sampleRate;
  const incrementScale = (chipRate / sampleRate) / 1024;
  const centre = new Float64Array(blockFrames);
  const left = new Float64Array(blockFrames);
  const right = new Float64Array(blockFrames);
  let pending = blockFrames; // frames of the current block already handed out
  let blocks = 0;

  const channels = [];
  for (let index = 0; index < 16; index += 1) {
    channels.push({ index, program: 0, volume: 100, bend: 0, side: 0 });
  }

  const voices = [];
  for (let index = 0; index < voiceCount; index += 1) {
    voices.push({
      modulator: createOperator(),
      carrier: createOperator(),
      additive: false,
      feedback: 0,
      last1: 0,
      last2: 0,
      channel: null,
      instrument: 0,
      second: false,
      key: 0,
      note: 0,
      velocity: 0,
      bus: centre,
    });
  }
  let free = voices.slice();
  let used = [];

  const setSide = (voice): void => {
    const { side } = voice.channel;
    voice.bus = side === 0 ? centre : side < 0 ? left : right;
  };

  const setPitch = (voice): void => {
    const offset = instrumentsOffset + voice.instrument * instrumentBytes;
    const flags = view.getUint16(offset, true);
    let { note } = voice;
    if (!(flags & flagFixedNote)) {
      note += view.getInt16(offset + (voice.second ? 34 : 18), true);
    }
    while (note < 0) note += 12;
    while (note > 95) note -= 12;
    // 32 steps make a semitone
    let index = 64 + 32 * note + voice.channel.bend;
    if (voice.second) index += (genmidi[offset + 2] >> 1) - 64;
    index = Math.max(0, index) - 284;
    const octave = Math.min(7, Math.max(0, Math.floor(index / 384)));
    const step = index < 0 ? index : index % 384;
    const number = Math.round(512.435 * Math.pow(2, step / 384));

    const scaled = Math.max(
      0,
      keyScale[(number >> 6) & 15] * 4 - (8 - octave) * 32,
    );
    const keyCode = octave * 2 + ((number >> 9) & 1);
    for (const operator of [voice.modulator, voice.carrier]) {
      operator.increment = number * (1 << octave) * operator.multiple *
        incrementScale;
      operator.offset = scaled * operator.keyScaleLevel;
      operator.rateOffset = operator.keyScaled ? keyCode : keyCode >> 2;
    }
  };

  const setVolume = (voice): void => {
    const loudness = (volumeCurve[voice.velocity] * 2 *
      (volumeCurve[voice.channel.volume] + 1)) >> 9;
    voice.carrier.level = 63 - loudness;
    if (voice.additive) {
      const own = genmidi[
        instrumentsOffset + voice.instrument * instrumentBytes +
        (voice.second ? 20 : 4) + 5
      ] & 63;
      voice.modulator.level = own === 63
        ? 63
        : Math.max(own, voice.carrier.level);
    }
  };

  const release = (index: number): void => {
    const [voice] = used.splice(index, 1);
    for (const operator of [voice.modulator, voice.carrier]) {
      if (operator.state !== 0) operator.state = releasing;
    }
    free.push(voice);
  };

  const replaceVoice = (): void => {
    let result = 0;
    for (let index = 0; index < used.length; index += 1) {
      if (
        used[index].second ||
        used[index].channel.index >= used[result].channel.index
      ) result = index;
    }
    release(result);
  };

  const start = (channel, instrument, second, note, velocity): void => {
    if (free.length === 0) return;
    const voice = free.shift();
    used.push(voice);
    const offset = instrumentsOffset + instrument * instrumentBytes;
    const data = offset + (second ? 20 : 4);
    voice.channel = channel;
    voice.instrument = instrument;
    voice.second = second;
    voice.key = note;
    voice.note = view.getUint16(offset, true) & flagFixedNote
      ? genmidi[offset + 3]
      : channel.index === PERCUSSION_CHANNEL ? 60 : note;
    voice.velocity = velocity;
    setSide(voice);
    loadOperator(voice.modulator, genmidi, data);
    loadOperator(voice.carrier, genmidi, data + 7);
    const connection = genmidi[data + 6];
    voice.additive = (connection & 1) !== 0;
    const feedback = (connection >> 1) & 7;
    voice.feedback = feedback === 0 ? 0 : 1 / (1 << (9 - feedback));
    voice.last1 = 0;
    voice.last2 = 0;
    setVolume(voice);
    setPitch(voice);
    for (const operator of [voice.modulator, voice.carrier]) {
      operator.phase = 0;
      operator.state = attacking;
    }
  };

  const noteOff = (channel, key): void => {
    for (let index = used.length - 1; index >= 0; index -= 1) {
      if (used[index].channel === channel && used[index].key === key) {
        release(index);
      }
    }
  };

  const noteOn = (channel, key, velocity): void => {
    let instrument = channel.program;
    if (channel.index === PERCUSSION_CHANNEL) {
      if (key < 35 || key > 81) return;
      instrument = percussionInstruments + key - 35;
    }
    const flags = view.getUint16(
      instrumentsOffset + instrument * instrumentBytes,
      true,
    );
    if (free.length === 0) replaceVoice();
    start(channel, instrument, false, key, velocity);
    if (flags & flagTwoVoices) start(channel, instrument, true, key, velocity);
  };

  const send = (kind, channelIndex, a, b): void => {
    const channel = channels[channelIndex];
    if (kind === EVENT_NOTE_ON) noteOn(channel, a, b);
    else if (kind === EVENT_NOTE_OFF) noteOff(channel, a);
    else if (kind === EVENT_PROGRAM) channel.program = a;
    else if (kind === EVENT_VOLUME) {
      channel.volume = a;
      for (const voice of used) if (voice.channel === channel) setVolume(voice);
    } else if (kind === EVENT_PAN) {
      channel.side = a >= 96 ? 1 : a <= 48 ? -1 : 0;
      for (const voice of used) if (voice.channel === channel) setSide(voice);
    } else if (kind === EVENT_BEND) {
      channel.bend = a - 64;
      for (const voice of used) if (voice.channel === channel) setPitch(voice);
    } else if (kind === EVENT_NOTES_OFF) {
      for (let index = used.length - 1; index >= 0; index -= 1) {
        if (used[index].channel === channel) release(index);
      }
    }
  };

  const reset = (): void => {
    while (used.length > 0) release(0);
    for (const channel of channels) {
      channel.program = 0;
      channel.volume = 100;
      channel.bend = 0;
      channel.side = 0;
    }
  };

  const silence = (): void => {
    reset();
    for (const voice of voices) {
      voice.modulator.state = 0;
      voice.modulator.envelope = silent;
      voice.modulator.gain = 0;
      voice.carrier.state = 0;
      voice.carrier.envelope = silent;
      voice.carrier.gain = 0;
    }
    pending = blockFrames;
  };

  const gainOf = (operator, tremolo): number => {
    if (operator.state === 0) return 0;
    const attenuation = operator.envelope + operator.level * 4 +
      operator.offset + (operator.tremolo ? tremolo : 0);
    return attenuation >= silent ? 0 : Math.pow(2, attenuation / -32);
  };

  const renderVoice = (voice, tremolo, vibrato): void => {
    const { modulator, carrier, bus, feedback, additive } = voice;
    const modulatorScale = phaseUnits;
    let modulatorGain = modulator.gain * modulatorScale;
    let carrierGain = carrier.gain;
    advanceEnvelope(modulator, blockSeconds);
    advanceEnvelope(carrier, blockSeconds);
    modulator.gain = gainOf(modulator, tremolo);
    carrier.gain = gainOf(carrier, tremolo);
    const modulatorSlope =
      (modulator.gain * modulatorScale - modulatorGain) / blockFrames;
    const carrierSlope = (carrier.gain - carrierGain) / blockFrames;
    const modulatorWave = modulator.wave;
    const carrierWave = carrier.wave;
    const modulatorStep = modulator.increment *
      (modulator.vibrato ? vibrato : 1);
    const carrierStep = carrier.increment * (carrier.vibrato ? vibrato : 1);
    let modulatorPhase = modulator.phase;
    let carrierPhase = carrier.phase;
    let last1 = voice.last1;
    let last2 = voice.last2;
    const frames = blockFrames;

    if (additive) {
      const mix = 1 / modulatorScale;
      for (let frame = 0; frame < frames; frame += 1) {
        const output = modulatorWave[
          (modulatorPhase + (last1 + last2) * feedback) & 1023
        ] * modulatorGain;
        last2 = last1;
        last1 = output;
        bus[frame] += output * mix +
          carrierWave[carrierPhase & 1023] * carrierGain;
        modulatorPhase += modulatorStep;
        carrierPhase += carrierStep;
        modulatorGain += modulatorSlope;
        carrierGain += carrierSlope;
      }
    } else if (feedback === 0) {
      for (let frame = 0; frame < frames; frame += 1) {
        bus[frame] += carrierWave[
          (carrierPhase +
            modulatorWave[modulatorPhase & 1023] * modulatorGain) & 1023
        ] * carrierGain;
        modulatorPhase += modulatorStep;
        carrierPhase += carrierStep;
        modulatorGain += modulatorSlope;
        carrierGain += carrierSlope;
      }
      last1 = 0;
      last2 = 0;
    } else {
      for (let frame = 0; frame < frames; frame += 1) {
        const output = modulatorWave[
          (modulatorPhase + (last1 + last2) * feedback) & 1023
        ] * modulatorGain;
        last2 = last1;
        last1 = output;
        bus[frame] += carrierWave[(carrierPhase + output) & 1023] * carrierGain;
        modulatorPhase += modulatorStep;
        carrierPhase += carrierStep;
        modulatorGain += modulatorSlope;
        carrierGain += carrierSlope;
      }
    }

    modulator.phase = modulatorPhase % 1024;
    carrier.phase = carrierPhase % 1024;
    voice.last1 = last1;
    voice.last2 = last2;
  };

  const renderBlock = (): void => {
    centre.fill(0);
    left.fill(0);
    right.fill(0);
    const seconds = blocks * blockSeconds;
    blocks += 1;
    // the chip's shallow settings: 1 dB at 3.7 Hz and 7 cents at 6.1 Hz
    const tremolo = 2.67 * (1 + Math.sin(seconds * 3.7 * 2 * Math.PI));
    const vibrato = 1 + 0.00405 * Math.sin(seconds * 6.1 * 2 * Math.PI);
    for (const voice of voices) {
      if (voice.carrier.state !== 0 || voice.carrier.gain !== 0 ||
        (voice.additive &&
          (voice.modulator.state !== 0 || voice.modulator.gain !== 0))) {
        renderVoice(voice, tremolo, vibrato);
      }
    }
  };

  /** Writes interleaved stereo frames, where 1 is full scale. */
  const render = (
    target: Float32Array,
    firstFrame: number,
    frames: number,
    amplitude: number,
  ): void => {
    let offset = firstFrame * 2;
    const end = offset + frames * 2;
    while (offset < end) {
      if (pending === blockFrames) {
        renderBlock();
        pending = 0;
      }
      const stop = Math.min(blockFrames, pending + ((end - offset) >> 1));
      const middle = centre;
      const west = left;
      const east = right;
      for (let index = pending; index < stop; index += 1) {
        const shared = middle[index];
        target[offset] = (shared + west[index]) * amplitude;
        target[offset + 1] = (shared + east[index]) * amplitude;
        offset += 2;
      }
      pending = stop;
    }
  };

  return { send, reset, silence, render };
};

/** Plays a parsed song through a synth, block by block. */
export const createSongPlayer = (synth, sampleRate: number) => {
  let song = null;
  let looping = false;
  let next = 0;
  let frame = 0;

  return {
    play: (nextSong, loop: boolean): void => {
      synth.silence();
      song = nextSong;
      looping = loop;
      next = 0;
      frame = 0;
    },
    stop: (): void => {
      synth.silence();
      song = null;
    },
    isPlaying: (): boolean => song !== null,
    render: (target: Float32Array, frames: number, amplitude: number): void => {
      let done = 0;
      while (done < frames) {
        let until = frames - done;
        if (song !== null) {
          const { times, kinds, channels, a, b } = song;
          while (
            next < times.length &&
            Math.round(times[next] * sampleRate) <= frame
          ) {
            synth.send(kinds[next], channels[next], a[next], b[next]);
            next += 1;
          }
          const due = next < times.length ? times[next] : song.length;
          const wait = Math.round(due * sampleRate) - frame;
          if (next === times.length && wait <= 0) {
            synth.reset();
            // a song without length would never leave this loop
            if (!looping || frame === 0) song = null;
            next = 0;
            frame = 0;
            continue;
          }
          until = Math.min(until, Math.max(1, wait));
        }
        synth.render(target, done, until, amplitude);
        done += until;
        frame += until;
      }
    },
  };
};
