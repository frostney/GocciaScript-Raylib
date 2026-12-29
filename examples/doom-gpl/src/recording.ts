// SPDX-License-Identifier: GPL-2.0-only

// Records a player's commands as a DOOM demo and feeds one back. A recording
// also holds the tics of the intermission, so that it can run on into the next
// level.

const version = 109;
const headerBytes = 13;
const commandBytes = 4;
const endMarker = 0x80;

export const createRecorder = (skill: number, episode: number, map: number) => {
  const bytes = [
    version, skill, episode, map,
    0, 0, 0, 0, 0, // no deathmatch, respawn, fast or absent monsters; player 1
    1, 0, 0, 0,
  ];
  return {
    write: (command): void => {
      // a demo keeps the upper byte of a turn, so play with what it keeps
      command.angleturn = (command.angleturn + 128) & 0xff00;
      bytes.push(
        command.forwardmove & 255,
        command.sidemove & 255,
        command.angleturn >> 8,
        command.buttons & 255,
      );
    },
    finish: (): Uint8Array => new Uint8Array([...bytes, endMarker]),
  };
};

export const createReplay = (bytes: Uint8Array) => {
  if (bytes[0] !== version) throw new Error("Not a DOOM 1.9 demo");
  let offset = headerBytes;
  return {
    skill: bytes[1],
    episode: bytes[2],
    map: bytes[3],
    tics: (bytes.length - headerBytes - 1) / commandBytes,
    ended: (): boolean => bytes[offset] === endMarker,
    read: (command): void => {
      command.forwardmove = (bytes[offset] << 24) >> 24;
      command.sidemove = (bytes[offset + 1] << 24) >> 24;
      command.angleturn = bytes[offset + 2] << 8;
      command.buttons = bytes[offset + 3];
      offset += commandBytes;
    },
  };
};
