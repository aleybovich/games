// The sky's state for one moment (sun or moon, colours, haze) and the block of numbers every shader reads it from.
import { THREE } from './three.js';
import { clamp, lerp, smoothstep } from '../model/rng.js';
import { DEFAULT_MOOD, moodOf } from './moods.js';

export const ENV_SLOTS = 14;
/** One Float32Array shared by reference with every material, built-in ones included: write it, all of them see it. */
export const envBlock = new Float32Array(ENV_SLOTS * 4);

const LATITUDE = 46.6 * Math.PI / 180;
const DECLINATION = 15 * Math.PI / 180;     // late summer
const SOLAR_NOON_H = 13;
const MOON_DIR = new THREE.Vector3(-0.52, 0.50, 0.69).normalize();     // 30 degrees up in the south-west: in the view, not over it
const CLOUD_ALT_M = 2300;
const CLOUD_DEPTH_M = 700;                  // from the heaped clouds' bases to where their shadows are cast from
const SUN_POWER = 3.0;
const MOON_POWER = 0.16;
const DUSK_LIFT = 0.7;
const CLOSED_DECK = 0.5;              // of a mood's overcast: from here up the sky is closed
// of the sun's full power: below this its shadows cannot be told from the dusk, nor through a sky that is all
// cloud, and the shadow picture is not drawn
const SHADOWS_ABOVE = 0.08;
const DAY_EXPOSURE = 0.62, NIGHT_EXPOSURE = 4.2;
const MIST_DENSITY = 0.0011;                // mist at sea level, per metre: a few kilometres of view inside it
const MIST_FALLOFF = 1 / 32;                // and how fast it thins with height: the steppe stands out of it
// a closed deck by day, as shares of the clear horizon's brightness: darker toward the horizon, as heavy cloud is
const DECK_ZENITH = [0.33, 0.35, 0.39], DECK_HORIZON = [0.21, 0.235, 0.27];
const LUMA = [0.2126, 0.7152, 0.0722];

// sky colours (linear) at four sun heights; between them they blend
const KEYS = [
  { s: -0.22, zenith: [0.0035, 0.006, 0.016], horizon: [0.010, 0.015, 0.030] },
  { s: -0.07, zenith: [0.030, 0.050, 0.140], horizon: [0.300, 0.150, 0.110] },
  { s: 0.06, zenith: [0.110, 0.200, 0.480], horizon: [0.900, 0.520, 0.260] },
  { s: 0.32, zenith: [0.150, 0.330, 0.800], horizon: [0.600, 0.740, 0.950] },
];

export const env = {
  hour: 19.4,
  cloudCover: 0.42,
  haze: 1,
  sunDir: new THREE.Vector3(0, 1, 0),       // toward the key light: the sun by day, the moon by night
  sunColor: new THREE.Color(),
  zenith: new THREE.Color(), horizon: new THREE.Color(),
  ambientSky: new THREE.Color(), ambientGround: new THREE.Color(), glow: new THREE.Color(),
  night: 0,
  sunUp: true,                              // the key light is the sun (not the moon) and strong enough to throw shadows
  exposure: 1,
  fogDensity: 0.00005, fogFalloff: 1 / 1500,
  time: 0,
  cloudShift: new THREE.Vector2(),
  heliPos: new THREE.Vector3(0, -1e5, 0), heliRadius: 9,
  realSunDir: new THREE.Vector3(),
  // the weather (moods.js) and what it makes of the sky; engine/sky.js and engine/clouds.js read these
  mood: moodOf(DEFAULT_MOOD),
  cloudBaseM: CLOUD_ALT_M, highCloud: 0, overcast: 0, starlight: 1,
  mistDensity: 0, mistFalloff: MIST_FALLOFF,
  pixelRad: 0.0015,                         // the angle one pixel of the picture covers (game/loop.js sets it)
  cloudFog: 0,                              // per metre: the cloud the eye itself is in (engine/clouds.js sets it)
  moonDir: MOON_DIR, moonShow: 0,
  sunDisc: new THREE.Color(),               // the sun's own disc, as bright as it is seen
  cloudLightDir: new THREE.Vector3(0, 1, 0), cloudLight: new THREE.Color(),    // the key light two kilometres up
  highLight: new THREE.Color(),             // and nine kilometres up, where the sun sets later still
  balance: new THREE.Color(1, 1, 1), saturation: 1,
};

