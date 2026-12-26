// Every kind of town building as a solid: the boxes and cylinders its drawn shape fills (engine/scenery-town.js),
// each with its foot and its top, in the building's own frame: x along its length, y up from where it stands, z
// toward its back (its front looks along -z). A building stood with fewer storeys is the same hull stood lower, and
// one built longer has its x stretched, as the picture has. tests/unit/solid-shapes.test.js builds the drawn shapes
// and holds every corner of them to these hulls, and every hull to them, within HULL_TOLERANCE_M. Pure.
import { KIND, SPEC, storeysOf } from './town.js';
import { boxSolid, roundSolid } from './solids.js';

export const HULL_TOLERANCE_M = 1.5;  // no drawn corner is further outside its hull than this, nor a hull's top above what is drawn
export const NOT_SOLID_BELOW_M = 1.5; // a fence, a kerb, a crate: what stands no higher than this is not a solid
export const RUIN_SHARE = 0.5;        // a burnt-out building stands to this share of its height
const FOOT = -3;                      // walls go this far under the ground, so a slope shows no daylight
const Z = SPEC[KIND.gable].solid[2];  // a lot's house: its middle from the lot's
const OLD = SPEC[KIND.oldRow].storeys * SPEC[KIND.oldRow].storeyM;
const FIVE = SPEC[KIND.khrush].storeys * SPEC[KIND.khrush].storeyM, NINE = SPEC[KIND.slab].storeys * SPEC[KIND.slab].storeyM + 0.8;
const POINT = SPEC[KIND.tower].storeys * SPEC[KIND.tower].storeyM;
const SCHOOL = 3 * SPEC[KIND.school].storeyM + 0.4;
// the point block as scenery-town.js builds it: its far box, and the middle four of a wall's six bays brought forward
const TOWER_HALF = SPEC[KIND.tower].far[0][2], TOWER_BAY = TOWER_HALF * 2 / 3, TOWER_OUT = SPEC[KIND.tower].halfZ;

const B = (x0, y0, z0, x1, y1, z1, what = '') => [0, x0, y0, z0, x1, y1, z1, what];
const R = (x, z, r, y0, y1, what = '') => [1, x, z, r, y0, y1, 0, what];
/** A pitched roof as two steps: over x0..x1, z0..z1 from the eave to the ridge, the ridge along x (or z). */
function roof(x0, z0, x1, z1, eave, ridge, alongZ = false) {
  const mid = eave + (ridge - eave) * 0.45;
  if (alongZ) {
    const c = (x0 + x1) / 2, w = (x1 - x0) / 2;
    return [B(c - w * 0.62, eave, z0, c + w * 0.62, mid, z1), B(c - w * 0.3, mid, z0, c + w * 0.3, ridge, z1)];
  }
  const c = (z0 + z1) / 2, w = (z1 - z0) / 2;
  return [B(x0, eave, c - w * 0.62, x1, mid, c + w * 0.62), B(x0, mid, c - w * 0.3, x1, ridge, c + w * 0.3)];
}
/** An onion dome of radius r standing on y0 at (x, z), with or without its cross. */
function onion(x, z, y0, r, cross) {
  return [
    R(x, z, r, y0, y0 + r), R(x, z, r * 0.7, y0 + r, y0 + 1.45 * r), R(x, z, r * 0.3, y0 + 1.45 * r, y0 + 1.9 * r),
    R(x, z, Math.max(0.25, r * 0.1), y0 + 1.9 * r, y0 + 2.35 * r + (cross ? 1.9 : 0)),
  ];
}
/** A chimney stack as two cylinders. */
const stack = (x, z, height, footR, topR) => [R(x, z, footR, FOOT, height * 0.5, 'a chimney'), R(x, z, (footR + topR) / 2, height * 0.5, height, 'a chimney')];
/** A dome that draws in as it rises: rings [[y, radius], ...] from its foot to its top. */
function rings(x, z, list) {
  const out = [];
  for (let k = 0; k + 1 < list.length; k++) out.push(R(x, z, list[k][1], list[k][0], list[k + 1][0]));
  return out;
}

const mastLegs = [];
{
  const halfAt = y => (y < 60 ? 10 - 5.2 * Math.max(y, 0) / 60 : 4.8 - 3.0 * (y - 60) / 90);
  const steps = [0, 10, 20, 30, 40, 50, 60, 75, 90, 105, 120, 135, 150];
  for (let k = 0; k + 1 < steps.length; k++) mastLegs.push(B(-halfAt(steps[k]), k === 0 ? FOOT : steps[k], -halfAt(steps[k]), halfAt(steps[k]), steps[k + 1], halfAt(steps[k])));
}

