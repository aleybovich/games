// Every town building as a solid: boxes and round towers in the building's own frame (x along its length, y up
// from where it stands, z toward its back: its front looks along -z), stood where the building stands. The solids are
// worked out from the parts of the model the building is drawn as (model/buildings.js standOf), so nothing is typed
// in and nothing can drift. (Settings > Buildings: Plain draws other shapes in the same places; the simulation flies
// among the models either way.) tests/unit/solid-shapes.test.js builds the drawn shapes and holds every corner of
// them to these hulls, and every hull to them, within HULL_TOLERANCE_M. Pure.
import { KIND, SPEC, storeysOf } from './town.js';
import { boxSolid, roundSolid } from './solids.js';
import { standOf, ownNumber } from './buildings.js';
import { HULL_TOLERANCE_M, NOT_SOLID_BELOW_M, FOOT_M as FOOT } from './parts-hull.js';
import { BODY, LOOK, burntAtStart } from './osm-town.js';

export { HULL_TOLERANCE_M, NOT_SOLID_BELOW_M };
export const RUIN_SHARE = 0.5;        // a burnt-out building stands to this share of its height

/** What the debrief calls each kind. */
export const NAME = [];
const HOUSE = 'a house', OLD_HOUSE = 'an old town house';
NAME[KIND.gable] = HOUSE; NAME[KIND.hip] = HOUSE; NAME[KIND.wing] = HOUSE; NAME[KIND.cottage] = HOUSE;
NAME[KIND.oldRow] = OLD_HOUSE; NAME[KIND.oldCorner] = OLD_HOUSE;
NAME[KIND.khrush] = 'a five-storey block'; NAME[KIND.slab] = 'a nine-storey block'; NAME[KIND.tower] = 'a tower block';
NAME[KIND.derzhprom] = 'Derzhprom';
NAME[KIND.kharkivCathedral] = 'Annunciation cathedral'; NAME[KIND.kharkivOpera] = 'Kharkiv opera';
NAME[KIND.kharkivStation] = 'Kharkiv station'; NAME[KIND.kharkivTower] = 'Kharkiv television tower';
if (KIND.ruinedFlats !== undefined) NAME[KIND.ruinedFlats] = 'a ruined block of flats';
if (KIND.mineHeadframe !== undefined) NAME[KIND.mineHeadframe] = 'a coal mine';
NAME[KIND.newbuild] = 'a new block of flats';
NAME[KIND.school] = 'a school'; NAME[KIND.shop] = 'a shop'; NAME[KIND.market] = 'a market'; NAME[KIND.garages] = 'a row of garages';
NAME[KIND.church] = 'a church'; NAME[KIND.culture] = 'a house of culture'; NAME[KIND.works] = 'a factory'; NAME[KIND.warehouse] = 'a warehouse';
NAME[KIND.boiler] = 'a boiler house'; NAME[KIND.elevator] = 'a grain elevator'; NAME[KIND.waterTower] = 'a water tower';
NAME[KIND.cathedral] = 'a cathedral'; NAME[KIND.theatre] = 'a theatre'; NAME[KIND.station] = 'a railway station'; NAME[KIND.mast] = 'a television tower';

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

const STAND = {};
/**
 * How building `i` of a tile's record stands as its model (model/buildings.js standOf): its shapes and where each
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
 * The solids of building `i` of a tile's record (model/osm-town.js), added to `out`: its model's (standOf)
 * stood where the building stands, turned as it is turned, stretched and mirrored as it is built.
 * `ruined`: it has burnt out and stands to RUIN_SHARE of its height (the picture squashes it the same way).
 */
export function hullSolids(rec, i, out, ruined = false, own = null) {
  const kind = rec.kind[i], yaw = rec.yaw[i];
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const tall = ruined || (burntAtStart(rec, i) && kind !== KIND.ruinedFlats) ? RUIN_SHARE : 1;
  const x = rec.x_[i], z = rec.z_[i];
  if (kind === BODY) return bodySolids(rec, i, out, tall, own);
  const stand = standOfBuilding(rec, i), parts = stand.hull;
  const long = stand.sx, deep = stand.sz, y = rec.y[i], name = nameOf(kind, stand.floors);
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
      solid = boxSolid(x + lx * cos + lz * sin, z - lx * sin + lz * cos, yaw + (p[8] || 0), (p[4] - p[1]) / 2 * wide, (p[6] - p[3]) / 2 * deep, y + p[2] * tall, y + p[5] * tall, p[7] || name);
    }
    solid.own = own;
    out.push(solid);
  }
  return out;
}