function sunDirection(hour, out) {
  const h = (hour - SOLAR_NOON_H) * 15 * Math.PI / 180;
  const up = Math.sin(LATITUDE) * Math.sin(DECLINATION) + Math.cos(LATITUDE) * Math.cos(DECLINATION) * Math.cos(h);
  const east = -Math.cos(DECLINATION) * Math.sin(h);
  const north = Math.cos(LATITUDE) * Math.sin(DECLINATION) - Math.sin(LATITUDE) * Math.cos(DECLINATION) * Math.cos(h);
  return out.set(east, up, -north).normalize();
}

function skyAt(sunHeight, zenith, horizon) {
  let i = 0;
  while (i < KEYS.length - 2 && sunHeight > KEYS[i + 1].s) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = smoothstep(a.s, b.s, sunHeight);
  zenith.setRGB(lerp(a.zenith[0], b.zenith[0], t), lerp(a.zenith[1], b.zenith[1], t), lerp(a.zenith[2], b.zenith[2], t));
  horizon.setRGB(lerp(a.horizon[0], b.horizon[0], t), lerp(a.horizon[1], b.horizon[1], t), lerp(a.horizon[2], b.horizon[2], t));
}

/** A closed deck takes the blue out of the sky: both colours go to greys that keep the hour's brightness. */
function closeSky(amount) {
  if (amount <= 0) return;
  const h = env.horizon;
  const light = h.r * LUMA[0] + h.g * LUMA[1] + h.b * LUMA[2];
  env.zenith.lerp(new THREE.Color(DECK_ZENITH[0] * light, DECK_ZENITH[1] * light, DECK_ZENITH[2] * light), amount);
  env.horizon.lerp(new THREE.Color(DECK_HORIZON[0] * light, DECK_HORIZON[1] * light, DECK_HORIZON[2] * light), amount);
}

/**
 * The light on the clouds. They stand high enough to keep the sun after the ground has lost it (and to have it
 * first at dawn), from below the horizon and so on their undersides; by night the moon has them.
 */
function lightAloft(s, moonPower, mood) {
  const through = Math.min(1, mood.sun);     // a closed deck over them leaves them as little as it leaves the ground
  const power = SUN_POWER * smoothstep(-0.10, 0.05, s) * through;
  const warm = smoothstep(0.0, 0.42, s);
  if (power >= moonPower) {
    env.cloudLightDir.copy(env.realSunDir);
    env.cloudLight.setRGB(1.0, lerp(0.36, 0.96, warm), lerp(0.17, 0.88, warm)).multiplyScalar(power);
  } else {
    env.cloudLightDir.copy(MOON_DIR);
    env.cloudLight.setRGB(0.55, 0.68, 1.0).multiplyScalar(moonPower);
  }
  const higher = smoothstep(-0.10, 0.22, s);
  env.highLight.setRGB(1.0, lerp(0.34, 0.95, higher), lerp(0.24, 0.90, higher))
    .multiplyScalar(SUN_POWER * 0.5 * smoothstep(-0.17, -0.02, s));
  // the disc itself: white and too bright to look at when high, a red ball in the haze when low
  const low = smoothstep(0.0, 0.26, s);
  env.sunDisc.setRGB(1.0, lerp(0.40, 0.90, low), lerp(0.14, 0.72, low)).multiplyScalar(lerp(9, 42, low) * (1 - env.overcast));
}

/** Sets the weather: a name from moods.js (a mission's `sky`), or a row on its way between two (blendOf). The hour stays as it is. */
export function setMood(id) {
  const mood = typeof id === 'string' ? moodOf(id) : id;
  if (mood === env.mood) return;
  env.mood = mood;
  setHour(env.hour);
}

