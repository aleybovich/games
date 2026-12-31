// The tactical map (a full-screen moving-map display: the chart, bases, what to defend, known enemy air defence,
// contacts with their tracks, the helicopter with its fuel range and steering line) and the small heading-up
// radar scope of the flight HUD. Everything is painted on a 2D canvas; the rules of projection, picking and
// label fitting are in model/map-model.js. A pick on the map asks for steering with emit('cmd:nav', point).
import { WORDS } from '../model/words.js';
import { current } from '../model/region.js';
import * as sim from '../model/sim.js';
import { game } from '../game/state.js';
import { on, emit } from '../game/bus.js';
import { AIR, GROUND, HELI } from '../model/config.js';
import { TOWNS, ASSETS, BASES, LAUNCH_SITES, isPoint } from '../model/places.js';
import { feederOf, playTime, shutNote, siteFacts, whenLine } from '../model/front-words.js';
import { TWO_ROWS, describeTwo, ordersFor, paintAdvice, showAdvice, spots, spotterNote, suggested } from './map-orders.js';
import { POST_ROWS, convoyPoint, describePost, paintAttacks, paintGuards, paintPosts, paintSupply, postItems, postOf } from './map-front.js';
import { GUARDS } from '../model/guard-posts.js';
import { missionById } from '../model/missions.js';
import { CELL_X_M, CELL_Z_M, HALF_W_M, HALF_H_M, WORLD_W_M, WORLD_H_M, lonToX, latToZ } from '../model/geo.js';
import {
  CHART_W, CHART_H, createMapView, fit, resizeView, worldToScreen, screenToWorld, zoomAt, pan, centreOn, chartRect, boxOnScreen,
  pickAt, placeLabels, overlaps, townShown, graticule, formatLon, formatLat, formatPosition, scaleBar, distanceM, bearingDeg, etaSeconds,
  formatEta, formatKm, formatBearing, formatHour, nearestOpenBase, knownThreatRings, interceptAt, fuelRangeM, prepareLines, shadeChart, frontLines, movedPieces, renewContact,
} from '../model/map-model.js';
import { COVER } from '../model/mapdata.js';
import { endHere, isLost } from '../model/front-war.js';
import { standWords } from '../model/front-war-words.js';

const TAU = Math.PI * 2;

// ---- look
const C = {
  void: '#04070b', halo: 'rgba(3,7,11,.9)', ink: '#e8f1f0', muted: '#8fa4aa', dim: 'rgba(160,196,206,.5)',
  hud: '#8df0c8', blue: '#62b8ff', blueSoft: 'rgba(98,184,255,.55)', blueFaint: 'rgba(98,184,255,.3)', blueFill: 'rgba(8,24,44,.88)',
  red: '#ff5a4a', redSoft: 'rgba(255,90,74,.6)', redFaint: 'rgba(255,70,54,.07)', redFill: 'rgba(58,10,8,.88)', redText: '#ffb0a6',
  amber: '#ffb547', amberDim: 'rgba(255,181,71,.6)', amberFill: 'rgba(44,30,6,.88)', white: '#ffffff',
  grid: 'rgba(160,204,214,.085)', gridText: 'rgba(160,196,206,.58)', road: 'rgba(206,178,128,.4)', rail: 'rgba(176,184,196,.5)',
  coast: 'rgba(146,186,198,.62)', front: '#ff5e4c', frontGlow: 'rgba(255,60,40,.22)', rear: 'rgba(255,96,78,.4)',
  townRu: 'rgba(255,160,148,.72)', pill: 'rgba(5,12,19,.84)', scopeBack: 'rgba(3,9,13,.78)', scopeDim: 'rgba(3,9,13,.46)',
};
const FONT = { display: '"Chakra Petch","Inter",system-ui,sans-serif', mono: '"IBM Plex Mono","DejaVu Sans Mono",ui-monospace,monospace' };
const fontCache = new Map();
/** A canvas font string, kept so a frame does not build the same string again and again. */
function fontOf(weight, px, mono) {
  const key = weight * 1000 + Math.round(px * 4) + (mono ? 0.5 : 0);
  let font = fontCache.get(key);
  if (!font) {
    font = `${weight} ${px}px ${mono ? FONT.mono : FONT.display}`;
    fontCache.set(key, font);
  }
  return font;
}

// ---- how close the map must be before the small print appears (metres per pixel)
const TAG_ZOOM = 75;                     // contact tags
const UNIT_NAME_ZOOM = 55;               // names of ground units
const ASSET_NAME_ZOOM = 115;             // names of what is defended
const COAST_FINE_ZOOM = 110;             // closer than this the finely traced coast is drawn, further out the light one
const VECTOR_SECONDS = 60;               // a contact's velocity line shows where it will be in a minute
const HEIGHT_BASE_M = current().heightBaseM || 0;         // what the region's height picture leaves out: metres above the sea
const REACH_RING_M = 5000;               // the ring of the gun and missiles round the helicopter
const PICK_RADIUS_PX = 26;
const TRAIL_POINTS = 24, TRAIL_EVERY_S = 2.5;   // a minute of track behind every contact
const IDENTIFY_RANGE_M = 3000;           // closer than this the crew can tell a decoy from the real thing
const STRUCK_FLASH_S = 9;
const STEER_REFRESH_S = 1;               // how often the steering to a moving contact is worked out again
const WING_CLEAR_PX = 13;                // on the scope the second helicopter's mark is never nearer to the player's
const SCOPE_RANGES_M = [10000, 20000, 40000];
const SCOPE_LABELS = ['10 km', '20 km', '40 km'];

// ---- the state of the map screen (none of this is the simulation's business)
const view = createMapView();
const ui = {
  open: false, everOpened: false, follow: false, sel: null, steerEnt: 0, steerConvoy: 0, legendOpen: false,
  paintedAt: -1, infoAt: -1, pointers: new Map(), moved: false, pinch: 0, raf: 0,
};
const chrome = { top: 64 };              // how much of the top the title and the buttons cover
let canvas = null, g = null, W = 1, H = 1, ratio = 1;
let chart = null, layers = null, scopeChart = null;
const chartLevels = new WeakMap();       // chart canvas -> [full, half, quarter]: smaller copies for when it is drawn small
const struck = new Map();                // asset id -> the time (seconds) it was last hit, for the flash
const trails = { t: -1, sampleT: -1e9, steerT: -1e9, recs: new Map() };
const ringCache = { state: null, t: -1e9, list: [], own: [] };
const P = { x: 0, y: 0 }, Q = { x: 0, y: 0 }, WPT = { x: 0, z: 0 }, RECT = { x: 0, y: 0, w: 0, h: 0 };
const INTERCEPT = { x: 0, z: 0, t: 0, ok: true };
const GRID = { lons: [], lats: [], step: 0.5 };
const BAR = { m: 0, px: 0, label: '' };
const labelPool = [], labelOut = [], takenPool = [];
let labelCount = 0, takenCount = 0;
const widths = new Map();                // text -> its width at 10 px in the display font

// ---------------------------------------------------------------------------------------------- selectors

/**
 * Known air defence, from the simulation when it offers the selector: [{ id, x, z, rangeM, kind }]. Asked for
 * twice a second, not every frame: the simulation builds a new list each time.
 */
function ringsNow(state) {
  if (ringCache.state !== state || Math.abs(state.t - ringCache.t) > 0.5) {
    ringCache.state = state;
    ringCache.t = state.t;
    ringCache.list = sim.threatRings ? sim.threatRings(state) || [] : knownThreatRings(state, ringCache.own);
  }
  return ringCache.list;
}
/** 'radar', 'ir', or '' for a unit that has only guns: how its ring is drawn. */
function ringSam(ring) {
  if (ring.sam) return ring.sam;
  const spec = GROUND[ring.kind];
  return spec && spec.sam ? spec.sam : '';
}
/**
 * Where the helicopter would meet a contact: { x, z, t, ok }. ok false: it cannot be caught, and the point is
 * only where the contact is heading.
 */
function interceptNow(state, ent) {
  const heli = state.heli;
  if (sim.interceptPoint) {
    const point = sim.interceptPoint(heli, ent, state);
    if (!point) return null;
    INTERCEPT.x = point.x;
    INTERCEPT.z = point.z;
    INTERCEPT.t = point.t == null ? etaSeconds(distanceM(heli.x, heli.z, point.x, point.z), chaseSpeed(heli)) : point.t;
    INTERCEPT.ok = point.ok !== false;
    INTERCEPT.late = !!point.late;
    return INTERCEPT;
  }
  const own = interceptAt(heli.x, heli.z, chaseSpeed(heli), ent, INTERCEPT);
  if (own) INTERCEPT.ok = true;
  return own;
}
// A contact's velocity over the ground: the simulation keeps vx, vz; without them the heading and speed do.
const velX = ent => (ent.vx || ent.vz ? ent.vx : Math.sin(ent.yaw) * ent.speed);
const velZ = ent => (ent.vx || ent.vz ? ent.vz : -Math.cos(ent.yaw) * ent.speed);
const groundSpeed = ent => (ent.vx || ent.vz ? Math.hypot(ent.vx, ent.vz) : Math.abs(ent.speed));
const chaseSpeed = heli => Math.max(heli.speed, HELI.CRUISE_SPEED_MS);
const fuelRangeNow = state => (sim.rangeLeftM ? sim.rangeLeftM(state) : fuelRangeM(state));
const basesOf = state => (state && state.bases && state.bases.length ? state.bases : BASES);
const assetsOf = state => (state && state.assets && state.assets.length ? state.assets : ASSETS);
const specOf = ent => AIR[ent.kind] || GROUND[ent.kind] || null;
const isContact = ent => ent.side === 'ru' && ent.alive && ent.seen;

