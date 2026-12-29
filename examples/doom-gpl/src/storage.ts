// SPDX-License-Identifier: GPL-2.0-only

// Saved games and settings, as files in a folder beside this example. raylib
// writes them. Reading goes through a bytes import, because a script cannot
// look behind a pointer that raylib returns; an import is cached, so each file
// is read once and its newest content kept here.

import {
  FileExists,
  MakeDirectory,
  SaveFileData,
} from "../../../bindings/raylib.ts";

const slotCount = 6;
const configName = "doom.cfg";

const pathOf = (url: URL): string => {
  const path = decodeURIComponent(url.pathname);
  return FFI.suffix === ".dll" ? path.slice(1) : path;
};

const encode = (text: string): Uint8Array => {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    bytes[index] = text.charCodeAt(index) & 127;
  }
  return bytes;
};

const decode = (bytes: Uint8Array): string => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
};

/** Opens the folder for one game, such as "freedoom1", and reads its files. */
export const openStorage = async (game: string) => {
  const folder = `../saves/${game.replace(/[^\w-]/g, "_")}/`;
  const diskPath = (name: string): string =>
    pathOf(new URL(folder + name, import.meta.url));
  const files = new Map();

  const load = async (name: string): Promise<void> => {
    if (!FileExists(diskPath(name))) return;
    const module = await import(folder + name, { with: { type: "bytes" } });
    files.set(name, module.default);
  };
  const save = (name: string, bytes: Uint8Array): void => {
    MakeDirectory(diskPath(""));
    if (!SaveFileData(diskPath(name), bytes, bytes.length)) {
      throw new Error("the disk refused the file");
    }
    files.set(name, bytes);
  };

  const slotName = (slot: number): string => `doomsav${slot}.dsg`;
  for (let slot = 0; slot < slotCount; slot += 1) await load(slotName(slot));
  await load(configName);

  return {
    slotCount,
    readSlot: (slot: number) => files.get(slotName(slot)) ?? null,
    writeSlot: (slot: number, bytes: Uint8Array): void =>
      save(slotName(slot), bytes),
    readConfig: (): string | null => {
      const bytes = files.get(configName);
      return bytes === undefined ? null : decode(bytes);
    },
    writeConfig: (text: string): void => save(configName, encode(text)),
  };
};
