// What grows in each field, and where every plant of it stands. A field is one strip of a block of the country's
// pattern (pattern.js), or one irrigated circle; its crop goes by the field's own hash byte alone. The ground shader
// paints the crop from CROPS_GLSL, which is written out of the same table as the rules here, and the plants the
// picture stands near the eye (engine/scenery-crops.js) are on the painted rows. Nothing in here is solid: the simulation has no
// crops. Pure, and the same on every call.
import { COVER } from './mapdata.js';
import {
  BELT_HALF_M, SEAM_HALF_M, PIVOT_RADIUS, hashAt, cellHash, districtAt, districtOf, toU, toV, toX, toZ, beltOnLowU, beltOnLowV,
} from './pattern.js';
import { SHORE, noiseAt } from './ground.js';
import { smoothstep } from './rng.js';
import { ROAD_HALF_M, ROAD_VERGE_M, ROADSIDE_M, ROADSIDE_HALF_M, RAIL_VERGE_M } from './roads.js';

export const PLANT = { wheat: 0, sunflower: 1, corn: 2, beet: 3, poppy: 4, cornflower: 5, daisy: 6 };
/** How many kinds of field plant there are: the crops whose number is under this have plants, the others are paint only. */
export const FIELD_PLANTS = 4;
/** And of everything that grows near the eye: the wild flowers after them, each of them a clump about a metre across. */
export const PLANT_KINDS = 7;
/**
 * The crops. share: how many of a hundred fields. colour: what the field is painted, as a screen shows it, 0..1: its plants
 * seen from above with the shade between them. rowM: how far apart its rows are; dark, furrow, bare: how dark the paint is between
 * them, how deep the furrow is to the light, how much soil shows; shade: how much darker the
 * paint is right under the drawn plants. stepM: a plant this often along a row; tall: a plant's height
 * against the designer's, least and most; wide: its width against its height's stretch. canopyM: how high the crop stands as the
 * closed surface it is from the air (canopy.js; 0: it has none); tileM: how wide the picture of it from above is that is laid along
 * its rows (engine/crop-atlas.js), a whole number of rows; tramM: how far apart the sprayer's pairs of wheel tracks are (0: none show);
 * tops: how much brighter than the field's own colour its plants' tops are, all a look along the crop meets close by: taken off there.
 */
export const CROPS = [
  { name: 'wheat', share: 25, colour: [0.80, 0.63, 0.29], rowM: 0.9, dark: 0.07, furrow: 0.08, bare: 0.04, shade: 0.12, stepM: 1.1, tall: [0.92, 1.10], wide: 1.0, canopyM: 1.0, tileM: 10.8, tramM: 24, tops: 0.12 },
  { name: 'sunflower', share: 24, colour: [0.66, 0.53, 0.17], rowM: 1.4, dark: 0.20, furrow: 0.18, bare: 0.10, shade: 0.45, stepM: 0.62, tall: [0.86, 1.06], wide: 1.25, canopyM: 2.0, tileM: 11.2, tramM: 0, tops: 0.3 },
  { name: 'corn', share: 15, colour: [0.31, 0.41, 0.18], rowM: 1.4, dark: 0.18, furrow: 0.20, bare: 0.10, shade: 0.42, stepM: 0.55, tall: [0.90, 1.12], wide: 1.1, canopyM: 2.5, tileM: 11.2, tramM: 0, tops: 0 },
  { name: 'sugar beet', share: 9, colour: [0.31, 0.43, 0.20], rowM: 1.0, dark: 0.22, furrow: 0.16, bare: 0.25, shade: 0.30, stepM: 0.62, tall: [0.95, 1.25], wide: 1.15, canopyM: 0.55, tileM: 10, tramM: 24, tops: 0.05 },
  { name: 'stubble', share: 11, colour: [0.71, 0.61, 0.37], rowM: 0.9, dark: 0.05, furrow: 0.10, bare: 0.18, shade: 0, canopyM: 0, tileM: 14, tramM: 0, tops: 0 },
  { name: 'plough', share: 8, colour: [0.27, 0.22, 0.17], rowM: 1.8, dark: 0.10, furrow: 0.36, bare: 0, shade: 0, canopyM: 0, tileM: 10.8, tramM: 0, tops: 0 },
  { name: 'fallow', share: 8, colour: [0.50, 0.49, 0.28], rowM: 2.6, dark: 0.03, furrow: 0.05, bare: 0.60, shade: 0, canopyM: 0, tileM: 20.8, tramM: 0, tops: 0 },
];
/** A pair of wheel tracks: each wheel this far from the pair's middle, and nothing grows within half that width of the wheel's. */
export const TRAM_WHEEL_M = 0.95, TRAM_HALF_M = 0.32;
/** True where a crop is driven down by the sprayer's wheels: across: the place across the rows. */
export function onTram(crop, across) {
  const every = CROPS[crop].tramM;
  if (every === 0) return false;
  const from = Math.abs(across - (Math.floor(across / every) + 0.5) * every);
  return Math.abs(from - TRAM_WHEEL_M) < TRAM_HALF_M;
}
/** The straw of a stubble field whose own number (the blue of its hash) is under this has been baled; on the others it lies in lines yet. */
export const BALED = 0.62;
export const STUBBLE = 4;
const PLOUGH = 5;
// a field's hash byte is under CROP_TO[crop] and not under the one before; half a step off the bytes, so that no rounding can matter
const CROP_TO = [];
CROPS.reduce((sum, crop) => { CROP_TO.push(Math.round((sum + crop.share) * 2.56) - 0.5); return sum + crop.share; }, 0);
const PIVOT_BEET = 127.5, PIVOT_PLOUGH = 219.5;       // under a sprinkler: corn, beet from here, and now and then a circle just ploughed
/** The crop of a field by its hash value (0..1, the red of its hash): a number into CROPS. */
export function cropOf(hash, pivot) {
  const byte = hash * 255;
  if (pivot) return byte < PIVOT_BEET ? PLANT.corn : byte < PIVOT_PLOUGH ? PLANT.beet : PLOUGH;
  for (let k = 0; k < CROPS.length - 1; k++) if (byte < CROP_TO[k]) return k;
  return CROPS.length - 1;
}
/** Of a row's spacing: the paint is lightest (the plants) this far on from where the row's number begins. */
export const ROW_PHASE = 0.75;

