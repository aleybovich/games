// The heaped clouds: each is a handful of soft puffs, flat pictures that turn to face the eye, standing where the
// cloud field (env.js) is thick, with flat bases at one height. They are real things in the world: one can fly
// under, round and over them, the near ones pass faster than the far ones, and their shadows (the same field, read
// by the ground's shader) lie under them. A puff's picture carries its roundness, so the light of the hour shades
// it: lit on the sun's side and on top, grey underneath, bright-rimmed against the sun.
// A pixel of cloud costs one texture read for each puff over it; a pixel of clear sky costs nothing here.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { env, ENV_GLSL, envUniform, CLOUD_FIELD_M, CLOUD_FIELD_WEIGHTS, CLOUD_FIELD_SHIFT, cloudThickness } from './env.js';
import { textures } from './textures.js';
import { makeRandom, lerp, clamp, smoothstep } from '../model/rng.js';

const CELL_M = 2600;                  // the field is asked once in every square of this side: one cloud there, or none
const REACH_M = { high: 34000, low: 24000 };      // clouds are drawn out to here; the haze has most of them well before
const FADE_FROM = 0.7;                // of the reach: from there on they thin away
const REFILL_M = 2500;                // the field is read again when the eye has moved this far over it
const SORT_M = 150;                   // and the puffs are put in order again, far to near, when it has moved this far
const MAX_PUFFS = 4096;
const THIN_BELOW = 0.14;              // where the field is thinner than this there is no cloud at all
const PUFF_M = [620, 1080];           // a puff's radius, for a cloud of middling size
const TILE = 128, TILES = 2;          // the puffs' pictures: four of them, in one square texture
const FLOATS = 12;                    // kept for each puff: x y z radius; picture, mirrored, its cloud's base and depth; its cloud's heart x y z and reach

const VERTEX = /* glsl */`
attribute vec4 aPuff;                 // its middle: x and z on the cloud field (which drifts over the ground), y, its radius
attribute vec4 aLook;                 // which picture, mirrored (-1) or not (1), its cloud's base, its cloud's depth
attribute vec4 aHeart;                // the middle of its cloud (as aPuff's), and how far the cloud reaches sideways
uniform vec2 uReach;
uniform vec3 uLightDir;
${ENV_GLSL}
varying vec2 vUv;
varying float vHeight;                // 0 at its cloud's base, 1 at its top
varying vec3 vRight;                  // the picture's own right, up and toward-the-eye, in the world
varying vec3 vUp;
varying vec3 vOut;
varying vec3 vFromHeart;              // from the cloud's middle to this point, the cloud's reach being 1 (and its height stretched to match)
varying vec4 vLook;                   // mirrored, how much of it shows, how much it stands against the light, how far under it the eye is
varying vec4 vHaze;                   // the haze between it and the eye: its colour and how much
void main(){
  vec3 middle=vec3(aPuff.x-CLOUD_SHIFT.x,aPuff.y,aPuff.z-CLOUD_SHIFT.y);
  vec3 away=middle-EYE;
  float range=length(away);
  away/=max(range,1.0);
  // upright, facing the eye; straight overhead "upright" has no meaning, and any way round will do
  vec3 right=normalize(vec3(-away.z,0.0,away.x)+vec3(1e-4,0.0,0.0));
  vec3 up=cross(right,away);
  // nothing of a cloud hangs below its base, so the picture is not drawn there either: a third fewer pixels
  float cut=(aLook.z-0.06*aLook.w-middle.y)/(aPuff.w*max(up.y,0.05));
  vec2 corner=vec2(position.x,max(position.y,min(cut,0.9)));
  // no two puffs quite the same shape: each is drawn a little wider than it is tall, by its own amount
  float wide=1.0+0.4*fract(aPuff.w*0.0137+aLook.x*0.31);
  vec4 world=vec4(middle+(right*(corner.x*wide)+up*corner.y)*aPuff.w,1.0);
  vec2 tile=vec2(mod(aLook.x,${TILES}.0),floor(aLook.x/${TILES}.0));
  vUv=(tile+vec2(corner.x*aLook.y,corner.y)*0.5+0.5)/${TILES}.0;
  vHeight=(world.y-aLook.z)/aLook.w;
  vRight=right;
  vUp=up;
  vOut=-away;
  vFromHeart=(world.xyz-vec3(aHeart.x-CLOUD_SHIFT.x,aHeart.y,aHeart.z-CLOUD_SHIFT.y))/aHeart.w;
  vFromHeart.y*=aHeart.w/(aLook.w*0.7);
  // a puff the eye is about to fly into thins away rather than fill the screen, and the far ones come out of the haze
  float shows=(1.0-smoothstep(uReach.x,uReach.y,range))*smoothstep(0.25*aPuff.w,0.9*aPuff.w,range);
  vLook=vec4(aLook.y,shows,max(dot(away,uLightDir),0.0),clamp(away.y*1.5,0.0,1.0));
  // the haze is worked out once for the whole puff: it is far away and small in the view, or near and hardly hazed
  vHaze=vec4(hazeColor(away),hazeAmount(middle));
  gl_Position=projectionMatrix*viewMatrix*world;
}`;

