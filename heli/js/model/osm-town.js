// What stands in the towns: the real buildings, each at its real place and turned as it is turned. data/towns.bin
// (model/osm-data.js) gives an outline, a class and sometimes a number of storeys; model/osm-lots.js adds houses
// where nobody drew any; here a pure rule says which kind of building of model/town.js each one is, how many
// storeys it has and how far the kind's model is stretched to stand on the outline. What no model fits is a BODY:
// plain walls on the real outline under a flat or a pitched roof (engine/scenery-bodies.js draws it). A house has
// both: its model from near by, and the plain body that stands for it farther off.
// Buildings are worked out a tile of the data at a time (880 m) and kept in a few records of typed arrays. Pure.
import { current } from './region.js';
import { CLASS, OUTLINE_REACH_M } from './osm-data.js';
import { createLots } from './osm-lots.js';
import { KIND, SPEC } from './town.js';
import { ROAD_HALF_M, RAIL_BED_HALF_M } from './roads.js';
import { SHORE } from './ground.js';
import { cellHash } from './pattern.js';
import { place } from './geo.js';
import { ownNumber } from './buildings.js';

/** A record's kind for a building that is no model of town.js KIND: plain walls on its own outline. */
export const BODY = 255;
/** What the walls of a body show (engine/scenery-facade.js STYLE says how each is drawn), its storey and its bays. */
export const LOOK = { shed: 0, house: 1, flats: 2, old: 3, hall: 4, works: 5, garage: 6, shop: 7 };
export const LOOK_STOREY_M = [2.4, 2.9, 2.9, 3.65, 3.5, 6, 2.6, 4.2];
export const LOOK_BAY_M = [3, 3.1, 3.1, 3.2, 3.2, 6.2, 3.3, 3.6];

const KEPT = 14;                      // tiles kept worked out
const FIT_LEAST = 0.65, FIT_MOST = 1.35;      // a model of set sizes is stretched no further than this
const HOUSE_LEAST = 0.54, HOUSE_MOST = 1.50;   // but a house, of which the outline is often a guess
const KIT = {                         // the kinds put together bay by bay and storey by storey (model/buildings.js KITS): how short and how long one may be, how far its depth is stretched, how many storeys it goes to
  [KIND.oldRow]: { shortM: 9.5, longM: 74, least: 0.47, most: 1.42, floors: 6 },
  [KIND.khrush]: { shortM: 11, longM: 150, least: 0.62, most: 1.38, floors: 9 },
  [KIND.slab]: { shortM: 16, longM: 160, least: 0.62, most: 1.38, floors: 16 },
};
const WING_M = 13.5;                  // a building too deep for one row of a kit is rows round a yard, each this deep
const STREET_KEEPS_M2 = 300;          // a building smaller than this never stands on a street's roadway (a bigger one may bridge a yard's drive)
const SHED_M2 = 34, SHED_SIDE_M = 4.6;        // smaller or narrower than this it is a shed
const HOUSE_M2 = 260, HOUSE_LONG_M = 24;      // and up to this a house
const SLOPE_MAX_M = 9, FOOT_UP_MAX_M = 2.5;   // ground this uneven under a building carries none; the foot stands no higher over its lowest corner
const CELLS = 20, CELL_M = 44;                // a record files its buildings under squares: CELLS a side
const NEXT_TILE_M = 26;                       // a building may reach this far over the edge of its tile
const MARK_FIND_M = 60;                       // a landmark stands where the map draws a building this near its place
const TALL_M = 7.4, WIDE_M2 = 700;            // the skyline shows what is at least this high, or this big
const MOST_FLOORS = 23;               // (nothing in a town but its landmarks stands higher than model/world.js TOWN_TOP_M)
const SALT = 900;

/** The old middles of the towns, where houses stand wall to wall along the street: [lat, lon, radius in metres]. */
const OLD_TOWNS = (current().oldTowns || []).map(([lat, lon, r]) => ({ ...place(lat, lon), r }));

const RUINED_TOWNS = (current().ruinedTowns || []).map(t => ({ ...place(...t.at), r: t.radiusM, share: t.share }));

export const burntAtStart = RUINED_TOWNS.length ? (rec, i) => !!rec.burnt?.[i] : () => false;

