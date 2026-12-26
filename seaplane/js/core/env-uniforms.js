'use strict';
/* js/core/env-uniforms.js: The environment block. sim.env (sky, fog, light) is copied once per frame into one uniform
   block, `EnvBlock`, that every shader of the game reads, so features only have to change values in sim.env.

   How every material gets it: the block is one uniform buffer on the GPU. Babylon.js's own materials read it through
   the plugin of js/core/world-effects.js, which every material is born with; the game's own shaders are made by
   envShader (there too). The GLSL side (ENV_GLSL) declares the block and gives every value a name. */

/* Layout of the block: name -> [slot, components]. A slot is one vec4. */
const ENV_FIELDS = {
  SUN_DIR: [0, 'xyz'], // unit vector toward the sun
  SUN_ABOVE: [0, 'w'], // 1 by day, falling to 0 as the sun goes below the horizon
  SUN_COLOR: [1, 'xyz'], // sun disc, its glow and the glitter on the water
  CLOUD_EDGE: [1, 'w'], // cloud noise level where clouds begin (lower = more cloud)
  SKY_ZENITH: [2, 'xyz'],
  HORIZON_GLOW: [2, 'w'], // strength of the wide sunward glow along the horizon
  SKY_MID: [3, 'xyz'],
  OVERCAST: [3, 'w'], // 0..1 how much of a closed cloud deck the cloudless sky lookups show
  SKY_HORIZON: [4, 'xyz'],
  SKY_FOG: [4, 'w'], // fog density beyond a clear day's haze, laid over the sky dome
  SUN_HAZE: [5, 'xyz'], // haze colour looking toward the sun
  CLOUD_SHADOW: [5, 'w'], // share of the direct light a cloud takes away
  FOG_COLOR: [6, 'xyz'],
  FOG_DENSITY: [6, 'w'], // extinction per metre at sea level
  CLOUD_LIT: [7, 'xyz'],
  FOG_FALLOFF: [7, 'w'], // 1/m: fog thins with height as exp(-y * falloff)
  CLOUD_SHADE: [8, 'xyz'],
  LIGHT: [9, 'xyz'], // light on unlit surfaces (water body, foam, spray) relative to the default day
  CLOUD_SLANT: [10, 'xy'], // metres a cloud shadow shifts per metre of height below the cloud
  // the fill light of sky and ground on matt surfaces facing up and down, strength included
  AMBIENT_SKY: [11, 'xyz'],
  AMBIENT_GROUND: [12, 'xyz'],
  CLOUD_SHIFT: [13, 'xy'], // how far the clouds have drifted (m)
  /* What a shader calls a world position is relative to the eye (renderer.js: large world rendering); the eye's own
     place is added where the true place matters (noise, waves, height). It differs from pass to pass: envBufferFor. */
  EYE: [14, 'xyz'],
  TIME: [14, 'w'], // the shaders' clock (s)
};
const ENV_SLOT_COUNT = 15;
const ENV_BLOCK = new Float32Array(ENV_SLOT_COUNT * 4);

/* Index of the first component of every field in ENV_BLOCK, e.g. ENV_AT.SUN_DIR. */
const ENV_AT = {};
for (const name in ENV_FIELDS) {
  const [slot, components] = ENV_FIELDS[name];
  ENV_AT[name] = slot * 4 + 'xyzw'.indexOf(components[0]);
}

/* GLSL: the uniform block and a readable name for every value, e.g. ENV_SUN_DIR. */
const ENV_GLSL = [
  '#ifndef ENV_DEFINED',
  '#define ENV_DEFINED',
  `layout(std140,column_major) uniform EnvBlock{vec4 uEnv[${ENV_SLOT_COUNT}];};`,
  ...Object.keys(ENV_FIELDS).map(name => `#define ENV_${name} uEnv[${ENV_FIELDS[name][0]}].${ENV_FIELDS[name][1]}`),
  '#endif',
  '',
].join('\n');

/* ---- values worked out from sim.env once per frame, for the block and for the lights ---- */
const SUN_HORIZON_FADE = { below: -0.05, above: 0.02 }; // sun height (sine) over which its direct light fades in
const LIGHT_MIN_ELEVATION = 0.10; // the direct light and its shadows never come from lower than this (sine)
const CLOUD_SLANT_MIN_ELEVATION = 0.25; // cloud shadows are projected as if the sun were at least this high (sine)
const CLOUD_EDGE_AT_HALF_COVER = 0.53; // noise level where clouds begin at cloudCover 0.5 (the original sky)
const CLOUD_EDGE_PER_COVER = 0.8; // how far that level moves between cloudCover 0 and 1
const CLOUD_SHADOW_STRENGTH = 0.62;
const OVERCAST_COVER = { from: 0.55, full: 0.95 }; // cloudCover range over which cloudless lookups turn into a cloud deck
const SKY_CLEAR_FOG_DENSITY = 0.00025; // the sky colours already contain this much haze; only denser fog veils the sky
const UNLIT_SUN_SHARE = 0.35; // weight of the direct sun against the sky light on water, foam and spray
const FOG_FALLOFF_MIN = 1e-5; // 1/m; keeps the height integral of the fog well defined

