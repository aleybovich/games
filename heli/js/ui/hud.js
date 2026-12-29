// The flight HUD, painted on a canvas above the 3D view in the manner of a helmet display: heading tape, speed and
// height, the target and its lock, incoming missiles, fuel and damage. The view of the world is the point, so what
// can be is bare (an outlined number, not a box), what belongs to a thing in the view is written beside it (the
// target's name, range and lock on its bracket), and nothing is painted over the helicopter. Where each thing goes comes from
// model/hud-layout.js, which this file also applies to the DOM parts of the flight screen (buttons, messages),
// so the two cannot drift apart. `paintHud` is the painter itself: it needs only a 2D context, a layout, the
// game and a way to turn a world point into a screen point, so tests/harness/hud-shot.mjs can run it in Node.
import { THREE } from '../engine/three.js';
import { gfx, IS_TOUCH } from '../engine/gfx.js';
import { HELI, GUN, FLARE, FLIGHT, AIR, GROUND, MISSILE } from '../model/config.js';
import { flightLayout, arrowPlace } from '../model/hud-layout.js';
import { rocketImpactPoint, rocketAirShot } from '../model/weapons.js';
import { tankerStage, fuelShare, secondsToTruck, liftWords } from '../model/tanker.js';
import { STICK } from '../model/stick.js';
import { isTurned } from '../model/look.js';
import { game } from '../game/state.js';
import { on, emit } from '../game/bus.js';
import { $ } from './dom.js';

const C = {
  hud: '#8dff9a', dim: 'rgba(141,255,154,.62)', faint: 'rgba(141,255,154,.3)', rung: 'rgba(141,255,154,.45)', ghost: 'rgba(141,255,154,.14)',
  amber: '#ffc04d', red: '#ff5a4d', hot: '#ffd9d4', blue: '#9cd2ff', blueDim: 'rgba(156,210,255,.6)', ink: '#e9f7ea',
  back: 'rgba(4,10,7,.56)', glass: 'rgba(4,10,7,.4)', solid: 'rgba(4,10,7,.92)', halo: 'rgba(0,0,0,.5)', outline: 'rgba(0,0,0,.72)', shade: 'rgba(0,0,0,.26)',
};
const DISPLAY = '"Chakra Petch","Segoe UI",system-ui,sans-serif', MONO = '"IBM Plex Mono",ui-monospace,Menlo,Consolas,monospace';
const F = {
  huge: '600 30px ' + DISPLAY, line: '600 12px ' + DISPLAY, mid: '600 13px ' + DISPLAY, label: '600 11px ' + DISPLAY, small: '600 10px ' + DISPLAY,
  warn: '700 11px ' + DISPLAY, mono: '500 11px ' + MONO, monoBold: '600 13px ' + MONO, tiny: '500 9px ' + MONO,
  readout: '600 13px ' + MONO, replay: '600 15px ' + MONO, note: '500 10px ' + MONO,
};
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const KMH = 3.6;