/** Each kind's hull and what the debrief calls it. */
export const HULL = [];
export const NAME = [];
const set = (kind, name, parts) => { HULL[kind] = parts; NAME[kind] = name; };

set(KIND.gable, 'a house', [
  B(-5.5, FOOT, Z - 4, 5.5, 2.9, Z + 4), ...roof(-5.5, Z - 4, 5.5, Z + 4, 2.9, 5.2),
  B(-1.6, FOOT, Z - 5.3, 1.6, 2.9, Z - 3.5), B(-10.1, FOOT, 9.7, -4.5, 2.9, 14.3),
]);
set(KIND.hip, 'a house', [
  B(-5.3, FOOT, Z - 4.5, 5.3, 2.9, Z + 4.5), B(-4.2, 2.9, Z - 2.8, 4.2, 4.0, Z + 2.8), B(-2.2, 4.0, Z - 1.3, 2.2, 5.3, Z + 1.3),
  B(5.9, FOOT, Z - 6.8, 10.7, 2.4, Z - 0.2), ...roof(5.9, Z - 6.8, 10.7, Z - 0.2, 2.4, 3.7, true),
]);
set(KIND.wing, 'a house', [
  B(-6, FOOT, Z - 5.2, 6, 2.9, Z + 2.3), ...roof(-6, Z - 5.2, 6, Z + 2.3, 2.9, 5.1),
  B(-5.7, FOOT, Z + 1.8, 0.1, 2.7, Z + 8.1), ...roof(-5.7, Z - 1.4, 0.1, Z + 8.1, 2.7, 4.4, true),
  B(0.7, FOOT, Z - 6.7, 5.5, 2.9, Z - 4.7), B(2.2, FOOT, 10.7, 9.8, 2.6, 16.3), ...roof(2.2, 10.7, 9.8, 16.3, 2.6, 4.2),
]);
set(KIND.cottage, 'a house', [
  B(-5.8, FOOT, Z - 5.6, 4.4, 6.0, Z + 5.6), ...roof(-5.8, Z - 5.6, 4.4, Z + 5.6, 6.0, 9.1, true), B(3.8, FOOT, Z - 4, 9.4, 2.9, Z + 3),
]);
set(KIND.oldRow, 'an old town house', [B(-11.5, FOOT, -6.4, 11.5, OLD + 0.3, 6.4), ...roof(-11.5, -6.3, 11.5, 6.3, OLD + 0.3, OLD + 3.0)]);
set(KIND.oldCorner, 'an old town house', [
  B(-11.9, FOOT, -11.9, 11.5, OLD + 0.3, 0.9), ...roof(-11.5, -11.8, 11.5, 0.8, OLD + 0.3, OLD + 3.0),
  B(-11.9, FOOT, 0.9, 0.9, OLD + 0.3, 11.5), ...roof(-11.8, -5.5, 0.8, 11.5, OLD + 0.3, OLD + 3.0, true),
  B(-12, OLD, -12, -7.4, OLD + SPEC[KIND.oldRow].storeyM, -7.4),
  B(-11.2, OLD + 3.7, -11.2, -8.2, OLD + 5.8, -8.2), R(-9.7, -9.7, 0.8, OLD + 5.8, OLD + 7.9),
]);
set(KIND.khrush, 'a five-storey block', [B(-32.6, FOOT, -6.6, 32.6, FIVE + 0.3, 6.6), B(-30, FIVE + 0.3, -3.6, 30, FIVE + 1.8, 3.6)]);
set(KIND.slab, 'a nine-storey block', [
  B(-33, FOOT, -6.2, 33, NINE, 6.2), B(-24.6, NINE, 0.8, -19.4, NINE + 2.7, 5.2), B(-2.6, NINE, 0.8, 2.6, NINE + 2.7, 5.2), B(19.4, NINE, 0.8, 24.6, NINE + 2.7, 5.2),
  R(-11, -1, 0.4, NINE, NINE + 6.5), R(14, -1, 0.4, NINE, NINE + 6.5),
]);
set(KIND.tower, 'a tower block', [
  B(-TOWER_HALF, FOOT, -TOWER_HALF, TOWER_HALF, POINT + 0.8, TOWER_HALF), B(-TOWER_BAY, FOOT, -TOWER_OUT, TOWER_BAY, POINT, TOWER_OUT), B(-3, POINT + 0.8, -3, 3, POINT + 4, 3),
  R(0, 0, 1.3, POINT + 4, POINT + 5.2), R(0, 0, 0.4, POINT + 5.2, POINT + 11.8),
]);
set(KIND.school, 'a school', [
  B(-27, FOOT, -16, 27, SCHOOL, -6), B(-18, FOOT, 6, 18, SCHOOL, 16), B(-5, FOOT, -6, 5, SCHOOL, 6), B(18, FOOT, 4, 27, 8, 16), B(-4.5, 0, -18.6, 4.5, 3.4, -16),
]);
set(KIND.shop, 'a shop', [B(-15.3, FOOT, -8.5, 15.3, SPEC[KIND.shop].storeyM + 0.9, 8)]);
set(KIND.market, 'a market', [-8, 0, 8].map(z => B(-14.4, FOOT, z - 3.3, 14.4, 3.5, z + 3.3)));
set(KIND.garages, 'a row of garages', [B(-20, FOOT, -6.5, 20, 2.8, 6.5)]);
set(KIND.church, 'a church', [
  B(-6.5, FOOT, -7, 6.5, 12, 11), B(-7, 12, -7.5, 7, 13.4, 11.5), B(-7, 13.4, -2.5, 7, 15.2, 6.5), R(0, 12.2, 4.2, FOOT, 8.5), R(0, 12.2, 2.2, 8.5, 10.6),
  R(0, 2, 3.2, 13.4, 19.5), ...onion(0, 2, 19.5, 3.9, true),
  ...[[-4.6, -4.2], [4.6, -4.2], [4.6, 8.2], [-4.6, 8.2]].flatMap(([x, z]) => [R(x, z, 1.25, 12, 15.6), ...onion(x, z, 15.6, 1.55, false)]),
  B(-2.8, FOOT, -13.4, 2.8, 17, -7.6), R(0, -10.5, 2.9, 17, 25.2), ...onion(0, -10.5, 25.2, 1.9, true),
]);
set(KIND.culture, 'a house of culture', [
  B(-14, FOOT, -8, 14, 10, 10), B(-14.5, 10, -8.5, 14.5, 10.9, 10.5), B(-10, 10.9, -4.5, 10, 12.6, 6.5),
  B(-7.6, FOOT, -10.6, 7.6, 8.8, -8), B(-4, 8.8, -10.3, 4, 11.3, -8),
]);
set(KIND.works, 'a factory', [B(-30, FOOT, -18, 22, 9.5, 18), B(22, FOOT, -6, 32, 10.6, 18), ...stack(28.5, -15, 38, 1.7, 1.0)]);
set(KIND.warehouse, 'a warehouse', [B(-24.4, FOOT, -9.4, 24.4, 6.5, 9.4), ...roof(-24.4, -9.4, 24.4, 9.4, 6.5, 8.6)]);
set(KIND.boiler, 'a boiler house', [B(-8.5, FOOT, -6, 4.5, 9.5, 6), B(-6, 9.5, -3, -1, 11, 2), ...stack(6.4, -3.5, 46, 1.8, 1.15)]);
set(KIND.elevator, 'a grain elevator', [
  B(-21.5, FOOT, -6.6, 11.5, 30.9, 6.6), B(13.2, FOOT, -5.5, 21.8, 43, 5.5), B(11.5, 28.2, -1.5, 13.2, 30.7, 1.5),
]);
set(KIND.waterTower, 'a water tower', [R(0, 0, 0.9, FOOT, 14), R(0, 0, 2.3, 14, 21.2)]);
set(KIND.cathedral, 'a cathedral', [
  B(-14, FOOT, -12, 14, 18, 22), B(-14.6, 18, -12.6, 14.6, 19.3, 22.6), B(-10.5, 19.3, -7, 10.5, 20.6, 17), B(-6.5, 20.6, -1.5, 6.5, 22, 11.5),
  R(0, 22, 7, FOOT, 14), R(0, 22, 5, 14, 15.5), R(0, 22, 2.5, 15.5, 18),
  R(0, 5, 6, 19.5, 31), ...onion(0, 5, 31, 6.6, true),
  ...[[-9.5, -6], [9.5, -6], [9.5, 16], [-9.5, 16]].flatMap(([x, z]) => [R(x, z, 2.6, 18, 25), ...onion(x, z, 25, 3.0, false)]),
  B(-4.5, FOOT, -25.5, 4.5, 30, -16.5), B(-6.3, FOOT, -16.5, 6.3, 14.2, -12),
  R(0, -21, 4.7, 30, 45.5), R(0, -21, 2.6, 45.5, 52), ...onion(0, -21, 52, 2.7, true),
  B(-4.6, FOOT, -28.4, 4.6, 11.5, -25.5), B(-2.4, 11.5, -28.4, 2.4, 13.6, -25.5),
]);
set(KIND.theatre, 'a theatre', [
  R(0, 4, 19, FOOT, 11), R(0, 4, 16.5, 11, 13),
  ...rings(0, 4, [[13, 13.4], [21.3, 11.8], [22.6, 10.2], [24, 8.5], [24.9, 6.3], [25.8, 4.2], [26.5, 2.0], [31, 0]]),
  B(-10, FOOT, -23, 10, 17, -12), ...roof(-10.5, -23.5, 10.5, -11.5, 17, 20.5, true), B(-11, FOOT, 14, 11, 23, 25), B(-9.5, FOOT, -25.8, 9.5, 14.5, -23),
]);
set(KIND.station, 'a railway station', [
  B(-40, FOOT, -8, 40, 10.5, 8), B(-40.5, 10.5, -8.5, 40.5, 11.5, 8.5), B(-36.5, 11.5, -5.8, 36.5, 12.5, 5.8), B(-35, 12.5, -3, 35, 13.5, 3),
  B(-9.4, FOOT, -11.4, 9.4, 17, 10.4),
  ...rings(0, -0.5, [[17, 8.3], [21, 7.2], [24, 6], [25.2, 4.8], [26.4, 3.6], [27.5, 1.5], [34, 0]]),
  ...[-36, 36].flatMap(x => [B(x - 5.5, FOOT, -10.5, x + 5.5, 13, 9.5), B(x - 5.9, 13, -10.9, x + 5.9, 14.4, 9.9), B(x - 4, 14.4, -7.5, x + 4, 15.7, 6.5), B(x - 2, 15.7, -4, x + 2, 17, 3)]),
  B(-38, 3.8, 8, 38, 5.3, 13), B(-7, FOOT, -13.3, 7, 10.5, -11),
]);
set(KIND.mast, 'a television tower', [
  ...mastLegs, B(-2.8, 150, -2.8, 2.8, 152.2, 2.8), R(0, 0, 1.1, 152.2, 168), R(0, 0, 0.8, 168, 182), R(0, 0, 0.5, 182, 196),
]);

