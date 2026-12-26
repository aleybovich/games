// The heaped clouds: each is a handful of soft puffs, flat pictures that turn to face the eye, standing where the
// cloud field (env.js) is thick, with flat bases at one height. They are real things in the world: one can fly
// under, round and over them, the near ones pass faster than the far ones, and their shadows (the same field, read
// by the ground's shader) lie under them. A puff's picture carries its roundness, so the light of the hour shades
// it: lit on the sun's side and on top, grey underneath, bright-rimmed against the sun.
// A pixel of cloud costs one texture read for each puff over it; a pixel of clear sky costs nothing here. What a
// whole view costs is kept in bounds wherever the eye is: see "what a view may cost" below.
import { THREE } from './three.js';
import { gfx } from './gfx.js';
import { env, ENV_GLSL, envUniform, CLOUD_FIELD_M, CLOUD_FIELD_WEIGHTS, CLOUD_FIELD_SHIFT, cloudThickness } from './env.js';
import { textures } from './textures.js';
import { makeRandom, nextRandom, lerp, clamp, smoothstep } from '../model/rng.js';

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

// ---- what a view may cost ---------------------------------------------------------------------------------------
// Every puff over a pixel is paid for, and a phone can pay for about four screens of them. From well under the
// bases a level view holds few puffs; an eye in the layer looks along all of them at once, and has the nearest
// all round it. So the nearer the eye is to the layer, the shorter the clouds are drawn, the more of the far puffs
// are left out, and the sooner a puff it is coming up to gives way (it never fills the screen). All of it is done
// by the vertex shader from a few numbers, so it follows the eye smoothly and costs nothing to change.
// Measured on an upright phone at low quality, in screens of puffs drawn (four in ten of those pixels are clear
// air and thrown away): at most 4.8 from under the layer with the nose up, 4.1 in it and over it, 2.3 at setCloudDetail(0).
const LAYER_FROM_M = 700;             // this far under the bases the eye begins to count as coming into the layer,
const LAYER_AT_M = 100;               // and this far under them it is in it (and so is every eye above them)
const REACH_AMONG = 0.5;              // of the reach: how far clouds are drawn for an eye in the layer
// the share of puffs left out of the far ones, and where "far" begins and is complete, metres: for an eye well
// under the bases (the far ones are low in the haze there) and for one in the layer
const SPARSE_UNDER = [0.3, 9000, 18000];
const SPARSE_AMONG = [0.5, 4000, 9000];
// as the eye comes up to a puff, by the puff's radius over its distance: [it is drawn no larger than this, it begins
// to thin away at this, it is gone at this]
const CLOSE_UNDER = [0.50, 0.42, 0.85];
const CLOSE_AMONG = [0.42, 0.32, 0.62];
// where a puff has given way the air is not clear: the eye is in the cloud, and everything greys out (env.cloudFog,
// which every material's haze takes). By the eye's distance from a puff's middle, in the puff's radii:
const FOG_FROM = 1.5, FOG_FULL = 0.6;
const FOG_PER_M = 1 / 350;            // in the thick of it one sees a few hundred metres
const FOG_OVER_BASE_M = [-50, 150];   // and none of it under the flat bases
const SIDES = 8;                      // of the shape a puff's picture is drawn on
const GONE_BELOW = 0.02;              // a puff that shows less than this is not drawn at all
// and where the weather is heavy that is still not enough, so the puffs are counted: what a level view would hold
// in each direction of the compass, in screens, and where that is over the budget puffs are left out that way
const SECTORS = 12;
const BUDGET_SCREENS = 3.4;
const SEEN_UP = 0.75;                 // the sine of how far over or under the level a puff can be and still be in such a view
const MOST_LEFT_OUT = 0.6;
const EASE = 0.08;                    // of the way to a new count each frame: nothing pops
const WIDE = [1, 0.4];                // a puff is drawn this much wider than tall: from, and up to so much more
const DETAIL_REACH = 0.5;             // setCloudDetail(0): of the reach,
const DETAIL_SPARSE = 0.5;            // the share of all puffs left out,
const DETAIL_BUDGET = 0.5;            // and of the budget
const DETAIL_EASE_S = 1;              // a change of it is made over this long: far clouds sink into the haze, none pops
const DETAIL_MOST = 0.1;              // and never more than this much of it in one frame, however long the frame took

