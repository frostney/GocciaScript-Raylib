// SPDX-License-Identifier: GPL-2.0-only

// A GocciaScript script cannot read its command line, so the Makefile leaves
// the settings of a run in a file for run.ts.

import { writeFile } from "node:fs/promises";

const [, , outputPath] = process.argv;
const { GAME, LEVEL, SKILL, ASPECT, FULLSCREEN, SOUND, MUSIC, MOUSE } =
  process.env;

const read = (name, value, pattern, example) => {
  const match = pattern.exec(value);
  if (match === null) {
    console.error(`${name}=${value} is not valid; write it like ${example}`);
    process.exit(2);
  }
  return match.slice(1).map(Number);
};

const options = { game: GAME };
if (LEVEL) {
  [options.episode, options.map] = read(
    "LEVEL", LEVEL, /^E([1-4])M([1-9])$/i, "LEVEL=E1M1",
  );
}
if (SKILL) [options.skill] = read("SKILL", SKILL, /^([1-5])$/, "SKILL=3");
if (ASPECT) {
  const [width, height] = read(
    "ASPECT", ASPECT, /^([1-9]\d*):([1-9]\d*)$/, "ASPECT=16:10",
  );
  options.aspect = width / height;
}
const switches = {
  fullscreen: ["FULLSCREEN", FULLSCREEN],
  sound: ["SOUND", SOUND],
  music: ["MUSIC", MUSIC],
  mouse: ["MOUSE", MOUSE],
};
for (const [key, [name, value]] of Object.entries(switches)) {
  if (value) {
    options[key] = read(name, value, /^([01])$/, `${name}=0`)[0] === 1;
  }
}

await writeFile(outputPath, `${JSON.stringify(options, null, 2)}\n`);