const f = v => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const mean = [0, 1, 2].map(c => CROPS.reduce((sum, crop) => sum + crop.share / 100 * crop.colour[c] ** 2, 0));
const ladder = (value, type) => CROPS.slice(0, -1).map((crop, k) => `if(crop<${f(k + 0.5)})return ${type}(${value(crop)});`).join('\n  ') + `\n  return ${type}(${value(CROPS[CROPS.length - 1])});`;
/**
 * GLSL: cropAt(hash, pivots) is cropOf; fieldColor(crop) its paint (as light), fieldRows(crop) its rows (x: how far apart,
 * y: how dark between them, z: how deep the furrow, w: how much bare soil), fieldShade(crop) how much its plants shade the paint under them, fieldStand(crop)
 * how it stands (x: its canopy's height, y: its picture's width on the ground, z: how far apart its wheel tracks are, 0: none, w: how much brighter its tops are); FIELD_MEAN the mean of all fields.
 */
export const CROPS_GLSL = /* glsl */`
const vec3 FIELD_MEAN=vec3(${mean.map(v => v.toFixed(4)).join(',')});
float cropAt(float hash,float pivots){
  float b=hash*255.0;
  if(pivots>0.5)return b<${f(PIVOT_BEET)}?${f(PLANT.corn)}:b<${f(PIVOT_PLOUGH)}?${f(PLANT.beet)}:${f(PLOUGH)};
  ${CROP_TO.slice(0, -1).map((to, k) => `if(b<${f(to)})return ${f(k)};`).join('')}
  return ${f(CROPS.length - 1)};
}
vec3 fieldColor(float crop){
  ${ladder(crop => crop.colour.map(v => (v * v).toFixed(4)).join(','), 'vec3')}
}
float fieldShade(float crop){
  ${ladder(crop => f(crop.shade), 'float')}
}
vec4 fieldStand(float crop){
  ${ladder(crop => [crop.canopyM, crop.tileM, crop.tramM, crop.tops].map(f).join(','), 'vec4')}
}
vec4 fieldRows(float crop){
  ${ladder(crop => [crop.rowM, crop.dark, crop.furrow, crop.bare].map(f).join(','), 'vec4')}
}
`;

