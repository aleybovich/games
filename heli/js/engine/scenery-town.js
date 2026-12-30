// The town's cast: every kind of building the towns are made of (model/town.js: KIND says which, SPEC how much ground
// each takes), built in code with the shape kit. Each stands on y = 0, its front toward -z, in metres; walls go a
// few metres under the ground so a slope shows no daylight. Only what changes a silhouette is modelled: windows,
// balconies and doors are drawn by the wall shader (scenery-facade.js) from each face's style. Also here: the
// plain box that stands in for a tall building far away, and the colours an instance can have.
// These are the plain shapes: what Settings > Buildings: Plain draws, the town as it was before it had models
// (model/buildings.js). The houses keep the place in their lot they were made for.
import { makeShape, lin, scaled, PLAIN, TINTED } from './scenery-geo.js';
import { STYLE, farGrid } from './scenery-facade.js';
import { meshOf } from '../model/parts.js';
import { boundsOfShape, partsOfShape, shapeOf } from '../model/buildings.js';
import { LANDMARKS } from '../model/places.js';
import { KIND, KIND_COUNT, SPEC } from '../model/town.js';

const FOOT_M = -3;
/** The ruined flats as plain boxes: what still stands, the wall and the floors that hang over the gap, the heap in it. [x0, y0, z0, x1, y1, z1] */
export const BROKEN_BLOCK = [
  [-3, FOOT_M, -6.25, 33, 15.9, 6.25], [-33, FOOT_M, -6.25, -20.5, 15.9, 6.25], [-20.5, FOOT_M, -6.25, -18.5, 9.9, 6.25], [-18.5, FOOT_M, -6.25, -15.5, 3.9, 6.25],
  [-5, FOOT_M, -4, -3, 15.9, 4], [-7, FOOT_M, -4, -5, 10.4, -3.1], [-17.3, 6.7, -4.8, -16.8, 9.9, 2.8], [-19.3, 12.7, -4.8, -18.5, 15.9, 2.8],
  [-13, FOOT_M, -6, -5, 4.2, 7], [-14, FOOT_M, -9, -3, 2.6, 10.3],
];
const LANDMARK_KINDS = [KIND.derzhprom, KIND.kharkivCathedral, KIND.kharkivOpera, KIND.kharkivStation, KIND.kharkivTower];
if (KIND.mineHeadframe !== undefined) LANDMARK_KINDS.push(KIND.mineHeadframe);
// The mine fits the usual reach (58 m from the middle) and height.
const fixed = LANDMARKS.filter(mark => mark.headingDeg !== undefined && mark.kind !== 'mineHeadframe');
export const LANDMARK_REACH_M = Math.max(0, ...fixed.map(mark => {
  const spec = SPEC[KIND[mark.kind]];
  return Math.hypot(spec.halfX, spec.halfZ);
}));
export const LANDMARK_TOP_M = Math.max(0, ...fixed.map(mark => boundsOfShape(shapeOf(mark.kind, 0))[4]));
export const unusedShapes = new Set(LANDMARK_KINDS.map(k => SPEC[k].name)
  .filter(name => !LANDMARKS.some(mark => mark.kind === name)).map(name => shapeOf(name, 0)));

/**
 * A kind with a model and no plain shape of its own is drawn, where the plain shapes are, as another kind's:
 * that kind's shape stretched to its length (halfX: half the length the shape was made to) and stood lower by
 * `sunk` of its storeys (storeyM).
 */
export const PLAIN_SIZE = { [KIND.newbuild]: { halfX: 33, storeyM: 2.9, sunk: 3 } };
const WHITE = [1, 1, 1];
const PALETTE = [0, 1, 0];            // a wall that takes the house palette: each house its own wash (the shader's)
const HALF_TINT = [0.5, 0, 0];
const NO_UV = [-1, -1];
const BRICK = lin(0.45, 0.27, 0.22), TAR = lin(0.26, 0.26, 0.27), SLATE = lin(0.63, 0.63, 0.60), DARK = lin(0.10, 0.10, 0.11);
const CONCRETE = lin(0.66, 0.65, 0.61), PLANK = lin(0.56, 0.52, 0.45), GLAZING = lin(0.36, 0.43, 0.45);
const GOLD = lin(0.90, 0.66, 0.20), CHURCH_ROOF = lin(0.22, 0.42, 0.33), ZINC = lin(0.44, 0.52, 0.49), STONE = lin(0.90, 0.89, 0.85);
const LOT_X = SPEC[KIND.gable].halfX, LOT_Z = SPEC[KIND.gable].halfZ;

// ---- roofs

/** A pitched roof over x0..x1, z0..z1 with its two end walls; the ridge runs along x, or along z with `alongZ`. */
function gable(shape, x0, x1, z0, z1, eaveY, ridgeY, over, roof, roofInfo, wall, wallInfo, alongZ = false) {
  const none = [NO_UV, NO_UV, NO_UV];
  if (!alongZ) {
    const zc = (z0 + z1) / 2, drop = eaveY - (ridgeY - eaveY) * over / ((z1 - z0) / 2);
    shape.face([[x0 - over, drop, z1 + over], [x1 + over, drop, z1 + over], [x1 + over, ridgeY, zc], [x0 - over, ridgeY, zc]], roof, roofInfo);
    shape.face([[x1 + over, drop, z0 - over], [x0 - over, drop, z0 - over], [x0 - over, ridgeY, zc], [x1 + over, ridgeY, zc]], scaled(roof, 0.94), roofInfo);
    if (!wall) return;
    shape.face([[x1, eaveY, z1], [x1, eaveY, z0], [x1, ridgeY, zc]], wall, wallInfo, none);
    shape.face([[x0, eaveY, z0], [x0, eaveY, z1], [x0, ridgeY, zc]], wall, wallInfo, none);
  } else {
    const xc = (x0 + x1) / 2, drop = eaveY - (ridgeY - eaveY) * over / ((x1 - x0) / 2);
    shape.face([[x1 + over, drop, z1 + over], [x1 + over, drop, z0 - over], [xc, ridgeY, z0 - over], [xc, ridgeY, z1 + over]], roof, roofInfo);
    shape.face([[x0 - over, drop, z0 - over], [x0 - over, drop, z1 + over], [xc, ridgeY, z1 + over], [xc, ridgeY, z0 - over]], scaled(roof, 0.94), roofInfo);
    if (!wall) return;
    shape.face([[x0, eaveY, z1], [x1, eaveY, z1], [xc, ridgeY, z1]], wall, wallInfo, none);
    shape.face([[x1, eaveY, z0], [x0, eaveY, z0], [xc, ridgeY, z0]], wall, wallInfo, none);
  }
}

/** A hipped roof over x0..x1, z0..z1, its ridge along x and `inset` in from each end. */
function hip(shape, x0, x1, z0, z1, eaveY, ridgeY, inset, over, roof, roofInfo) {
  const zc = (z0 + z1) / 2;
  shape.face([[x0 - over, eaveY, z1 + over], [x1 + over, eaveY, z1 + over], [x1 - inset, ridgeY, zc], [x0 + inset, ridgeY, zc]], roof, roofInfo);
  shape.face([[x1 + over, eaveY, z0 - over], [x0 - over, eaveY, z0 - over], [x0 + inset, ridgeY, zc], [x1 - inset, ridgeY, zc]], scaled(roof, 0.92), roofInfo);
  shape.face([[x1 + over, eaveY, z1 + over], [x1 + over, eaveY, z0 - over], [x1 - inset, ridgeY, zc]], scaled(roof, 1.05), roofInfo);
  shape.face([[x0 - over, eaveY, z0 - over], [x0 - over, eaveY, z1 + over], [x0 + inset, ridgeY, zc]], scaled(roof, 0.88), roofInfo);
}

