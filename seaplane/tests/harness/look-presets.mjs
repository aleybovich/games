// Camera views and environment presets for the look book (tests/harness/lookbook.mjs)
// and the rendering tests. A preset is a partial copy of sim.env: what it names is
// written over the defaults. A view is an argument for sim.debug.reset().
//
// The presets are also worked examples for features that drive sim.env (time of day,
// weather, wind): every one of them was looked at on Fast and High graphics.
// The wind-* presets are the sea that Waves: Real settles to in each wind band, computed from
// the wind feature's own tables (js/features/wind/config.js SEA), so they follow any retuning.
import { seaTarget, writeWindDirection } from '../../js/features/wind/sea-model.js';

export const LOOK_VIEWS = {
  water: { x: 0, z: 0, headingDeg: 0 }, // afloat at home, looking north
  'air-sun': { x: 0, z: 0, headingDeg: 323, y: 250, speed: 45 }, // airborne, toward the default sun
  'air-back': { x: 0, z: 0, headingDeg: 143, y: 250, speed: 45 }, // airborne, sun behind
  high: { x: 0, z: 0, headingDeg: 40, y: 900, speed: 45 }, // high above the fjords
  west: { x: 0, z: 0, headingDeg: 285, y: 120, speed: 45 }, // low, toward the evening sun of the presets
  lee: { x: 900, z: 900, headingDeg: 315, y: 350, speed: 45 }, // over the home bay, looking at its western shore
  open: { x: 1200, z: -500, headingDeg: 0 }, // afloat on open water east of home, out of the lee of a westerly
  'air-1500': { x: 0, z: 0, headingDeg: 40, y: 457, speed: 45 }, // 1,500 ft, where a pilot reads the wind off the water
};

/** The settled sea of Waves: Real in a wind of speedKt from fromDeg, as a preset. */
function windOnTheWater(speedKt, fromDeg) {
  const sea = seaTarget('real', speedKt, {});
  writeWindDirection(fromDeg, speedKt, sea);
  return { sea };
}

const WESTERLY_DEG = 285; // the direction of the windy preset: over the home bay toward its eastern shore

const EVENING_SUN = { x: -0.80, z: -0.45 }; // the evening presets put the sun in the west-north-west

export const LOOK_PRESETS = {
  default: {},

  // sun about 8 degrees up: warm light, long shadows, a glowing band toward the sun
  golden: {
    sky: {
      sunDir: { ...EVENING_SUN, y: 0.14 },
      sunColor: { r: 1.0, g: 0.62, b: 0.32 },
      sunLightColor: { r: 1.0, g: 0.72, b: 0.45 },
      sunLightIntensity: 2.2,
      zenithColor: { r: 0.06, g: 0.13, b: 0.36 },
      midColor: { r: 0.20, g: 0.30, b: 0.52 },
      horizonColor: { r: 0.62, g: 0.58, b: 0.60 },
      sunHazeColor: { r: 1.0, g: 0.62, b: 0.30 },
      horizonGlow: 0.45,
      cloudLitColor: { r: 1.25, g: 0.95, b: 0.70 },
      cloudShadeColor: { r: 0.36, g: 0.34, b: 0.44 },
      ambient: 0.45,
      ambientSkyColor: { r: 0.50, g: 0.55, b: 0.75 },
      ambientGroundColor: { r: 0.30, g: 0.24, b: 0.18 },
      daylight: 0.8,
    },
    fog: { color: { r: 0.62, g: 0.58, b: 0.60 } },
  },

  // sun on the horizon
  dusk: {
    sky: {
      sunDir: { ...EVENING_SUN, y: 0.012 },
      sunColor: { r: 1.0, g: 0.42, b: 0.16 },
      sunLightColor: { r: 1.0, g: 0.55, b: 0.32 },
      sunLightIntensity: 1.0,
      zenithColor: { r: 0.04, g: 0.08, b: 0.24 },
      midColor: { r: 0.16, g: 0.20, b: 0.38 },
      horizonColor: { r: 0.42, g: 0.36, b: 0.44 },
      sunHazeColor: { r: 1.0, g: 0.48, b: 0.20 },
      horizonGlow: 0.7,
      cloudLitColor: { r: 0.95, g: 0.55, b: 0.42 },
      cloudShadeColor: { r: 0.20, g: 0.20, b: 0.30 },
      ambient: 0.36,
      ambientSkyColor: { r: 0.42, g: 0.45, b: 0.70 },
      ambientGroundColor: { r: 0.22, g: 0.18, b: 0.16 },
      daylight: 0.45,
    },
    fog: { color: { r: 0.40, g: 0.36, b: 0.44 } },
  },

  // sun four degrees below the horizon: no direct light, a band of afterglow
  twilight: {
    sky: {
      sunDir: { ...EVENING_SUN, y: -0.065 },
      sunColor: { r: 0.5, g: 0.18, b: 0.08 },
      sunLightColor: { r: 1.0, g: 0.55, b: 0.32 },
      sunLightIntensity: 0.6,
      zenithColor: { r: 0.012, g: 0.024, b: 0.085 },
      midColor: { r: 0.04, g: 0.07, b: 0.17 },
      horizonColor: { r: 0.13, g: 0.14, b: 0.24 },
      sunHazeColor: { r: 0.75, g: 0.30, b: 0.14 },
      horizonGlow: 0.8,
      cloudLitColor: { r: 0.20, g: 0.16, b: 0.20 },
      cloudShadeColor: { r: 0.05, g: 0.06, b: 0.10 },
      ambient: 0.16,
      ambientSkyColor: { r: 0.30, g: 0.38, b: 0.70 },
      ambientGroundColor: { r: 0.10, g: 0.10, b: 0.14 },
      daylight: 0.15,
    },
    fog: { color: { r: 0.10, g: 0.11, b: 0.19 } },
  },

  // a closed grey deck: flat light, soft shadows, a little more haze
  overcast: {
    sky: {
      cloudCover: 0.95,
      sunColor: { r: 0.30, g: 0.28, b: 0.26 },
      sunLightIntensity: 0.9,
      zenithColor: { r: 0.30, g: 0.34, b: 0.40 },
      midColor: { r: 0.40, g: 0.44, b: 0.50 },
      horizonColor: { r: 0.56, g: 0.60, b: 0.65 },
      sunHazeColor: { r: 0.62, g: 0.64, b: 0.66 },
      cloudLitColor: { r: 0.72, g: 0.74, b: 0.78 },
      cloudShadeColor: { r: 0.36, g: 0.38, b: 0.42 },
      ambient: 0.75,
      ambientSkyColor: { r: 0.62, g: 0.66, b: 0.72 },
      daylight: 0.8,
    },
    fog: { density: 0.0003, color: { r: 0.56, g: 0.60, b: 0.65 } },
  },

  // a fog bank that fills the fjords and leaves the ridges in the clear
  fogbank: {
    sky: { sunHazeColor: { r: 0.85, g: 0.82, b: 0.76 } },
    fog: { density: 0.006, heightFalloff: 1 / 60, color: { r: 0.70, g: 0.74, b: 0.78 } },
  },

  // dead calm: mirror-flat water
  glassy: {
    sea: { chop: 0, swellScale: 0.1 },
  },

  // a fresh westerly: rough water with whitecaps and foam lanes, calm in the lee of the land
  windy: {
    sea: { chop: 1.6, whitecaps: 0.7, swellScale: 1.5, windDirX: 1, windDirZ: 0.25 },
  },

  // the wind bands a pilot reads off the water (PLAN 1.1), each at a typical speed
  'wind-calm': windOnTheWater(1, WESTERLY_DEG), // 0-3 kt: glassy, a little ripple
  'wind-light': windOnTheWater(7, WESTERLY_DEG), // 4-10 kt: ripples, no whitecaps
  'wind-moderate': windOnTheWater(14, WESTERLY_DEG), // 11-16 kt: small waves, scattered whitecaps
  'wind-fresh': windOnTheWater(19, WESTERLY_DEG), // 17-21 kt: many whitecaps, streaks along the wind
  'wind-strong': windOnTheWater(25, WESTERLY_DEG), // 22 kt and more: foam everywhere
};

