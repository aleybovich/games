// Six more of the owner's buildings as a parts-list module (model/parts.js): a nine-storey panel block, an old-town
// house under a pitched roof with dormers, a new seven-storey block, a house with a gallery down its side, a
// boarded Polissia house and a two-storey brick house with a balcony. Shapes, sizes and colours are the owner's
// models, taken over part for part; what the game adds is size: the panel block is as many entrances long as
// asked, the old town house as many bays, any of the three with storeys as many storeys, and the old town house
// can be built into a row (blank party walls) or round a street corner. Each stands on y = 0 with its front to
// +z, its middle on the origin. Pure.
import { bar, makeAdd } from '../parts.js';

export const TOWN_HOMES = ['panel', 'townhouse', 'newbuild', 'gallery', 'polissia', 'mansard'];
const IVORY = 0xfff3d9, IRON = 0x343f45, WOOD = 0x73432b, SLATE = 0x57646a, STONE = 0xa59a89, RED = 0xad4f34;
const HALF_X = [14, 8, 10, 2.85, 4, 5], HALF_Z = [5.6, 5.25, 6, 5.5, 3.35, 4];
const FLOORS = [9, 4, 6, 1, 1, 2], STOREY_M = [2.8, 3.65, 3.1, 3.1, 3, 2.88], PLINTH_M = 0.44;
const WALL = [0xd2cbb7, 0xe4a469, 0xebe6db, 0xfff0d3, 0x578271, 0xc2744b];
const TRIM = [0x457983, IVORY, IRON, 0x438591, IVORY, 0xf9d999];
const ROOF = [SLATE, 0x48736f, IRON, 0xb45436, 0x6d8286, 0x703c36];
const ROOF_RISE = [0, 3.55, 0, 2.56, 2.48, 2.71];
const GLASS = [0x385260, 0x4e6874, 0x70878c, 0x334551], GLAZING = [0x536e79, 0x47616e];
const PANEL_PAINTS = [0x39727e, 0xc5b391, 0x977051, 0x658994];
const PANEL_BAYS = 9, PANEL_BAY_M = 28 / 9;       // one entrance of the panel block: nine bays, the door under the middle one
const TOWNHOUSE_BAY_M = 3.2;
const FOOT_M = 3;                     // the plinth goes this far under the ground, so a slope shows no daylight

/** The colours of a building that are its walls, its roof and its trim: what the game may wash differently on the next one. */
export function washesOf(type) {
  const id = TOWN_HOMES.indexOf(type);
  return [[WALL[id], 0xe4decf, 0x648c79, 0xdf9a75, 0xb4613b], [ROOF[id], 0xca6442], [TRIM[id]]];
}
/** The paints of the panel block's balcony fronts: the game paints each balcony one of them. */
export const BALCONY_PAINTS = PANEL_PAINTS;
/** A storey and the plinth under the first, and a bay of a wall with storeys: where the rooms are. */
export function roomsOf(type) {
  const id = TOWN_HOMES.indexOf(type);
  return { storeyM: STOREY_M[id], plinthM: PLINTH_M, bayM: id === 0 ? PANEL_BAY_M : id === 1 ? TOWNHOUSE_BAY_M : id === 2 ? 20 / 6 : 2.5, halfZ: HALF_Z[id] };
}

/**
 * The parts of one building. options: { type } one of TOWN_HOMES; { floors } fewer storeys than it was made with;
 * { sections } for 'panel': how many entrances long; for 'townhouse' { halfX, bays } (left out: as made),
 * blankLeft / blankRight: that end (at -x / +x) is a party wall: nothing on it and nothing past it, no eave and no
 * cornice, so the next house of the row can stand against it; noRoofEnd: its roof runs on this many metres past its +x end and stops open (another roof takes it over there), corner: true builds it
 * round a street corner (see cornerHouse).
 */