/** Sets the whole sky for a time of day (hours, 0..24), in the weather that was set. */
export function setHour(hour) {
  env.hour = ((hour % 24) + 24) % 24;
  const mood = env.mood;
  const sun = sunDirection(env.hour, env.realSunDir);
  const s = sun.y;
  env.night = smoothstep(-0.02, -0.16, s);
  env.cloudCover = mood.cumulus;
  env.cloudBaseM = mood.baseM;
  env.highCloud = mood.high;
  env.overcast = mood.overcast;
  env.starlight = mood.stars * (1 - mood.overcast);
  env.mistDensity = MIST_DENSITY * mood.mist;
  env.balance.setRGB(mood.balance[0], mood.balance[1], mood.balance[2]);
  env.saturation = mood.saturation;
  skyAt(s, env.zenith, env.horizon);
  closeSky(mood.overcast);
  env.zenith.setRGB(env.zenith.r * mood.zenith[0], env.zenith.g * mood.zenith[1], env.zenith.b * mood.zenith[2]);
  env.horizon.setRGB(env.horizon.r * mood.horizon[0], env.horizon.g * mood.horizon[1], env.horizon.b * mood.horizon[2]);
  const sunPower = SUN_POWER * smoothstep(-0.05, 0.14, s) * mood.sun;
  const moonPower = MOON_POWER * smoothstep(-0.06, -0.16, s) * mood.sun;
  env.moonShow = smoothstep(0.10, -0.08, s) * (1 - mood.overcast);
  // (under a closed deck the light comes from the whole sky: what little sun gets through throws no shadow)
  env.sunUp = sunPower >= moonPower && sunPower > SUN_POWER * SHADOWS_ABOVE && mood.overcast < CLOSED_DECK;
  if (sunPower >= moonPower) {
    const warm = smoothstep(0.0, 0.34, s);
    env.sunDir.copy(sun);
    env.sunColor.setRGB(1.0, lerp(0.42, 0.96, warm), lerp(0.16, 0.88, warm)).multiplyScalar(sunPower);
  } else {
    env.sunDir.copy(MOON_DIR);
    env.sunColor.setRGB(0.55, 0.68, 1.0).multiplyScalar(moonPower);
  }
  // keep the key light off the exact horizon: a grazing light makes every shader divide by nearly nothing
  if (env.sunDir.y < 0.05) { env.sunDir.y = 0.05; env.sunDir.normalize(); }
  lightAloft(s, moonPower, mood);
  env.ambientSky.copy(env.zenith).multiplyScalar(0.55).add(env.horizon.clone().multiplyScalar(0.30));
  env.ambientGround.copy(env.horizon).multiplyScalar(0.10);
  const low = 1 - smoothstep(0.02, 0.30, Math.abs(s));
  env.glow.setRGB(1.0, 0.50, 0.20).multiplyScalar(1.6 * low * (1 - env.night) * mood.glow);
  env.fogDensity = lerp(0.000042, 0.000070, low) * env.haze * mood.haze;
  // the eye opens up as the sun goes, before night has quite come
  const dusk = smoothstep(-0.16, -0.04, s) * (1 - smoothstep(-0.04, 0.10, s));
  env.exposure = lerp(DAY_EXPOSURE, NIGHT_EXPOSURE, env.night) * (1 + DUSK_LIFT * dusk) * mood.exposure;
}

/** Copies the state into the block the shaders read. Call once a frame, after the camera has moved. */
export function writeEnv(eye) {
  const b = envBlock;
  b[0] = env.sunDir.x; b[1] = env.sunDir.y; b[2] = env.sunDir.z; b[3] = 0;
  b[4] = env.sunColor.r; b[5] = env.sunColor.g; b[6] = env.sunColor.b; b[7] = env.night;
  b[8] = env.zenith.r; b[9] = env.zenith.g; b[10] = env.zenith.b; b[11] = env.time;
  b[12] = env.horizon.r; b[13] = env.horizon.g; b[14] = env.horizon.b; b[15] = env.fogDensity;
  b[16] = env.ambientSky.r; b[17] = env.ambientSky.g; b[18] = env.ambientSky.b; b[19] = env.fogFalloff;
  b[20] = env.ambientGround.r; b[21] = env.ambientGround.g; b[22] = env.ambientGround.b; b[23] = env.cloudCover;
  b[24] = env.heliPos.x; b[25] = env.heliPos.y; b[26] = env.heliPos.z; b[27] = env.heliRadius;
  b[28] = eye.x; b[29] = eye.y; b[30] = eye.z; b[31] = env.pixelRad;
  b[32] = env.cloudShift.x; b[33] = env.cloudShift.y; b[34] = env.cloudBaseM + CLOUD_DEPTH_M; b[35] = 0;
  b[36] = env.glow.r; b[37] = env.glow.g; b[38] = env.glow.b; b[39] = 0;
  b[40] = env.realSunDir.x; b[41] = env.realSunDir.y; b[42] = env.realSunDir.z; b[43] = 0;
  b[44] = env.mistDensity; b[45] = env.mistFalloff; b[46] = env.cloudFog; b[47] = 1 - env.overcast;
}