const ENV_STATE = {
  sunDir: new Vec3(0, 1, 0), // unit vector toward the sun
  lightDir: new Vec3(0, 1, 0), // where the direct light comes from: the sun, kept a little above the horizon
  sunAbove: 1, // 1 by day .. 0 sun below the horizon
  directShare: 1, // direct light relative to the default day, 0..1: how dark a cast shadow is
  light: { r: 1, g: 1, b: 1 }, // light on unlit surfaces relative to the default day
};
const DEFAULT_SKY = window.SeaplaneApi.createEnv().sky;
const DEFAULT_UNLIT = unlitLight(DEFAULT_SKY, 1, { r: 0, g: 0, b: 0 });
const DEFAULT_DIRECT = directLightLevel(DEFAULT_SKY, 1);

function finiteOr(value, fallback) {
  return value === value && value !== Infinity && value !== -Infinity ? value : fallback;
}

/* Light reaching water, foam and spray, which are not lit by the scene lights: part sun, part sky. */
function unlitLight(sky, sunAbove, out) {
  const sunPart = UNLIT_SUN_SHARE * sky.sunLightIntensity * sunAbove;
  out.r = sunPart * sky.sunLightColor.r + sky.ambient * sky.ambientSkyColor.r;
  out.g = sunPart * sky.sunLightColor.g + sky.ambient * sky.ambientSkyColor.g;
  out.b = sunPart * sky.sunLightColor.b + sky.ambient * sky.ambientSkyColor.b;
  return out;
}

function directLightLevel(sky, sunAbove) {
  const c = sky.sunLightColor;
  return sky.sunLightIntensity * sunAbove * (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b);
}

/* Sun direction (unit length), the direction used for lighting and shadows, and the horizon fade. */
function updateSunState(sky) {
  const d = sky.sunDir;
  const length = Math.hypot(d.x, d.y, d.z);
  if (length > 1e-6 && length < Infinity) ENV_STATE.sunDir.set(d.x / length, d.y / length, d.z / length);
  const sun = ENV_STATE.sunDir;
  ENV_STATE.sunAbove = smooth(SUN_HORIZON_FADE.below, SUN_HORIZON_FADE.above, sun.y);
  ENV_STATE.lightDir.set(sun.x, Math.max(sun.y, LIGHT_MIN_ELEVATION), sun.z).normalize();
}

function updateLightState(sky) {
  const light = unlitLight(sky, ENV_STATE.sunAbove, ENV_STATE.light);
  light.r = finiteOr(light.r / DEFAULT_UNLIT.r, 1);
  light.g = finiteOr(light.g / DEFAULT_UNLIT.g, 1);
  light.b = finiteOr(light.b / DEFAULT_UNLIT.b, 1);
  ENV_STATE.directShare = clamp(finiteOr(directLightLevel(sky, ENV_STATE.sunAbove) / DEFAULT_DIRECT, 1), 0, 1);
}

function setEnv3(at, x, y, z) {
  ENV_BLOCK[at] = x;
  ENV_BLOCK[at + 1] = y;
  ENV_BLOCK[at + 2] = z;
}

function setEnvColor(at, color) {
  setEnv3(at, color.r, color.g, color.b);
}

function writeSkyToBlock(sky) {
  const sun = ENV_STATE.sunDir;
  setEnv3(ENV_AT.SUN_DIR, sun.x, sun.y, sun.z);
  ENV_BLOCK[ENV_AT.SUN_ABOVE] = ENV_STATE.sunAbove;
  setEnvColor(ENV_AT.SUN_COLOR, sky.sunColor);
  setEnvColor(ENV_AT.SKY_ZENITH, sky.zenithColor);
  setEnvColor(ENV_AT.SKY_MID, sky.midColor);
  setEnvColor(ENV_AT.SKY_HORIZON, sky.horizonColor);
  setEnvColor(ENV_AT.SUN_HAZE, sky.sunHazeColor);
  ENV_BLOCK[ENV_AT.HORIZON_GLOW] = clamp(finiteOr(sky.horizonGlow, 0), 0, 1);
  setEnv3(ENV_AT.LIGHT, ENV_STATE.light.r, ENV_STATE.light.g, ENV_STATE.light.b);
}

