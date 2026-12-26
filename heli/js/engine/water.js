// The water's own look, as a piece of the ground's fragment shader (terrain.js paints water where the map says
// water is; this file says what water looks like): waves from the weather's wind, the sky mirrored in them, the
// sun's and the moon's path, depth and silt, foam, the rotor's wash. Nothing here moves a vertex: the surface is
// the flat one the simulation has, and the waves are only the way it faces.
import { THREE } from './three.js';
import { env, CLOUD_FIELD_M, CLOUD_FIELD_WEIGHTS, CLOUD_FIELD_SHIFT } from './env.js';
import { GRID_W, GRID_H, WORLD_W_M, WORLD_H_M } from '../model/geo.js';
import { makeRandom } from '../model/rng.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const G_MS2 = 9.81;
const NOISE_TEXELS = 256;
/** The wave coordinates are counted from a point of this grid near the eye, never from the map's origin. */
const ANCHOR_M = 1024;
/**
 * The patterns laid over the water, each a picture repeated every `alongM` by `acrossM` metres (along the wind,
 * across it), turned `turnDeg` from the wind so that no two line up, running downwind at `speedMs` (a wave's own
 * speed for its length). The first three lay the wave picture (waveBytes) at three sizes, the foam the ground's
 * detail picture.
 */
const PATTERNS = [
  { name: 'waves', alongM: 53, acrossM: 53, turnDeg: 7, speedMs: 2.9 },
  { name: 'cross', alongM: 89, acrossM: 89, turnDeg: -24, speedMs: 3.9 },
  { name: 'ripples', alongM: 6.7, acrossM: 6.7, turnDeg: 33, speedMs: 1.2 },
  { name: 'foam', alongM: 19, acrossM: 19, turnDeg: 23, speedMs: 0.5 },
];
const [WAVES, CROSS, RIPPLES, FOAM] = [0, 1, 2, 3];
/** The swell of the open sea: long even waves, written as sines. lengthM crest to crest, turned from the wind, heightM half a wave's height. */
const SWELL = [
  { lengthM: 74, turnDeg: -8, heightM: 0.80 },
  { lengthM: 113, turnDeg: 11, heightM: 1.05 },
  { lengthM: 47, turnDeg: 24, heightM: 0.36 },
];
const WASH_TOP_M = 30;                // the rotor marks the water from this height down
const WASH_OUT_MS = 11;               // how fast its ripples run out from under it
const SURF_PER_S = 0.13;              // lines of surf reaching the beach, a second
const LIGHTS_REACH_M = 1150;          // a town's lights lie on the water out to this far from it at the most
const LAMP_HEIGHT_M = 12;             // the lamps and lit windows of a waterfront stand about this high
const LIGHTS_DRAWN_OUT = 3;           // and the waves draw a lamp's mirror image out to this many times its place
const LIGHTS_GAIN = 0.16;             // how bright (the night's picture is exposed seven times up)
const PIXEL_RAD = 0.0015;              // the angle one pixel of a phone's picture covers, about

const waveAxes = new Float32Array(PATTERNS.length * 4);
const waveOffsets = new Float32Array(Math.ceil(PATTERNS.length / 2) * 4);
const swell = new Float32Array(SWELL.length * 4);
const set = new Float32Array(4);      // detail, the waves' slope, the swell's share, where whitecaps start
const wind = new Float32Array(4);     // the way the wind blows (x, z), the glassy share of calm water, the rotor's wash
const clock = new Float32Array(4);    // the surf's phase, the wash's ripples and its streaks, the mirrored clouds' level
const anchor = { value: new Float32Array(2) };
let detail = 1;
let wash = 0;

/** Every ring of the ground shares these: the same objects, written once a frame by updateWater. */
export const waterUniforms = {
  tWaves: { value: null }, uWaveAx: { value: waveAxes }, uWaveOff: { value: waveOffsets }, uSwell: { value: swell },
  uWaterSet: { value: set }, uWaterWind: { value: wind }, uWaterClock: { value: clock }, uWaveFrom: anchor,
};

/**
 * How much of the water is worked out for each pixel, without making the shader again. 1: everything. 0, for a chip
 * that cannot keep up: one pattern of waves instead of three and no swell, the plain sky mirrored without its
 * clouds, no gusts, foam as a plain band, and of the depth only a lighter band along the shore.
 */
