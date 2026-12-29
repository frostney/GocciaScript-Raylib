// SPDX-License-Identifier: GPL-2.0-only

// The host around the engine, as d_main.c is in DOOM: the title sequence,
// menus, input, saved games and drawing. Adapted from the wadplayer.js of
// tsvm-doom, a derivative of linuxdoom-1.10, Copyright (C) id Software.

import { applyDehacked } from "./dehacked.ts";
import { DOOM_KEY } from "./keys.ts";
import { createRecorder, createReplay } from "./recording.ts";

const titleTics = 170;
const creditTics = 200;
const quickSaveKeys = { save: DOOM_KEY.f1 + 5, load: DOOM_KEY.f1 + 8 };
const useKey = 62; // the engine's number for the space bar
const extraUseKey = 33; // and for E
const mouseTurn = 16; // angle units for one point of motion at sensitivity 5
const weaponSlots = 7;
const chainsaw = 7;

const readText = (bytes: Uint8Array): string => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
};

const identifyGame = (engine) => {
  const { GameMode } = engine.defs;
  const has = (lump: string): boolean =>
    engine.w_wad.W_CheckNumForName(lump) >= 0;
  if (has("MAP01")) {
    throw new Error(
      "This example plays the episodes of DOOM 1. DOOM II and Freedoom " +
        "Phase 2 use other maps, monsters and endings that it does not have.",
    );
  }
  if (has("E4M1")) return { mode: GameMode.retail, episodes: 4 };
  if (has("E2M1")) return { mode: GameMode.registered, episodes: 3 };
  if (has("E1M1")) return { mode: GameMode.shareware, episodes: 1 };
  throw new Error("The IWAD has no DOOM levels");
};

const startEngine = (engine, iwad: Uint8Array) => {
  engine.w_wad.W_AddFile(iwad);
  const { mode, episodes } = identifyGame(engine);
  engine.g_game.state.gamemode = mode;
  engine.p_setup.P_SetGameMode(mode);
  engine.r_data.R_InitData();
  engine.r_draw.bindColormaps();
  engine.r_things.R_InitSpriteDefs();
  engine.r_main.R_InitLightTables();
  engine.r_main.R_InitSkyMap();
  engine.p_spec.P_InitPicAnims();
  engine.p_spec.P_InitSwitchList();
  engine.hu_stuff.HU_LoadFont();
  engine.m_menu.M_SetEpisodeCount(episodes);
  if (engine.w_wad.W_CheckNumForName("DEHACKED") >= 0) {
    applyDehacked(engine, readText(engine.w_wad.W_CacheLumpName("DEHACKED")));
  }
};

/**
 * Options, all of them optional:
 * - episode, map, skill (1 to 5): start in a level instead of the title page
 * - sound, music, mouse: false switches one off
 * - replay: the bytes of a demo to play in place of the player's input
 * - record: receives the demo's bytes when the game ends
 */