/** A four-sided pointed cap from a square at y0 to a point at y1. */
function spire(shape, cx, cz, half, y0, y1, colour, info) {
  const c = [[cx - half, y0, cz + half], [cx + half, y0, cz + half], [cx + half, y0, cz - half], [cx - half, y0, cz - half]];
  for (let k = 0; k < 4; k++) shape.face([c[k], c[(k + 1) % 4], [cx, y1, cz]], scaled(colour, 0.86 + 0.07 * k), info);
}

/** An onion dome of radius r standing on y0, a cross on its point with `cross`. */
function onion(shape, cx, cz, y0, r, sides, cross) {
  const profile = [[0.70, 0], [1.0, 0.50], [0.93, 0.95], [0.55, 1.45], [0.17, 1.90], [0.02, 2.35]];
  shape.paint(STYLE.gold);
  for (let k = 0; k + 1 < profile.length; k++) {
    const a = profile[k], b = profile[k + 1];
    shape.tube(cx, cz, y0 + a[1] * r, y0 + b[1] * r, a[0] * r, b[0] * r, sides, GOLD);
  }
  if (cross) {
    const top = y0 + 2.3 * r;
    shape.box(cx - 0.09, top, cz - 0.09, cx + 0.09, top + 1.9, cz + 0.09, GOLD);
    shape.box(cx - 0.55, top + 1.15, cz - 0.07, cx + 0.55, top + 1.33, cz + 0.07, GOLD);
  }
  shape.paint(STYLE.plain);
}

// ---- a village lot: a fence along the street and down one side (the neighbour's is the other), the house behind it

const HOUSE_Z = -13;                               // the house's middle from the lot's, as these shapes were made
const HOUSE_WINDOWS = [2.5, 2.9];

function lotFence(shape) {
  shape.paint(STYLE.plain);
  const info = [0.25, 0, 0];
  const front = -LOT_Z + 0.4;
  shape.face([[-LOT_X, -2, front], [LOT_X, -2, front], [LOT_X, 1.25, front], [-LOT_X, 1.25, front]], PLANK, info, null, true, true);
  shape.face([[-LOT_X, -2, front], [-LOT_X, -2, 6], [-LOT_X, 1.15, 6], [-LOT_X, 1.15, front]], scaled(PLANK, 0.9), info, null, true, true);
}
function houseWalls(shape, x0, z0, x1, z1, top, tone = WHITE) {
  shape.paint(STYLE.house);
  shape.box(x0, FOOT_M, z0, x1, top, z1, tone, { info: PALETTE, noTop: true, windows: HOUSE_WINDOWS });
}
function chimney(shape, x, z, y0, y1) {
  shape.paint(STYLE.plain);
  shape.box(x - 0.35, y0, z - 0.35, x + 0.35, y1, z + 0.35, BRICK);
}

function gableLot() {
  const shape = makeShape();
  const z = HOUSE_Z;
  houseWalls(shape, -5, z - 3.5, 5, z + 3.5, 2.9);
  gable(shape, -5, 5, z - 3.5, z + 3.5, 2.9, 5.2, 0.5, WHITE, TINTED, WHITE, PALETTE);
  chimney(shape, 2, z + 0.9, 4.1, 6.0);
  // the porch, and the summer kitchen across the yard
  houseWalls(shape, -1.3, z - 5.0, 1.3, z - 3.5, 2.3, scaled(WHITE, 0.9));
  shape.paint(STYLE.plain);
  shape.face([[-1.6, 2.2, z - 5.3], [1.6, 2.2, z - 5.3], [1.6, 2.9, z - 3.5], [-1.6, 2.9, z - 3.5]], WHITE, TINTED);
  houseWalls(shape, -9.8, 10, -4.8, 14, 2.3, scaled(WHITE, 0.85));
  shape.paint(STYLE.plain);
  shape.face([[-10.1, 2.1, 14.3], [-4.5, 2.1, 14.3], [-4.5, 2.9, 9.7], [-10.1, 2.9, 9.7]], SLATE);
  lotFence(shape);
  return shape.build();
}

function hipLot() {
  const shape = makeShape();
  const z = HOUSE_Z;
  houseWalls(shape, -4.8, z - 4, 4.8, z + 4, 2.9);
  shape.paint(STYLE.plain);
  hip(shape, -4.8, 4.8, z - 4, z + 4, 2.8, 5.3, 3.4, 0.5, WHITE, TINTED);
  chimney(shape, -0.5, z + 1.2, 4.4, 6.0);
  // a garage by the gate, its ridge square to the street
  houseWalls(shape, 6.2, z - 6.5, 10.4, z - 0.5, 2.4, scaled(WHITE, 0.82));
  shape.paint(STYLE.plain);
  gable(shape, 6.2, 10.4, z - 6.5, z - 0.5, 2.4, 3.7, 0.3, SLATE, PLAIN, scaled(WHITE, 0.82), PALETTE, true);
  lotFence(shape);
  return shape.build();
}

function wingLot() {
  const shape = makeShape();
  const z = HOUSE_Z;
  houseWalls(shape, -5.5, z - 4.7, 5.5, z + 1.8, 2.9);
  gable(shape, -5.5, 5.5, z - 4.7, z + 1.8, 2.9, 5.1, 0.5, WHITE, TINTED, WHITE, PALETTE);
  // a wing toward the yard, its ridge running into the main roof
  houseWalls(shape, -5.3, z + 1.8, -0.3, z + 7.7, 2.7);
  gable(shape, -5.3, -0.3, z - 1.4, z + 7.7, 2.7, 4.4, 0.4, WHITE, TINTED, WHITE, PALETTE, true);
  chimney(shape, -2.8, z + 3, 3.9, 5.7);
  // a glazed veranda on the street side, a barn at the bottom of the yard
  houseWalls(shape, 1.0, z - 6.4, 5.2, z - 4.7, 2.4, scaled(WHITE, 0.92));
  shape.paint(STYLE.plain);
  shape.face([[0.7, 2.3, z - 6.7], [5.5, 2.3, z - 6.7], [5.5, 2.9, z - 4.7], [0.7, 2.9, z - 4.7]], WHITE, TINTED);
  houseWalls(shape, 2.5, 11, 9.5, 16, 2.6, scaled(WHITE, 0.8));
  shape.paint(STYLE.plain);
  gable(shape, 2.5, 9.5, 11, 16, 2.6, 4.2, 0.3, SLATE, PLAIN, scaled(WHITE, 0.8), PALETTE);
  lotFence(shape);
  return shape.build();
}

/** A newer house of two storeys, its gable to the street, a garage against its side. */
function cottageLot() {
  const shape = makeShape();
  const z = HOUSE_Z;
  const tone = lin(0.98, 0.90, 0.82);
  shape.paint(STYLE.house);
  shape.box(-5.2, FOOT_M, z - 5, 3.8, 6.0, z + 5, tone, { info: PALETTE, noTop: true, windows: [2.25, 3.0] });
  gable(shape, -5.2, 3.8, z - 5, z + 5, 6.0, 9.1, 0.6, WHITE, TINTED, tone, PALETTE, true);
  chimney(shape, -3.2, z + 2, 7.2, 9.6);
  shape.box(3.8, FOOT_M, z - 4, 9.4, 2.9, z + 3, scaled(tone, 0.9), { info: PALETTE, top: TAR, topInfo: PLAIN });
  lotFence(shape);
  return shape.build();
}