const DARK_R_M = 11000, NOWHERE = 1e6;
/** The cities without power, three at most: [{ x, z }]. Their windows and street lamps are out for DARK_R_M round. */
export function setDark(cities) {
  for (let i = 0; i < 3; i++) {
    envBlock[48 + i * 2] = cities[i] ? cities[i].x : NOWHERE;
    envBlock[49 + i * 2] = cities[i] ? cities[i].z : NOWHERE;
  }
  envBlock[54] = cities.length ? DARK_R_M : 0;
}

export function stepEnv(dt) {
  env.time += dt;
  env.cloudShift.x += dt * 9;
  env.cloudShift.y += dt * 4;
}

/** GLSL: the block's names, the sky colour in a direction, the haze, the cloud field. Needs `uniform sampler2D tNoise`. */
export const ENV_GLSL = /* glsl */`
uniform vec4 uEnv[${ENV_SLOTS}];
#define SUN_DIR uEnv[0].xyz
#define SUN_COL uEnv[1].xyz
#define NIGHT uEnv[1].w
#define SKY_ZENITH uEnv[2].xyz
#define TIME uEnv[2].w
#define SKY_HORIZON uEnv[3].xyz
#define FOG_DENSITY uEnv[3].w
#define AMB_SKY uEnv[4].xyz
#define FOG_FALLOFF uEnv[4].w
#define AMB_GROUND uEnv[5].xyz
#define CLOUD_COVER uEnv[5].w
#define HELI_POS uEnv[6].xyz
#define HELI_R uEnv[6].w
#define EYE uEnv[7].xyz
#define PIXEL_RAD uEnv[7].w
#define CLOUD_SHIFT uEnv[8].xy
#define CLOUD_ALT uEnv[8].z
#define GLOW_COL uEnv[9].xyz
#define REAL_SUN uEnv[10].xyz
#define MIST_DENSITY uEnv[11].x
#define MIST_FALLOFF uEnv[11].y
#define CLOUD_FOG uEnv[11].z
#define SUN_SHOWS uEnv[11].w
#define CLOUD_FOG_REACH 1500.0
// 1 where there is power, nearly nothing in a city that has none (setDark)
float powerAt(vec2 p){
  float r=uEnv[13].z;
  if(r<=0.0)return 1.0;
  float d=min(min(distance(p,uEnv[12].xy),distance(p,uEnv[12].zw)),distance(p,uEnv[13].xy));
  return mix(0.03,1.0,smoothstep(r*0.8,r,d));
}
vec3 skyBase(vec3 d){
  float h=clamp(d.y,0.0,1.0);
  vec3 c=mix(SKY_HORIZON,SKY_ZENITH,1.0-exp(-h*3.4));
  float mu=max(dot(d,REAL_SUN),0.0);
  c+=GLOW_COL*(pow(mu,5.0)*0.22+pow(mu,48.0)*0.7)*(0.35+0.65*exp(-h*4.0));
  return c;
}
vec3 hazeColor(vec3 dir){
  return skyBase(normalize(vec3(dir.x,0.03+max(dir.y,0.0)*0.25,dir.z)));
}
float hazeAmount(vec3 wp){
  vec3 v=wp-EYE;
  float fy=FOG_FALLOFF*v.y;
  float k=abs(fy)<0.001?1.0:(1.0-exp(-fy))/fy;
  float thick=FOG_DENSITY*exp(-FOG_FALLOFF*max(EYE.y,0.0))*k;
  // mist lying low: the same law with a much lower ceiling, written so that no exp() is ever of a large number
  float ya=max(EYE.y,0.0);
  float yb=max(wp.y,0.0);
  float dy=MIST_FALLOFF*(yb-ya);
  float near=exp(-MIST_FALLOFF*ya);
  thick+=MIST_DENSITY*(abs(dy)<0.001?near:(near-exp(-MIST_FALLOFF*yb))/dy);
  // and the cloud the eye is in, if it is in one: it ends a little way off, so what is far is seen through that much of it
  float span=length(v);
  return 1.0-exp(-thick*span-CLOUD_FOG*min(span,CLOUD_FOG_REACH));
}
vec3 applyHaze(vec3 col,vec3 wp){
  return mix(col,hazeColor(normalize(wp-EYE)),hazeAmount(wp));
}
`;
/**
 * How far each of the cloud field's three patterns reaches before it repeats, metres: weather, single clouds, their
 * ragged edges. No two share a multiple, so the sky does not tile. engine/clouds.js stands its clouds by the same
 * field (`cloudCoverAt`), so a cloud's shadow on the ground lies under a cloud.
 */
