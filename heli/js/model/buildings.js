// Every form a town building is drawn in, as a list of shapes: which parts-list module builds it (model/buildings/:
// the owner's models), with which options, how it stands in the game's frame, and what may differ from one building
// to the next (washes, balcony paints). From the same parts come the picture (engine/scenery-parts.js), the solids
// the simulation flies among (hullOfShape) and the boxes of the skyline (farOf), so the three cannot drift apart.
// A kind of building (model/town.js KIND, here by its name) can be several shapes: house kinds hold several
// models, one picked by the building's own number; a block of flats is a shape for each length and each number of
// storeys. Pure.
import { partsOf, boundsOf, cornersOfPart } from './parts.js';
import { hullOfParts, farBoxesOfParts, skirtsOf } from './parts-hull.js';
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
import { build as tvTower } from './buildings/tv-tower.js';

export const HOUSE_BACK_M = -13;      // a lot's house: its middle from the lot's, toward the street
/** A building's own number is one of this many whole numbers (the picture carries it to the shader: engine/scenery-facade.js). */
export const OWN_NUMBERS = 1024;
export const WASHES = 4;              // a shape has this many washes for each of its walls, roof and trim (the first: as made)
export const PAINTS = 5;              // and this many paints for its balcony fronts
const HOUSE_LIGHTS = 1.7, FLATS_LIGHTS = 1.0, HALL_LIGHTS = 0.6;     // lit windows by night, against the usual share
const TOWER_BAYS = 5, TOWER_BAY_M = 3.8, TOWER_STOREY_M = 2.875, TOWER_STOREYS = 16;
const OLD_BAYS = 7, OLD_HALF_M = 11.5, OLD_STOREYS = 4;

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
  SHAPES.push({ at: [0, 0], washes: [], washTo: [], paints: [], paintTo: [], lights: HALL_LIGHTS, mirrors: false, options: {}, rooms: null, ...entry, name: key });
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

// ---- the old town: one house, in a row or round a corner, with four storeys or fewer
const OLD_WASH = [[0xe4a469, 0xead7a8, 0xcdd6c4, 0xe6b9a6], [0x48736f, 0x6b4a3e, 0x4f565c, 0x7a3f33], []];
for (let floors = OLD_STOREYS; floors >= 1; floors--) {
  const rooms = { ...townHomes.roomsOf('townhouse'), halfX: OLD_HALF_M, bayM: 2 * OLD_HALF_M / OLD_BAYS };
  const old = { build: townHomes.build, washes: townHomes.washesOf('townhouse'), washTo: OLD_WASH, lights: FLATS_LIGHTS };
  shape(`oldRow/${floors}`, { ...old, kind: 'oldRow', options: { type: 'townhouse', floors, halfX: OLD_HALF_M, bays: OLD_BAYS, blankLeft: true, blankRight: true }, rooms });
  shape(`oldCorner/${floors}`, { ...old, kind: 'oldCorner', options: { corner: true, floors }, rooms: { ...rooms, halfZ: OLD_HALF_M } });
}