// ---- the old town

// (these shapes keep the storey they were made with, and a row's front the house line it was made to stand on: its
// kind's ground now has room for the model's balconies and steps before the walls)
const OLD_STOREY = 3.7, OLD_AT_Z = 6 - SPEC[KIND.oldRow].halfZ, OLD_TOP = SPEC[KIND.oldRow].storeys * OLD_STOREY;
const OLD_WINDOWS = [2.3, OLD_STOREY];

/** A house in a street's row: stucco front and back, blind party walls, a tiled roof with its chimneys. */
function oldRow() {
  const shape = makeShape();
  shape.paint(STYLE.old);
  shape.box(-11.5, FOOT_M, -6, 11.5, OLD_TOP, 6, WHITE, { info: TINTED, noTop: true, windows: OLD_WINDOWS, blankEnds: true, endColor: scaled(WHITE, 0.8) });
  shape.paint(STYLE.plain);
  shape.box(-11.5, OLD_TOP - 0.3, -6.4, 11.5, OLD_TOP + 0.3, 6.4, scaled(WHITE, 1.12), { info: TINTED, noTop: true });
  shape.paint(STYLE.roof);
  gable(shape, -11.5, 11.5, -6, 6, OLD_TOP + 0.3, OLD_TOP + 3.0, 0.3, WHITE, PLAIN, null, null);
  shape.paint(STYLE.plain);
  const end = scaled(WHITE, 0.8), none = [NO_UV, NO_UV, NO_UV];
  shape.face([[11.5, OLD_TOP, 6], [11.5, OLD_TOP, -6], [11.5, OLD_TOP + 3.3, 0]], end, TINTED, none);
  shape.face([[-11.5, OLD_TOP, -6], [-11.5, OLD_TOP, 6], [-11.5, OLD_TOP + 3.3, 0]], end, TINTED, none);
  shape.box(-10.7, OLD_TOP + 1, -2.2, -9.5, OLD_TOP + 4.1, -0.9, scaled(WHITE, 0.7), { info: TINTED });
  shape.box(9.4, OLD_TOP + 1, 0.8, 10.6, OLD_TOP + 4.1, 2.1, scaled(WHITE, 0.7), { info: TINTED });
  return shape.build().translate(0, 0, OLD_AT_Z);
}

/** The house on a street corner: two wings, a little tower over the corner itself (at -x, -z). */
function oldCorner() {
  const shape = makeShape();
  shape.paint(STYLE.old);
  shape.box(-11.5, FOOT_M, -11.5, 11.5, OLD_TOP, 0.5, WHITE, { info: TINTED, noTop: true, windows: OLD_WINDOWS, blank: { xp: true } });
  shape.box(-11.5, FOOT_M, 0.5, 0.5, OLD_TOP, 11.5, WHITE, { info: TINTED, noTop: true, windows: OLD_WINDOWS, blank: { zp: true, zn: true } });
  shape.paint(STYLE.plain);
  shape.box(-11.9, OLD_TOP - 0.3, -11.9, 11.5, OLD_TOP + 0.3, 0.9, scaled(WHITE, 1.12), { info: TINTED, noTop: true });
  shape.box(-11.9, OLD_TOP - 0.3, 0.9, 0.9, OLD_TOP + 0.3, 11.5, scaled(WHITE, 1.12), { info: TINTED, noTop: true });
  shape.paint(STYLE.roof);
  gable(shape, -11.5, 11.5, -11.5, 0.5, OLD_TOP + 0.3, OLD_TOP + 3.0, 0.3, WHITE, PLAIN, null, null);
  gable(shape, -11.5, 0.5, -5.5, 11.5, OLD_TOP + 0.3, OLD_TOP + 3.0, 0.3, WHITE, PLAIN, null, null, true);
  shape.paint(STYLE.plain);
  const end = scaled(WHITE, 0.8), none = [NO_UV, NO_UV, NO_UV];
  shape.face([[11.5, OLD_TOP, 0.5], [11.5, OLD_TOP, -11.5], [11.5, OLD_TOP + 3.3, -5.5]], end, TINTED, none);
  shape.face([[-11.5, OLD_TOP, -11.5], [-11.5, OLD_TOP, 0.5], [-11.5, OLD_TOP + 3.0, -5.5]], end, TINTED, none);
  shape.face([[-11.5, OLD_TOP, 11.5], [0.5, OLD_TOP, 11.5], [-5.5, OLD_TOP + 3.3, 11.5]], end, TINTED, none);
  // the corner tower: one more storey and a pointed roof
  shape.paint(STYLE.old);
  shape.box(-12, OLD_TOP, -12, -7.4, OLD_TOP + OLD_STOREY, -7.4, scaled(WHITE, 1.05), { info: TINTED, noTop: true, windows: OLD_WINDOWS });
  shape.paint(STYLE.roof);
  spire(shape, -9.7, -9.7, 2.7, OLD_TOP + OLD_STOREY, OLD_TOP + OLD_STOREY + 4.2, WHITE, PLAIN);
  shape.paint(STYLE.plain);
  shape.box(9.4, OLD_TOP + 1, -4.6, 10.6, OLD_TOP + 4.1, -3.3, scaled(WHITE, 0.7), { info: TINTED });
  return shape.build();
}

// ---- flats

// These plain shapes were made to the sizes their kinds had before the models came, and keep them (a model's
// storeys and walls are its own: model/buildings.js): a storey, the storeys, and the walls as [halfX, halfZ].
const STOREY_M = 2.9;
const PLAIN_STOREYS = { [KIND.khrush]: 5, [KIND.slab]: 9, [KIND.tower]: 16 };
const PLAIN_WALLS = { [KIND.khrush]: [32, 6], [KIND.slab]: [33, 6.2], [KIND.tower]: [9.5, 9.5] };
const TOWER_OUT_M = 11;               // the point block's bays come out this far from its middle
/** A storey of the plain shape of a kind with storeys (what one built with fewer storeys is stood lower by). */
export const PLAIN_STOREY_M = { [KIND.oldRow]: OLD_STOREY, [KIND.oldCorner]: OLD_STOREY, [KIND.khrush]: STOREY_M, [KIND.slab]: STOREY_M, [KIND.tower]: STOREY_M };
// The flats are their walls with detail added: the same bays of windows as the far box is told (farGridOf).
const FLATS_BAY_M = { [KIND.khrush]: 3.2, [KIND.slab]: 3.1, [KIND.tower]: 19 / 6 };
const FLATS_BLANK_ENDS = { [KIND.khrush]: true, [KIND.slab]: true, [KIND.tower]: false };
const FLATS_TAR_ROOF = { [KIND.khrush]: false, [KIND.slab]: true, [KIND.tower]: true };
const baysIn = (lengthM, bayM) => Math.max(1, Math.round(lengthM / bayM));     // as scenery-geo.js's box counts them

/** The window grid a kind's first far box carries (scenery-facade.js farGrid), 0 for a kind that has none of its own. */
export function farGridOf(kind) {
  const bayM = FLATS_BAY_M[kind];
  if (!bayM) return 0;
  const [halfX, halfZ] = PLAIN_WALLS[kind];
  return farGrid(baysIn(2 * halfX, bayM), baysIn(2 * halfZ, bayM), FLATS_BLANK_ENDS[kind], FLATS_TAR_ROOF[kind]);
}

