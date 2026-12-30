// Every form a town building is drawn in, as a list of shapes: which parts-list module builds it (model/buildings/:
// the owner's models), with which options, how it stands in the game's frame, and what may differ from one building
// to the next (washes, balcony paints). From the same parts come the picture (engine/scenery-parts.js), the solids
// the simulation flies among (hullOfShape) and the boxes of the skyline (farOf), so the three cannot drift apart.
// A kind of building (model/town.js KIND, here by its name) can be several shapes: house kinds hold several
// models, one picked by the building's own number. A kind that is built bay by bay (KITS: the blocks of flats, the
// old town's rows) is not one shape at all: its model is built once and cut into strips, one bay wide and as high
// as the building (or, the point tower, one storey high and as wide as the building), and a building of any
// length and any number of storeys is so many of those strips side by side (standOf). The strips are shapes like
// the others, made the first time a building needs them. Pure.
import { current } from './region.js';
import { partsOf, boundsOf, cornersOfPart, cutParts, OPEN } from './parts.js';
import { hullOfParts, farBoxesOfParts, skirtsOf, fuseSolids } from './parts-hull.js';
import * as villageHomes from './buildings/village-homes.js';
import * as townHomes from './buildings/town-homes.js';
import * as panelBlock from './buildings/panel-block.js';
import { build as pointTower } from './buildings/point-tower.js';
import { build as school } from './buildings/school.js';
import { build as shop } from './buildings/shop.js';
import { build as market } from './buildings/market.js';
import { build as garages } from './buildings/garages.js';
import { build as church } from './buildings/church.js';
import { build as culture } from './buildings/culture.js';
import { build as factory } from './buildings/factory.js';
import { build as warehouse } from './buildings/warehouse.js';
import { build as boiler } from './buildings/boiler.js';
import { build as elevator } from './buildings/elevator.js';
import { build as waterTower } from './buildings/water-tower.js';
import { build as cathedral } from './buildings/cathedral.js';
import { build as theatre } from './buildings/theatre.js';
import { build as station } from './buildings/station.js';
import { build as derzhprom } from './buildings/derzhprom.js';
import { build as kharkivCathedral } from './buildings/kharkiv-cathedral.js';
import { build as kharkivOpera } from './buildings/kharkiv-opera.js';
import { build as kharkivStation } from './buildings/kharkiv-station.js';
import { build as kharkivTower } from './buildings/kharkiv-tower.js';
import { build as mineHeadframe } from './buildings/mine-headframe.js';
import { build as ruinedFlats } from './buildings/ruined-flats.js';
import { build as tvTower } from './buildings/tv-tower.js';

export const HOUSE_BACK_M = -13;      // a lot's house: its middle from the lot's, toward the street
/** A building's own number is one of this many whole numbers (the picture carries it to the shader: engine/scenery-facade.js). */
export const OWN_NUMBERS = 1024;
export const WASHES = 4;              // a shape has this many washes for each of its walls, roof and trim (the first: as made)
export const PAINTS = 5;              // and this many paints for its balcony fronts
const HOUSE_LIGHTS = 1.7, FLATS_LIGHTS = 1.0, HALL_LIGHTS = 0.6;     // lit windows by night, against the usual share
const TOWER_BAYS = 5, TOWER_BAY_M = 3.8, TOWER_STOREY_M = 2.875, TOWER_STOREYS = 16;
const OLD_STOREYS = 4;

/** A building's own number, 0..OWN_NUMBERS-1, from where it stands: its near shape and its far box get the same one. */
export function ownNumber(x, z) {
  const s = x * 0.0731 + z * 0.1173;
  return Math.floor((s - Math.floor(s)) * OWN_NUMBERS);
}
/** A whole number 0..n-1 from a building's own number, with nothing regular in it along a street. salt: a different one for each use. */
const pickOf = (own, n, salt) => (Math.imul(own + 1 + salt * 7919, 2654435761) >>> 12) % n;

/**
 * The shapes. Each: { kind, name, build, options, at: [x, z] where its middle stands in the building's frame,
 * rooms: where its windows are (model/parts.js roomOf), washes: the colours that are its wall, roof and trim,
 * washTo: for each of those the colours the game may make them (the first is the model's own), paints / paintTo:
 * the same for parts painted room by room, lights: its lit windows by night against the usual share, mirrors: it
 * may be built as its own mirror image }.
 */