// ---- flats: the five-storey block by its sections and storeys, the nine-storey by its entrances, the point tower by its storeys
export const KHRUSH_SECTIONS = [2, 3, 4], SLAB_SECTIONS = [2, 3];
const KHRUSH_WASH = [[0xd6ccba, 0xd9d2c6, 0xddc9a8, 0xcfd3c4], [], []];
for (const sections of [1, ...KHRUSH_SECTIONS]) {
  for (const floors of [panelBlock.STOREYS, panelBlock.STOREYS - 1]) {
    shape(`khrush/${sections}/${floors}`, {
      kind: 'khrush', build: panelBlock.build, options: { sections, floors }, lights: FLATS_LIGHTS,
      rooms: { halfX: sections * panelBlock.SECTION_BAYS * panelBlock.BAY_M / 2, halfZ: panelBlock.HALF_Z, bayM: panelBlock.BAY_M, storeyM: panelBlock.STOREY_M, plinthM: panelBlock.PLINTH_M },
      washes: panelBlock.WASHES, washTo: KHRUSH_WASH, paints: panelBlock.BALCONY_PAINTS, paintTo: panelBlock.BALCONY_PAINTS,
    });
  }
}
const SLAB_WASH = [[0xd2cbb7, 0xd9d4cc, 0xdccfb4, 0xc9cfc9], [], [0x457983, 0x8a5a44, 0x5f7f59, 0x4a5f8a]];
for (const sections of [1, ...SLAB_SECTIONS]) {
  shape(`slab/${sections}`, {
    kind: 'slab', build: townHomes.build, options: { type: 'panel', sections }, lights: FLATS_LIGHTS,
    rooms: { ...townHomes.roomsOf('panel'), halfX: 14 * sections, endBayM: 2 * townHomes.roomsOf('panel').halfZ },
    washes: townHomes.washesOf('panel'), washTo: SLAB_WASH, paints: townHomes.BALCONY_PAINTS, paintTo: [...townHomes.BALCONY_PAINTS, 0xb9b3a3],
  });
}
for (let floors = TOWER_STOREYS; floors >= TOWER_STOREYS - 4; floors--) {
  shape(`tower/${floors}`, {
    kind: 'tower', build: pointTower, options: { floors, bays: TOWER_BAYS }, lights: FLATS_LIGHTS,
    rooms: { halfX: TOWER_BAYS * TOWER_BAY_M / 2, halfZ: TOWER_BAYS * TOWER_BAY_M / 2, bayM: TOWER_BAY_M, storeyM: TOWER_STOREY_M, plinthM: 0 },
  });
}
shape('newbuild/0', {
  kind: 'newbuild', build: townHomes.build, options: { type: 'newbuild' }, lights: FLATS_LIGHTS, rooms: { ...townHomes.roomsOf('newbuild'), halfX: 10, endBayM: townHomes.roomsOf('newbuild').halfZ / 2 },
  washes: townHomes.washesOf('newbuild'), washTo: [[0xebe6db, 0xe6e0d0, 0xdfe5e6, 0xebe6db], [], []],
});

// ---- one of each: what a town has besides houses and flats
const ONE_OF_EACH = {
  school, shop, market, garages, church, culture, works: factory, warehouse, boiler, elevator, waterTower, cathedral, theatre, station, mast: tvTower,
};
for (const kind of Object.keys(ONE_OF_EACH)) shape(`${kind}/0`, { kind, build: ONE_OF_EACH[kind] });

/**
 * Which shape a building is: its place in SHAPES. kind: its kind's name; own: its own number; long: how many
 * sections long (flats); sink: how many storeys it is built without.
 */
export function shapeOf(kind, own, long, sink) {
  if (HOUSES[kind]) return index.get(`${kind}/${pickOf(own, HOUSES[kind].length, 1)}`);
  if (kind === 'oldRow' || kind === 'oldCorner') return index.get(`${kind}/${Math.max(1, OLD_STOREYS - sink)}`);
  if (kind === 'khrush') return index.get(`khrush/${Math.round(long)}/${panelBlock.STOREYS - Math.min(sink, 1)}`);
  if (kind === 'slab') return index.get(`slab/${Math.round(long)}`);
  if (kind === 'tower') return index.get(`tower/${TOWER_STOREYS - Math.min(sink, 4)}`);
  return index.get(`${kind}/0`);
}
// The kinds that are not yet drawn as their models: the bay-built ones, which are to be put together bay by bay to
// any length. Until then the game draws their plain shapes (engine/scenery-town.js) and flies among those shapes'
// own solids (model/town-hull.js); their shapes above are ready and held to their hulls by the tests.
const NOT_YET = new Set(['oldRow', 'oldCorner', 'khrush', 'slab', 'tower']);
/** True for a kind (by its name) that the game draws as its model. */
export const modelled = kind => !NOT_YET.has(kind);
/** True when the building is built as the mirror image of its shape (left and right changed over). */
export const mirrored = (shapeAt, own) => SHAPES[shapeAt].mirrors && pickOf(own, 2, 2) === 1;
/** Which of its shape's washes a building has, for the wall, the roof or the trim (group 0..2): 0..WASHES-1. */
export const washOf = (own, group) => pickOf(own, WASHES, 3 + group);