/** A five-storey row of flats in brick or panels, under a low slate roof with its vents. */
function khrush() {
  const shape = makeShape();
  const top = PLAIN_STOREYS[KIND.khrush] * STOREY_M;
  const [hx, hz] = PLAIN_WALLS[KIND.khrush];
  shape.paint(STYLE.flats);
  shape.box(-hx, FOOT_M, -hz, hx, top, hz, WHITE, { info: TINTED, noTop: true, windows: [FLATS_BAY_M[KIND.khrush], STOREY_M], blankEnds: true, endStyle: STYLE.blank });
  shape.paint(STYLE.plain);
  hip(shape, -32, 32, -6, 6, top, top + 1.8, 5, 0.6, SLATE, PLAIN);
  for (const x of [-24, -8, 8, 24]) shape.box(x - 0.5, top + 1.0, -0.5, x + 0.5, top + 2.7, 0.5, scaled(SLATE, 0.8));
  return shape.build();
}

/** A nine-storey slab of flats: the long panel block of every housing estate, lift rooms and aerials on its roof. */
function slab() {
  const shape = makeShape();
  const top = PLAIN_STOREYS[KIND.slab] * STOREY_M + 0.8;
  const [hx, hz] = PLAIN_WALLS[KIND.slab];
  shape.paint(STYLE.flats);
  shape.box(-hx, FOOT_M, -hz, hx, top, hz, WHITE, { info: TINTED, top: TAR, topInfo: PLAIN, windows: [FLATS_BAY_M[KIND.slab], STOREY_M], blankEnds: true, endStyle: STYLE.blank });
  shape.paint(STYLE.plain);
  for (const x of [-22, 0, 22]) shape.box(x - 2.6, top, 0.8, x + 2.6, top + 2.7, 5.2, scaled(WHITE, 0.82), { info: TINTED, top: TAR, topInfo: PLAIN });
  shape.box(-13, top, -4, -9, top + 1.1, -2, scaled(TAR, 1.5));
  for (const x of [-11, 14]) {
    shape.tube(x, -1, top, top + 6.5, 0.09, 0.06, 3, DARK);
    shape.box(x - 1.1, top + 5.4, -1.05, x + 1.1, top + 5.5, -0.95, DARK, { noBottom: false });
  }
  return shape.build();
}

/**
 * A point block of sixteen storeys: a square plan with a bay front and back, the lift room and a mast on top.
 * A bay is the middle four of the wall's six bays of windows brought forward, numbered as the wall numbers them.
 */
function tower() {
  const shape = makeShape();
  const storeys = PLAIN_STOREYS[KIND.tower] * STOREY_M, top = storeys + 0.8;
  const [half] = PLAIN_WALLS[KIND.tower];
  const bayM = FLATS_BAY_M[KIND.tower], bayHalf = half - bayM, out = TOWER_OUT_M;
  shape.paint(STYLE.flats);
  shape.box(-half, FOOT_M, -half, half, top, half, WHITE, { info: TINTED, top: TAR, topInfo: PLAIN, windows: [bayM, STOREY_M] });
  shape.box(-bayHalf, FOOT_M, -out, bayHalf, storeys, -half, scaled(WHITE, 0.92), { info: TINTED, top: TAR, topInfo: PLAIN, windows: [bayM, STOREY_M, 1], blank: { zp: true, xp: true, xn: true } });
  shape.box(-bayHalf, FOOT_M, half, bayHalf, storeys, out, scaled(WHITE, 0.92), { info: TINTED, top: TAR, topInfo: PLAIN, windows: [bayM, STOREY_M, 1], blank: { zn: true, xp: true, xn: true } });
  shape.paint(STYLE.plain);
  shape.box(-3, top, -3, 3, top + 3.2, 3, scaled(WHITE, 0.8), { info: TINTED, top: TAR, topInfo: PLAIN });
  shape.box(-1.2, top + 3.2, -1.2, 1.2, top + 4.4, 1.2, scaled(TAR, 1.4));
  shape.tube(0, 0, top + 4.4, top + 11, 0.14, 0.07, 3, DARK);
  return shape.build();
}

// ---- what a town has one of here and there

/** A school: three storeys in two bars with a link between, the gym at one end. */
function school() {
  const shape = makeShape();
  const windows = [3.0, SPEC[KIND.school].storeyM], top = 3 * windows[1] + 0.4;
  shape.paint(STYLE.hall);
  shape.box(-27, FOOT_M, -16, 27, top, -6, WHITE, { info: TINTED, top: TAR, topInfo: PLAIN, windows });
  shape.box(-18, FOOT_M, 6, 18, top, 16, WHITE, { info: TINTED, top: TAR, topInfo: PLAIN, windows });
  shape.box(-5, FOOT_M, -6, 5, top, 6, scaled(WHITE, 0.95), { info: TINTED, top: TAR, topInfo: PLAIN, windows, blank: { zp: true, zn: true } });
  shape.paint(STYLE.plain);
  shape.box(18, FOOT_M, 4, 27, 8, 16, scaled(WHITE, 0.9), { info: TINTED, top: TAR, topInfo: PLAIN });
  shape.box(-4.5, 3.0, -18.6, 4.5, 3.4, -16, CONCRETE, { noBottom: false });
  return shape.build();
}

/** A shop: one tall storey of glass under a sign the colour of its instance. */
function shop() {
  const shape = makeShape();
  const top = SPEC[KIND.shop].storeyM;
  shape.paint(STYLE.shop);
  shape.box(-15, FOOT_M, -8, 15, top, 8, lin(0.80, 0.79, 0.75), { top: TAR, windows: [3.0, top], blank: { zp: true } });
  shape.paint(STYLE.plain);
  shape.box(-15.3, top - 0.2, -8.5, 15.3, top + 0.9, -7.7, WHITE, { info: TINTED });
  shape.box(-11, top, 1, -6, top + 1.2, 5, scaled(TAR, 1.6));
  return shape.build();
}

/** A market: three rows of stalls with shutters, under awnings of every colour. */
function market() {
  const shape = makeShape();
  const awnings = [lin(0.22, 0.38, 0.66), lin(0.86, 0.86, 0.82), lin(0.72, 0.22, 0.17), lin(0.24, 0.52, 0.32), lin(0.86, 0.70, 0.22)];
  for (let row = 0; row < 3; row++) {
    const z = (row - 1) * 8;
    shape.paint(STYLE.garage);
    shape.box(-14, FOOT_M, z - 1.4, 14, 2.5, z + 1.4, lin(0.70, 0.69, 0.66), { noTop: true, windows: [2.8, 2.5], blankEnds: true });
    shape.paint(STYLE.plain);
    for (let k = 0; k < 4; k++) {
      const x0 = -14.4 + k * 7.2, x1 = x0 + 7.2;
      const colour = awnings[(row * 2 + k * 3) % awnings.length];
      shape.face([[x0, 2.6, z + 3.3], [x1, 2.6, z + 3.3], [x1, 3.5, z], [x0, 3.5, z]], colour);
      shape.face([[x1, 2.6, z - 3.3], [x0, 2.6, z - 3.3], [x0, 3.5, z], [x1, 3.5, z]], scaled(colour, 0.9));
    }
  }
  return shape.build();
}