export const SHAPES = [];
const index = new Map();              // 'kind/variant' -> its place in SHAPES
function shape(key, entry) {
  index.set(key, SHAPES.length);
  SHAPES.push({ at: [0, 0], washes: [], washTo: [], paints: [], paintTo: [], lights: HALL_LIGHTS, mirrors: false, options: {}, rooms: null, list: null, strip: false, look: SHAPES.length, ...entry, name: key });
  return SHAPES.length - 1;
}

// ---- the houses of the villages and suburbs: seven models over four kinds
const HOUSE_WASH = {
  khata: [[0xfff6de, 0xf4ecd8, 0xe9f0f2, 0xfbeecb], [0xc28a44, 0xb08a52, 0xc79a55, 0xa9813f], [0x2176a3, 0x2f8f6a, 0xa3442c, 0x2176a3]],
  timber: [[0x629797, 0x6f9a6b, 0xb8a064, 0x7f95b4], [0x687989, 0x7d5a4a, 0x5d6f62, 0x687989], []],
  log: [[0x915131, 0x7d4a33, 0xa2623a, 0x85593d], [0x644033, 0x5a4a40, 0x6e4a35, 0x644033], [0xe5a15c, 0xf0e6c8, 0x6fa39a, 0xe5a15c]],
  brick: [[0xe2b481, 0xd9a47a, 0xe9c79c, 0xc9916d], [0x38645b, 0x7a4636, 0x4a5560, 0x38645b], []],
  gallery: [[0xfff0d3, 0xf3e3c2, 0xe6eef0, 0xf7e2b8], [0xb45436, 0x9a4a34, 0x6b5a4e, 0xb45436], [0x438591, 0x3f8a5c, 0xa2543a, 0x438591]],
  polissia: [[0x578271, 0x6f8f9d, 0x9d8a5e, 0x8a6a55], [0x6d8286, 0x7a5648, 0x566a5a, 0x6d8286], []],
  mansard: [[0xc2744b, 0xb0623f, 0xcf8a5e, 0xa96a50], [0x703c36, 0x4d4a4c, 0x5a3a30, 0x703c36], []],
};
const HOUSES = { gable: ['timber', 'log', 'polissia'], hip: ['khata', 'brick'], wing: ['gallery'], cottage: ['mansard'] };
for (const kind of Object.keys(HOUSES)) {
  HOUSES[kind].forEach((type, k) => {
    const module = villageHomes.VILLAGE_HOMES.includes(type) ? villageHomes : townHomes;
    shape(`${kind}/${k}`, { kind, build: module.build, options: { type }, at: [0, HOUSE_BACK_M], washes: module.washesOf(type), washTo: HOUSE_WASH[type], lights: HOUSE_LIGHTS, mirrors: true });
  });
}

// ---- what is built bay by bay
//
// A kit: the module and the options that build its model for a number of storeys (`build`, `options(floors)`);
// across: 0 if the model is cut into bays side by side, 1 if into storeys one on another; cuts: how many strips that
// model is cut into and how wide (high) one is; strips: the ones that are used, by name, each the number of its
// strip in the model (counted from -x, or from the ground); plan(n): the names of the strips of a building n
// strips long, in order; storeys, bays: what it is made with; least, most: the fewest and the most storeys and
// bays it is built with; usual: the storeys the towns
// build it with (its strips are made ready for those: usualShapes); rooms: where its windows are; endBays,
// blankEnds, tarRoof: what its far box is told
// (engine/scenery-facade.js farGrid); and what may differ from one building to the next, as for a shape.
const KHRUSH_WASH = [[0xd6ccba, 0xd9d2c6, 0xddc9a8, 0xcfd3c4], [], []];
const SLAB_WASH = [[0xd2cbb7, 0xd9d4cc, 0xdccfb4, 0xc9cfc9], [], [0x457983, 0x8a5a44, 0x5f7f59, 0x4a5f8a]];
const OLD_WASH = [[0xe4a469, 0xead7a8, 0xcdd6c4, 0xe6b9a6], [0x48736f, 0x6b4a3e, 0x4f565c, 0x7a3f33], []];
const PANEL = townHomes.roomsOf('panel'), PANEL_SECTION = 9;
const OLD = townHomes.roomsOf('townhouse'), OLD_BAYS = townHomes.TOWNHOUSE_BAYS;