const FRAGMENT = /* glsl */`
uniform sampler2D tPuff;              // rg: which way the puff's surface faces, b: how thick it is there, a: how much is there
uniform vec3 uLightDir;               // toward the light the clouds have (env.js: lightAloft)
uniform vec3 uLight;
${ENV_GLSL}
varying vec2 vUv;
varying float vHeight;
varying vec3 vRight;
varying vec3 vUp;
varying vec3 vOut;
varying vec3 vFromHeart;
varying vec4 vLook;
varying vec4 vHaze;
void main(){
  vec4 puff=texture2D(tPuff,vUv);
  // the flat base: nothing of a cloud hangs below it
  float alpha=puff.a*vLook.y*smoothstep(-0.04,0.07,vHeight);
  if(alpha<0.004)discard;
  float height=clamp(vHeight,0.0,1.0);
  vec2 lean=(puff.rg*2.0-1.0)*vec2(vLook.x,1.0);
  // which way the surface faces: mostly the way the whole cloud is round, and a little the way this puff is, so
  // that a cloud is shaded as one body with lumps on it and not as a heap of balls
  vec3 N=normalize(normalize(vFromHeart+vOut*(0.30+0.45*puff.b))+(vRight*lean.x+vUp*lean.y+vOut*sqrt(max(1.0-dot(lean,lean),0.0)))*0.75);
  // light gets round a cloud: there is no hard line between its day and its night
  float lit=smoothstep(-0.50,0.85,dot(N,uLightDir));
  // looking toward the light, it has to come through the cloud: the whole of it goes dark, and only its thin edges
  // shine (a little: every puff has an edge, and a cloud made of bright rings is a heap of bubbles)
  float against=vLook.z*vLook.z;
  float through=1.0-against*(0.42+0.20*puff.b);
  float rim=against*against*against*(1.0-puff.b)*(1.0-puff.b)*(0.25+0.75*height);
  vec3 col=(AMB_SKY*1.35+SKY_HORIZON*0.28)*(0.30+0.50*height);
  col+=uLight*((0.05+0.54*lit*(0.35+0.65*height))*through+rim*0.30);
  // from underneath one sees the base: grey, and darker the more cloud is over it
  col*=1.0-0.40*puff.b*vLook.w;
  gl_FragColor=vec4(mix(col,vHaze.rgb,vHaze.a),alpha);
}`;

let mesh = null, puffAttr = null, lookAttr = null, heartAttr = null;
const puffs = new Float32Array(MAX_PUFFS * FLOATS);
const order = new Uint16Array(MAX_PUFFS);
const farness = new Float32Array(MAX_PUFFS);
let count = 0;
const filled = { x: NaN, z: NaN, cover: -1, baseM: -1, reach: 0 };
const sorted = { x: NaN, y: NaN, z: NaN };

// ---- the puffs' pictures --------------------------------------------------------------------------------------