export function build(add, options = {}) {
  if (options.corner) return cornerHouse(add, options);
  const id = TOWN_HOMES.indexOf(options.type || 'panel');
  if (id < 0) throw new Error('no such building: ' + options.type);
  let seed = 126 + id;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const pick = (...a) => a[id];
  const city = id < 3, sections = id === 0 ? options.sections || 1 : 1;
  const X = id === 1 && options.halfX ? options.halfX : HALF_X[id] * sections, Z = HALF_Z[id];
  const floors = options.floors || FLOORS[id], step = STOREY_M[id], H = PLINTH_M + step * floors;
  const wall = WALL[id], trim = TRIM[id], roof = ROOF[id];
  // what a part is, for the far view: the walls and roof planes are the body, window surrounds and doors open, panes glass
  const panes = new Set([...GLASS, ...GLAZING]), S = [-1, 1];
  const B = (x, y, z, w, h, d, c, tag) => add.box(x, y, z, w, h, d, c, tag || (panes.has(c) ? 'glass' : 'fine'));
  const face = (c, ...points) => add.face(c, 'body', ...points);
  const line = (a, b, r, c, round = false) => (round ? add.cyl(a[0], a[1], a[2], b[0], b[1], b[2], r, c, 'fine') : bar(add, a, b, r, c, 'fine'));
  /** A box along the whole house that reaches `past` beyond its walls at either end; at a party wall it ends just inside it. */
  function along(past, y, z, h, d, c, tag) {
    const a = -X - (options.blankLeft ? -0.05 : past), b = X + (options.blankRight ? -0.05 : past);
    B((a + b) / 2, y, z, b - a, h, d, c, tag);
  }
  along(0.08, -FOOT_M / 2, 0, FOOT_M, 2 * Z + 0.16, STONE, 'body');
  along(0.08, 0.23, 0, 0.46, 2 * Z + 0.16, STONE, 'body');
  B(0, (H + 0.44) / 2, 0, 2 * X, H - 0.44, 2 * Z, wall, 'body');
  /** One wall: side false the long ones (s 1: the front), side true the ends. x runs along the wall, z out of it. */
  function facade(side, s) {
    const L = side ? Z : X;
    function b(x, y, z, w, h, d, c, tag) {
      if (side) return B(s * (X + z), y, x, d, h, w, c, tag);
      return B(x, y, s * (Z + z), w, h, d, c, tag);
    }
    function windowAt(x, y, w, h, door = false) {
      const frame = door ? WOOD : id === 2 ? IRON : IVORY;
      b(x, y, 0.1, w + 0.18, h + 0.18, 0.17, city && id !== 1 ? frame : trim, 'open');
      b(x, y, 0.202, w, h, 0.06, door ? WOOD : GLASS[Math.floor(rand() * 4)], door ? 'open' : 'glass');
      b(x, y, 0.25, 0.06, h, 0.055, frame);
      b(x, y + h * 0.21, 0.25, w, 0.066, 0.06, frame);
      b(x, y - h / 2 - 0.105, 0.16, w + 0.36, 0.102, 0.38, city ? STONE : trim);
      if (door) {
        for (const a of S) b(x + a * w * 0.245, y + 0.39, 0.26, w * 0.39, 0.87, 0.045, IRON);
        b(x + 0.16, y - 0.16, 0.32, 0.075, 0.25, 0.08, IVORY);
      }
      if (id === 1 || id === 4) {
        b(x, y + h / 2 + 0.19, 0.17, w + 0.46, 0.16, 0.36, trim);
        for (const j of S) b(x + j * (w / 2 + 0.08), y, 0.2, 0.12, h + 0.15, 0.15, trim);
        if (id === 4) for (let k = -4; k <= 4; k++) b(x + k * 0.16, y + h / 2 + 0.3, 0.2, 0.1, 0.19 - 0.025 * Math.abs(k), 0.1, trim);
      }
    }
    function balcony(x, y, w, enclosed) {
      const col = id === 0 ? PANEL_PAINTS[Math.floor(rand() * 4)] : IRON;
      b(x, y, 0.72, w + 0.18, 0.18, 1.54, id === 1 ? IVORY : STONE);
      for (const t of S) b(x + (t * w) / 2, y + 0.59, 0.82, 0.075, 1, 1.28, col);
      if (id === 0 || id === 2) b(x, y + 0.58, 1.42, w, 1, 0.09, id === 2 ? 0x546c77 : col);
      else for (let j = -w / 2; j < w / 2; j += 0.17) b(x + j, y + 0.56, 1.43, 0.049, 1, 0.055, col);
      b(x, y + 1.12, 1.43, w + 0.09, 0.095, 0.11, col);
      if (enclosed) {
        b(x, y + 1.88, 1.42, w, 1.48, 0.09, GLAZING[0]);
        for (let k = -2; k <= 2; k++) b(x + (k * w) / 4, y + 1.88, 1.49, 0.07, 1.54, 0.05, IVORY);
        for (const t of S) b(x + (t * w) / 2, y + 1.88, 0.83, 0.09, 1.49, 1.29, GLAZING[1]);
        b(x, y + 2.66, 0.74, w + 0.16, 0.1, 1.53, IVORY);
      }
    }
    if (city) {
      const n = side ? 3 : id === 0 ? PANEL_BAYS * sections : id === 1 ? options.bays || 5 : 6;
      const bay = (2 * L) / n;
      for (let f = 0; f < floors; f++) {
        const base = 0.44 + step * f;
        if (id === 1) {
          if (side) b(0, base, 0.09, L * 2 + 0.22, 0.16, 0.27, IVORY);
          else along(0.11, base, s * (Z + 0.09), 0.16, 0.27, IVORY);
          for (const t of S) for (let j = 0; j < 7; j++) b(t * (L - 0.34), base + 0.26 + j * 0.52, 0.09, 0.68, 0.46, 0.25, IVORY);
        }
        for (let j = 0; j < n; j++) {
          const x = -L + bay * (j + 0.5), front = !side && s === 1;
          const inSection = id === 0 ? j % PANEL_BAYS : j;
          if (id === 0) b(x, base + step / 2, 0.02, bay - 0.055, step - 0.05, 0.08, !side && inSection === 4 ? trim : 0xe4decf);
          if (id === 2 && (j === 0 || j === n - 1 || f === floors - 1)) b(x, base + step / 2, 0.02, bay, step, 0.09, f === floors - 1 ? IRON : 0xb4613b);
          if (id === 0 && side && j !== 1) continue;
          const entry = !f && front && (id === 0 ? inSection === 4 : j === Math.floor(n / 2));
          if (entry) {
            windowAt(x, base + 1.12, 1.66, 2.24, true);
            b(x, base + 2.54, 0.81, 2.7, 0.16, 1.76, IRON);
            for (let k = 0; k < 3; k++) b(x, 0.075 * (3 - k), 0.45 + k * 0.35, 2.5, 0.15 * (3 - k), 0.77, STONE);
            continue;
          }
          const rail = !side && f > 0 && (id === 0 ? inSection % 2 === 1 : id === 1 ? j % 2 === 1 && j < n - 1 : [0, 2, 5].includes(j));
          windowAt(x, base + (rail ? 1.32 : step * 0.52), [1.72, 1.47, 2.17][id], rail ? 2.26 : [1.46, 2.04, 2.16][id]);
          if (rail) balcony(x, base + 0.11, bay - 0.39, id === 0 && rand() < 0.58);
          if (id === 1 && f === floors - 2) b(x, base + 3.18, 0.18, 2.15, 0.15, 0.44, IVORY);
          if (id === 0 && !rail && rand() < 0.25) b(x + 0.84, base + 0.45, 0.27, 0.7, 0.44, 0.38, IVORY);
        }
      }
      return;
    }
    if (id === 4) for (let k = 0; k < 17; k++) b(0, 0.53 + k * 0.176, 0, 2 * L, 0.154, 0.1, k % 3 ? wall : 0x648c79);
    if (id === 5) {
      for (let k = 0; k < 34; k++) {
        b(0, 0.53 + k * 0.169, 0.012, L * 2, 0.015, 0.025, 0xdf9a75);
        for (const t of S) b(t * (L - 0.27), 0.53 + k * 0.169, 0.03, k % 2 ? 0.52 : 0.36, 0.148, 0.086, trim);
      }
    }
    for (let f = 0; f < floors; f++) {
      const n = side ? (id === 3 ? 4 : 2) : id === 3 ? 2 : 3;
      for (let j = 0; j < n; j++) {
        const x = ((j - (n - 1) / 2) * 2 * L) / n;
        const entry = id === 3 ? side && s === 1 && j === 2 : !side && s === 1 && j === 1 && !f;
        windowAt(x, 0.44 + f * step + (entry ? 1.085 : 1.43), entry ? 1.05 : id === 5 ? 1.65 : 1.18, entry ? 2.17 : 1.48, entry);
        if (entry && id !== 3) for (let k = 0; k < 3; k++) b(0, 0.075 * (3 - k), 0.51 + k * 0.39, 2.42, 0.15 * (3 - k), 0.89, STONE);
      }
    }
    if (id === 5 && !side && s === 1) {
      balcony(0, 3.34, 4.16, false);
      for (const t of S) b(t * 1.86, 1.69, 1.25, 0.28, 3.35, 0.28, trim);
    }
  }
  for (const s of S) {
    facade(false, s);
    if (!(s < 0 ? options.blankLeft : options.blankRight)) facade(true, s);
  }
  if (id === 0 || id === 2) {
    // a flat roof inside a parapet, with vents and the lift's hut: one of each to an entrance
    B(0, H + 0.1, 0, 2 * X + 0.42, 0.23, 2 * Z + 0.42, IRON, 'body');
    for (const s of S) {
      B(0, H + 0.37, s * Z, 2 * X + 0.21, 0.43, 0.22, wall);
      B(s * X, H + 0.37, 0, 0.22, 0.43, Z * 2, wall);
    }
    for (let k = 0; k < sections; k++) {
      const half = X / sections, cx = -X + half * (2 * k + 1);
      for (const s of S) {
        B(cx + s * half * 0.6, H + 0.66, -1, 2.1, 1.16, 1.51, STONE);
        B(cx + s * half * 0.6, H + 1.27, -1, 2.32, 0.12, 1.72, IRON);
      }
      B(cx, H + 1, -1, 4, 2, 3, wall, 'body');
      B(cx, H + 2, -1, 4.3, 0.15, 3.3, IRON);
    }
    return;
  }
  // a pitched roof with gables, its ridge along the house (across it over the gallery house)
  const swap = id === 3, radius = (swap ? X : Z) + 0.46, length = (swap ? Z : X) + 0.48, rise = ROOF_RISE[id];
  const p = (a, y, b) => (swap ? [b, H + y, a] : [a, H + y, b]);
  // (at a party wall the roof ends with the wall, its edging just inside it)
  const low = options.blankLeft ? -X : -length;
  const openEnd = options.noRoofEnd ? X + options.noRoofEnd : options.blankRight ? X : length;
  const edgeAt = t => (t < 0 ? (options.blankLeft ? 0.145 - X : -length) : options.blankRight ? X - 0.145 : length);
  for (const s of S) {
    face(roof, p(low, 0, s * radius), p(openEnd, 0, s * radius), p(openEnd, rise, 0), p(low, rise, 0));
    const g = s * (length - 0.48);
    if (!(s > 0 && options.noRoofEnd)) face(wall, p(g, 0, -radius), p(g, 0, radius), p(g, rise, 0));
    for (let a = low + (options.blankLeft ? 0.18 : 0); a <= openEnd; a += id === 3 ? 0.154 : 0.36) line(p(a, 0, s * radius), p(a, rise, 0), 0.052, id === 3 ? 0xca6442 : roof);
    line(p(low, 0, s * radius), p(openEnd, 0, s * radius), 0.17, trim);
    for (const t of S) if (!(t > 0 && options.noRoofEnd)) line(p(edgeAt(t), 0, s * radius), p(edgeAt(t), rise, 0), 0.145, trim);
    if (swap || id === 4) {
      // a little window in the gable
      const a = g + s * 0.035;
      B(...p(a, 0.85, 0), swap ? 0.83 : 0.095, 0.94, swap ? 0.095 : 0.83, trim);
      B(...p(a + s * 0.06, 0.85, 0), swap ? 0.62 : 0.05, 0.72, swap ? 0.05 : 0.62, IRON);
    }
  }
  line(p(low, rise, 0), p(openEnd, rise, 0), 0.14, roof, true);
  B(-1.18, H + rise - 0.48, -0.89, 0.66, 2.17, 0.68, RED, 'body');
  B(-1.18, H + rise + 0.63, -0.89, 0.83, 0.16, 0.83, STONE);
  if (id === 1) {
    // the old town house: a cornice on brackets, and a dormer over every bay
    const n = options.bays || 5, bay = (2 * X) / n;
    along(0.435, H, 0, 0.44, 2 * Z + 0.87, IVORY, 'body');
    for (let j = 0; j < n; j++) {
      const x = -X + bay * (j + 0.5);
      B(x, H + 1, 4.11, 1.46, 1.72, 2.28, roof, 'open');
      B(x, H + 1, 5.28, 0.98, 1.38, 0.12, IVORY);
      B(x, H + 1, 5.36, 0.77, 1.17, 0.07, GLASS[3], 'glass');
      B(x, H + 1.91, 4.16, 1.76, 0.16, 2.54, IRON);
    }
    const brackets = Math.floor((X - 0.3) / 0.69);
    for (let j = -brackets; j <= brackets; j++) B(j * 0.69, H - 0.37, Z + 0.14, 0.26, 0.41, 0.45, IVORY);
  }
  if (id === 3) {
    // the gallery down the side the door is on: a stone floor, posts with braces, a lean-to roof
    B(X + 0.77, 0.21, 0, 1.66, 0.42, 11.14, STONE);
    face(roof, [X, 3.53, -5.8], [X, 3.53, 5.8], [X + 1.92, 2.88, 5.8], [X + 1.92, 2.88, -5.8]);
    B(X + 1.85, 2.85, 0, 0.17, 0.21, 11.62, trim);
    for (let k = -2; k <= 2; k++) {
      const z = k * 2.66;
      B(X + 1.48, 1.7, z, 0.18, 2.73, 0.18, trim);
      for (const t of S) if (Math.abs(z + t * 0.6) < 5.7) line([X + 1.48, 2.21, z], [X + 1.48, 2.96, z + t * 0.65], 0.112, trim);
    }
    for (let j = 0; j < 3; j++) B(X + 1.74 + j * 0.29, 0.07 * (3 - j), 1.38, 0.31, 0.14 * (3 - j), 1.77, STONE);
  }
  if (id === 4) {
    // the Polissia house's porch
    for (const t of S) {
      B(t * 1.04, 1.52, 1.31 + Z, 0.14, 2.86, 0.14, trim);
      face(RED, [0, 3.55, Z], [0, 3.55, Z + 1.85], [t * 1.37, 2.89, Z + 1.85], [t * 1.37, 2.89, Z]);
      line([0, 3.55, Z + 1.85], [t * 1.37, 2.89, Z + 1.85], 0.11, IVORY);
    }
  }
}