/** n bays as whole staircases of `pattern`, the first and last bays `ends`; too many or too few by a bay or two: `spare` bays more, or the ones named in `drop` fewer. */
function sections(n, pattern, ends, spare, drop) {
  const count = Math.max(1, Math.round(n / pattern.length));
  const out = [];
  for (let k = 0; k < count; k++) out.push(...pattern);
  for (let k = 0; out.length < n; k++) out.splice(k % 2 ? out.length - 1 : 1, 0, spare);
  for (let k = 0; out.length > n && k < drop.length; k++) {
    // (from the last staircase and the first in turn, so the building stays even)
    for (let from = 0; out.length > n && from < 2; from++) {
      const at = from ? out.indexOf(drop[k], 1) : out.lastIndexOf(drop[k], out.length - 2);
      if (at > 0 && at < out.length - 1) out.splice(at, 1);
    }
  }
  while (out.length > n && out.length > 2) out.splice(out.length >> 1, 1);
  out[0] = ends[0];
  out[out.length - 1] = ends[1];
  return out;
}
export const KITS = {
  // the five-storey block: a staircase is flat, balcony, stairs, balcony, flat
  khrush: {
    across: 0, build: panelBlock.build, options: floors => ({ sections: 3, floors }), cuts: 15, stripM: panelBlock.BAY_M,
    strips: { left: 0, right: 14, flat: 5, flat2: 9, balcony: 6, balcony2: 8, stairs: 7 },
    plan: n => sections(n, ['flat', 'balcony', 'stairs', 'balcony2', 'flat2'], ['left', 'right'], 'flat', ['flat2', 'flat', 'balcony2', 'balcony']),
    storeys: panelBlock.STOREYS, bays: 18, usual: [4, 5], least: [2, 3], most: [9, 48],
    rooms: { halfZ: panelBlock.HALF_Z, bayM: panelBlock.BAY_M, storeyM: panelBlock.STOREY_M, plinthM: panelBlock.PLINTH_M }, endBays: 3, blankEnds: true, tarRoof: false,
    washes: panelBlock.WASHES, washTo: KHRUSH_WASH, paints: panelBlock.BALCONY_PAINTS, paintTo: panelBlock.BALCONY_PAINTS, lights: FLATS_LIGHTS,
  },
  // the nine-storey block: an entrance is nine bays, windows and balconies in turn, the door under the middle one
  slab: {
    across: 0, build: townHomes.build, options: floors => ({ type: 'panel', sections: 2, floors }), cuts: 2 * PANEL_SECTION, stripM: PANEL.bayM,
    strips: { left: 0, right: 17, window: 2, window2: 6, vent: 1, balcony: 3, balcony2: 5, door: 4 },
    plan: n => sections(n, ['window', 'vent', 'window2', 'balcony', 'door', 'balcony2', 'window', 'vent', 'window2'], ['left', 'right'], 'window', ['window', 'window2', 'vent', 'balcony2', 'balcony']),
    storeys: 9, bays: 21, usual: [9], least: [3, 5], most: [16, 54],
    rooms: { ...PANEL, endBayM: 2 * PANEL.halfZ }, endBays: 1, blankEnds: false, tarRoof: true,
    washes: townHomes.washesOf('panel'), washTo: SLAB_WASH, paints: townHomes.BALCONY_PAINTS, paintTo: [...townHomes.BALCONY_PAINTS, 0xb9b3a3], lights: FLATS_LIGHTS,
  },
  // the point tower, storey on storey: the ground floor with its door, four storeys whose balconies differ, the top one under the roof
  tower: {
    across: 1, build: pointTower, options: (floors, bays) => ({ floors: 6, bays }), cuts: 6, stripM: TOWER_STOREY_M, cutFrom: 0.66,
    strips: { ground: 0, storey: 1, storey2: 2, storey3: 3, storey4: 4, top: 5 },
    plan: n => Array.from({ length: n }, (unused, k) => (k === 0 ? 'ground' : k === n - 1 ? 'top' : ['storey', 'storey2', 'storey3', 'storey4'][(k - 1) % 4])),
    storeys: TOWER_STOREYS, bays: TOWER_BAYS, usual: [TOWER_STOREYS], least: [3, 3], most: [30, 8],
    rooms: { bayM: TOWER_BAY_M, storeyM: TOWER_STOREY_M, plinthM: 0 }, endBays: TOWER_BAYS, blankEnds: false, tarRoof: true,
    washes: [], washTo: [], paints: [], paintTo: [], lights: FLATS_LIGHTS,
  },
  // the old town's house in a street's row: windows and balconies in turn, the door in the middle, blank party walls at its ends
  oldRow: {
    across: 0, build: townHomes.build, options: floors => ({ type: 'townhouse', floors, halfX: OLD_BAYS * OLD.bayM / 2, bays: OLD_BAYS, blankLeft: true, blankRight: true }), cuts: OLD_BAYS, stripM: OLD.bayM,
    strips: { left: 0, right: 6, balcony: 1, window: 2, door: 3 },
    plan: n => Array.from({ length: n }, (unused, k) => (k === 0 ? 'left' : k === n - 1 ? 'right' : k === n >> 1 ? 'door' : ((n >> 1) - k) % 2 ? 'window' : 'balcony')),
    storeys: OLD_STOREYS, bays: OLD_BAYS, usual: [1, 2, 3, 4], least: [1, 3], most: [6, 24],
    rooms: OLD, endBays: 3, blankEnds: true, tarRoof: false,
    washes: townHomes.washesOf('townhouse'), washTo: OLD_WASH, paints: [], paintTo: [], lights: FLATS_LIGHTS,
  },
};
/** True for a kind (by its name) that is built bay by bay. */
export const isKit = kind => Boolean(KITS[kind]);