export function setWaterDetail(level) {
  detail = level > 0 ? 1 : 0;
  set[0] = detail;
}

/** Makes the wave picture. Call once, before the ground's material is made. */
export function initWater() {
  waterUniforms.tWaves.value = waveTexture();
}

/** How hard the rotor blows on the water under it, 0..1 (the shader takes the height into account itself). */
export function setWaterWash(strength) {
  wash = Math.max(0, Math.min(1, strength));
}

const wrap = value => value - Math.floor(value);

/** What the weather's wind makes of the water. wind in m/s. */
export function seaState(windMs) {
  return {
    // the slope of the wind's own waves grows with the root of the wind (Cox and Munk measured it so)
    slope: 0.34 + 0.38 * Math.sqrt(Math.max(0, windMs)),
    // a swell needs a wind that has blown for a while; on a still morning what is left of it is long and low
    swell: 0.25 + Math.min(1, windMs / 8) * 0.75,
    // under this share of the gust pattern the water lies glassy: most of it on a still morning, none in a breeze
    glassy: Math.max(-0.4, 0.62 - windMs * 0.14),
    // how far to either side a mirrored line of sight is thrown, radians: little on the glassy water of a still
    // morning (what mirrors there is its glassy share), much in a breeze
    mirror: 0.0035 + 0.46 * (0.34 + 0.38 * Math.sqrt(Math.max(0, windMs))) * (0.12 + 0.78 * Math.min(1, Math.max(0, windMs - 0.6) / 2.6)),
    // crests break from about 4 m/s: one in some hundreds at 5 m/s, a few in a hundred at 10
    whitecaps: windMs < 4 ? 9 : breaksFrom(Math.max(1.9, 3.5 - (windMs - 4) * 0.25)),
  };
}

/** Every frame, before the ground is drawn: the wind of the weather, and where every pattern has run to. */
export function updateWater(eye) {
  const mood = env.mood;
  const windMs = mood.wind, toward = (mood.windFrom + 180) * DEG;
  const state = seaState(windMs);
  const ax = Math.floor(eye.x / ANCHOR_M) * ANCHOR_M, az = Math.floor(eye.z / ANCHOR_M) * ANCHOR_M;
  anchor.value[0] = ax;
  anchor.value[1] = az;
  const t = env.time;
  for (let i = 0; i < PATTERNS.length; i++) {
    const pattern = PATTERNS[i];
    const a = toward + pattern.turnDeg * DEG;
    // (a heading: 0 is north, which is -z)
    const dx = Math.sin(a), dz = -Math.cos(a);
    waveAxes[i * 4] = dx / pattern.alongM;
    waveAxes[i * 4 + 1] = dz / pattern.alongM;
    waveAxes[i * 4 + 2] = -dz / pattern.acrossM;
    waveAxes[i * 4 + 3] = dx / pattern.acrossM;
    const speed = pattern.speedMs;
    // where the anchor lies in the pattern, less how far the pattern has run: worked out here in full precision
    waveOffsets[i * 2] = wrap((ax * dx + az * dz - speed * t) / pattern.alongM);
    waveOffsets[i * 2 + 1] = wrap((-ax * dz + az * dx) / pattern.acrossM);
  }
  for (let i = 0; i < SWELL.length; i++) {
    const wave = SWELL[i];
    const a = toward + wave.turnDeg * DEG, k = TAU / wave.lengthM;
    const kx = Math.sin(a) * k, kz = -Math.cos(a) * k;
    swell[i * 4] = kx;
    swell[i * 4 + 1] = kz;
    swell[i * 4 + 2] = wrap((ax * kx + az * kz - Math.sqrt(G_MS2 * k) * t) / TAU) * TAU;
    swell[i * 4 + 3] = wave.heightM;
  }
  set[0] = detail;
  set[1] = state.slope;
  set[2] = state.swell;
  set[3] = state.whitecaps;
  wind[0] = Math.sin(toward);
  wind[1] = -Math.cos(toward);
  wind[2] = state.glassy;
  wind[3] = wash;
  clock[0] = wrap(t * SURF_PER_S);
  clock[1] = wrap(t * WASH_OUT_MS / TAU) * TAU;
  clock[2] = wrap(t * 0.9);
  // how many copies down the cloud field is read for its mirror image: the cloud layer is mirrored from further
  // off the lower the eye is, and each pixel's line is thrown about by the waves
  const overhead = Math.max(500, env.cloudBaseM - eye.y) / Math.max(8, eye.y);
  clock[3] = Math.log2(overhead / PIXEL_RAD * state.mirror * NOISE_TEXELS / CLOUD_FIELD_M[1]);
}

