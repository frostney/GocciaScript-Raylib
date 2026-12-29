// SPDX-License-Identifier: GPL-2.0-only

// Sound effects and music through raylib. The engine decides what is heard,
// how loud and from which side; this module plays it.

import {
  CloseAudioDevice,
  InitAudioDevice,
  IsAudioDeviceReady,
  IsAudioStreamProcessed,
  IsSoundPlaying,
  LoadAudioStream,
  LoadSoundAlias,
  LoadSoundFromWave,
  LoadWaveFromMemory,
  PauseAudioStream,
  PlayAudioStream,
  PlaySound,
  ResumeAudioStream,
  SetAudioStreamBufferSizeDefault,
  SetSoundPan,
  SetSoundPitch,
  SetSoundVolume,
  StopSound,
  UnloadAudioStream,
  UnloadSound,
  UnloadSoundAlias,
  UnloadWave,
  UpdateAudioStream,
} from "../../../bindings/raylib.ts";
import { createEffectWave } from "./effect.ts";
import { parseSong } from "./song.ts";
import { createSongPlayer, createSynth } from "./synth.ts";

const slotCount = 8;
const effectVolume = 0.7;
const musicRate = 32000;
// Two of these buffers play in turn: 0.26 s of music to bridge a slow frame.
const musicFrames = 4096;
const musicVolume = 0.2;
const volumeSteps = 15;

let wad = null;
let names = [];
let ready = false;
let nextHandle = 1;
const sounds = [];
const slots = [];

let stream = null;
let player = null;
let musicLevel = 8;
let paused = false;
const chunk = new Float32Array(musicFrames * 2);

const lump = (name: string) =>
  wad.W_CheckNumForName(name) >= 0 ? wad.W_CacheLumpName(name) : null;

const I_InitSound = (): boolean => {
  if (ready) return true;
  InitAudioDevice();
  ready = IsAudioDeviceReady();
  if (!ready) console.warn("DOOM: no audio device, playing without sound");
  return ready;
};

const I_InitMusic = (): void => {
  const instruments = lump("GENMIDI");
  if (!ready || instruments === null) return;
  player = createSongPlayer(createSynth(instruments, musicRate), musicRate);
  SetAudioStreamBufferSizeDefault(musicFrames);
  stream = LoadAudioStream(musicRate, 32, 2);
  PlayAudioStream(stream);
};

const freeSlot = (slot): void => {
  if (slot.sound === null) return;
  StopSound(slot.sound);
  UnloadSoundAlias(slot.sound);
  slot.sound = null;
  slot.handle = -1;
};

const loadEffect = (id: number) => {
  if (sounds[id] !== undefined) return sounds[id];
  sounds[id] = null;
  const data = lump(`DS${names[id].toUpperCase()}`);
  const file = data === null ? null : createEffectWave(data);
  if (file !== null) {
    const wave = LoadWaveFromMemory(".wav", file, file.length);
    sounds[id] = LoadSoundFromWave(wave);
    UnloadWave(wave);
  }
  return sounds[id];
};

const adjust = (sound, volume: number, separation: number): void => {
  SetSoundVolume(sound, (volume / volumeSteps) * effectVolume);
  SetSoundPan(sound, Math.max(-1, Math.min(1, (separation - 128) / 128)));
};

const I_StartSound = (
  id: number,
  volume: number,
  separation: number,
  pitch: number,
): number => {
  if (!ready) return -1;
  const source = loadEffect(id);
  if (source === null) return -1;

  let slot = slots.find((candidate) => candidate.sound === null);
  if (slot === undefined) {
    slot = slots.reduce((oldest, candidate) =>
      candidate.handle < oldest.handle ? candidate : oldest);
    freeSlot(slot);
  }
  slot.sound = LoadSoundAlias(source);
  slot.handle = nextHandle;
  nextHandle += 1;
  adjust(slot.sound, volume, separation);
  SetSoundPitch(slot.sound, Math.pow(2, (pitch - 128) / 64));
  PlaySound(slot.sound);
  return slot.handle;
};

const slotOf = (handle: number) =>
  handle < 0 ? undefined : slots.find((slot) => slot.handle === handle);

const I_StopSound = (handle: number): void => {
  const slot = slotOf(handle);
  if (slot !== undefined) freeSlot(slot);
};

const I_SoundIsPlaying = (handle: number): boolean => {
  const slot = slotOf(handle);
  return slot !== undefined && IsSoundPlaying(slot.sound);
};

const I_UpdateSoundParams = (
  handle: number,
  volume: number,
  separation: number,
): void => {
  const slot = slotOf(handle);
  if (slot !== undefined) adjust(slot.sound, volume, separation);
};

const I_PlaySong = (name: string, looping: boolean): void => {
  if (player === null) return;
  const requested = `D_${name.toUpperCase()}`;
  const data = lump(requested);
  const song = data === null ? null : parseSong(data);
  if (song === null) player.stop();
  else player.play(song, looping);
};

const I_StopSong = (): void => {
  player?.stop();
};

const I_PauseSong = (pause: boolean): void => {
  if (stream === null || paused === pause) return;
  paused = pause;
  if (pause) PauseAudioStream(stream);
  else ResumeAudioStream(stream);
};

/** Keeps the music stream filled; call it once a frame. */
const I_UpdateSound = (): void => {
  if (stream === null || paused) return;
  for (let index = 0; index < 2 && IsAudioStreamProcessed(stream); index += 1) {
    player.render(
      chunk,
      musicFrames,
      (musicLevel / volumeSteps) * musicVolume,
    );
    UpdateAudioStream(stream, chunk, musicFrames);
  }
};

const I_ShutdownSound = (): void => {
  if (!ready) return;
  for (const slot of slots) freeSlot(slot);
  for (const sound of sounds) {
    if (sound !== null && sound !== undefined) UnloadSound(sound);
  }
  sounds.length = 0;
  if (stream !== null) UnloadAudioStream(stream);
  stream = null;
  player = null;
  CloseAudioDevice();
  ready = false;
};

for (let index = 0; index < slotCount; index += 1) {
  slots.push({ sound: null, handle: -1 });
}

export default {
  I_InitSound,
  I_InitMusic,
  I_ShutdownSound,
  I_UpdateSound,
  I_StartSound,
  I_StopSound,
  I_SoundIsPlaying,
  I_UpdateSoundParams,
  // the engine already scales every effect by its volume setting
  I_SetSfxVolume: (): void => {},
  I_SetMusicVolume: (volume: number): void => {
    musicLevel = volume;
  },
  I_PlaySong,
  I_StopSong,
  I_PauseSong,
  init: (modules): void => {
    wad = modules.w_wad;
    names = modules.sounds.sfxNames;
  },
};