function entById(state, id) {
  const ents = state.ents;
  for (let i = 0; i < ents.length; i++) if (ents[i].id === id) return ents[i];
  return null;
}
function byId(list, id) {
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

// ---------------------------------------------------------------------------------------------- tracks

function trailOf(id) {
  let rec = trails.recs.get(id);
  if (!rec) {
    rec = { xs: new Float32Array(TRAIL_POINTS), zs: new Float32Array(TRAIL_POINTS), head: 0, n: 0, seenT: 0, known: false, tag: '', tagT: -1e9 };
    trails.recs.set(id, rec);
  }
  return rec;
}
/** Forgets every track: after a rewind the past drawn on the map would be a past that did not happen. */
export function clearTrails() {
  trails.recs.clear();
  trails.sampleT = -1e9;
  trails.steerT = -1e9;
}
/**
 * Keeps the track behind every air contact and the steering to a chased one up to date. Called from both
 * painters, so tracks are there when the map opens. Time running backwards means a rewind: the tracks go.
 */
export function trackContacts(state) {
  if (state.t < trails.t - 0.01) clearTrails();
  trails.t = state.t;
  if (state.t - trails.sampleT >= TRAIL_EVERY_S) {
    trails.sampleT = state.t;
    const heli = state.heli, ents = state.ents;
    for (let i = 0; i < ents.length; i++) {
      const ent = ents[i];
      if (ent.cls !== 'air' || !isContact(ent)) continue;
      const rec = trailOf(ent.id);
      rec.xs[rec.head] = ent.x;
      rec.zs[rec.head] = ent.z;
      rec.head = (rec.head + 1) % TRAIL_POINTS;
      if (rec.n < TRAIL_POINTS) rec.n++;
      rec.seenT = state.t;
      if (!rec.known && distanceM(heli.x, heli.z, ent.x, ent.z) < IDENTIFY_RANGE_M) rec.known = true;
    }
    for (const [id, rec] of trails.recs) if (state.t - rec.seenT > TRAIL_EVERY_S * 6) trails.recs.delete(id);
  }
  if (ui.steerEnt && state.t - trails.steerT >= STEER_REFRESH_S) steerToContact(state);
}
/** Steering to a moving contact follows it: the point asked for is where the two would meet now. */
function steerToContact(state) {
  trails.steerT = state.t;
  const ent = entById(state, ui.steerEnt);
  const auto = state.heli.auto;
  if (ent && ent.alive && !isContact(ent) && auto && auto.id === ent.id) return;         // off the radar for a moment
  if (!ent || !isContact(ent)) {
    ui.steerEnt = 0;
    emit('cmd:nav', null);
    return;
  }
  // one that cannot be caught is still steered at: ahead of it, where the simulation says it is going
  const meet = interceptNow(state, ent);
  const x = meet ? meet.x : ent.x, z = meet ? meet.z : ent.z;
  emit('cmd:nav', { x, z, name: contactName(ent), ent: ent.id });
}
/** What the crew calls a contact. A decoy looks like the drone it imitates until they have been close to it. */
function contactName(ent) {
  const spec = specOf(ent);
  if (!spec) return 'Contact';
  if (spec.decoy) {
    const rec = trails.recs.get(ent.id);
    if (!rec || !rec.known) return AIR.geran2.name;
  }
  return spec.name;
}
function tagOf(ent, state) {
  const rec = trailOf(ent.id);
  if (state.t - rec.tagT > 0.5 || state.t < rec.tagT) {
    rec.tagT = state.t;
    rec.tag = `${Math.round(groundSpeed(ent) * 3.6 / 5) * 5} km/h · ${Math.round(ent.y / 10) * 10} m`;
  }
  return rec.tag;
}
/** An asset was hit: it flashes on the map for a while. `time` is the painters' clock, seconds. */
export function noteImpact(assetId, time) {
  struck.set(assetId, time);
}

// ---------------------------------------------------------------------------------------------- the chart

/**
 * Renders the base chart once: a CHART_W × CHART_H canvas, one pixel per grid cell. `makeCanvas(w, h)` makes a
 * canvas (the browser: document.createElement; the test harness: node-canvas). Smaller copies are kept beside it
 * so the hatching and the coast do not shimmer when the whole map is on a phone's screen.
 */
export function renderChart(map, makeCanvas) {
  const full = makeCanvas(CHART_W, CHART_H);
  const ctx = full.getContext('2d');
  const image = ctx.createImageData(CHART_W, CHART_H);
  shadeChart(map, image.data);
  ctx.putImageData(image, 0, 0);
  const levels = [full];
  for (let k = 1; k <= 2; k++) {
    const small = makeCanvas(CHART_W >> k, CHART_H >> k);
    const sg = small.getContext('2d');
    sg.imageSmoothingEnabled = true;
    sg.drawImage(levels[k - 1], 0, 0, small.width, small.height);
    levels.push(small);
  }
  chartLevels.set(full, levels);
  return full;
}
// ---- the line moves (model/front-war.js): the chart and the line are brought up to date
let drawnHeld = null, drawnMark = 0, drawnAt = 0, drawnFor = null;
const REDRAW_S = 60;                       // in flight, for the scope, no more often than this
/** Paints what has changed since the chart was drawn. opened: the map is being opened: at once, as after a rewind or in another world. */
function followLine(map, sim, opened) {
  const now = sim ? sim.t : 0, war = sim && sim.front ? sim.front.ground : null, soon = opened || war !== drawnFor;
  drawnFor = war;
  if (!map || !chart || (map.heldMark || 0) === drawnMark || (!soon && now - drawnAt < REDRAW_S && now >= drawnAt)) return;
  const levels = chartLevels.get(chart);
  if (!drawnHeld || !levels) return;
  drawnMark = map.heldMark;
  drawnAt = now;
  const pieces = movedPieces(drawnHeld, map.layers[COVER.occupied], renewContact(map));
  if (!pieces.length) return;
  for (const piece of pieces) {
    const ctx = levels[0].getContext('2d'), image = ctx.createImageData(piece.w, piece.h);
    shadeChart(map, image.data, piece);
    ctx.putImageData(image, piece.x, piece.z);
    for (let k = 1; k < levels.length; k++) levels[k].getContext('2d').drawImage(levels[k - 1], piece.x >> (k - 1), piece.z >> (k - 1), piece.w >> (k - 1), piece.h >> (k - 1), piece.x >> k, piece.z >> k, piece.w >> k, piece.h >> k);
  }
  if (layers) Object.assign(layers, frontLines(map));
}
/** The copy of the chart to draw when one of its pixels covers `scale` screen pixels. */
function chartLevel(base, scale) {
  const levels = chartLevels.get(base);
  if (!levels) return 0;
  return scale < 0.3 ? 2 : scale < 0.6 ? 1 : 0;
}
function paintChart(ctx, v, base) {
  ctx.fillStyle = C.void;
  ctx.fillRect(0, 0, v.W, v.H);
  chartRect(v, RECT);
  if (base) {
    const level = chartLevel(base, RECT.w / CHART_W);
    const image = level ? chartLevels.get(base)[level] : base;
    const kx = RECT.w / image.width, ky = RECT.h / image.height;
    // only the part of the picture that is on the screen
    const sx0 = Math.max(0, Math.floor(-RECT.x / kx) - 1), sy0 = Math.max(0, Math.floor(-RECT.y / ky) - 1);
    const sx1 = Math.min(image.width, Math.ceil((v.W - RECT.x) / kx) + 1), sy1 = Math.min(image.height, Math.ceil((v.H - RECT.y) / ky) + 1);
    if (sx1 > sx0 && sy1 > sy0) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(image, sx0, sy0, sx1 - sx0, sy1 - sy0, RECT.x + sx0 * kx, RECT.y + sy0 * ky, (sx1 - sx0) * kx, (sy1 - sy0) * ky);
    }
  }
  ctx.strokeStyle = 'rgba(160,204,214,.28)';
  ctx.lineWidth = 1;
  ctx.strokeRect(Math.round(RECT.x) - 0.5, Math.round(RECT.y) - 0.5, Math.round(RECT.w) + 1, Math.round(RECT.h) + 1);
}

// ---------------------------------------------------------------------------------------------- map layers

function strokeChunks(ctx, v, chunks) {
  const k = 1 / v.mPerPx, ox = v.W / 2 - v.cx * k, oy = v.H / 2 - v.cz * k;
  ctx.beginPath();
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    if (!boxOnScreen(v, chunk.minX, chunk.minZ, chunk.maxX, chunk.maxZ, 8)) continue;
    const pts = chunk.pts;
    ctx.moveTo(pts[0] * k + ox, pts[1] * k + oy);
    for (let j = 2; j < pts.length; j += 2) ctx.lineTo(pts[j] * k + ox, pts[j + 1] * k + oy);
  }
  ctx.stroke();
}
function paintGraticule(ctx, v) {
  graticule(v, GRID);
  chartRect(v, RECT);
  const left = Math.max(0, RECT.x), right = Math.min(v.W, RECT.x + RECT.w), top = Math.max(0, RECT.y), bottom = Math.min(v.H, RECT.y + RECT.h);
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < GRID.lons.length; i++) {
    const x = Math.round(v.W / 2 + (lonToX(GRID.lons[i]) - v.cx) / v.mPerPx) + 0.5;
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
  }
  for (let i = 0; i < GRID.lats.length; i++) {
    const y = Math.round(v.H / 2 + (latToZ(GRID.lats[i]) - v.cz) / v.mPerPx) + 0.5;
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
  }
  ctx.stroke();
}
/** The grid's numbers along the bottom and the left edge of what is on the screen. */
function paintGraticuleLabels(ctx, v) {
  chartRect(v, RECT);
  const left = Math.max(0, RECT.x), bottom = Math.min(v.H, RECT.y + RECT.h);
  ctx.font = fontOf(500, 9.5, true);
  ctx.fillStyle = C.gridText;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  for (let i = 0; i < GRID.lons.length; i++) {
    const x = v.W / 2 + (lonToX(GRID.lons[i]) - v.cx) / v.mPerPx;
    if (x < left + 60 || x > v.W - 230) continue;             // clear of the corner and of the scale bar
    ctx.fillText(lonLabel(GRID.lons[i]), x + 4, bottom - 6);
  }
  for (let i = 0; i < GRID.lats.length; i++) {
    const y = v.H / 2 + (latToZ(GRID.lats[i]) - v.cz) / v.mPerPx;
    if (y < chrome.top + 50 || y > bottom - 22) continue;
    ctx.fillText(latLabel(GRID.lats[i]), left + 6, y - 4);
  }
}
const degLabels = new Map();
function lonLabel(lon) {
  let text = degLabels.get(lon);
  if (!text) degLabels.set(lon, text = formatLon(lon));
  return text;
}
function latLabel(lat) {
  let text = degLabels.get(-lat);
  if (!text) degLabels.set(-lat, text = formatLat(lat));
  return text;
}
function paintLines(ctx, v, vectors) {
  if (!vectors) return;
  const close = v.mPerPx < 90;
  // roads and railways run on past the box: cut them off at the chart's edge
  chartRect(v, RECT);
  ctx.save();
  ctx.beginPath();
  ctx.rect(RECT.x, RECT.y, RECT.w, RECT.h);
  ctx.clip();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const coast = v.mPerPx < COAST_FINE_ZOOM ? vectors.coast : vectors.coastFar;
  if (coast && coast.length) {
    ctx.strokeStyle = C.coast;
    ctx.lineWidth = close ? 1.3 : 1;
    strokeChunks(ctx, v, coast);
  }
  ctx.strokeStyle = C.road;
  ctx.lineWidth = close ? 1.6 : 1;
  strokeChunks(ctx, v, vectors.roads);
  ctx.lineCap = 'butt';
  ctx.strokeStyle = C.rail;
  ctx.lineWidth = close ? 1.3 : 0.9;
  ctx.setLineDash(close ? RAIL_DASH_CLOSE : RAIL_DASH);
  strokeChunks(ctx, v, vectors.rails);
  ctx.setLineDash(NO_DASH);
  ctx.lineCap = 'round';
  if (vectors.rear.length) {
    ctx.strokeStyle = C.rear;
    ctx.lineWidth = 1;
    strokeChunks(ctx, v, vectors.rear);
  }
  if (vectors.front.length) {
    ctx.strokeStyle = C.frontGlow;
    ctx.lineWidth = close ? 7 : 5;
    strokeChunks(ctx, v, vectors.front);
    ctx.strokeStyle = C.front;
    ctx.lineWidth = close ? 2.2 : 1.7;
    strokeChunks(ctx, v, vectors.front);
  }
  ctx.restore();
}
const FUEL_LABEL_TRIES = 48;
const NO_DASH = [], RAIL_DASH = [4, 3], RAIL_DASH_CLOSE = [7, 4], NAV_DASH = [9, 5], IR_DASH = [6, 5], GUN_DASH = [1.5, 4], GOAL_DASH = [1.5, 5], REACH_DASH = [3, 5];

// ---------------------------------------------------------------------------------------------- small drawing

function textWidth(ctx, text, fontPx) {
  let w = widths.get(text);
  if (w == null) {
    ctx.font = fontOf(600, 10, false);
    w = ctx.measureText(text).width;
    widths.set(text, w);
  }
  return w * fontPx / 10;
}
function haloText(ctx, text, x, y, colour) {
  ctx.lineWidth = 3;
  ctx.strokeStyle = C.halo;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}
const PILL_H = 17;
const pillPool = [];
let pillCount = 0;
function addPillBox(x, y, w, h) {
  const box = pillPool[pillCount] || (pillPool[pillCount] = { x: 0, y: 0, w: 0, h: 0 });
  box.x = x;
  box.y = y;
  box.w = w;
  box.h = h;
  pillCount++;
}
const CLIP = { a: 0, b: 1 };
/** Narrows CLIP to the part of a line where p + d * t stays between lo and hi. False when none of it does. */
function clipAxis(p, d, lo, hi) {
  if (Math.abs(d) < 1e-6) return p >= lo && p <= hi;
  const t0 = (lo - p) / d, t1 = (hi - p) / d;
  CLIP.a = Math.max(CLIP.a, Math.min(t0, t1));
  CLIP.b = Math.min(CLIP.b, Math.max(t0, t1));
  return CLIP.a < CLIP.b;
}
/**
 * A small dark plate with a line of mono text, for the numbers that ride on a line: `along` (0..1) of the part of
 * the line that is on the screen, moved down when another plate is already there. Off screen: nothing.
 */
function linePill(ctx, v, text, x0, y0, x1, y1, along, colour) {
  CLIP.a = 0;
  CLIP.b = 1;
  if (!clipAxis(x0, x1 - x0, 10, v.W - 10) || !clipAxis(y0, y1 - y0, chrome.top + 6, v.H - 30)) return;
  const t = CLIP.a + (CLIP.b - CLIP.a) * along;
  ctx.font = fontOf(600, 10.5, true);
  const w = ctx.measureText(text).width + 12, h = PILL_H;
  const left = Math.min(v.W - w - 4, Math.max(4, x0 + (x1 - x0) * t - w / 2));
  let top = y0 + (y1 - y0) * t - h / 2;
  while (overlaps(pillPool, pillCount, left, top, w, h)) top += 4;
  addPillBox(left, top, w, h + 2);
  addTakenBox(left, top, w, h);
  ctx.fillStyle = C.pill;
  ctx.fillRect(left, top, w, h);
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.55;
  ctx.strokeRect(left + 0.5, top + 0.5, w - 1, h - 1);
  ctx.globalAlpha = 1;
  ctx.fillStyle = colour;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + 6, top + h / 2 + 0.5);
  ctx.textBaseline = 'alphabetic';
}
function diamond(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
}
/** The hostile-aircraft mark: the top half of a diamond, a roof. */
function roof(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x - r, y + r * 0.55);
  ctx.lineTo(x, y - r * 0.75);
  ctx.lineTo(x + r, y + r * 0.55);
}
function shield(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x - r * 0.82, y - r * 0.85);
  ctx.lineTo(x + r * 0.82, y - r * 0.85);
  ctx.lineTo(x + r * 0.82, y + r * 0.1);
  ctx.quadraticCurveTo(x + r * 0.7, y + r * 0.75, x, y + r * 1.05);
  ctx.quadraticCurveTo(x - r * 0.7, y + r * 0.75, x - r * 0.82, y + r * 0.1);
  ctx.closePath();
}
/** An arrowhead pointing along `yaw` (0 north, clockwise). */
function arrowhead(ctx, x, y, yaw, size) {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  // nose, right wing, notch, left wing, in the arrow's own frame (forward, right) turned onto the screen
  ctx.beginPath();
  ctx.moveTo(x + s * size, y - c * size);
  ctx.lineTo(x + c * size * 0.62 - s * size * 0.75, y + s * size * 0.62 + c * size * 0.75);
  ctx.lineTo(x - s * size * 0.3, y + c * size * 0.3);
  ctx.lineTo(x - c * size * 0.62 - s * size * 0.75, y - s * size * 0.62 + c * size * 0.75);
  ctx.closePath();
}
function brackets(ctx, x, y, r, time) {
  const a = r + 2 + Math.sin(time * 4) * 1.2, b = a * 0.45;
  ctx.strokeStyle = C.white;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sy = -1; sy <= 1; sy += 2) {
      ctx.moveTo(x + sx * a, y + sy * (a - b));
      ctx.lineTo(x + sx * a, y + sy * a);
      ctx.lineTo(x + sx * (a - b), y + sy * a);
    }
  }
  ctx.stroke();
}
function addLabel(text, x, z, rank, fontPx, r, colour, weight) {
  const item = labelPool[labelCount] || (labelPool[labelCount] = { text: '', x: 0, z: 0, rank: 0, fontPx: 11, r: 4, colour: '', weight: 500 });
  item.text = text;
  item.x = x;
  item.z = z;
  item.rank = rank;
  item.fontPx = fontPx;
  item.r = r;
  item.colour = colour;
  item.weight = weight;
  labelCount++;
}
/** Marks a part of the screen as used, so no label is put over it. */
function addTakenBox(x, y, w, h) {
  const box = takenPool[takenCount] || (takenPool[takenCount] = { x: 0, y: 0, w: 0, h: 0 });
  box.x = x;
  box.y = y;
  box.w = w;
  box.h = h;
  takenCount++;
}
const addTaken = (x, y, r) => addTakenBox(x - r, y - r, r * 2, r * 2);
const onScreen = (v, p, margin) => p.x > -margin && p.y > -margin && p.x < v.W + margin && p.y < v.H + margin;
const isSelected = (type, id) => ui.sel !== null && ui.sel.type === type && ui.sel.id === id;