/** A row of lock-up garages, back to back, a steel door for every car. */
function garages() {
  const shape = makeShape();
  shape.paint(STYLE.garage);
  shape.box(-20, FOOT_M, -6.5, 20, 2.8, 6.5, lin(0.72, 0.70, 0.66), { info: HALF_TINT, top: lin(0.46, 0.46, 0.45), topInfo: PLAIN, windows: [3.33, 2.8], blankEnds: true });
  return shape.build();
}

/** A church of the south: white walls, a green roof, five gilded domes and a bell tower over the door. */
function church() {
  const shape = makeShape();
  const windows = [3.0, SPEC[KIND.church].storeyM];
  shape.paint(STYLE.church);
  shape.box(-6.5, FOOT_M, -7, 6.5, 12, 11, WHITE, { info: TINTED, noTop: true, windows });
  shape.paint(STYLE.plain);
  hip(shape, -6.5, 6.5, -7, 11, 12, 15.2, 0, 0.5, CHURCH_ROOF, PLAIN);     // the ridge runs along x: a pyramid-like cap over the square nave
  shape.tube(0, 12.2, FOOT_M, 8.5, 4.2, 4.2, 8, WHITE, { info: TINTED });  // the apse
  shape.tube(0, 12.2, 8.5, 10.6, 4.2, 0.3, 8, CHURCH_ROOF);
  // the middle drum and its dome, four small ones at the corners
  shape.tube(0, 2, 13.4, 19.5, 3.2, 3.2, 8, WHITE, { info: TINTED });
  onion(shape, 0, 2, 19.5, 3.9, 8, true);
  for (const [x, z] of [[-4.6, -4.2], [4.6, -4.2], [4.6, 8.2], [-4.6, 8.2]]) {
    shape.tube(x, z, 12, 15.6, 1.25, 1.25, 6, WHITE, { info: TINTED });
    onion(shape, x, z, 15.6, 1.55, 6, false);
  }
  // the bell tower: square, then eight-sided and open, then its own dome
  shape.paint(STYLE.church);
  shape.box(-2.8, FOOT_M, -13.4, 2.8, 17, -7.6, WHITE, { info: TINTED, noTop: true, windows: [2.8, 8.5] });
  shape.paint(STYLE.plain);
  shape.tube(0, -10.5, 17, 23.5, 2.6, 2.4, 8, scaled(WHITE, 0.96), { info: TINTED });
  shape.box(-1.0, 18.3, -13.2, 1.0, 22, -7.8, DARK);
  shape.tube(0, -10.5, 23.5, 25.2, 2.9, 1.6, 8, CHURCH_ROOF);
  onion(shape, 0, -10.5, 25.2, 1.9, 8, true);
  return shape.build();
}

/** A house of culture: two tall storeys behind a portico of four columns and a pediment. */
function culture() {
  const shape = makeShape();
  shape.paint(STYLE.hall);
  shape.box(-14, FOOT_M, -8, 14, 10, 10, WHITE, { info: TINTED, noTop: true, windows: [3.5, SPEC[KIND.culture].storeyM] });
  shape.paint(STYLE.plain);
  hip(shape, -14, 14, -8, 10, 10, 12.6, 8, 0.5, SLATE, PLAIN);
  const stone = lin(0.90, 0.89, 0.85);
  for (const x of [-6, -2, 2, 6]) shape.tube(x, -9.5, FOOT_M, 7.6, 0.55, 0.48, 6, stone);
  shape.box(-7.6, 7.6, -10.3, 7.6, 8.8, -8, stone, { noBottom: false, noTop: true });
  shape.face([[7.6, 8.8, -10.3], [-7.6, 8.8, -10.3], [0, 11.3, -10.3]], stone);
  shape.face([[-7.6, 8.8, -10.3], [-7.6, 8.8, -8], [0, 11.3, -8], [0, 11.3, -10.3]], SLATE);
  shape.face([[7.6, 8.8, -8], [7.6, 8.8, -10.3], [0, 11.3, -10.3], [0, 11.3, -8]], scaled(SLATE, 0.9));
  shape.box(-7.6, FOOT_M, -10.6, 7.6, 0.5, -8, CONCRETE);
  return shape.build();
}

// ---- industry

/** A brick chimney, or a banded concrete one with `bands`. Returns nothing; stands at (x, z). */
function stack(shape, x, z, height, footR, topR, bands) {
  const SEGMENTS = bands ? 6 : 2;
  const red = lin(0.74, 0.20, 0.15), white = lin(0.86, 0.86, 0.83), brick = lin(0.52, 0.28, 0.21);
  for (let k = 0; k < SEGMENTS; k++) {
    // the bands take the top third
    const t0 = bands ? (k === 0 ? 0 : 0.62 + (k - 1) * 0.076) : k * 0.5, t1 = bands ? (k === SEGMENTS - 1 ? 1 : 0.62 + k * 0.076) : (k + 1) * 0.5;
    const colour = bands ? (k === 0 ? scaled(CONCRETE, 0.9) : k % 2 ? red : white) : scaled(brick, 1 - 0.15 * k);
    shape.tube(x, z, k === 0 ? FOOT_M : height * t0, height * t1, footR + (topR - footR) * t0, footR + (topR - footR) * t1, 8, colour);
  }
  shape.tube(x, z, height - 0.4, height, topR * 0.8, topR * 0.8, 8, DARK, { cap: true });
}

/** A works: a shed under a saw-tooth roof, its north lights all facing one way, offices at the end, a chimney. */
function works() {
  const shape = makeShape();
  const x0 = -30, x1 = 22, half = 18, eave = 8, crest = 11, TEETH = 6;
  shape.paint(STYLE.works);
  shape.box(x0, FOOT_M, -half, x1, eave, half, WHITE, { info: TINTED, noTop: true, windows: [6.5, SPEC[KIND.works].storeyM] });
  shape.paint(STYLE.plain);
  const roof = lin(0.50, 0.51, 0.52);
  for (let k = 0; k < TEETH; k++) {
    const xa = x0 + (x1 - x0) * k / TEETH, xb = x0 + (x1 - x0) * (k + 1) / TEETH;
    shape.face([[xa, eave, -half], [xa, eave, half], [xa, crest, half], [xa, crest, -half]], GLAZING);
    shape.face([[xa, crest, half], [xb, eave, half], [xb, eave, -half], [xa, crest, -half]], scaled(roof, 0.9 + 0.1 * (k % 2)));
    shape.face([[xa, eave, half], [xb, eave, half], [xa, crest, half]], WHITE, TINTED);
    shape.face([[xb, eave, -half], [xa, eave, -half], [xa, crest, -half]], WHITE, TINTED);
  }
  shape.paint(STYLE.hall);
  shape.box(x1, FOOT_M, -6, 32, 10.6, half, lin(0.80, 0.79, 0.75), { top: TAR, windows: [3.3, 3.4], blank: { xn: true } });
  shape.paint(STYLE.plain);
  stack(shape, 28.5, -15, 38, 1.7, 1.0, false);
  return shape.build();
}

/** A warehouse or a farm's long barn: sheet walls with doors, a low pitched roof. */
function warehouse() {
  const shape = makeShape();
  shape.paint(STYLE.works);
  shape.box(-24, FOOT_M, -9, 24, 6.5, 9, WHITE, { info: TINTED, noTop: true, windows: [6, SPEC[KIND.warehouse].storeyM], blankEnds: true });
  shape.paint(STYLE.plain);
  gable(shape, -24, 24, -9, 9, 6.5, 8.6, 0.4, lin(0.62, 0.63, 0.63), [0.35, 0, 0], scaled(WHITE, 0.92), TINTED);
  shape.box(-8, 8.2, -0.6, 8, 9.0, 0.6, scaled(SLATE, 0.8));
  return shape.build();
}

