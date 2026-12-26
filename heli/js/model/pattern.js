// The ground pattern both the terrain shader and the scenery read: districts, their fields, shelterbelts, town
// plots. Pure. The land is cut into districts a few kilometres across (the cells round scattered points); each has
// its own direction and size of field block, so no two stretches of country are ruled the same way. The shader
// works the same sums out per pixel (PATTERN_GLSL below is this file's arithmetic, written again) and looks the
// same hash table up as a texture, so trees stand exactly on the belts it paints.
import { makeRandom } from './rng.js';

export const HASH_SIZE = 256;
export const TILE_M = 440;            // the scenery's tiles (scenery.js); no longer the size of a field
export const BELT_HALF_M = 9;         // half the width of a shelterbelt
export const BELT_WEST_MIN = 0.52;    // a block has a belt on its low-u edge when its third hash byte is above this
export const BELT_NORTH_MIN = 0.60;   // and on its low-v edge when its fourth is above this
export const BELT_TREE_M = 12;        // a belt's trees, about: how long the shadow is that the shader paints far away
export const PLOT_M = 26;             // one building plot in a town
export const DISTRICT_M = 3600;       // the grid the districts' middles are scattered on
export const DISTRICT_JITTER = 0.5;   // each middle lies within this share of a grid cell round the cell's middle
export const SEAM_HALF_M = 7;         // along the seam between two districts runs a strip of grass this wide each side, with a track
export const BLOCK_MIN_M = 380, BLOCK_STEP_M = 40, BLOCK_STEPS = 7;     // a block is 380 to 620 m across its short side
export const PIVOT_MIN_M = 640, PIVOT_STEP_M = 40, PIVOT_STEPS = 4;     // irrigated districts: square blocks, a circle in each
export const PIVOT_SHARE = 30;        // of 256 districts, this many are irrigated
export const PIVOT_RADIUS = 0.47;     // of the block's side

let bytes = null;
/** The hash table: HASH_SIZE x HASH_SIZE RGBA bytes, the same every run. */
export function makeHashBytes() {
  if (bytes) return bytes;
  const random = makeRandom(7919);
  bytes = new Uint8Array(HASH_SIZE * HASH_SIZE * 4);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(random() * 256);
  return bytes;
}

const wrap = v => ((v % HASH_SIZE) + HASH_SIZE) % HASH_SIZE;
/** Byte `c` (0..3) of the hash of integer cell (cx, cz), as 0..1: what the shader's H(cell) returns. */
export function hashAt(cx, cz, c) {
  return makeHashBytes()[(wrap(cz) * HASH_SIZE + wrap(cx)) * 4 + c] / 255;
}