/**
 * How far each cell of water is from the open sea, going by water: 0 out at sea, 255 far up a river, in a lake or
 * a closed liman. The shader reads it for the water's colour (the sea's blue-green, the silt of the Dnipro and the
 * Bug), for how much swell and surf reach a shore, and for how sheltered the water lies. Land takes the value of
 * the water beside it, so that the shore blends nothing strange in.
 *   water: the map's water share, a byte a cell; shoreDepth: the baked distance from the shore, 40 m a step.
 */
export function inlandBytes(water, shoreDepth) {
  const OPEN_SEA = 200;                // this far from every shore (8 km) is the open sea
  const CELLS_TO_FULL = 640;           // and this many cells of water from it (80 km) is as far inland as it gets
  const count = GRID_W * GRID_H, NONE = 65535;
  const far = new Uint16Array(count).fill(NONE);
  const queue = new Int32Array(count);
  let head = 0, tail = 0;
  for (let i = 0; i < count; i++) {
    if (water[i] > 127 && shoreDepth[i] >= OPEN_SEA) { far[i] = 0; queue[tail++] = i; }
  }
  const reach = (i, d) => {
    if (far[i] !== NONE || water[i] <= 127) return;
    far[i] = d;
    queue[tail++] = i;
  };
  while (head < tail) {
    const i = queue[head++], d = far[i] + 1, x = i % GRID_W;
    if (x > 0) reach(i - 1, d);
    if (x < GRID_W - 1) reach(i + 1, d);
    if (i >= GRID_W) reach(i - GRID_W, d);
    if (i < count - GRID_W) reach(i + GRID_W, d);
  }
  const bytes = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    if (water[i] > 127) bytes[i] = far[i] === NONE ? 255 : Math.min(255, Math.round(far[i] * 255 / CELLS_TO_FULL));
  }
  // the land beside water takes its neighbour's value, two cells deep
  for (let pass = 0; pass < 2; pass++) {
    const before = bytes.slice();
    for (let z = 0; z < GRID_H; z++) {
      for (let x = 0; x < GRID_W; x++) {
        const i = z * GRID_W + x;
        if (water[i] > 127 || before[i] > 0) continue;
        let best = 0;
        if (x > 0) best = Math.max(best, before[i - 1]);
        if (x < GRID_W - 1) best = Math.max(best, before[i + 1]);
        if (z > 0) best = Math.max(best, before[i - GRID_W]);
        if (z < GRID_H - 1) best = Math.max(best, before[i + GRID_W]);
        bytes[i] = best;
      }
    }
  }
  return bytes;
}

const WAVE_TEXELS = 256;
const WAVE_SEED = 20261226;
const WAVE_PARTS = 64;                // how many plain waves are summed into the picture
const WAVE_SPAN = 3.2;                // a byte holds a slope (or a height) out to this many times its usual size
/**
 * The picture of a wind-blown surface, WAVE_TEXELS a side, repeating: many plain waves of every length from half
 * the picture down to a few texels, most of them running along +u (the wind) and the rest fanned out to either
 * side. r: the height; g, b: how the surface slopes along the wind and across it, which is what the shader lights
 * (the real slopes of that height, so a crest is a crest); a: where a wave is high and steep on its leading face,
 * which is where it breaks. Every channel has its middle at one half and its usual size at 0.5 / WAVE_SPAN.
 */
