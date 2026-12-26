// Every town building as a solid: boxes and round towers in the building's own frame (x along its length, y up
// from where it stands, z toward its back: its front looks along -z), stood where the building stands. A kind
// that is drawn as its model (model/buildings.js) has the solids worked out from the model's own parts
// (hullOfShape), so nothing is typed in and nothing can drift; the kinds still drawn as plain shapes
// (engine/scenery-town.js) have their hulls here by hand: stood lower for fewer storeys and stretched for a longer
// building, as that picture is. tests/unit/solid-shapes.test.js builds the drawn shapes and holds every corner of
// them to these hulls, and every hull to them, within HULL_TOLERANCE_M. Pure.
import { KIND, SPEC, storeysOf } from './town.js';
import { boxSolid, roundSolid } from './solids.js';
import { shapeOf, hullOfShape, mirrored, modelled, ownNumber } from './buildings.js';
import { BODY, LOOK } from './osm-town.js';
import { HULL_TOLERANCE_M, NOT_SOLID_BELOW_M, FOOT_M as FOOT } from './parts-hull.js';

export { HULL_TOLERANCE_M, NOT_SOLID_BELOW_M };
export const RUIN_SHARE = 0.5;        // a burnt-out building stands to this share of its height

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

/** What the debrief calls each kind. */
export const NAME = [];
const HOUSE = 'a house', OLD_HOUSE = 'an old town house';
NAME[KIND.gable] = HOUSE; NAME[KIND.hip] = HOUSE; NAME[KIND.wing] = HOUSE; NAME[KIND.cottage] = HOUSE;
NAME[KIND.oldRow] = OLD_HOUSE; NAME[KIND.oldCorner] = OLD_HOUSE;
NAME[KIND.khrush] = 'a five-storey block'; NAME[KIND.slab] = 'a nine-storey block'; NAME[KIND.tower] = 'a tower block';
NAME[KIND.newbuild] = 'a new block of flats';
NAME[KIND.school] = 'a school'; NAME[KIND.shop] = 'a shop'; NAME[KIND.market] = 'a market'; NAME[KIND.garages] = 'a row of garages';
NAME[KIND.church] = 'a church'; NAME[KIND.culture] = 'a house of culture'; NAME[KIND.works] = 'a factory'; NAME[KIND.warehouse] = 'a warehouse';
NAME[KIND.boiler] = 'a boiler house'; NAME[KIND.elevator] = 'a grain elevator'; NAME[KIND.waterTower] = 'a water tower';
NAME[KIND.cathedral] = 'a cathedral'; NAME[KIND.theatre] = 'a theatre'; NAME[KIND.station] = 'a railway station'; NAME[KIND.mast] = 'a television tower';

// ---- the kinds still drawn as plain shapes: their hulls by hand, as scenery-town.js builds them
const OLD = SPEC[KIND.oldRow].storeys * SPEC[KIND.oldRow].storeyM;
const FIVE = SPEC[KIND.khrush].storeys * SPEC[KIND.khrush].storeyM, NINE = SPEC[KIND.slab].storeys * SPEC[KIND.slab].storeyM + 0.8;
const POINT = SPEC[KIND.tower].storeys * SPEC[KIND.tower].storeyM;
// the point block: its far box, and the middle four of a wall's six bays brought forward
const TOWER_HALF = SPEC[KIND.tower].far[0][2], TOWER_BAY = TOWER_HALF * 2 / 3, TOWER_OUT = SPEC[KIND.tower].halfZ;
export const PLAIN_HULL = [];
PLAIN_HULL[KIND.oldRow] = [B(-11.5, FOOT, -6.4, 11.5, OLD + 0.3, 6.4), ...roof(-11.5, -6.3, 11.5, 6.3, OLD + 0.3, OLD + 3.0)];
PLAIN_HULL[KIND.oldCorner] = [
  B(-11.9, FOOT, -11.9, 11.5, OLD + 0.3, 0.9), ...roof(-11.5, -11.8, 11.5, 0.8, OLD + 0.3, OLD + 3.0),
  B(-11.9, FOOT, 0.9, 0.9, OLD + 0.3, 11.5), ...roof(-11.8, -5.5, 0.8, 11.5, OLD + 0.3, OLD + 3.0, true),
  B(-12, OLD, -12, -7.4, OLD + SPEC[KIND.oldRow].storeyM, -7.4),
  B(-11.2, OLD + 3.7, -11.2, -8.2, OLD + 5.8, -8.2), R(-9.7, -9.7, 0.8, OLD + 5.8, OLD + 7.9),
];
PLAIN_HULL[KIND.khrush] = [B(-32.6, FOOT, -6.6, 32.6, FIVE + 0.3, 6.6), B(-30, FIVE + 0.3, -3.6, 30, FIVE + 1.8, 3.6)];
PLAIN_HULL[KIND.slab] = [
  B(-33, FOOT, -6.2, 33, NINE, 6.2), B(-24.6, NINE, 0.8, -19.4, NINE + 2.7, 5.2), B(-2.6, NINE, 0.8, 2.6, NINE + 2.7, 5.2), B(19.4, NINE, 0.8, 24.6, NINE + 2.7, 5.2),
  R(-11, -1, 0.4, NINE, NINE + 6.5), R(14, -1, 0.4, NINE, NINE + 6.5),
];
PLAIN_HULL[KIND.tower] = [
  B(-TOWER_HALF, FOOT, -TOWER_HALF, TOWER_HALF, POINT + 0.8, TOWER_HALF), B(-TOWER_BAY, FOOT, -TOWER_OUT, TOWER_BAY, POINT, TOWER_OUT), B(-3, POINT + 0.8, -3, 3, POINT + 4, 3),
  R(0, 0, 1.3, POINT + 4, POINT + 5.2), R(0, 0, 0.4, POINT + 5.2, POINT + 11.8),
];