// ---- page-side helpers: each is passed to game.evaluate(), so it must be self-contained ----

/** Remembers the default fog density of this graphics quality and lets the environment map follow at once. */
export function prepareLook() {
  /* global ENV_MAP */
  window.__lookDefaultFogDensity = window.SeaplaneSim.env.fog.density;
  ENV_MAP.minIntervalS = 0;
}

/** Puts the aircraft (and so the chase camera) where the view says and lets terrain load. */
export async function placeView(view) {
  /* global camInit:writable */
  const sim = window.SeaplaneSim;
  sim.debug.reset(view);
  camInit = false; // the chase camera jumps to the new place instead of easing toward it
  await sim.debug.renderFrames(8);
}

/** Resets sim.env to its defaults, then applies a preset (a plain nested object). Needs prepareLook() first. */
export function applyPreset(preset) {
  const sim = window.SeaplaneSim;
  const assign = (target, source) => {
    for (const key of Object.keys(source)) {
      const value = source[key];
      if (value && typeof value === 'object' && target[key] && typeof target[key] === 'object') assign(target[key], value);
      else target[key] = value;
    }
  };
  const fresh = window.SeaplaneApi.createEnv();
  fresh.fog.density = window.__lookDefaultFogDensity;
  delete fresh.wind;
  delete fresh.shelterRule;
  assign(sim.env, fresh);
  assign(sim.env, preset);
}

/** Draws the final frames at a fixed cloud and tree-sway time, so that pictures can be compared. */
export async function settleFrame(clock) {
  /* global SHADER_CLOCK */
  const sim = window.SeaplaneSim;
  await sim.debug.renderFrames(3);
  Object.assign(SHADER_CLOCK, { timeS: clock, cloudX: -5 * clock, cloudZ: -1.8 * clock }); // where the still-air drift has carried the clouds by then
  await sim.debug.renderFrames(1);
}

/**
 * Draws one more frame, at cloud and tree-sway time `clock`, and reads the picture back from the
 * canvas on a coarse grid (row 0 is the bottom of the picture).
 * Returns { columns, rows, rgb: [r, g, b, r, g, b, ...] } with values 0..255.
 */
export function samplePicture(clock) {
  /* global engine, SHADER_CLOCK */
  const sim = window.SeaplaneSim;
  const grid = { columns: 22, rows: 12 };
  Object.assign(SHADER_CLOCK, { timeS: clock, cloudX: -5 * clock, cloudZ: -1.8 * clock });
  return new Promise(resolve => {
    const stop = sim.on('render', () => {
      stop();
      const gl = engine._gl;
      const width = gl.drawingBufferWidth;
      const height = gl.drawingBufferHeight;
      const pixels = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      const rgb = [];
      for (let row = 0; row < grid.rows; row++) {
        for (let column = 0; column < grid.columns; column++) {
          const x = Math.floor((column + 0.5) * width / grid.columns);
          const y = Math.floor((row + 0.5) * height / grid.rows);
          const at = (y * width + x) * 4;
          rgb.push(pixels[at], pixels[at + 1], pixels[at + 2]);
        }
      }
      resolve({ columns: grid.columns, rows: grid.rows, rgb });
    });
    sim.debug.renderFrames(1);
  });
}