const FAR_M = 4000;                 // how far out the nose mark, the path marker and the horizon are projected
const BASE_MARK_RANGE_M = 12000;
const CONTACT_LABEL_RANGE_M = 20000;
const LADDER_STEP_DEG = 5, LADDER_MAX_DEG = 20;
const TAPE_SPAN_DEG = 100;          // the heading tape shows this much of the compass
const TAPE_MIN_PX_PER_DEG = 2;      // a short tape shows less of the compass rather than crowding it
const AMMO_CELLS = 5.4, AMMO_GUN_CELLS = 1.4;      // the line of weapon counts: the gun's four figures take a wider cell
const VS_FULL_MS = 12;              // the climb arrow is at its longest at this
const VS_SHOWN_MS = 0.7;            // and is not shown under this
const PULL_UP_S = 3;                // warn when the ground ahead is this many seconds away
const TIGHT_CTX_PX = 140;           // a context button narrower than this gets smaller letters (css: body.tightctx)
const SOLID_LINE = [], LADDER_DASH = [5, 4], RING_DASH = [2, 6], THREAD_DASH = [2, 3];
const CARDINALS = ['N', '03', '06', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'];
const WARNINGS = { pullup: 'PULL UP', missile: 'MISSILE', lock: 'RADAR LOCK', radar: 'RADAR', fuel: 'FUEL', gunhot: 'GUN HOT' };

/* ---------- small caches, so that a frame makes no strings it made the frame before ---------- */
const SLOTS = 128, FIXED_SLOTS = 40, LADDER_SLOT = 28;   // fixed slots 0..22 are named where used; the ladder has 24..32
const memoKey = new Float64Array(SLOTS).fill(NaN);
const memoText = new Array(SLOTS).fill('');
let nextSlot = FIXED_SLOTS;
function memo(slot, key, make) {
  if (memoKey[slot] !== key) {
    memoKey[slot] = key;
    memoText[slot] = make(key);
  }
  return memoText[slot];
}
/** A slot for a label whose owner comes and goes (a contact, a base): the same owner gets the same slot most frames. */
function looseSlot() {
  nextSlot = nextSlot + 1 < SLOTS ? nextSlot + 1 : FIXED_SLOTS;
  return nextSlot;
}
const asText = v => String(v);
const asMetres = v => v + ' m';
const asDistance = m => (m >= 1000 ? (m / 1000).toFixed(m >= 20000 ? 0 : 1) + ' km' : m + ' m');
const asPercent = v => v + '%';
const asLocking = v => 'LOCKING ' + v + '%';
const asClosing = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + ' km/h';
const asHeading = v => (v < 10 ? '00' : v < 100 ? '0' : '') + v;
const asLitres = v => v + ' L';
const asMinutes = v => v + ' MIN';
const asAsl = v => 'ASL ' + v + ' M';
const asHeight = v => v + ' m up';
const asScore = v => v.toLocaleString('en-US') + ' PTS';
const asEta = s => (s >= 60 ? Math.floor(s / 60) + ' min ' : '') + (s % 60) + ' s';
const asReplay = tenths => 'REPLAY ' + (tenths < 0 ? '−' : '') + (Math.abs(tenths) / 10).toFixed(1) + ' s';
const asHour = minutes => Math.floor(minutes / 60) + ':' + (minutes % 60 < 10 ? '0' : '') + (minutes % 60);
function asClock(seconds) {
  const s = seconds % 60;
  return 'T+' + Math.floor(seconds / 60) + ':' + (s < 10 ? '0' : '') + s;
}
/** Distance rounded the way it is shown, as the cache key: tens of metres under a kilometre, hundreds over. */
const distanceKey = m => (m >= 1000 ? Math.round(m / 100) * 100 : Math.round(m / 10) * 10);

const nameOf = {};
function entityName(kind) {
  if (!nameOf[kind]) nameOf[kind] = ((AIR[kind] || GROUND[kind] || { name: kind }).name || kind).toUpperCase();
  return nameOf[kind];
}
const upper = {};
const upperOf = text => upper[text] || (upper[text] = String(text).toUpperCase());

/* ---------- drawing helpers: `g` is the context being painted, set at the top of paintHud ---------- */
let g = null;
const P = { x: 0, y: 0, behind: false }, Q = { x: 0, y: 0, behind: false }, R = { x: 0, y: 0, behind: false };

function roundRect(x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
/** The dark glass behind an instrument's text. */
function panel(b) {
  roundRect(b.x, b.y, b.w, b.h, 4);
  g.fillStyle = C.back;
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = C.ghost;
  g.stroke();
}
/**
 * Steps into an instrument's box: after this the box's top-left is 0,0 and one unit is one design pixel, however
 * much the layout has enlarged the instrument for a big screen. Returns the box in those units; g.restore() leaves.
 */
const local = { x: 0, y: 0, w: 0, h: 0 };
function enter(b, zoom) {
  g.save();
  g.translate(b.x, b.y);
  g.scale(zoom, zoom);
  local.w = b.w / zoom;
  local.h = b.h / zoom;
  return local;
}
/** Strokes the current path in colour over a dark edge, so a thin line reads against a bright sky as well as a dark one. */
function stroke(color, width) {
  g.lineWidth = width + 2;
  g.strokeStyle = C.halo;
  g.stroke();
  g.lineWidth = width;
  g.strokeStyle = color;
  g.stroke();
}
/** Text inside an instrument (it has its own backing). */
function text(str, x, y, color, font, align) {
  g.font = font;
  g.textAlign = align || 'left';
  g.fillStyle = color;
  g.fillText(str, x, y);
}
/** Text out in the view: outlined in dark so it reads over anything, and enlarged with the instruments on a big screen. */
let labelZoom = 1;
function label(str, x, y, color, font, align) {
  if (labelZoom !== 1) {
    g.save();
    g.translate(x, y);
    g.scale(labelZoom, labelZoom);
    outlined(str, 0, 0, color, font, align);
    g.restore();
    return;
  }
  outlined(str, x, y, color, font, align);
}
function outlined(str, x, y, color, font, align) {
  g.font = font;
  g.textAlign = align || 'left';
  g.lineJoin = 'round';
  g.lineWidth = 3;
  g.strokeStyle = C.outline;
  g.strokeText(str, x, y);
  g.fillStyle = color;
  g.fillText(str, x, y);
}
/**
 * Room for words in the view: each label out there claims the patch it covers, and one that would land on a patch
 * already claimed is left out (its mark is still drawn). The most important labels are painted first.
 */
const MAX_PATCHES = 44, LETTER_W = 6.2;
const patches = new Float64Array(MAX_PATCHES * 4);
let patchCount = 0;
/** Keeps a patch whatever is there already: the instruments' and the buttons' own places, of which some overlap. */
function reserve(x, y, w, h) {
  if (patchCount >= MAX_PATCHES) return;
  patches[patchCount * 4] = x;
  patches[patchCount * 4 + 1] = y;
  patches[patchCount * 4 + 2] = w;
  patches[patchCount * 4 + 3] = h;
  patchCount += 1;
}
function reserveBox(b) { reserve(b.x, b.y, b.w, b.h); }
/** Takes a patch for a label, if nothing has it yet: false when something has. */
function claim(x, y, w, h) {
  for (let i = 0; i < patchCount * 4; i += 4) {
    if (x < patches[i] + patches[i + 2] && x + w > patches[i] && y < patches[i + 1] + patches[i + 3] && y + h > patches[i + 1]) return false;
  }
  reserve(x, y, w, h);
  return true;
}
const wordsWidth = letters => letters * LETTER_W * labelZoom;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** Words that may stand in one of several places: the first place that is on the screen and free is claimed and left in `spot`. */
const spot = { x: 0, y: 0 };
function trySpot(L, x, y, w, h) {
  if (x < 2 || y < 2 || x + w > L.W - 2 || y + h > L.H - 2 || !claim(x, y, w, h)) return false;
  spot.x = x;
  spot.y = y;
  return true;
}
function bar(x, y, w, share, color) {
  g.fillStyle = C.halo;               // out in the view: a dark bed, so the bar reads over a bright sky
  g.fillRect(x - 1, y - 1, w + 2, 5);
  g.fillStyle = C.ghost;
  g.fillRect(x, y, w, 3);
  g.fillStyle = color;
  g.fillRect(x, y, w * (share < 0 ? 0 : share > 1 ? 1 : share), 3);
}
function diamondPath(x, y, r) {
  g.beginPath();
  g.moveTo(x, y - r);
  g.lineTo(x + r, y);
  g.lineTo(x, y + r);
  g.lineTo(x - r, y);
  g.closePath();
}
const onScreen = (p, L, margin) => !p.behind && p.x > margin && p.x < L.W - margin && p.y > margin && p.y < L.H - margin;
const blink = (time, perSecond) => Math.floor(time * perSecond * 2) % 2 === 0;
const wrapPi = a => {
  let d = a % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};

/* ---------- what another module may plug in ---------- */
let scopePainter = null, scopeRange = null;
/**
 * The radar scope's painter: fn(g, box, game, time, bare), box = layout.scope { x, y, w, h } (a circle inscribed in
 * it); `bare` is true: the HUD writes the range itself, on the small button under the scope, from `rangeLabel()`.
 * ui/map-ui.js: paintScope and scopeRangeLabel are the pair.
 */
export function setScopePainter(fn, rangeLabel) {
  scopePainter = fn;
  scopeRange = rangeLabel || null;
}

let messageUp = () => false;
/** Tells the HUD whether a message is being shown (ui/messages.js: messageShowing): it has the objective's line while it is. */
export function setMessageProbe(fn) { messageUp = fn || (() => false); }

let rocketSight = rocketImpactPoint;
/** Swaps the rockets' sight (the test pictures do): fn(sim, map) -> { x, y, z, ok }; no pipper while `ok` is false. */
export function setRocketSight(fn) { rocketSight = fn; }
function rocketImpact(sim, map) {
  if (!rocketSight || !map) return null;
  const at = rocketSight(sim, map);
  return at && at.ok !== false && Number.isFinite(at.x) && Number.isFinite(at.y) && Number.isFinite(at.z) ? at : null;
}

/* ---------- the world, as the pilot's eye sees it through the display ---------- */

/** The horizon and a light pitch ladder, drawn about the helicopter's own heading so they sit in front of its nose. Front seat only. */
function paintLadder(L, heli, project) {
  // only in the open middle of the view: under the heading tape and what hangs from it, and as far below the middle
  const top = Math.max(L.heading.y + L.heading.h, L.shape === 'upright' ? 0 : L.log.y + L.log.h) + 8;
  const bottom = L.centre.y + (L.centre.y - top);
  g.lineCap = 'butt';
  for (let deg = -LADDER_MAX_DEG; deg <= LADDER_MAX_DEG; deg += LADDER_STEP_DEG) {
    const wide = deg === 0 ? 11 : 3.2, gap = deg === 0 ? 4.2 : 1.2;
    const elevation = deg * DEG, flat = Math.cos(elevation) * FAR_M, up = Math.sin(elevation) * FAR_M;
    for (let side = -1; side <= 1; side += 2) {
      const a0 = heli.yaw + side * gap * DEG, a1 = heli.yaw + side * wide * DEG;
      project(heli.x + Math.sin(a0) * flat, heli.y + up, heli.z - Math.cos(a0) * flat, P);
      project(heli.x + Math.sin(a1) * flat, heli.y + up, heli.z - Math.cos(a1) * flat, Q);
      if (P.behind || Q.behind) continue;
      if (Math.min(P.y, Q.y) < top || Math.max(P.y, Q.y) > bottom) continue;
      g.beginPath();
      g.moveTo(P.x, P.y);
      g.lineTo(Q.x, Q.y);
      g.setLineDash(deg < 0 ? LADDER_DASH : SOLID_LINE);
      g.lineWidth = 3;                    // a soft dark edge first, so the rung shows against a bright sky too
      g.strokeStyle = C.shade;
      g.stroke();
      g.lineWidth = deg === 0 ? 1.3 : 1;
      g.strokeStyle = deg === 0 ? C.dim : C.rung;
      g.stroke();
      if (deg !== 0 && side === 1) {
        g.setLineDash(SOLID_LINE);
        outlined(memo(LADDER_SLOT + deg / LADDER_STEP_DEG, deg, asText), Q.x + 5, Q.y + 3, C.rung, F.tiny, 'left');
      }
    }
  }
  g.setLineDash(SOLID_LINE);
}

/**
 * Where the nose points, on the screen: left in R. Out of the picture it is the middle of the view; while the player
 * looks around (`aside`) that would be a lie, and `behind` says that there is no nose mark to draw.
 */
function noseAt(L, heli, project, aside) {
  const cp = Math.cos(heli.pitch);
  project(heli.x + Math.sin(heli.yaw) * cp * FAR_M, heli.y + Math.sin(heli.pitch) * FAR_M, heli.z - Math.cos(heli.yaw) * cp * FAR_M, R);
  if (!onScreen(R, L, 20)) {
    R.x = L.centre.x;
    R.y = L.centre.y;
    R.behind = aside;
  }
}
/**
 * The nose mark and, while something threatens, the ring of threat bearings round it. From the front seat (`seat`)
 * also the flight-path marker; seen from outside the helicopter itself shows where it is going, and a second green
 * mark over it only asks to be explained. `aside`: how far to the right the player has turned the view to look around,
 * or null. Leaves the nose point in R.
 */
function paintNose(L, heli, project, time, seat, aside) {
  noseAt(L, heli, project, aside !== null);
  // -o- : where the nose points
  if (!R.behind) {
    g.beginPath();
    g.moveTo(R.x - 18, R.y);
    g.lineTo(R.x - 6, R.y);
    g.moveTo(R.x + 6, R.y);
    g.lineTo(R.x + 18, R.y);
    g.moveTo(R.x, R.y - 6);
    g.lineTo(R.x, R.y - 11);
    g.moveTo(R.x + 4, R.y);
    g.arc(R.x, R.y, 4, 0, TAU);
    stroke(C.hud, 1.4);
  }

  // the flight-path marker: where the helicopter is actually going
  const ground = Math.abs(heli.speed);
  if (seat && (ground > 4 || Math.abs(heli.vs) > 2)) {
    const sign = heli.speed < 0 ? -1 : 1;
    const length = Math.hypot(heli.speed, heli.vs) || 1;
    project(heli.x + Math.sin(heli.yaw) * sign * ground / length * FAR_M, heli.y + heli.vs / length * FAR_M,
      heli.z - Math.cos(heli.yaw) * sign * ground / length * FAR_M, P);
    if (onScreen(P, L, 12) && Math.hypot(P.x - R.x, P.y - R.y) > 9) {
      g.beginPath();
      g.arc(P.x, P.y, 5, 0, TAU);
      g.moveTo(P.x - 5, P.y);
      g.lineTo(P.x - 11, P.y);
      g.moveTo(P.x + 5, P.y);
      g.lineTo(P.x + 11, P.y);
      g.moveTo(P.x, P.y - 5);
      g.lineTo(P.x, P.y - 9);
      stroke(C.dim, 1.1);
    }
  }

  // the warning receiver: a ring round the nose mark with the threat's bearing on it (up is ahead, or
  // while the player looks around the way they look: the ring belongs to the view it is drawn in)
  const warn = heli.warn;
  if (warn && (warn.radar > 0 || warn.missiles > 0)) {
    const hot = warn.missiles > 0 || warn.radar > 1;
    const color = hot ? C.red : C.amber;
    const relative = wrapPi(warn.bearing - heli.yaw - (aside || 0)) - Math.PI / 2;
    g.beginPath();
    g.setLineDash(RING_DASH);
    g.arc(R.x, R.y, 30, 0, TAU);
    g.lineWidth = 1;
    g.strokeStyle = C.faint;
    g.stroke();
    g.setLineDash(SOLID_LINE);
    if (!hot || blink(time, 3)) {
      g.beginPath();
      g.arc(R.x, R.y, 30, relative - 0.3, relative + 0.3);
      stroke(color, 3);
      g.beginPath();
      g.moveTo(R.x + Math.cos(relative) * 36, R.y + Math.sin(relative) * 36);
      g.lineTo(R.x + Math.cos(relative - 0.14) * 44, R.y + Math.sin(relative - 0.14) * 44);
      g.lineTo(R.x + Math.cos(relative + 0.14) * 44, R.y + Math.sin(relative + 0.14) * 44);
      g.closePath();
      g.fillStyle = color;
      g.fill();
    }
  }
}

/**
 * An arrow on the circle round the helicopter, pointing at something that is out of view. Where it stands and which
 * way it points is model/hud-layout.js: arrowPlace (something behind is always "turn round", never up; an arrow
 * that points down stands on a floor over the buttons, beside the helicopter; two arrows never share a spot). Its
 * words (a note, and a title over it) stand outside the circle, so they never come onto the helicopter: straight out
 * from the arrow (beside it, for one on the floor), or where that place is taken (the speed, the height, a button,
 * another arrow's words) a step or two along the circle to either side, or right under the arrow or over it (an
 * arrow that stands between the speed and the helicopter has no other room); where all of those are taken the
 * arrow stands without words. The first arrow painted gets the first choice.
 */
const ARROW_WORD_STEPS = [0, 1, -1, 2, -2, 3, -3];
function arrowWords(L, tx, ty, half, tall, row, note, noteFont, title, color) {
  if (!trySpot(L, tx - half, ty - (title ? row / 2 : 0) - 9 * labelZoom, half * 2, tall)) return false;
  if (title) label(title, tx, ty - row / 2, color, F.small, 'center');
  label(note, tx, ty + (title ? row / 2 : 0), title ? C.ink : color, noteFont || F.note, 'center');
  return true;
}
const arrowsPlaced = [];              // this frame's arrows, for model/hud-layout.js: arrowPlace
const arrowAt = { x: 0, y: 0, dx: 0, dy: 1, floored: false };
function edgeArrow(L, p, color, size, note, noteFont, title) {
  const { x, y, dx, dy, floored } = arrowPlace(L, p, size, arrowsPlaced, arrowAt);
  const cx = L.heli.x + L.heli.w / 2;
  const nx = -dy, ny = dx;
  g.beginPath();
  g.moveTo(x + dx * size, y + dy * size);
  g.lineTo(x - dx * size * 0.6 + nx * size * 0.7, y - dy * size * 0.6 + ny * size * 0.7);
  g.lineTo(x - dx * size * 0.2, y - dy * size * 0.2);
  g.lineTo(x - dx * size * 0.6 - nx * size * 0.7, y - dy * size * 0.6 - ny * size * 0.7);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = C.halo;
  g.stroke();
  reserve(x - size, y - size, size * 2, size * 2);       // no words on this arrow
  if (!note) return;
  const row = 11 * labelZoom, out = size + 13 * labelZoom + (title ? row / 2 : 0);
  const half = wordsWidth(Math.max(note.length, title ? title.length : 0)) / 2 + 6;
  const tall = (title ? row * 2 : row) + 4, step = tall + 4;
  const away = x < cx ? -1 : 1, firstRow = (title ? row / 2 : 0) + 9 * labelZoom;      // from the top of the words to where they are written
  if (floored && arrowWords(L, x + away * (size + 4 + half), y - tall / 2 + firstRow, half, tall, row, note, noteFont, title, color)) return;
  for (let i = 0; i < ARROW_WORD_STEPS.length; i++) {
    const along = ARROW_WORD_STEPS[i] * step;
    const tx = clamp(x + dx * out + nx * along, half + 2, L.W - half - 2), ty = y + dy * out + ny * along + 3;
    if (arrowWords(L, tx, ty, half, tall, row, note, noteFont, title, color)) return;
  }
  const tx = clamp(x + away * half / 2, half + 2, L.W - half - 2);
  if (arrowWords(L, tx, y + size + 2 + firstRow, half, tall, row, note, noteFont, title, color)) return;
  arrowWords(L, tx, y - size - 2 - tall + firstRow, half, tall, row, note, noteFont, title, color);
}

function paintBases(L, sim, nav, project) {
  const heli = sim.heli, bases = sim.bases;
  for (let i = 0; i < bases.length; i++) {
    const base = bases[i];
    const distance = Math.hypot(base.x - heli.x, base.z - heli.z);
    if (distance > BASE_MARK_RANGE_M || distance < 150) continue;
    if (nav && Math.hypot(base.x - nav.x, base.z - nav.z) < 300) continue;      // the nav mark stands on it already
    project(base.x, base.y || 0, base.z, P);
    if (!onScreen(P, L, 8)) continue;
    const closed = base.closedUntil > sim.t;
    const color = closed ? C.amber : C.blue;
    // a small house on a stalk over the pad
    const y = P.y - 16;
    g.beginPath();
    g.moveTo(P.x, P.y - 2);
    g.lineTo(P.x, y + 5);
    g.moveTo(P.x - 5, y + 5);
    g.lineTo(P.x - 5, y - 1);
    g.lineTo(P.x, y - 6);
    g.lineTo(P.x + 5, y - 1);
    g.lineTo(P.x + 5, y + 5);
    g.closePath();
    stroke(color, 1.2);
    if (!claim(P.x + 8, y - 10 * labelZoom, wordsWidth(base.name.length), 24 * labelZoom)) continue;
    label(upperOf(base.name), P.x + 10, y, color, F.small, 'left');
    label(closed ? 'CLOSED' : memo(looseSlot(), distanceKey(distance), asDistance), P.x + 10, y + 11 * labelZoom, color, F.note, 'left');
  }
}

function paintNav(L, sim, nav, map, project) {
  const heli = sim.heli;
  const distance = Math.hypot(nav.x - heli.x, nav.z - heli.z);
  const ground = nav.y != null ? nav.y : map && map.heightAt ? map.heightAt(nav.x, nav.z) : heli.y - heli.agl;
  project(nav.x, ground, nav.z, P);
  const slot = looseSlot(), etaSlot = looseSlot();
  const far = memo(slot, distanceKey(distance), asDistance);
  if (!onScreen(P, L, 16)) {
    edgeArrow(L, P, C.blue, 10, far, F.note);
    return;
  }
  const y = P.y - 20;
  g.beginPath();
  g.moveTo(P.x, P.y - 3);
  g.lineTo(P.x - 9, y);
  g.lineTo(P.x + 9, y);
  g.closePath();
  stroke(C.blue, 1.5);
  const navWidth = wordsWidth(Math.max(6, nav.name ? nav.name.length : 0));
  if (!claim(P.x - navWidth / 2, y - 27 * labelZoom, navWidth, 24 * labelZoom)) return;
  if (nav.name) label(upperOf(nav.name), P.x, y - 6 - 11 * labelZoom, C.blue, F.small, 'center');
  label(far, P.x, y - 6, C.blue, F.note, 'center');
  if (heli.speed > 8 && distance > 300 && claim(P.x - wordsWidth(5), P.y, wordsWidth(10), 14 * labelZoom)) {
    label(memo(etaSlot, Math.round(distance / heli.speed / 5) * 5, asEta), P.x, P.y + 4 + 8 * labelZoom, C.blueDim, F.note, 'center');
  }
}

/** Every seen enemy that is not the target: a small caret (air) or square (ground, sea) with its distance. */
function paintContacts(L, sim, project) {
  const heli = sim.heli, ents = sim.ents;
  for (let i = 0; i < ents.length; i++) {
    const e = ents[i];
    if (!e.alive || !e.seen || e.id === heli.targetId) continue;
    const distance = Math.hypot(e.x - heli.x, e.y - heli.y, e.z - heli.z);
    if (distance > CONTACT_LABEL_RANGE_M) continue;
    project(e.x, e.y, e.z, P);
    if (!onScreen(P, L, 6)) continue;
    const color = e.side === 'ru' ? C.red : C.blue;
    g.beginPath();
    if (e.cls === 'air') {
      g.moveTo(P.x - 6, P.y + 4);
      g.lineTo(P.x, P.y - 5);
      g.lineTo(P.x + 6, P.y + 4);
    } else {
      g.rect(P.x - 4.5, P.y - 4.5, 9, 9);
    }
    stroke(color, 1.3);
    if (!L.compact && claim(P.x - wordsWidth(3), P.y + 5, wordsWidth(6), 11 * labelZoom)) label(memo(looseSlot(), distanceKey(distance), asDistance), P.x, P.y + 7 + 9 * labelZoom, color, F.note, 'center');
  }
}

/** The second helicopter: a small blue bracket and its name, no more, so that nobody takes it for a target. */
const WING_LABEL_RANGE_M = 9000, WING_NEAR_M = 90;
function paintWing(L, sim, project) {
  const wing = sim.wing, heli = sim.heli;
  if (!wing) return;
  const distance = Math.hypot(wing.x - heli.x, wing.y - heli.y, wing.z - heli.z);
  if (distance > WING_LABEL_RANGE_M || distance < WING_NEAR_M) return;
  project(wing.x, wing.y, wing.z, P);
  if (!onScreen(P, L, 10)) return;
  const r = clamp(2600 / distance, 6, 16);
  g.beginPath();
  g.moveTo(P.x - r, P.y + r * 0.4);
  g.lineTo(P.x - r, P.y + r);
  g.lineTo(P.x + r, P.y + r);
  g.lineTo(P.x + r, P.y + r * 0.4);
  stroke(C.blue, 1.3);
  if (claim(P.x - wordsWidth(2), P.y + r + 2, wordsWidth(4), 11 * labelZoom)) label('TWO', P.x, P.y + r + 4 + 9 * labelZoom, C.blue, F.note, 'center');
}

/**
 * A place for a target's words by its box (half-size `reach` round x, y): beside it with their top at `top`, on the
 * side asked for first; then over it, under it, and beside it again a little lower or higher.
 */
function spotByBox(L, x, y, reach, w, h, top, rightFirst) {
  const right = x + reach + 8, left = x - reach - 8 - w, first = rightFirst ? right : left, second = rightFirst ? left : right;
  const mid = clamp(x - w / 2, 4, L.W - 4 - w);
  return trySpot(L, first, top, w, h) || trySpot(L, second, top, w, h) || trySpot(L, mid, y - reach - 6 - h, w, h) || trySpot(L, mid, y + reach + 6, w, h)
    || trySpot(L, first, y + 4, w, h) || trySpot(L, second, y + 4, w, h) || trySpot(L, first, y - 4 - h, w, h) || trySpot(L, second, y - 4 - h, w, h);
}
/**
 * For a target that stands right on the helicopter (a vehicle on the ground ahead, seen from behind and above): a
 * place for its words beside the helicopter instead: level with the target, or just under or over the speed and
 * the height where those stand there, on the target's side first.
 */
function spotBesideHeli(L, x, y, w, h) {
  const b = L.heli, left = b.x - 6 - w, right = b.x + b.w + 6;
  const near = x < L.centre.x ? left : right, far = x < L.centre.x ? right : left;
  const level = clamp(y - h / 2, b.y, b.y + b.h - h), under = L.alt.y + L.alt.h + 4, over = L.alt.y - 4 - h;
  return trySpot(L, near, level, w, h) || trySpot(L, far, level, w, h) || trySpot(L, near, under, w, h) || trySpot(L, far, under, w, h)
    || trySpot(L, near, over, w, h) || trySpot(L, far, over, w, h);
}

const lead = { x: 0, y: 0, z: 0 }, rel = { x: 0, y: 0, z: 0 };
/** The target's velocity as the helicopter sees it, m/s: its own (kept by the simulation, else worked out from its speed and heading) less ours. */
function relativeVelocity(heli, e) {
  const known = e.vx !== undefined && (e.vx !== 0 || e.vy !== 0 || e.vz !== 0 || !e.speed);
  const cp = Math.cos(e.pitch || 0);
  rel.x = (known ? e.vx : Math.sin(e.yaw) * cp * e.speed) - Math.sin(heli.yaw) * heli.speed;
  rel.y = (known ? e.vy : Math.sin(e.pitch || 0) * e.speed) - heli.vs;
  rel.z = (known ? e.vz : -Math.cos(e.yaw) * cp * e.speed) + Math.cos(heli.yaw) * heli.speed;
  return rel;
}
/** Where to shoot so that a round fired now meets the target: its position moved on by the flight time, twice refined. */
export function leadPoint(heli, e) {
  const v = relativeVelocity(heli, e);
  const rvx = v.x, rvy = v.y, rvz = v.z;
  let t = Math.hypot(e.x - heli.x, e.y - heli.y, e.z - heli.z) / GUN.MUZZLE_MS;
  for (let i = 0; i < 2; i++) {
    lead.x = e.x + rvx * t;
    lead.y = e.y + rvy * t;
    lead.z = e.z + rvz * t;
    t = Math.hypot(lead.x - heli.x, lead.y - heli.y, lead.z - heli.z) / GUN.MUZZLE_MS;
  }
  return lead;
}

const targetInfo = { entity: null, distance: 0, closing: 0, onView: false };
/**
 * The selected target, and everything there is to say about it, on the target itself: its bracket, name, range,
 * (where there is room) closing speed, and an aircraft's height above the ground beside it, the missile lock closing on it and LOCK under it, the
 * gun's lead circle. Out of view it is an arrow with its name and range. With no target nothing is drawn.
 */
function paintTarget(L, sim, map, project, time) {
  const heli = sim.heli, ents = sim.ents;
  targetInfo.entity = null;
  if (!heli.targetId) return;
  let e = null;
  for (let i = 0; i < ents.length; i++) {
    if (ents[i].id === heli.targetId) {
      e = ents[i];
      break;
    }
  }
  if (!e || !e.alive) return;
  const dx = e.x - heli.x, dy = e.y - heli.y, dz = e.z - heli.z;
  const distance = Math.hypot(dx, dy, dz) || 1;
  const v = relativeVelocity(heli, e);
  targetInfo.entity = e;
  targetInfo.distance = distance;
  targetInfo.closing = -(v.x * dx + v.y * dy + v.z * dz) / distance;

  const enemy = e.side !== 'ua';
  const color = enemy ? C.red : C.blue;
  project(e.x, e.y, e.z, P);
  targetInfo.onView = onScreen(P, L, 4);
  if (!targetInfo.onView) {
    edgeArrow(L, P, color, 13, memo(0, distanceKey(distance), asDistance), F.mono, entityName(e.kind));
    return;
  }
  const x = P.x, y = P.y;
  // how big it looks: ten metres at its distance, in pixels
  project(e.x, e.y + 10, e.z, Q);
  const spec = AIR[e.kind];
  const sizeM = spec ? Math.max(spec.spanM, spec.lengthM) : 8;
  let half = Math.abs(Q.y - y) / 10 * sizeM * 0.7;
  half = half < 13 ? 13 : half > 46 ? 46 : half;
  // corner brackets
  const corner = half * 0.42;
  g.beginPath();
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sy = -1; sy <= 1; sy += 2) {
      g.moveTo(x + sx * half, y + sy * (half - corner));
      g.lineTo(x + sx * half, y + sy * half);
      g.lineTo(x + sx * (half - corner), y + sy * half);
    }
  }
  stroke(color, 1.6);

  // the missile lock: four corners of a diamond that close in, then one solid diamond
  let reach = half;
  let locked = false;
  if (heli.lock > 0 && heli.lockKind) {
    locked = heli.lock >= 1;
    const r = locked ? half + 9 : half + 9 + (1 - heli.lock) * 30;
    const lockColor = locked ? C.red : C.amber;
    reach = r;
    if (locked) {
      diamondPath(x, y, r);
      stroke(lockColor, 2);
    } else {
      const open = r * 0.38;
      g.beginPath();
      g.moveTo(x - open, y - r + open);
      g.lineTo(x, y - r);
      g.lineTo(x + open, y - r + open);
      g.moveTo(x + r - open, y - open);
      g.lineTo(x + r, y);
      g.lineTo(x + r - open, y + open);
      g.moveTo(x + open, y + r - open);
      g.lineTo(x, y + r);
      g.lineTo(x - open, y + r - open);
      g.moveTo(x - r + open, y + open);
      g.lineTo(x - r, y);
      g.lineTo(x - r + open, y - open);
      stroke(lockColor, 1.6);
    }
  }

  // the gun's lead: where the rounds must go to meet it (worked out first: the words keep clear of its circle)
  let inRange = false, leadOn = false;
  if (heli.gun > 0 && enemy && distance < GUN.RANGE_M * 1.8) {
    const at = leadPoint(heli, e);
    project(at.x, at.y, at.z, Q);
    leadOn = onScreen(Q, L, 4);
    inRange = leadOn && distance <= GUN.RANGE_M;
  }
  const leadX = Q.x, leadY = Q.y;

  // name and numbers beside the box, on the side with more room (a small screen leaves the closing speed out).
  // Where that place is taken (the helicopter, the speed, the height, the scope, the line of words) they move: to
  // the other side, over the box, under it, and for a target right on the helicopter to beside the helicopter
  let rightSide = x >= L.centre.x ? x < L.W - 150 : x < 150;        // away from the middle, where the nose mark is
  if (leadOn && Math.abs(leadY - y) < reach + 20 && Math.abs(leadX - x) < reach + 60) {
    const other = leadX < x;                                         // the circle is on one side: the words take the other, if they fit
    if (other ? x < L.W - 150 : x > 150) rightSide = other;
  }
  const name = entityName(e.kind);
  const row = 12 * labelZoom, wide = Math.max(wordsWidth(L.compact ? 9 : 11), wordsWidth(name.length) * 1.12);
  const flies = e.cls === 'air', lines = (L.compact ? 2 : 3) + (flies ? 1 : 0);
  const tall = row * (lines + 0.4);
  claim(x - reach, y - reach, reach * 2, reach * 2);
  if (leadOn) reserve(leadX - LEAD_KEEP_PX, leadY - LEAD_KEEP_PX, LEAD_KEEP_PX * 2, LEAD_KEEP_PX * 2);     // no words on the gun's circle
  const heliBox = L.heli, onHeli = x + reach > heliBox.x && x - reach < heliBox.x + heliBox.w && y + reach > heliBox.y && y - reach < heliBox.y + heliBox.h;
  const named = spotByBox(L, x, y, reach, wide, tall, y - 4 - row, rightSide) || (onHeli && spotBesideHeli(L, x, y, wide, tall));
  const nameLeft = spot.x, nameTop = spot.y;
  // the words turn toward the box: beside it they start (or end) at its edge, over or under it they are centred
  const align = nameLeft >= x + reach ? 'left' : nameLeft + wide <= x - reach ? 'right' : 'center';
  if (named) {
    const tx = align === 'left' ? nameLeft : align === 'right' ? nameLeft + wide : nameLeft + wide / 2, ty = nameTop + row;
    label(name, tx, ty, color, F.label, align);
    label(memo(0, distanceKey(distance), asDistance), tx, ty + row * 1.08, C.ink, F.mono, align);
    if (!L.compact) label(memo(1, Math.round(targetInfo.closing * KMH / 5) * 5, asClosing), tx, ty + row * 2.08, C.ink, F.note, align);
    if (flies) {
      // over what is under it, like the helicopter's own height; the sea counts as ground, not its bed
      const up = Math.max(0, e.y - Math.max(0, map && map.heightAt ? map.heightAt(e.x, e.z) : 0)), step = up < 200 ? 5 : 10;
      label(memo(2, Math.round(up / step) * step, asHeight), tx, ty + row * (lines - 0.92), C.ink, F.note, align);
    }
  }

  if (leadOn) {
    const leadColor = inRange ? C.hud : C.dim;
    g.beginPath();
    g.arc(leadX, leadY, 8, 0, TAU);
    g.moveTo(leadX + 1.5, leadY);
    g.arc(leadX, leadY, 1.5, 0, TAU);
    stroke(leadColor, 1.4);
    const away = Math.hypot(leadX - x, leadY - y);
    if (away > 16) {
      // a short thread from the target toward the circle, so the eye pairs them
      g.beginPath();
      g.moveTo(x + (leadX - x) * 6 / away, y + (leadY - y) * 6 / away);
      g.lineTo(leadX - (leadX - x) * 8 / away, leadY - (leadY - y) * 8 / away);
      g.setLineDash(THREAD_DASH);
      g.lineWidth = 1;
      g.strokeStyle = leadColor;
      g.stroke();
      g.setLineDash(SOLID_LINE);
    }
  }
  // under the box: the missile's lock as it closes, and what can be fired now. These words move too when the place
  // is taken: over the box, beside it, or under the name wherever that went
  // (a target behind the ground or a wall cannot be locked: the words say why nothing is happening)
  const hidden = !locked && !!heli.targetHidden;
  const locking = !locked && !hidden && !!heli.lockKind && heli.lock > 0.005;
  const gunReach = inRange && !hidden;       // (nor does the gun reach through a wall)
  const stateTall = ((locked ? 14 : locking || hidden ? 12 : 0) + (gunReach ? 12 : 0)) * labelZoom;
  const stateWide = wordsWidth(hidden ? 17 : 12), under = clamp(x - stateWide / 2, 4, L.W - 4 - stateWide);
  const stated = stateTall > 0 && (trySpot(L, under, y + reach + 4, stateWide, stateTall + 2) || trySpot(L, under, y - reach - 6 - stateTall, stateWide, stateTall + 2)
    || trySpot(L, x + reach + 8, y - stateTall / 2, stateWide, stateTall + 2) || trySpot(L, x - reach - 8 - stateWide, y - stateTall / 2, stateWide, stateTall + 2)
    || (named && trySpot(L, clamp(align === 'left' ? nameLeft : align === 'right' ? nameLeft + wide - stateWide : nameLeft + wide / 2 - stateWide / 2, 4, L.W - 4 - stateWide),
      nameTop + tall + 2, stateWide, stateTall + 2)));
  let lockSide = 0;                    // where the lock's words went: -1 over the box, 1 under it
  if (stated) {                        // (nowhere free: the bracket and the diamond say it without words)
    const off = spot.y + stateTall / 2 - y;
    if ((locked || locking || hidden) && Math.abs(off) >= reach) lockSide = Math.sign(off);
    const sx = spot.x + stateWide / 2;
    let sy = spot.y + 10 * labelZoom;
    if (locked) {
      label('LOCK', sx, sy, blink(time, 2.5) ? C.red : C.hot, F.mid, 'center');      // always there, and it pulses
      sy += 14 * labelZoom;
    } else if (locking) {
      label(memo(17, Math.round(heli.lock * 100), asLocking), sx, sy, C.amber, F.small, 'center');
      sy += 12 * labelZoom;
    } else if (hidden) {
      label('NO LINE OF SIGHT', sx, sy, C.amber, F.small, 'center');
      sy += 12 * labelZoom;
    }
    if (gunReach) label('IN RANGE', sx, sy, C.hud, F.small, 'center');
  }
  if (leadOn) nameLead(L, leadX, leadY, inRange ? C.hud : C.dim, lockSide);
}
const LEAD_KEEP_PX = 10;             // the gun's circle with its dark edge: the target's words keep off this much round its middle
const LEAD_BESIDE_PX = 12;           // px from the circle's middle to words beside it
const LEAD_WORD_AWAY = [12, 22, 36, 52, 70];     // and to words over or under it: just clear of it, then of a bracket and a diamond of each size
/**
 * Says whose the small circle by the target is: GUN, in small letters, as bright or as dim as the circle. The last of
 * the target's words to be placed: beside the circle, or over or under it clear of the bracket it may stand in;
 * where all of that is taken the circle stands unnamed. `keepOff` is the side (-1 over, 1 under) on which the lock's
 * words stand: GUN right over LOCKING would read as one sentence, so it takes the other side (over IN RANGE alone
 * it reads as what is true).
 */