/**
 * The solids of building `i` of a block record (model/town.js: blockAt), added to `out`: the hull stood where the
 * building stands, lower by the storeys it is built without, its length stretched as the picture's is. `ruined`:
 * it has burnt out and stands to RUIN_SHARE of its height (the picture squashes it the same way).
 */
export function hullSolids(rec, i, out, ruined = false, own = null) {
  const kind = rec.kind[i], long = rec.long[i], yaw = rec.yaw[i];
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const tall = ruined ? RUIN_SHARE : 1;
  const x = rec.x_[i], z = rec.z_[i], y = rec.y[i] - rec.sink[i] * SPEC[kind].storeyM * tall;
  const parts = HULL[kind];
  let name = NAME[kind];
  if (kind === KIND.khrush && rec.sink[i] === 1) name = 'a four-storey block';
  if (kind === KIND.tower) name = 'a ' + storeysOf(kind, rec.sink[i]) + '-storey tower block';
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    let solid = null;
    if (p[0] === 1) {
      const lx = p[1] * long, lz = p[2];
      solid = roundSolid(x + lx * cos + lz * sin, z - lx * sin + lz * cos, p[3], y + p[4] * tall, y + p[5] * tall, p[7] || name);
    } else {
      const lx = (p[1] + p[4]) / 2 * long, lz = (p[3] + p[6]) / 2;
      solid = boxSolid(x + lx * cos + lz * sin, z - lx * sin + lz * cos, yaw, (p[4] - p[1]) / 2 * long, (p[6] - p[3]) / 2, y + p[2] * tall, y + p[5] * tall, p[7] || name);
    }
    solid.own = own;
    out.push(solid);
  }
  return out;
}