const CROP_MIN_MAP = 0.44;            // the shader paints a field whole from this much cropland at its middle
const CROP_MIN_HERE = 0.18;           // and this much under the pixel
const EAST = Math.PI / 2;             // the turn that has a plant's own z look east
const FLOWER_STEP_M = 1.5;            // a clump of wild flowers may stand in each square this wide
const DRIFT_M = [170, 130, 210];      // their drifts: how far the noise that makes them repeats, for poppies, cornflowers, daisies
const DRIFT_FROM = [0.50, 0.55, 0.54], DRIFT_TO = [0.68, 0.72, 0.74];       // where that noise is under the first none grow, over the second they are thick
const THICK = [0.80, 0.60, 0.42];     // the share of the squares that have a clump where they are thickest
const EDGE_IN_M = 3.5;                // poppies and cornflowers grow this far into wheat, stubble and fallow from a field's edge
const CELL_M = 4;                     // the map is asked once for each square this wide
const TRACK_M = 2.6;                  // no plant within this of the middle of a track (it is 3.4 m across)
const MARGIN_M = 0.9;                 // nor within this of the next strip
export const HEADLAND_M = 1.2;               // nor within this of where a circle ends
const OPEN_MOST_M = 14;               // openM: beyond this it does not matter how far
const MASK_M = 60;                    // and a share of the land cover over (or under) its limit counts as this many metres for a whole

/**
 * createCrops({ map, ground, keptOut }) -> { fieldAt, plantsIn }. ground: the painted masks (ground.js); keptOut(x, z,
 * marginM): plants.js's, true on a road or railway and on the ground of a base or a landmark.
 */