function nameLead(L, x, y, color, keepOff) {
  const wide = wordsWidth(3.6), tall = 11 * labelZoom, mid = clamp(x - wide / 2, 4, L.W - 4 - wide);
  let placed = trySpot(L, x + LEAD_BESIDE_PX, y - tall / 2, wide, tall) || trySpot(L, x - LEAD_BESIDE_PX - wide, y - tall / 2, wide, tall);
  for (let i = 0; !placed && i < LEAD_WORD_AWAY.length * 2; i++) {
    const away = LEAD_WORD_AWAY[i >> 1], side = i % 2 ? 1 : -1;
    if (side === keepOff) continue;
    placed = trySpot(L, mid, side > 0 ? y + away : y - away - tall, wide, tall);
  }
  if (placed) label('GUN', spot.x + wide / 2, spot.y + 8.5 * labelZoom, color, F.note, 'center');
}

/** Every missile in the air at us: a blinking red diamond with its distance, or an arrow when it is out of view. */
function paintIncoming(L, sim, project, time) {
  const heli = sim.heli, shots = sim.shots;
  const lit = blink(time, 4);
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    if (!shot.alive || shot.target !== -1) continue;
    const distance = Math.hypot(shot.x - heli.x, shot.y - heli.y, shot.z - heli.z);
    project(shot.x, shot.y, shot.z, P);
    if (!onScreen(P, L, 6)) {
      if (lit) edgeArrow(L, P, C.red, 9, '', null);       // out of view: an arrow says where
      continue;
    }
    diamondPath(P.x, P.y, 9);
    if (lit) {
      g.fillStyle = 'rgba(255,90,77,.35)';
      g.fill();
    }
    stroke(C.red, 1.8);
    // its distance under it, or where that place is taken (the helicopter, another label) over it or beside it
    const wide = wordsWidth(7), tall = 13 * labelZoom, lx = clamp(P.x - wide / 2, 4, L.W - 4 - wide);
    if (!(trySpot(L, lx, P.y + 12, wide, tall) || trySpot(L, lx, P.y - 13 - tall, wide, tall)
      || trySpot(L, P.x + 14, P.y - tall / 2, wide, tall) || trySpot(L, P.x - 14 - wide, P.y - tall / 2, wide, tall))) continue;
    label(memo(looseSlot(), distanceKey(distance), asDistance), spot.x + wide / 2, spot.y + 10 * labelZoom, C.red, F.mono, 'center');
  }
}

