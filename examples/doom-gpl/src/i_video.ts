// SPDX-License-Identifier: GPL-2.0-only

import {
  BLACK,
  BeginDrawing,
  BeginShaderMode,
  ClearBackground,
  CloseWindow,
  DrawFPS,
  DrawTexturePro,
  EndDrawing,
  EndShaderMode,
  ExportImage,
  FLAG_WINDOW_HIDDEN,
  FLAG_WINDOW_HIGHDPI,
  FLAG_WINDOW_RESIZABLE,
  GenImageColor,
  GetScreenHeight,
  GetScreenWidth,
  GetShaderLocation,
  ImageFormat,
  InitWindow,
  IsShaderValid,
  IsTextureValid,
  LoadImageFromScreen,
  LoadShaderFromMemory,
  LoadTextureFromImage,
  PIXELFORMAT_UNCOMPRESSED_GRAYSCALE,
  PIXELFORMAT_UNCOMPRESSED_R8G8B8A8,
  Rectangle,
  SetConfigFlags,
  SetShaderValueTexture,
  SetExitKey,
  SetTextureFilter,
  SetWindowMinSize,
  TEXTURE_FILTER_POINT,
  ToggleBorderlessWindowed,
  UnloadImage,
  UnloadShader,
  UnloadTexture,
  UpdateTexture,
  Vector2,
  WHITE,
  closeRaylib,
} from "../../../bindings/raylib.ts";
import {
  expandIndexedFrame,
  packPaletteBytes,
} from "./palette.ts";

const sourceWidth = 320;
const sourceHeight = 200;
const rgba = new Uint8Array(sourceWidth * sourceHeight * 4);
const rgba32 = new Uint32Array(rgba.buffer);
const packedPaletteBytes = new Uint8Array(256 * 4);
const packedPalette = new Uint32Array(packedPaletteBytes.buffer);
const vertexShaderSource = `#version 330
in vec3 vertexPosition;
in vec2 vertexTexCoord;
in vec4 vertexColor;
out vec2 fragTexCoord;
out vec4 fragColor;
uniform mat4 mvp;
void main() {
  fragTexCoord = vertexTexCoord;
  fragColor = vertexColor;
  gl_Position = mvp*vec4(vertexPosition, 1.0);
}`;
const fragmentShaderSource = `#version 330
in vec2 fragTexCoord;
in vec4 fragColor;
out vec4 finalColor;
uniform sampler2D texture0;
uniform sampler2D paletteTexture;
uniform vec4 colDiffuse;
const vec2 sourceSize = vec2(320.0, 200.0);
vec4 colourAt(vec2 pixel) {
  float index = floor(texture(texture0, pixel/sourceSize).r*255.0 + 0.5);
  return texture(paletteTexture, vec2((index + 0.5)/256.0, 0.5));
}
void main() {
  // The palette is looked up before filtering, and only the screen pixels on
  // an edge between two source pixels are blended: sharp at any window size.
  vec2 pixel = fragTexCoord*sourceSize;
  vec2 edge = floor(pixel + 0.5);
  vec2 blend = clamp((pixel - edge)/fwidth(pixel) + 0.5, 0.0, 1.0);
  vec2 low = max(edge - 0.5, 0.5);
  vec2 high = min(edge + 0.5, sourceSize - 0.5);
  vec4 top = mix(colourAt(low), colourAt(vec2(high.x, low.y)), blend.x);
  vec4 bottom = mix(colourAt(vec2(low.x, high.y)), colourAt(high), blend.x);
  finalColor = mix(top, bottom, blend.y)*colDiffuse*fragColor;
}`;
const origin = Vector2.create({ x: 0, y: 0 });
const source = Rectangle.create({
  x: 0,
  y: 0,
  width: sourceWidth,
  height: sourceHeight,
});

let video = null;
let playpal = null;
let paletteIndex = 0;
let packedPaletteIndex = -1;
let uploadedPaletteIndex = -1;
let indexedTexture = null;
let paletteTexture = null;
let rgbaTexture = null;
let shader = null;
let paletteLocation = -1;
let indexedShaderActive = false;
let initialized = false;
let aspect = 4 / 3;
let showRate = false;
let hidden = false;

const refreshPackedPalette = (): void => {
  if (playpal === null || packedPaletteIndex === paletteIndex) return;
  packPaletteBytes(playpal, paletteIndex, packedPaletteBytes);
  packedPaletteIndex = paletteIndex;
};

const createTexture = (
  width: number,
  height: number,
  format: number,
) => {
  const image = GenImageColor(width, height, BLACK);
  if (format !== PIXELFORMAT_UNCOMPRESSED_R8G8B8A8) {
    ImageFormat(image, format);
  }
  const created = LoadTextureFromImage(image);
  UnloadImage(image);
  SetTextureFilter(created, TEXTURE_FILTER_POINT);
  return created;
};

const unloadTexture = (texture): void => {
  if (texture !== null && IsTextureValid(texture)) UnloadTexture(texture);
};

const initializeRgbaFallback = (): void => {
  rgbaTexture = createTexture(
    sourceWidth,
    sourceHeight,
    PIXELFORMAT_UNCOMPRESSED_R8G8B8A8,
  );
  indexedShaderActive = false;
};