/** What the debrief calls a plain body (model/osm-town.js BODY), by what its walls show. */
export const BODY_NAME = [];
BODY_NAME[LOOK.shed] = 'a shed'; BODY_NAME[LOOK.house] = HOUSE; BODY_NAME[LOOK.flats] = 'a block of flats'; BODY_NAME[LOOK.old] = OLD_HOUSE;
BODY_NAME[LOOK.hall] = 'a public building'; BODY_NAME[LOOK.works] = 'a workshop'; BODY_NAME[LOOK.garage] = 'a garage'; BODY_NAME[LOOK.shop] = 'a shop';
/** The solids of a plain body: its walls, and over them its roof as two steps (engine/scenery-bodies.js draws it). */
function bodySolids(rec, i, out, tall, own) {
  const w = rec.w[i] / 2, d = rec.d[i] / 2, eave = rec.eave[i], x = rec.bx[i], z = rec.bz[i], y = rec.y[i], name = BODY_NAME[rec.look[i]];
  const along = w >= d, yaw = rec.byaw[i];
  const add = (hx, hz, y0, y1) => { const s = boxSolid(x, z, yaw, hx, hz, y + y0 * tall, y + y1 * tall, name); s.own = own; out.push(s); };
  add(w, d, FOOT, eave);
  if (rec.rise[i] < 0.6) return out;
  const mid = eave + rec.rise[i] * 0.45, top = eave + rec.rise[i];
  add(along ? w : w * 0.62, along ? d * 0.62 : d, eave, mid);
  add(along ? w : w * 0.3, along ? d * 0.3 : d, mid, top);
  return out;
}

/** True for a building (by its kind) that is drawn as its model, and solid as its model. */
export const isModel = kind => kind !== BODY && modelled(SPEC[kind].name);
/** Which shape (model/buildings.js SHAPES) building `i` of a block record is drawn as, if its kind is drawn as a model. */
export function shapeOfBuilding(rec, i) {
  return shapeOf(SPEC[rec.kind[i]].name, ownNumber(rec.x_[i], rec.z_[i]), rec.long[i], rec.sink[i]);
}
/** True when that building is built as the mirror image of its shape. */
export const mirroredBuilding = (rec, i, shapeAt) => mirrored(shapeAt, ownNumber(rec.x_[i], rec.z_[i]));

/**
 * The solids of building `i` of a block record (model/town.js: blockAt), added to `out`. A model: its shape's
 * hull stood where the building stands, turned as it is turned, mirrored if it is built so. A plain shape: its
 * hull lower by the storeys it is built without, its length stretched as the picture's is. `ruined`: it has
 * burnt out and stands to RUIN_SHARE of its height (the picture squashes it the same way).
 */
export function hullSolids(rec, i, out, ruined = false, own = null) {
  const kind = rec.kind[i], yaw = rec.yaw[i];
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const tall = ruined ? RUIN_SHARE : 1;
  const x = rec.x_[i], z = rec.z_[i];
  if (kind === BODY) return bodySolids(rec, i, out, tall, own);
  let parts = PLAIN_HULL[kind], long = rec.long[i], deep = rec.deep ? rec.deep[i] : 1, y = rec.y[i] - rec.sink[i] * SPEC[kind].storeyM * tall;
  if (isModel(kind)) {
    const shapeAt = shapeOfBuilding(rec, i);
    parts = hullOfShape(shapeAt);
    long = mirroredBuilding(rec, i, shapeAt) ? -long : long;
    y = rec.y[i];
  }
  const wide = Math.abs(long);
  let name = NAME[kind];
  if (kind === KIND.khrush && rec.sink[i] === 1) name = 'a four-storey block';
  if (kind === KIND.tower) name = 'a ' + storeysOf(kind, rec.sink[i]) + '-storey tower block';
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    let solid = null;
    if (p[0] === 1) {
      const lx = p[1] * long, lz = p[2] * deep;
      solid = roundSolid(x + lx * cos + lz * sin, z - lx * sin + lz * cos, p[3] * (wide + deep) / 2, y + p[4] * tall, y + p[5] * tall, p[7] || name);
    } else {
      const lx = (p[1] + p[4]) / 2 * long, lz = (p[3] + p[6]) / 2 * deep;
      solid = boxSolid(x + lx * cos + lz * sin, z - lx * sin + lz * cos, yaw, (p[4] - p[1]) / 2 * wide, (p[6] - p[3]) / 2 * deep, y + p[2] * tall, y + p[5] * tall, p[7] || name);
    }
    solid.own = own;
    out.push(solid);
  }
  return out;
}