function makeRecord(most) {
  const f32 = () => new Float32Array(most);
  return {
    most, n: 0, key: -1, used: 0, col: 0, row: 0,
    kind: new Uint8Array(most), sink: new Int8Array(most), look: new Uint8Array(most), floors: new Uint8Array(most), bays: new Uint8Array(most), ruled: new Uint8Array(most),
    x_: new Float64Array(most), z_: new Float64Array(most), y: f32(), yaw: f32(), long: f32(), deep: f32(), roll: f32(),
    // the walls themselves, whatever stands for them: their middle, their two sides (w along the front, d), the turn
    // of the front, how high the eaves are over y and the ridge over the eaves (it runs along the longer side)
    bx: new Float64Array(most), bz: new Float64Array(most), byaw: f32(), w: f32(), d: f32(), eave: f32(), rise: f32(),
    head: new Int32Array(CELLS * CELLS), next: new Int32Array(most * 4), item: new Uint16Array(most * 4), filed: 0,
  };
}

const COLUMNS = ['kind', 'sink', 'look', 'floors', 'bays', 'ruled', 'x_', 'z_', 'y', 'yaw', 'long', 'deep', 'roll', 'bx', 'bz', 'byaw', 'w', 'd', 'eave', 'rise'];

/**
 * createOsmTown({ map, data, streets, land, landmarks }) -> { buildingsIn, skylineIn, occupied, reset, tileAt }.
 * data: model/osm-data.js; streets: model/osm-streets.js; land: { built, wet, forest, keptOut(x, z, marginM),
 * roadClear(x, z, roadM, railM) } as model/world.js gives it; landmarks: places.js LANDMARKS.
 *   A record holds a tile's buildings, one an index `i`: kind (town.js KIND, or BODY), x_, z_, y, yaw (where its
 *     model stands: a house's is the middle of its lot), long and deep (the kind's model so many times as long and
 *     as deep), sink (storeys fewer than the kind's own; negative: more), roll (0..1), and of the walls themselves
 *     bx, bz, byaw, w, d, eave, rise, look (LOOK), floors, bays. ruled: 1 for one that osm-lots.js put there.
 *   buildingsIn(x0, z0, x1, z1, visit): visit(rec, i) for every building whose x_, z_ lies in the box.
 *   skylineIn(..., all): visit(rec, i, x, z, yaw, halfX, halfZ, top, part) for every box of the far view.
 *   occupied(x, z, marginM, roadwayM): true on a building or within marginM of it (up to NEXT_TILE_M), and with
 *     roadwayM > 0 on a street's roadway.
 */