// the old town's corner house: the same design turned through the corner, a shape for each number of storeys. Its
// walls stand back from the two streets as a row's do (its balconies, steps and canopies come out that far) and end
// in party walls at the edge of its ground on the other two sides.
for (let floors = OLD_STOREYS; floors >= 1; floors--) {
  const half = townHomes.CORNER_HALF_M;
  shape(`oldCorner/${floors}`, {
    kind: 'oldCorner', build: townHomes.build, options: { corner: true, floors }, at: [townHomes.TOWNHOUSE_OUT_M / 2, townHomes.TOWNHOUSE_OUT_M / 2],
    rooms: { ...OLD, halfX: half, halfZ: half, bayM: 2 * half / 7 }, washes: townHomes.washesOf('townhouse'), washTo: OLD_WASH, lights: FLATS_LIGHTS,
  });
}
shape('newbuild/0', {
  kind: 'newbuild', build: townHomes.build, options: { type: 'newbuild' }, lights: FLATS_LIGHTS, rooms: { ...townHomes.roomsOf('newbuild'), halfX: 10, endBayM: townHomes.roomsOf('newbuild').halfZ / 2 },
  washes: townHomes.washesOf('newbuild'), washTo: [[0xebe6db, 0xe6e0d0, 0xdfe5e6, 0xebe6db], [], []],
});

// ---- one of each: what a town has besides houses and flats
const ONE_OF_EACH = {
  school, shop, market, garages, church, culture, works: factory, warehouse, boiler, elevator, waterTower, cathedral, theatre, station, mast: tvTower,
  kharkivCathedral, kharkivOpera, kharkivStation,
};
for (const kind of Object.keys(ONE_OF_EACH)) shape(`${kind}/0`, { kind, build: ONE_OF_EACH[kind] });
shape('derzhprom/0', { kind: 'derzhprom', build: derzhprom, angled: true });
shape('kharkivTower/0', { kind: 'kharkivTower', build: kharkivTower, options: { broken: true } });
if (current().ruinedTowns) {
  shape('ruinedFlats/0', { kind: 'ruinedFlats', build: ruinedFlats, lights: 0, columns: { bandM: 0.6 } });
}
if (current().places.LANDMARKS.some(mark => mark.kind === 'mineHeadframe')) {
  shape('mineHeadframe/0', { kind: 'mineHeadframe', build: mineHeadframe, columns: { cellM: 1.21, bandM: 0.9 } });
}

/**
 * Which shape a building of a kind that is one shape is: its place in SHAPES. kind: its kind's name; own: its own
 * number (a house kind is several models); floors: how many storeys it has (the old town's corner house).
 */
export function shapeOf(kind, own, floors = 0) {
  if (HOUSES[kind]) return index.get(`${kind}/${pickOf(own, HOUSES[kind].length, 1)}`);
  if (kind === 'oldCorner') return index.get(`${kind}/${Math.max(1, Math.min(OLD_STOREYS, floors || OLD_STOREYS))}`);
  return index.get(`${kind}/0`);
}
/** True when the building is built as the mirror image of its shape (left and right changed over). */
export const mirrored = (shapeAt, own) => SHAPES[shapeAt].mirrors && pickOf(own, 2, 2) === 1;
/** Which of its shape's washes a building has, for the wall, the roof or the trim (group 0..2): 0..WASHES-1. */
export const washOf = (own, group) => pickOf(own, WASHES, 3 + group);

// ---- what follows from the parts