// ---------------------------------------------------------------------------------------------- what is on the map

const SITE_NAMES = new Set(LAUNCH_SITES.map(place => place.name));
function paintTowns(ctx, v, state) {
  for (let i = 0; i < TOWNS.length; i++) {
    const town = TOWNS[i];
    const selected = isSelected('town', town.name);
    if (!townShown(town, v) && !selected) continue;
    worldToScreen(v, town.x, town.z, P);
    if (!onScreen(v, P, 20)) continue;
    const ours = town.held !== 'ru';
    const colour = ours ? C.ink : C.townRu;
    ctx.strokeStyle = colour;
    ctx.fillStyle = colour;
    ctx.lineWidth = 1.3;
    if (town.size >= 3) {
      ctx.strokeRect(P.x - 3, P.y - 3, 6, 6);
      ctx.fillRect(P.x - 1, P.y - 1, 2, 2);
    } else {
      ctx.globalAlpha = 0.8;
      ctx.fillRect(P.x - 1.5, P.y - 1.5, 3, 3);
      ctx.globalAlpha = 1;
    }
    // (a launch site by a town has its name already)
    if (state && state.front && !selected && SITE_NAMES.has(town.name)) continue;
    const fontPx = town.size >= 3 ? 13.5 : town.size === 2 ? 11.5 : 10.5;
    addLabel(town.size >= 3 ? upper(town.name) : town.name, town.x, town.z, selected ? 20 : town.size >= 3 ? 12 : town.size === 2 ? 5 : 3,
      fontPx, 4, town.size === 1 && ours ? C.muted : colour, town.size >= 3 ? 600 : 500);
  }
}
const uppers = new Map();
function upper(text) {
  let out = uppers.get(text);
  if (!out) uppers.set(text, out = text.toUpperCase());
  return out;
}
function paintAssets(ctx, v, state, time) {
  const assets = assetsOf(state);
  const far = v.mPerPx > 220;
  const r = far ? 6.5 : 8;
  const defended = state && state.mission && state.mission.defended ? state.mission.defended : null;
  for (let i = 0; i < assets.length; i++) {
    const asset = assets[i];
    worldToScreen(v, asset.x, asset.z, P);
    if (!onScreen(v, P, 30)) continue;
    const maxHp = asset.maxHp || asset.hp, hp = Math.max(0, asset.hp);
    // what this sortie is not about is drawn quietly: it is still a place worth knowing
    // (in the endless world every place is the player's concern)
    const quiet = defended !== null && !state.front && !defended.includes(asset.id) && !isSelected('asset', asset.id);
    const hitAt = struck.get(asset.id);
    const flashing = hitAt != null && time - hitAt < STRUCK_FLASH_S && time >= hitAt;
    const lost = hp <= 0;
    if (flashing) {
      const age = (time - hitAt) % 1.2 / 1.2;
      ctx.strokeStyle = C.red;
      ctx.globalAlpha = 1 - age;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(P.x, P.y, r + 4 + age * 22, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const hot = flashing && Math.floor(time * 5) % 2 === 0;
    ctx.globalAlpha = quiet && !flashing ? 0.5 : 1;
    shield(ctx, P.x, P.y, r);
    ctx.fillStyle = hot ? C.red : lost ? C.redFill : C.amberFill;
    ctx.fill();
    ctx.strokeStyle = lost ? C.red : C.amber;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // hp pips under the shield: what is left bright, what is gone a dim red
    // (with the whole map on the screen only a damaged one shows them: nine rows of pips would be noise)
    if ((!far && !quiet) || hp < maxHp) {
      const pipW = 3, gap = 1.5, total = maxHp * pipW + (maxHp - 1) * gap;
      let px = P.x - total / 2;
      for (let k = 0; k < maxHp; k++) {
        ctx.fillStyle = k < hp ? C.amber : 'rgba(255,90,74,.6)';
        ctx.fillRect(px, P.y + r + 4, pipW, 2);
        px += pipW + gap;
      }
    }
    ctx.globalAlpha = 1;
    addTaken(P.x, P.y + (far ? 0 : 2), far ? r : r + 3);
    const selected = isSelected('asset', asset.id);
    if (selected) brackets(ctx, P.x, P.y, r + 5, time);
    if (v.mPerPx < ASSET_NAME_ZOOM || selected || flashing) {
      addLabel(asset.name, asset.x, asset.z, selected ? 20 : flashing ? 12 : quiet ? 4 : 6, 10.5, r + 2, quiet ? C.amberDim : C.amber, 500);
    }
  }
}
/** The enemy's launch sites, in the endless world: a square with a drone going up from it, a stroke for each launcher that stands under it. */
function paintSites(ctx, v, state, time) {
  const r = v.mPerPx > 220 ? 6.5 : 8;
  for (let i = 0; i < LAUNCH_SITES.length; i++) {
    const place = LAUNCH_SITES[i];
    worldToScreen(v, place.x, place.z, P);
    if (!onScreen(v, P, 30)) continue;
    const facts = factsOf(state, i), out = facts.launchers === 0;
    ctx.beginPath();
    ctx.rect(P.x - r, P.y - r, r * 2, r * 2);
    ctx.fillStyle = C.redFill;
    ctx.fill();
    ctx.strokeStyle = out ? C.muted : C.red;
    ctx.lineWidth = 1.7;
    ctx.stroke();
    ctx.beginPath();
    if (out) {
      ctx.moveTo(P.x - r + 2.5, P.y - r + 2.5);
      ctx.lineTo(P.x + r - 2.5, P.y + r - 2.5);
      ctx.moveTo(P.x + r - 2.5, P.y - r + 2.5);
      ctx.lineTo(P.x - r + 2.5, P.y + r - 2.5);
    } else {
      ctx.moveTo(P.x, P.y + r * 0.6);
      ctx.lineTo(P.x, P.y - r * 0.55);
      ctx.moveTo(P.x - r * 0.45, P.y - r * 0.05);
      ctx.lineTo(P.x, P.y - r * 0.6);
      ctx.lineTo(P.x + r * 0.45, P.y - r * 0.05);
    }
    ctx.stroke();
    const total = facts.launchersAll * 4.5 - 1.5;
    for (let k = 0; k < facts.launchersAll; k++) {
      ctx.fillStyle = k < facts.launchers ? C.red : 'rgba(143,164,170,.5)';
      ctx.fillRect(P.x - total / 2 + k * 4.5, P.y + r + 3.5, 3, 2.4);
    }
    addTaken(P.x, P.y, r + 3);
    const chosen = isSelected('site', place.id);
    if (chosen) brackets(ctx, P.x, P.y, r + 4, time);
    addLabel(place.name, place.x, place.z, chosen ? 20 : 9, 10.5, r + 2, out ? C.muted : C.redText, 600);
  }
}
const factsKept = { front: null, t: -1, list: [] };
/** What stands of the sites, worked out twice a second. */
function factsOf(state, i) {
  if (factsKept.front !== state.front || Math.abs(state.t - factsKept.t) > 0.5) {
    factsKept.front = state.front;
    factsKept.t = state.t;
    factsKept.list = LAUNCH_SITES.map((place, k) => siteFacts(state.front, k));
  }
  return factsKept.list[i];
}
function paintBases(ctx, v, state, time) {
  const bases = basesOf(state);
  const t = state ? state.t : 0;
  const nearest = state ? nearestOpenBase(bases, state.heli.x, state.heli.z, t) : null;
  const small = v.mPerPx > 220;
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    worldToScreen(v, base.x, base.z, P);
    if (!onScreen(v, P, 40)) continue;
    const airbase = base.kind === 'airbase';
    const r = (airbase ? 9.5 : isPoint(base) ? 5.5 : 7) * (small ? 0.88 : 1);
    const closed = (base.closedUntil || 0) > t;
    const colour = closed ? C.muted : C.blue;
    if (base === nearest) {
      ctx.strokeStyle = C.blue;
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.45 + 0.35 * Math.sin(time * 3);
      ctx.beginPath();
      ctx.arc(P.x, P.y, r + 4.5, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.beginPath();
    ctx.arc(P.x, P.y, r, 0, TAU);
    ctx.fillStyle = C.blueFill;
    ctx.fill();
    ctx.strokeStyle = colour;
    ctx.lineWidth = airbase ? 1.9 : 1.5;
    ctx.stroke();
    ctx.font = fontOf(700, airbase ? 11.5 : 9, false);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = closed ? C.muted : C.ink;
    ctx.fillText('H', P.x, P.y + 0.5);
    ctx.textBaseline = 'alphabetic';
    if (closed) {
      ctx.strokeStyle = C.red;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(P.x - r - 2, P.y - r - 2);
      ctx.lineTo(P.x + r + 2, P.y + r + 2);
      ctx.moveTo(P.x + r + 2, P.y - r - 2);
      ctx.lineTo(P.x - r - 2, P.y + r + 2);
      ctx.stroke();
    }
    addTaken(P.x, P.y, r + 3);
    const selected = isSelected('base', base.id);
    if (selected) brackets(ctx, P.x, P.y, r + 4, time);
    addLabel(closed ? closedName(base, t) : base.name, base.x, base.z, selected ? 20 : base === nearest ? 11 : airbase ? 10 : 8,
      airbase ? 11.5 : 10.5, r + 2, closed ? C.redText : '#a9d6ff', 600);
  }
}
const closedNames = new Map();
const ALL_NIGHT_S = 1e6;                  // a base that is closed for longer than this does not open again tonight
const closedWords = left => (left > ALL_NIGHT_S ? 'closed tonight' : 'closed ' + formatEta(left));
/** "FARP Ochakiv · closed 2:14", built once a second, not once a frame. */
function closedName(base, t) {
  if (game.sim && game.sim.front && isLost(game.sim.front.ground, base.id)) return base.name + ' · lost';
  const left = Math.ceil(base.closedUntil - t);
  let rec = closedNames.get(base.id);
  if (!rec) closedNames.set(base.id, rec = { left: -1, text: '' });
  if (rec.left !== left) {
    rec.left = left;
    rec.text = `${base.name} · ${closedWords(left)}`;
  }
  return rec.text;
}
function paintThreats(ctx, v, state) {
  const rings = ringsNow(state);
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i];
    const rangeM = ring.rangeM || 0;
    const rPx = rangeM / v.mPerPx;
    worldToScreen(v, ring.x, ring.z, P);
    if (P.x < -rPx || P.y < -rPx || P.x > v.W + rPx || P.y > v.H + rPx || rPx < 2) continue;
    // radar-guided: a solid ring; heat-seeking: dashed; guns only: a thin dotted one
    const sam = ringSam(ring);
    ctx.beginPath();
    ctx.arc(P.x, P.y, rPx, 0, TAU);
    ctx.fillStyle = C.redFaint;
    ctx.fill();
    ctx.strokeStyle = C.redSoft;
    ctx.lineWidth = sam ? 1.3 : 1;
    if (sam !== 'radar') ctx.setLineDash(sam === 'ir' ? IR_DASH : GUN_DASH);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    if (rPx > 34 && sam) {
      // the name rides on the top of the ring, and gives way like any other label
      const spec = GROUND[ring.kind];
      const name = ring.name || (spec ? spec.name : '');
      if (name) addLabel(upper(name), ring.x, ring.z - rangeM, 7, 10, 0, C.redText, 600);
    }
  }
}
function paintUnits(ctx, v, state, time) {
  const ents = state.ents;
  const named = v.mPerPx < UNIT_NAME_ZOOM;
  ctx.textAlign = 'left';
  for (let i = 0; i < ents.length; i++) {
    const ent = ents[i];
    if (ent.cls === 'air' || !isContact(ent)) continue;
    worldToScreen(v, ent.x, ent.z, P);
    if (!onScreen(v, P, 20)) continue;
    const spec = GROUND[ent.kind];
    const sam = spec && spec.sam;
    const r = sam ? 6 : 4.5;
    diamond(ctx, P.x, P.y, r);
    ctx.fillStyle = C.redFill;
    ctx.fill();
    ctx.strokeStyle = C.red;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (sam) {
      // air defence: a dot in the diamond and a radar's arc over it
      ctx.fillStyle = C.red;
      ctx.fillRect(P.x - 1, P.y - 1, 2, 2);
      ctx.beginPath();
      ctx.arc(P.x, P.y, r + 3.5, -2.2, -0.94);
      ctx.stroke();
    } else if (ent.cls === 'sea') {
      ctx.beginPath();
      ctx.moveTo(P.x - r, P.y + r + 2.5);
      ctx.lineTo(P.x + r, P.y + r + 2.5);
      ctx.stroke();
    }
    const selected = isSelected('unit', ent.id) || state.heli.targetId === ent.id;
    if (selected) brackets(ctx, P.x, P.y, r + 4, time);
    if ((named || selected) && spec && !sam) {
      ctx.font = fontOf(500, 9.5, true);
      haloText(ctx, spec.name, P.x + r + 5, P.y + 3.5, C.redText);
    }
  }
}
function paintTrail(ctx, v, rec) {
  ctx.fillStyle = C.red;
  for (let k = 1; k < rec.n; k++) {
    const index = (rec.head - 1 - k + TRAIL_POINTS * 2) % TRAIL_POINTS;
    const x = v.W / 2 + (rec.xs[index] - v.cx) / v.mPerPx, y = v.H / 2 + (rec.zs[index] - v.cz) / v.mPerPx;
    ctx.globalAlpha = 0.55 * (1 - k / rec.n);
    ctx.fillRect(x - 1, y - 1, 2, 2);
  }
  ctx.globalAlpha = 1;
}
/** The second helicopter: a small blue arrowhead pointing the way it flies. */
function wingMark(ctx, x, y, yaw, r) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  ctx.beginPath();
  ctx.moveTo(x + sin * r * 1.3, y - cos * r * 1.3);
  ctx.lineTo(x - sin * r + cos * r * 0.8, y + cos * r + sin * r * 0.8);
  ctx.lineTo(x - sin * r - cos * r * 0.8, y + cos * r - sin * r * 0.8);
  ctx.closePath();
  ctx.fillStyle = C.blue;
  ctx.fill();
}
function paintContacts(ctx, v, state, time) {
  const ents = state.ents, heli = state.heli;
  const r = v.mPerPx > 220 ? 5 : 6.5;
  for (let i = 0; i < ents.length; i++) {
    const ent = ents[i];
    if (ent.cls !== 'air' || !isContact(ent)) continue;
    worldToScreen(v, ent.x, ent.z, P);
    if (!onScreen(v, P, 120)) continue;
    const rec = trails.recs.get(ent.id);
    if (rec) paintTrail(ctx, v, rec);
    // the velocity line: where it will be in a minute
    const lead = VECTOR_SECONDS / v.mPerPx;
    const colour = spots(ent) ? C.amber : C.red;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(P.x, P.y);
    ctx.lineTo(P.x + velX(ent) * lead, P.y + velZ(ent) * lead);
    ctx.stroke();
    roof(ctx, P.x, P.y, r);
    ctx.lineWidth = 2;
    ctx.lineJoin = 'miter';
    ctx.stroke();
    ctx.lineJoin = 'round';
    ctx.fillStyle = colour;
    ctx.fillRect(P.x - 1.2, P.y - 1.2, 2.4, 2.4);
    if (colour === C.amber) {                                  // a spotter: ringed, so that it is found among the rest
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(P.x, P.y, r + 4, 0, TAU);
      ctx.stroke();
    }
    if (isSelected('air', ent.id) || heli.targetId === ent.id) brackets(ctx, P.x, P.y, r + 5, time);
    addTaken(P.x, P.y, colour === C.amber ? r + 5 : r + 1);
  }
  const wing = state.wing;
  if (wing) {
    worldToScreen(v, wing.x, wing.z, P);
    if (onScreen(v, P, 20)) {
      wingMark(ctx, P.x, P.y, wing.yaw, r);
      if (v.mPerPx < TAG_ZOOM) addLabel('TWO', wing.x, wing.z, 6, 10, r + 5, C.blue, 600);
      addTaken(P.x, P.y, r + 1);
    }
  }
  const f16 = state.front && state.front.guard.f16;
  if (f16 && f16.on) {
    worldToScreen(v, f16.x, f16.z, P);
    if (onScreen(v, P, 20)) {
      wingMark(ctx, P.x, P.y, f16.yaw, r);
      addLabel('F-16', f16.x, f16.z, 6, 10, r + 5, C.blue, 600);
      addTaken(P.x, P.y, r + 1);
    }
  }
  // the tags, once every mark is down so that no tag covers a mark: the picked contact and the target first
  const tags = v.mPerPx < TAG_ZOOM;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < ents.length; i++) {
      const ent = ents[i];
      if (ent.cls !== 'air' || !isContact(ent)) continue;
      const chosen = isSelected('air', ent.id) || heli.targetId === ent.id || spots(ent);        // (a spotter has its name at any zoom)
      if (chosen !== (pass === 0) || !(tags || chosen)) continue;
      worldToScreen(v, ent.x, ent.z, P);
      if (onScreen(v, P, 0)) paintTag(ctx, v, ent, state, P.x, P.y, r, chosen);
    }
  }
}
const TAG_CHAR_PX = 6.1, TAG_H = 24;
// where a tag may sit: [side, lift in pixels]; `side` is flipped so the first try is behind the contact's line
const TAG_SPOTS = [[1, 0], [-1, 0], [1, -15], [1, 15], [-1, -15], [-1, 15], [1, -28], [1, 28], [-1, -28], [-1, 28]];
/** A contact's two lines of text (what it is; how fast and how high) where they fit; a crowded one goes without. */
function paintTag(ctx, v, ent, state, x, y, r, must) {
  const words = spots(ent) ? C.amber : C.redText, name = spots(ent) ? 'SPOTTER' : upper(contactName(ent)), info = tagOf(ent, state);
  const w = Math.max(name.length, info.length) * TAG_CHAR_PX + 4;
  const away = velX(ent) <= 0 ? 1 : -1;
  for (let s = 0; s < TAG_SPOTS.length; s++) {
    const side = TAG_SPOTS[s][0] * away, lift = TAG_SPOTS[s][1];
    const gap = must ? r + 11 : r + 6;                         // a picked contact wears brackets: stay clear of them
    const left = side > 0 ? x + gap : x - gap - w, top = y - TAG_H / 2 + lift;
    const last = s === TAG_SPOTS.length - 1;
    if (overlaps(takenPool, takenCount, left, top, w, TAG_H) && !(must && last)) continue;
    if ((left < 2 || left + w > v.W - 2) && !last) continue;
    addTakenBox(left, top, w, TAG_H);
    if (lift) {
      // a short leader when the tag had to move off the mark's own line
      ctx.strokeStyle = C.redSoft;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + side * (r + 1), y + Math.sign(lift) * 3);
      ctx.lineTo(side > 0 ? left - 1 : left + w + 1, top + TAG_H / 2);
      ctx.stroke();
    }
    ctx.textAlign = side > 0 ? 'left' : 'right';
    const tx = side > 0 ? left + 2 : left + w - 2;
    ctx.font = fontOf(700, 10, true);
    haloText(ctx, name, tx, top + 10, words);
    ctx.font = fontOf(500, 9.5, true);
    haloText(ctx, info, tx, top + 21, words);
    return;
  }
}
/** The post of our air defence that 'guard:<id>' means, or undefined. */
const postOfGoal = goal => GUARDS.find(post => 'guard:' + post.id === goal);
/** For the contact the player has picked, or the one the weapons look at: where to meet it and where it is going. */
function paintChase(ctx, v, state) {
  const heli = state.heli;
  const id = ui.sel && ui.sel.type === 'air' ? ui.sel.id : heli.targetId;
  if (!id) return;
  const ent = entById(state, id);
  if (!ent || ent.cls !== 'air' || !isContact(ent)) return;
  worldToScreen(v, ent.x, ent.z, P);
  const ex = P.x, ey = P.y;
  const goal = ent.goalAsset ? byId(assetsOf(state), ent.goalAsset) || postOfGoal(ent.goalAsset) : null;
  if (goal) {
    worldToScreen(v, goal.x, goal.z, Q);
    ctx.strokeStyle = C.red;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.setLineDash(GOAL_DASH);
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(Q.x, Q.y);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    const impact = etaSeconds(distanceM(ent.x, ent.z, goal.x, goal.z), groundSpeed(ent));
    if (ent.kind !== 'orlan') linePill(ctx, v, 'IMPACT ' + formatEta(impact), ex, ey, Q.x, Q.y, 0.85, C.redText);
  }
  if (ui.steerEnt === ent.id) return;                          // the steering line already shows the way
  const meet = interceptNow(state, ent);
  if (!meet) return;
  worldToScreen(v, heli.x, heli.z, P);
  worldToScreen(v, meet.x, meet.z, Q);
  ctx.strokeStyle = C.amber;
  ctx.lineWidth = 1.3;
  ctx.setLineDash(NAV_DASH);
  ctx.beginPath();
  ctx.moveTo(P.x, P.y);
  ctx.lineTo(Q.x, Q.y);
  ctx.stroke();
  ctx.setLineDash(NO_DASH);
  ctx.beginPath();
  ctx.moveTo(Q.x - 5, Q.y - 5);
  ctx.lineTo(Q.x + 5, Q.y + 5);
  ctx.moveTo(Q.x + 5, Q.y - 5);
  ctx.lineTo(Q.x - 5, Q.y + 5);
  ctx.stroke();
  linePill(ctx, v, meet.ok ? 'INTERCEPT ' + formatEta(meet.t) : meet.late ? 'GETS THERE BEFORE YOU' : 'TOO FAST TO CATCH', P.x, P.y, Q.x, Q.y, 0.55, C.amber);
}
function paintShots(ctx, v, state, time) {
  const shots = state.shots;
  const blink = Math.floor(time * 6) % 2 === 0;
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    if (shot.target !== -1 || !shot.alive) continue;
    worldToScreen(v, shot.x, shot.z, P);
    if (!onScreen(v, P, 10)) continue;
    arrowhead(ctx, P.x, P.y, Math.atan2(shot.vx, -shot.vz), 7);
    ctx.fillStyle = blink ? C.white : C.red;
    ctx.fill();
    ctx.strokeStyle = C.red;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}