/** A district boiler house and the banded chimney that marks every estate from far off. */
function boiler() {
  const shape = makeShape();
  shape.paint(STYLE.works);
  shape.box(-8.5, FOOT_M, -6, 4.5, 9.5, 6, lin(0.66, 0.42, 0.33), { info: [0.3, 0, 0], top: TAR, topInfo: PLAIN, windows: [4.3, 4.7] });
  shape.paint(STYLE.plain);
  shape.box(-6, 9.5, -3, -1, 11, 2, scaled(TAR, 1.4));
  stack(shape, 6.4, -3.5, 46, 1.8, 1.15, true);
  return shape.build();
}

/** A grain elevator: two rows of silos under a gallery, the tall working house at the end. */
function elevator() {
  const shape = makeShape();
  const R = 3.25, top = 28;
  for (let k = 0; k < 5; k++) {
    const x = -18.2 + k * 6.6;
    for (const z of [-R - 0.05, R + 0.05]) shape.tube(x, z, FOOT_M, top, R, R, 8, scaled(WHITE, 0.94 + 0.06 * (k % 2)), { info: TINTED });
  }
  shape.box(-21.5, top, -6.6, 11.5, top + 2.9, 6.6, scaled(WHITE, 0.9), { info: TINTED, top: TAR, topInfo: PLAIN, windows: [3.3, 2.9], noBottom: false });
  shape.box(13.2, FOOT_M, -5.5, 21.8, 43, 5.5, WHITE, { info: TINTED, top: TAR, topInfo: PLAIN, windows: [2.9, 4.3] });
  shape.box(11.5, top + 0.2, -1.5, 13.2, top + 2.7, 1.5, scaled(WHITE, 0.8), { info: TINTED, noBottom: false });
  return shape.build();
}

/** A steel water tower: a thin stem under a fat tank, the mark of every village and farm. */
function waterTower() {
  const shape = makeShape();
  const steel = lin(0.80, 0.81, 0.82);
  shape.tube(0, 0, FOOT_M, 13, 0.9, 0.9, 8, scaled(steel, 0.9), { info: TINTED });
  shape.tube(0, 0, 13, 15, 0.9, 2.3, 8, scaled(steel, 0.8), { info: TINTED });
  shape.tube(0, 0, 15, 20, 2.3, 2.3, 8, steel, { info: TINTED });
  shape.tube(0, 0, 20, 21.2, 2.3, 0.2, 8, scaled(steel, 1.1), { info: TINTED, cap: true });
  return shape.build();
}

// ---- landmarks: one of each in a city, on a square of its own

/** A row of columns along x at depth z under a beam, and a pediment over it when `peakY` is given. */
function portico(shape, xs, z, topY, depth, peakY) {
  shape.paint(STYLE.plain);
  for (const x of xs) shape.tube(x, z, FOOT_M, topY, 0.62, 0.52, 6, STONE);
  const x0 = xs[0] - 1, x1 = xs[xs.length - 1] + 1;
  shape.box(x0, topY, z - 0.8, x1, topY + 1.5, z + depth, STONE, { noBottom: false, noTop: !!peakY });
  if (!peakY) return;
  const y = topY + 1.5;
  shape.face([[x1, y, z - 0.8], [x0, y, z - 0.8], [(x0 + x1) / 2, peakY, z - 0.8]], STONE);
  shape.face([[x0, y, z - 0.8], [x0, y, z + depth], [(x0 + x1) / 2, peakY, z + depth], [(x0 + x1) / 2, peakY, z - 0.8]], ZINC);
  shape.face([[x1, y, z + depth], [x1, y, z - 0.8], [(x0 + x1) / 2, peakY, z - 0.8], [(x0 + x1) / 2, peakY, z + depth]], scaled(ZINC, 0.9));
}

/** A city's cathedral: a high white nave under one great gilded dome and four small ones, a bell tower over the door. */
function cathedral() {
  const shape = makeShape();
  shape.paint(STYLE.church);
  shape.box(-14, FOOT_M, -12, 14, 18, 22, WHITE, { info: TINTED, noTop: true, windows: [3.5, 9] });
  shape.tube(0, 22, FOOT_M, 14, 7, 7, 10, WHITE, { info: TINTED, windows: [3.5, 9] });            // the apse
  shape.tube(0, 5, 19.5, 31, 6, 6, 12, WHITE, { info: TINTED, windows: [3.1, 11.5] });           // the great drum
  shape.box(-4.5, FOOT_M, -25.5, 4.5, 30, -16.5, WHITE, { info: TINTED, noTop: true, windows: [3, 10] });   // the bell tower
  shape.box(-6, FOOT_M, -16.5, 6, 13, -12, WHITE, { info: TINTED, noTop: true, windows: [3, 6.5] });
  shape.paint(STYLE.plain);
  hip(shape, -14, 14, -12, 22, 18, 22, 9, 0.6, CHURCH_ROOF, PLAIN);
  shape.tube(0, 22, 14, 18, 7, 0.4, 10, CHURCH_ROOF);
  gable(shape, -6, 6, -16.5, -12, 13, 15.5, 0.3, CHURCH_ROOF, PLAIN, null, null, true);
  onion(shape, 0, 5, 31, 6.6, 12, true);
  for (const [x, z] of [[-9.5, -6], [9.5, -6], [9.5, 16], [-9.5, 16]]) {
    shape.tube(x, z, 18, 25, 2.6, 2.6, 8, WHITE, { info: TINTED });
    onion(shape, x, z, 25, 3.0, 8, false);
  }
  // the tower: eight-sided and open where the bells hang, a cap, a small drum, its own dome
  shape.tube(0, -21, 30, 44, 4.2, 3.8, 8, scaled(WHITE, 0.96), { info: TINTED });
  shape.box(-1.3, 32.5, -25.4, 1.3, 41, -16.6, DARK);
  shape.box(-4.4, 32.5, -22.3, 4.4, 41, -19.7, DARK);
  shape.tube(0, -21, 44, 47, 4.7, 2.4, 8, CHURCH_ROOF);
  shape.tube(0, -21, 47, 52, 2.2, 2.2, 8, WHITE, { info: TINTED });
  onion(shape, 0, -21, 52, 2.7, 8, true);
  portico(shape, [-3.6, -1.2, 1.2, 3.6], -27.6, 10, 2.1, 13.6);
  return shape.build();
}

/** A theatre of the old empire: a round hall under a zinc dome, a columned front, the stage house behind. */
function theatre() {
  const shape = makeShape();
  shape.paint(STYLE.hall);
  shape.tube(0, 4, FOOT_M, 11, 19, 19, 16, WHITE, { info: TINTED, windows: [3.7, 5.5] });        // the foyers round the hall
  shape.tube(0, 4, 13, 20, 13, 13, 16, WHITE, { info: TINTED, windows: [3.4, 7] });
  shape.box(-10, FOOT_M, -23, 10, 17, -12, WHITE, { info: TINTED, noTop: true, windows: [3.3, 5.5] });
  shape.box(-11, FOOT_M, 14, 11, 23, 25, scaled(WHITE, 0.95), { info: TINTED, top: ZINC, topInfo: PLAIN, windows: [3.6, 5.5] });
  shape.paint(STYLE.plain);
  shape.tube(0, 4, 11, 13, 19.4, 13, 16, ZINC);
  shape.tube(0, 4, 20, 24, 13.4, 8.5, 16, ZINC);
  shape.tube(0, 4, 24, 26.5, 8.5, 2.2, 16, scaled(ZINC, 1.12));
  shape.tube(0, 4, 26.5, 29, 1.7, 1.7, 8, STONE);
  shape.tube(0, 4, 29, 31, 2.0, 0.1, 8, ZINC);
  gable(shape, -10, 10, -23, -12, 17, 20.5, 0.5, ZINC, PLAIN, WHITE, TINTED, true);
  portico(shape, [-8.5, -5.1, -1.7, 1.7, 5.1, 8.5], -25, 13, 2, 0);
  return shape.build();
}