/** A shape's parts, in the model's own frame (entrance to +z), with walls carried under the ground. */
export function partsOfShape(at) {
  const entry = SHAPES[at];
  if (entry.list) return entry.list;
  const list = partsOf(entry.build, entry.options);
  return list.concat(skirtsOf(list, entry.angled));
}
export function ruleOfShape(at) {
  const entry = SHAPES[at];
  return { turned: true, at: entry.at, rooms: entry.rooms || defaultRooms(at), washes: entry.washes, paints: entry.paints, strip: entry.strip };
}
/** A solid of a parts list (its frame: the entrance to +z) in the game's frame: the entrance to -z, its middle at (x, z). */
const turned = (s, x, z) => (s[0] === 1
  ? [1, -s[1] + x, -s[2] + z, s[3], s[4], s[5], 0, '']
  : [0, -s[4] + x, s[2], -s[6] + z, -s[1] + x, s[5], -s[3] + z, '', ...s.slice(8)]);
const made = new Map();
function facts(at) {
  let known = made.get(at);
  if (known) return known;
  const entry = SHAPES[at], list = partsOfShape(at);
  const b = boundsOf(list);
  known = {
    solids: hullOfParts(list, entry.angled, entry.columns),      // in the list's own frame
    bounds: [-b[3] + entry.at[0], b[1], -b[5] + entry.at[1], -b[0] + entry.at[0], b[4], -b[2] + entry.at[1]],
    hull: null,
  };
  known.hull = known.solids.map(s => turned(s, entry.at[0], entry.at[1]));
  made.set(at, known);
  return known;
}
/** How much upright face a part has, in square metres: its walls, not its lid or its floor. */
function uprightArea(part) {
  if (part.shape === 'box') return 2 * (part.size[0] + part.size[2]) * part.size[1];
  if (part.shape === 'cyl') return 2 * Math.PI * part.radius * Math.abs(part.to[1] - part.from[1]);
  // a flat face: its area (half the cross products round it), less the share that looks up or down
  const p = part.points;
  let nx = 0, ny = 0, nz = 0;
  for (let k = 1; k + 1 < p.length; k++) {
    const ux = p[k][0] - p[0][0], uy = p[k][1] - p[0][1], uz = p[k][2] - p[0][2];
    const wx = p[k + 1][0] - p[0][0], wy = p[k + 1][1] - p[0][1], wz = p[k + 1][2] - p[0][2];
    nx += uy * wz - uz * wy; ny += uz * wx - ux * wz; nz += ux * wy - uy * wx;
  }
  return Math.hypot(nx, nz) / 2;
}
/**
 * The colour most of a shape's walls are: of its parts tagged 'body', the colour with the most upright face; the
 * colours of one wash count together and stand as the wash's first (a wall hung with panels is the panels' wash).
 * box: only the parts whose middle stands over this far box ([x, z, halfX, halfZ, top]) and higher than fromY (a
 * stack, a dome); null: all of them. 0 if there is none.
 */
function wallColour(entry, list, box, fromY) {
  const area = new Map();
  for (const part of list) {
    if (part.tag !== 'body') continue;
    if (box) {
      const corners = cornersOfPart(part);
      let x = 0, y = 0, z = 0;
      for (const p of corners) { x += p[0] / corners.length; y += p[1] / corners.length; z += p[2] / corners.length; }
      if (y < fromY || Math.abs(x - box[0]) > box[2] + 0.5 || Math.abs(z - box[1]) > box[3] + 0.5) continue;
    }
    const group = entry.washes.findIndex(colours => colours.includes(part.colour));
    const colour = group >= 0 && entry.washTo[group] && entry.washTo[group].length ? entry.washTo[group][0] : part.colour;
    area.set(colour, (area.get(colour) || 0) + uprightArea(part));
  }
  let best = 0, most = 0;
  for (const [colour, a] of area) if (a > most) { most = a; best = colour; }
  return best;
}
const FAR_PART_FROM = 0.75;           // a far box that stands on the first takes its colour from what is above this share of the first's top

function defaultRooms(at) {
  const b = facts(at).bounds;
  return { halfX: (b[3] - b[0]) / 2, halfZ: (b[5] - b[2]) / 2, bayM: 3, storeyM: 3, plinthM: 0 };
}
/**
 * A shape's solids in the building's frame (x along its length, y up, front to -z): boxes [0, x0, y0, z0, x1, y1,
 * z1, '', optional yaw] and round towers [1, x, z, r, y0, y1, 0, ''], as model/town-hull.js stands them in the world.
 */