function paintNav(ctx, v, state, nav) {
  const heli = state.heli;
  worldToScreen(v, heli.x, heli.z, P);
  worldToScreen(v, nav.x, nav.z, Q);
  ctx.strokeStyle = C.blue;
  ctx.lineWidth = 1.5;
  ctx.setLineDash(NAV_DASH);
  ctx.beginPath();
  ctx.moveTo(P.x, P.y);
  ctx.lineTo(Q.x, Q.y);
  ctx.stroke();
  ctx.setLineDash(NO_DASH);
  // the steering point: a diamond wide enough to sit round a base's mark
  diamond(ctx, Q.x, Q.y, 14);
  ctx.lineWidth = 1.6;
  ctx.stroke();
  const d = distanceM(heli.x, heli.z, nav.x, nav.z);
  const eta = etaSeconds(d, Math.abs(heli.speed) > 15 ? heli.speed : HELI.CRUISE_SPEED_MS);
  // the numbers ride on the line, nearer the far end, clear of the helicopter's own mark
  const along = d / v.mPerPx > 180 ? 0.5 : 0.62;
  linePill(ctx, v, `${formatKm(d)} · ${formatBearing(bearingDeg(heli.x, heli.z, nav.x, nav.z))} · ${formatEta(eta)}`, P.x, P.y, Q.x, Q.y, along, '#a9d6ff');
}
function paintHeli(ctx, v, state) {
  const heli = state.heli;
  worldToScreen(v, heli.x, heli.z, P);
  const hx = P.x, hy = P.y;
  // how far the fuel reaches (no ring when the fuel setting is off and the range has no end)
  const fuelPx = fuelRangeNow(state) / v.mPerPx;
  if (fuelPx > 6 && Number.isFinite(fuelPx)) {
    ctx.strokeStyle = C.blueSoft;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(hx, hy, fuelPx, 0, TAU);
    ctx.stroke();
    // the word sits on the ring: where the ring is nearest the middle of the screen if that is in sight, else
    // at the first place round the ring that is
    const towards = Math.hypot(v.W / 2 - hx, v.H / 2 - hy) < 40 ? -0.9 : Math.atan2(v.H / 2 - hy, v.W / 2 - hx);
    for (let k = 0; k < FUEL_LABEL_TRIES; k++) {
      const angle = towards + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * TAU / FUEL_LABEL_TRIES;
      const lx = hx + Math.cos(angle) * fuelPx, ly = hy + Math.sin(angle) * fuelPx;
      if (lx < 26 || ly < chrome.top + 60 || lx > v.W - 26 || ly > v.H - 30) continue;
      if (lx > v.W - 220 && ly > v.H - 60) continue;         // not on the scale bar
      ctx.font = fontOf(600, 9.5, true);
      ctx.textAlign = 'center';
      haloText(ctx, 'FUEL', lx, ly + 3.5, '#a9d6ff');
      break;
    }
  }
  const reachPx = REACH_RING_M / v.mPerPx;
  if (reachPx > 9) {
    ctx.strokeStyle = C.blueFaint;
    ctx.lineWidth = 1;
    ctx.setLineDash(REACH_DASH);
    ctx.beginPath();
    ctx.arc(hx, hy, reachPx, 0, TAU);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
    if (reachPx > 46) {
      ctx.font = fontOf(500, 9, true);
      ctx.textAlign = 'center';
      haloText(ctx, '5 km', hx, hy + reachPx - 4, C.blueSoft);
    }
  }
  // a short line ahead of the nose: a minute of flight, like the contacts'
  const lead = Math.max(0, heli.speed) * VECTOR_SECONDS / v.mPerPx;
  ctx.strokeStyle = C.blue;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(hx + Math.sin(heli.yaw) * lead, hy - Math.cos(heli.yaw) * lead);
  ctx.stroke();
  arrowhead(ctx, hx, hy, heli.yaw, 11);
  ctx.fillStyle = C.blue;
  ctx.fill();
  ctx.strokeStyle = C.white;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  addTaken(hx, hy, 13);
}
function paintPoint(ctx, v, time) {
  const sel = ui.sel;
  if (!sel || sel.type !== 'point') return;
  worldToScreen(v, sel.x, sel.z, P);
  ctx.strokeStyle = C.white;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(P.x - 9, P.y);
  ctx.lineTo(P.x - 3, P.y);
  ctx.moveTo(P.x + 3, P.y);
  ctx.lineTo(P.x + 9, P.y);
  ctx.moveTo(P.x, P.y - 9);
  ctx.lineTo(P.x, P.y - 3);
  ctx.moveTo(P.x, P.y + 3);
  ctx.lineTo(P.x, P.y + 9);
  ctx.stroke();
  brackets(ctx, P.x, P.y, 10, time);
}
const measureLabel = (text, fontPx) => textWidth(measureCtx, text, fontPx);
let measureCtx = null;
const labelOptions = { count: 0, measure: measureLabel, taken: takenPool, takenCount: 0, out: labelOut, padPx: 2 };
function paintLabels(ctx, v) {
  measureCtx = ctx;
  labelOptions.count = labelCount;
  labelOptions.takenCount = takenCount;
  placeLabels(labelPool, v, labelOptions);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  for (let i = 0; i < labelOut.length; i++) {
    const label = labelOut[i], item = label.item;
    ctx.font = fontOf(item.weight, item.fontPx, false);
    haloText(ctx, item.text, label.x + 2, label.y + label.h - 2 - item.fontPx * 0.2, item.colour);
  }
}