/** A whole number 0 .. 2^32-1 from two whole numbers: the shader's ihash(), bit for bit. */
export function ihash(i, j) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
/** A number 0..1 from two whole numbers and a salt: the same on every call and every device, with no table behind it. */
export function cellHash(i, j, salt) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(salt, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const again = h => { const k = Math.imul(h, 0x9e3779b1); return (k ^ (k >>> 15)) >>> 0; };

const SEED_X = new Float64Array(4), SEED_Z = new Float64Array(4), SEED_D = new Float64Array(4);

/**
 * The district a point lies in. Fills and returns `out`: ci and cj (which district: the cell its middle was
 * thrown into), id (a number of its own, for seeding), midX and midZ (its middle: its blocks are counted from
 * there, and its axes turn about there), cos and sin of the direction its blocks run in, blockU and blockV (a
 * block's size along its two axes, metres), saltU and saltV (what its block numbers are shifted by before they
 * are hashed), pivots (true: irrigated, a circle in every block), seamM (how far the point is from the nearest
 * other district).
 *
 * Why the axes turn about the district's own middle and the direction is worked out without sine or cosine: the
 * shader repeats this sum on the graphics chip, where those two functions may be wrong in the fourth decimal.
 * About the world's origin, up to 130 km away, that would move a painted belt tens of metres off its trees;
 * about a middle at most a few kilometres away, with a direction made by dividing two numbers by their length,
 * it moves it less than a hand's breadth.
 */
export function districtAt(x, z, out) {
  const gx = x / DISTRICT_M, gz = z / DISTRICT_M;
  const bi = Math.floor(gx - 0.5), bj = Math.floor(gz - 0.5);
  // the four middles round the point; the nearest is the point's district (with this little jitter no other can be)
  let near = 0, ci = 0, cj = 0;
  for (let k = 0; k < 4; k++) {
    const i = bi + (k & 1), j = bj + (k >> 1);
    const h = ihash(i, j);
    SEED_X[k] = (i + 0.5 + ((h & 255) / 255 - 0.5) * DISTRICT_JITTER) * DISTRICT_M;
    SEED_Z[k] = (j + 0.5 + (((h >>> 8) & 255) / 255 - 0.5) * DISTRICT_JITTER) * DISTRICT_M;
    SEED_D[k] = (x - SEED_X[k]) * (x - SEED_X[k]) + (z - SEED_Z[k]) * (z - SEED_Z[k]);
    if (SEED_D[k] < SEED_D[near]) near = k;
    if (k === near) { ci = i; cj = j; }
  }
  // the seam with each of the others is the line halfway between the two middles
  let seamM = Infinity;
  for (let k = 0; k < 4; k++) {
    if (k === near) continue;
    seamM = Math.min(seamM, (SEED_D[k] - SEED_D[near]) / (2 * Math.hypot(SEED_X[k] - SEED_X[near], SEED_Z[k] - SEED_Z[near])));
  }
  out.seamM = seamM;
  return districtOf(ci, cj, out);
}

/** The same for the district whose middle was thrown into cell (ci, cj): everything but seamM. */
export function districtOf(ci, cj, out) {
  const id = ihash(ci, cj);
  const h2 = again(id);
  out.ci = ci;
  out.cj = cj;
  out.id = id;
  out.midX = (ci + 0.5 + ((id & 255) / 255 - 0.5) * DISTRICT_JITTER) * DISTRICT_M;
  out.midZ = (cj + 0.5 + (((id >>> 8) & 255) / 255 - 0.5) * DISTRICT_JITTER) * DISTRICT_M;
  // somewhere in a quarter turn: the point `across` of the way from (1, 0) to (0, 1), pushed out to the unit circle
  const across = ((id >>> 16) & 255) / 256, length = Math.hypot(1 - across, across);
  out.cos = (1 - across) / length;
  out.sin = across / length;
  out.pivots = ((h2 >>> 8) & 255) < PIVOT_SHARE;
  if (out.pivots) {
    out.blockU = PIVOT_MIN_M + PIVOT_STEP_M * ((((id >>> 24) & 255) * PIVOT_STEPS) >> 8);
    out.blockV = out.blockU;
  } else {
    out.blockU = BLOCK_MIN_M + BLOCK_STEP_M * ((((id >>> 24) & 255) * BLOCK_STEPS) >> 8);
    out.blockV = out.blockU * (1 + 0.5 * (((h2 & 255) * 3) >> 8));
  }
  out.saltU = (h2 >>> 16) & 255;
  out.saltV = (h2 >>> 24) & 255;
  return out;
}

/** A world point in a district's own axes (u along its blocks' first side, v along the second), and back. */
export const toU = (d, x, z) => d.cos * (x - d.midX) + d.sin * (z - d.midZ);
export const toV = (d, x, z) => -d.sin * (x - d.midX) + d.cos * (z - d.midZ);
export const toX = (d, u, v) => d.midX + d.cos * u - d.sin * v;
export const toZ = (d, u, v) => d.midZ + d.sin * u + d.cos * v;

/** True when block (cu, cv) of a district carries a shelterbelt along its low-u edge (the line u = cu * blockU). */
export function beltOnLowU(d, cu, cv) {
  return hashAt(cu + d.saltU, cv + d.saltV, 2) >= BELT_WEST_MIN && !d.pivots;
}
export function beltOnLowV(d, cu, cv) {
  return hashAt(cu + d.saltU, cv + d.saltV, 3) >= BELT_NORTH_MIN - 1e-6 && !d.pivots;
}

const glsl = v => (Number.isInteger(v) ? v.toFixed(1) : String(v));
/**
 * GLSL (ES 3.0: whole-number arithmetic) for a fragment shader: districtAt() as above. Needs nothing else.
 * `mid` comes back as the district's middle, `turn` as (cos, sin), `block` as (blockU, blockV), `salt` as
 * (saltU, saltV), `pivots` as 0 or 1. A point in the district's axes is `turn` applied to (p - mid). No sine or
 * cosine in here: see districtAt above.
 */
export const PATTERN_GLSL = /* glsl */`
uint ihash(ivec2 c){
  uint h=uint(c.x)*374761393u^uint(c.y)*668265263u;
  h=(h^(h>>13u))*1274126177u;
  return h^(h>>16u);
}
void districtAt(vec2 p,out vec2 mid,out vec2 turn,out vec2 block,out vec2 salt,out float pivots,out float seamM){
  vec2 g=p/${glsl(DISTRICT_M)};
  ivec2 b=ivec2(floor(g-0.5));
  vec2 s[4];
  float d[4];
  float d1=1e12;
  vec2 s1=vec2(0.0);
  uint id=0u;
  for(int k=0;k<4;k++){
    ivec2 c=b+ivec2(k&1,k>>1);
    uint h=ihash(c);
    s[k]=(vec2(c)+0.5+(vec2(float(h&255u),float((h>>8u)&255u))/255.0-0.5)*${glsl(DISTRICT_JITTER)})*${glsl(DISTRICT_M)};
    vec2 e=p-s[k];
    d[k]=dot(e,e);
    if(d[k]<d1){d1=d[k];s1=s[k];id=h;}
  }
  seamM=1e9;
  for(int k=0;k<4;k++){
    // (the nearest one against itself gives nothing over nothing: the largest number instead)
    float span=length(s[k]-s1);
    seamM=min(seamM,span>1.0?(d[k]-d1)/(2.0*span):1e9);
  }
  uint h2=id*0x9e3779b1u;
  h2=h2^(h2>>15u);
  float across=float((id>>16u)&255u)/256.0;
  turn=normalize(vec2(1.0-across,across));
  mid=s1;
  pivots=((h2>>8u)&255u)<${PIVOT_SHARE}u?1.0:0.0;
  uint size=(id>>24u)&255u;
  if(pivots>0.5){
    block=vec2(${glsl(PIVOT_MIN_M)}+${glsl(PIVOT_STEP_M)}*float((size*${PIVOT_STEPS}u)>>8u));
  }else{
    block.x=${glsl(BLOCK_MIN_M)}+${glsl(BLOCK_STEP_M)}*float((size*${BLOCK_STEPS}u)>>8u);
    block.y=block.x*(1.0+0.5*float(((h2&255u)*3u)>>8u));
  }
  salt=vec2(float((h2>>16u)&255u),float((h2>>24u)&255u));
}
`;