export function createCrops({ map, ground, keptOut }) {
  const d = {}, here = {}, at = {}, field = {}, box = {}, sides = {}, lane = {};
  const roads = map.roads || null;
  const { builtAt, wetAt } = ground;
  /** Metres to where the troops have trodden the crops down (front-field.js), under 0 in it. */
  const trodden = (x, z) => (map.trampledM ? map.trampledM(x, z) : Infinity);
  /** The canopy as it is painted: the shader lays its noise down twice (terrain.js: twice), where ground.js's mask has it once. */
  function canopyAt(x, z) {
    const share = map.coverAt(COVER.trees, x, z);
    if (share < 0.05) return 0;
    const n = noiseAt(x, z, 260, 1) + noiseAt(0.788 * x - 0.616 * z + 0.37 * 410, 0.616 * x + 0.788 * z + 0.37 * 410, 410, 1);
    return smoothstep(0.30, 0.52, share + (Math.min(1, Math.max(0, (n - 1) * 0.72 + 0.5)) - 0.5) * 0.45);
  }

  /**
   * The field (cu, cv, strip) of district d into `out`: crop (a number into CROPS), grows (false: the map has no
   * cropland at its middle, it is steppe), pivot, alongV (its rows run along v), lo and hi (the strip's two long sides,
   * on the axis across its rows), baled (its straw is in bales, if it is stubble), bu and bv (the block's low corner), tone, warm (its own shade, as the shader has it).
   */
  function fieldOf(d, cu, cv, strip, out) {
    const hu = cu + d.saltU, hv = cv + d.saltV;
    const stackU = hashAt(hu, hv, 0) >= 0.5;
    const strips = d.pivots ? 1 : 1 + Math.floor(hashAt(hu, hv, 1) * 2.99);
    if (strip >= strips) return null;
    const su = hu + strip * 37 + 11, sv = hv + strip * 17 + 5;
    out.pivot = d.pivots; out.alongV = stackU; out.strips = strips; out.strip = strip;
    out.bu = cu * d.blockU; out.bv = cv * d.blockV;
    const from = stackU ? out.bu : out.bv, size = stackU ? d.blockU : d.blockV;
    out.lo = from + size * strip / strips; out.hi = from + size * (strip + 1) / strips;
    const mid = (out.lo + out.hi) / 2, mu = d.pivots || !stackU ? out.bu + d.blockU / 2 : mid, mv = d.pivots || stackU ? out.bv + d.blockV / 2 : mid;
    out.midU = mu; out.midV = mv;
    out.crop = cropOf(hashAt(su, sv, 0), d.pivots);
    out.grows = map.coverAt(COVER.crop, toX(d, mu, mv), toZ(d, mu, mv)) >= CROP_MIN_MAP;
    out.tone = 0.86 + 0.28 * hashAt(su, sv, 1);
    out.warm = hashAt(su, sv, 3);
    out.baled = hashAt(su, sv, 2) < BALED;
    return out;
  }
  /** The field a point lies in, or null where there is none (steppe, a seam between districts, an irrigated block's corner). out.district is its district. */
  function fieldAt(x, z, out = {}) {
    districtAt(x, z, here);
    if (here.seamM < SEAM_HALF_M) return null;
    const u = toU(here, x, z), v = toV(here, x, z), cu = Math.floor(u / here.blockU), cv = Math.floor(v / here.blockV);
    const hu = cu + here.saltU, hv = cv + here.saltV;
    const strips = here.pivots ? 1 : 1 + Math.floor(hashAt(hu, hv, 1) * 2.99);
    const share = hashAt(hu, hv, 0) >= 0.5 ? u / here.blockU - cu : v / here.blockV - cv;
    fieldOf(here, cu, cv, Math.min(strips - 1, Math.floor(share * strips)), out);
    out.district = here;
    if (!out.grows || (here.pivots && Math.hypot(u - out.midU, v - out.midV) > PIVOT_RADIUS * here.blockU)) return null;
    return out;
  }

  // ---- the squares of the box being filled: which district each lies in and whether plants may stand there, asked once
  const cells = { n: 0, x0: 0, z0: 0, open: new Uint8Array(4096), ci: new Int32Array(4096), cj: new Int32Array(4096) };
  function askCells(x0, z0, sizeM) {
    const n = Math.min(64, Math.ceil(sizeM / CELL_M));
    cells.n = n; cells.x0 = x0; cells.z0 = z0;
    let any = false;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = x0 + (i + 0.5) * CELL_M, z = z0 + (j + 0.5) * CELL_M, k = j * n + i;
        districtAt(x, z, at);
        cells.ci[k] = at.ci; cells.cj[k] = at.cj;
        const open = at.seamM > SEAM_HALF_M + CELL_M * 0.71 && map.coverAt(COVER.crop, x, z) > CROP_MIN_HERE && canopyAt(x, z) < 0.35 && builtAt(x, z) < 0.1
          && map.coverAt(COVER.wetland, x, z) < 0.15 && map.coverAt(COVER.sand, x, z) < 0.12 && wetAt(x, z) < SHORE - 0.12
          && (!roads || roads.clear(x, z, ROADSIDE_M + ROADSIDE_HALF_M + 1, RAIL_VERGE_M + 4)) && !keptOut(x, z, 4) && trodden(x, z) > 0;
        cells.open[k] = open ? 1 : 0;
        any = any || open;
      }
    }
    return any;
  }

  /** The turn that lays a plant's own x along its row. */
  function rowTurn(d, field, u, v) {
    let ru = field.alongV ? 0 : 1, rv = field.alongV ? 1 : 0;
    if (field.pivot) { ru = -(v - field.midV); rv = u - field.midU; }
    return Math.atan2(-(d.sin * ru + d.cos * rv), d.cos * ru - d.sin * rv);
  }
  /** One plant, if it lies in the box and may stand there. */
  function plant(batch, d, field, crop, u, v, h1, h2) {
    const x = toX(d, u, v), z = toZ(d, u, v);
    if (x < box.x0 || x >= box.x1 || z < box.z0 || z >= box.z1 || batch.n >= batch.capacity) return;
    const k = Math.min(cells.n - 1, Math.floor((z - cells.z0) / CELL_M)) * cells.n + Math.min(cells.n - 1, Math.floor((x - cells.x0) / CELL_M));
    if (!cells.open[k] || cells.ci[k] !== d.ci || cells.cj[k] !== d.cj) return;
    const i = batch.n++, spec = CROPS[crop];
    const tone = field.tone * (0.88 + 0.24 * h2);
    batch.kind[i] = crop;
    batch.x[i] = x; batch.z[i] = z; batch.y[i] = map.heightAt(x, z);
    batch.h[i] = spec.tall[0] + (spec.tall[1] - spec.tall[0]) * h1;
    batch.wide[i] = batch.h[i] * spec.wide;
    batch.r[i] = tone * (1.05 - 0.09 * field.warm); batch.g[i] = tone; batch.b[i] = tone * (0.90 + 0.18 * field.warm);
    // (wheat is sown in a line, and a sunflower in bloom faces the morning)
    batch.turn[i] = crop === PLANT.wheat ? rowTurn(d, field, u, v) + (h2 - 0.5) * 0.5 : crop === PLANT.sunflower ? EAST + (h2 - 0.5) * 0.8 : h2 * Math.PI * 2;
    batch.deep[i] = (h1 * 7.13 + h2 * 3.71) % 1;
  }

  /**
   * The ground a field's plants stand on, on its district's axes: out.u0..u1, v0..v1. The track along each side of the block, and
   * the belt where there is one, and a margin beside the next strip are taken off. (Of an irrigated circle: its block.)
   */
  function boundsOf(d, field, cu, cv, out) {
    const clearLow = belt => (belt ? BELT_HALF_M + 4 + TRACK_M : TRACK_M), clearHigh = belt => (belt ? BELT_HALF_M + 1 : TRACK_M);
    out.u0 = field.bu + clearLow(beltOnLowU(d, cu, cv)); out.u1 = field.bu + d.blockU - clearHigh(beltOnLowU(d, cu + 1, cv));
    out.v0 = field.bv + clearLow(beltOnLowV(d, cu, cv)); out.v1 = field.bv + d.blockV - clearHigh(beltOnLowV(d, cu, cv + 1));
    const lo = field.lo + (field.strip > 0 ? MARGIN_M : 0), hi = field.hi - (field.strip < field.strips - 1 ? MARGIN_M : 0);
    if (field.alongV) { out.u0 = Math.max(out.u0, lo); out.u1 = Math.min(out.u1, hi); } else { out.v0 = Math.max(out.v0, lo); out.v1 = Math.min(out.v1, hi); }
    return out;
  }
  /**
   * How far inside open cropland of district d a point is, metres: over 0 plants may stand there, under 0 not (a seam, a road
   * and its verge, a railway, a wood, a town, water, a base). True to the metre beside a seam, a road or a railway; elsewhere
   * only its sign and its sense count. Never more than OPEN_MOST_M either way.
   */
  function openM(d, x, z) {
    districtAt(x, z, at);
    if (at.ci !== d.ci || at.cj !== d.cj) return -Math.min(OPEN_MOST_M, at.seamM + SEAM_HALF_M);
    let open = Math.min(OPEN_MOST_M, at.seamM - SEAM_HALF_M - TRACK_M);
    open = Math.min(open, (map.coverAt(COVER.crop, x, z) - CROP_MIN_HERE) * MASK_M, (0.15 - map.coverAt(COVER.wetland, x, z)) * MASK_M,
      (0.12 - map.coverAt(COVER.sand, x, z)) * MASK_M, (SHORE - 0.12 - wetAt(x, z)) * MASK_M, (0.35 - canopyAt(x, z)) * MASK_M, (0.1 - builtAt(x, z)) * MASK_M);
    if (open <= -OPEN_MOST_M) return -OPEN_MOST_M;
    if (roads) {
      roads.near(x, z, lane);
      open = Math.min(open, lane.road - (ROADSIDE_M + ROADSIDE_HALF_M + 1), lane.rail - (RAIL_VERGE_M + 4));
    }
    open = Math.min(open, trodden(x, z));
    if (open > 0 && keptOut(x, z, 4)) return -OPEN_MOST_M;
    return Math.max(-OPEN_MOST_M, open);
  }

  /** The plants of one field inside the box, whose range on the district's axes is (u0..u1, v0..v1). */
  function fieldPlants(batch, d, field, cu, cv, u0, v0, u1, v1) {
    const spec = CROPS[field.crop], salt = d.id | 0;
    if (field.pivot) {
      // rows round the circle's middle
      const du = (u0 + u1) / 2 - field.midU, dv = (v0 + v1) / 2 - field.midV, far = Math.hypot(du, dv), half = Math.hypot(u1 - u0, v1 - v0) / 2;
      const r1 = Math.min(far + half, PIVOT_RADIUS * d.blockU - HEADLAND_M);
      const span = half < far * 0.98 ? Math.asin(half / far) : Math.PI, toward = Math.atan2(dv, du);
      for (let k = Math.max(3, Math.ceil(Math.max(0, far - half) / spec.rowM - ROW_PHASE)); ; k++) {
        const r = (k + ROW_PHASE) * spec.rowM;
        if (r > r1) break;
        const n = Math.floor(2 * Math.PI * r / spec.stepM), m1 = Math.ceil((toward + span) / (2 * Math.PI) * n);
        for (let m = Math.floor((toward - span) / (2 * Math.PI) * n); m < m1; m++) {
          const own = ((m % n) + n) % n;
          const h1 = cellHash(k, own, salt ^ 101), h2 = cellHash(k, own, salt ^ 202), a = (own + 0.7 * h1) / n * 2 * Math.PI, off = r + (h2 - 0.5) * 0.12 * spec.rowM;
          plant(batch, d, field, field.crop, field.midU + Math.cos(a) * off, field.midV + Math.sin(a) * off, h1, h2);
        }
      }
      return;
    }
    boundsOf(d, field, cu, cv, sides);
    const a = field.alongV;
    const across0 = Math.max(a ? u0 : v0, a ? sides.u0 : sides.v0), across1 = Math.min(a ? u1 : v1, a ? sides.u1 : sides.v1);
    const along0 = Math.max(a ? v0 : u0, a ? sides.v0 : sides.u0), along1 = Math.min(a ? v1 : u1, a ? sides.v1 : sides.u1);
    const m0 = Math.ceil(along0 / spec.stepM), m1 = Math.floor(along1 / spec.stepM);
    for (let k = Math.ceil(across0 / spec.rowM - ROW_PHASE); (k + ROW_PHASE) * spec.rowM < across1; k++) {
      if (onTram(field.crop, (k + ROW_PHASE) * spec.rowM)) continue;
      for (let m = m0; m < m1; m++) {
        const h1 = cellHash(k, m, salt ^ 101), h2 = cellHash(k, m, salt ^ 202);
        const across = (k + ROW_PHASE + (h2 - 0.5) * 0.12) * spec.rowM, along = (m + 0.7 * h1) * spec.stepM;
        plant(batch, d, field, field.crop, a ? across : along, a ? along : across, h1, h2);
      }
    }
  }

  /**
   * Every field plant and every clump of wild flowers in the square of ground from (x0, z0), sizeM a side, into `batch`: kind (PLANT), x, y, z,
   * h (its stretch upward against the designer's size) and wide (its stretch sideways), r g b (its shade), turn
   * (radians), deep (0..1: its own number, by which plants thin out with distance).
   */
  function plantsIn(x0, z0, sizeM, batch) {
    batch.n = 0;
    if (askCells(x0, z0, sizeM)) fieldsIn(x0, z0, sizeM, batch);
    flowersIn(x0, z0, sizeM, batch);
    return batch;
  }
  function fieldsIn(x0, z0, sizeM, batch) {
    box.x0 = x0; box.z0 = z0; box.x1 = x0 + sizeM; box.z1 = z0 + sizeM;
    const known = [];
    for (let k = 0; k < cells.n * cells.n; k++) {
      if (!cells.open[k] || known.some(e => e[0] === cells.ci[k] && e[1] === cells.cj[k])) continue;
      known.push([cells.ci[k], cells.cj[k]]);
      districtOf(cells.ci[k], cells.cj[k], d);
      const us = [toU(d, x0, z0), toU(d, box.x1, z0), toU(d, x0, box.z1), toU(d, box.x1, box.z1)], vs = [toV(d, x0, z0), toV(d, box.x1, z0), toV(d, x0, box.z1), toV(d, box.x1, box.z1)];
      const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs);
      for (let cv = Math.floor(v0 / d.blockV); cv <= Math.floor(v1 / d.blockV); cv++) {
        for (let cu = Math.floor(u0 / d.blockU); cu <= Math.floor(u1 / d.blockU); cu++) {
          for (let strip = 0; strip < 3 && fieldOf(d, cu, cv, strip, field); strip++) {
            if (field.grows && field.crop < FIELD_PLANTS) fieldPlants(batch, d, field, cu, cv, u0, v0, u1, v1);
          }
        }
      }
    }
  }

  // ---- wild flowers: poppies and cornflowers in drifts along the edges of fields, the grass strips and the verges, daisies in the meadows
  const near = {}, edge = {};
  /** What wild flowers may grow at a point: 0 none, 1 the ones of the edges, 2 the meadow's. */
  function wildAt(x, z) {
    if (roads) {
      roads.near(x, z, near);
      if (near.road < ROAD_HALF_M + 2 || near.rail < RAIL_VERGE_M - 2) return 0;
      if (near.road < ROAD_VERGE_M + 1 || near.rail < RAIL_VERGE_M + 2) return 1;
    }
    districtAt(x, z, edge);
    if (map.coverAt(COVER.crop, x, z) < 0.10) return 2;
    if (edge.seamM < SEAM_HALF_M + 1) return edge.seamM > TRACK_M ? 1 : 0;
    const u = toU(edge, x, z), v = toV(edge, x, z), cu = Math.floor(u / edge.blockU), cv = Math.floor(v / edge.blockV);
    // how far past its track, or its belt, each of the block's four sides the point is
    let least = Infinity;
    for (let side = 0; side < 4; side++) {
      const low = side < 2, alongV = (side & 1) === 0;
      const belt = alongV ? beltOnLowU(edge, cu + (low ? 0 : 1), cv) : beltOnLowV(edge, cu, cv + (low ? 0 : 1));
      const far = alongV ? (low ? u - cu * edge.blockU : (cu + 1) * edge.blockU - u) : low ? v - cv * edge.blockV : (cv + 1) * edge.blockV - v;
      const from = belt ? (low ? BELT_HALF_M + 4 + TRACK_M - 0.6 : BELT_HALF_M + 0.4) : TRACK_M - 0.6;
      if (far < from) return belt && low && far > BELT_HALF_M + 0.3 && far < BELT_HALF_M + 2 ? 1 : 0;
      least = Math.min(least, far - from);
    }
    const strips = edge.pivots ? 1 : 1 + Math.floor(hashAt(cu + edge.saltU, cv + edge.saltV, 1) * 2.99), stackU = hashAt(cu + edge.saltU, cv + edge.saltV, 0) >= 0.5;
    const t = (stackU ? u / edge.blockU - cu : v / edge.blockV - cv) * strips, strip = Math.min(strips - 1, Math.floor(t)), wide = (stackU ? edge.blockU : edge.blockV) / strips;
    fieldOf(edge, cu, cv, strip, field);
    if (!field.grows) return 2;
    if (edge.pivots) return Math.hypot(u - field.midU, v - field.midV) > PIVOT_RADIUS * edge.blockU ? 2 : 0;
    if (strip > 0) least = Math.min(least, (t - strip) * wide);
    if (strip < strips - 1) least = Math.min(least, (strip + 1 - t) * wide);
    const name = CROPS[field.crop].name;
    return least < (name === 'wheat' || name === 'stubble' || name === 'fallow' ? EDGE_IN_M : 1) ? 1 : 0;
  }
  function flowersIn(x0, z0, sizeM, batch) {
    const i1 = Math.ceil((x0 + sizeM) / FLOWER_STEP_M), j1 = Math.ceil((z0 + sizeM) / FLOWER_STEP_M);
    for (let j = Math.ceil(z0 / FLOWER_STEP_M); j < j1; j++) {
      for (let i = Math.ceil(x0 / FLOWER_STEP_M); i < i1; i++) {
        const roll = cellHash(i, j, 301), h1 = cellHash(i, j, 302), h2 = cellHash(i, j, 303);
        const x = (i + 0.4 * h1) * FLOWER_STEP_M, z = (j + 0.4 * h2) * FLOWER_STEP_M;
        // (the noise is asked first: it rules most squares out)
        let kinds = 0;
        for (let k = 0; k < 3; k++) if (roll < THICK[k] * smoothstep(DRIFT_FROM[k], DRIFT_TO[k], noiseAt(x, z, DRIFT_M[k], k))) kinds |= 1 << k;
        if (!kinds || batch.n >= batch.capacity) continue;
        const wild = wildAt(x, z), k = wild === 2 ? (kinds & 4 ? 2 : -1) : wild === 1 ? (kinds & 1 ? 0 : kinds & 2 ? 1 : -1) : -1;
        if (k < 0 || canopyAt(x, z) > 0.3 || builtAt(x, z) > 0.15 || map.coverAt(COVER.wetland, x, z) > 0.2 || map.coverAt(COVER.sand, x, z) > 0.12
          || wetAt(x, z) > SHORE - 0.12 || keptOut(x, z, 1) || trodden(x, z) < 0) continue;
        const n = batch.n++, tone = 0.88 + 0.24 * h1;
        batch.kind[n] = PLANT.poppy + k;
        batch.x[n] = x; batch.z[n] = z; batch.y[n] = map.heightAt(x, z);
        batch.h[n] = 0.9 + 0.5 * h2; batch.wide[n] = 0.9 + 0.5 * h1;
        batch.r[n] = batch.g[n] = batch.b[n] = tone;
        batch.turn[n] = h1 * 2 * Math.PI; batch.deep[n] = cellHash(i, j, 304);
      }
    }
  }
  return { fieldAt, plantsIn, fieldOf, boundsOf, openM };
}