// ---------------------------------------------------------------------------------------------- furniture

/**
 * A soft shade under the title so it reads over any ground (drawn under the symbols, which stay bright), and the
 * corners that the title, the buttons, the objective and the scale bar hold: no label may be put there.
 */
function paintShade(ctx, v, state) {
  ctx.fillStyle = topShade(ctx, v);
  ctx.fillRect(0, 0, v.W, chrome.top + 70);
  addTakenBox(0, 0, v.W, chrome.top);
  if (state) {
    const w = Math.min(v.W, 360), h = state.mission ? 50 : 20;
    addTakenBox(0, chrome.top, w, h);
    addPillBox(0, chrome.top, w, h);                           // the plates on lines keep clear of the objective too
  }
  addTakenBox(v.W - 200, v.H - 44, 200, 44);
}

/** The clock, the mission time and the objective under the title; the scale bar and north bottom right. */
function paintFurniture(ctx, v, state) {
  let y = chrome.top + 14;
  const x = 16;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  if (state) {
    ctx.font = fontOf(600, 11, true);
    haloText(ctx, clockLine(state), x, y, C.hud);
    const mission = state.mission;
    const objectives = mission && mission.objectives ? mission.objectives : null;
    if (objectives && objectives.length) {
      let current = null, done = 0;
      for (let i = 0; i < objectives.length; i++) {
        if (objectives[i].done) done++;
        else if (!objectives[i].failed && !current) current = objectives[i];
      }
      y += 17;
      ctx.font = fontOf(600, 12.5, false);
      const text = current ? current.text : 'All objectives complete';
      if (state.front) y = haloRows(ctx, text, Math.min(v.W - 32 - LEGEND_W, 520), x, y);       // (its line says two things at times)
      else haloText(ctx, fitText(ctx, text, Math.min(v.W - 32, 520)), x, y, C.ink);
      if (!state.front) {
        y += 14;
        ctx.font = fontOf(500, 9.5, true);
        haloText(ctx, objectiveCount(done, objectives.length), x, y, C.muted);
      }
    }
  }
  // scale bar and north arrow, bottom right
  scaleBar(v, Math.min(150, v.W * 0.24), BAR);
  const right = v.W - 18, base = v.H - 16;
  ctx.strokeStyle = C.halo;
  ctx.lineWidth = 4;
  barPath(ctx, right - BAR.px, right, base);
  ctx.stroke();
  ctx.strokeStyle = C.ink;
  ctx.lineWidth = 1.5;
  barPath(ctx, right - BAR.px, right, base);
  ctx.stroke();
  ctx.font = fontOf(600, 10, true);
  ctx.textAlign = 'right';
  haloText(ctx, BAR.label, right, base - 9, C.ink);
  const nx = right - BAR.px - 22, ny = base - 4;
  ctx.beginPath();
  ctx.moveTo(nx, ny - 22);
  ctx.lineTo(nx + 5.5, ny - 7);
  ctx.lineTo(nx, ny - 10.5);
  ctx.lineTo(nx - 5.5, ny - 7);
  ctx.closePath();
  ctx.fillStyle = C.ink;
  ctx.strokeStyle = C.halo;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = fontOf(700, 9.5, true);
  haloText(ctx, 'N', nx, ny + 3, C.ink);
}
function barPath(ctx, x0, x1, y) {
  ctx.beginPath();
  ctx.moveTo(x0, y - 5);
  ctx.lineTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.lineTo(x1, y - 5);
}
const shade = { key: '', fill: null };
function topShade(ctx, v) {
  const key = v.H + ':' + chrome.top;
  if (shade.key !== key || !shade.fill) {
    shade.key = key;
    shade.fill = ctx.createLinearGradient(0, 0, 0, chrome.top + 70);
    shade.fill.addColorStop(0, 'rgba(3,7,11,.72)');
    shade.fill.addColorStop(0.55, 'rgba(3,7,11,.4)');
    shade.fill.addColorStop(1, 'rgba(3,7,11,0)');
  }
  return shade.fill;
}
const clock = { second: -1, text: '' };
function clockLine(state) {
  const second = Math.floor(state.t);
  if (second !== clock.second) {
    clock.second = second;
    clock.text = state.front ? whenLine(state.front, state.hour) : `${formatHour(state.hour)}  ·  T+${formatEta(state.t)}`;
  }
  return clock.text;
}
const counts = new Map();
function objectiveCount(done, total) {
  const key = done * 100 + total;
  let text = counts.get(key);
  if (!text) counts.set(key, text = `OBJECTIVE ${Math.min(done + 1, total)} OF ${total}`);
  return text;
}
const LEGEND_W = 100;                     // what the closed legend holds of the same line, top right
/** The text in as many rows as it needs, broken between words; returns the height of the last one. */
function haloRows(ctx, text, maxPx, x, y) {
  let row = '';
  for (const word of text.split(' ')) {
    const longer = row ? row + ' ' + word : word;
    if (row && ctx.measureText(longer).width > maxPx) {
      haloText(ctx, row, x, y, C.ink);
      y += 15;
      row = word;
    } else row = longer;
  }
  haloText(ctx, row, x, y, C.ink);
  return y;
}
const fitted = { from: '', max: 0, text: '' };
/** The text, cut with an ellipsis if it is wider than maxPx (the font must be set). */
function fitText(ctx, text, maxPx) {
  if (fitted.from === text && fitted.max === maxPx) return fitted.text;
  let out = text;
  while (out.length > 4 && ctx.measureText(out).width > maxPx) out = out.slice(0, -2);
  fitted.from = text;
  fitted.max = maxPx;
  fitted.text = out === text ? text : out.trimEnd() + '…';
  return fitted.text;
}

// ---------------------------------------------------------------------------------------------- the painters

/**
 * Paints the whole tactical map. ctx: a 2D context in CSS pixels; v: the view (its W and H are the size to
 * fill); base: the chart canvas from renderChart (or null); host: the `game` object (its sim may be null: then
 * only the chart and the places are drawn; its nav is the steering point); lines: the vector layers from
 * prepareLines(...) (data/lines.json as loaded is taken too, and prepared on first sight), or null; time:
 * seconds, for blinking.
 */
export function paintMap(ctx, v, base, host, lines, time) {
  const world = host ? host.sim : null;
  const vectors = vectorsOf(lines, host);
  labelCount = 0;
  takenCount = 0;
  pillCount = 0;
  ctx.lineJoin = 'round';
  ctx.textBaseline = 'alphabetic';
  paintChart(ctx, v, base);
  paintGraticule(ctx, v);
  paintLines(ctx, v, vectors);
  paintGraticuleLabels(ctx, v);
  paintShade(ctx, v, world);
  if (world && world.front) { paintSupply(ctx, v, world, KIT); paintGuards(ctx, v, world, KIT); }
  paintTowns(ctx, v, world);
  if (world) {
    trackContacts(world);
    paintThreats(ctx, v, world);
  }
  paintAssets(ctx, v, world, time);
  if (world && world.front) {
    paintSites(ctx, v, world, time);
    if (host.map) paintAttacks(ctx, v, world, host.map, time, KIT);
    paintPosts(ctx, v, world, time, KIT);
    paintAdvice(ctx, v, world, time, KIT);
  }
  paintBases(ctx, v, world, time);
  if (world) {
    paintUnits(ctx, v, world, time);
    if (host.nav) paintNav(ctx, v, world, host.nav);
    paintChase(ctx, v, world);
    paintContacts(ctx, v, world, time);
    paintShots(ctx, v, world, time);
    paintHeli(ctx, v, world);
  }
  paintPoint(ctx, v, time);
  paintLabels(ctx, v);
  paintFurniture(ctx, v, world);
}

const KIT = { C, isSelected, onScreen, brackets, addTaken, addLabel, strokeChunks };           // what map-front.js paints with
const preparedLines = new WeakMap();
/** The vector layers ready to stroke, whether the caller handed them prepared or as data/lines.json. */
function vectorsOf(lines, host) {
  if (!lines || lines.front) return lines;
  let ready = preparedLines.get(lines);
  if (!ready) preparedLines.set(lines, ready = prepareLines(lines, host && host.map ? host.map : game.map));
  return ready;
}

let scopeIndex = 1;
/** The next range of the radar scope (10, 20, 40 km, round again). Returns the new range in metres. */
export function cycleScopeRange() {
  scopeIndex = (scopeIndex + 1) % SCOPE_RANGES_M.length;
  return SCOPE_RANGES_M[scopeIndex];
}
export const scopeRangeM = () => SCOPE_RANGES_M[scopeIndex];
/** The scope's range as words ('20 km'), for whoever writes it beside the scope. */
export const scopeRangeLabel = () => SCOPE_LABELS[scopeIndex];
/**
 * The chart the scope shows faintly under its rings (the canvas renderChart returned) and, optionally, the vector
 * layers (prepareLines) whose front line it draws sharp. initMap sets both.
 */
export function setScopeChart(chartCanvas, vectors) {
  scopeChart = chartCanvas;
  if (vectors) layers = vectors;
}

/**
 * The HUD's radar scope: a round heading-up picture inside box { x, y, w, h } (CSS pixels of ctx) from `host`,
 * the `game` object. The nose is up; the chart turns under it. `time` (seconds, for blinking) may be left out:
 * then it is the game's own clock. `bare` leaves the range out of the corner (the flight HUD writes it on a button
 * under the scope). Painted every frame: nothing here allocates.
 */