/** A main railway station: a long hall, a domed pavilion in the middle and one at each end, a platform roof behind. */
function station() {
  const shape = makeShape();
  shape.paint(STYLE.hall);
  shape.box(-40, FOOT_M, -8, 40, 10.5, 8, WHITE, { info: TINTED, noTop: true, windows: [3.6, 5.5] });
  shape.box(-9, FOOT_M, -11, 9, 16, 10, WHITE, { info: TINTED, noTop: true, windows: [3, 8] });
  for (const x of [-36, 36]) shape.box(x - 5.5, FOOT_M, -10.5, x + 5.5, 13, 9.5, WHITE, { info: TINTED, noTop: true, windows: [3.6, 6.5] });
  shape.paint(STYLE.plain);
  hip(shape, -40, 40, -8, 8, 10.5, 13.5, 6, 0.5, SLATE, PLAIN);
  for (const x of [-36, 36]) hip(shape, x - 5.5, x + 5.5, -10.5, 9.5, 13, 17, 5.2, 0.4, ZINC, PLAIN);
  shape.box(-9.4, 16, -11.4, 9.4, 17, 10.4, STONE, { noBottom: false });
  shape.tube(0, -0.5, 17, 19.5, 8, 8, 12, WHITE, { info: TINTED });
  shape.tube(0, -0.5, 19.5, 24, 8.3, 6, 12, ZINC);
  shape.tube(0, -0.5, 24, 27.5, 6, 2.4, 12, scaled(ZINC, 1.12));
  shape.tube(0, -0.5, 27.5, 30, 1.4, 1.4, 8, STONE);
  shape.tube(0, -0.5, 30, 34, 1.5, 0.05, 8, ZINC);
  shape.face([[-38, 5.2, 8], [38, 5.2, 8], [38, 4.5, 13], [-38, 4.5, 13]], SLATE, PLAIN, null, true);
  portico(shape, [-6, -2, 2, 6], -12.5, 9, 1.5, 0);
  return shape.build();
}

/** A television tower: four steel legs drawing together, braced and banded red and white, an aerial on top. */
function mast() {
  const shape = makeShape();
  const red = lin(0.78, 0.20, 0.14), white = lin(0.90, 0.90, 0.87);
  const LEVELS = [FOOT_M, 20, 40, 60, 82, 105, 128, 150];
  const BAR = 0.7;
  const halfAt = y => (y < 60 ? 10 - 5.2 * Math.max(y, 0) / 60 : 4.8 - 3.0 * (y - 60) / 90);
  const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let k = 0; k + 1 < LEVELS.length; k++) {
    const y0 = LEVELS[k], y1 = LEVELS[k + 1], a = halfAt(y0), b = halfAt(y1);
    const colour = k % 2 ? white : red;
    CORNERS.forEach(([sx, sz], c) => {
      // a leg: two flat bars meeting at the corner
      shape.face([[sx * a, y0, sz * a], [sx * (a - BAR), y0, sz * a], [sx * (b - BAR), y1, sz * b], [sx * b, y1, sz * b]], colour, PLAIN, null, true);
      shape.face([[sx * a, y0, sz * a], [sx * a, y0, sz * (a - BAR)], [sx * b, y1, sz * (b - BAR)], [sx * b, y1, sz * b]], colour, PLAIN, null, true);
      // on each side a ring bar at the top of the stage and one brace across it
      const [nx, nz] = CORNERS[(c + 1) % 4];
      shape.face([[sx * b, y1 - BAR, sz * b], [nx * b, y1 - BAR, nz * b], [nx * b, y1, nz * b], [sx * b, y1, sz * b]], colour, PLAIN, null, true);
      shape.face([[sx * a, Math.max(y0, 0), sz * a], [nx * b, y1 - BAR, nz * b], [nx * b, y1, nz * b], [sx * a, Math.max(y0, 0) + BAR, sz * a]], scaled(colour, 0.9), PLAIN, null, true);
    });
  }
  shape.tube(0, 0, FOOT_M, 150, 0.9, 0.9, 6, scaled(CONCRETE, 0.9));           // the lift
  shape.box(-2.8, 150, -2.8, 2.8, 152.2, 2.8, scaled(CONCRETE, 0.8), { noBottom: false });
  shape.tube(0, 0, 152.2, 168, 1.1, 1.1, 6, white);
  shape.tube(0, 0, 168, 182, 0.8, 0.8, 6, red);
  shape.tube(0, 0, 182, 196, 0.45, 0.45, 6, white, { cap: true });
  shape.paint(STYLE.works);
  shape.box(-5, FOOT_M, -5, 5, 4.5, 5, scaled(CONCRETE, 1.1), { top: TAR, windows: [3.3, 4.5] });
  return shape.build();
}

// The plain silhouette keeps the walls and open framework.
function landmark(kind) {
  const parts = partsOfShape(shapeOf(SPEC[kind].name, 0));
  const mesh = meshOf(parts.filter(p => p.tag === 'body' || p.tag === 'open'), { turned: true });
  const { position, normal, colour, index } = mesh, shape = makeShape();
  for (let i = 0; i < mesh.vertices; i++) {
    const p = 3 * i, c = 4 * i;
    shape.vertex(position[p], position[p + 1], position[p + 2], normal[c] / 127, normal[c + 1] / 127, normal[c + 2] / 127,
      lin(colour[c] / 255, colour[c + 1] / 255, colour[c + 2] / 255));
  }
  for (let i = 0; i < index.length; i += 3) shape.tri(index[i], index[i + 1], index[i + 2]);
  return shape.build();
}

/** The town buildings in the order of model/town.js KIND. */
export function buildingGeometries(localOnly = false) {
  const made = [];
  made[KIND.gable] = gableLot(); made[KIND.hip] = hipLot(); made[KIND.wing] = wingLot(); made[KIND.cottage] = cottageLot();
  made[KIND.oldRow] = oldRow(); made[KIND.oldCorner] = oldCorner();
  made[KIND.khrush] = khrush(); made[KIND.slab] = slab(); made[KIND.tower] = tower();
  made[KIND.school] = school(); made[KIND.shop] = shop(); made[KIND.market] = market(); made[KIND.garages] = garages();
  made[KIND.church] = church(); made[KIND.culture] = culture();
  made[KIND.works] = works(); made[KIND.warehouse] = warehouse(); made[KIND.boiler] = boiler(); made[KIND.elevator] = elevator();
  made[KIND.waterTower] = waterTower();
  made[KIND.cathedral] = cathedral(); made[KIND.theatre] = theatre(); made[KIND.station] = station(); made[KIND.mast] = mast();
  made[KIND.newbuild] = made[KIND.slab];
  for (const kind of LANDMARK_KINDS) {
    if (localOnly && unusedShapes.has(shapeOf(SPEC[kind].name, 0))) made.length = kind + 1;
    else made[kind] = landmark(kind);
  }
  if (KIND.ruinedFlats !== undefined) {
    const block = makeShape();
    for (const [x0, y0, z0, x1, y1, z1] of BROKEN_BLOCK) block.box(x0, y0, z0, x1, y1, z1, WHITE, { info: TINTED });
    made[KIND.ruinedFlats] = block.build();
  }
  if (made.length !== KIND_COUNT) throw new Error('a kind of building has no shape');
  return made;
}