export const createGame = (engine, iwad: Uint8Array, storage, options = {}) => {
  const definitions = engine.defs;
  const { GS } = definitions;
  const game = engine.g_game;
  const { state } = game;
  const menu = engine.m_menu;
  const sound = engine.s_sound;
  const platformSound = engine.i_sound;
  const input = engine.i_input;
  const video = engine.i_video;
  const wad = engine.w_wad;
  const renderer = engine.r_main;

  const player = () => state.players[state.consoleplayer];

  startEngine(engine, iwad);

  // --- saved games ---------------------------------------------------------

  let quickSlot = -1;

  const doSaveGame = (slot: number, description: string): void => {
    try {
      storage.writeSlot(slot, engine.p_saveg.P_SaveGameToBuffer(description));
      player().message = "game saved.";
      quickSlot = slot;
    } catch (error) {
      player().message = "the game could not be saved.";
      console.error(`DOOM: saving slot ${slot + 1} failed: ${error.message}`);
    }
  };

  const doLoadGame = (slot: number): void => {
    const bytes = storage.readSlot(slot);
    if (bytes === null) return;
    // a demo behind the menu may have been one of several players
    state.demoplayback = false;
    state.netgame = false;
    state.deathmatch = 0;
    state.consoleplayer = 0;
    try {
      engine.p_saveg.P_LoadGameFromBuffer(bytes);
      quickSlot = slot;
    } catch (error) {
      console.error(`DOOM: loading slot ${slot + 1} failed: ${error.message}`);
      startTitle();
    }
  };

  const slotNames = [];
  for (let slot = 0; slot < storage.slotCount; slot += 1) {
    const bytes = storage.readSlot(slot);
    slotNames.push(
      (bytes && engine.p_saveg.P_ReadSaveDescription(bytes)) ?? "",
    );
  }
  menu.setSaveLoadHooks(
    // an empty slot is no game to load
    (slot: number): void => {
      if (storage.readSlot(slot) !== null) game.G_LoadGame(slot);
    },
    (slot: number, name: string): void => game.G_SaveGame(slot, name),
    slotNames,
  );

  const quickSave = (): void => {
    if (!state.usergame || quickSlot < 0) menu.M_OpenSave();
    else {
      game.G_SaveGame(quickSlot, menu.getSaveSlotNames()[quickSlot] || "quick");
    }
  };
  const quickLoad = (): void => {
    if (quickSlot < 0) menu.M_OpenLoad();
    else game.G_LoadGame(quickSlot);
  };

  // --- the title sequence --------------------------------------------------

  let sequence = -1;
  let page = "TITLEPIC";
  let pageTics = 0;
  let advance = false;
  let levelLoaded = false; // since the last tic

  const showPage = (name: string, tics: number): void => {
    page = name;
    pageTics = tics;
    state.gamestate = GS.DEMOSCREEN;
    state.usergame = false;
    state.demoplayback = false;
    state.paused = false;
  };

  const showDemo = (name: string): void => {
    if (wad.W_CheckNumForName(name) < 0) {
      advance = true;
      return;
    }
    game.G_DoPlayDemo(name);
  };

  const advanceTitle = (): void => {
    advance = false;
    sequence = (sequence + 1) % 6;
    if (sequence === 0) {
      showPage("TITLEPIC", titleTics);
      sound.ChangeMusic(engine.sounds.mus.mus_intro, false);
    } else if (sequence === 2) showPage("CREDIT", creditTics);
    else if (sequence === 4) showPage("TITLEPIC", titleTics);
    else showDemo(`DEMO${(sequence + 1) / 2}`);
  };

  function startTitle(): void {
    sequence = -1;
    advance = true;
  }

  // --- what the engine calls back ------------------------------------------

  game.setShellHooks({
    amStop: engine.am_map.AM_Stop,
    wiStart: engine.wi_stuff.WI_Start,
    wiTicker: engine.wi_stuff.WI_Ticker,
    fStartFinale: engine.f_finale.F_StartFinale,
    fTicker: engine.f_finale.F_Ticker,
    stTicker: engine.st_stuff.ST_Ticker,
    huTicker: engine.hu_stuff.HU_Ticker,
    sStart: (): void => {
      levelLoaded = true;
      sound.S_Start();
    },
    doSaveGame,
    doLoadGame,
  });
  engine.p_mobj.setStStart((): void => engine.st_stuff.ST_Start(player()));
  engine.p_mobj.setHuStart((): void => engine.hu_stuff.HU_Start(player()));
  menu.setStartTitle(startTitle);

  // --- settings, window and sound ------------------------------------------

  const settings = storage.readConfig();
  if (settings !== null) {
    const parsed = engine.m_config.parseConfig(settings);
    for (const warning of parsed.warnings) {
      console.warn(`DOOM settings, ${warning}`);
    }
    engine.m_config.applyConfig(parsed);
  }
  renderer.R_ExecuteSetViewSize(menu.getScreenSize());

  video.I_InitGraphics(options);
  video.I_RegisterPlaypal(wad.W_CacheLumpName("PLAYPAL"));
  video.I_SetPalette(0);
  if (options.sound !== false && platformSound.I_InitSound()) {
    if (options.music !== false) platformSound.I_InitMusic();
  }
  sound.S_SetSfxVolume(menu.getSfxVolume());
  sound.S_SetMusicVolume(menu.getMusicVolume());

  // --- input ---------------------------------------------------------------

  const inPlay = (): boolean =>
    state.usergame && !menu.isMenuActive() && !state.paused &&
    (state.gamestate === GS.LEVEL || state.gamestate === GS.INTERMISSION);

  const togglePause = (): void => {
    if (!state.usergame || state.gamestate !== GS.LEVEL) return;
    state.paused = !state.paused;
    platformSound.I_PauseSong(state.paused);
  };

  const functionKeys = [
    menu.M_OpenHelp,
    menu.M_OpenSave,
    menu.M_OpenLoad,
    menu.M_OpenSound,
    null,
    quickSave,
    menu.M_EndGame,
    menu.M_ChangeMessages,
    quickLoad,
    menu.M_QuitDOOM,
  ];

  const respond = (event): void => {
    const pressed = event.type === definitions.Ev.keydown;
    if (!pressed) {
      // only the map acts on a key let go, and a menu must not hide it
      engine.am_map.AM_Responder(event);
      return;
    }
    if (event.data1 === DOOM_KEY.showRate) {
      video.I_ToggleRate();
      return;
    }
    if (event.data1 === DOOM_KEY.fullScreen) {
      video.I_ToggleFullscreen();
      return;
    }
    if (menu.M_Responder(event) || menu.isMenuActive()) return;
    const action = functionKeys[event.data1 - DOOM_KEY.f1];
    if (action) {
      action();
      return;
    }
    if (event.data1 === DOOM_KEY.pause) {
      togglePause();
      return;
    }
    if (state.gamestate === GS.FINALE) engine.f_finale.F_Accelerate();
    if (state.gamestate === GS.LEVEL && state.usergame) {
      if (engine.st_stuff.ST_Responder(event)) return;
      engine.am_map.AM_Responder(event);
    } else if (!state.usergame) {
      menu.M_StartControlPanel();
    }
  };

  // the wheel picks the next weapon the player owns; a number key picks one of
  // seven slots, and the engine takes the chainsaw for the fist by itself
  const nextWeaponSlot = (direction: number): number => {
    const { weaponowned, readyweapon, pendingweapon } = player();
    const current = pendingweapon < weaponowned.length
      ? pendingweapon
      : readyweapon;
    let slot = current === chainsaw ? 0 : current;
    for (let step = 0; step < weaponSlots; step += 1) {
      slot = (slot + direction + weaponSlots) % weaponSlots;
      if (weaponowned[slot]) return slot;
    }
    return -1;
  };

  const { BT } = definitions;

  const buildCommand = (command): void => {
    const mouse = input.I_SampleTic();
    if (!inPlay()) game.gamekeydown.fill(0);
    else if (game.gamekeydown[extraUseKey]) game.gamekeydown[useKey] = 1;
    if (state.gamestate === GS.INTERMISSION && game.gamekeydown[66]) {
      game.gamekeydown[useKey] = 1;
    }
    game.G_BuildTiccmd(command);
    if (!inPlay()) return;

    const sensitivity = (menu.getMouseSensitivity() + 5) / 10;
    command.angleturn = Math.trunc(
      command.angleturn - mouse.turn * sensitivity * mouseTurn,
    );
    if (mouse.fire) command.buttons |= BT.ATTACK;
    if (mouse.use) command.buttons |= BT.USE;
    if (mouse.wheel !== 0 && !(command.buttons & BT.CHANGE)) {
      const slot = nextWeaponSlot(mouse.wheel);
      if (slot >= 0) command.buttons |= BT.CHANGE | (slot << BT.WEAPONSHIFT);
    }
  };

  // --- one tic -------------------------------------------------------------

  const replay = options.replay ? createReplay(options.replay) : null;
  let recorder = null;
  let shownState = GS.DEMOSCREEN;
  let wiping = false;
  let quit = false;

  const command = (): void => {
    if (state.demoplayback || !state.usergame) return;
    const { cmd } = player();
    if (replay !== null) {
      if (replay.ended()) quit = true;
      else replay.read(cmd);
      return;
    }
    buildCommand(cmd);
    // a menu or a pause stops the level, and a replay has neither
    const stopped = state.gamestate === GS.LEVEL &&
      (state.menuactive || state.paused);
    if (recorder !== null && !stopped) recorder.write(cmd);
  };

  const collect = (): void => {
    if (replay === null) input.I_CollectInput(!inPlay());
  };

  const setFocus = (focused: boolean): void => {
    if (replay !== null) return;
    if (!focused && inPlay()) menu.M_StartControlPanel();
    input.I_SetMouseCapture(focused && options.mouse !== false && inPlay());
  };

  const tic = (): void => {
    for (
      let event = input.I_NextEvent();
      event !== null;
      event = input.I_NextEvent()
    ) respond(event);
    if (menu.isQuitRequested()) quit = true;
    if (quit) return;
    menu.M_Ticker();

    if (wiping) {
      wiping = !engine.v_video.WipeDoMelt(1);
      return;
    }

    // before the engine's tic, which also sets the player's eyes to the right
    // height in a demo's first frame
    if (advance) advanceTitle();
    game.G_Ticker(command);
    if (state.gamestate === GS.LEVEL) engine.am_map.AM_Ticker();
    else if (state.gamestate === GS.DEMOSCREEN && !menu.isMenuActive()) {
      pageTics -= 1;
      if (pageTics < 0) advance = true;
    }
    if (state.demoplayback && game.G_DemoEnded()) {
      state.demoplayback = false;
      advance = true;
    }
    if (!state.paused) platformSound.I_PauseSong(false);

    if (state.gamestate !== shownState || levelLoaded) {
      shownState = state.gamestate;
      levelLoaded = false;
      engine.v_video.WipeStart();
      drawPicture();
      engine.v_video.WipeEndCapture();
      engine.v_video.WipeInitMelt();
      wiping = true;
    }
  };

  // --- drawing -------------------------------------------------------------

  let border = null;

  // the frame around a view smaller than the screen
  const drawBorder = (): void => {
    const width = 320;
    const height = 168;
    const viewWidth = renderer.getViewwidth();
    const viewHeight = renderer.getViewheight();
    if (viewWidth === width) return;
    const left = engine.r_draw.getViewwindowx();
    const top = engine.r_draw.getViewwindowy();
    if (border === null) {
      const flat = wad.W_CacheLumpName("FLOOR7_2");
      border = new Uint8Array(width * height);
      for (let y = 0; y < height; y += 1) {
        const row = flat.subarray((y & 63) * 64, (y & 63) * 64 + 64);
        for (let x = 0; x < width; x += 64) border.set(row, y * width + x);
      }
    }
    const screen = engine.v_video.screens[0];
    for (let y = 0; y < height; y += 1) {
      const row = y * width;
      if (y < top || y >= top + viewHeight) {
        screen.set(border.subarray(row, row + width), row);
        continue;
      }
      screen.set(border.subarray(row, row + left), row);
      const right = row + left + viewWidth;
      screen.set(border.subarray(right, row + width), right);
    }
    const patch = (x: number, y: number, name: string): void =>
      engine.v_video.V_DrawPatch(x, y, 0, wad.W_CacheLumpName(name));
    for (let x = 0; x < viewWidth; x += 8) {
      patch(left + x, top - 8, "BRDR_T");
      patch(left + x, top + viewHeight, "BRDR_B");
    }
    for (let y = 0; y < viewHeight; y += 8) {
      patch(left - 8, top + y, "BRDR_L");
      patch(left + viewWidth, top + y, "BRDR_R");
    }
    patch(left - 8, top - 8, "BRDR_TL");
    patch(left + viewWidth, top - 8, "BRDR_TR");
    patch(left - 8, top + viewHeight, "BRDR_BL");
    patch(left + viewWidth, top + viewHeight, "BRDR_BR");
  };

  function drawPicture(): void {
    if (state.gamestate === GS.LEVEL) {
      if (state.automapactive) engine.am_map.AM_Drawer();
      else {
        renderer.R_RenderPlayerView(player());
        drawBorder();
      }
      if (renderer.getViewheight() !== 200 || state.automapactive) {
        engine.st_stuff.ST_Drawer();
      }
      engine.hu_stuff.HU_Drawer();
      if (state.paused) {
        const pause = wad.W_CacheLumpName("M_PAUSE");
        engine.v_video.V_DrawPatch(126, 4, 0, pause);
      }
    } else if (state.gamestate === GS.INTERMISSION) {
      engine.wi_stuff.WI_Drawer();
    } else if (state.gamestate === GS.FINALE) {
      engine.f_finale.F_Drawer();
    } else {
      engine.v_video.V_DrawPatch(0, 0, 0, wad.W_CacheLumpName(page));
    }
  }

  const draw = (): void => {
    if (!wiping) {
      drawPicture();
      if (state.gamestate === GS.LEVEL) engine.st_stuff.ST_doPaletteStuff();
      else video.I_SetPalette(0);
      menu.M_Drawer();
    }
    video.I_FinishUpdate();
  };

  // --- start and end -------------------------------------------------------

  const start = replay ?? options;
  if (start.episode !== undefined) {
    const skill = replay === null ? (options.skill ?? 3) - 1 : replay.skill;
    game.G_InitNew(skill, start.episode, start.map ?? 1);
    if (options.record) {
      recorder = createRecorder(skill, start.episode, start.map ?? 1);
    }
  } else startTitle();

  return {
    collect,
    tic,
    draw,
    setFocus,
    updateSound: (): void => {
      sound.S_UpdateSounds();
      platformSound.I_UpdateSound();
    },
    isFinished: (): boolean => quit,
    shutdown: (): void => {
      if (recorder !== null) options.record(recorder.finish());
      if (replay === null) {
        storage.writeConfig(engine.m_config.serializeConfig());
      }
      platformSound.I_ShutdownSound();
      video.I_ShutdownGraphics();
    },
  };
};
