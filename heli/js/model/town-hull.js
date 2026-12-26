// Every town building as a solid: boxes and round towers in the building's own frame (x along its length, y up
// from where it stands, z toward its back: its front looks along -z), stood where the building stands. A kind
// that is drawn as its model (model/buildings.js) has the solids worked out from the model's own parts
// (standOf), so nothing is typed in and nothing can drift; the kinds still drawn as plain shapes
// (engine/scenery-town.js) have their hulls here by hand: stood lower for fewer storeys and stretched for a longer
// building, as that picture is. tests/unit/solid-shapes.test.js builds the drawn shapes and holds every corner of
// them to these hulls, and every hull to them, within HULL_TOLERANCE_M. Pure.
import { KIND, SPEC, storeysOf } from './town.js';
import { boxSolid, roundSolid } from './solids.js';
import { standOf, modelled, ownNumber } from './buildings.js';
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
const OLD_M = 3.7, OLD = SPEC[KIND.oldRow].storeys * OLD_M;       // (a storey of those shapes)
export const PLAIN_HULL = [];
PLAIN_HULL[KIND.oldRow] = [B(-11.5, FOOT, -6.4, 11.5, OLD + 0.3, 6.4), ...roof(-11.5, -6.3, 11.5, 6.3, OLD + 0.3, OLD + 3.0)];
PLAIN_HULL[KIND.oldCorner] = [
  B(-11.9, FOOT, -11.9, 11.5, OLD + 0.3, 0.9), ...roof(-11.5, -11.8, 11.5, 0.8, OLD + 0.3, OLD + 3.0),
  B(-11.9, FOOT, 0.9, 0.9, OLD + 0.3, 11.5), ...roof(-11.8, -5.5, 0.8, 11.5, OLD + 0.3, OLD + 3.0, true),
  B(-12, OLD, -12, -7.4, OLD + OLD_M, -7.4),
  B(-11.2, OLD + 3.7, -11.2, -8.2, OLD + 5.8, -8.2), R(-9.7, -9.7, 0.8, OLD + 5.8, OLD + 7.9),
];

/** True for a building (by its kind) that is drawn as its model, and solid as its model. */
export const isModel = kind => modelled(SPEC[kind].name);
const STAND = {};
/**
 * How building `i` of a block record stands as its model (model/buildings.js standOf): its shapes and where each
 * stands, how it is stretched, its solids. The same object every time unless `out` is given.
 */
export function standOfBuilding(rec, i, out = STAND) {
  const kind = rec.kind[i], spec = SPEC[kind];
  return standOf(spec.name, ownNumber(rec.x_[i], rec.z_[i]), spec.halfX, rec.long[i], rec.deep ? rec.deep[i] : 1, storeysOf(kind, rec.sink[i]), out);
}
const COUNT = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** What the debrief calls a block of flats with that many storeys. */
function nameOf(kind, floors) {
  if (kind === KIND.tower) return 'a ' + floors + '-storey tower block';
  if ((kind === KIND.khrush || kind === KIND.slab) && floors !== SPEC[kind].storeys) return 'a ' + (COUNT[floors] || floors) + '-storey block';
  return NAME[kind];
}

/**
 * The solids of building `i` of a block record (model/town.js: blockAt), added to `out`. A model: its solids
 * (standOf) stood where the building stands, turned as it is turned, stretched and mirrored as it is built. A
 * plain shape: its hull lower by the storeys it is built without, its length stretched as the picture's is.
 * `ruined`: it has burnt out and stands to RUIN_SHARE of its height (the picture squashes it the same way).
 */
export function hullSolids(rec, i, out, ruined = false, own = null) {
  const kind = rec.kind[i], yaw = rec.yaw[i];
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const tall = ruined ? RUIN_SHARE : 1;
  const x = rec.x_[i], z = rec.z_[i];
  let parts = PLAIN_HULL[kind], long = rec.long[i], deep = 1, y = rec.y[i] - rec.sink[i] * OLD_M * tall;
  let name = NAME[kind];
  if (isModel(kind)) {
    const stand = standOfBuilding(rec, i);
    parts = stand.hull;
    long = stand.sx; deep = stand.sz;
    y = rec.y[i];
    name = nameOf(kind, stand.floors);
  }
  const wide = Math.abs(long);
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    let solid = null;
    if (p[0] === 1) {
      // (stretched more one way than the other the drawn round is an oval: the round half way between its two radii)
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