const initializeIndexedShader = (): boolean => {
  shader = LoadShaderFromMemory(vertexShaderSource, fragmentShaderSource);
  if (!IsShaderValid(shader)) return false;

  paletteLocation = GetShaderLocation(shader, "paletteTexture");
  if (paletteLocation < 0) return false;

  indexedTexture = createTexture(
    sourceWidth,
    sourceHeight,
    PIXELFORMAT_UNCOMPRESSED_GRAYSCALE,
  );
  paletteTexture = createTexture(
    256,
    1,
    PIXELFORMAT_UNCOMPRESSED_R8G8B8A8,
  );

  if (
    !IsTextureValid(indexedTexture) ||
    !IsTextureValid(paletteTexture)
  ) {
    unloadTexture(indexedTexture);
    unloadTexture(paletteTexture);
    indexedTexture = null;
    paletteTexture = null;
    return false;
  }

  uploadedPaletteIndex = -1;
  indexedShaderActive = true;
  return true;
};

// Every GocciaScript release from 0.18.0 to 0.23.0 runs scripts beside the
// main thread, where macOS lets no program open a window: AppKit would end the
// process with SIGTRAP and without a word.
const requireWindowThread = (): void => {
  if (FFI.suffix !== ".dylib") return;
  const system = FFI.open("/usr/lib/libSystem.B.dylib");
  const isMainThread = system.bind("pthread_main_np", {
    args: [],
    returns: "i32",
  })() !== 0;
  system.close();
  if (!isMainThread) {
    throw new Error(
      "This GocciaScript release cannot open a window on macOS. See " +
        "https://github.com/frostney/GocciaScript-Raylib#windows-on-macos",
    );
  }
};

/**
 * Opens the window. DOOM's 320x200 picture was made for 4:3 screens, so its
 * pixels are taller than wide; pass 16 / 10 for square ones.
 */
const I_InitGraphics = (options = {}): void => {
  if (initialized) return;
  requireWindowThread();
  aspect = options.aspect ?? 4 / 3;
  hidden = options.hidden === true;
  const width = options.width ?? 960;
  const height = options.height ?? Math.round(width / aspect);
  SetConfigFlags(
    FLAG_WINDOW_RESIZABLE | FLAG_WINDOW_HIGHDPI |
      (hidden ? FLAG_WINDOW_HIDDEN : 0),
  );
  InitWindow(width, height, "DOOM in GocciaScript");
  SetWindowMinSize(sourceWidth, sourceHeight);
  SetExitKey(0);
  if (options.shader === false || !initializeIndexedShader()) {
    initializeRgbaFallback();
  }
  if (options.fullscreen === true) ToggleBorderlessWindowed();
  console.log(
    `DOOM display path: ${
      indexedShaderActive ? "indexed texture shader" : "RGBA fallback"
    }`,
  );
  initialized = true;
};

const I_RegisterPlaypal = (paletteBytes: Uint8Array): void => {
  playpal = paletteBytes;
  packedPaletteIndex = -1;
  uploadedPaletteIndex = -1;
  refreshPackedPalette();
};

const I_SetPalette = (nextPalette: number): void => {
  paletteIndex = nextPalette;
  refreshPackedPalette();
};

/** The largest rectangle of the picture's shape in the window. */
const pictureArea = () => {
  const windowWidth = GetScreenWidth();
  const windowHeight = GetScreenHeight();
  const width = Math.min(windowWidth, Math.round(windowHeight * aspect));
  const height = Math.min(windowHeight, Math.round(windowWidth / aspect));
  return Rectangle.create({
    x: Math.floor((windowWidth - width) / 2),
    y: Math.floor((windowHeight - height) / 2),
    width,
    height,
  });
};

const I_FinishUpdate = (): void => {
  const indexed = video.screens[0];

  if (indexedShaderActive) {
    UpdateTexture(indexedTexture, indexed);
    if (uploadedPaletteIndex !== packedPaletteIndex) {
      UpdateTexture(paletteTexture, packedPaletteBytes);
      uploadedPaletteIndex = packedPaletteIndex;
    }
  } else {
    expandIndexedFrame(indexed, packedPalette, rgba32);
    UpdateTexture(rgbaTexture, rgba);
  }

  const area = pictureArea();
  BeginDrawing();
  ClearBackground(BLACK);
  if (indexedShaderActive) {
    BeginShaderMode(shader);
    SetShaderValueTexture(shader, paletteLocation, paletteTexture);
    DrawTexturePro(indexedTexture, source, area, origin, 0, WHITE);
    EndShaderMode();
  } else {
    DrawTexturePro(rgbaTexture, source, area, origin, 0, WHITE);
  }
  if (showRate) DrawFPS(8, 8);
  EndDrawing();
};

/**
 * Writes what the window shows to a PNG file at the window's own pixel size.
 * raylib 6.2's TakeScreenshot scales twice on a high-DPI display.
 */
const I_SaveScreenshot = (path: string): void => {
  const image = LoadImageFromScreen();
  ExportImage(image, path);
  UnloadImage(image);
};

const I_ShutdownGraphics = (): void => {
  if (!initialized) return;
  unloadTexture(indexedTexture);
  unloadTexture(paletteTexture);
  unloadTexture(rgbaTexture);
  if (shader !== null && IsShaderValid(shader)) UnloadShader(shader);
  indexedTexture = null;
  paletteTexture = null;
  rgbaTexture = null;
  shader = null;
  CloseWindow();
  closeRaylib();
  initialized = false;
};

export default {
  I_InitGraphics,
  I_RegisterPlaypal,
  I_SetPalette,
  I_FinishUpdate,
  I_SaveScreenshot,
  I_ShutdownGraphics,
  I_ToggleFullscreen: (): void => {
    if (!hidden) ToggleBorderlessWindowed();
  },
  I_ToggleRate: (): void => {
    showRate = !showRate;
  },
  init: (modules): void => {
    video = modules.v_video;
  },
};