const PIPPER_WORD_AWAY = [20, 34, 50, 68];      // px from the ring's middle: just clear of the ring, then of a bracket of each size
const PIPPER_AFTER_SALVO_S = 4;      // the ring stays this long after a salvo: where those rockets went, and the next would
const PIPPER_AHEAD_RAD = 40 * DEG;   // "ahead": as far off the nose as a turn of a moment brings the ring onto it

// when rockets were last fired, as the HUD saw it (their count went down): the rules keep no clock for a mark
let salvoSim = null, salvoCount = 0, salvoT = -Infinity;
/** True for a few seconds of the flight's own clock after a rocket salvo. Asked once in every picture. */
function salvoJustFired(sim) {
  const count = sim.heli.rockets;
  if (salvoSim !== sim) {
    salvoSim = sim;
    salvoCount = count;
    salvoT = -Infinity;
  }
  if (count < salvoCount) salvoT = sim.t;
  salvoCount = count;
  const since = sim.t - salvoT;
  return since >= 0 && since <= PIPPER_AFTER_SALVO_S;     // (a rewind takes the clock back before the salvo: not fired)
}
/** True while an enemy on the ground or the water has been seen ahead, as near as rockets are thrown onto a target. */
function groundTargetAhead(sim) {
  const heli = sim.heli, ents = sim.ents;
  for (let i = 0; i < ents.length; i++) {
    const e = ents[i];
    if (!e.alive || !e.seen || e.side !== 'ru' || e.cls === 'air') continue;
    const dx = e.x - heli.x, dz = e.z - heli.z;
    if (Math.hypot(dx, dz) > MISSILE.ROCKET_ASSIST_MAX_M) continue;
    if (Math.abs(wrapPi(Math.atan2(dx, -dz) - heli.yaw)) <= PIPPER_AHEAD_RAD) return true;
  }
  return false;
}
/**
 * The rockets' pipper, only while rockets remain: where a salvo fired now would land. It is drawn only while it is
 * of use: something on the ground or the water is marked, or has been seen in reach ahead, or a salvo has just
 * gone. Over open country with nothing to shoot at there is no ring: one more mark over the helicopter that points
 * at nothing only asks to be explained. With an aircraft marked it is not on the ground at all: it comes up on the
 * aircraft (where the rockets would meet it) while a salvo would be led onto it, and is gone while one would only
 * fly along the nose.
 */