/** Smooth noise on a small grid of random numbers, summed over three sizes: the raggedness of a puff's edge. */
function makeRagged(random) {
  const GRID = 16;
  const lattice = new Float32Array(GRID * GRID);
  for (let i = 0; i < lattice.length; i++) lattice[i] = random();
  const at = (x, y) => lattice[(y & (GRID - 1)) * GRID + (x & (GRID - 1))];
  const smooth = (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y);
    let tx = x - x0, ty = y - y0;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    return lerp(lerp(at(x0, y0), at(x0 + 1, y0), tx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), tx), ty);
  };
  return (x, y) => smooth(x, y) * 0.55 + smooth(x * 2.1 + 5, y * 2.1 + 3) * 0.30 + smooth(x * 4.3 + 1, y * 4.3 + 9) * 0.15;
}

/** A puff as a heap of balls seen from the side: how far each point of the picture bulges toward the eye, 0 where there is none. */
function puffBulge(random) {
  // no one ball big enough to give the puff a round outline of its own
  const balls = [{ x: (random() - 0.5) * 0.2, y: -0.12, r: 0.36 }];
  const more = 14 + Math.floor(random() * 6);
  for (let i = 0; i < more; i++) {
    // more of them on the upper side, and the further out the smaller: the cauliflower top of a growing cloud
    const angle = random() * Math.PI * 2;
    const out = 0.10 + 0.58 * Math.sqrt(random());
    const r = Math.min(lerp(0.32, 0.11, out / 0.68) * (0.7 + 0.6 * random()), 0.86 - out);
    balls.push({ x: Math.cos(angle) * out, y: Math.sin(angle) * out * 0.8 + 0.10 * random(), r });
  }
  const ragged = makeRagged(random);
  const bulge = new Float32Array(TILE * TILE);
  for (let j = 0; j < TILE; j++) {
    for (let i = 0; i < TILE; i++) {
      const x = (i + 0.5) / TILE * 2 - 1, y = (j + 0.5) / TILE * 2 - 1;
      // the balls run into one another like a smooth fist, not like a bag of marbles
      let sum = 0;
      for (const ball of balls) {
        const inside = ball.r * ball.r - (x - ball.x) * (x - ball.x) - (y - ball.y) * (y - ball.y);
        if (inside > 0) sum += inside * inside;
      }
      const edge = 1 - smoothstep(0.80, 0.97, Math.hypot(x, y));
      // ragged where there is cloud, and no crumbs of it out in the clear air
      const body = Math.pow(sum, 0.25);
      bulge[j * TILE + i] = Math.max(0, body + (ragged(x * 4.5 + 8, y * 4.5 + 8) - 0.5) * 0.42 * Math.min(1, 0.15 + body * 5)) * edge;
    }
  }
  return bulge;
}

/** Writes one puff into its square of the texture: the way its surface leans (rg), its thickness (b), its presence (a). */
function paintPuff(bytes, tileX, tileY, bulge) {
  const size = TILE * TILES;
  const at = (i, j) => bulge[clamp(j, 0, TILE - 1) * TILE + clamp(i, 0, TILE - 1)];
  for (let j = 0; j < TILE; j++) {
    for (let i = 0; i < TILE; i++) {
      const here = at(i, j);
      // the slope over a few texels: the picture is shaded as a round thing, not as every wrinkle of the noise
      const dx = (at(i + 5, j) - at(i - 5, j)) * TILE / 20;
      const dy = (at(i, j + 5) - at(i, j - 5)) * TILE / 20;
      const steep = 0.9;
      const length = Math.hypot(dx * steep, dy * steep, 1);
      const o = ((tileY * TILE + j) * size + tileX * TILE + i) * 4;
      bytes[o] = Math.round(clamp(-dx * steep / length * 0.5 + 0.5, 0, 1) * 255);
      bytes[o + 1] = Math.round(clamp(-dy * steep / length * 0.5 + 0.5, 0, 1) * 255);
      bytes[o + 2] = Math.round(clamp(here / 0.62, 0, 1) * 255);
      bytes[o + 3] = Math.round(smoothstep(0.01, 0.26, here) * 255);
    }
  }
}

