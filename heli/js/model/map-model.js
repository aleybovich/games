// The tactical map as numbers: the view (pan, zoom, what is where on the screen), what a tap picks, which labels
// fit, the graticule, the scale bar, and the chart itself as pixels (relief, land cover, coast, the front). Pure:
// no DOM and no canvas, so Node can test it and ui/map-ui.js only has to draw what this file works out.
import { BOX, GRID_W, GRID_H, WORLD_W_M, WORLD_H_M, CELL_X_M, CELL_Z_M, HALF_W_M, HALF_H_M, lonToX, latToZ, xToLon, zToLat, headingDeg } from './geo.js';
import { COVER } from './mapdata.js';
import { GROUND, HELI } from './config.js';

export const CHART_W = GRID_W;
export const CHART_H = GRID_H;
export const MIN_M_PER_PX = 30;          // closest zoom: a grid cell is four pixels; closer, the chart is only blur
const ZOOM_OUT_SLACK = 1.12;             // how much further out than "the whole map" the view may go
const OVERSCROLL = 0.35;                 // how far past the map's edge the centre may be dragged, as a share of half the view
const TOWN_ZOOM_M_PER_PX = 330;          // towns (size 2) are named closer than this
const VILLAGE_ZOOM_M_PER_PX = 150;       // villages (size 1) closer than this
const GRATICULE_FINE_M_PER_PX = 120;     // closer than this the grid is every quarter degree, else every half

// ---------------------------------------------------------------------------------------------- the view

/** The view: world metres at the middle of the screen, and how many metres one screen pixel covers. */
export function createMapView() {
  return { cx: 0, cz: 0, mPerPx: 200, minMPerPx: MIN_M_PER_PX, maxMPerPx: 400, W: 1, H: 1 };
}
const wholeMapMPerPx = (W, H) => Math.max(WORLD_W_M / Math.max(1, W), WORLD_H_M / Math.max(1, H));

/** Keeps the zoom inside its limits and the centre near enough to the map that it cannot be lost off screen. */
export function clampView(view) {
  view.mPerPx = Math.min(view.maxMPerPx, Math.max(view.minMPerPx, view.mPerPx));
  const halfW = view.W * view.mPerPx / 2, halfH = view.H * view.mPerPx / 2;
  const limitX = Math.max(0, HALF_W_M - halfW) + OVERSCROLL * halfW;
  const limitZ = Math.max(0, HALF_H_M - halfH) + OVERSCROLL * halfH;
  view.cx = Math.min(limitX, Math.max(-limitX, view.cx));
  view.cz = Math.min(limitZ, Math.max(-limitZ, view.cz));
  return view;
}
/** The screen changed size: keep what is in the middle in the middle. */
export function resizeView(view, W, H) {
  view.W = Math.max(1, W);
  view.H = Math.max(1, H);
  view.maxMPerPx = wholeMapMPerPx(view.W, view.H) * ZOOM_OUT_SLACK;
  return clampView(view);
}
/** Shows the whole map. */
export function fit(view, W, H) {
  resizeView(view, W, H);
  view.cx = 0;
  view.cz = 0;
  view.mPerPx = wholeMapMPerPx(view.W, view.H);
  return clampView(view);
}
export function worldToScreen(view, x, z, out) {
  out.x = view.W / 2 + (x - view.cx) / view.mPerPx;
  out.y = view.H / 2 + (z - view.cz) / view.mPerPx;
  return out;
}
export function screenToWorld(view, px, py, out) {
  out.x = view.cx + (px - view.W / 2) * view.mPerPx;
  out.z = view.cz + (py - view.H / 2) * view.mPerPx;
  return out;
}
/** Zooms by `factor` (above 1: closer) keeping the world point under the screen point (px, py) where it is. */
export function zoomAt(view, factor, px, py) {
  const before = view.mPerPx;
  const after = Math.min(view.maxMPerPx, Math.max(view.minMPerPx, before / factor));
  const ox = px - view.W / 2, oy = py - view.H / 2;
  view.cx += ox * (before - after);
  view.cz += oy * (before - after);
  view.mPerPx = after;
  return clampView(view);
}
/** A drag of (dx, dy) screen pixels: the map follows the finger. */
export function pan(view, dx, dy) {
  view.cx -= dx * view.mPerPx;
  view.cz -= dy * view.mPerPx;
  return clampView(view);
}
export function centreOn(view, x, z) {
  view.cx = x;
  view.cz = z;
  return clampView(view);
}
/** Where the chart picture lands on the screen: { x, y, w, h } in pixels. */
export function chartRect(view, out) {
  out.w = WORLD_W_M / view.mPerPx;
  out.h = WORLD_H_M / view.mPerPx;
  out.x = view.W / 2 - (view.cx + HALF_W_M) / view.mPerPx;
  out.y = view.H / 2 - (view.cz + HALF_H_M) / view.mPerPx;
  return out;
}
/** True when a world box touches the screen (with a margin in pixels): what is worth drawing. */
export function boxOnScreen(view, minX, minZ, maxX, maxZ, marginPx = 0) {
  const halfW = (view.W / 2 + marginPx) * view.mPerPx, halfH = (view.H / 2 + marginPx) * view.mPerPx;
  return maxX >= view.cx - halfW && minX <= view.cx + halfW && maxZ >= view.cz - halfH && minZ <= view.cz + halfH;
}

// ---------------------------------------------------------------------------------------------- picking

/**
 * The item nearest the screen point, no further than radiusPx away, or null. Items are anything with x and z in
 * world metres. An item may carry `bias` (pixels taken off its distance): a moving contact is harder to hit with
 * a thumb than a town, so it is given a head start.
 */