/** A tall building from far away: a box one unit high and two wide, scaled to the building; its windows are the shader's. */
export function farBoxGeometry() {
  const shape = makeShape();
  shape.box(-1, 0, -1, 1, 1, 1, WHITE, { info: TINTED, top: scaled(WHITE, 0.32), topInfo: TINTED });
  return shape.build();
}

// ---- colours: what an instance's own colour is for each kind (roofs for houses, walls for the rest)

const ROOFS = [lin(0.66, 0.66, 0.63), lin(0.66, 0.66, 0.63), lin(0.60, 0.61, 0.60), lin(0.56, 0.25, 0.20), lin(0.62, 0.34, 0.26), lin(0.48, 0.20, 0.17),
  lin(0.33, 0.34, 0.37), lin(0.27, 0.44, 0.33), lin(0.25, 0.36, 0.56), lin(0.52, 0.37, 0.27)];
const STUCCO = [lin(0.93, 0.87, 0.70), lin(0.90, 0.78, 0.50), lin(0.92, 0.76, 0.68), lin(0.78, 0.86, 0.72), lin(0.86, 0.86, 0.83), lin(0.88, 0.80, 0.64),
  lin(0.95, 0.94, 0.90), lin(0.72, 0.80, 0.86), lin(0.84, 0.62, 0.52), lin(0.94, 0.84, 0.58), lin(0.80, 0.72, 0.60)];
const FIVE = [lin(0.84, 0.83, 0.79), lin(0.62, 0.36, 0.28), lin(0.86, 0.78, 0.56), lin(0.76, 0.75, 0.71), lin(0.58, 0.33, 0.27), lin(0.82, 0.70, 0.62), lin(0.70, 0.76, 0.74)];
const PANEL = [lin(0.86, 0.85, 0.81), lin(0.80, 0.78, 0.72), lin(0.74, 0.80, 0.84), lin(0.88, 0.84, 0.72), lin(0.72, 0.80, 0.74), lin(0.82, 0.74, 0.68), lin(0.90, 0.90, 0.88), lin(0.68, 0.68, 0.66)];
const PUBLIC = [lin(0.92, 0.91, 0.86), lin(0.93, 0.86, 0.62), lin(0.90, 0.78, 0.70), lin(0.84, 0.86, 0.80)];
const SIGNS = [lin(0.16, 0.36, 0.74), lin(0.78, 0.18, 0.14), lin(0.18, 0.56, 0.28), lin(0.90, 0.70, 0.12), lin(0.88, 0.88, 0.84), lin(0.90, 0.42, 0.10)];
const BRICKS = [lin(0.70, 0.68, 0.64), lin(0.60, 0.36, 0.28), lin(0.78, 0.76, 0.72), lin(0.55, 0.50, 0.44)];
const CHURCHES = [lin(0.96, 0.96, 0.93), lin(0.96, 0.96, 0.93), lin(0.78, 0.86, 0.92), lin(0.95, 0.90, 0.70)];
const WORKS = [lin(0.62, 0.36, 0.28), lin(0.76, 0.75, 0.71), lin(0.84, 0.82, 0.76), lin(0.56, 0.40, 0.32), lin(0.66, 0.68, 0.66)];
const SHEET = [lin(0.70, 0.72, 0.72), lin(0.42, 0.56, 0.68), lin(0.86, 0.86, 0.83), lin(0.48, 0.60, 0.48), lin(0.62, 0.44, 0.34), lin(0.78, 0.76, 0.66)];
const SILO = [lin(0.84, 0.83, 0.79), lin(0.92, 0.92, 0.89), lin(0.76, 0.75, 0.70)];
const TANKS = [lin(0.80, 0.81, 0.82), lin(0.62, 0.42, 0.32), lin(0.52, 0.66, 0.80), lin(0.86, 0.86, 0.84)];
const NONE = [WHITE];
const COLOURS = [];
COLOURS[KIND.gable] = ROOFS; COLOURS[KIND.hip] = ROOFS; COLOURS[KIND.wing] = ROOFS; COLOURS[KIND.cottage] = ROOFS.slice(3);
COLOURS[KIND.oldRow] = STUCCO; COLOURS[KIND.oldCorner] = STUCCO;
COLOURS[KIND.khrush] = FIVE; COLOURS[KIND.slab] = PANEL; COLOURS[KIND.tower] = PANEL; COLOURS[KIND.newbuild] = PANEL;
COLOURS[KIND.school] = PUBLIC; COLOURS[KIND.culture] = PUBLIC; COLOURS[KIND.shop] = SIGNS; COLOURS[KIND.market] = NONE;
COLOURS[KIND.garages] = BRICKS; COLOURS[KIND.church] = CHURCHES; COLOURS[KIND.works] = WORKS; COLOURS[KIND.warehouse] = SHEET;
COLOURS[KIND.cathedral] = CHURCHES; COLOURS[KIND.theatre] = PUBLIC; COLOURS[KIND.station] = PUBLIC; COLOURS[KIND.mast] = [lin(0.84, 0.52, 0.47)];
COLOURS[KIND.derzhprom] = PUBLIC; COLOURS[KIND.kharkivCathedral] = CHURCHES; COLOURS[KIND.kharkivOpera] = PUBLIC;
COLOURS[KIND.kharkivStation] = PUBLIC; COLOURS[KIND.kharkivTower] = COLOURS[KIND.mast];
if (KIND.ruinedFlats !== undefined) COLOURS[KIND.ruinedFlats] = FIVE;
if (KIND.mineHeadframe !== undefined) COLOURS[KIND.mineHeadframe] = WORKS;
COLOURS[KIND.boiler] = [lin(0.66, 0.42, 0.33)]; COLOURS[KIND.elevator] = SILO; COLOURS[KIND.waterTower] = TANKS;

/** The colour of one building: `roll` (0..1) picks it from its kind's, a little lighter or darker each time. */
export function buildingColor(kind, roll, out) {
  const list = COLOURS[kind];
  const at = roll * list.length;
  const c = list[Math.min(list.length - 1, Math.floor(at))];
  const shade = 0.90 + 0.20 * (at - Math.floor(at));
  out[0] = Math.min(c[0] * shade, 0.97); out[1] = Math.min(c[1] * shade, 0.97); out[2] = Math.min(c[2] * shade, 0.97);
  return out;
}
const GILDED = lin(0.80, 0.58, 0.16), SOOT = lin(0.50, 0.42, 0.38);
/** The colour of a part of a building that the far view shows as a box of its own: a dome, a chimney. */
export function farPartColor(kind, out) {
  const c = kind === KIND.church || kind === KIND.cathedral || kind === KIND.kharkivCathedral ? GILDED : kind === KIND.theatre || kind === KIND.station || kind === KIND.kharkivStation || kind === KIND.kharkivOpera ? ZINC : SOOT;
  out[0] = c[0]; out[1] = c[1]; out[2] = c[2];
  return out;
}