export const hullOfShape = at => facts(at).hull;
/** The box a shape stands in, in the building's frame: [x0, y0, z0, x1, y1, z1]. */
export const boundsOfShape = at => facts(at).bounds;

// ---- a building put together from a kit's strips

const THROUGH = OPEN.low[0] | OPEN.high[0];
const kitStrips = new Map();          // 'kind/floors/bays' -> { shape: { name: its place in SHAPES }, endM, flatTop }
/**
 * The strips of a kit for a number of storeys (and, the point tower, of bays): its model built once and cut, each
 * strip a shape of its own with its zero at its middle (a bay) or at its floor (a storey). Made when first asked for.
 */
function stripsOf(kind, floors, bays) {
  // (a point tower's storeys are the same whatever their number: its strips are told apart by its bays alone)
  const kit = KITS[kind], key = kit.across ? `${kind}/0/${bays}` : `${kind}/${floors}/0`;
  let known = kitStrips.get(key);
  if (known) return known;
  let list = partsOf(kit.build, kit.options(floors, bays));
  list = list.concat(skirtsOf(list));
  const n = kit.cuts, cuts = [], origins = [];
  const from = kit.across ? kit.cutFrom : -n * kit.stripM / 2;
  for (let k = 0; k < n; k++) {
    if (k) cuts.push(from + k * kit.stripM);
    origins.push(kit.across ? k * kit.stripM : from + (k + 0.5) * kit.stripM);
  }
  const lists = cutParts(list, kit.across, cuts, origins);
  const rooms = kit.across
    ? { ...kit.rooms, halfX: bays * kit.rooms.bayM / 2, halfZ: bays * kit.rooms.bayM / 2 }
    : { ...kit.rooms, halfX: kit.stripM / 2 };
  known = { shape: {}, endM: 0, flatTop: -Infinity };
  for (const name of Object.keys(kit.strips)) {
    known.shape[name] = shape(`${key}/${name}`, {
      kind, list: lists[kit.strips[name]], rooms, strip: kit.across === 0, piece: true, look: kind,
      washes: kit.washes, washTo: kit.washTo, paints: kit.paints, paintTo: kit.paintTo, lights: kit.lights,
    });
  }
  if (kit.across === 0) {
    // how far the walls reach past the bays at either end (the end strips keep what the model has there), and
    // where the flat roof (or the cornice) lies: the highest body box that goes right through a bay, from the
    // one before to the one after
    const middle = lists[kit.strips[kit.plan(3)[1]]];
    let walls = null;
    for (const s of facts(known.shape[kit.plan(3)[0]]).solids) if (s[0] === 0 && (!walls || s[5] - s[2] > walls[5] - walls[2])) walls = s;
    known.endM = -walls[1] - kit.stripM / 2;
    for (const part of middle) {
      if (part.tag === 'body' && part.shape === 'box' && (part.open & THROUGH) === THROUGH) known.flatTop = Math.max(known.flatTop, part.at[1] + part.size[1] / 2);
    }
  }
  kitStrips.set(key, known);
  return known;
}

/** The storeys (for a point tower: the bays) the real towns' buildings have, by kit (data/towns.bin). */
const STANDING = { khrush: [2, 3, 4, 5], slab: [6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], tower: [3, 4, 5, 6, 7, 8], oldRow: [1, 2, 3, 4, 5, 6] };
/**
 * The shapes the towns are built of, as their places in SHAPES, so that the picture can make them ready before the
 * first flight (engine/scenery.js readyTowns). A building with other storeys or bays than any of these has its
 * strips made when it first comes near.
 */
export function usualShapes() {
  for (const kind of Object.keys(KITS)) {
    for (const floors of KITS[kind].usual) stripsOf(kind, floors, KITS[kind].bays);
    for (const count of STANDING[kind] || []) { if (KITS[kind].across) stripsOf(kind, KITS[kind].storeys, count); else stripsOf(kind, count, KITS[kind].bays); }
  }
  return SHAPES.map((entry, at) => at);
}

const assembled = new Map();
/**
 * A building of a kit, `bays` bays long and `floors` storeys high: { n: how many strips; shape: each one's place
 * in SHAPES; ox, oy: where each one's zero stands in the building's frame (metres along it and up); bay, floor:
 * which bay and which storey each one is, as its windows count them (bays from the front wall's left end seen from
 * outside); halfM: half the building's length as it is made; hull: its solids, in the building's frame }.
 */
