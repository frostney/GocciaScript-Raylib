// SPDX-License-Identifier: GPL-2.0-only

const headerBytes = 8;
const paddingBytes = 16; // DMX repeats the first and last sample this often
const waveHeaderBytes = 44;

/**
 * Turns a DS* lump (a format word of 3, a rate, a length and unsigned 8-bit
 * samples) into a WAV file. Returns null for anything else.
 */
export const createEffectWave = (lump: Uint8Array): Uint8Array | null => {
  if (lump.length < headerBytes) return null;
  const source = new DataView(lump.buffer, lump.byteOffset, lump.byteLength);
  if (source.getUint16(0, true) !== 3) return null;
  const rate = source.getUint16(2, true);
  const length = Math.min(
    source.getUint32(4, true),
    lump.length - headerBytes,
  ) - paddingBytes * 2;
  if (length <= 0) return null;

  const file = new Uint8Array(waveHeaderBytes + length);
  const view = new DataView(file.buffer);
  view.setUint32(0, 0x52494646); // RIFF
  view.setUint32(4, waveHeaderBytes - 8 + length, true);
  view.setUint32(8, 0x57415645); // WAVE
  view.setUint32(12, 0x666d7420); // fmt
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  view.setUint32(36, 0x64617461); // data
  view.setUint32(40, length, true);
  const start = headerBytes + paddingBytes;
  file.set(lump.subarray(start, start + length), waveHeaderBytes);
  return file;
};