function paintPipper(L, sim, map, project) {
  const heli = sim.heli;
  const fired = salvoJustFired(sim);
  if (heli.rockets <= 0 || heli.landed) return;
  const target = targetInfo.entity;
  const air = !!target && target.cls === 'air';
  if (!target && !fired && !groundTargetAhead(sim)) return;
  const at = air ? rocketAirShot(sim, map) : rocketImpact(sim, map);
  if (!at || at.ok === false) return;
  project(at.x, at.y, at.z, P);
  if (!onScreen(P, L, 10)) return;
  g.beginPath();
  g.arc(P.x, P.y, 11, 0, TAU);
  g.moveTo(P.x - 17, P.y);
  g.lineTo(P.x - 11, P.y);
  g.moveTo(P.x + 11, P.y);
  g.lineTo(P.x + 17, P.y);
  g.moveTo(P.x, P.y + 11);
  g.lineTo(P.x, P.y + 17);
  g.moveTo(P.x + 1.2, P.y);
  g.arc(P.x, P.y, 1.2, 0, TAU);
  stroke(C.amber, 1.3);
  if (!air) {
    label('RKT', P.x + 15, P.y - 9, C.amber, F.note, 'left');
    return;
  }
  // on an aircraft its bracket and its words stand all round the ring: RKT takes the first free place over or under them
  const wide = wordsWidth(4), tall = 12 * labelZoom, left = clamp(P.x - wide / 2, 4, L.W - 4 - wide);
  for (let i = 0; i < PIPPER_WORD_AWAY.length * 2; i++) {
    const away = PIPPER_WORD_AWAY[i >> 1];
    if (!trySpot(L, left, i % 2 ? P.y + away : P.y - away - tall, wide, tall)) continue;
    label('RKT', spot.x + wide / 2, spot.y + 9 * labelZoom, C.amber, F.note, 'center');
    return;
  }
}

/* ---------- the instruments, each in its box from the layout ---------- */

function tapeMark(b, span, offsetDeg, color, filled) {
  const half = span / 2, y = b.h;
  const cx = b.w / 2, perDeg = b.w / span;
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = 1.4;
  g.beginPath();
  if (offsetDeg < -half + 3 || offsetDeg > half - 3) {
    // off the tape: an arrow at its end saying which way to turn
    const side = offsetDeg < 0 ? -1 : 1, x = cx + side * (b.w / 2 - 4);
    g.moveTo(x + side * 3, y - 9);
    g.lineTo(x - side * 4, y - 14);
    g.lineTo(x - side * 4, y - 4);
  } else {
    const x = cx + offsetDeg * perDeg;
    g.moveTo(x, y - 10);
    g.lineTo(x - 5.5, y - 1);
    g.lineTo(x + 5.5, y - 1);
  }
  g.closePath();
  if (!filled) {
    g.fillStyle = C.solid;
    g.fill();
    g.stroke();
  } else {
    g.fill();
  }
}

/** The heading tape: a slim strip of the compass with the heading in a window at its middle. No box: a soft shade under it. */
function paintHeading(L, game, sim) {
  const b = enter(L.heading, L.zoom), heli = sim.heli;
  let deg = heli.yaw / DEG % 360;
  if (deg < 0) deg += 360;
  const span = Math.min(TAPE_SPAN_DEG, b.w / TAPE_MIN_PX_PER_DEG);
  const cx = b.w / 2, perDeg = b.w / span, half = span / 2;
  roundRect(0, 0, b.w, b.h, 4);
  g.fillStyle = C.shade;
  g.fill();
  g.save();
  g.beginPath();
  g.rect(2, 0, b.w - 4, b.h);
  g.clip();
  g.strokeStyle = C.dim;
  g.lineWidth = 1;
  g.beginPath();
  const first = Math.ceil((deg - half) / 5) * 5;
  for (let d = first; d <= deg + half; d += 5) {
    const x = Math.round(cx + (d - deg) * perDeg) + 0.5;
    const major = d % 10 === 0;
    g.moveTo(x, b.h - 1);
    g.lineTo(x, b.h - (major ? 7 : 4));
  }
  g.stroke();
  for (let d = Math.ceil((deg - half) / 30) * 30; d <= deg + half; d += 30) {
    const index = ((d % 360) + 360) % 360 / 30;
    const cardinal = index % 3 === 0;
    const off = Math.abs(d - deg) * perDeg;
    if (off > b.w / 2 - 9 || off < 28) continue;                    // no room for a whole label at the tape's end, or beside the window
    outlined(CARDINALS[index], cx + (d - deg) * perDeg, b.h - 10, cardinal ? C.hud : C.dim, cardinal ? F.label : F.tiny, 'center');
  }
  g.restore();
  // bearings worth turning to: the nav point (blue), the target (red)
  if (game.nav) {
    const bearing = Math.atan2(game.nav.x - heli.x, -(game.nav.z - heli.z));
    tapeMark(b, span, wrapPi(bearing - heli.yaw) / DEG, C.blue, true);
  }
  if (targetInfo.entity) {
    const e = targetInfo.entity;
    const bearing = Math.atan2(e.x - heli.x, -(e.z - heli.z));
    tapeMark(b, span, wrapPi(bearing - heli.yaw) / DEG, e.side !== 'ua' ? C.red : C.blue, false);
  }
  // the heading itself, in a window at the middle of the tape
  roundRect(cx - 20, -1, 40, 16, 3);
  g.fillStyle = C.solid;
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = C.dim;
  g.stroke();
  text(memo(3, Math.round(deg) % 360, asHeading), cx, 11.5, C.hud, F.readout, 'center');
  g.restore();
}