export function createOsmTown({ map, data, streets, land, landmarks = [] }) {
  const { tileM } = data;
  const records = [];
  const tiles = new Map();
  const lots = createLots({ data, streets, land });
  const one = {};
  let asked = 0, rec = null;

  // ---- putting one building into the record

  /** How high it stands: between its corners' ground, or NaN where nothing can stand (in water, on a cliff). */
  function footAt(x, z, cos, sin, hx, hz) {
    let lo = map.heightAt(x, z), hi = lo;
    if (land.wet(x, z) > SHORE) return NaN;
    for (let c = 0; c < 4; c++) {
      const lx = c & 1 ? hx : -hx, lz = c & 2 ? hz : -hz;
      const h = map.heightAt(x + lx * cos + lz * sin, z - lx * sin + lz * cos);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    return hi - lo > SLOPE_MAX_M ? NaN : Math.min((lo + hi) / 2, lo + FOOT_UP_MAX_M);
  }
  /** True when a main road's or a railway's own surface reaches into the walls. */
  function onRoad(x, z, cos, sin, hx, hz) {
    const long = Math.max(hx, hz), short = Math.min(hx, hz), alongX = hx >= hz, steps = Math.max(1, Math.ceil((long - short) / 8));
    for (let s = 0; s <= steps; s++) {
      const at = (long - short) * (2 * s / steps - 1);
      if (!land.roadClear(x + at * (alongX ? cos : sin), z + at * (alongX ? -sin : cos), short + ROAD_HALF_M, short + RAIL_BED_HALF_M)) return true;
    }
    return false;
  }
  function grow() {
    const wider = makeRecord(rec.most * 2);
    for (const name in rec) {
      if (ArrayBuffer.isView(rec[name])) { if (name !== 'head') wider[name].set(rec[name]); } else if (name !== 'most') wider[name] = rec[name];
    }
    wider.head.set(rec.head);
    records[records.indexOf(rec)] = wider;
    rec = wider;
  }
  /** The next building of the record: its walls and its look, as a body; the caller may make a model of it. -1: nothing can stand there. */
  function put(x, z, turn, w, d, look, floors, eave, rise, fixed = false) {
    const cos = Math.cos(turn), sin = Math.sin(turn);
    const y = fixed ? map.heightAt(x, z) : footAt(x, z, cos, sin, w / 2, d / 2);
    if (!fixed && (y !== y || land.keptOut(x, z, Math.min(w, d) / 2) || onRoad(x, z, cos, sin, w / 2, d / 2))) return -1;
    if (!fixed && w * d < STREET_KEEPS_M2 && !streets.boxClear(x, z, cos, sin, w / 2, d / 2)) return -1;
    if (rec.n === rec.most) grow();
    const i = rec.n++;
    rec.kind[i] = BODY; rec.sink[i] = 0; rec.look[i] = look; rec.floors[i] = floors; rec.ruled[i] = 0;
    rec.bays[i] = Math.max(1, Math.min(255, Math.round(w / LOOK_BAY_M[look])));
    rec.x_[i] = rec.bx[i] = x; rec.z_[i] = rec.bz[i] = z; rec.y[i] = y; rec.yaw[i] = rec.byaw[i] = turn;
    rec.long[i] = 1; rec.deep[i] = 1; rec.w[i] = w; rec.d[i] = d; rec.eave[i] = eave; rec.rise[i] = rise;
    rec.roll[i] = cellHash(Math.round(x), Math.round(z), SALT + 1);
    return i;
  }
  /** Files a building under every square of the tile its circle reaches into. */
  function file(i) {
    const r = Math.hypot(rec.w[i], rec.d[i]) / 2;
    const lx = rec.bx[i] - rec.col * tileM, lz = rec.bz[i] - rec.row * tileM;
    const cell = v => Math.max(0, Math.min(CELLS - 1, Math.floor(v / CELL_M)));
    const i1 = cell(lx + r), j1 = cell(lz + r);
    for (let cj = cell(lz - r); cj <= j1; cj++) {
      for (let ci = cell(lx - r); ci <= i1; ci++) {
        if (rec.filed === rec.next.length) {
          const next = new Int32Array(rec.filed * 2), item = new Uint16Array(rec.filed * 2);
          next.set(rec.next); item.set(rec.item);
          rec.next = next; rec.item = item;
        }
        rec.item[rec.filed] = i;
        rec.next[rec.filed] = rec.head[cj * CELLS + ci];
        rec.head[cj * CELLS + ci] = rec.filed++;
      }
    }
  }
  /** Makes building i a model of `kind`, when stretching it `long` and `deep` times fits. */
  function model(i, kind, long, deep, sink, turned = 0) {
    rec.kind[i] = kind; rec.long[i] = long; rec.deep[i] = deep; rec.sink[i] = sink;
    if (turned) rec.yaw[i] = rec.byaw[i] + Math.PI / 2;
    const solid = SPEC[kind].solid;
    if (!solid) return;
    // a lot's middle is behind its house
    const back = solid[2] * deep, yaw = rec.yaw[i];
    rec.x_[i] = rec.bx[i] - back * Math.sin(yaw);
    rec.z_[i] = rec.bz[i] - back * Math.cos(yaw);
  }
  const fits = (v, least = FIT_LEAST, most = FIT_MOST) => v >= least && v <= most;
  /** Tries a kind with a set size on the outline, as it lies or turned a quarter. */
  function fitted(i, kind, sink = 0, least = FIT_LEAST, most = FIT_MOST) {
    const spec = SPEC[kind], w = rec.w[i], d = rec.d[i];
    const hx = spec.solid ? spec.solid[0] : spec.halfX, hz = spec.solid ? spec.solid[1] : spec.halfZ;
    if (fits(w / 2 / hx, least, most) && fits(d / 2 / hz, least, most)) { model(i, kind, w / 2 / hx, d / 2 / hz, sink); return true; }
    if (fits(d / 2 / hx, least, most) && fits(w / 2 / hz, least, most)) { model(i, kind, d / 2 / hx, w / 2 / hz, sink, 1); return true; }
    return false;
  }
  const part = {};
  /** A piece of outline o as an outline of its own: its middle at (lx, lz) of o's, turned `quarters` quarters more than o, `wide` along its own front. */
  function pieceOf(o, lx, lz, quarters, wide, deep) {
    const cos = Math.cos(o.turn), sin = Math.sin(o.turn);
    part.x = o.x + lx * cos + lz * sin; part.z = o.z - lx * sin + lz * cos;
    part.turn = o.turn + quarters * Math.PI / 2; part.wide = wide; part.deep = deep;
    return part;
  }
  /**
   * The outline as one building of a kind with a set size or as several end to end, each stretched no further than
   * looks right: true when that goes (whether or not the ground then lets it stand).
   */
  function chained(o, kind, look, storeyM, share) {
    const spec = SPEC[kind];
    for (let turned = 0; turned < 2; turned++) {
      const along = turned ? o.deep : o.wide, across = turned ? o.wide : o.deep, n = Math.max(1, Math.round(along / 2 / spec.halfX));
      const long = along / n / 2 / spec.halfX, deep = across / 2 / spec.halfZ;
      if (!fits(long) || !fits(deep)) continue;
      for (let k = 0; k < n; k++) {
        const at = (k + 0.5) / n * along - along / 2;
        const piece = pieceOf(o, turned ? 0 : at, turned ? at : 0, turned, along / n, across);
        const i = body(piece, look, 1, share, storeyM);
        if (i >= 0) model(i, kind, long, deep, 0);
      }
      return true;
    }
    return false;
  }
  /** One row of a kit's bays on an outline, along its front or, where only that goes, along its side. */
  function rowOn(o, kind, floors, look, share) {
    const kit = KIT[kind], spec = SPEC[kind];
    for (let turned = 0; turned < 2; turned++) {
      const along = turned ? o.deep : o.wide, across = turned ? o.wide : o.deep, deep = across / 2 / spec.halfZ;
      if (along < kit.shortM || !fits(deep, kit.least, kit.most)) continue;
      const n = Math.ceil(along / kit.longM);
      for (let k = 0; k < n; k++) {
        const at = (k + 0.5) / n * along - along / 2;
        const i = body(pieceOf(o, turned ? 0 : at, turned ? at : 0, turned, along / n, across), look, floors, share);
        if (i >= 0) model(i, kind, along / n / 2 / spec.halfX, deep, spec.storeys - floors);
      }
      return true;
    }
    return false;
  }
  const whole = {};
  /** The outline built of a kit: one row; two back to back; or rows round a yard. False for one too small or too thin. */
  function kitted(o, kind, floors, look, share) {
    const deepest = 2 * SPEC[kind].halfZ * KIT[kind].most;
    floors = Math.min(floors, KIT[kind].floors);
    if (rowOn(o, kind, floors, look, share)) return true;
    if (Math.min(o.wide, o.deep) <= deepest) return false;
    Object.assign(whole, o);
    const { wide, deep } = whole;
    if (Math.min(wide, deep) <= 2 * deepest) {
      // two rows, each half as deep, their fronts looking away from each other
      const lengthways = wide >= deep, half = Math.min(wide, deep) / 2;
      for (const side of [-1, 1]) {
        Object.assign(wing, pieceOf(whole, lengthways ? 0 : side * half / 2, lengthways ? side * half / 2 : 0, lengthways ? 1 + side : -side, Math.max(wide, deep), half));
        rowOn(wing, kind, floors, look, share);
      }
      return true;
    }
    for (const side of [-1, 1]) {
      Object.assign(wing, pieceOf(whole, 0, side * (deep - WING_M) / 2, 1 + side, wide, WING_M));
      rowOn(wing, kind, floors, look, share);
      Object.assign(wing, pieceOf(whole, side * (wide - WING_M) / 2, 0, -side, deep - 2 * WING_M, WING_M));
      rowOn(wing, kind, floors, look, share);
    }
    return true;
  }
  const wing = {};

  // ---- the rule: what an outline is

  const HOUSE_KINDS = [KIND.gable, KIND.hip, KIND.wing, KIND.cottage];
  const pitch = (w, d, share) => Math.min(Math.min(w, d) / 2 * share, 6);
  function house(o, h, levels) {
    const floors = levels >= 2 ? 2 : 1;
    const i = put(o.x, o.z, o.turn, o.wide, o.deep, LOOK.house, floors, floors * LOOK_STOREY_M[LOOK.house] + 0.3, pitch(o.wide, o.deep, 0.62));
    if (i < 0) return;
    const first = Math.floor(h * 4);
    for (let k = 0; k < 4; k++) {
      const kind = HOUSE_KINDS[(first + k) % 4];
      // (the mansard is the one with rooms under its roof: where the map says one storey it is not it)
      if (kind === KIND.cottage ? levels === 1 || (levels === 0 && h > 0.18) : levels >= 2) continue;
      if (fitted(i, kind, 0, HOUSE_LEAST, HOUSE_MOST)) return;
    }
    if (Math.max(o.wide, o.deep) < 15 || o === wing) return;
    // too long for one: two under one roof line, end to end
    rec.n = i;
    Object.assign(whole, o);
    const lengthways = whole.wide >= whole.deep, half = Math.max(whole.wide, whole.deep) / 2;
    for (const side of [-1, 1]) {
      const at = side * half / 2;
      Object.assign(wing, pieceOf(whole, lengthways ? at : 0, lengthways ? 0 : at, 0, lengthways ? half : whole.wide, lengthways ? whole.deep : half));
      house(wing, h, levels);
    }
  }
  /** A body of `floors` storeys, its roof flat (share 0) or pitched. */
  const body = (o, look, floors, share, extraM = 0.4) => put(o.x, o.z, o.turn, o.wide, o.deep, look, floors, floors * LOOK_STOREY_M[look] + extraM, share ? pitch(o.wide, o.deep, share) : 0);
  function flats(o, h) {
    const long = Math.max(o.wide, o.deep), deep = Math.min(o.wide, o.deep), square = long / deep < 1.5;
    const floors = Math.min(MOST_FLOORS, o.levels) || (square && deep > 15 ? 9 + Math.floor(h * 4) * 2 : long > 62 && deep > 11.5 && h < 0.5 ? 9 : 5);
    if (square && floors >= 9 && deep > 14 && long < 36) {
      const i = body(o, LOOK.flats, floors, 0, 0.8), spec = SPEC[KIND.tower];
      if (i >= 0) model(i, KIND.tower, o.wide / 2 / spec.halfX, o.deep / 2 / spec.halfZ, spec.storeys - floors);
      return;
    }
    if (floors >= 5 && floors <= 7 && h < 0.5 && deep > 11 && long < 28) {
      const i = body(o, LOOK.flats, floors, 0, 0.8);
      if (i < 0 || fitted(i, KIND.newbuild, 0)) return;
      rec.n--;
    }
    if (kitted(o, floors > 5 ? KIND.slab : KIND.khrush, floors, LOOK.flats, 0)) return;
    if (floors <= KIT[KIND.oldRow].floors && kitted(o, KIND.oldRow, floors, LOOK.old, 0.42)) return;
    body(o, LOOK.flats, floors, 0, 0.8);
  }
  function oldHouse(o, h) {
    const small = o.wide * o.deep < 110;
    const floors = Math.min(MOST_FLOORS, o.levels) || (small ? (h < 0.6 ? 1 : 2) : h < 0.18 ? 1 : h < 0.62 ? 2 : h < 0.93 ? 3 : 4);
    if (floors > KIT[KIND.oldRow].floors) flats(o, h);
    else if (!kitted(o, KIND.oldRow, floors, LOOK.old, 0.42)) body(o, small ? LOOK.shed : LOOK.old, floors, 0.42);
  }
  function works(o, h) {
    const floors = Math.max(1, Math.min(4, o.levels || 1)), narrow = Math.min(o.wide, o.deep);
    if (floors === 1) {
      if (chained(o, KIND.works, LOOK.works, 0.4, 0.12) || chained(o, KIND.warehouse, LOOK.works, 0.4, 0.36)) return;
      if (h < 0.12 && chained(o, KIND.boiler, LOOK.works, 0.4, 0.36)) return;
      if (h > 0.5 && narrow < 15 && chained(o, KIND.garages, LOOK.garage, 0.4, 0)) return;
    } else if (kitted(o, KIND.oldRow, floors, LOOK.old, 0.42)) return;
    body(o, LOOK.works, floors, narrow < 20 ? 0.36 : 0.12, floors === 1 ? h * 2 : 0);
  }
  function hall(o, floors, kinds, share = Math.min(o.wide, o.deep) < 18 ? 0.34 : 0) {
    floors = Math.min(MOST_FLOORS, o.levels) || floors;
    for (const kind of kinds) if (Math.abs(SPEC[kind].storeys - floors) <= 1 && chained(o, kind, LOOK.hall, floors * LOOK_STOREY_M[LOOK.hall] - LOOK_STOREY_M[LOOK.hall], share)) return;
    if (floors > KIT[KIND.oldRow].floors ? kitted(o, KIND.slab, floors, LOOK.flats, 0) : kitted(o, KIND.oldRow, floors, LOOK.old, 0.42)) return;
    body(o, LOOK.hall, floors, share);
  }

  function stand(o, old) {
    const area = o.wide * o.deep, narrow = Math.min(o.wide, o.deep), long = Math.max(o.wide, o.deep), h = cellHash(Math.round(o.x), Math.round(o.z), SALT);
    if (area < SHED_M2 || narrow < SHED_SIDE_M) { body(o, o.cls === CLASS.garage && long > 12 ? LOOK.garage : LOOK.shed, 1, o.cls === CLASS.garage ? 0 : 0.4, 0.1 + h * 0.5); return; }
    switch (o.cls) {
      case CLASS.garage:
        if (!chained(o, KIND.garages, LOOK.garage, 0.2, 0)) body(o, area < 60 ? LOOK.shed : LOOK.garage, 1, 0);
        return;
      case CLASS.school: hall(o, 3, old ? [] : [KIND.school]); return;
      case CLASS.hospital: hall(o, 3, old ? [] : [KIND.school]); return;
      case CLASS.public: hall(o, 2, old ? [] : [KIND.culture, KIND.school]); return;
      case CLASS.retail: case CLASS.station:
        if (o.levels > 1 || old) hall(o, 2, []);
        else if (!chained(o, KIND.shop, LOOK.shop, 0.4, 0) && !chained(o, KIND.market, LOOK.shop, 0.4, 0)) hall(o, 1, []);
        return;
      case CLASS.church: {
        const i = body(o, LOOK.hall, 1, 0.8, 1.5);
        if (i >= 0) fitted(i, KIND.church);
        return;
      }
      case CLASS.industrial: works(o, h); return;
      case CLASS.apartments:
        if ((old && o.levels < 5 && long < 40) || (o.levels > 0 && o.levels < 4)) oldHouse(o, h); else flats(o, h);
        return;
      default:
    }
    if (o.levels >= 4) { if (old && o.levels === 4) oldHouse(o, h); else flats(o, h); return; }
    if (old && area > 60) { oldHouse(o, h); return; }
    if (area <= HOUSE_M2 && long <= HOUSE_LONG_M) { house(o, h, o.levels); return; }
    // untagged and too big for a house: a long narrow one with a town round it is flats, else a farm's or a works' hall
    if (narrow >= 11 && narrow <= 15.5 && long >= 44 && land.built(o.x, o.z) > 0.9 && map.coverAt(2, o.x, o.z) > 0.55) flats(o, h);
    else works(o, h);
  }

  // ---- landmarks: the map's own marks, and places.js LANDMARKS

  const MARK_KIND = { waterTower: KIND.waterTower, elevator: KIND.elevator };
  const sites = new Map();              // tile -> [{ kind, x, z, yaw, w, d }]
  const tileKey = (col, row) => (row + 4096) * 8192 + col + 4096;
  /** Without a heading, stand on the biggest nearby outline and take its turn. */
  function site(kind, x, z, headingDeg) {
    const fixed = headingDeg !== undefined;
    let yaw = 0, best = 0, bx = x, bz = z;
    if (fixed) yaw = -headingDeg * Math.PI / 180;
    else for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const slot = data.slotAt(Math.floor(x / tileM) + i, Math.floor(z / tileM) + j);
      if (slot < 0) continue;
      for (let k = 0, n = data.buildingsOf(slot); k < n; k++) {
        data.building(slot, k, one);
        const d = Math.hypot(one.x - x, one.z - z), area = one.wide * one.deep / (1 + d / 20);
        if (d < MARK_FIND_M && area > best) { best = area; yaw = one.turn; bx = one.x; bz = one.z; }
      }
    }
    if (kind !== KIND.mast && kind !== KIND.kharkivTower && kind !== KIND.waterTower && best > 0) { x = bx; z = bz; }
    const spec = SPEC[kind];
    // (its own ground is kept free of other buildings wherever it reaches)
    const entry = { kind, x, z, yaw, r: Math.hypot(spec.halfX, spec.halfZ), hx: spec.halfX, hz: spec.halfZ, fixed };
    // A neighbouring outline can reach back across the tile edge.
    const reach = Math.max(MARK_FIND_M, entry.r + (fixed ? OUTLINE_REACH_M : 0));
    for (let row = Math.floor((z - reach) / tileM); row <= Math.floor((z + reach) / tileM); row++) {
      for (let col = Math.floor((x - reach) / tileM); col <= Math.floor((x + reach) / tileM); col++) {
        const key = tileKey(col, row);
        if (!sites.has(key)) sites.set(key, []);
        sites.get(key).push(entry);
      }
    }
  }
  for (const mark of landmarks) site(KIND[mark.kind], mark.x, mark.z, mark.headingDeg);
  for (const mark of data.marks) if (MARK_KIND[mark.kind] !== undefined) site(MARK_KIND[mark.kind], mark.x, mark.z);
  /** True when an outline reaches into a landmark's own ground. */
  function onLandmark(list, x, z, w, d, yaw) {
    for (let k = 0; k < list.length; k++) {
      const m = list[k], dx = x - m.x, dz = z - m.z, cos = Math.cos(m.yaw), sin = Math.sin(m.yaw);
      const u = Math.abs(dx * cos - dz * sin), v = Math.abs(dx * sin + dz * cos);
      if (!m.fixed) {
        const r = Math.min(w, d) / 2;
        if (u < m.hx + r && v < m.hz + r) return true;
        continue;
      }
      // Both rectangles' axes must overlap.
      const c = Math.abs(Math.cos(yaw - m.yaw)), s = Math.abs(Math.sin(yaw - m.yaw));
      if (u >= m.hx + (w * c + d * s) / 2 || v >= m.hz + (w * s + d * c) / 2) continue;
      if (Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) < w / 2 + m.hx * c + m.hz * s
        && Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) < d / 2 + m.hx * s + m.hz * c) return true;
    }
    return false;
  }

  // ---- a tile

  const NONE = [];
  let here = NONE;
  function addLot(x, z, turn, wide, deep, cls) {
    if (here.length && onLandmark(here, x, z, wide, deep, turn)) return;
    one.x = x; one.z = z; one.turn = turn; one.wide = wide; one.deep = deep; one.cls = cls; one.levels = 0; one.row = one.joined = false;
    const first = rec.n;
    stand(one, false);
    for (let i = first; i < rec.n; i++) rec.ruled[i] = 1;
  }
  // The broken block keeps its standing floors. Other burnt houses stand half as high.
  function ruin(col, row) {
    for (const t of RUINED_TOWNS) {
      if (Math.hypot((col + 0.5) * tileM - t.x, (row + 0.5) * tileM - t.z) > t.r + tileM) continue;
      if (!rec.burnt) rec.burnt = new Uint8Array(rec.n);
      for (let i = 0; i < rec.n; i++) {
        const x = rec.x_[i], z = rec.z_[i], d = Math.hypot(x - t.x, z - t.z);
        if (d >= t.r || cellHash(Math.round(x), Math.round(z), SALT + 2) >= t.share * Math.min(1, 5 * (1 - d / t.r))) continue;
        rec.burnt[i] = 1;
        const w = rec.w[i], depth = rec.d[i];
        if (rec.kind[i] === KIND.khrush && rec.floors[i] === 5 && w >= 45 && w <= 90 && depth >= 9 && depth <= 18) {
          model(i, KIND.ruinedFlats, w / 66, Math.min(KIT[KIND.khrush].most, depth / 13), 0);
        }
      }
    }
  }
  const taken = new Set();
  function fill(col, row) {
    rec.n = 0; rec.filed = 0; rec.col = col; rec.row = row;
    if (RUINED_TOWNS.length) rec.burnt = null;
    rec.head.fill(-1);
    here = sites.get(tileKey(col, row)) || NONE;
    for (let k = 0; k < here.length; k++) {
      const m = here[k], spec = SPEC[m.kind];
      if (Math.floor(m.x / tileM) !== col || Math.floor(m.z / tileM) !== row) continue;
      const i = put(m.x, m.z, m.yaw, spec.halfX * 2, spec.halfZ * 2, LOOK.hall, spec.storeys, spec.storeys * spec.storeyM, 0, m.fixed);
      if (i >= 0) model(i, m.kind, 1, 1, 0);
    }
    const slot = data.slotAt(col, row);
    if (slot >= 0) {
      const mx = (col + 0.5) * tileM, mz = (row + 0.5) * tileM;
      let oldNear = null;
      for (const town of OLD_TOWNS) if (Math.hypot(town.x - mx, town.z - mz) < town.r + tileM) oldNear = town;
      for (let k = 0, n = data.buildingsOf(slot); k < n; k++) {
        data.building(slot, k, one);
        if (here.length && onLandmark(here, one.x, one.z, one.wide, one.deep, one.turn)) continue;
        stand(one, oldNear !== null && Math.hypot(oldNear.x - one.x, oldNear.z - one.z) < oldNear.r);
      }
      lots.lotsIn(col, row, addLot);
    }
    // (a building is known by its middle to a metre, model/world.js lotKey: of two drawn on top of each other one stays)
    taken.clear();
    for (let i = 0; i < rec.n; i++) {
      const key = Math.round(rec.x_[i]) * 1048576 + Math.round(rec.z_[i]);
      if (!taken.has(key)) { taken.add(key); continue; }
      rec.n--;
      if (i < rec.n) for (const name of COLUMNS) rec[name][i] = rec[name][rec.n];
      i--;
    }
    if (RUINED_TOWNS.length) ruin(col, row);
    for (let i = 0; i < rec.n; i++) file(i);
  }
  /** The record of tile (col, row), kept until KEPT others have been asked for. */
  function tileAt(col, row) {
    const key = tileKey(col, row);
    let known = tiles.get(key);
    if (known === undefined) {
      if (records.length < KEPT) { rec = makeRecord(1024); records.push(rec); } else {
        rec = records[0];
        for (const other of records) if (other.used < rec.used) rec = other;
        tiles.delete(rec.key);
      }
      rec.key = key;
      fill(col, row);
      known = rec;
      tiles.set(key, known);
    }
    known.used = ++asked;
    return known;
  }
  /** Forgets every tile: what `land` answers has changed. */
  function reset() {
    tiles.clear();
    for (const r of records) { r.key = -1; r.used = 0; }
  }

  function eachIn(x0, z0, x1, z1, visit) {
    // (a house's lot may have its middle over the line from the house: the tiles beside are asked where the box is at their edge)
    const over = 24;
    for (let row = Math.floor((z0 - over) / tileM); row <= Math.floor((z1 + over - 1e-6) / tileM); row++) {
      for (let col = Math.floor((x0 - over) / tileM); col <= Math.floor((x1 + over - 1e-6) / tileM); col++) visit(tileAt(col, row));
    }
  }
  function buildingsIn(x0, z0, x1, z1, visit) {
    eachIn(x0, z0, x1, z1, r => {
      for (let i = 0; i < r.n; i++) {
        const x = r.x_[i], z = r.z_[i];
        if (x >= x0 && x < x1 && z >= z0 && z < z1) visit(r, i);
      }
    });
  }
  /** all: every building, not only what is high or big enough to be seen from far */
  function skylineIn(x0, z0, x1, z1, visit, all = false) {
    eachIn(x0, z0, x1, z1, r => {
      for (let i = 0; i < r.n; i++) {
        const kind = r.kind[i], spec = kind === BODY ? null : SPEC[kind];
        const tall = r.eave[i] >= TALL_M || r.w[i] * r.d[i] >= WIDE_M2 || (spec && spec.far && !spec.lot);
        if (!tall && !all) continue;
        if (r.x_[i] < x0 || r.x_[i] >= x1 || r.z_[i] < z0 || r.z_[i] >= z1) continue;
        if (!spec || !spec.far) { visit(r, i, r.bx[i], r.bz[i], r.byaw[i], r.w[i] / 2, r.d[i] / 2, r.eave[i], 0); continue; }
        const yaw = r.yaw[i], cos = Math.cos(yaw), sin = Math.sin(yaw);
        for (let b = 0; b < spec.far.length; b++) {
          const box = spec.far[b], lx = box[0] * r.long[i], lz = box[1] * r.deep[i];
          visit(r, i, r.x_[i] + lx * cos + lz * sin, r.z_[i] - lx * sin + lz * cos, yaw, box[2] * (b === 0 ? r.long[i] : 1), box[3] * (b === 0 ? r.deep[i] : 1),
            box[4] - (box[5] ? r.sink[i] * spec.storeyM : 0), b);
        }
      }
    });
  }

  function onBuilding(r, x, z, marginM) {
    const lx = x - r.col * tileM, lz = z - r.row * tileM, m = marginM;
    const cell = v => Math.max(0, Math.min(CELLS - 1, Math.floor(v / CELL_M)));
    for (let cj = cell(lz - m); cj <= cell(lz + m); cj++) {
      for (let ci = cell(lx - m); ci <= cell(lx + m); ci++) {
        for (let k = r.head[cj * CELLS + ci]; k >= 0; k = r.next[k]) {
          const i = r.item[k], dx = x - r.bx[i], dz = z - r.bz[i], cos = Math.cos(r.byaw[i]), sin = Math.sin(r.byaw[i]);
          if (Math.abs(dx * cos - dz * sin) < r.w[i] / 2 + m && Math.abs(dx * sin + dz * cos) < r.d[i] / 2 + m) return true;
        }
      }
    }
    return false;
  }
  function occupied(x, z, marginM, roadwayM = 0) {
    if (roadwayM > 0 && !streets.clear(x, z, 0)) return true;
    const nearby = sites.get(tileKey(Math.floor(x / tileM), Math.floor(z / tileM)));
    if (nearby) for (const m of nearby) {
      if (!m.fixed) continue;
      const dx = x - m.x, dz = z - m.z, cos = Math.cos(m.yaw), sin = Math.sin(m.yaw);
      if (Math.abs(dx * cos - dz * sin) < m.hx + marginM && Math.abs(dx * sin + dz * cos) < m.hz + marginM) return true;
    }
    const reach = NEXT_TILE_M;
    for (let row = Math.floor((z - reach) / tileM); row <= Math.floor((z + reach) / tileM); row++) {
      for (let col = Math.floor((x - reach) / tileM); col <= Math.floor((x + reach) / tileM); col++) {
        if (onBuilding(tileAt(col, row), x, z, marginM)) return true;
      }
    }
    return false;
  }
  return { buildingsIn, skylineIn, occupied, reset, tileAt, tileM, own: (r, i) => ownNumber(r.x_[i], r.z_[i]) };
}