function makePuffTexture() {
  const random = makeRandom(20261226);
  const size = TILE * TILES;
  const bytes = new Uint8Array(size * size * 4);
  for (let tile = 0; tile < TILES * TILES; tile++) paintPuff(bytes, tile % TILES, Math.floor(tile / TILES), puffBulge(random));
  const texture = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// ---- where the clouds stand -----------------------------------------------------------------------------------

/** One channel of the noise texture at a place, as the shader reads it: repeating, smooth between texels. */
function noiseAt(u, v, channel) {
  const image = textures.noise.image;
  const size = image.width, data = image.data;
  const x = (u - Math.floor(u)) * size - 0.5, y = (v - Math.floor(v)) * size - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const tx = x - x0, ty = y - y0;
  const read = (i, j) => data[((((j % size) + size) % size) * size + (((i % size) + size) % size)) * 4 + channel];
  return lerp(lerp(read(x0, y0), read(x0 + 1, y0), tx), lerp(read(x0, y0 + 1), read(x0 + 1, y0 + 1), tx), ty) / 255;
}

/** The cloud field at a place on its own ground (the world's x and z plus the drift): env.js's `cloudField`, before its threshold. */
function fieldAt(x, z) {
  const [weather, cloud, edge] = CLOUD_FIELD_M;
  return noiseAt(x / weather, z / weather, 0) * CLOUD_FIELD_WEIGHTS[0]
    + noiseAt(x / cloud + CLOUD_FIELD_SHIFT, z / cloud + CLOUD_FIELD_SHIFT, 1) * CLOUD_FIELD_WEIGHTS[1]
    + noiseAt(x / edge, z / edge, 3) * CLOUD_FIELD_WEIGHTS[2];
}

function addPuff(x, y, z, radius, random, baseM) {
  if (count >= MAX_PUFFS) return 0;
  const o = count * FLOATS;
  puffs[o] = x; puffs[o + 1] = y; puffs[o + 2] = z; puffs[o + 3] = radius;
  puffs[o + 4] = Math.floor(random() * TILES * TILES);
  puffs[o + 5] = random() < 0.5 ? -1 : 1;
  puffs[o + 6] = baseM;
  count++;
  return y + radius * 0.8 - baseM;
}

/** The cloud of one square of the field, if the field is thick enough there: always the same cloud for the same square. */
function addCloud(i, j, cover, baseM) {
  const random = makeRandom(Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ 0x5bd1e995);
  const x = (i + 0.2 + 0.6 * random()) * CELL_M, z = (j + 0.2 + 0.6 * random()) * CELL_M;
  const thick = cloudThickness(fieldAt(x, z), cover);
  if (thick < THIN_BELOW) return;
  const size = lerp(0.7, 1.45, thick) * (0.8 + 0.4 * random());
  const lobes = 4 + Math.floor(thick * 3 + random());
  const axis = random() * Math.PI;                  // a cloud is longer one way than the other
  const reach = CELL_M * 0.42 * size;               // the big ones run into their neighbours
  const first = count;
  let depth = 0;
  const heap = (radius, along, across, up) => {
    const px = x + (Math.cos(axis) * along - Math.sin(axis) * across * 0.5) * reach;
    const pz = z + (Math.sin(axis) * along + Math.cos(axis) * across * 0.5) * reach;
    depth = Math.max(depth, addPuff(px, baseM + radius * up, pz, radius, random, baseM));
  };
  // the body: puffs side by side, sitting low on the base, which cuts them flat where they are widest
  for (let k = 0; k < lobes; k++) {
    const along = (random() - 0.5) * 2, across = (random() - 0.5) * 2;
    const radius = lerp(PUFF_M[0], PUFF_M[1], random()) * size * (1 - 0.35 * Math.abs(along));
    heap(radius, along, across, 0.08 + 0.20 * random());
  }
  // where the field is thick the cloud has grown: a second storey on the body, and on the thickest a tower
  const storeys = thick > 0.7 ? 2 : thick > 0.35 ? 1 : 0;
  for (let k = 0; k < storeys; k++) {
    const radius = lerp(PUFF_M[0], PUFF_M[1], 0.4 + 0.6 * random()) * size * 0.8;
    heap(radius, (random() - 0.5) * 0.9, (random() - 0.5) * 0.9, 0.85 + 0.45 * random());
  }
  if (thick > 0.6) heap(lerp(PUFF_M[0], PUFF_M[1], 0.5) * size * 0.62, (random() - 0.5) * 0.4, (random() - 0.5) * 0.4, 2.3 + 0.6 * random());
  const heartY = baseM + depth * 0.3;
  for (let k = first; k < count; k++) {
    const o = k * FLOATS;
    puffs[o + 7] = depth;
    puffs[o + 8] = x; puffs[o + 9] = heartY; puffs[o + 10] = z; puffs[o + 11] = reach + PUFF_M[0] * size;
  }
}

const reachNow = () => REACH_M[gfx.quality] || REACH_M.high;

/** Reads the field again round a place on it and stands a cloud wherever it is thick. */
function fill(x, z) {
  count = 0;
  const cover = env.cloudCover, baseM = env.cloudBaseM;
  const shown = reachNow();
  const reach = shown + REFILL_M;
  mesh.material.uniforms.uReach.value.set(shown * FADE_FROM, shown);
  if (cover > 0) {
    for (let j = Math.floor((z - reach) / CELL_M); j <= Math.floor((z + reach) / CELL_M); j++) {
      for (let i = Math.floor((x - reach) / CELL_M); i <= Math.floor((x + reach) / CELL_M); i++) {
        if (Math.hypot((i + 0.5) * CELL_M - x, (j + 0.5) * CELL_M - z) < reach) addCloud(i, j, cover, baseM);
      }
    }
  }
  filled.x = x; filled.z = z; filled.cover = cover; filled.baseM = baseM; filled.reach = shown;
}

/** Far to near from the eye, so that each puff is drawn over the ones behind it, and into the buffers the shader reads. */
function sort(x, y, z) {
  for (let k = 0; k < count; k++) {
    const o = k * FLOATS;
    farness[k] = (puffs[o] - x) * (puffs[o] - x) + (puffs[o + 1] - y) * (puffs[o + 1] - y) + (puffs[o + 2] - z) * (puffs[o + 2] - z);
    order[k] = k;
  }
  order.subarray(0, count).sort((a, b) => farness[b] - farness[a]);
  const attrs = [puffAttr.array, lookAttr.array, heartAttr.array];
  for (let k = 0; k < count; k++) {
    const from = order[k] * FLOATS;
    for (let a = 0; a < 3; a++) attrs[a].set(puffs.subarray(from + a * 4, from + a * 4 + 4), k * 4);
  }
  puffAttr.needsUpdate = true;
  lookAttr.needsUpdate = true;
  heartAttr.needsUpdate = true;
  mesh.geometry.instanceCount = count;
  mesh.visible = count > 0;
  sorted.x = x; sorted.y = y; sorted.z = z;
}

export function initClouds() {
  const geometry = new THREE.InstancedBufferGeometry();
  // an octagon round the picture's disc: the corners of a square would be drawn for nothing
  const k = Math.SQRT2 - 1;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-k, -1, 0, k, -1, 0, 1, -k, 0, 1, k, 0, k, 1, 0, -k, 1, 0, -1, k, 0, -1, -k, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
  const perPuff = name => {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUFFS * 4), 4);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  };
  puffAttr = perPuff('aPuff');
  lookAttr = perPuff('aLook');
  heartAttr = perPuff('aHeart');
  geometry.instanceCount = 0;
  mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: {
      uEnv: envUniform(), tPuff: { value: makePuffTexture() },
      uLightDir: { value: env.cloudLightDir }, uLight: { value: env.cloudLight },
      uReach: { value: new THREE.Vector2(REACH_M.high * FADE_FROM, REACH_M.high) },
    },
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
  }));
  mesh.frustumCulled = false;         // its puffs are placed in the shader
  // after everything solid, before smoke, tracers and the rotor's blur: those are nearly always nearer than a cloud
  mesh.renderOrder = -5;
  gfx.scene.add(mesh);
}

/** Once a frame, with where the eye is: keeps clouds standing all round it and in the right order. */
export function updateClouds(eye) {
  const x = eye.x + env.cloudShift.x, z = eye.z + env.cloudShift.y;
  const weather = filled.cover !== env.cloudCover || filled.baseM !== env.cloudBaseM || filled.reach !== reachNow();
  const moved = !(Math.hypot(x - filled.x, z - filled.z) < REFILL_M);
  if (weather || moved) {
    fill(x, z);
    sort(x, eye.y, z);
  } else if (!(Math.hypot(x - sorted.x, eye.y - sorted.y, z - sorted.z) < SORT_M)) {
    sort(x, eye.y, z);
  }
}