/** A bare number over its unit, out in the view: outlined, so that it reads over sky, fields and water alike. */
function readout(value, unit, x, color, align) {
  g.font = F.huge;
  g.textAlign = align;
  g.lineJoin = 'round';
  g.lineWidth = 4;
  g.strokeStyle = C.outline;
  g.strokeText(value, x, 27);
  g.fillStyle = color;
  g.fillText(value, x, 27);
  outlined(unit, x, 40, C.dim, F.tiny, align);
}
/** At the edge of an upright screen the two readouts are flush with it; on a wide one they turn toward the helicopter. */
const atEdge = L => L.shape === 'upright';

function paintSpeed(L, sim) {
  const b = enter(L.speed, L.zoom), edge = atEdge(L);
  readout(memo(4, Math.round(sim.heli.speed * KMH), asText), 'KM/H', edge ? 0 : b.w, C.hud, edge ? 'left' : 'right');
  g.restore();
}

function paintHeight(L, sim) {
  const b = enter(L.alt, L.zoom), heli = sim.heli, edge = atEdge(L);
  const x = edge ? b.w : 0, align = edge ? 'right' : 'left';
  const low = !heli.landed && !heli.landing && heli.agl < HELI.SAFE_FLOOR_M + 4;
  const value = memo(5, Math.round(heli.agl), asText);
  readout(value, 'M ABOVE GROUND', x, low ? C.amber : C.hud, align);
  if (!L.compact) outlined(memo(6, Math.round(heli.y), asAsl), x, 52, C.dim, F.tiny, align);
  // climbing or sinking: a small arrow beside the number, longer the faster
  if (Math.abs(heli.vs) < VS_SHOWN_MS) {
    g.restore();
    return;
  }
  g.font = F.huge;
  const wide = g.measureText(value).width + 11;
  const ax = edge ? x - wide : x + wide, up = heli.vs > 0 ? 1 : -1, midY = 17;
  const tall = 5 + 7 * Math.min(1, Math.abs(heli.vs) / VS_FULL_MS);
  g.beginPath();
  g.moveTo(ax, midY - up * tall);
  g.lineTo(ax - 5.5, midY + up * 4);
  g.lineTo(ax + 5.5, midY + up * 4);
  g.closePath();
  g.fillStyle = heli.vs < -HELI.CRASH_SINK_MS ? C.amber : C.hud;
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = C.outline;
  g.stroke();
  g.restore();
}

/** The fuel rule this sortie flies under ('off' | 'game' | 'real'): the simulation's own note of it, else the setting. */
const fuelSetting = (game, sim) => (sim.options && sim.options.fuel) || (game.settings && game.settings.fuel) || 'game';
const burn = { fuelL: NaN, t: NaN, perS: 0 };
/** Litres a second, measured from the tank itself so it is right whatever the fuel setting; a guess until it can be measured. */
function burnRate(sim, fuel) {
  const heli = sim.heli;
  if (!(sim.t >= burn.t) || sim.t - burn.t > 6 || heli.fuelL > burn.fuelL) {
    burn.t = sim.t;                        // a new sortie, a rewind or a refuel: start measuring again
    burn.fuelL = heli.fuelL;
    burn.perS = 0;
  } else if (sim.t - burn.t >= 1.5) {
    const measured = (burn.fuelL - heli.fuelL) / (sim.t - burn.t);
    burn.perS = burn.perS > 0 ? burn.perS * 0.5 + measured * 0.5 : measured;
    burn.t = sim.t;
    burn.fuelL = heli.fuelL;
  }
  if (burn.perS > 0) return burn.perS;
  const scale = fuel === 'real' ? 1 : HELI.FUEL_TIME_SCALE;
  return (Math.abs(heli.speed) < 15 ? HELI.BURN_L_PER_S_HOVER : HELI.BURN_L_PER_S_CRUISE) * scale;
}

/** Fuel and hull as two thin bars with their numbers, the clock and the score under them. No box. */
function paintStatus(L, game, sim) {
  const b = enter(L.status, L.zoom), heli = sim.heli;
  const w = b.w;
  const endless = fuelSetting(game, sim) === 'off';
  const fuelShare = heli.fuelL / HELI.FUEL_L;
  const fuelColor = endless ? C.hud : heli.fuelL < HELI.LOW_FUEL_L / 3 ? C.red : heli.fuelL < HELI.LOW_FUEL_L ? C.amber : C.hud;
  outlined('FUEL', 0, 10, C.dim, F.small, 'left');
  if (endless) {
    outlined('NO LIMIT', w, 10, C.dim, F.tiny, 'right');
  } else {
    const perS = burnRate(sim, fuelSetting(game, sim));
    const minutes = heli.landed || perS <= 0 ? -1 : Math.floor(heli.fuelL / perS / 60);
    g.font = F.mono;
    const minutesText = minutes >= 0 ? memo(8, minutes, asMinutes) : '';
    const taken = minutesText ? g.measureText(minutesText).width + 8 : 0;
    if (minutesText) outlined(minutesText, w, 10, fuelColor, F.mono, 'right');
    if (w - taken > 84 || !minutesText) outlined(memo(7, Math.round(heli.fuelL / 10) * 10, asLitres), w - taken, 10, C.dim, F.mono, 'right');
  }
  bar(0, 13, w, endless ? 1 : fuelShare, fuelColor);
  const hull = heli.hp / HELI.HP;
  const hullColor = hull < 0.3 ? C.red : hull < 0.6 ? C.amber : C.hud;
  outlined('HULL', 0, 27, C.dim, F.small, 'left');
  outlined(memo(9, Math.round(hull * 100), asPercent), w, 27, hullColor, F.mono, 'right');
  bar(0, 30, w, hull, hullColor);
  // (the endless world has a time of day, not a time in the air)
  const seconds = Math.floor(sim.front ? sim.hour * 60 : sim.mission && sim.mission.t != null ? sim.mission.t : sim.t);
  outlined(memo(sim.front ? 22 : 10, seconds, sim.front ? asHour : asClock), 0, 43, C.dim, F.tiny, 'left');
  outlined(memo(11, Math.round(sim.score), asScore), w, 43, C.ink, F.tiny, 'right');
  g.restore();
}

function weaponIcon(index, x, y, color) {
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 1.3;
  g.lineCap = 'round';
  g.beginPath();
  if (index === 0) {                       // gun: three rounds
    for (let i = 0; i < 3; i++) {
      g.moveTo(x + 2 + i * 4, y + 11);
      g.lineTo(x + 2 + i * 4, y + 4);
    }
    g.lineWidth = 2.4;
  } else if (index === 1) {                // air-to-air missile: slim, fins fore and aft
    g.moveTo(x, y + 6);
    g.lineTo(x + 12, y + 6);
    g.moveTo(x, y + 2.5);
    g.lineTo(x + 2.5, y + 6);
    g.lineTo(x, y + 9.5);
    g.moveTo(x + 7, y + 3.5);
    g.lineTo(x + 9, y + 6);
    g.lineTo(x + 7, y + 8.5);
  } else if (index === 2) {                // anti-tank missile: a stubby tube with tail fins
    g.rect(x + 2.5, y + 4, 8, 4);
    g.moveTo(x + 10.5, y + 4);
    g.lineTo(x + 12.5, y + 6);
    g.lineTo(x + 10.5, y + 8);
    g.moveTo(x + 2.5, y + 4);
    g.lineTo(x, y + 2);
    g.moveTo(x + 2.5, y + 8);
    g.lineTo(x, y + 10);
  } else if (index === 3) {                // rockets: the face of a pod
    g.arc(x + 6, y + 6, 5.5, 0, TAU);
    g.moveTo(x + 4.6, y + 4.5);
    g.arc(x + 4, y + 4.5, 0.6, 0, TAU);
    g.moveTo(x + 8.6, y + 4.5);
    g.arc(x + 8, y + 4.5, 0.6, 0, TAU);
    g.moveTo(x + 6.6, y + 8);
    g.arc(x + 6, y + 8, 0.6, 0, TAU);
  } else {                                 // flares: a burst
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6 - Math.PI / 2;
      g.moveTo(x + 6 + Math.cos(a) * 2, y + 6 + Math.sin(a) * 2);
      g.lineTo(x + 6 + Math.cos(a) * 5.5, y + 6 + Math.sin(a) * 5.5);
    }
  }
  const width = g.lineWidth;          // out in the view: a dark edge first
  g.lineWidth = width + 2;
  g.strokeStyle = C.halo;
  g.stroke();
  g.lineWidth = width;
  g.strokeStyle = color;
  g.stroke();
  g.lineCap = 'butt';
}

/**
 * The weapon counts as one bare line: gun, R-60, anti-tank missile, rockets, flares. Only where there are no weapon
 * buttons to carry the counts (a keyboard); under a thumb the buttons say it all (ui/input.js: showThumbs).
 */
function paintAmmo(L, sim, time) {
  if (!L.ammo) return;
  const b = enter(L.ammo, L.zoom), heli = sim.heli;
  const cell = b.w / AMMO_CELLS, gunCell = cell * AMMO_GUN_CELLS, base = b.h - 3;
  roundRect(0, 0, b.w, b.h, 4);
  g.fillStyle = C.shade;
  g.fill();
  for (let i = 0; i < 5; i++) {
    const x = i === 0 ? 0 : gunCell + cell * (i - 1);
    const count = i === 0 ? heli.gun : i === 1 ? heli.aam : i === 2 ? heli.atgm : i === 3 ? heli.rockets : heli.flares;
    const chosen = (i === 1 && heli.lockKind === 'aam') || (i === 2 && heli.lockKind === 'atgm');
    const covered = i === 4 && heli.flareCover > 0;
    weaponIcon(i, x + 6, 8, count <= 0 ? C.red : covered ? C.blue : C.dim);
    outlined(memo(12 + i, count, asText), x + 23, 19, count <= 0 ? C.red : chosen ? C.ink : C.hud, F.monoBold, 'left');
    if (chosen) {
      g.fillStyle = heli.lock >= 1 ? C.red : C.amber;
      g.fillRect(x + 5, base, cell - 10, 2);
    }
  }
  // the gun's heat along the bottom of its cell; the flares' cover along the bottom of theirs
  if (heli.gunHeat > 0.02) {
    const hot = heli.gunJam || heli.gunHeat >= 1;
    g.fillStyle = hot ? (blink(time, 3) ? C.red : 'rgba(255,90,77,.4)') : heli.gunHeat > 0.75 ? C.amber : C.dim;
    g.fillRect(5, base, (gunCell - 10) * Math.min(1, heli.gunHeat), 2);
  }
  if (heli.flareCover > 0) {
    g.fillStyle = C.blue;
    g.fillRect(b.w - cell + 5, base, (cell - 10) * Math.min(1, heli.flareCover / FLARE.COVER_S), 2);
  }
  g.restore();
}