// ---- what follows from the parts

const made = new Map();
/** A shape's parts, in the model's own frame (entrance to +z), with walls carried under the ground. */
export function partsOfShape(at) {
  const entry = SHAPES[at];
  const list = partsOf(entry.build, entry.options);
  return list.concat(skirtsOf(list));
}
export function ruleOfShape(at) {
  const entry = SHAPES[at];
  return { turned: true, at: entry.at, rooms: entry.rooms || defaultRooms(at), washes: entry.washes, paints: entry.paints };
}
function facts(at) {
  let known = made.get(at);
  if (known) return known;
  const entry = SHAPES[at], list = partsOfShape(at);
  // the game's frame: the entrance to -z, the middle where the shape stands in its lot
  const turn = s => (s[0] === 1
    ? [1, -s[1] + entry.at[0], -s[2] + entry.at[1], s[3], s[4], s[5], 0, '']
    : [0, -s[4] + entry.at[0], s[2], -s[6] + entry.at[1], -s[1] + entry.at[0], s[5], -s[3] + entry.at[1], '']);
  const b = boundsOf(list), far = farBoxesOfParts(list);
  known = {
    hull: hullOfParts(list).map(turn),
    far: far.map(f => [-f[0] + entry.at[0], -f[1] + entry.at[1], f[2], f[3], f[4]]),
    farColours: far.map((f, k) => wallColour(entry, list, k === 0 ? null : f, far[0][4] * FAR_PART_FROM)),
    bounds: [-b[3] + entry.at[0], b[1], -b[5] + entry.at[1], -b[0] + entry.at[0], b[4], -b[2] + entry.at[1]],
  };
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
 * z1, ''] and round towers [1, x, z, r, y0, y1, 0, ''], as model/town-hull.js stands them in the world.
 */
export const hullOfShape = at => facts(at).hull;
/** The box a shape stands in, in the building's frame: [x0, y0, z0, x1, y1, z1]. */
export const boundsOfShape = at => facts(at).bounds;
/** A kind's boxes on the skyline, from the body of its first shape: [[x, z, halfX, halfZ, top], ...] (none for a low thing). */
export function farOf(kind) {
  return facts(farShape(kind)).far;
}
/** The shape a kind is on the skyline: one section of a block of flats (the far box is stretched to its length), the first model of anything else. */
function farShape(kind) {
  return kind === 'khrush' ? index.get(`khrush/1/${panelBlock.STOREYS}`) : kind === 'slab' ? index.get('slab/1') : shapeOf(kind, 0, 1, 0);
}
/** Where the windows of a kind's far shape are (model/parts.js roomOf): the far box draws its own by the same rule. */
export const roomsOf = kind => ruleOfShape(farShape(kind)).rooms;
const channels = colour => [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255];
/**
 * The colour of a kind's far box `part` (farOf's order) for the building with its own number `own`, as the eye
 * sees it: [r, g, b], each 0..255. It is the colour of the walls the box stands for, in the wash this building has.
 */
export function farColourOf(kind, part, own, out = [0, 0, 0]) {
  const at = farShape(kind), entry = SHAPES[at], colours = facts(at).farColours;
  let colour = colours[Math.min(part, colours.length - 1)] || colours[0] || 0x808080;
  const group = entry.washTo.findIndex(to => to && to[0] === colour);
  if (group >= 0) colour = entry.washTo[group][washOf(own, group) % entry.washTo[group].length];
  const c = channels(colour);
  out[0] = c[0]; out[1] = c[1]; out[2] = c[2];
  return out;
}
/** The colours the walls of a kind can be washed, as the eye sees them: [[r, g, b], ...] (its model's own if it has no washes). */
export function wallsOf(kind) {
  const at = farShape(kind), entry = SHAPES[at];
  const base = facts(at).farColours[0] || wallColour(entry, partsOfShape(at), null, 0);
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