function writeCloudsToBlock(sky) {
  const cover = clamp(finiteOr(sky.cloudCover, 0.5), 0, 1);
  const sun = ENV_STATE.sunDir;
  const slant = 1 / Math.max(sun.y, CLOUD_SLANT_MIN_ELEVATION);
  ENV_BLOCK[ENV_AT.CLOUD_EDGE] = CLOUD_EDGE_AT_HALF_COVER - (cover - 0.5) * CLOUD_EDGE_PER_COVER;
  ENV_BLOCK[ENV_AT.OVERCAST] = smooth(OVERCAST_COVER.from, OVERCAST_COVER.full, cover);
  ENV_BLOCK[ENV_AT.CLOUD_SHADOW] = CLOUD_SHADOW_STRENGTH * ENV_STATE.sunAbove;
  ENV_BLOCK[ENV_AT.CLOUD_SLANT] = sun.x * slant;
  ENV_BLOCK[ENV_AT.CLOUD_SLANT + 1] = sun.z * slant;
  setEnvColor(ENV_AT.CLOUD_LIT, sky.cloudLitColor);
  setEnvColor(ENV_AT.CLOUD_SHADE, sky.cloudShadeColor);
}

function writeFogToBlock(fog) {
  const density = Math.max(finiteOr(fog.density, 0), 0);
  setEnvColor(ENV_AT.FOG_COLOR, fog.color);
  ENV_BLOCK[ENV_AT.FOG_DENSITY] = density;
  ENV_BLOCK[ENV_AT.FOG_FALLOFF] = Math.max(finiteOr(fog.heightFalloff, FOG_FALLOFF_MIN), FOG_FALLOFF_MIN);
  ENV_BLOCK[ENV_AT.SKY_FOG] = Math.max(density - SKY_CLEAR_FOG_DENSITY, 0);
}

function writeAmbientToBlock(sky) {
  const strength = Math.max(finiteOr(sky.ambient, 0), 0);
  const above = sky.ambientSkyColor;
  const below = sky.ambientGroundColor;
  setEnv3(ENV_AT.AMBIENT_SKY, above.r * strength, above.g * strength, above.b * strength);
  setEnv3(ENV_AT.AMBIENT_GROUND, below.r * strength, below.g * strength, below.b * strength);
}

/* Copies sim.env.sky and sim.env.fog into ENV_STATE and the uniform block. Allocates nothing. */
function applyEnvUniforms(env) {
  updateSunState(env.sky);
  updateLightState(env.sky);
  writeSkyToBlock(env.sky);
  writeCloudsToBlock(env.sky);
  writeAmbientToBlock(env.sky);
  writeFogToBlock(env.fog);
  ENV_BLOCK[ENV_AT.CLOUD_SHIFT] = SHADER_CLOCK.cloudX;
  ENV_BLOCK[ENV_AT.CLOUD_SHIFT + 1] = SHADER_CLOCK.cloudZ;
  ENV_BLOCK[ENV_AT.TIME] = SHADER_CLOCK.timeS;
}

/* ---- the block on the GPU: one buffer for the view as seen and one for the view mirrored in the water, whose eye is
   the mirrored one ---- */
const ENV_BUFFERS = ['view', 'mirror'].map(name => {
  const buffer = new BABYLON.UniformBuffer(engine, undefined, true, 'EnvBlock ' + name);
  buffer.addUniform('uEnv', 4, ENV_SLOT_COUNT);
  buffer.create();
  return buffer;
});
const ENV_PASS = { mirrored: false }; // which view is being drawn now (postfx.js)
const _envCopy = new Float32Array(ENV_BLOCK.length);

/* Sends the block to the GPU for a view from (x, y, z). Before each pass that draws the world. */
function sendEnvBlock(mirrored, x, y, z) {
  _envCopy.set(ENV_BLOCK);
  _envCopy[ENV_AT.EYE] = x;
  _envCopy[ENV_AT.EYE + 1] = y;
  _envCopy[ENV_AT.EYE + 2] = z;
  const buffer = ENV_BUFFERS[mirrored ? 1 : 0];
  buffer.updateArray('uEnv', _envCopy);
  buffer.update();
}

/* Gives a shader program the block of the pass being drawn. */
function bindEnvBlock(effect) {
  effect.bindUniformBuffer(ENV_BUFFERS[ENV_PASS.mirrored ? 1 : 0].getBuffer(), 'EnvBlock');
}