function assemble(kind, bays, floors) {
  const key = `${kind}/${bays}/${floors}`;
  let known = assembled.get(key);
  if (known) return known;
  const kit = KITS[kind], strips = stripsOf(kind, floors, bays);
  const names = kit.plan(kit.across ? floors : bays), n = names.length;
  known = { n, bays, floors, shape: new Int32Array(n), ox: new Float32Array(n), oy: new Float32Array(n), bay: new Int32Array(n), floor: new Int32Array(n), halfM: 0, hull: null };
  const solids = [];
  for (let k = 0; k < n; k++) {
    const at = strips.shape[names[k]];
    known.shape[k] = at;
    // (the model's frame has the entrance to +z and counts from -x; the building's has it to -z: left and right change over)
    const along = kit.across ? 0 : (k + 0.5 - n / 2) * kit.stripM, up = kit.across ? k * kit.stripM : 0;
    known.ox[k] = -along || 0;
    known.oy[k] = up;
    known.bay[k] = kit.across ? 0 : k;
    known.floor[k] = kit.across ? k : 0;
    for (const s of facts(at).solids) {
      const moved = s.slice();
      if (s[0] === 1) { moved[1] += along; moved[4] += up; moved[5] += up; } else { moved[1] += along; moved[4] += along; moved[2] += s[2] <= -2.99 ? 0 : up; moved[5] += up; }
      solids.push(moved);
    }
  }
  known.halfM = kit.across ? facts(known.shape[0]).bounds[3] : n * kit.stripM / 2 + strips.endM;
  known.hull = fuseSolids(solids, kit.across, strips.flatTop).map(s => turned(s, 0, 0));
  assembled.set(key, known);
  return known;
}

const STAND = { n: 0, shape: null, ox: null, oy: null, bay: null, floor: null, bays: 0, floors: 0, sx: 1, sz: 1, hull: null };
const ONE = { shape: new Int32Array(1), zero: new Float32Array(1), none: new Int32Array(1) };
const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/**
 * How one building stands: which shapes it is made of and where, how it is stretched, and its solids. kind: its
 * kind's name; own: its own number; halfM: half the length its kind takes on the ground (model/town.js SPEC
 * halfX); long, deep: how much longer and deeper than that this one is; floors: its storeys.
 * Returns (in `out`, the same object every time unless one is given) { n, shape, ox, oy, bay, floor: its strips
 * (see assemble; one strip at 0, 0 for a kind that is one shape), bays, floors: as built, sx, sz: what its shapes
 * and its solids are stretched by along and across (sx negative: built as its mirror image), hull: its solids
 * before that stretch, in the building's frame }.
 * A kit's building is as many bays as come nearest its length, stretched the little that is left so that it is
 * exactly as long as asked; the point tower as many bays as come nearest its width.
 */
export function standOf(kind, own, halfM, long, deep, floors, out = STAND) {
  const kit = KITS[kind];
  if (!kit) {
    const at = shapeOf(kind, own, floors);
    ONE.shape[0] = at;
    out.n = 1; out.shape = ONE.shape; out.ox = ONE.zero; out.oy = ONE.zero; out.bay = ONE.none; out.floor = ONE.none;
    out.bays = 0; out.floors = floors;
    out.sx = mirrored(at, own) ? -long : long; out.sz = deep;
    out.hull = facts(at).hull;
    return out;
  }
  const high = clampTo(floors, kit.least[0], kit.most[0]);
  let bays = 0, sx = 1, sz = deep;
  if (kit.across === 0) {
    const endM = stripsOf(kind, high, 0).endM;
    bays = clampTo(Math.round((2 * halfM * long - 2 * endM) / kit.stripM), kit.least[1], kit.most[1]);
    sx = halfM * long / (bays * kit.stripM / 2 + endM);
  } else {
    bays = clampTo(Math.round(kit.bays * Math.sqrt(long * deep)), kit.least[1], kit.most[1]);
    sx = long * kit.bays / bays; sz = deep * kit.bays / bays;
  }
  const built = assemble(kind, bays, high);
  out.n = built.n; out.shape = built.shape; out.ox = built.ox; out.oy = built.oy; out.bay = built.bay; out.floor = built.floor;
  out.bays = bays; out.floors = high; out.sx = sx; out.sz = sz; out.hull = built.hull;
  return out;
}

// ---- a kind on the skyline