const VERTEX = /* glsl */`
attribute vec4 aPuff;                 // its middle: x and z on the cloud field (which drifts over the ground), y, its radius
attribute vec4 aLook;                 // which picture, mirrored (-1) or not (1), its cloud's base, its cloud's depth
attribute vec4 aHeart;                // the middle of its cloud (as aPuff's), and how far the cloud reaches sideways
uniform vec2 uReach;                  // metres: the far puffs thin away from here, and are gone here
uniform vec3 uClose;                  // radius over distance: drawn no larger than this, thins away from this, gone at this
uniform vec4 uSparse;                 // the share of puffs left out near and far, "far" beginning and complete at these metres
uniform vec2 uShape[${TILES * TILES * SIDES}];   // the corners of the shape each picture is drawn on (shapeRound)
uniform float uFewer[${SECTORS}];     // the share of puffs left out in each direction of the compass (weighDirections)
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
  // a puff the eye is coming up to is drawn no larger in the view than it was a moment before: it is on its way out
  float radius=min(aPuff.w,uClose.x*range);
  // nothing of a cloud hangs below its base, so the picture is not drawn there either: a third fewer pixels
  float cut=(aLook.z-0.04*aLook.w-middle.y)/(radius*max(up.y,0.05));
  vec2 shape=uShape[int(aLook.x+0.5)*${SIDES}+int(position.z+0.5)];
  vec2 corner=vec2(shape.x*aLook.y,max(shape.y,min(cut,0.9)));
  // no two puffs quite the same shape: each is drawn a little wider than it is tall, by its own amount
  float wide=${WIDE[0].toFixed(1)}+${WIDE[1].toFixed(1)}*fract(aPuff.w*0.0137+aLook.x*0.31);
  vec4 world=vec4(middle+(right*(corner.x*wide)+up*corner.y)*radius,1.0);
  vec2 tile=vec2(mod(aLook.x,${TILES}.0),floor(aLook.x/${TILES}.0));
  vUv=(tile+vec2(corner.x*aLook.y,corner.y)*0.5+0.5)/${TILES}.0;
  vHeight=(world.y-aLook.z)/aLook.w;
  vRight=right;
  vUp=up;
  vOut=-away;
  vFromHeart=(world.xyz-vec3(aHeart.x-CLOUD_SHIFT.x,aHeart.y,aHeart.z-CLOUD_SHIFT.y))/aHeart.w;
  vFromHeart.y*=aHeart.w/(aLook.w*0.7);
  // a puff the eye is coming up to thins away rather than fill the screen, and the far ones come out of the haze
  float shows=(1.0-smoothstep(uReach.x,uReach.y,range))*(1.0-smoothstep(uClose.y,uClose.z,aPuff.w/max(range,1.0)));
  // some are left out altogether, always the same ones: each has a number of its own, and the low numbers go first
  float own=fract(aPuff.x*0.00731+aPuff.z*0.00419+aPuff.w*0.137);
  float fewer=mix(uSparse.x,uSparse.y,smoothstep(uSparse.z,uSparse.w,range));
  float sector=fract(atan(away.x,away.z)/${(2 * Math.PI).toFixed(6)}+0.5)*${SECTORS}.0-0.5;
  float thatWay=mix(uFewer[int(mod(floor(sector)+${SECTORS}.0,${SECTORS}.0))],uFewer[int(mod(floor(sector)+1.0,${SECTORS}.0))],fract(sector));
  fewer=1.0-(1.0-fewer)*(1.0-thatWay);
  shows*=clamp((own-fewer*1.1)*10.0+1.0,0.0,1.0);
  vLook=vec4(aLook.y,shows,max(dot(away,uLightDir),0.0),clamp(away.y*1.5,0.0,1.0));
  // the haze is worked out once for the whole puff: it is far away and small in the view, or near and hardly hazed
  vHaze=vec4(hazeColor(away),hazeAmount(middle));
  // what does not show is not drawn: all its corners go to one place outside the view, and no pixel is paid for
  gl_Position=shows<${GONE_BELOW}?vec4(2.0,2.0,2.0,1.0):projectionMatrix*viewMatrix*world;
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
let detail = 1;                       // how much cloud is drawn now (setCloudDetail says how much is wanted)
let detailWanted = 1, detailAtMs = 0;
let drawn = false;                    // a frame with clouds has been worked out: from then on a change is eased
let shapeArea = 3;                    // of the shape a picture is drawn on, the picture's square being 2 by 2 (shapeRound)
const loads = new Float32Array(SECTORS);
const leaveOut = new Float32Array(SECTORS);         // what uFewer is on its way to
const fewerThatWay = new Float32Array(SECTORS);     // uFewer
const filled = { x: NaN, z: NaN, cover: -1, baseM: -1, reach: 0 };
const sorted = { x: NaN, y: NaN, z: NaN };
// one cloud's own random numbers and where it stands, kept here so that standing the clouds makes no rubbish
const dice = { seed: 0 };
const random = () => nextRandom(dice);
const heap = { x: 0, z: 0, cos: 1, sin: 0, reach: 0, baseM: 0, depth: 0 };
const farthestFirst = (a, b) => farness[b] - farness[a];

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

/**
 * The eight-sided shape that just holds one puff's picture, as its corners in the picture's own square (-1..1): the
 * clear air round the picture is not drawn, which is a third of the pixels a whole square would cost.
 */
function shapeRound(bulge, corners) {
  const MARGIN = 3 / TILE * 2;                      // what the texture's smoothing spreads the picture by
  const reach = new Float32Array(SIDES).fill(-2);   // how far the picture reaches in each of eight directions
  for (let j = 0; j < TILE; j++) {
    for (let i = 0; i < TILE; i++) {
      if (bulge[j * TILE + i] <= 0.01) continue;    // paintPuff: nothing is there
      const x = (i + 0.5) / TILE * 2 - 1, y = (j + 0.5) / TILE * 2 - 1;
      for (let k = 0; k < SIDES; k++) {
        const angle = k * Math.PI * 2 / SIDES;
        reach[k] = Math.max(reach[k], x * Math.cos(angle) + y * Math.sin(angle));
      }
    }
  }
  for (let k = 0; k < SIDES; k++) {
    // the corner between this side and the next: where their two lines cross
    const a = k * Math.PI * 2 / SIDES, b = (k + 1) * Math.PI * 2 / SIDES;
    const ha = reach[k] + MARGIN, hb = reach[(k + 1) % SIDES] + MARGIN;
    const det = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b);
    corners[k].set((ha * Math.sin(b) - hb * Math.sin(a)) / det, (hb * Math.cos(a) - ha * Math.cos(b)) / det);
  }
  let area = 0;
  for (let k = 0; k < SIDES; k++) {
    const here = corners[k], next = corners[(k + 1) % SIDES];
    area += (here.x * next.y - next.x * here.y) / 2;
  }
  return area;
}

/** The puffs' pictures in one texture, and into `shapes` the corners each is drawn on (SIDES for each picture). */
function makePuffTexture(shapes) {
  const random = makeRandom(20261226);
  const size = TILE * TILES;
  const bytes = new Uint8Array(size * size * 4);
  let area = 0;
  for (let tile = 0; tile < TILES * TILES; tile++) {
    const bulge = puffBulge(random);
    paintPuff(bytes, tile % TILES, Math.floor(tile / TILES), bulge);
    area += shapeRound(bulge, shapes.slice(tile * SIDES, (tile + 1) * SIDES));
  }
  shapeArea = area / (TILES * TILES) * (WIDE[0] + WIDE[1] / 2);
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
  // x and y are within one repeat, so one step either way wraps at most once
  const left = (x0 + size) % size, right = (x0 + 1) % size;
  const top = ((y0 + size) % size) * size, bottom = ((y0 + 1) % size) * size;
  return lerp(lerp(data[(top + left) * 4 + channel], data[(top + right) * 4 + channel], tx),
    lerp(data[(bottom + left) * 4 + channel], data[(bottom + right) * 4 + channel], tx), ty) / 255;
}

/** The cloud field at a place on its own ground (the world's x and z plus the drift): env.js's `cloudField`, before its threshold. */
function fieldAt(x, z) {
  const weather = CLOUD_FIELD_M[0], cloud = CLOUD_FIELD_M[1], edge = CLOUD_FIELD_M[2];
  return noiseAt(x / weather, z / weather, 0) * CLOUD_FIELD_WEIGHTS[0]
    + noiseAt(x / cloud + CLOUD_FIELD_SHIFT, z / cloud + CLOUD_FIELD_SHIFT, 1) * CLOUD_FIELD_WEIGHTS[1]
    + noiseAt(x / edge, z / edge, 3) * CLOUD_FIELD_WEIGHTS[2];
}

/** One more puff on the cloud being heaped: so far along and across its axis (the cloud's reach being 1), so many radii up. */
function addPuff(radius, along, across, up) {
  if (count >= MAX_PUFFS) return;
  const o = count * FLOATS;
  const y = heap.baseM + radius * up;
  puffs[o] = heap.x + (heap.cos * along - heap.sin * across * 0.5) * heap.reach;
  puffs[o + 1] = y;
  puffs[o + 2] = heap.z + (heap.sin * along + heap.cos * across * 0.5) * heap.reach;
  puffs[o + 3] = radius;
  puffs[o + 4] = Math.floor(random() * TILES * TILES);
  puffs[o + 5] = random() < 0.5 ? -1 : 1;
  puffs[o + 6] = heap.baseM;
  count++;
  heap.depth = Math.max(heap.depth, y + radius * 0.8 - heap.baseM);
}

/** The cloud of one square of the field, if the field is thick enough there: always the same cloud for the same square. */
function addCloud(i, j, cover, baseM) {
  dice.seed = Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ 0x5bd1e995;
  const x = (i + 0.2 + 0.6 * random()) * CELL_M, z = (j + 0.2 + 0.6 * random()) * CELL_M;
  const thick = cloudThickness(fieldAt(x, z), cover);
  if (thick < THIN_BELOW) return;
  const size = lerp(0.7, 1.45, thick) * (0.8 + 0.4 * random());
  const lobes = 4 + Math.floor(thick * 3 + random());
  const axis = random() * Math.PI;                  // a cloud is longer one way than the other
  const reach = CELL_M * 0.42 * size;               // the big ones run into their neighbours
  const first = count;
  heap.x = x; heap.z = z; heap.cos = Math.cos(axis); heap.sin = Math.sin(axis); heap.reach = reach; heap.baseM = baseM; heap.depth = 0;
  // the body: puffs side by side, sitting low on the base, which cuts them flat where they are widest
  for (let k = 0; k < lobes; k++) {
    const along = (random() - 0.5) * 2, across = (random() - 0.5) * 2;
    const radius = lerp(PUFF_M[0], PUFF_M[1], random()) * size * (1 - 0.35 * Math.abs(along));
    addPuff(radius, along, across, 0.08 + 0.20 * random());
  }
  // where the field is thick the cloud has grown: a second storey on the body, and on the thickest a tower
  const storeys = thick > 0.7 ? 2 : thick > 0.35 ? 1 : 0;
  for (let k = 0; k < storeys; k++) {
    const radius = lerp(PUFF_M[0], PUFF_M[1], 0.4 + 0.6 * random()) * size * 0.8;
    const along = (random() - 0.5) * 0.9, across = (random() - 0.5) * 0.9;
    addPuff(radius, along, across, 0.85 + 0.45 * random());
  }
  if (thick > 0.6) {
    const along = (random() - 0.5) * 0.4, across = (random() - 0.5) * 0.4;
    addPuff(lerp(PUFF_M[0], PUFF_M[1], 0.5) * size * 0.62, along, across, 2.3 + 0.6 * random());
  }
  const depth = heap.depth;
  const heartY = baseM + depth * 0.3;
  for (let k = first; k < count; k++) {
    const o = k * FLOATS;
    puffs[o + 7] = depth;
    puffs[o + 8] = x; puffs[o + 9] = heartY; puffs[o + 10] = z; puffs[o + 11] = reach + PUFF_M[0] * size;
  }
}

const reachNow = () => REACH_M[gfx.quality] || REACH_M.high;

/** Reads the field again round a place on it and stands a cloud wherever it is thick. Makes no rubbish. */
function fill(x, z) {
  count = 0;
  const cover = env.cloudCover, baseM = env.cloudBaseM;
  const shown = reachNow();
  const reach = shown + REFILL_M;
  if (cover > 0) {
    for (let j = Math.floor((z - reach) / CELL_M); j <= Math.floor((z + reach) / CELL_M); j++) {
      for (let i = Math.floor((x - reach) / CELL_M); i <= Math.floor((x + reach) / CELL_M); i++) {
        if (Math.hypot((i + 0.5) * CELL_M - x, (j + 0.5) * CELL_M - z) < reach) addCloud(i, j, cover, baseM);
      }
    }
  }
  filled.x = x; filled.z = z; filled.cover = cover; filled.baseM = baseM; filled.reach = shown;
}

/**
 * Far to near from the eye, so that each puff is drawn over the ones behind it, and into the buffers the shader
 * reads. Makes no rubbish: it runs every couple of seconds of flight.
 */
function sort(x, y, z) {
  for (let k = 0; k < MAX_PUFFS; k++) {
    const o = k * FLOATS;
    // the places past the last puff sort to the end
    farness[k] = k < count ? (puffs[o] - x) * (puffs[o] - x) + (puffs[o + 1] - y) * (puffs[o + 1] - y) + (puffs[o + 2] - z) * (puffs[o + 2] - z) : -1;
    order[k] = k;
  }
  order.sort(farthestFirst);
  const puff = puffAttr.array, look = lookAttr.array, heart = heartAttr.array;
  for (let k = 0; k < count; k++) {
    const from = order[k] * FLOATS, to = k * 4;
    for (let n = 0; n < 4; n++) {
      puff[to + n] = puffs[from + n];
      look[to + n] = puffs[from + 4 + n];
      heart[to + n] = puffs[from + 8 + n];
    }
  }
  puffAttr.needsUpdate = true;
  lookAttr.needsUpdate = true;
  heartAttr.needsUpdate = true;
  mesh.geometry.instanceCount = count;
  mesh.visible = count > 0;
  sorted.x = x; sorted.y = y; sorted.z = z;
  boundCost(y);
  weighDirections(x, y, z);
}

/**
 * How much cloud is drawn, 0..1: 1 is all of it, 0 is half the reach and half the puffs. For whoever watches the
 * frame rate (the game's governor, as a lever of the picture's level). It compiles nothing, and what it changes
 * comes or goes over a second: the far clouds out of or into the haze, the others one after another.
 */
export function setCloudDetail(level) {
  detailWanted = clamp(level, 0, 1);
  detailAtMs = performance.now();
  if (!drawn) detail = detailWanted;
}
/** Moves what is drawn toward what is wanted. True while it is on its way. */
function easeDetail() {
  if (detail === detailWanted) return false;
  const now = performance.now();
  const step = Math.min(DETAIL_MOST, Math.max(0, now - detailAtMs) / (DETAIL_EASE_S * 1000));
  detailAtMs = now;
  detail = detail < detailWanted ? Math.min(detailWanted, detail + step) : Math.max(detailWanted, detail - step);
  return true;
}

/** How deep in cloud the eye is, 0..1: by the nearest puff it is in or beside. Makes no rubbish: it runs every frame. */
function depthInCloud(x, y, z) {
  const over = smoothstep(env.cloudBaseM + FOG_OVER_BASE_M[0], env.cloudBaseM + FOG_OVER_BASE_M[1], y);
  if (over <= 0) return 0;
  let nearest = FOG_FROM;                           // in the puff's own radii
  for (let k = 0; k < count; k++) {
    const o = k * FLOATS;
    const dx = puffs[o] - x, dy = puffs[o + 1] - y, dz = puffs[o + 2] - z;
    const reach = puffs[o + 3] * nearest;
    if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < reach * reach) nearest = Math.sqrt(d2) / puffs[o + 3];
  }
  return over * (1 - smoothstep(FOG_FULL, FOG_FROM, nearest));
}

/** How far into the layer the eye is, 0 (well under the bases) to 1 (at them or over them). */
const amongAt = eyeY => smoothstep(env.cloudBaseM - LAYER_FROM_M, env.cloudBaseM - LAYER_AT_M, eyeY);

/** Sets what the vertex shader bounds the view's cost by ("what a view may cost", above), for an eye at this height. */
function boundCost(eyeY) {
  const among = amongAt(eyeY);
  const uniforms = mesh.material.uniforms;
  const reach = filled.reach * lerp(1, REACH_AMONG, among) * lerp(DETAIL_REACH, 1, detail);
  const fewer = DETAIL_SPARSE * (1 - detail);
  uniforms.uReach.value.set(reach * FADE_FROM, reach);
  uniforms.uClose.value.set(lerp(CLOSE_UNDER[0], CLOSE_AMONG[0], among), lerp(CLOSE_UNDER[1], CLOSE_AMONG[1], among), lerp(CLOSE_UNDER[2], CLOSE_AMONG[2], among));
  uniforms.uSparse.value.set(fewer, fewer + (1 - fewer) * lerp(SPARSE_UNDER[0], SPARSE_AMONG[0], among),
    lerp(SPARSE_UNDER[1], SPARSE_AMONG[1], among), lerp(SPARSE_UNDER[2], SPARSE_AMONG[2], among));
  for (let k = 0; k < SECTORS; k++) fewerThatWay[k] += (leaveOut[k] - fewerThatWay[k]) * EASE;
}

/**
 * Counts what a level view would hold in each direction, as the shader will draw it (boundCost has set how), and
 * sets how many puffs to leave out that way to keep within the budget. Makes no rubbish: it runs with every sort.
 */
function weighDirections(x, y, z) {
  if (!(gfx.camera.aspect > 0)) return;              // a window with no size yet: keep what was weighed before
  const uniforms = mesh.material.uniforms;
  const reach = uniforms.uReach.value, close = uniforms.uClose.value, sparse = uniforms.uSparse.value;
  const tanUp = Math.tan(gfx.camera.fov * Math.PI / 360), tanSide = tanUp * gfx.camera.aspect;
  const screen = 4 * tanUp * tanSide;                 // the view's area a metre in front of the eye
  const across = Math.atan(tanSide) / (Math.PI * 2) * SECTORS;      // half its width, in sectors
  loads.fill(0);
  for (let k = 0; k < count; k++) {
    const o = k * FLOATS;
    const dx = puffs[o] - x, dy = puffs[o + 1] - y, dz = puffs[o + 2] - z;
    const range = Math.hypot(dx, dy, dz);
    const size = puffs[o + 3] / Math.max(range, 1);
    if (range > reach.y || size > close.z || Math.abs(dy) > range * SEEN_UP) continue;
    const kept = 1 - lerp(sparse.x, sparse.y, smoothstep(sparse.z, sparse.w, range));
    const drawn = Math.min(size, close.x);
    const sector = ((Math.atan2(dx, dz) / (Math.PI * 2) + 0.5) % 1) * SECTORS - 0.5;
    const first = Math.floor(sector), share = sector - first;
    const area = shapeArea * drawn * drawn * kept / screen;
    loads[(first + SECTORS) % SECTORS] += area * (1 - share);
    loads[(first + 1) % SECTORS] += area * share;
  }
  const budget = BUDGET_SCREENS * lerp(DETAIL_BUDGET, 1, detail);
  for (let k = 0; k < SECTORS; k++) {
    // a view that looks this way: this sector and as much of its neighbours as the view is wide
    let held = loads[k] * Math.min(1, across * 2);
    for (let n = 1, left = across - 0.5; left > 0; n++, left -= 1) {
      held += (loads[(k + n) % SECTORS] + loads[(k - n + SECTORS * n) % SECTORS]) * Math.min(1, left);
    }
    leaveOut[k] = clamp(1 - budget / Math.max(held, 1e-6), 0, MOST_LEFT_OUT);
  }
}

export function initClouds() {
  const geometry = new THREE.InstancedBufferGeometry();
  // the shape's corners are numbered here (in z) and placed by the shader, each picture having its own
  const numbered = [];
  for (let k = 0; k < SIDES; k++) numbered.push(Math.cos(k * Math.PI * 2 / SIDES), Math.sin(k * Math.PI * 2 / SIDES), k);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(numbered, 3));
  const fan = [];
  for (let k = 1; k < SIDES - 1; k++) fan.push(0, k, k + 1);
  geometry.setIndex(fan);
  const shapes = [];
  for (let k = 0; k < TILES * TILES * SIDES; k++) shapes.push(new THREE.Vector2());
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
      uEnv: envUniform(), tPuff: { value: makePuffTexture(shapes) }, uShape: { value: shapes },
      uLightDir: { value: env.cloudLightDir }, uLight: { value: env.cloudLight },
      uReach: { value: new THREE.Vector2(REACH_M.high * FADE_FROM, REACH_M.high) },
      uClose: { value: new THREE.Vector3(...CLOSE_UNDER) }, uSparse: { value: new THREE.Vector4(0, 0, 1, 2) }, uFewer: { value: fewerThatWay },
    },
    // a mirrored picture's shape is wound the other way round: both ways are drawn
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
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
  drawn = true;
  // when a change of detail has arrived, the directions are weighed again for the budget that goes with it
  if (easeDetail() && detail === detailWanted && count > 0) { boundCost(eye.y); weighDirections(sorted.x, sorted.y, sorted.z); }
  boundCost(eye.y);
  env.cloudFog = FOG_PER_M * depthInCloud(x, eye.y, z);
}