export function pickAt(view, px, py, items, radiusPx, count = items.length) {
  let best = null, bestD = radiusPx;
  for (let i = 0; i < count; i++) {
    const item = items[i];
    const sx = view.W / 2 + (item.x - view.cx) / view.mPerPx;
    const sy = view.H / 2 + (item.z - view.cz) / view.mPerPx;
    const d = Math.hypot(sx - px, sy - py);
    if (d > radiusPx) continue;
    const scored = d - (item.bias || 0);
    if (scored < bestD) {
      bestD = scored;
      best = item;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------- labels

/** Which towns are named at this zoom at all: cities always, towns and villages as the map comes closer. */
export function townShown(town, view) {
  if (town.size >= 3) return true;
  if (town.size === 2) return view.mPerPx <= TOWN_ZOOM_M_PER_PX;
  return view.mPerPx <= VILLAGE_ZOOM_M_PER_PX;
}
const DEFAULT_CHAR_W = 0.6;              // a letter's width as a share of the font size, when nobody can measure
const defaultMeasure = (text, fontPx) => text.length * fontPx * DEFAULT_CHAR_W;
// where a label may sit round its mark, in the order tried: right, left, above, below, the corners, then the
// same a little further out (where towns, bases and ports crowd each other): [side, up or down, extra pixels]
const SPOTS = [
  [1, 0, 0], [-1, 0, 0], [0, -1, 0], [0, 1, 0], [1, -1, 0], [1, 1, 0], [-1, -1, 0], [-1, 1, 0],
  [1, 0, 13], [-1, 0, 13], [0, -1, 13], [0, 1, 13], [1, -1, 9], [1, 1, 9], [-1, -1, 9], [-1, 1, 9],
];

/** True when the box (x, y, w, h) touches one of the first `count` boxes of the list. */
export function overlaps(boxes, count, x, y, w, h) {
  for (let i = 0; i < count; i++) {
    const b = boxes[i];
    if (x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y) return true;
  }
  return false;
}
/**
 * Label declutter. items: [{ text | name, x, z (world), rank (higher first; default: the town's size), fontPx,
 * r (the mark's radius in pixels) }]. Returns the labels that fit without touching each other or any box in
 * options.taken ([{ x, y, w, h }] in screen pixels, e.g. the symbols themselves): [{ item, x, y, w, h, spot }],
 * x, y the top left of the text box. Higher ranks are placed first, so cities win over villages.
 *   options: { count, measure(text, fontPx) -> width, taken, takenCount, out (an array to refill), padPx }
 */
export function placeLabels(items, view, options = {}) {
  const count = options.count == null ? items.length : options.count;
  const measure = options.measure || defaultMeasure;
  const pad = options.padPx == null ? 3 : options.padPx;
  const out = options.out || [];
  const boxes = placeLabels.boxes;
  let boxCount = 0;
  const seed = options.taken || [];
  const seedCount = options.takenCount == null ? seed.length : options.takenCount;
  for (let i = 0; i < seedCount; i++) boxCount = pushBox(boxes, boxCount, seed[i].x, seed[i].y, seed[i].w, seed[i].h);
  const order = placeLabels.order;
  order.length = 0;
  for (let i = 0; i < count; i++) order.push(i);
  order.sort((a, b) => rankOf(items[b]) - rankOf(items[a]) || a - b);
  let placed = 0;
  for (let n = 0; n < order.length; n++) {
    const item = items[order[n]];
    const sx = view.W / 2 + (item.x - view.cx) / view.mPerPx;
    const sy = view.H / 2 + (item.z - view.cz) / view.mPerPx;
    if (sx < -40 || sy < -20 || sx > view.W + 40 || sy > view.H + 20) continue;
    const fontPx = item.fontPx || 11;
    const w = measure(item.text || item.name, fontPx) + pad * 2, h = fontPx + pad * 2;
    const near = (item.r == null ? 4 : item.r) + 3;
    for (let s = 0; s < SPOTS.length; s++) {
      const ox = SPOTS[s][0], oy = SPOTS[s][1], r = near + SPOTS[s][2];
      const x = ox > 0 ? sx + r : ox < 0 ? sx - r - w : sx - w / 2;
      const y = oy > 0 ? sy + r : oy < 0 ? sy - r - h : sy - h / 2;
      if (x < 2 || y < 2 || x + w > view.W - 2 || y + h > view.H - 2) continue;
      if (overlaps(boxes, boxCount, x, y, w, h)) continue;
      boxCount = pushBox(boxes, boxCount, x, y, w, h);
      const label = out[placed] || (out[placed] = { item: null, x: 0, y: 0, w: 0, h: 0, spot: 0 });
      label.item = item;
      label.x = x;
      label.y = y;
      label.w = w;
      label.h = h;
      label.spot = s;
      placed++;
      break;
    }
  }
  out.length = placed;
  return out;
}
placeLabels.boxes = [];                  // scratch kept between calls so a frame makes no garbage
placeLabels.order = [];
const rankOf = item => (item.rank == null ? item.size || 0 : item.rank);
function pushBox(boxes, count, x, y, w, h) {
  const box = boxes[count] || (boxes[count] = { x: 0, y: 0, w: 0, h: 0 });
  box.x = x;
  box.y = y;
  box.w = w;
  box.h = h;
  return count + 1;
}

// ---------------------------------------------------------------------------------------------- graticule, scale

/** The spacing of the latitude/longitude grid at this zoom, in degrees. */
export const graticuleStepDeg = view => (view.mPerPx <= GRATICULE_FINE_M_PER_PX ? 0.25 : 0.5);

/**
 * The grid lines that cross the screen. Fills out.lons and out.lats (degrees) and out.step; the caller turns them
 * into world metres with geo.lonToX / latToZ. Lines stop at the map box: there is no chart beyond it.
 */
export function graticule(view, out = { lons: [], lats: [], step: 0.5 }) {
  const step = graticuleStepDeg(view);
  const halfW = view.W * view.mPerPx / 2, halfH = view.H * view.mPerPx / 2;
  const lonA = Math.max(BOX.lon0, xToLon(view.cx - halfW)), lonB = Math.min(BOX.lon1, xToLon(view.cx + halfW));
  const latA = Math.max(BOX.lat0, zToLat(view.cz + halfH)), latB = Math.min(BOX.lat1, zToLat(view.cz - halfH));
  out.step = step;
  out.lons.length = 0;
  out.lats.length = 0;
  for (let k = Math.ceil(lonA / step - 1e-9); k * step <= lonB + 1e-9; k++) out.lons.push(k * step);
  for (let k = Math.ceil(latA / step - 1e-9); k * step <= latB + 1e-9; k++) out.lats.push(k * step);
  return out;
}
/** "31°30′E", "46°45′N": degrees and whole minutes. */
export function formatDeg(deg, positive, negative) {
  const total = Math.round(Math.abs(deg) * 60);
  const minutes = total % 60;
  return `${Math.floor(total / 60)}°${minutes < 10 ? '0' : ''}${minutes}′${deg >= 0 ? positive : negative}`;
}
export const formatLon = lon => formatDeg(lon, 'E', 'W');
export const formatLat = lat => formatDeg(lat, 'N', 'S');
/** A world point as "46°37′N 31°33′E". */
export const formatPosition = (x, z) => `${formatLat(zToLat(z))} ${formatLon(xToLon(x))}`;

const NICE_STEPS = [1, 2, 5];
/** A scale bar no longer than maxPx: { m, px, label } with a round length (1, 2, 5 × a power of ten). */
export function scaleBar(view, maxPx, out = { m: 0, px: 0, label: '' }) {
  const maxM = Math.max(1, maxPx * view.mPerPx);
  const power = Math.pow(10, Math.floor(Math.log10(maxM)));
  let m = power;
  for (const step of NICE_STEPS) if (step * power <= maxM) m = step * power;
  out.m = m;
  out.px = m / view.mPerPx;
  out.label = m >= 1000 ? `${m / 1000} km` : `${m} m`;
  return out;
}

// ---------------------------------------------------------------------------------------------- distance, time

export const distanceM = (ax, az, bx, bz) => Math.hypot(bx - ax, bz - az);
/** Compass bearing in degrees (0 north, 90 east) from a to b. */
export const bearingDeg = (ax, az, bx, bz) => headingDeg(bx - ax, bz - az);
const MIN_ETA_SPEED_MS = 1;
/** Seconds to cover a distance at a speed; Infinity when standing still. */
export function etaSeconds(distance, speedMs) {
  return speedMs > MIN_ETA_SPEED_MS ? distance / speedMs : Infinity;
}
/** "2:45", "1:02:07", or "--:--" when there is no telling. */
export function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
  const two = n => (n < 10 ? '0' : '') + n;
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}
/** "850 m", "12.4 km", "128 km". */
export function formatKm(m) {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  if (m < 100000) return `${(m / 1000).toFixed(1)} km`;
  return `${Math.round(m / 1000)} km`;
}
export const formatBearing = deg => `${String(Math.round(deg) % 360).padStart(3, '0')}°`;
/** The clock on the wall from the state's hour of the day (a decimal) : "19:24". */
export function formatHour(hour) {
  const minutes = Math.round((((hour % 24) + 24) % 24) * 60) % 1440;
  const m = minutes % 60;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${m < 10 ? '0' : ''}${m}`;
}

/** The nearest base that is open at time t (closedUntil <= t), or null. */
export function nearestOpenBase(bases, x, z, t) {
  let best = null, bestD = Infinity;
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    if ((base.closedUntil || 0) > t) continue;
    const d = Math.hypot(base.x - x, base.z - z);
    if (d < bestD) {
      bestD = d;
      best = base;
    }
  }
  return best;
}

// ------------------------------------------------------------------- stand-ins for the simulation's selectors
// model/sim.js exports threatRings, interceptPoint and rangeLeftM; the map uses those when they are there. These
// do the same job from the plain state, so the map also works (and can be tested) without the simulation.

/** Air defence the player knows about: [{ id, kind, name, x, z, rangeM, sam: 'radar' | 'ir' }]. */
export function knownThreatRings(state, out = []) {
  out.length = 0;
  for (const ent of state.ents) {
    if (ent.side !== 'ru' || !ent.alive || !ent.seen || ent.cls === 'air') continue;
    const spec = GROUND[ent.kind];
    if (!spec || !spec.sam) continue;
    out.push({ id: ent.id, kind: ent.kind, name: spec.name, x: ent.x, z: ent.z, rangeM: spec.rangeM, sam: spec.sam });
  }
  return out;
}
/**
 * Where a chaser at `speedMs` flying straight meets a target that holds its heading and speed: { x, z, t }, or
 * null when it cannot be caught. Flat: heights are left out.
 */
export function interceptAt(fromX, fromZ, speedMs, ent, out = { x: 0, z: 0, t: 0 }) {
  const vx = Math.sin(ent.yaw) * ent.speed, vz = -Math.cos(ent.yaw) * ent.speed;
  const px = ent.x - fromX, pz = ent.z - fromZ;
  const a = vx * vx + vz * vz - speedMs * speedMs;
  const b = 2 * (px * vx + pz * vz);
  const c = px * px + pz * pz;
  let t;
  if (Math.abs(a) < 1e-6) {
    t = b < 0 ? -c / b : -1;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const root = Math.sqrt(disc);
    const t1 = (-b - root) / (2 * a), t2 = (-b + root) / (2 * a);
    t = t1 > 0 && t2 > 0 ? Math.min(t1, t2) : Math.max(t1, t2);
  }
  if (!(t > 0)) return null;
  out.x = ent.x + vx * t;
  out.z = ent.z + vz * t;
  out.t = t;
  return out;
}
/** How far the fuel on board takes the helicopter at cruise, metres. */
export function fuelRangeM(state) {
  const burnLPerS = HELI.BURN_L_PER_S_CRUISE * HELI.FUEL_TIME_SCALE;
  return Math.max(0, state.heli.fuelL) / burnLPerS * HELI.CRUISE_SPEED_MS;
}

// ---------------------------------------------------------------------------------------------- vector layers

const CHUNK_POINTS = 48;                 // long lines are cut into pieces this long so each can be skipped when off screen

function chunkLine(points, into) {
  for (let start = 0; start < points.length / 2 - 1; start += CHUNK_POINTS - 1) {
    const end = Math.min(points.length / 2, start + CHUNK_POINTS);
    const pts = points.slice(start * 2, end * 2);
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      if (pts[i] < minX) minX = pts[i];
      if (pts[i] > maxX) maxX = pts[i];
      if (pts[i + 1] < minZ) minZ = pts[i + 1];
      if (pts[i + 1] > maxZ) maxZ = pts[i + 1];
    }
    into.push({ pts, minX, minZ, maxX, maxZ });
  }
}
function lonLatToChunks(polylines) {
  const chunks = [];
  for (const line of polylines || []) {
    const points = new Float32Array(line.length * 2);
    for (let i = 0; i < line.length; i++) {
      points[i * 2] = lonToX(line[i][0]);
      points[i * 2 + 1] = latToZ(line[i][1]);
    }
    chunkLine(points, chunks);
  }
  return chunks;
}
/** The edge of the held ground as it is now, in the pieces of prepareLines: { front, rear }. */
export function frontLines(map) {
  const out = { front: [], rear: [] }, near = contactZone(map), isFront = (x, z) => near[cellIndex(x, z)] > CONTACT_SHARE;
  for (const line of contourLines(map.layers[COVER.occupied], 127.5, 6)) splitLine(simplifyLine(line, FRONT_SIMPLIFY_M), isFront, out.front, out.rear);
  return out;
}
const PIECE = 64;                        // cells
/** Which pieces of the chart have to be painted anew when the held ground was `was` and is `now`: [{ x, z, w, h }] in cells, and `was` brought up to date. others: cells that have to be painted anew for another reason (renewContact). */
export function movedPieces(was, now, others = []) {
  const across = Math.ceil(GRID_W / PIECE), down = Math.ceil(GRID_H / PIECE), touched = new Uint8Array(across * down), out = [];
  const touch = (r, c) => {
    // (the glow of the line reaches into the next piece)
    for (let pr = Math.max(0, r - GLOW_PAD) / PIECE | 0; pr <= Math.min(GRID_H - 1, r + GLOW_PAD) / PIECE | 0; pr++) for (let pc = Math.max(0, c - GLOW_PAD) / PIECE | 0; pc <= Math.min(GRID_W - 1, c + GLOW_PAD) / PIECE | 0; pc++) touched[pr * across + pc] = 1;
  };
  for (let r = 0, i = 0; r < GRID_H; r++) for (let c = 0; c < GRID_W; c++, i++) if (was[i] !== now[i]) { was[i] = now[i]; touch(r, c); }
  for (const i of others) touch(Math.floor(i / GRID_W), i % GRID_W);
  for (let pr = 0; pr < down; pr++) for (let pc = 0; pc < across; pc++) {
    if (!touched[pr * across + pc]) continue;
    let end = pc + 1;
    while (end < across && touched[pr * across + end]) end++;
    out.push({ x: pc * PIECE, z: pr * PIECE, w: Math.min(GRID_W, end * PIECE) - pc * PIECE, h: Math.min(GRID_H, (pr + 1) * PIECE) - pr * PIECE });
    pc = end;
  }
  return out;
}
/**
 * Everything the map draws as lines, ready to stroke: world metres in short pieces, each with its bounding box.
 *   lines: data/lines.json { roads: [[[lon, lat], ...]], rails: [...] }
 *   map:   optional; with it the front line (`front`), the rest of the held ground's edge (`rear`) and the coast
 *          are traced from the grid, so they stay sharp zoomed in
 * -> { roads, rails, front, rear, coast, coastFar }: arrays of { pts: Float32Array [x, z, x, z, ...], minX, minZ, maxX, maxZ }
 */
export function prepareLines(lines, map) {
  const out = { roads: lonLatToChunks(lines && lines.roads), rails: lonLatToChunks(lines && lines.rails), front: [], rear: [], coast: [], coastFar: [] };
  if (map) {
    Object.assign(out, frontLines(map));
    for (const line of contourLines(map.layers[COVER.water], 127.5, COAST_MIN_POINTS)) {
      chunkLine(simplifyLine(line, COAST_SIMPLIFY_M), out.coast);
      if (line.length / 2 >= COAST_FAR_MIN_POINTS) chunkLine(simplifyLine(line, COAST_FAR_SIMPLIFY_M), out.coastFar);
    }
  }
  return out;
}
const FRONT_SIMPLIFY_M = 45;
const COAST_SIMPLIFY_M = 35, COAST_MIN_POINTS = 26;          // the coast for close views: ponds smaller than this are left to the chart
const COAST_FAR_SIMPLIFY_M = 150, COAST_FAR_MIN_POINTS = 40; // and a lighter copy for when the whole map is on the screen
const CONTACT_REACH_CELLS = 64;          // the edge of held ground is "the front" where free land lies within about 16 km (the estuary's width)
const CONTACT_SHARE = 0.004;
const MAINLAND_MIN_CELLS = 5000;         // about 80 square kilometres in one piece

function cellIndex(x, z) {
  let c = Math.floor((x + HALF_W_M) / CELL_X_M), r = Math.floor((z + HALF_H_M) / CELL_Z_M);
  c = c < 0 ? 0 : c > GRID_W - 1 ? GRID_W - 1 : c;
  r = r < 0 ? 0 : r > GRID_H - 1 ? GRID_H - 1 : r;
  return r * GRID_W + c;
}
/** Clears every connected piece of a 0/1 field that has fewer than minCells cells. */
function dropSmallPieces(field, w, h, minCells) {
  const seen = new Uint8Array(field.length);
  const queue = new Int32Array(field.length);
  for (let start = 0; start < field.length; start++) {
    if (!field[start] || seen[start]) continue;
    let head = 0, tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    while (head < tail) {
      const i = queue[head++], c = i % w;
      if (c > 0 && field[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; queue[tail++] = i - 1; }
      if (c < w - 1 && field[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; queue[tail++] = i + 1; }
      if (i >= w && field[i - w] && !seen[i - w]) { seen[i - w] = 1; queue[tail++] = i - w; }
      if (i < w * (h - 1) && field[i + w] && !seen[i + w]) { seen[i + w] = 1; queue[tail++] = i + w; }
    }
    if (tail >= minCells) continue;
    for (let k = 0; k < tail; k++) field[queue[k]] = 0;
  }
}
const contactZones = new WeakMap();
/**
 * For every cell, how much free (not held, not water) land lies around it: above CONTACT_SHARE the edge of the
 * held ground there faces the other army and is drawn as the front line; elsewhere it is only the held coast,
 * far in the rear, and is drawn quietly. Kept per map: the chart and the vector layer both ask.
 */
function contactZone(map) {
  let zone = contactZones.get(map);
  if (zone) return zone.near;
  const n = GRID_W * GRID_H;
  const held = map.layers[COVER.occupied], water = map.layers[COVER.water];
  zone = new Float32Array(n);
  const scratch = new Float32Array(n);
  for (let i = 0; i < n; i++) zone[i] = held[i] <= 127 && water[i] <= 127 ? 1 : 0;
  // first drop the odd pieces (a beach or an island the held-ground picture misses): only the mainland counts
  dropSmallPieces(zone, GRID_W, GRID_H, MAINLAND_MIN_CELLS);
  blurField(zone, scratch, GRID_W, GRID_H, CONTACT_REACH_CELLS);
  contactZones.set(map, { near: zone, held: held.slice() });
  return zone;
}
const CONTACT_OLD_CELLS = 500;           // so much ground has to change hands before it can matter which edge faces the other army
/** Works that out anew when the line has moved far since it was. Returns the cells along the edge that are another kind now. */
export function renewContact(map) {
  const was = contactZones.get(map), held = map.layers[COVER.occupied], cells = [];
  if (!was) return cells;
  let changed = 0;
  for (let i = 0; i < held.length; i++) if ((held[i] > 127) !== (was.held[i] > 127)) changed++;
  if (changed < CONTACT_OLD_CELLS) return cells;
  contactZones.delete(map);
  const near = contactZone(map);
  for (let i = GRID_W; i < held.length - GRID_W; i++) {
    if (held[i] <= 127 || (near[i] > CONTACT_SHARE) === (was.near[i] > CONTACT_SHARE)) continue;
    if (held[i - 1] <= 127 || held[i + 1] <= 127 || held[i - GRID_W] <= 127 || held[i + GRID_W] <= 127) cells.push(i);
  }
  return cells;
}

/** The contours of a grid layer as polylines in world metres; lines of fewer than minPoints points are dropped. */
function contourLines(field, level, minPoints) {
  const lines = [];
  for (const line of traceContours(field, GRID_W, GRID_H, level)) {
    if (line.length / 2 < minPoints) continue;
    for (let i = 0; i < line.length; i += 2) {
      line[i] = (line[i] + 0.5) * CELL_X_M - HALF_W_M;
      line[i + 1] = (line[i + 1] + 0.5) * CELL_Z_M - HALF_H_M;
    }
    lines.push(line);
  }
  return lines;
}
/** Cuts a line where `test(x, z)` changes: the stretches that pass go to `hot`, the rest to `cold`. */
function splitLine(line, test, hot, cold) {
  const n = line.length / 2;
  let start = 0, state = test(line[0], line[1]);
  for (let i = 1; i <= n; i++) {
    const here = i < n ? test(line[i * 2], line[i * 2 + 1]) : !state;
    if (here === state) continue;
    const end = Math.min(n, i + 1);                            // share the point where it changes, so there is no gap
    if (end - start >= 2) chunkLine(line.slice(start * 2, end * 2), state ? hot : cold);
    start = i;
    state = here;
  }
}

/**
 * Marching squares: the lines where a grid of numbers (w × h, row by row) crosses `level`. Returns polylines as
 * Float32Array [col, row, col, row, ...] in grid units (a sample sits at whole numbers); a closed line repeats
 * its first point at the end.
 */
export function traceContours(field, w, h, level) {
  // A crossing lies on a grid edge; an edge is named by a number: 2 × (index of its upper/left sample) + (0: the
  // edge runs east, 1: it runs south). Each cell joins two (or four) of its edges' crossings.
  const segA = [], segB = [];
  for (let r = 0; r < h - 1; r++) {
    for (let c = 0; c < w - 1; c++) {
      const i = r * w + c;
      const code = (field[i] > level ? 1 : 0) | (field[i + 1] > level ? 2 : 0) | (field[i + w + 1] > level ? 4 : 0) | (field[i + w] > level ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const top = i * 2, left = i * 2 + 1, right = (i + 1) * 2 + 1, bottom = (i + w) * 2;
      switch (code) {
        case 1: case 14: segA.push(left); segB.push(top); break;
        case 2: case 13: segA.push(top); segB.push(right); break;
        case 4: case 11: segA.push(right); segB.push(bottom); break;
        case 8: case 7: segA.push(bottom); segB.push(left); break;
        case 3: case 12: segA.push(left); segB.push(right); break;
        case 6: case 9: segA.push(top); segB.push(bottom); break;
        case 5: segA.push(left); segB.push(top); segA.push(right); segB.push(bottom); break;
        default: segA.push(top); segB.push(right); segA.push(bottom); segB.push(left); break;   // 10
      }
    }
  }
  // which segments meet at each edge (at most two)
  const first = new Map(), second = new Map();
  const note = (edge, seg) => {
    if (first.has(edge)) second.set(edge, seg);
    else first.set(edge, seg);
  };
  for (let s = 0; s < segA.length; s++) {
    note(segA[s], s);
    note(segB[s], s);
  }
  const other = (edge, seg) => {
    const a = first.get(edge);
    return a !== seg ? a : second.has(edge) ? second.get(edge) : -1;
  };
  const used = new Uint8Array(segA.length);
  const pointOf = (edge, into) => {
    const i = edge >> 1, j = edge & 1 ? i + w : i + 1;
    const a = field[i], b = field[j];
    const t = a === b ? 0.5 : (level - a) / (b - a);
    const c = i % w, r = (i - c) / w;
    into.push(edge & 1 ? c : c + t, edge & 1 ? r + t : r);
  };
  const walk = (seg, fromEdge, into) => {
    // follows the chain away from `fromEdge` until it ends or closes
    let edge = fromEdge;
    for (;;) {
      const next = segA[seg] === edge ? segB[seg] : segA[seg];
      pointOf(next, into);
      const following = other(next, seg);
      if (following < 0 || used[following]) return;
      used[following] = 1;
      seg = following;
      edge = next;
    }
  };
  const lines = [];
  for (let s = 0; s < segA.length; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const forward = [];
    pointOf(segA[s], forward);
    walk(s, segA[s], forward);
    const back = [];
    const before = other(segA[s], s);
    if (before >= 0 && !used[before]) {
      used[before] = 1;
      walk(before, segA[s], back);
    }
    const line = new Float32Array(back.length + forward.length);
    for (let i = 0, n = back.length / 2; i < n; i++) {
      line[i * 2] = back[(n - 1 - i) * 2];
      line[i * 2 + 1] = back[(n - 1 - i) * 2 + 1];
    }
    line.set(forward, back.length);
    lines.push(line);
  }
  return lines;
}

/** Douglas-Peucker: drops the points of [x, z, x, z, ...] that lie closer than `tolerance` to the line without them. */
export function simplifyLine(points, tolerance) {
  const n = points.length / 2;
  if (n <= 2) return points;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [0, n - 1];
  while (stack.length) {
    const b = stack.pop(), a = stack.pop();
    const ax = points[a * 2], az = points[a * 2 + 1];
    const dx = points[b * 2] - ax, dz = points[b * 2 + 1] - az;
    const lengthSq = dx * dx + dz * dz;
    let worst = -1, worstD = tolerance * tolerance;
    for (let i = a + 1; i < b; i++) {
      const px = points[i * 2] - ax, pz = points[i * 2 + 1] - az;
      let t = lengthSq > 0 ? (px * dx + pz * dz) / lengthSq : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = px - dx * t, ez = pz - dz * t;
      const d = ex * ex + ez * ez;
      if (d > worstD) {
        worstD = d;
        worst = i;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push(a, worst, worst, b);
    }
  }
  let count = 0;
  for (let i = 0; i < n; i++) count += keep[i];
  const out = new Float32Array(count * 2);
  for (let i = 0, j = 0; i < n; i++) {
    if (!keep[i]) continue;
    out[j++] = points[i * 2];
    out[j++] = points[i * 2 + 1];
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- the chart

// The palette of the chart: a dark moving-map display. [red, green, blue], 0..255.
const LAND = [35, 41, 39];               // steppe and anything the cover data does not name
const FIELDS = [42, 47, 37];             // cropland: a muted olive
const FOREST = [22, 47, 34];
const TOWN = [110, 99, 86];              // warm grey
const TOWN_GLOW = [70, 52, 26];          // what a town adds to the ground round it
const WETLAND = [26, 55, 53];            // reeds: teal-olive
const SAND = [136, 128, 100];
const SEA_DEEP = [6, 13, 23];
const SEA_MID = [10, 23, 37];
const SEA_SHALLOW = [22, 47, 64];
const COAST = [122, 156, 168];
const HELD = [124, 30, 28];              // Russian-held ground: what it is tinted towards
const HELD_HATCH = [214, 62, 50];
const FRONT = [255, 84, 66];
const FRONT_GLOW = [255, 48, 30];

const RELIEF_EXAGGERATION = 9;           // the land is flat (0 to 150 m): slopes are steepened this much for the eye
const RELIEF_STRENGTH = 0.8;
const LIGHT = [-0.56, 0.61, -0.56];      // from the north-west, 38 degrees up: the way printed maps are lit
const HELD_TINT = 0.27, HELD_TINT_WATER = 0.13, HATCH_TINT = 0.34;
const HATCH_PERIOD_PX = 6;
const COAST_LINE = 0.34;                 // the baked coastline is kept soft: the sharp one is drawn as a vector over it
const FRONT_LINE = 0.8;
const REAR_EDGE_TINT = 0.4;              // the held ground's edge away from the front: a quiet outline
const TOWN_GLOW_RADIUS = 5, FRONT_GLOW_RADIUS = 4;
const SHALLOW_STEPS = 10, MID_STEPS = 80;   // how fast the shallows fade, in steps of the shore-distance layer (40 m)

/** A soft blur of a w × h field (two box passes each way), in place, with `scratch` as the other buffer. */
function blurField(field, scratch, w, h, radius) {
  const size = radius * 2 + 1;
  for (let pass = 0; pass < 2; pass++) {
    for (let r = 0; r < h; r++) {
      const row = r * w;
      let sum = 0;
      for (let c = -radius; c <= radius; c++) sum += field[row + (c < 0 ? 0 : c > w - 1 ? w - 1 : c)];
      for (let c = 0; c < w; c++) {
        scratch[row + c] = sum / size;
        const out = c - radius, into = c + radius + 1;
        sum += field[row + (into > w - 1 ? w - 1 : into)] - field[row + (out < 0 ? 0 : out)];
      }
    }
    // down the columns, but walked row by row (a running sum per column) so memory is read in order
    const sums = new Float32Array(w);
    for (let r = -radius; r <= radius; r++) {
      const row = (r < 0 ? 0 : r > h - 1 ? h - 1 : r) * w;
      for (let c = 0; c < w; c++) sums[c] += scratch[row + c];
    }
    for (let r = 0; r < h; r++) {
      const row = r * w;
      const out = (r - radius < 0 ? 0 : r - radius) * w, into = (r + radius + 1 > h - 1 ? h - 1 : r + radius + 1) * w;
      for (let c = 0; c < w; c++) {
        field[row + c] = sums[c] / size;
        sums[c] += scratch[into + c] - scratch[out + c];
      }
    }
  }
}

/** So far beyond a cell a glow is made of (two passes of the wider one). */
const GLOW_PAD = 2 * Math.max(TOWN_GLOW_RADIUS, FRONT_GLOW_RADIUS) + 2;
/** The colour of open water for each value of the shore-distance layer: 256 × [r, g, b]. */
function seaColours() {
  const table = new Float32Array(256 * 3);
  for (let steps = 0; steps < 256; steps++) {
    const shallow = Math.exp(-steps / SHALLOW_STEPS), mid = Math.exp(-steps / MID_STEPS);
    for (let k = 0; k < 3; k++) {
      table[steps * 3 + k] = SEA_DEEP[k] + (SEA_MID[k] - SEA_DEEP[k]) * mid + (SEA_SHALLOW[k] - SEA_MID[k]) * shallow;
    }
  }
  return table;
}

/**
 * Paints the chart into `rgba` (CHART_W × CHART_H × 4 bytes, one pixel per grid cell, row 0 north): shaded relief,
 * land cover, water with lighter shallows, the coastline, Russian-held ground hatched red and the front line.
 * box: only a piece of it, { x, z, w, h } in cells; rgba is then w × h × 4 bytes.
 */
export function shadeChart(map, rgba, box = null) {
  // the glows reach over the edge of a piece: they are worked out on a window that is wider all round by as much as they can
  const x0 = box ? box.x : 0, z0 = box ? box.z : 0, x1 = box ? box.x + box.w : GRID_W, z1 = box ? box.z + box.h : GRID_H;
  const wx = Math.max(0, x0 - GLOW_PAD), wz = Math.max(0, z0 - GLOW_PAD), ww = Math.min(GRID_W, x1 + GLOW_PAD) - wx, wh = Math.min(GRID_H, z1 + GLOW_PAD) - wz;
  const w = GRID_W, h = GRID_H, n = ww * wh;
  const height = map.h, depth = map.shoreDepth;
  const water = map.layers[COVER.water], trees = map.layers[COVER.trees], built = map.layers[COVER.built];
  const crop = map.layers[COVER.crop], wetland = map.layers[COVER.wetland], sand = map.layers[COVER.sand];
  const held = map.layers[COVER.occupied];
  const sea = seaColours();
  const near = contactZone(map);

  // the glow of towns, and the glow of the front: both are blurred copies of a mask
  const scratch = new Float32Array(n);
  const townGlow = new Float32Array(n);
  for (let r = 0; r < wh; r++) for (let c = 0, i = (wz + r) * w + wx; c < ww; c++) townGlow[r * ww + c] = built[i + c] / 255;
  blurField(townGlow, scratch, ww, wh, TOWN_GLOW_RADIUS);
  const edge = new Uint8Array(n);        // 1: the held ground's edge in the rear, 2: the front
  const frontGlow = new Float32Array(n);
  for (let r = wz; r < wz + wh; r++) {
    for (let c = wx; c < wx + ww; c++) {
      const i = r * w + c, k = (r - wz) * ww + c - wx;
      const mine = held[i] > 127;
      if (!mine) continue;                                     // the line is one cell wide, on the held side
      const border = (c > 0 && held[i - 1] <= 127) || (c < w - 1 && held[i + 1] <= 127) || (r > 0 && held[i - w] <= 127) || (r < h - 1 && held[i + w] <= 127);
      if (!border) continue;
      const isFront = near[i] > CONTACT_SHARE;
      edge[k] = isFront ? 2 : 1;
      frontGlow[k] = isFront ? 1 : 0;
    }
  }
  blurField(frontGlow, scratch, ww, wh, FRONT_GLOW_RADIUS);

  const flat = LIGHT[1];
  for (let r = z0; r < z1; r++) {
    const up = r > 0 ? -w : 0, down = r < h - 1 ? w : 0;
    const spanZ = ((down - up) / w || 1) * CELL_Z_M;
    for (let c = x0; c < x1; c++) {
      const i = r * w + c, k = (r - wz) * ww + c - wx, o = ((r - z0) * (x1 - x0) + c - x0) * 4;
      const share = water[i] / 255, heldShare = held[i] / 255;
      let red, green, blue;
      if (share >= 1 && heldShare <= 0 && !edge[k] && frontGlow[k] < 0.004) {
        // open water: most of the sea, straight from the table
        const s = depth[i] * 3;
        rgba[o] = sea[s];
        rgba[o + 1] = sea[s + 1];
        rgba[o + 2] = sea[s + 2];
        rgba[o + 3] = 255;
        continue;
      }
      const west = c > 0 ? -1 : 0, east = c < w - 1 ? 1 : 0;
      // land colour: the cover shares mixed, what is left over is plain steppe
      const fTrees = trees[i] / 255, fBuilt = built[i] / 255, fCrop = crop[i] / 255, fWet = wetland[i] / 255, fSand = sand[i] / 255;
      const named = fTrees + fBuilt + fCrop + fWet + fSand;
      const scale = named > 1 ? 1 / named : 1, rest = named > 1 ? 0 : 1 - named;
      red = LAND[0] * rest + (FIELDS[0] * fCrop + FOREST[0] * fTrees + TOWN[0] * fBuilt + WETLAND[0] * fWet + SAND[0] * fSand) * scale;
      green = LAND[1] * rest + (FIELDS[1] * fCrop + FOREST[1] * fTrees + TOWN[1] * fBuilt + WETLAND[1] * fWet + SAND[1] * fSand) * scale;
      blue = LAND[2] * rest + (FIELDS[2] * fCrop + FOREST[2] * fTrees + TOWN[2] * fBuilt + WETLAND[2] * fWet + SAND[2] * fSand) * scale;
      // relief: the slope against the light
      const slopeX = (height[i + east] - height[i + west]) / ((east - west || 1) * CELL_X_M) * RELIEF_EXAGGERATION;
      const slopeZ = (height[i + down] - height[i + up]) / spanZ * RELIEF_EXAGGERATION;
      const lit = (-slopeX * LIGHT[0] + LIGHT[1] - slopeZ * LIGHT[2]) / Math.sqrt(slopeX * slopeX + 1 + slopeZ * slopeZ);
      let shade = 1 + (lit / flat - 1) * RELIEF_STRENGTH;
      shade = shade < 0.5 ? 0.5 : shade > 1.7 ? 1.7 : shade;
      shade *= 0.94 + height[i] * 0.0012;                      // higher ground a touch lighter
      const glow = townGlow[k];
      red = red * shade + TOWN_GLOW[0] * glow;
      green = green * shade + TOWN_GLOW[1] * glow;
      blue = blue * shade + TOWN_GLOW[2] * glow;
      // water: deep blue-black, lighter by the shore
      if (share > 0.02) {
        const s = depth[i] * 3;
        let t = (share - 0.3) / 0.4;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        red += (sea[s] - red) * t;
        green += (sea[s + 1] - green) * t;
        blue += (sea[s + 2] - blue) * t;
      }
      // Russian-held ground: a red cast and fine diagonal hatching
      if (heldShare > 0.02) {
        const tint = (share > 0.5 ? HELD_TINT_WATER : HELD_TINT) * heldShare;
        red += (HELD[0] - red) * tint;
        green += (HELD[1] - green) * tint;
        blue += (HELD[2] - blue) * tint;
        if ((c + r) % HATCH_PERIOD_PX === 0) {
          const hatch = HATCH_TINT * heldShare * (share > 0.5 ? 0.45 : 1);
          red += (HELD_HATCH[0] - red) * hatch;
          green += (HELD_HATCH[1] - green) * hatch;
          blue += (HELD_HATCH[2] - blue) * hatch;
        }
      }
      // the coastline: a crisp light line on the land side of where the water share crosses one half
      if (share <= 0.5 && ((water[i + west] > 127) || (water[i + east] > 127) || (water[i + up] > 127) || (water[i + down] > 127))) {
        const line = COAST_LINE + COAST_LINE * share;
        red += (COAST[0] - red) * line;
        green += (COAST[1] - green) * line;
        blue += (COAST[2] - blue) * line;
      }
      // the front line and its glow; the rest of the held ground's edge only a quiet outline
      const halo = frontGlow[k] * 2.2;
      if (halo > 0.01) {
        const k = (halo > 1 ? 1 : halo) * 0.42;
        red += FRONT_GLOW[0] * k;
        green += FRONT_GLOW[1] * k;
        blue += FRONT_GLOW[2] * k;
      }
      if (edge[k] === 2) {
        red += (FRONT[0] - red) * FRONT_LINE;
        green += (FRONT[1] - green) * FRONT_LINE;
        blue += (FRONT[2] - blue) * FRONT_LINE;
      } else if (edge[k] === 1) {
        red += (FRONT[0] - red) * REAR_EDGE_TINT;
        green += (FRONT[1] - green) * REAR_EDGE_TINT;
        blue += (FRONT[2] - blue) * REAR_EDGE_TINT;
      }
      rgba[o] = red > 255 ? 255 : red;
      rgba[o + 1] = green > 255 ? 255 : green;
      rgba[o + 2] = blue > 255 ? 255 : blue;
      rgba[o + 3] = 255;
    }
  }
  return rgba;
}