export const CLOUD_FIELD_M = [41000, 9700, 2300];
export const CLOUD_FIELD_WEIGHTS = [0.50, 0.38, 0.12];
export const CLOUD_FIELD_SHIFT = 0.37;      // the second pattern is read this far (in its own repeats) from the first
/** The field's value (as in the shader, before its threshold) to how thick the cloud is there, 0..1. */
export const cloudThickness = (value, cover) => smoothstep(0.80 - cover * 0.62, 1.05 - cover * 0.62, value);
export const CLOUD_GLSL = /* glsl */`
float cloudField(vec2 xz){
  vec2 p=xz+CLOUD_SHIFT;
  float n=texture2D(tNoise,p/${CLOUD_FIELD_M[0].toFixed(1)}).r*${CLOUD_FIELD_WEIGHTS[0]}+texture2D(tNoise,p/${CLOUD_FIELD_M[1].toFixed(1)}+${CLOUD_FIELD_SHIFT}).g*${CLOUD_FIELD_WEIGHTS[1]}+texture2D(tNoise,p/${CLOUD_FIELD_M[2].toFixed(1)}).a*${CLOUD_FIELD_WEIGHTS[2]};
  return smoothstep(0.80-CLOUD_COVER*0.62,1.05-CLOUD_COVER*0.62,n);
}
// the same field without its finest pattern (the pattern's middle value instead): one look fewer, for a ground
// shader told to go easy (terrain.js: setGroundDetail)
float cloudFieldCoarse(vec2 xz){
  vec2 p=xz+CLOUD_SHIFT;
  float n=texture2D(tNoise,p/${CLOUD_FIELD_M[0].toFixed(1)}).r*${CLOUD_FIELD_WEIGHTS[0]}+texture2D(tNoise,p/${CLOUD_FIELD_M[1].toFixed(1)}+${CLOUD_FIELD_SHIFT}).g*${CLOUD_FIELD_WEIGHTS[1]}+${(0.5 * CLOUD_FIELD_WEIGHTS[2]).toFixed(3)};
  return smoothstep(0.80-CLOUD_COVER*0.62,1.05-CLOUD_COVER*0.62,n);
}
`;

/**
 * Makes three.js's own materials (the helicopter, buildings, drones) take the same haze as the ground: replaces
 * its four fog chunks and hands every built-in shader the block. Call once, before any material is made.
 * A scene needs `scene.fog` set (any Fog) for the chunks to be switched on.
 */
export function installHaze() {
  const chunk = THREE.ShaderChunk;
  chunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vHazeWorld;\n#endif';
  chunk.fog_vertex = /* glsl */`#ifdef USE_FOG
  vec4 hazeAt=vec4(transformed,1.0);
  #ifdef USE_INSTANCING
  hazeAt=instanceMatrix*hazeAt;
  #endif
  vHazeWorld=(modelMatrix*hazeAt).xyz;
#endif`;
  chunk.fog_pars_fragment = '#ifdef USE_FOG\nvarying vec3 vHazeWorld;\n' + ENV_GLSL + '\n#endif';
  chunk.fog_fragment = '#ifdef USE_FOG\ngl_FragColor.rgb=applyHaze(gl_FragColor.rgb,vHazeWorld);\n#endif';
  const shared = { value: envBlock };
  THREE.UniformsLib.fog.uEnv = shared;
  for (const name in THREE.ShaderLib) {
    const uniforms = THREE.ShaderLib[name].uniforms;
    if (uniforms && uniforms.fogColor) uniforms.uEnv = shared;
  }
}

export const envUniform = () => ({ value: envBlock });
export { CLOUD_ALT_M, clamp };