/** How far the old town house's balconies, steps and door canopy stand out of its walls: the ground it needs before them. */
export const TOWNHOUSE_OUT_M = 1.8;
export const TOWNHOUSE_BAYS = 7;      // the house a street's row is made of
export const CORNER_HALF_M = 10.6;    // the corner house's walls are a square this far each way from its middle
const CORNER_BAYS = 7, CORNER_WING_BAYS = 4;
/**
 * The old town house built round a street corner: the same house along the street in front (+z), its end wall's
 * windows on the street to the right (+x), and a second, shorter length of it down that street with its front to
 * +x. The second one's roof runs on into the first's, as far as its ridge. Away from the corner both end in
 * party walls.
 */
function cornerHouse(add, options) {
  const half = CORNER_HALF_M, deep = HALF_Z[1], wingHalf = half - deep;
  const front = makeAdd(), wing = makeAdd();
  build(front, { type: 'townhouse', floors: options.floors, halfX: half, bays: CORNER_BAYS, blankLeft: true });
  build(wing, { type: 'townhouse', floors: options.floors, halfX: wingHalf, bays: CORNER_WING_BAYS, blankLeft: true, blankRight: true, noRoofEnd: deep });
  for (const part of front.list) replay(add, part, p => [p[0], p[1], p[2] + half - deep], false);
  // the wing is made with its front to +z and its open end at +x: changing x for z stands that front to +x and the
  // open end to +z, where the house in front begins (a part is the same part seen in a mirror)
  for (const part of wing.list) replay(add, part, p => [p[2] + half - deep, p[1], p[0] + wingHalf - half], true);
}
/** Writes a part again somewhere else. swapped: its x and z have changed places. */
function replay(add, part, move, swapped) {
  if (part.shape === 'box') {
    const at = move(part.at), size = part.size;
    add.box(at[0], at[1], at[2], swapped ? size[2] : size[0], size[1], swapped ? size[0] : size[2], part.colour, part.tag);
  } else if (part.shape === 'cyl') {
    const a = move(part.from), b = move(part.to);
    add.cyl(a[0], a[1], a[2], b[0], b[1], b[2], part.radius, part.colour, part.tag);
  } else {
    add.face(part.colour, part.tag, ...part.points.map(move));
  }
}