export function paintScope(ctx, box, host, time, bare) {
  const world = host ? host.sim : null;
  if (!world) return;
  followLine(host.map, host.sim, false);
  trackContacts(world);
  const heli = world.heli;
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2, R = Math.min(box.w, box.h) / 2 - 1;
  const range = SCOPE_RANGES_M[scopeIndex], k = R / range;
  const cos = Math.cos(heli.yaw), sin = Math.sin(heli.yaw);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.clip();
  ctx.fillStyle = C.scopeBack;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  if (scopeChart) {
    // the chart, turned so the helicopter's heading is up and scaled so the range fills the circle
    const levels = chartLevels.get(scopeChart);
    const level = levels ? chartLevel(scopeChart, CELL_X_M * k) : 0;
    const image = levels ? levels[level] : scopeChart;
    const cellX = WORLD_W_M / image.width, cellZ = WORLD_H_M / image.height;
    const u = (heli.x + HALF_W_M) / cellX, w = (heli.z + HALF_H_M) / cellZ;
    const reachU = range * 1.45 / cellX, reachW = range * 1.45 / cellZ;
    const u0 = Math.max(0, Math.floor(u - reachU)), w0 = Math.max(0, Math.floor(w - reachW));
    const u1 = Math.min(image.width, Math.ceil(u + reachU)), w1 = Math.min(image.height, Math.ceil(w + reachW));
    if (u1 > u0 && w1 > w0) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-heli.yaw);
      ctx.scale(cellX * k, cellZ * k);
      ctx.globalAlpha = 0.9;
      ctx.drawImage(image, u0, w0, u1 - u0, w1 - w0, u0 - u, w0 - w, u1 - u0, w1 - w0);
      ctx.restore();
    }
    ctx.fillStyle = C.scopeDim;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  }
  // the front line, sharp at every range
  if (layers && layers.front.length) {
    const reach = range * 1.05;
    ctx.strokeStyle = C.front;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < layers.front.length; i++) {
      const chunk = layers.front[i];
      if (chunk.maxX < heli.x - reach || chunk.minX > heli.x + reach || chunk.maxZ < heli.z - reach || chunk.minZ > heli.z + reach) continue;
      const pts = chunk.pts;
      for (let j = 0; j < pts.length; j += 2) {
        const dx = pts[j] - heli.x, dz = pts[j + 1] - heli.z;
        const x = cx + (dx * cos + dz * sin) * k, y = cy - (dx * sin - dz * cos) * k;
        if (j) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }
  // range rings and the cross
  ctx.strokeStyle = 'rgba(141,240,200,.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, R / 2, 0, TAU);
  ctx.moveTo(cx - R, cy);
  ctx.lineTo(cx - R + 6, cy);
  ctx.moveTo(cx + R - 6, cy);
  ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy + R - 6);
  ctx.lineTo(cx, cy + R);
  ctx.moveTo(cx, cy - R);
  ctx.lineTo(cx, cy - R + 6);
  ctx.stroke();
  // known air defence: its reach
  const rings = ringsNow(world);
  ctx.strokeStyle = C.redSoft;
  ctx.fillStyle = C.redFaint;
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i];
    const dx = ring.x - heli.x, dz = ring.z - heli.z;
    const reach = (ring.rangeM || 0) * k;
    if (Math.hypot(dx, dz) * k > R + reach) continue;
    ctx.beginPath();
    ctx.arc(cx + (dx * cos + dz * sin) * k, cy - (dx * sin - dz * cos) * k, reach, 0, TAU);
    ctx.fill();
    const sam = ringSam(ring);
    if (sam !== 'radar') ctx.setLineDash(sam === 'ir' ? IR_DASH : GUN_DASH);
    ctx.stroke();
    ctx.setLineDash(NO_DASH);
  }
  // bases
  const bases = basesOf(world);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = fontOf(700, 8, false);
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    const dx = base.x - heli.x, dz = base.z - heli.z;
    if (dx * dx + dz * dz > range * range) continue;
    const x = cx + (dx * cos + dz * sin) * k, y = cy - (dx * sin - dz * cos) * k;
    const closed = (base.closedUntil || 0) > world.t;
    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, TAU);
    ctx.fillStyle = C.blueFill;
    ctx.fill();
    ctx.strokeStyle = closed ? C.muted : C.blue;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.fillStyle = closed ? C.muted : C.ink;
    ctx.fillText('H', x, y + 0.5);
  }
  ctx.textBaseline = 'alphabetic';
  if (world.wing) {
    // the second helicopter always shows: beside the player it would lie under the player's own mark, so it is moved
    // clear of that, and beyond the range it stands on the rim, on the side it is on
    const dx = world.wing.x - heli.x, dz = world.wing.z - heli.z, d = Math.hypot(dx, dz) || 1;
    const out = Math.min(R - 6, Math.max(WING_CLEAR_PX, d * k)) / d;
    ctx.globalAlpha = d > range ? 0.75 : 1;
    wingMark(ctx, cx + (dx * cos + dz * sin) * out, cy - (dx * sin - dz * cos) * out, world.wing.yaw - Math.atan2(sin, cos), 5);
    ctx.globalAlpha = 1;
  }
  // contacts
  const ents = world.ents;
  ctx.lineWidth = 1.5;
  for (let i = 0; i < ents.length; i++) {
    const ent = ents[i];
    if (!isContact(ent)) continue;
    const dx = ent.x - heli.x, dz = ent.z - heli.z;
    const d2 = dx * dx + dz * dz;
    const air = ent.cls === 'air';
    if (d2 > range * range) {
      // an aircraft just beyond the picture: a tick on the rim says which way to look
      if (!air || d2 > range * range * 6.25) continue;
      const d = Math.sqrt(d2);
      ctx.strokeStyle = spots(ent) ? C.amber : C.red;
      const rx = (dx * cos + dz * sin) / d, ry = -(dx * sin - dz * cos) / d;
      ctx.beginPath();
      ctx.moveTo(cx + rx * (R - 5), cy + ry * (R - 5));
      ctx.lineTo(cx + rx * R, cy + ry * R);
      ctx.stroke();
      continue;
    }
    const x = cx + (dx * cos + dz * sin) * k, y = cy - (dx * sin - dz * cos) * k;
    ctx.strokeStyle = spots(ent) ? C.amber : C.red;
    if (air) {
      // a short line the way it is going, turned with the picture
      const vx = velX(ent), vz = velZ(ent);
      const pace = Math.hypot(vx, vz) || 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (vx * cos + vz * sin) / pace * 8, y - (vx * sin - vz * cos) / pace * 8);
      ctx.stroke();
      roof(ctx, x, y, 4);
      ctx.stroke();
      if (spots(ent)) {
        ctx.beginPath();
        ctx.arc(x, y, 6.5, 0, TAU);
        ctx.stroke();
      }
      if (world.heli.targetId === ent.id) {
        ctx.strokeStyle = C.white;
        ctx.lineWidth = 1;
        ctx.strokeRect(x - 6.5, y - 6.5, 13, 13);
        ctx.lineWidth = 1.5;
      }
    } else {
      diamond(ctx, x, y, 3.2);
      ctx.fillStyle = C.redFill;
      ctx.fill();
      ctx.stroke();
    }
  }
  // missiles coming at the helicopter
  const shots = world.shots;
  const now = time == null ? host.time || 0 : time;
  if (Math.floor(now * 6) % 2 === 0) {
    ctx.fillStyle = C.red;
    for (let i = 0; i < shots.length; i++) {
      const shot = shots[i];
      if (shot.target !== -1 || !shot.alive) continue;
      const dx = shot.x - heli.x, dz = shot.z - heli.z;
      if (dx * dx + dz * dz > range * range) continue;
      ctx.beginPath();
      ctx.arc(cx + (dx * cos + dz * sin) * k, cy - (dx * sin - dz * cos) * k, 2.6, 0, TAU);
      ctx.fill();
    }
  }
  // the steering point: a diamond in range, a caret on the rim beyond it
  const nav = host.nav;
  if (nav) {
    const dx = nav.x - heli.x, dz = nav.z - heli.z;
    const d = Math.hypot(dx, dz);
    ctx.strokeStyle = C.blue;
    ctx.fillStyle = C.blue;
    if (d <= range) {
      diamond(ctx, cx + (dx * cos + dz * sin) * k, cy - (dx * sin - dz * cos) * k, 4.2);
      ctx.stroke();
    } else {
      const rx = (dx * cos + dz * sin) / d, ry = -(dx * sin - dz * cos) / d;
      const tx = cx + rx * (R - 2), ty = cy + ry * (R - 2);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - rx * 9 - ry * 5, ty - ry * 9 + rx * 5);
      ctx.lineTo(tx - rx * 9 + ry * 5, ty - ry * 9 - rx * 5);
      ctx.closePath();
      ctx.fill();
    }
  }
  // the helicopter, nose up
  arrowhead(ctx, cx, cy, 0, 6.5);
  ctx.fillStyle = C.blue;
  ctx.fill();
  ctx.restore();
  // the rim, north, the range
  ctx.strokeStyle = 'rgba(141,240,200,.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.stroke();
  const nx = cx - sin * R, ny = cy - cos * R;
  ctx.fillStyle = C.pill;
  ctx.beginPath();
  ctx.arc(nx, ny, 6.5, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(141,240,200,.55)';
  ctx.stroke();
  ctx.fillStyle = C.hud;
  ctx.font = fontOf(700, 8.5, true);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('N', nx, ny + 0.5);
  ctx.textBaseline = 'alphabetic';
  if (bare) return;
  ctx.textAlign = 'right';
  ctx.font = fontOf(600, 9, true);
  ctx.fillText(SCOPE_LABELS[scopeIndex], box.x + box.w - 1, box.y + box.h - 2);
}

// ---------------------------------------------------------------------------------------------- the screen

const el = id => document.getElementById(id);
const esc = text => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const nowS = () => performance.now() / 1000;

export const isMapOpen = () => ui.open;
/** For tests and pictures: the view the map screen uses, and what is selected ({ type, id, x, z, name } or null). */
export const mapView = () => view;
export function setMapSelection(selection) {
  ui.sel = selection;
}
export function setMapChrome(top) {
  chrome.top = top;
}
/** The font families of the canvas text: { display, mono } as CSS font-family lists. */
export function setMapFonts(fonts) {
  if (fonts.display) FONT.display = fonts.display;
  if (fonts.mono) FONT.mono = fonts.mono;
  fontCache.clear();
  widths.clear();
}

export function openMap() {
  if (!canvas || ui.open) return;
  ui.open = true;
  followLine(game.map, game.sim, true);
  el('mapov').hidden = false;
  fitCanvas(true);
  if (!ui.everOpened) {
    ui.everOpened = true;
    fit(view, W, H);
  }
  const top = document.querySelector('#mapov .map-top');
  if (top) chrome.top = Math.max(48, Math.round(top.getBoundingClientRect().bottom));
  ui.pointers.clear();
  ui.pinch = 0;
  const mission = game.sim && game.sim.mission ? missionById(game.sim.mission.id) : null;
  const end = game.sim ? endHere(game.sim.front) : null;
  el('mapEyebrow').textContent = 'Tactical map' + (end ? ' · ' + standWords(end.here) : mission ? ' · ' + WORDS.span : '');
  el('mapTitle').textContent = mission ? mission.title : WORDS.cities;
  renderInfo();
  ui.paintedAt = ui.infoAt = -1e9;
  drawMap();
  if (!ui.raf) ui.raf = requestAnimationFrame(frame);
}
export function closeMap() {
  if (!ui.open) return;
  ui.open = false;
  el('mapov').hidden = true;
}
/** The map paints itself while it is open; the game's loop may call drawMap too, a second call in a frame does nothing. */
function frame() {
  ui.raf = 0;
  if (!ui.open) return;
  drawMap();
  ui.raf = requestAnimationFrame(frame);
}
function fitCanvas(force) {
  const w = window.innerWidth, h = window.innerHeight;
  const r = Math.min(window.devicePixelRatio || 1, 2);
  if (!force && w === W && h === H && r === ratio) return;
  W = w;
  H = h;
  ratio = r;
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
  resizeView(view, W, H);
}
export function drawMap() {
  if (!ui.open || !g) return;
  const now = performance.now();
  if (now - ui.paintedAt < 5) return;
  ui.paintedAt = now;
  fitCanvas(false);
  const world = game.sim;
  if (ui.follow && world) centreOn(view, world.heli.x, world.heli.z);
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  paintMap(g, view, chart, game, layers, now / 1000);
  if (now - ui.infoAt > 250) {
    ui.infoAt = now;
    showAdvice(el('mAdvice'), world, Boolean(ui.sel));
    refreshInfo();
  }
}

// ---- picking and the info panel