/** The helicopter has something to say about itself: it is on the ground, or on its way down to it. */
function noteShows(heli) {
  if (!heli.alive || (!heli.landed && !heli.landing)) return false;
  return !(heli.landed && heli.baseId && heli.serviceOn);         // the context button counts the rearming
}
const TANKER_NOTES = { coming: 'FUEL TRUCK COMING', hose: 'FUEL TRUCK HERE', flow: 'REFUELLING', start: 'HOSE OUT' };
/** By the helicopter (`layout.note`), while it stands on the ground or lets itself down: what it is doing, and what to press. */
function paintNote(L, sim) {
  const heli = sim.heli, b = L.note;
  if (!noteShows(heli)) return;
  const cx = b.x + b.w / 2, row = 13 * labelZoom;
  const refuel = heli.landed ? tankerStage(sim) : '';
  if (refuel && refuel !== 'ready' && !(refuel === 'start' && !heli.held)) {
    const share = fuelShare(sim);
    label(TANKER_NOTES[refuel], cx, b.y + row, C.blue, F.label, 'center');
    if (share >= 0) bar(cx - 60, b.y + row + 7, 120, share, C.blue);
  } else if (!heli.landed) {
    label('LANDING', cx, b.y + row, C.hud, F.label, 'center');
  } else if (heli.rotor < FLIGHT.TAKEOFF_ROTOR) {
    label('ROTOR STARTING', cx, b.y + row, C.blue, F.label, 'center');
    bar(cx - 60, b.y + row + 7, 120, heli.rotor / FLIGHT.TAKEOFF_ROTOR, C.blue);
  } else {
    label(heli.baseId ? 'READY' : 'ON THE GROUND', cx, b.y + row, C.hud, F.label, 'center');
    label(L.touch ? 'HOLD ▲ TO TAKE OFF' : 'HOLD R TO TAKE OFF', cx, b.y + row * 2 + 2, C.ink, F.small, 'center');
  }
}

/** One of the two small buttons under the scope: a word, and on a keyboard the key that does the same. */
function tag(b, word, key) {
  roundRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, 4);
  g.fillStyle = C.glass;
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = C.faint;
  g.stroke();
  const cy = b.y + b.h / 2 + 3.5;
  if (!key) {
    text(word, b.x + b.w / 2, cy, C.hud, F.note, 'center');
    return;
  }
  text(word, b.x + 8, cy, C.hud, F.note, 'left');
  text(key, b.x + b.w - 8, cy, C.dim, F.note, 'right');
}

function paintScope(L, game, time) {
  const b = L.scope;
  // the scope, and MAP under it, open the map; the other button steps the scope's range. Clear DOM buttons lie over
  // all three (refreshLayout places them, ui/input.js gives them their work)
  tag(L.range, scopeRange ? upperOf(scopeRange()) : 'RANGE', L.touch ? '' : 'Z');
  tag(L.mapTag, 'MAP', L.touch ? '' : 'N');
  if (scopePainter) {
    g.save();                       // whatever it sets, the rest of the HUD is painted with our own
    scopePainter(g, b, game, time, true);
    g.restore();
    return;
  }
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, r = b.w / 2 - 1;
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.fillStyle = C.back;
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = C.dim;
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, r / 2, 0, TAU);
  g.moveTo(cx - r, cy);
  g.lineTo(cx + r, cy);
  g.moveTo(cx, cy - r);
  g.lineTo(cx, cy + r);
  g.strokeStyle = C.ghost;
  g.stroke();
}

const active = [];
const NO_WARN = { radar: 0, missiles: 0, bearing: 0 };
const pillWidth = {};
/** PULL UP, MISSILE, RADAR, FUEL, GUN HOT: lit pills in a row at the top of the view, the most urgent first. */
function paintWarnings(L, game, sim, time) {
  const heli = sim.heli, warn = heli.warn || NO_WARN;
  active.length = 0;
  if (heli.alive && !heli.landed && !heli.landing && (heli.pullUp || heli.obstacle || sinkingIntoGround(heli, game.map))) active.push('pullup');
  if (warn.missiles > 0) active.push('missile');
  if (warn.radar > 1) active.push('lock');
  else if (warn.radar > 0) active.push('radar');
  const fuelOn = fuelSetting(game, sim) !== 'off';
  if (fuelOn && heli.fuelL < HELI.LOW_FUEL_L) active.push('fuel');
  if (heli.gunJam || heli.gunHeat > 0.8) active.push('gunhot');
  if (!active.length) return;
  const b = enter(L.warn, L.zoom);
  g.font = F.warn;
  let total = -6;
  for (let i = 0; i < active.length; i++) {
    const name = active[i];
    if (!pillWidth[name]) pillWidth[name] = Math.ceil(g.measureText(WARNINGS[name]).width) + 14;
    if (total + 6 + pillWidth[name] > b.w) {
      active.length = i;               // no room: the least urgent wait their turn
      break;
    }
    total += 6 + pillWidth[name];
  }
  let x = b.x + b.w / 2 - total / 2;
  for (let i = 0; i < active.length; i++) {
    const name = active[i], w = pillWidth[name];
    const urgent = name === 'pullup' || name === 'missile' || name === 'lock' || (name === 'gunhot' && heli.gunJam)
      || (name === 'fuel' && heli.fuelL < HELI.LOW_FUEL_L / 3);
    const color = urgent ? C.red : C.amber;
    const lit = urgent && blink(time, 3);
    roundRect(x, b.y + 1, w, b.h - 2, 3);
    g.fillStyle = lit ? color : C.solid;
    g.fill();
    g.lineWidth = 1.2;
    g.strokeStyle = color;
    g.stroke();
    text(WARNINGS[name], x + w / 2, b.y + b.h / 2 + 4, lit ? '#160403' : color, F.warn, 'center');
    x += w + 6;
  }
  g.restore();
}
/** True when, flying on as now, the wheels meet the ground within a few seconds. */
function sinkingIntoGround(heli, map) {
  if (heli.vs < -2 && heli.agl / -heli.vs < PULL_UP_S) return true;
  if (!map || !map.heightAt || Math.abs(heli.speed) < 15) return false;
  const ahead = heli.speed * PULL_UP_S;
  const ground = map.heightAt(heli.x + Math.sin(heli.yaw) * ahead, heli.z - Math.cos(heli.yaw) * ahead);
  return heli.y + heli.vs * PULL_UP_S - HELI.GEAR_HEIGHT_M < ground + 2;
}

const fitted = { source: '', width: 0, lines: [] };
const OBJECTIVE_ROWS = 2;
/** What there is to say while a fuel truck looks after the helicopter in a field (model/tanker.js), or ''. */
function tankerLine(sim) {
  const stage = tankerStage(sim);
  if (stage === 'ready') {
    if (liftLine.tanker !== sim.tanker) { liftLine.tanker = sim.tanker; liftLine.text = liftWords(sim); }
    return liftLine.text;
  }
  if (stage === 'coming') return memo(20, Math.ceil(secondsToTruck(sim)), asComing);
  if (stage === 'flow') return memo(21, Math.round(fuelShare(sim) * 100), asRefuelling);
  return TANKER_LINES[stage] || '';
}
const liftLine = { tanker: null, text: '' };
const TANKER_LINES = { hose: 'The driver is bringing the hose', start: 'The hose is out. Engines starting' };
const asComing = seconds => `A fuel truck is on its way: ${seconds} s`;
const asRefuelling = share => `Refuelling ${share} %. Climb when you have enough`;
/** The objective broken into rows that fit its line (the last cut short if it must be), worked out once per objective and width. */
function fitLines(source, width, font) {
  if (fitted.source === source && fitted.width === width) return fitted.lines;
  g.font = font;
  const lines = [];
  let line = '';
  for (const word of source.split(' ')) {
    const longer = line ? line + ' ' + word : word;
    if (line && g.measureText(longer).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = longer;
    }
  }
  lines.push(line);
  if (lines.length > OBJECTIVE_ROWS) {
    let last = lines[OBJECTIVE_ROWS - 1];
    while (last.length > 4 && g.measureText(last + '…').width > width) last = last.slice(0, -1).trimEnd();
    lines.length = OBJECTIVE_ROWS;
    lines[OBJECTIVE_ROWS - 1] = last + '…';
  }
  fitted.source = source;
  fitted.width = width;
  fitted.lines = lines;
  return lines;
}
/** What the helicopter is doing by itself, and how to stop it. */
function autoLine(heli) {
  const { auto } = heli;
  if (heli.landed) return 'Lift off, and it flies there by itself.';
  if (autoLines.auto !== auto || autoLines.late !== auto.late) {
    autoLines.auto = auto;
    autoLines.late = auto.late;
    autoLines.text = `Autopilot: ${auto.name}.${auto.late ? ' It will reach its target before you.' : ''} Move the stick to take over.`;
  }
  return autoLines.text;
}
const autoLines = { auto: null, late: false, text: '' };
/**
 * The objective, on the one line of words the screen has (layout.log). A message has the line while it is shown
 * (ui/messages.js puts it in the same place), so there is only ever one thing to read there.
 */
function paintObjective(L, sim) {
  const mission = sim.mission;
  if (!mission || !mission.objectives || messageUp()) return;
  const { auto } = sim.heli;
  let line = tankerLine(sim) || (auto ? autoLine(sim.heli) : null);
  for (let i = 0; !line && i < mission.objectives.length; i++) {
    const objective = mission.objectives[i];
    if (!objective.done && !objective.failed) {
      line = objective.text;
      break;
    }
  }
  if (!line) return;
  const b = L.log, left = L.shape === 'upright';
  const lines = fitLines(line, b.w - 16, F.line);
  g.font = F.line;
  const x = left ? b.x + 13 : b.x + b.w / 2 - g.measureText(lines[0]).width / 2;
  g.beginPath();
  g.moveTo(x - 12, b.y + 4);
  g.lineTo(x - 5, b.y + 8.5);
  g.lineTo(x - 12, b.y + 13);
  g.closePath();
  g.fillStyle = C.blue;
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = C.outline;
  g.stroke();
  for (let i = 0; i < lines.length; i++) {
    outlined(lines[i], left ? x : b.x + b.w / 2, b.y + 13 + i * 16, C.ink, F.line, left ? 'left' : 'center');
  }
}

const STICK_KNOB_PX = 21, STICK_RIM_CORNER_PX = 16;
/**
 * The stick, drawn where the thumb (or the mouse) took hold of it. Its rim is the square the push is measured to
 * (model/stick.js), as far as the knob's middle goes: where the knob stops, the push has stopped growing.
 */