const ofKind = new Map();
/** What a kind is from far away, from its model as it is made (a kit: with its usual bays and storeys): its boxes and their colours. */
function kindFacts(kind) {
  let known = ofKind.get(kind);
  if (known) return known;
  const kit = KITS[kind];
  let entry = null, list = null, far = null, at = [0, 0];
  if (kit) {
    entry = kit;
    const bays = kit.across ? kit.bays : kit.cuts;
    list = partsOf(kit.build, { ...kit.options(kit.storeys, bays), ...(kit.across ? { floors: kit.storeys } : {}) });
    far = farBoxesOfParts(list);
    // (bay by bay its first box is as long as the building: model/town.js stretches it; here, as long as the kit's usual one)
    if (!kit.across && far.length) far[0] = [0, far[0][1], standOf(kind, 0, 1, 1, 1, kit.storeys, {}).hull[0][4], far[0][3], far[0][4]];
  } else {
    const shapeAt = shapeOf(kind, 0);
    entry = SHAPES[shapeAt];
    list = partsOfShape(shapeAt);
    far = farBoxesOfParts(list);
    // The open steelwork has no mass for the skyline to find.
    if (kind === 'mineHeadframe') far.push([0, 0, 4, 4.5, boundsOfShape(shapeAt)[4]]);
    at = entry.at;
  }
  known = {
    entry, list,
    far: far.map(f => [-f[0] + at[0], -f[1] + at[1], f[2], f[3], f[4]]),
    farColours: far.map((f, k) => wallColour(entry, list, k === 0 ? null : f, far[0][4] * FAR_PART_FROM)),
  };
  ofKind.set(kind, known);
  return known;
}
/**
 * A kind's boxes on the skyline, from the body of its model: [[x, z, halfX, halfZ, top], ...] (none for a low
 * thing). A kit's are its usual building's; halfM (model/town.js SPEC halfX: half the length that building takes)
 * makes the first as long as its walls are.
 */
export function farOf(kind, halfM = 0) {
  const far = kindFacts(kind).far, kit = KITS[kind];
  if (!kit || kit.across || !far.length || !halfM) return far;
  const built = standOf(kind, 0, halfM, 1, 1, kit.storeys, {});
  return [[0, far[0][1], built.hull[0][4] * built.sx, far[0][3], far[0][4]], ...far.slice(1)];
}
/** Where the windows of a kind's model are (model/parts.js roomOf): the far box draws its own by the same rule. */
export const roomsOf = kind => (KITS[kind] ? KITS[kind].rooms : ruleOfShape(shapeOf(kind, 0)).rooms);
const channels = colour => [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
/**
 * The colour of a kind's far box `part` (farOf's order) for the building with its own number `own`, as the eye
 * sees it: [r, g, b], each 0..255. It is the colour of the walls the box stands for, in the wash this building has.
 */
export function farColourOf(kind, part, own, out = [0, 0, 0]) {
  const { entry, farColours: colours } = kindFacts(kind);
  let colour = colours[Math.min(part, colours.length - 1)] || colours[0] || 0x808080;
  const group = entry.washTo.findIndex(to => to && to[0] === colour);
  if (group >= 0) colour = entry.washTo[group][washOf(own, group) % entry.washTo[group].length];
  const c = channels(colour);
  out[0] = c[0]; out[1] = c[1]; out[2] = c[2];
  return out;
}
/** The colours the walls of a kind can be washed, as the eye sees them: [[r, g, b], ...] (its model's own if it has no washes). */
export function wallsOf(kind) {
  const { entry, list, farColours } = kindFacts(kind);
  const base = farColours[0] || wallColour(entry, list, null, 0);
  const group = entry.washTo.findIndex(to => to && to[0] === base);
  return (group >= 0 ? entry.washTo[group] : [base]).map(channels);
}

/** The ground a kind's walls take, whichever of its shapes is built, either way round: [halfX, halfZ, z of its middle]. */
export function groundOf(kind) {
  let x = 0, z0 = Infinity, z1 = -Infinity;
  SHAPES.forEach((entry, at) => {
    if (entry.kind !== kind) return;
    for (const s of facts(at).hull) {
      if (s[0] === 1 || s[5] < 2.5) continue;
      x = Math.max(x, Math.abs(s[1]), Math.abs(s[4]));
      z0 = Math.min(z0, s[3]);
      z1 = Math.max(z1, s[6]);
    }
  });
  // (to the next tenth of a metre outward)
  const out = v => Math.ceil(v * 10 - 1e-6) / 10;
  const half = out((z1 - z0) / 2);
  return [out(x), half, Math.round((z0 + z1) * 5) / 10];
}