export function waveBytes() {
  const N = WAVE_TEXELS, random = makeRandom(WAVE_SEED);
  const height = new Float32Array(N * N), along = new Float32Array(N * N), across = new Float32Array(N * N);
  const cosine = new Float32Array(N), sine = new Float32Array(N);
  for (let i = 0; i < N; i++) { cosine[i] = Math.cos(i / N * TAU); sine[i] = Math.sin(i / N * TAU); }
  for (let part = 0; part < WAVE_PARTS; part++) {
    // whole waves to a side, so the picture repeats: from 3 to 60 of them, spread evenly over the octaves
    const count = 3 * Math.pow(20, random());
    const fan = (random() + random() + random() - 1.5) * 0.85;      // radians from the wind: most within 30 degrees
    const u = Math.max(1, Math.round(count * Math.cos(fan))), v = Math.round(count * Math.sin(fan));
    const k = Math.hypot(u, v);
    const size = Math.pow(k, -1.3);
    const phase = Math.floor(random() * N);
    for (let y = 0, i = 0; y < N; y++) {
      for (let x = 0; x < N; x++, i++) {
        const at = (u * x + v * y + phase) & (N - 1);
        height[i] += size * cosine[at];
        along[i] -= size * u * sine[at];
        across[i] -= size * v * sine[at];
      }
    }
  }
  const usual = field => { let sum = 0; for (let i = 0; i < field.length; i++) sum += field[i] * field[i]; return Math.sqrt(sum / field.length); };
  const high = usual(height), steep = usual(along);
  const breaking = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) breaking[i] = height[i] / high - 0.8 * along[i] / steep;
  const breaks = usual(breaking);
  const byte = value => Math.max(0, Math.min(255, Math.round((value / WAVE_SPAN * 0.5 + 0.5) * 255)));
  const bytes = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    bytes[i * 4] = byte(height[i] / high);
    // (both slopes by the same measure, or the surface would be turned)
    bytes[i * 4 + 1] = byte(along[i] / steep);
    bytes[i * 4 + 2] = byte(across[i] / steep);
    bytes[i * 4 + 3] = byte(breaking[i] / breaks);
  }
  return bytes;
}

let wavePicture = null;
/** The wave picture as a texture (made once). */
export function waveTexture() {
  if (wavePicture) return wavePicture;
  wavePicture = new THREE.DataTexture(waveBytes(), WAVE_TEXELS, WAVE_TEXELS, THREE.RGBAFormat);
  wavePicture.wrapS = wavePicture.wrapT = THREE.RepeatWrapping;
  wavePicture.minFilter = THREE.LinearMipmapLinearFilter;
  wavePicture.magFilter = THREE.LinearFilter;
  wavePicture.generateMipmaps = true;
  wavePicture.needsUpdate = true;
  return wavePicture;
}

const f = v => (Number.isInteger(v) ? v.toFixed(1) : String(v));
/** How many copies down the noise picture is read for a pattern when a pixel covers one metre of it. */
const levelOf = pattern => Math.log2(NOISE_TEXELS / Math.min(pattern.alongM, pattern.acrossM)).toFixed(3);
/** The size of a pattern's largest lumps, metres (the noise has eight to its side). */
const lumpM = pattern => Math.min(pattern.alongM, pattern.acrossM) / 8;
/** A crest counts as breaking from this many times the usual, written as the wave picture holds it. */
const breaksFrom = times => 0.5 + times * 0.5 / WAVE_SPAN;

/**
 * GLSL: the water at a pixel. Goes into the ground's fragment shader after ENV_GLSL and `lin`, and needs its
 * pictures tNoise, tDetail, tCover1 and tCover2 (and waterUniforms, with tWaves set: initWater). Every look at a picture names the copy it reads (textureLod):
 * the ground calls this from inside a branch, where the chip cannot choose one.
 */