/** Everything a tap can land on, nearest wins; moving contacts get a head start over what stands still. */
function pick(px, py) {
  const world = game.sim;
  const items = [];
  for (const base of basesOf(world)) items.push({ type: 'base', id: base.id, x: base.x, z: base.z, name: base.name, bias: 4 });
  for (const asset of assetsOf(world)) items.push({ type: 'asset', id: asset.id, x: asset.x, z: asset.z, name: asset.name });
  if (world && world.front) {
    for (const place of LAUNCH_SITES) items.push({ type: 'site', id: place.id, x: place.x, z: place.z, name: place.name, bias: 5 });
    postItems(world, items);
    if (world.wing) items.push({ type: 'two', id: 0, x: world.wing.x, z: world.wing.z, name: 'Two', bias: 6 });
  }
  for (const town of TOWNS) if (townShown(town, view)) items.push({ type: 'town', id: town.name, x: town.x, z: town.z, name: town.name, bias: -6 });
  if (world) {
    for (const ent of world.ents) {
      if (!isContact(ent)) continue;
      const air = ent.cls === 'air';
      items.push({ type: air ? 'air' : 'unit', id: ent.id, x: ent.x, z: ent.z, name: air ? contactName(ent) : (specOf(ent) || {}).name || 'Unit', bias: air ? 8 : 2 });
    }
  }
  const hit = pickAt(view, px, py, items, PICK_RADIUS_PX);
  if (hit) {
    ui.sel = isSelected(hit.type, hit.id) ? null : hit;
  } else {
    screenToWorld(view, px, py, WPT);
    const inside = Math.abs(WPT.x) <= HALF_W_M && Math.abs(WPT.z) <= HALF_H_M;
    ui.sel = inside ? { type: 'point', id: 0, x: WPT.x, z: WPT.z, name: formatPosition(WPT.x, WPT.z) } : null;
  }
  renderInfo();
  ui.paintedAt = -1;
  drawMap();
}
/** The thing a selection points at as it is now (a contact moves, a base closes), or null when it is gone. */
function selected() {
  const sel = ui.sel, world = game.sim;
  if (!sel) return null;
  if (sel.type === 'base') return byId(basesOf(world), sel.id);
  if (sel.type === 'asset') return byId(assetsOf(world), sel.id);
  if (sel.type === 'site') return byId(LAUNCH_SITES, sel.id);
  if (sel.type === 'two') return world && world.wing;
  if (POST_ROWS[sel.type]) return postOf(world, sel);
  if (sel.type === 'air' || sel.type === 'unit') {
    const ent = world ? entById(world, sel.id) : null;
    return ent && isContact(ent) ? ent : null;
  }
  return sel;
}
const ROWS = {
  base: [['dist', 'Distance'], ['brg', 'Bearing'], ['eta', 'Flight time']],
  air: [['speed', 'Speed'], ['alt', 'Altitude'], ['hdg', 'Heading'], ['dist', 'Distance'], ['goal', 'Heading for'], ['impact', 'Impact in'], ['meet', 'Intercept in']],
  unit: [['dist', 'Distance'], ['brg', 'Bearing'], ['reach', 'Reach']],
  asset: [['hp', 'Condition'], ['dist', 'Distance'], ['brg', 'Bearing']],
  site: [['launchers', 'Launchers'], ['store', 'Drone store'], ['guards', 'Guards'], ['fed', 'Fed by'], ['behind', 'Behind the front'], ['dist', 'Distance'], ['eta', 'Flight time']],
  ...POST_ROWS,
  two: TWO_ROWS,
  town: [['dist', 'Distance'], ['brg', 'Bearing']],
  point: [['dist', 'Distance'], ['brg', 'Bearing'], ['eta', 'Flight time'], ['ground', 'Ground']],
};
const fields = {};
/** Builds the panel for what is selected; the numbers are filled in (and kept fresh) by refreshInfo. */
function renderInfo() {
  const box = el('mInfo');
  const sel = ui.sel;
  for (const key of Object.keys(fields)) delete fields[key];
  if (!sel || !selected()) {
    ui.sel = null;
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const rows = ROWS[sel.type].map(([key, label]) => `<span>${label}</span><div data-k="${key}"></div>`).join('');
  box.innerHTML = `<button class="mi-x" id="miX" aria-label="Close">×</button><div class="eyebrow" data-k="eyebrow"></div><h3>${esc(sel.name)}</h3>`
    + `<div class="mi">${rows}</div><p class="mi-note" data-k="note" hidden></p>`
    + '<div class="mi-act"><button class="btn sm primary" id="miSteer"></button><button class="btn sm" id="miClear" hidden>Stop flying there</button><button class="btn sm" id="miWing" hidden></button><button class="btn sm" id="miWing2" hidden></button></div>';
  for (const node of box.querySelectorAll('[data-k]')) fields[node.dataset.k] = node;
  el('miX').onclick = () => {
    ui.sel = null;
    renderInfo();
  };
  el('miSteer').onclick = steerToSelection;
  for (const [k, id] of ORDER_BUTTONS.entries()) el(id).onclick = () => {
    const goal = guardGoal();
    if (game.sim.front || sel.type === 'air') {
      const wanted = ordersFor(game.sim, sel.type, goal, sel.id)[k];
      if (wanted) emit('cmd:wing', wanted[1], wanted[2]);
    } else if (game.sim.wing.post && game.sim.wing.post.goal === goal) emit('cmd:wing', 'stay');
    else emit('cmd:wing', 'guard', goal);
    refreshInfo();
  };
  el('miClear').onclick = () => {
    ui.steerEnt = 0;
    emit('cmd:nav', null);
    emit('cmd:fly', null);
    refreshInfo();
  };
  box.hidden = false;
  el('mAdvice').hidden = true;
  refreshInfo();
}
/** The bar with what Control suggests leads to it. */
function pickSuggested() {
  const advice = suggested(game.sim);
  if (!advice) return;
  ui.sel = { type: advice.type, id: advice.id, x: advice.x, z: advice.z, name: advice.name };
  ui.follow = false;
  // (above the middle: the panel covers the lower part)
  centreOn(view, advice.x, advice.z + (W < 641 ? H * 0.12 * view.mPerPx : 0));
  renderInfo();
  ui.paintedAt = -1;
}
const ORDER_BUTTONS = ['miWing', 'miWing2'];
function steerToSelection() {
  const sel = ui.sel, thing = selected(), world = game.sim;
  if (!sel || !thing) return;
  if (sel.type === 'air' && world) {
    ui.steerEnt = sel.id;
    steerToContact(world);
  } else {
    ui.steerEnt = 0;
    // (a convoy drives on: the way leads to where it will be)
    const point = sel.type === 'convoy' ? convoyPoint(world, thing) : thing;
    emit('cmd:nav', { x: point.x, z: point.z, name: sel.name });
    ui.steerConvoy = sel.type === 'convoy' ? sel.id : 0;
  }
  refreshInfo();
  if (game.nav) emit('cmd:fly', game.nav);
}
/** What the second helicopter can be sent to guard, of what is selected: a landmark that stands, or a base; or ''. */
function guardGoal() {
  const sel = ui.sel, thing = selected(), world = game.sim;
  if (!sel || !thing || !world || !world.wing || (world.mission && world.mission.result)) return '';
  if (sel.type === 'asset') return thing.hp > 0 ? thing.id : '';
  if (sel.type === 'base' && world.front) return thing.kind === 'farp' && !isPoint(thing) && (thing.closedUntil || 0) <= world.t ? 'base:' + thing.id : '';
  return sel.type === 'base' && world.mission && world.mission.night ? 'base:' + thing.id : '';        // only there do drones come for a base
}
const NAV_SAME_M = 80;
function isSteeredTo(sel, thing) {
  if (sel.type === 'air') return ui.steerEnt === sel.id;
  const nav = game.nav;
  if (sel.type === 'convoy') return !!nav && ui.steerConvoy === sel.id && nav.name === sel.name;
  return !!nav && !ui.steerEnt && distanceM(nav.x, nav.z, thing.x, thing.z) < NAV_SAME_M;
}
function put(key, text) {
  const node = fields[key];
  if (node && node.textContent !== text) node.textContent = text;
}
/** The line over the name turns red for bad news (a closed base, a town in Russian hands). */
function flag(bad) {
  if (fields.eyebrow) fields.eyebrow.classList.toggle('bad', bad);
}
const KIND_WORDS = { airbase: 'Airbase', farp: 'Forward arming point', port: 'Port', bridge: 'Bridge', power: 'Power', works: 'Factory' };
/** Fills the panel's numbers from the simulation as it is this moment. */
function refreshInfo() {
  const sel = ui.sel;
  if (!sel) return;
  const thing = selected();
  if (!thing) {
    // a contact that was shot down or lost from radar: nothing more to say about it
    ui.sel = null;
    renderInfo();
    return;
  }
  const world = game.sim, heli = world ? world.heli : null;
  const d = heli ? distanceM(heli.x, heli.z, thing.x, thing.z) : NaN;
  const cruising = heli && Math.abs(heli.speed) > 15;
  const speed = cruising ? heli.speed : HELI.CRUISE_SPEED_MS;
  put('dist', heli ? formatKm(d) : '—');
  put('brg', heli ? formatBearing(bearingDeg(heli.x, heli.z, thing.x, thing.z)) : '—');
  put('eta', heli ? `${formatEta(etaSeconds(d, speed))} at ${Math.round(speed * 3.6)} km/h` : '—');
  const note = fields.note;
  let noteText = '';
  let steerWord = 'Fly there';
  if (sel.type === 'base') {
    const left = world ? (thing.closedUntil || 0) - world.t : 0;
    put('eyebrow', `${isPoint(thing) ? 'Rearm point' : KIND_WORDS[thing.kind] || 'Base'} · ${left > 0 && world.front && isLost(world.front.ground, thing.id) ? 'lost' : left > 0 ? closedWords(left) : 'open'}`);
    flag(left > 0);
    noteText = left > 0 && world.front ? shutNote(world, thing) : left > ALL_NIGHT_S ? 'It was hit: no fuel or weapons here tonight.' : left > 0 ? 'Hit by a missile strike: no fuel or weapons here until it reopens.' : isPoint(thing) ? 'Land on the pad to rearm and refuel. Nothing is mended here: that takes a base.' : 'Land on the pad to rearm, refuel and repair.';
  } else if (sel.type === 'air') {
    const goal = thing.goalAsset ? byId(assetsOf(world), thing.goalAsset) || basesOf(world).find(base => 'base:' + base.id === thing.goalAsset) || postOfGoal(thing.goalAsset) : null;
    const meet = interceptNow(world, thing);
    put('eyebrow', spots(thing) ? 'Spotter drone' : 'Air contact');
    put('speed', `${Math.round(groundSpeed(thing) * 3.6)} km/h`);
    put('alt', `${Math.round(thing.y / 10) * 10} m`);
    put('hdg', formatBearing(bearingDeg(0, 0, velX(thing), velZ(thing))));
    put('goal', goal ? goal.name : thing.ai && thing.ai.lost ? 'Jammed, off its course' : 'Unknown');
    put('impact', goal && !spots(thing) ? formatEta(etaSeconds(distanceM(thing.x, thing.z, goal.x, goal.z), groundSpeed(thing))) : '—');
    put('meet', meet && meet.ok ? formatEta(meet.t) : meet && meet.late ? 'Too far away' : 'Too fast to catch');
    steerWord = meet && !meet.ok ? 'Fly there anyway' : 'Fly to intercept';
    if (meet && meet.late && goal) noteText = `It reaches ${goal.name} before you can.${world.wing ? ' Send Two there, or take one that is nearer.' : ' Take one that is nearer.'}`;
    if (spots(thing)) noteText = spotterNote(world, thing);
  } else if (sel.type === 'unit') {
    const spec = GROUND[thing.kind] || {};
    put('eyebrow', spec.sam ? 'Air defence' : thing.cls === 'sea' ? 'Boat' : 'Ground unit');
    const ring = byId(ringsNow(world), thing.id);              // the simulation's figure: it follows the threat setting
    const reachM = ring ? ring.rangeM : 0;
    put('reach', reachM ? formatKm(reachM) + (spec.sam ? '' : ' (guns)') : 'No threat to aircraft');
    if (spec.sam === 'radar') noteText = 'Radar-guided missiles: flares do nothing. Stay low, or stay out of the ring.';
    if (spec.sam === 'ir') noteText = 'Heat-seeking missiles: flares decoy them.';
  } else if (sel.type === 'asset') {
    const maxHp = thing.maxHp || thing.hp;
    put('eyebrow', `Defend · ${thing.kind === 'works' && thing.id.endsWith('-yard') ? 'Rail yard' : KIND_WORDS[thing.kind] || thing.kind || 'site'}`);
    put('hp', thing.hp <= 0 ? 'Destroyed' : `${thing.hp} of ${maxHp} hits left`);
  } else if (sel.type === 'site') {
    const facts = siteFacts(world.front, LAUNCH_SITES.indexOf(thing));
    put('eyebrow', facts.launchers ? 'Launch site' : 'Launch site · out');
    flag(facts.launchers > 0);
    put('launchers', `${facts.launchers} of ${facts.launchersAll}`);
    put('store', facts.store ? `Standing, ${facts.drones} drones` : 'Destroyed');
    put('guards', facts.guards.length ? facts.guards.map(kind => GROUND[kind].name).join(', ') : 'None seen yet');
    put('behind', `${thing.km} km`);
    put('fed', feederOf(world.front, LAUNCH_SITES.indexOf(thing)));
    noteText = facts.launchers ? 'The autopilot hands over to you before the front.'
      : facts.there ? 'A new launcher has arrived on a lorry here. It is set up as soon as you are gone: burn the lorries first.'
      : `Nothing takes off here now. A new launcher ${facts.sent ? 'is on the road, and there' : 'comes by lorry'} in ${playTime(facts.back)} of play, if you let it through.`;
  } else if (sel.type === 'two') {
    noteText = describeTwo(world, put);
  } else if (POST_ROWS[sel.type]) {
    noteText = describePost(world, sel, thing, put, flag);
  } else if (sel.type === 'town') {
    const town = TOWNS.find(t => t.name === sel.id);
    const ours = !town || town.held !== 'ru';
    put('eyebrow', ours ? 'Town' : 'Town · Russian-held');
    flag(!ours);
  } else {
    const map = game.map;
    put('eyebrow', 'Map point');
    const sea = map ? map.isWater(thing.x, thing.z) : false, held = map ? map.isOccupied(thing.x, thing.z) : false;
    put('ground', map ? `${sea ? 'Water' : Math.round(map.heightAt(thing.x, thing.z) + HEIGHT_BASE_M) + ' m'}${held ? ' · Russian-held' : ''}` : '—');
  }
  const advice = suggested(world);
  if (advice && advice.type === sel.type && advice.id === sel.id) noteText = advice.type === 'air' ? noteText : `Control suggests it: ${advice.why} ${noteText}`;
  if (note) {
    if (note.textContent !== noteText) note.textContent = noteText;
    note.hidden = !noteText;
  }
  const steered = isSteeredTo(sel, thing);
  const steer = el('miSteer'), clear = el('miClear');
  if (steer && clear) {
    if (steer.textContent !== steerWord) steer.textContent = steerWord;
    steer.hidden = !world || sel.type === 'two' || (steered && !!heli.auto);
    clear.hidden = !steered;
    const stop = heli && heli.auto ? 'Stop flying there' : 'Clear steering';
    if (clear.textContent !== stop) clear.textContent = stop;
  }
  const send = el('miWing'), goal = guardGoal();
  if (send && world && (world.front || sel.type === 'air')) {
    const orders = world.wing && !(world.mission && world.mission.result) ? ordersFor(world, sel.type, goal, sel.id) : [];
    ORDER_BUTTONS.forEach((id, k) => {
      const node = el(id), words = orders[k] ? orders[k][0] : '';
      if (node.textContent !== words) node.textContent = words;
      node.hidden = !words;
    });
  } else if (send) {
    const word = goal && world.wing.post && world.wing.post.goal === goal ? 'Call Two back' : 'Send Two';
    if (send.textContent !== word) send.textContent = word;
    send.hidden = !goal;
  }
}

// ---- legend

const SVG = body => `<svg viewBox="0 0 22 16" width="22" height="16" aria-hidden="true">${body}</svg>`;
const LEGEND = [
  [SVG(`<circle cx="11" cy="8" r="6" fill="#08182c" stroke="${C.blue}" stroke-width="1.6"/><path d="M8.6 5v6M13.4 5v6M8.6 8h4.8" stroke="${C.ink}" stroke-width="1.4" fill="none"/>`), 'Base: rearm, refuel'],
  [SVG(`<path d="M6.5 2.5h9v6.3q-.8 3.6-4.5 5.2q-3.700-1.600-4.500-5.200z" fill="#2c1e06" stroke="${C.amber}" stroke-width="1.5"/>`), 'Defend'],
  [SVG(`<rect x="5" y="2" width="12" height="12" fill="#3a0a08" stroke="${C.red}" stroke-width="1.5"/><path d="M11 11.500V5M8.400 7.500L11 4.700l2.600 2.800" fill="none" stroke="${C.red}" stroke-width="1.4"/>`), 'Launch site (The front)'],
  [SVG(`<rect x="5" y="2" width="12" height="12" fill="#3a0a08" stroke="${C.red}" stroke-width="1.5"/><path d="M7.800 6.500a4.500 4.500 0 0 0 5.500 5M9.500 9.800L13 6" fill="none" stroke="${C.red}" stroke-width="1.4"/>`), 'Their radar, its area dotted'],
  [SVG(`<rect x="1" y="2" width="12" height="12" fill="#3a0a08" stroke="${C.red}" stroke-width="1.5"/><path d="M5.500 4.500h3v3h-3zM3 8.500h3v3H3zM8 8.500h3v3H8z" fill="none" stroke="${C.red}" stroke-width="1.1"/><path d="M13 8h9" stroke="${C.redText}" stroke-width="1.4" stroke-dasharray="3 2"/>`), 'Dump, and the roads from it'],
  [SVG(`<path d="M4 4h9v7H4zM13 7h5v4h-5z" fill="#3a0a08" stroke="${C.red}" stroke-width="1.4"/><path d="M6 13h2.500M14 13h2.500" stroke="${C.red}" stroke-width="2"/>`), 'Convoy we know of'],
  [SVG(`<rect x="5" y="2" width="12" height="12" fill="#3a0a08" stroke="${C.red}" stroke-width="1.5"/><path d="M7 10.500l8-5" stroke="${C.red}" stroke-width="1.5"/><circle cx="10" cy="10.500" r="1.700" fill="none" stroke="${C.red}" stroke-width="1.1"/>`), 'Howitzers that shell a base'],
  [SVG(`<path d="M5 11l6-7 6 7" fill="none" stroke="${C.red}" stroke-width="1.9"/><path d="M11 9l8-5" stroke="${C.red}" stroke-width="1.2"/>`), 'Air contact, 1 min ahead'],
  [SVG(`<circle cx="11" cy="8" r="7" fill="none" stroke="${C.amber}" stroke-width="1.4"/><path d="M7.500 10l3.500-4.500 3.500 4.500" fill="none" stroke="${C.amber}" stroke-width="1.7"/>`), 'Spotter drone: shoot it first'],
  [SVG(`<path d="M2 6.500h8V3.500L18 8l-8 4.500v-3H2z" fill="${C.red}" stroke="${C.red}" stroke-width="1.3"/>`), 'Their attack (blue: ours)'],
  [SVG(`<path d="M2 6.500h8V3.500L18 8l-8 4.500v-3H2z" fill="#3a0a08" stroke="${C.red}" stroke-width="1.5"/>`), 'Attack that gathers'],
  [SVG(`<path d="M11 3l5 5-5 5-5-5z" fill="#3a0a08" stroke="${C.red}" stroke-width="1.5"/>`), 'Ground unit, boat'],
  [SVG(`<circle cx="11" cy="8" r="6.2" fill="rgba(255,70,54,.12)" stroke="${C.red}" stroke-width="1.3"/>`), 'Air defence: radar'],
  [SVG(`<circle cx="11" cy="8" r="6.2" fill="rgba(255,70,54,.12)" stroke="${C.red}" stroke-width="1.3" stroke-dasharray="3 2.4"/>`), 'Air defence: heat-seeking'],
  [SVG(`<rect x="1" y="2" width="20" height="12" fill="#5a2320"/><path d="M1 8l6-6M1 14L13 2M7 14L19 2M13 14l8-8" stroke="#c8463c" stroke-width=".9"/><path d="M1 2h20" stroke="${C.front}" stroke-width="2.2"/>`), 'Russian-held, front line'],
  [SVG(`<path d="M11 2l5 12-5-3.600-5 3.600z" fill="${C.blue}" stroke="#fff" stroke-width="1"/>`), 'You'],
  [SVG(`<path d="M11 3l4 9H7z" fill="${C.blue}"/>`), 'Two: tap for orders (The front)'],
  [SVG(`<circle cx="11" cy="8" r="5" fill="none" stroke="${C.hud}" stroke-width="1.8"/><circle cx="11" cy="8" r="7.300" fill="none" stroke="${C.hud}" stroke-width=".8"/>`), 'What Control suggests'],
  [SVG(`<circle cx="11" cy="8" r="6.2" fill="none" stroke="${C.blue}" stroke-width="1.1"/>`), 'Fuel range'],
  [SVG(`<path d="M2 8h18" stroke="${C.blue}" stroke-width="1.6" stroke-dasharray="5 3"/>`), 'Steering'],
];
/** The legend's markup: a heading that opens and closes it, and a row for every mark on the map. */
export function legendHtml() {
  const rows = LEGEND.map(([icon, text]) => `<div>${icon}<span>${text}</span></div>`).join('');
  return `<button class="ml-head" id="mlHead" aria-expanded="${ui.legendOpen}">Legend</button><div class="ml-rows">${rows}</div>`;
}
function renderLegend() {
  const box = el('mLegend');
  if (!box) return;
  box.innerHTML = legendHtml();
  box.classList.toggle('open', ui.legendOpen);
  el('mlHead').onclick = () => {
    ui.legendOpen = !ui.legendOpen;
    box.classList.toggle('open', ui.legendOpen);
    el('mlHead').setAttribute('aria-expanded', String(ui.legendOpen));
  };
}

// ---- wiring

function readCssLook() {
  const style = getComputedStyle(document.documentElement);
  const read = name => style.getPropertyValue(name).trim();
  const display = read('--f-display'), mono = read('--f-mono');
  if (display || mono) setMapFonts({ display, mono });
  for (const [key, name] of [['hud', '--hud'], ['amber', '--amber'], ['red', '--red'], ['blue', '--blue'], ['ink', '--ink'], ['muted', '--muted']]) {
    const value = read(name);
    if (value) C[key] = value;
  }
}
function fetchLines() {
  if (typeof fetch !== 'function') return;
  fetch(current().lines).then(reply => (reply.ok ? reply.json() : null)).then(lines => {
    if (lines) layers = prepareLines(lines, game.map);
  }).catch(() => {});
}
/**
 * Wires the map screen. options: { map (default game.map), lines (data/lines.json already loaded; fetched here
 * when left out), chart (a chart already rendered) }. Renders the chart once and hands it to the radar scope.
 */
export function initMap(options = {}) {
  canvas = el('mapc');
  g = canvas.getContext('2d');
  readCssLook();
  const map = options.map || game.map;
  if (options.chart) chart = options.chart;
  else if (map) {
    chart = renderChart(map, (w, h) => {
      const made = document.createElement('canvas');
      made.width = w;
      made.height = h;
      return made;
    });
  }
  if (map) { drawnHeld = map.layers[COVER.occupied].slice(); drawnMark = map.heldMark || 0; }
  setScopeChart(chart);
  if (options.lines) layers = prepareLines(options.lines, map);
  else {
    layers = prepareLines(null, map);
    fetchLines();
  }
  ui.legendOpen = window.innerWidth > 720 && window.innerHeight > 520;
  renderLegend();
  on('sim', event => {
    if (event.type === 'impact') noteImpact(event.asset, nowS());
  });
  // steering set (or cleared) by anyone else ends the chase, or the next refresh would take it back
  on('cmd:nav', point => {
    if (!point || point.ent !== ui.steerEnt) ui.steerEnt = 0;
  });
  for (const name of ['cmd:start', 'cmd:restart', 'cmd:title', 'cmd:world']) on(name, forgetSortie);
  window.addEventListener('resize', () => {
    if (!ui.open) return;
    fitCanvas(false);
    const top = document.querySelector('#mapov .map-top');
    if (top) chrome.top = Math.max(48, Math.round(top.getBoundingClientRect().bottom));
  });
  wirePointers();
  const centre = () => ({ x: W / 2, y: H / 2 });
  el('mIn').onclick = () => zoomAt(view, 1.5, centre().x, centre().y);
  el('mOut').onclick = () => zoomAt(view, 1 / 1.5, centre().x, centre().y);
  el('mAdvice').onclick = pickSuggested;
  el('mMe').onclick = () => {
    const world = game.sim;
    if (!world) return;
    ui.follow = true;
    centreOn(view, world.heli.x, world.heli.z);
  };
  el('mClose').onclick = () => {
    emit('cmd:map');
    if (ui.open) closeMap();              // nobody answered the command: close it ourselves
  };
}
/** A new sortie: contact numbers start again, so nothing picked, chased or tracked may carry over. */
function forgetSortie() {
  ui.sel = null;
  ui.steerEnt = 0;
  struck.clear();
  clearTrails();
}
function wirePointers() {
  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId);
    ui.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    ui.moved = ui.pointers.size > 1;
    if (ui.pointers.size === 2) ui.pinch = pointerSpread();
  });
  canvas.addEventListener('pointermove', event => {
    const pointer = ui.pointers.get(event.pointerId);
    if (!pointer) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (ui.pointers.size === 1) {
      if (!ui.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
      ui.moved = true;
      ui.follow = false;
      pan(view, dx, dy);
    } else if (ui.pointers.size === 2 && ui.pinch > 0) {
      // two fingers: the map follows their middle and grows with their spread
      const spread = pointerSpread();
      let mx = 0, my = 0;
      for (const p of ui.pointers.values()) {
        mx += p.x / 2;
        my += p.y / 2;
      }
      zoomAt(view, spread / ui.pinch, mx, my);
      pan(view, dx / 2, dy / 2);
      ui.pinch = spread;
      ui.moved = true;
      ui.follow = false;
    }
  });
  const lift = event => {
    const had = ui.pointers.has(event.pointerId);
    ui.pointers.delete(event.pointerId);
    if (ui.pointers.size < 2) ui.pinch = 0;
    if (had && !ui.moved && ui.pointers.size === 0 && event.type === 'pointerup') pick(event.clientX, event.clientY);
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    zoomAt(view, Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
  }, { passive: false });
}
function pointerSpread() {
  let ax = 0, ay = 0, first = true, spread = 0;
  for (const p of ui.pointers.values()) {
    if (first) {
      ax = p.x;
      ay = p.y;
      first = false;
    } else spread = Math.hypot(p.x - ax, p.y - ay);
  }
  return Math.max(1, spread);
}
