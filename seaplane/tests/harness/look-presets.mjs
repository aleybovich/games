// Camera views and environment presets for the look book (tests/harness/lookbook.mjs)
// and the rendering tests. A preset is a partial copy of sim.env: what it names is
// written over the defaults. A view is an argument for sim.debug.reset().

export const LOOK_VIEWS = {
  water: { x: 0, z: 0, headingDeg: 0 }, // afloat at home, looking north
  'air-sun': { x: 0, z: 0, headingDeg: 323, y: 250, speed: 45 }, // airborne, toward the default sun
  'air-back': { x: 0, z: 0, headingDeg: 143, y: 250, speed: 45 }, // airborne, sun behind
  high: { x: 0, z: 0, headingDeg: 40, y: 900, speed: 45 }, // high above the fjords
};

export const LOOK_PRESETS = {
  default: {},
};
