// The sky's state for one moment (sun or moon, colours, haze) and the block of numbers every shader reads it from.
import { THREE } from './three.js';
import { clamp, lerp, smoothstep } from '../model/rng.js';

export const ENV_SLOTS = 12;
/** One Float32Array shared by reference with every material, built-in ones included: write it, all of them see it. */
export const envBlock = new Float32Array(ENV_SLOTS * 4);

const LATITUDE = 46.6 * Math.PI / 180;
const DECLINATION = 15 * Math.PI / 180;     // late summer
const SOLAR_NOON_H = 13;
const MOON_DIR = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();
const CLOUD_ALT_M = 2300;
const SUN_POWER = 3.0;
const MOON_POWER = 0.16;
const DUSK_LIFT = 0.7;
const SHADOWS_ABOVE = 0.04;           // of the sun's full power: below this its shadows cannot be told from the dusk
const DAY_EXPOSURE = 0.62, NIGHT_EXPOSURE = 4.2;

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

/** Sets the whole sky for a time of day (hours, 0..24). */
export function setHour(hour) {
  env.hour = ((hour % 24) + 24) % 24;
  const sun = sunDirection(env.hour, env.realSunDir);
  const s = sun.y;
  env.night = smoothstep(-0.02, -0.16, s);
  skyAt(s, env.zenith, env.horizon);
  const sunPower = SUN_POWER * smoothstep(-0.05, 0.14, s);
  const moonPower = MOON_POWER * smoothstep(-0.06, -0.16, s);
  env.sunUp = sunPower >= moonPower && sunPower > SUN_POWER * SHADOWS_ABOVE;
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
  env.ambientSky.copy(env.zenith).multiplyScalar(0.55).add(env.horizon.clone().multiplyScalar(0.30));
  env.ambientGround.copy(env.horizon).multiplyScalar(0.10);
  const low = 1 - smoothstep(0.02, 0.30, Math.abs(s));
  env.glow.setRGB(1.0, 0.50, 0.20).multiplyScalar(1.6 * low * (1 - env.night));
  env.fogDensity = lerp(0.000042, 0.000070, low) * env.haze;
  // the eye opens up as the sun goes, before night has quite come
  const dusk = smoothstep(-0.16, -0.04, s) * (1 - smoothstep(-0.04, 0.10, s));
  env.exposure = lerp(DAY_EXPOSURE, NIGHT_EXPOSURE, env.night) * (1 + DUSK_LIFT * dusk);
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
  b[28] = eye.x; b[29] = eye.y; b[30] = eye.z; b[31] = 0;
  b[32] = env.cloudShift.x; b[33] = env.cloudShift.y; b[34] = CLOUD_ALT_M; b[35] = 0;
  b[36] = env.glow.r; b[37] = env.glow.g; b[38] = env.glow.b; b[39] = 0;
  b[40] = env.realSunDir.x; b[41] = env.realSunDir.y; b[42] = env.realSunDir.z; b[43] = 0;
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
#define CLOUD_SHIFT uEnv[8].xy
#define CLOUD_ALT uEnv[8].z
#define GLOW_COL uEnv[9].xyz
#define REAL_SUN uEnv[10].xyz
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
  return 1.0-exp(-FOG_DENSITY*exp(-FOG_FALLOFF*max(EYE.y,0.0))*k*length(v));
}
vec3 applyHaze(vec3 col,vec3 wp){
  return mix(col,hazeColor(normalize(wp-EYE)),hazeAmount(wp));
}
`;
export const CLOUD_GLSL = /* glsl */`
float cloudField(vec2 xz){
  vec2 p=xz+CLOUD_SHIFT;
  float n=texture2D(tNoise,p/14000.0).r*0.62+texture2D(tNoise,p/3300.0+0.37).g*0.28+texture2D(tNoise,p/900.0).a*0.10;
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