function paintStick(input) {
  const rim = STICK.REACH_PX;
  roundRect(input.stickX - rim, input.stickY - rim, rim * 2, rim * 2, STICK_RIM_CORNER_PX);
  g.fillStyle = 'rgba(141,255,154,.05)';
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = C.faint;
  g.stroke();
  g.beginPath();
  g.arc(input.knobX, input.knobY, STICK_KNOB_PX, 0, TAU);
  g.fillStyle = 'rgba(141,255,154,.22)';
  g.fill();
  g.strokeStyle = C.dim;
  g.stroke();
}

function paintReplay(L, game) {
  const replay = game.replay;
  const tenths = Math.round((replay.t - replay.to) * 10);
  const b = L.heading, cx = b.x + b.w / 2;
  roundRect(cx - 96, b.y, 192, 28, 4);
  g.fillStyle = C.back;
  g.fill();
  g.beginPath();
  g.arc(cx - 78, b.y + 14, 4, 0, TAU);
  g.fillStyle = replay.playing ? C.red : C.dim;
  g.fill();
  text(memo(19, tenths, asReplay), cx + 6, b.y + 19, C.ink, F.replay, 'center');
}
const HUNTING_SHOTS = { samRadar: 'RADAR MISSILE', samIr: 'HEAT SEEKER', r60ru: 'R-60' };
const REPLAY_MARK_RANGE_M = 9000;
const farFrom = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** What was after the helicopter, named: a red diamond on every missile, a bracket on whoever stood near enough to matter. */
function paintHunters(L, pose, project) {
  const heli = pose.heli;
  nextSlot = FIXED_SLOTS;
  for (const ent of pose.ents) {
    if (!ent.alive || ent.side !== 'ru') continue;
    const distance = farFrom(ent, heli);
    if (distance > REPLAY_MARK_RANGE_M) continue;
    project(ent.x, ent.y, ent.z, P);
    if (!onScreen(P, L, 20)) continue;
    g.strokeStyle = C.amber;
    g.lineWidth = 1.2;
    g.strokeRect(P.x - 8, P.y - 8, 16, 16);
    label((AIR[ent.kind] || GROUND[ent.kind]).name + '  ' + asDistance(distanceKey(distance)), P.x, P.y - 13, C.amber, F.mono, 'center');
  }
  let nearest = null, nearestM = Infinity;
  for (const shot of pose.shots) {
    const distance = farFrom(shot, heli);
    if (HUNTING_SHOTS[shot.kind] && distance < nearestM) {
      nearest = shot;
      nearestM = distance;
    }
  }
  for (const shot of pose.shots) {
    const name = HUNTING_SHOTS[shot.kind];
    if (!name) continue;
    project(shot.x, shot.y, shot.z, P);
    if (!onScreen(P, L, 10)) continue;
    diamondPath(P.x, P.y, 10);
    stroke(C.red, 2);
    if (shot === nearest) label(name + '  ' + asDistance(distanceKey(nearestM)), P.x, P.y + 25, C.red, F.mono, 'center');
  }
}

/**
 * Paints the whole HUD.
 *   g        a 2D context whose units are CSS pixels (the caller sets the pixel-ratio transform and clears)
 *   layout   from model/hud-layout.js: flightLayout
 *   game     game/state.js (reads game.sim, game.mode, game.nav, game.input, game.replay, game.settings, game.map)
 *   project  (x, y, z, out) -> out { x, y, behind }: a world point in CSS pixels as the camera sees it; for a point
 *            behind the camera x and y are the mirrored values the projection gives and `behind` is true
 *   time     seconds, for what blinks
 */
export function paintHud(context, layout, game, project, time) {
  g = context;
  const L = layout, sim = game.sim;
  if (game.mode === 'replay') {
    labelZoom = L.zoom || 1;
    if (game.replay.pose) paintHunters(L, game.replay.pose, project);
    paintReplay(L, game);
    return;
  }
  if (!sim || game.mode !== 'flight') return;
  const heli = sim.heli;
  nextSlot = FIXED_SLOTS;
  labelZoom = L.zoom || 1;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.setLineDash(SOLID_LINE);

  paintScope(L, game, time);          // under the marks: a target that flies behind the scope keeps its bracket
  if (heli.alive) {
    const outside = game.view !== 'cockpit';
    const turned = !!game.look && isTurned(game.look);
    if (!outside && !turned) paintLadder(L, heli, project);         // seen from outside, the helicopter itself shows how it leans
    // the instruments' own places first (and the helicopter's), then the marks in order of what matters most
    // (kept whatever overlaps: on a small phone the weapon buttons' boxes do)
    patchCount = 0;
    arrowsPlaced.length = 0;
    reserveBox(L.speed);
    reserveBox(L.alt);
    reserve(L.scope.x, L.scope.y, L.scope.w, L.mapTag.y + L.mapTag.h - L.scope.y);     // the scope with its two buttons
    reserveBox(L.log);
    if (outside) reserveBox(L.heli);
    for (let i = 0; i < L.pressed.length; i++) reserveBox(L.pressed[i]);        // what is pressed is no place for words either
    if (noteShows(heli)) reserveBox(L.note);
    noseAt(L, heli, project, turned);
    if (!R.behind) reserve(R.x - 20, R.y - 12, 40, 20);                 // the nose mark: the target is often right beside it
    paintTarget(L, sim, game.map, project, time);
    if (game.nav) paintNav(L, sim, game.nav, game.map, project);
    paintContacts(L, sim, project);
    paintWing(L, sim, project);
    paintBases(L, sim, game.nav, project);
    paintPipper(L, sim, game.map, project);
    paintNose(L, heli, project, time, !outside, turned ? game.look.yaw : null);
  } else {
    targetInfo.entity = null;
  }

  paintHeading(L, game, sim);
  paintWarnings(L, game, sim, time);
  paintSpeed(L, sim);
  paintHeight(L, sim);
  paintStatus(L, game, sim);
  paintAmmo(L, sim, time);
  paintNote(L, sim);
  paintObjective(L, sim);
  if (heli.alive) paintIncoming(L, sim, project, time);     // last, over everything: nothing may hide a missile
  if (game.input && game.input.stick && !game.paused) paintStick(game.input);
}

/* ---------- the canvas on the page, and the DOM parts of the flight screen ---------- */
let canvas = null, pen = null;
let W = 1, H = 1, ratio = 1;
const SAFE = { top: 0, right: 0, bottom: 0, left: 0 };
let layout = flightLayout({ W: 1280, H: 720 });
let projector = cameraProject;
let cleared = true;
const eye = THREE ? new THREE.Vector3() : null;

/** The game's camera as the HUD's projection. Behind the camera: `behind`, and x, y mirrored as the maths leaves them. */
function cameraProject(x, y, z, out) {
  const camera = gfx.camera;
  if (!camera || !eye) {
    out.x = out.y = 0;
    out.behind = true;
    return out;
  }
  eye.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
  out.behind = eye.z > -camera.near;
  eye.applyMatrix4(camera.projectionMatrix);
  out.x = (eye.x * 0.5 + 0.5) * W;
  out.y = (-eye.y * 0.5 + 0.5) * H;
  return out;
}
/** Swaps in another projection (the game's camera module may hand in its own): fn(x, y, z, out) -> out { x, y, behind }. */
export function setProjector(fn) { projector = fn || cameraProject; }

/** Where everything on the flight screen is right now (tests read it). */
export const hudLayout = () => layout;

const px = value => Math.round(value) + 'px';
function place(node, b) {
  if (!node || !b) return;
  const style = node.style;
  style.left = px(b.x);
  style.top = px(b.y);
  style.width = px(b.w);
  style.height = px(b.h);
}
function readSafeArea() {
  const probe = $('#safeM');
  if (!probe) return;
  const style = getComputedStyle(probe);
  SAFE.top = parseFloat(style.paddingTop) || 0;
  SAFE.right = parseFloat(style.paddingRight) || 0;
  SAFE.bottom = parseFloat(style.paddingBottom) || 0;
  SAFE.left = parseFloat(style.paddingLeft) || 0;
}

/**
 * Works out where everything goes for the window as it is now, sizes the canvas for the screen's pixel ratio and
 * moves the DOM parts of the flight screen (the two top buttons, the clear buttons over the scope and its two tags,
 * the context button, the thumb buttons, the line of messages) to the same boxes the painter uses. Run on every resize and when the player swaps hands.
 */
export function refreshLayout() {
  if (!canvas) return;
  W = innerWidth;
  H = innerHeight;
  ratio = Math.min(window.devicePixelRatio || 1, 2.5);
  readSafeArea();
  const width = Math.round(W * ratio), height = Math.round(H * ratio);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  layout = flightLayout({ W, H, safe: SAFE, touch: IS_TOUCH, leftHand: !!(game.settings && game.settings.leftHand) });
  const body = document.body.classList;
  body.toggle('narrow', W < 900);
  body.toggle('upright', layout.shape === 'upright');
  body.toggle('tightctx', !!layout.ctx && layout.ctx.w < TIGHT_CTX_PX);
  place($('#bScope'), layout.scope);
  place($('#bRange'), layout.rangeHit);          // the two small buttons are pressed on taller patches than are painted
  place($('#bMapTag'), layout.mapTagHit);
  place($('#bView'), layout.bView);
  place($('#bMenu'), layout.bMenu);
  place($('#bWing'), layout.wing);
  place($('#bCtx'), layout.ctx);
  place($('#liftUp'), layout.liftUp);
  place($('#liftDown'), layout.liftDown);
  place($('#btnGun'), layout.gun);
  place($('#btnMsl'), layout.msl);
  place($('#btnRkt'), layout.rkt);
  place($('#btnFlr'), layout.flr);
  place($('#btnTgt'), layout.tgt);
  place($('#log'), layout.log);
  $('#banner').style.top = px(layout.bannerTop);
  emit('layout', layout);              // the chase camera holds the helicopter where this layout keeps its place
}

export function initHud() {
  canvas = $('#hud');
  pen = canvas.getContext('2d');
  refreshLayout();
  addEventListener('resize', refreshLayout);
  addEventListener('orientationchange', refreshLayout);
  on('resize', refreshLayout);
  on('settings', refreshLayout);
  on('mode', refreshLayout);           // the safe area can only be measured once the page is laid out
}

/** Every frame. Outside a flight or a replay the canvas is cleared once and then left alone. */
export function drawHud() {
  if (!pen) return;
  const showing = game.mode === 'flight' || game.mode === 'replay';
  if (!showing && cleared) return;
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  pen.clearRect(0, 0, W, H);
  cleared = !showing;
  if (showing) paintHud(pen, layout, game, projector, game.time);
}