export const WATER_GLSL = /* glsl */`
uniform vec4 uWaveAx[${PATTERNS.length}];
uniform vec4 uWaveOff[${Math.ceil(PATTERNS.length / 2)}];
uniform vec4 uSwell[${SWELL.length}];
uniform vec4 uWaterSet;      // x: detail (setWaterDetail), y: the slope of the wind's waves, z: swell, w: whitecaps from
uniform vec4 uWaterWind;     // xy: the way the wind blows, z: the glassy share, w: the rotor's wash
uniform vec4 uWaterClock;    // x: surf, y: the wash's ripples, z: its streaks, w: how soft the mirrored clouds are
uniform sampler2D tWaves;    // the wave picture (waveBytes)
// one of the patterns at p (metres from the wave anchor), read lod copies down
vec4 wavePattern(sampler2D picture,int i,vec2 off,vec2 p,float lod){
  vec4 ax=uWaveAx[i];
  return textureLod(picture,vec2(dot(p,ax.xy),dot(p,ax.zw))+off,lod);
}
// the slope a look at the wave picture gives, turned into the world's axes (size: the pattern's side, metres)
vec2 waveSlope(int i,vec4 look,float size){
  vec4 ax=uWaveAx[i];
  return (ax.xy*(look.g-0.5)+ax.zw*(look.b-0.5))*size;
}
// the sky a wave mirrors: env.js's skyBase with its powers written out (d.y is never under 0 here)
vec3 waterSky(vec3 d){
  float e=exp(-d.y*3.4);
  vec3 c=mix(SKY_ZENITH,SKY_HORIZON,e);
  float mu=max(dot(d,REAL_SUN),0.0);
  float mu2=mu*mu,mu4=mu2*mu2,mu16=mu4*mu4*mu4*mu4;
  return c+GLOW_COL*((mu4*mu*0.22+mu16*mu16*mu16*0.7)*(0.35+0.65*e));
}
/*
 * wp: the point; p: the same point counted from the wave anchor; V: toward the eye; wx, wy: what one pixel right
 * and one down move the point by; uv: the map's address; w: the water share with its ragged edge; nr: the normal
 * picture (b: how far from the shore, a: how far from the open sea by water); n1, n2, n3: the ground's noise;
 * sunlit: the sun that gets here; unshaded: what of it the things standing here let through (1 in the open);
 * cloud: the cloud overhead; mist (out): how much mist lies on the water here.
 */
vec3 waterAt(vec3 wp,vec2 p,vec3 V,float dist,vec2 wx,vec2 wy,vec2 uv,float w,vec4 nr,vec4 n1,vec4 n2,vec4 n3,float sunlit,float unshaded,float cloud,out float mist){
  bool rich=uWaterSet.x>0.5;
  // how many metres of water a pixel covers: its short side, or half its long one (water seen at a low angle
  // would blur away long before its waves are small)
  float pa=dot(wx,wx),pb=dot(wy,wy);
  float px=sqrt(max(max(min(pa,pb),max(pa,pb)*0.4),1e-8));
  float lp=log2(px);
  float inland=nr.a;
  float open=1.0-smoothstep(0.06,0.42,inland);
  float shoreM=nr.b*10200.0;
  float edge=clamp((w-0.5)*2.2,0.0,1.0);         // 0 at the waterline, 1 some sixty metres out
  // water in the lee of a shore, and up a river, lies quieter
  float fetch=(0.34+0.66*smoothstep(0.0,0.12,nr.b))*(1.0-0.45*inland);

  // ---- gusts: patches of ruffled water kilometres long, glassy between them on a still day
  float gust=1.0;
  if(rich){
    float g=n1.r*0.62+n1.g*0.38;
    gust=mix(0.10,1.0,smoothstep(uWaterWind.z-0.14,uWaterWind.z+0.16,g))*(0.55+0.9*g);
  }
  float amp=uWaterSet.y*fetch*gust;

  // ---- the waves: how the surface slopes here, and how much of its roughness the pixel is too big to show.
  // Two patterns of different size cross at an angle and run at their own speeds, so the lumps change as they go
  // and neither pattern's repeats show; most of a sea's steepness is in waves too small to draw at all.
  vec4 wA=wavePattern(tWaves,${WAVES},uWaveOff[0].xy,p,lp+${levelOf(PATTERNS[WAVES])});
  vec2 slope=waveSlope(${WAVES},wA,${f(PATTERNS[WAVES].alongM)})*0.44;
  float crest=wA.a;
  float hidden=0.022;
  if(rich){
    vec4 wB=wavePattern(tWaves,${CROSS},uWaveOff[0].zw,p,lp+${levelOf(PATTERNS[CROSS])});
    slope+=waveSlope(${CROSS},wB,${f(PATTERNS[CROSS].alongM)})*0.36;
    crest+=0.45*(wB.a-0.5);
    // the small ripples only where a pixel is small enough to show them: there they are drawn, and glitter
    float fineK=1.0-smoothstep(0.08,0.42,px);
    if(fineK>0.0){
      vec4 wR=wavePattern(tWaves,${RIPPLES},uWaveOff[1].xy,p,lp+${levelOf(PATTERNS[RIPPLES])});
      slope+=waveSlope(${RIPPLES},wR,${f(PATTERNS[RIPPLES].alongM)})*(0.62*fineK);
    }
    hidden=0.006+0.016*(1.0-fineK);
  }
  // (what the pixel has blurred away of the patterns it does read is hidden roughness too)
  hidden+=0.008*smoothstep(${f(lumpM(PATTERNS[WAVES]) * 0.1)},${f(lumpM(PATTERNS[WAVES]) * 1.5)},px);
  slope*=amp;
  float sigma2=amp*amp*hidden;
  // the long swell of the open sea
  if(rich){
    float swellK=uWaterSet.z*open*(0.25+0.75*smoothstep(0.0,0.16,nr.b))*(1.0-smoothstep(5.0,22.0,px));
    if(swellK>0.0){
      for(int i=0;i<${SWELL.length};i++){
        vec4 sw=uSwell[i];
        slope+=sw.xy*(cos(dot(p,sw.xy)+sw.z)*sw.w*swellK);
      }
    }
  }

  // ---- the rotor's wash: the water pressed flat under a low helicopter, a white ring where the wash turns
  // outward, streaks blown out from it
  float washFoam=0.0;
  if(uWaterWind.w>0.0){
    vec3 toHeli=HELI_POS-wp;
    float k=uWaterWind.w*clamp(1.0-toHeli.y/${f(WASH_TOP_M)},0.0,1.0);
    float r=length(toHeli.xz);
    float ringM=HELI_R*(1.2+max(toHeli.y,0.0)*0.06);
    float q=r/ringM;
    if(k>0.0&&q<3.6){
      vec2 outward=-toHeli.xz/max(r,0.01);
      float turn=atan(toHeli.z,toHeli.x+1e-4);
      vec4 wn=textureLod(tNoise,vec2(turn*${(3 / TAU).toFixed(5)},q*0.42-uWaterClock.z),lp+3.0);
      float disc=1.0-smoothstep(0.5,1.2,q);
      float ring=exp(-(q-1.15)*(q-1.15)*9.0);
      float blown=smoothstep(0.9,1.3,q)*(1.0-smoothstep(1.3,3.6,q));
      slope*=1.0-0.92*k*disc;
      sigma2*=1.0-0.9*k*disc;
      // ripples racing out from under the disc
      slope+=outward*(sin(r*1.55-uWaterClock.y+wn.b*3.0)*0.16*k*(ring+blown)*(1.0-smoothstep(0.25,1.2,px)));
      washFoam=k*(ring*(0.25+0.95*wn.g)+blown*smoothstep(0.42,0.78,wn.a+0.25*wn.g)*0.75);
    }
  }

  // ---- what the surface mirrors
  vec3 N=normalize(vec3(-slope.x,1.0,-slope.y));
  float rough=sqrt(sigma2);
  // far out the sea is taken for a mirror again: it meets the sky's own horizon colour, with no line between
  float farK=smoothstep(2500.0,14000.0,dist);
  float cosV=min(clamp(dot(N,V),0.0,1.0)+rough*0.55*(1.0-farK),1.0);
  float m=1.0-cosV,m2=m*m;
  float fres=0.02+0.98*m2*m2*m;
  vec3 R=2.0*dot(N,V)*N-V;
  R=normalize(vec3(R.x,abs(R.y)+rough*0.55*(1.0-farK)+0.004,R.z));
  vec3 refl=waterSky(R);
  // the heaped clouds, where the mirrored line of sight meets their layer: sharp in still water, a soft lightness
  // in a breeze. (Looked for along the flat water's mirror line, bent only a little by the wave: a look thrown
  // about from pixel to pixel is noise to the eye and costly to the chip)
  if(rich&&CLOUD_COVER>0.02&&fres>0.03){
    vec2 flat2=-V.xz;
    float up=max(V.y,0.05);
    float reach=max(CLOUD_ALT-wp.y,100.0)/up;
    vec2 q=wp.xz+(flat2+(R.xz-flat2)*0.3)*reach+CLOUD_SHIFT;
    // how soft: by how far the frame's waves throw a mirrored line about (updateWater works it out for the whole
    // picture; a level that went by each pixel's own waves would jump about, and the chip reads such looks slowly),
    // and never softer than a kilometre or so: past that a cloud is no lighter patch at all
    float lod=min(lp+uWaterClock.w,5.0);
    float field=textureLod(tNoise,q/${f(CLOUD_FIELD_M[0])},lod-${Math.log2(CLOUD_FIELD_M[0] / CLOUD_FIELD_M[1]).toFixed(3)}).r*${CLOUD_FIELD_WEIGHTS[0]}
      +textureLod(tNoise,q/${f(CLOUD_FIELD_M[1])}+${CLOUD_FIELD_SHIFT},lod).g*${CLOUD_FIELD_WEIGHTS[1]}+${(0.5 * CLOUD_FIELD_WEIGHTS[2]).toFixed(3)};
    // (coming in gently where the mirror begins: a step there is a torn edge across dark water)
    float begins=smoothstep(0.03,0.05,fres);
    float mirrored=smoothstep(0.80-CLOUD_COVER*0.62,1.05-CLOUD_COVER*0.62,field)*smoothstep(0.03,0.16,up)*begins;
    refl=mix(refl,AMB_SKY*1.15+SKY_HORIZON*0.30+SUN_COL*0.17,mirrored*0.8);
    refl*=1.0-mix(0.35,0.15,begins)*cloud;
  }else{
    refl*=1.0-0.35*cloud;
  }

  // under a bridge and along a quay, a wood or a hull the water mirrors those and not the sky: where their
  // shadow falls stands in for where their image does
  refl*=0.62+0.38*unshaded;

  // ---- the water's own colour: deep and dark far from a shore, light and green (or brown, up a river) over the
  // shallows, the bottom showing at the very edge
  float riverK=smoothstep(0.45,0.95,inland),limanK=smoothstep(0.05,0.5,inland);
  vec3 deepCol=mix(mix(lin(vec3(0.08,0.24,0.33)),lin(vec3(0.12,0.29,0.25)),limanK),lin(vec3(0.21,0.25,0.16)),riverK);
  vec3 shoalCol=mix(mix(lin(vec3(0.21,0.43,0.43)),lin(vec3(0.29,0.45,0.34)),limanK),lin(vec3(0.43,0.42,0.26)),riverK);
  float depth;
  if(rich){
    // bars and shoals: the distance from the shore, broken by the broad noise; sand near by shows through pale
    float deepM=shoreM*(0.45+1.1*n2.r)+edge*35.0;
    depth=smoothstep(0.0,mix(430.0,170.0,inland),deepM);
    if(depth<0.999){
      vec4 beside=textureLod(tCover2,uv,3.0);
      shoalCol=mix(shoalCol,lin(vec3(0.50,0.59,0.48)),smoothstep(0.03,0.30,beside.b)*(1.0-0.6*riverK));
      shoalCol=mix(shoalCol,lin(vec3(0.33,0.36,0.21)),smoothstep(0.08,0.45,beside.g)*0.7);
    }
    // slow stains in the water: silt carried out, weed, a plankton bloom
    shoalCol*=0.86+0.28*n1.b;
    deepCol*=0.90+0.20*n1.b;
  }else{
    depth=smoothstep(0.0,0.05,nr.b);
  }
  vec3 body=mix(shoalCol,deepCol,depth);
  float bottomK=1.0-smoothstep(0.0,0.42,edge);
  body=mix(body,mix(lin(vec3(0.62,0.58,0.44)),lin(vec3(0.34,0.33,0.22)),limanK),bottomK*0.6);
  // muddy and shallow water scatters the sun back, and so takes a shadow; deep clear water hardly does
  float turbid=max(max(riverK,0.6*limanK),1.0-depth);
  body*=AMB_SKY*1.4+SUN_COL*(0.24+0.22*turbid)*sunlit;

  // ---- the sun's path, and the moon's: the share of the waves that face just right to mirror it here (a bell
  // over the slopes the pixel hides, set on the slope it shows), so near water glitters and far water shines
  vec3 Hv=V+SUN_DIR;
  vec2 want=-Hv.xz/max(Hv.y,0.03);
  vec2 off=want-slope;
  float s2=sigma2+0.0010;
  float bell=exp(-min(dot(off,off)/(2.0*s2),40.0))/(6.2832*s2);
  float cosH=clamp(dot(V,Hv)*inversesqrt(max(dot(Hv,Hv),1e-4)),0.0,1.0);
  float mh=1.0-cosH,mh2=mh*mh;
  float glint=min(bell*(0.02+0.98*mh2*mh2*mh)*0.25/max(V.y,0.08),14.0);
  // (the moon's is fainter than its light would make it, or the night exposure burns it white)
  vec3 sea=mix(body,refl,fres)+SUN_COL*(glint*sunlit*SUN_SHOWS*mix(1.0,0.30,NIGHT));

  // ---- a town's lights lie on the water by night: streaks drawn out toward the eye from the lit shore beyond.
  // A lamp is mirrored where the angles meet, which from a height is close under the lamp; the waves draw that
  // out some way toward the eye, and no further
  if(rich&&NIGHT>0.01){
    vec2 beyond=wp.xz-EYE.xz;
    float reach=min(dist*${f(LAMP_HEIGHT_M * LIGHTS_DRAWN_OUT)}/max(EYE.y,10.0),${f(LIGHTS_REACH_M)});
    vec2 toward=beyond*inversesqrt(max(dot(beyond,beyond),1.0))*vec2(${(1 / WORLD_W_M).toExponential(6)},${(1 / WORLD_H_M).toExponential(6)})*reach;
    float town=textureLod(tCover1,uv+toward*0.3,0.5).b*0.6+textureLod(tCover1,uv+toward,2.0).b*0.4;
    if(town>0.01){
      // each lamp's streak has its own place round the eye, and the waves break it up; far off they run together
      float streak=textureLod(tNoise,vec2(atan(beyond.y,beyond.x+1e-3)*2.54648,dist*0.00013),lp+1.0).g;
      float lights=town*mix(0.25+1.3*smoothstep(0.32,0.78,streak),0.6,smoothstep(700.0,3500.0,dist))*(0.15+1.7*smoothstep(0.40,0.72,wA.r))*(0.25+0.75*smoothstep(0.02,0.4,fres));
      // brightest under the lamps, fading out over the water
      lights*=1.5/(1.0+shoreM*0.008);
      sea+=vec3(1.0,0.62,0.28)*(lights*NIGHT*${f(LIGHTS_GAIN)});
    }
  }

  // ---- foam: a lapping line at the waterline, surf running in on an open beach, whitecaps in a wind, the wash
  float beach=1.0-edge;
  float lap=1.0-smoothstep(0.0,0.16,edge);
  // (from far off the lines are smaller than a pixel: their mean)
  float surf=mix(smoothstep(0.30,0.95,sin((edge*3.2+uWaterClock.x)*6.2832+n3.r*4.0+n2.g*9.0)),0.3,smoothstep(3.0,12.0,px))*beach*beach*open*(0.35+0.65*uWaterSet.z);
  // (from far off a whitecap is smaller than a pixel: there the sea is only a little paler for them)
  float capsWide=0.07+0.30*smoothstep(0.8,7.0,px);
  float caps=smoothstep(uWaterSet.w,uWaterSet.w+capsWide,crest+0.06*(gust-1.0)-0.35*capsWide)*open*smoothstep(0.02,0.10,nr.b)*0.85;
  float foam=max(max(lap*(0.35+0.4*open),surf),max(caps,washFoam));
  if(foam>0.004){
    float grain=n3.a;
    if(rich){
      vec4 fm=textureLod(tDetail,vec2(dot(p,uWaveAx[${FOAM}].xy),dot(p,uWaveAx[${FOAM}].zw))+uWaveOff[1].zw,lp+${levelOf(PATTERNS[FOAM])});
      grain=fm.r*0.55+fm.a*0.45;
    }
    // foam is lace, not paint: it holds together only where there is much of it
    foam=smoothstep(0.25,0.75,foam*1.15-(1.0-clamp((grain-0.5)*2.5+0.5,0.0,1.0))*0.7+0.1);
    sea=mix(sea,vec3(0.86)*(AMB_SKY*1.6+SUN_COL*0.6*sunlit),foam*0.92);
  }
  mist=n1.g;
  return sea;
}
`;
