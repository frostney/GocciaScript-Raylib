// SPDX-License-Identifier: GPL-2.0-only

// The part of a DEHACKED lump that Freedoom uses: its own words for messages,
// level names and endings, its par times and a few changed animation frames.

// What the engine says -> the name under which a DEHACKED lump replaces it
const messageKeys = {
  "Picked up the armor.": "GOTARMOR",
  "Picked up the MegaArmor!": "GOTMEGA",
  "Picked up a health bonus.": "GOTHTHBONUS",
  "Picked up an armor bonus.": "GOTARMBONUS",
  "Supercharge!": "GOTSUPER",
  "MegaSphere!": "GOTMSPHERE",
  "Picked up a blue keycard.": "GOTBLUECARD",
  "Picked up a yellow keycard.": "GOTYELWCARD",
  "Picked up a red keycard.": "GOTREDCARD",
  "Picked up a blue skull key.": "GOTBLUESKUL",
  "Picked up a yellow skull key.": "GOTYELWSKUL",
  "Picked up a red skull key.": "GOTREDSKULL",
  "Picked up a stimpack.": "GOTSTIM",
  "Picked up a medikit that you REALLY need!": "GOTMEDINEED",
  "Picked up a medikit.": "GOTMEDIKIT",
  "Invulnerability!": "GOTINVUL",
  "Berserk!": "GOTBERSERK",
  "Partial Invisibility": "GOTINVIS",
  "Radiation Shielding Suit": "GOTSUIT",
  "Computer Area Map": "GOTMAP",
  "Light Amplification Visor": "GOTVISOR",
  "Picked up a clip.": "GOTCLIP",
  "Picked up a box of bullets.": "GOTCLIPBOX",
  "Picked up a rocket.": "GOTROCKET",
  "Picked up a box of rockets.": "GOTROCKBOX",
  "Picked up an energy cell.": "GOTCELL",
  "Picked up an energy cell pack.": "GOTCELLBOX",
  "Picked up 4 shotgun shells.": "GOTSHELLS",
  "Picked up a box of shotgun shells.": "GOTSHELLBOX",
  "Picked up a backpack full of ammo!": "GOTBACKPACK",
  "You got the BFG9000!  Oh, yes.": "GOTBFG9000",
  "You got the chaingun!": "GOTCHAINGUN",
  "A chainsaw!  Find some meat!": "GOTCHAINSAW",
  "You got the rocket launcher!": "GOTLAUNCHER",
  "You got the plasma gun!": "GOTPLASMA",
  "You got the shotgun!": "GOTSHOTGUN",
  "You got the super shotgun!": "GOTSHOTGUN2",
  "You need a blue key to activate this object": "PD_BLUEO",
  "You need a red key to activate this object": "PD_REDO",
  "You need a yellow key to activate this object": "PD_YELLOWO",
  "You need a blue key to open this door": "PD_BLUEK",
  "You need a red key to open this door": "PD_REDK",
  "You need a yellow key to open this door": "PD_YELLOWK",
  "Degreelessness Mode On": "STSTR_DQDON",
  "Degreelessness Mode Off": "STSTR_DQDOFF",
  "Ammo (no keys) Added": "STSTR_FAADDED",
  "Very Happy Ammo Added": "STSTR_KFAADDED",
  "Music Change": "STSTR_MUS",
  "IMPOSSIBLE SELECTION": "STSTR_NOMUS",
  "inVuln, Str, Inviso, Rad, Allmap, or Lite-amp": "STSTR_BEHOLD",
  "... doesn't suck - GM": "STSTR_CHOPPERS",
};

const parseStrings = (lines, start: number, strings): void => {
  for (let index = start; index < lines.length; index += 1) {
    const match = /^(\w+)\s*=\s*(.*)$/.exec(lines[index]);
    if (match === null) continue;
    let [, , text] = match;
    // a line that ends in a backslash goes on in the next, without its indent
    while (text.endsWith("\\") && index + 1 < lines.length) {
      index += 1;
      text = text.slice(0, -1) + lines[index].trimStart();
    }
    strings.set(match[1], text.replaceAll("\\n", "\n"));
  }
};

export const parseDehacked = (source: string) => {
  const lines = source.split(/\r?\n/);
  const strings = new Map();
  const pars = [];
  const frames = [];
  let frame = null;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (line === "[STRINGS]") {
      parseStrings(lines, index + 1, strings);
      break;
    }
    const heading = /^(\w+) (\d+)(?: \(.*\))?$/.exec(line);
    if (heading !== null) {
      frame = heading[1] === "Frame" ? { frame: Number(heading[2]) } : null;
      if (frame !== null) frames.push(frame);
      continue;
    }
    const par = /^par\s+(\d+)\s+(\d+)\s+(\d+)/.exec(line);
    if (par !== null) pars.push(par.slice(1).map(Number));
    const field = /^(Sprite subnumber|Duration) = (-?\d+)$/.exec(line);
    if (field !== null && frame !== null) {
      frame[field[1] === "Duration" ? "duration" : "subnumber"] = Number(
        field[2],
      );
    }
  }
  return { strings, pars, frames };
};

/** Changes the engine's tables the way the lump asks. */
export const applyDehacked = (engine, source: string): void => {
  const { strings, pars, frames } = parseDehacked(source);
  const { stateFrame, stateTics } = engine.info;
  for (const { frame, subnumber, duration } of frames) {
    if (subnumber !== undefined) stateFrame[frame] = subnumber;
    if (duration !== undefined) stateTics[frame] = duration;
  }
  for (const [episode, map, seconds] of pars) {
    engine.g_game.setPar(episode, map, seconds);
  }
  for (let episode = 1; episode <= 4; episode += 1) {
    for (let map = 1; map <= 9; map += 1) {
      const name = strings.get(`HUSTR_E${episode}M${map}`);
      if (name !== undefined) engine.hu_stuff.setMapName(episode, map, name);
    }
    const text = strings.get(`E${episode}TEXT`);
    if (text !== undefined) engine.f_finale.setFinaleText(episode, text);
  }
  engine.hu_stuff.setTranslation((message: string): string =>
    strings.get(messageKeys[message]) ?? message
  );
};
