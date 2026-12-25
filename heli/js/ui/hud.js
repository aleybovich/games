// The flight HUD, painted on a canvas above the 3D view in the manner of a helmet display: heading tape, speed and
// height, the target and its lock, incoming missiles, weapons, fuel and damage. Where each thing goes comes from
// model/hud-layout.js, which this file also applies to the DOM parts of the flight screen (buttons, messages),
// so the two cannot drift apart. `paintHud` is the painter itself: it needs only a 2D context, a layout, the
// game and a way to turn a world point into a screen point, so tests/harness/hud-shot.mjs can run it in Node.
import { THREE } from '../engine/three.js';
import { gfx, IS_TOUCH } from '../engine/gfx.js';
import { HELI, GUN, FLARE, FLIGHT, AIR, GROUND } from '../model/config.js';
import { flightLayout } from '../model/hud-layout.js';
import { rocketImpactPoint } from '../model/weapons.js';
import { game } from '../game/state.js';
import { on } from '../game/bus.js';
import { $ } from './dom.js';

const C = {
  hud: '#8dff9a', dim: 'rgba(141,255,154,.62)', faint: 'rgba(141,255,154,.3)', rung: 'rgba(141,255,154,.45)', ghost: 'rgba(141,255,154,.14)',
  amber: '#ffc04d', red: '#ff5a4d', blue: '#9cd2ff', blueDim: 'rgba(156,210,255,.6)', ink: '#e9f7ea',
  back: 'rgba(4,10,7,.56)', solid: 'rgba(4,10,7,.92)', halo: 'rgba(0,0,0,.5)', outline: 'rgba(0,0,0,.72)', shade: 'rgba(0,0,0,.26)',
};
const DISPLAY = '"Chakra Petch","Segoe UI",system-ui,sans-serif', MONO = '"IBM Plex Mono",ui-monospace,Menlo,Consolas,monospace';
const F = {
  big: '600 25px ' + DISPLAY, mid: '600 13px ' + DISPLAY, label: '600 11px ' + DISPLAY, small: '600 10px ' + DISPLAY,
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
const VS_FULL_MS = 12;              // the vertical speed pointer is at its stop at this
const PULL_UP_S = 3;                // warn when the ground ahead is this many seconds away
const STICK_RING_PX = 60;
const SOLID_LINE = [], LADDER_DASH = [5, 4], RING_DASH = [2, 6], THREAD_DASH = [2, 3];
const CARDINALS = ['N', '03', '06', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'];
const WARNINGS = { pullup: 'PULL UP', missile: 'MISSILE', lock: 'RADAR LOCK', radar: 'RADAR', fuel: 'FUEL', gunhot: 'GUN HOT' };
const WEAPON_LABELS = ['GUN', 'R-60', 'ATGM', 'RKT', 'FLR'];

/* ---------- small caches, so that a frame makes no strings it made the frame before ---------- */
const SLOTS = 128, FIXED_SLOTS = 40, LADDER_SLOT = 28;   // fixed slots 0..19 are named where used; the ladder has 24..32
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
const asRearming = v => 'REARMING ' + v + '%';
const asClosing = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + ' km/h';
const asHeading = v => (v < 10 ? '00' : v < 100 ? '0' : '') + v;
const asLitres = v => v + ' L';
const asMinutes = v => v + ' MIN';
const asAsl = v => 'ASL ' + v + ' M';
const asAlt = v => 'ALT ' + v + ' m';
const asScore = v => v.toLocaleString('en-US') + ' PTS';
const asEta = s => (s >= 60 ? Math.floor(s / 60) + ' min ' : '') + (s % 60) + ' s';
const asReplay = tenths => 'REPLAY ' + (tenths < 0 ? '−' : '') + (Math.abs(tenths) / 10).toFixed(1) + ' s';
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
const MAX_PATCHES = 24, LETTER_W = 6.2;
const patches = new Float64Array(MAX_PATCHES * 4);
let patchCount = 0;
function claim(x, y, w, h) {
  for (let i = 0; i < patchCount * 4; i += 4) {
    if (x < patches[i] + patches[i + 2] && x + w > patches[i] && y < patches[i + 1] + patches[i + 3] && y + h > patches[i + 1]) return false;
  }
  if (patchCount < MAX_PATCHES) {
    patches[patchCount * 4] = x;
    patches[patchCount * 4 + 1] = y;
    patches[patchCount * 4 + 2] = w;
    patches[patchCount * 4 + 3] = h;
    patchCount += 1;
  }
  return true;
}
function claimBox(b) { claim(b.x, b.y, b.w, b.h); }
const wordsWidth = letters => letters * LETTER_W * labelZoom;
function bar(x, y, w, share, color) {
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
const inBox = (p, b) => p.x > b.x - 12 && p.x < b.x + b.w + 12 && p.y > b.y - 28 && p.y < b.y + b.h + 12;
const blink = (time, perSecond) => Math.floor(time * perSecond * 2) % 2 === 0;
const wrapPi = a => {
  let d = a % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};

/* ---------- what another module may plug in ---------- */
let scopePainter = null;
/** The radar scope's painter: fn(g, box, game, time), box = layout.scope { x, y, w, h } (a circle inscribed in it). ui/map-ui.js: paintScope is one. */
export function setScopePainter(fn) { scopePainter = fn; }

let rocketSight = rocketImpactPoint;
/** Swaps the rockets' sight (the test pictures do): fn(sim, map) -> { x, y, z, ok }; no pipper while `ok` is false. */
export function setRocketSight(fn) { rocketSight = fn; }
function rocketImpact(sim, map) {
  if (!rocketSight || !map) return null;
  const at = rocketSight(sim, map);
  return at && at.ok !== false && Number.isFinite(at.x) && Number.isFinite(at.y) && Number.isFinite(at.z) ? at : null;
}

/* ---------- the world, as the pilot's eye sees it through the display ---------- */

/** The horizon and a light pitch ladder, drawn about the helicopter's own heading so they sit in front of its nose. */
function paintLadder(L, heli, project) {
  // only in the open middle of the view: under the warnings, above whatever sits at the bottom centre
  const top = L.warn.y + L.warn.h + 8;
  const low = L.target.x < L.centre.x && L.target.x + L.target.w > L.centre.x ? L.target.y : L.H;
  const bottom = Math.min(low - 8, L.centre.y + (L.centre.y - top));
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

/** The nose mark, the ring of threat bearings round it, and the flight-path marker. Returns nothing; leaves the nose point in R. */
function paintNose(L, heli, project, time) {
  const cp = Math.cos(heli.pitch);
  project(heli.x + Math.sin(heli.yaw) * cp * FAR_M, heli.y + Math.sin(heli.pitch) * FAR_M, heli.z - Math.cos(heli.yaw) * cp * FAR_M, R);
  if (!onScreen(R, L, 20)) {
    R.x = L.centre.x;
    R.y = L.centre.y;
    R.behind = false;
  }
  // -o- : where the nose points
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

  // the flight-path marker: where the helicopter is actually going
  const ground = Math.abs(heli.speed);
  if (ground > 4 || Math.abs(heli.vs) > 2) {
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

  // the warning receiver: a ring round the nose mark with the threat's bearing on it (up is ahead)
  const warn = heli.warn;
  if (warn && (warn.radar > 0 || warn.missiles > 0)) {
    const hot = warn.missiles > 0 || warn.radar > 1;
    const color = hot ? C.red : C.amber;
    const relative = wrapPi(warn.bearing - heli.yaw) - Math.PI / 2;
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

/** An arrow on the circle round the middle of the view, pointing at something that is out of it. */
function edgeArrow(L, p, color, size, note, noteFont) {
  let dx = p.x - L.centre.x, dy = p.y - L.centre.y;
  if (p.behind) {
    dx = -dx;
    dy = -dy;
  }
  let length = Math.hypot(dx, dy);
  if (length < 1) {
    dx = 0;
    dy = 1;
    length = 1;
  }
  dx /= length;
  dy /= length;
  const x = L.centre.x + dx * L.ringR, y = L.centre.y + dy * L.ringR;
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
  if (note) label(note, x - dx * (size + 14), y - dy * (size + 14) + 3, color, noteFont || F.note, 'center');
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
function leadPoint(heli, e) {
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
/** The selected target: its box, name and numbers, the gun's lead circle, the missile lock closing on it. */
function paintTarget(L, sim, project, time) {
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
    edgeArrow(L, P, color, 13, '', null);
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

  // name and numbers beside the box, on the side with more room (a small screen has them in the target line instead)
  const rightSide = x >= L.centre.x ? x < L.W - 150 : x < 150;      // away from the middle, where the nose mark is
  const tx = rightSide ? x + reach + 8 : x - reach - 8, align = rightSide ? 'left' : 'right';
  const row = 12 * labelZoom, wide = wordsWidth(L.compact ? 9 : 11);
  const above = L.compact && x < 150;                      // a narrow screen's edge: no room outside, so over the box
  if (above) claim(x - wide / 2, y - reach - 6 - row * 2, wide, row * 2.4);
  else claim(rightSide ? tx : tx - wide, y - 4 - row, wide, row * (L.compact ? 2.4 : 4.4));
  claim(x - reach, y - reach, reach * 2, reach * 2);
  const nameX = above ? x : tx, nameY = above ? y - reach - 6 - row : y - 4, nameAlign = above ? 'center' : align;
  label(entityName(e.kind), nameX, nameY, color, F.label, nameAlign);
  label(memo(0, distanceKey(distance), asDistance), nameX, nameY + row * 1.08, C.ink, F.mono, nameAlign);
  if (!L.compact) {
    label(memo(1, Math.round(targetInfo.closing * KMH / 5) * 5, asClosing), tx, y - 4 + row * 2.08, C.ink, F.note, align);
    label(memo(2, Math.round(Math.max(0, e.y) / 10) * 10, asAlt), tx, y - 4 + row * 3, C.ink, F.note, align);
  }

  // the gun's lead: where the rounds must go to meet it
  let inRange = false;
  if (heli.gun > 0 && enemy && distance < GUN.RANGE_M * 1.8) {
    const at = leadPoint(heli, e);
    project(at.x, at.y, at.z, Q);
    if (onScreen(Q, L, 4)) {
      inRange = distance <= GUN.RANGE_M;
      const leadColor = inRange ? C.hud : C.dim;
      g.beginPath();
      g.arc(Q.x, Q.y, 8, 0, TAU);
      g.moveTo(Q.x + 1.5, Q.y);
      g.arc(Q.x, Q.y, 1.5, 0, TAU);
      stroke(leadColor, 1.4);
      const away = Math.hypot(Q.x - x, Q.y - y);
      if (away > 16) {
        // a short thread from the target toward the circle, so the eye pairs them
        g.beginPath();
        g.moveTo(x + (Q.x - x) * 6 / away, y + (Q.y - y) * 6 / away);
        g.lineTo(Q.x - (Q.x - x) * 8 / away, Q.y - (Q.y - y) * 8 / away);
        g.setLineDash(THREAD_DASH);
        g.lineWidth = 1;
        g.strokeStyle = leadColor;
        g.stroke();
        g.setLineDash(SOLID_LINE);
      }
    }
  }
  // under the box: what can be fired now
  let below = y + reach + 4 + 10 * labelZoom;
  if (locked) {
    if (blink(time, 2.5)) label('LOCK', x, below, C.red, F.mid, 'center');
    below += 14 * labelZoom;
  }
  if (inRange) label('IN RANGE', x, below, C.hud, F.small, 'center');
  claim(x - wordsWidth(5), y + reach, wordsWidth(10), below - y - reach + 4);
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
    if (!onScreen(P, L, 6) || inBox(P, L.speed) || inBox(P, L.alt)) {
      if (lit) edgeArrow(L, P, C.red, 9, '', null);       // out of view, or behind an instrument: an arrow says where
      continue;
    }
    diamondPath(P.x, P.y, 9);
    if (lit) {
      g.fillStyle = 'rgba(255,90,77,.35)';
      g.fill();
    }
    stroke(C.red, 1.8);
    label(memo(looseSlot(), distanceKey(distance), asDistance), Math.min(L.W - 28 * labelZoom, Math.max(28 * labelZoom, P.x)), P.y + 12 + 10 * labelZoom, C.red, F.mono, 'center');
  }
}

/** The rockets' pipper: where a salvo fired now would land. Only when rockets remain and no aircraft is selected. */
function paintPipper(L, sim, map, project) {
  const heli = sim.heli;
  if (heli.rockets <= 0 || heli.landed) return;
  const target = targetInfo.entity;
  if (target && target.cls === 'air') return;
  const at = rocketImpact(sim, map);
  if (!at) return;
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
  label('RKT', P.x + 15, P.y - 9, C.amber, F.note, 'left');
}

/* ---------- the instruments, each in its box from the layout ---------- */

function tapeMark(b, offsetDeg, color, filled) {
  const half = TAPE_SPAN_DEG / 2, y = b.y + b.h;
  const cx = b.x + b.w / 2, perDeg = b.w / TAPE_SPAN_DEG;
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

function paintHeading(L, game, sim) {
  const b = enter(L.heading, L.zoom), heli = sim.heli;
  let deg = heli.yaw / DEG % 360;
  if (deg < 0) deg += 360;
  const cx = b.x + b.w / 2, perDeg = b.w / TAPE_SPAN_DEG, half = TAPE_SPAN_DEG / 2;
  panel(b);
  g.save();
  g.beginPath();
  g.rect(b.x + 2, b.y, b.w - 4, b.h);
  g.clip();
  g.strokeStyle = C.dim;
  g.lineWidth = 1;
  g.beginPath();
  const first = Math.ceil((deg - half) / 5) * 5;
  for (let d = first; d <= deg + half; d += 5) {
    const x = Math.round(cx + (d - deg) * perDeg) + 0.5;
    const major = d % 10 === 0;
    g.moveTo(x, b.y + b.h - 1);
    g.lineTo(x, b.y + b.h - (major ? 8 : 4));
  }
  g.stroke();
  for (let d = Math.ceil((deg - half) / 30) * 30; d <= deg + half; d += 30) {
    const index = ((d % 360) + 360) % 360 / 30;
    const cardinal = index % 3 === 0;
    text(CARDINALS[index], cx + (d - deg) * perDeg, b.y + b.h - 12, cardinal ? C.hud : C.dim, cardinal ? F.label : F.tiny, 'center');
  }
  g.restore();
  // bearings worth turning to: the nav point (blue), the target (red)
  if (game.nav) {
    const bearing = Math.atan2(game.nav.x - heli.x, -(game.nav.z - heli.z));
    tapeMark(b, wrapPi(bearing - heli.yaw) / DEG, C.blue, true);
  }
  if (targetInfo.entity) {
    const e = targetInfo.entity;
    const bearing = Math.atan2(e.x - heli.x, -(e.z - heli.z));
    tapeMark(b, wrapPi(bearing - heli.yaw) / DEG, e.side !== 'ua' ? C.red : C.blue, false);
  }
  // the heading itself, in a window at the middle of the tape
  roundRect(cx - 21, b.y - 1, 42, 17, 3);
  g.fillStyle = C.solid;
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = C.dim;
  g.stroke();
  text(memo(3, Math.round(deg) % 360, asHeading), cx, b.y + 12, C.hud, F.readout, 'center');
  g.restore();
}

function paintSpeed(L, sim) {
  const b = enter(L.speed, L.zoom);
  const kmh = sim.heli.speed * KMH;
  panel(b);
  // a short strip of the scale along the outer edge, moving against a fixed pointer
  const midY = b.y + b.h / 2, pxPerKmh = 0.7, x = b.x + 7.5;
  g.save();
  g.beginPath();
  g.rect(b.x, b.y + 4, 16, b.h - 8);
  g.clip();
  g.beginPath();
  const span = b.h / 2 / pxPerKmh;
  for (let v = Math.ceil((kmh - span) / 10) * 10; v <= kmh + span; v += 10) {
    const y = Math.round(midY - (v - kmh) * pxPerKmh) + 0.5;
    g.moveTo(x, y);
    g.lineTo(x + (v % 50 === 0 ? 7 : 4), y);
  }
  g.moveTo(x, b.y);
  g.lineTo(x, b.y + b.h);
  g.lineWidth = 1;
  g.strokeStyle = C.dim;
  g.stroke();
  g.restore();
  g.beginPath();
  g.moveTo(b.x + 16, midY);
  g.lineTo(b.x + 21, midY - 4);
  g.lineTo(b.x + 21, midY + 4);
  g.closePath();
  g.fillStyle = C.hud;
  g.fill();
  text(memo(4, Math.round(kmh), asText), b.x + b.w - 8, b.y + 35, C.hud, F.big, 'right');
  text('KM/H', b.x + b.w - 8, b.y + 49, C.dim, F.tiny, 'right');
  g.restore();
}

function paintHeight(L, sim) {
  const b = enter(L.alt, L.zoom), heli = sim.heli;
  panel(b);
  const low = !heli.landed && !heli.landing && heli.agl < HELI.SAFE_FLOOR_M + 4;
  text(memo(5, Math.round(heli.agl), asText), b.x + 8, b.y + 31, low ? C.amber : C.hud, F.big, 'left');
  text('M RADAR', b.x + 8, b.y + 43, C.dim, F.tiny, 'left');
  text(memo(6, Math.round(heli.y), asAsl), b.x + 8, b.y + 54, C.dim, F.tiny, 'left');
  // vertical speed: a pointer on a short scale along the outer edge
  const x = b.x + b.w - 8.5, midY = b.y + b.h / 2, reach = b.h / 2 - 7;
  const share = heli.vs / VS_FULL_MS;
  const y = midY - (share < -1 ? -1 : share > 1 ? 1 : share) * reach;
  g.beginPath();
  g.moveTo(x, midY - reach);
  g.lineTo(x, midY + reach);
  g.moveTo(x - 4, midY + 0.5);
  g.lineTo(x + 4, midY + 0.5);
  g.moveTo(x, midY - reach + 0.5);
  g.lineTo(x + 3, midY - reach + 0.5);
  g.moveTo(x, midY + reach - 0.5);
  g.lineTo(x + 3, midY + reach - 0.5);
  g.lineWidth = 1;
  g.strokeStyle = C.dim;
  g.stroke();
  const color = heli.vs < -HELI.CRASH_SINK_MS ? C.amber : C.hud;
  g.fillStyle = color;
  g.fillRect(x - 1.5, Math.min(y, midY), 3, Math.abs(y - midY));
  g.beginPath();
  g.moveTo(x - 2, y);
  g.lineTo(x - 9, y - 4.5);
  g.lineTo(x - 9, y + 4.5);
  g.closePath();
  g.fill();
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

function paintStatus(L, game, sim) {
  const b = enter(L.status, L.zoom), heli = sim.heli;
  panel(b);
  const x = b.x + 7, w = b.w - 14;
  const endless = fuelSetting(game, sim) === 'off';
  const fuelShare = heli.fuelL / HELI.FUEL_L;
  const fuelColor = endless ? C.hud : heli.fuelL < HELI.LOW_FUEL_L / 3 ? C.red : heli.fuelL < HELI.LOW_FUEL_L ? C.amber : C.hud;
  text('FUEL', x, b.y + 12, C.dim, F.small, 'left');
  if (endless) {
    text('NO LIMIT', x + w, b.y + 12, C.dim, F.tiny, 'right');
  } else {
    const perS = burnRate(sim, fuelSetting(game, sim));
    const minutes = heli.landed || perS <= 0 ? -1 : Math.floor(heli.fuelL / perS / 60);
    g.font = F.mono;
    const minutesText = minutes >= 0 ? memo(8, minutes, asMinutes) : '';
    text(minutesText, x + w, b.y + 12, fuelColor, F.mono, 'right');
    const taken = minutesText ? g.measureText(minutesText).width + 8 : 0;
    if (w - taken > 84) text(memo(7, Math.round(heli.fuelL / 10) * 10, asLitres), x + w - taken, b.y + 12, C.dim, F.mono, 'right');
  }
  bar(x, b.y + 15, w, endless ? 1 : fuelShare, fuelColor);
  const hull = heli.hp / HELI.HP;
  const hullColor = hull < 0.3 ? C.red : hull < 0.6 ? C.amber : C.hud;
  text('HULL', x, b.y + 30, C.dim, F.small, 'left');
  text(memo(9, Math.round(hull * 100), asPercent), x + w, b.y + 30, hullColor, F.mono, 'right');
  bar(x, b.y + 33, w, hull, hullColor);
  const seconds = Math.floor(sim.mission && sim.mission.t != null ? sim.mission.t : sim.t);
  text(memo(10, seconds, asClock), x, b.y + 46, C.dim, F.tiny, 'left');
  text(memo(11, Math.round(sim.score), asScore), x + w, b.y + 46, C.ink, F.tiny, 'right');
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
  g.stroke();
  g.lineCap = 'butt';
}

function paintWeapons(L, sim, time) {
  const b = enter(L.weapons, L.zoom), heli = sim.heli;
  panel(b);
  const cell = b.w / 5, labelled = cell >= 44;
  for (let i = 0; i < 5; i++) {
    const x = b.x + cell * i;
    const count = i === 0 ? heli.gun : i === 1 ? heli.aam : i === 2 ? heli.atgm : i === 3 ? heli.rockets : heli.flares;
    const chosen = (i === 1 && heli.lockKind === 'aam') || (i === 2 && heli.lockKind === 'atgm');
    const color = count <= 0 ? C.red : chosen ? C.ink : C.hud;
    if (i > 0) {
      g.fillStyle = C.ghost;
      g.fillRect(Math.round(x), b.y + 6, 1, b.h - 12);
    }
    const covered = i === 4 && heli.flareCover > 0;
    const iconColor = count <= 0 ? C.red : covered ? C.blue : C.dim;
    if (labelled) {
      weaponIcon(i, x + 6, b.y + 4, iconColor);
      text(covered ? 'COVER' : WEAPON_LABELS[i], x + 21, b.y + 14, iconColor, F.tiny, 'left');
    } else {
      weaponIcon(i, x + cell / 2 - 6, b.y + 4, iconColor);
    }
    text(memo(12 + i, count, asText), x + cell / 2, b.y + 31, color, F.monoBold, 'center');
    if (chosen) {
      g.fillStyle = heli.lock >= 1 ? C.red : C.amber;
      g.fillRect(x + 5, b.y + b.h - 3, cell - 10, 2);
    }
  }
  // the gun's heat along the bottom of its cell; the flares' cover along the bottom of theirs
  if (heli.gunHeat > 0.02) {
    const hot = heli.gunJam || heli.gunHeat >= 1;
    g.fillStyle = hot ? (blink(time, 3) ? C.red : 'rgba(255,90,77,.4)') : heli.gunHeat > 0.75 ? C.amber : C.dim;
    g.fillRect(b.x + 5, b.y + b.h - 3, (cell - 10) * Math.min(1, heli.gunHeat), 2);
  }
  if (heli.flareCover > 0) {
    g.fillStyle = C.blue;
    g.fillRect(b.x + cell * 4 + 5, b.y + b.h - 3, (cell - 10) * Math.min(1, heli.flareCover / FLARE.COVER_S), 2);
  }
  g.restore();
}

function paintTargetBox(L, sim) {
  const b = enter(L.target, L.zoom), heli = sim.heli, e = targetInfo.entity;
  panel(b);
  if (heli.landed || !e) {
    // nothing to shoot at, or standing on the ground: the line says what the helicopter is doing instead
    const cx = b.x + b.w / 2;
    if (heli.landed && heli.baseId && heli.serviceOn) {
      text(memo(18, Math.round(Math.min(1, heli.service) * 100), asRearming), cx, b.y + 17, C.blue, F.label, 'center');
      bar(b.x + 12, b.y + 26, b.w - 24, heli.service, C.blue);
    } else if (heli.landed) {
      const turning = heli.rotor >= FLIGHT.TAKEOFF_ROTOR;
      text(!turning ? 'ROTOR STARTING' : heli.baseId ? 'READY' : 'ON THE GROUND', cx, b.y + 16, turning ? C.hud : C.blue, F.label, 'center');
      if (turning) text(L.touch ? 'HOLD ▲ TO TAKE OFF' : 'HOLD R TO TAKE OFF', cx, b.y + 31, C.dim, F.small, 'center');
      else bar(b.x + 12, b.y + 26, b.w - 24, heli.rotor, C.blue);
    } else {
      text(heli.landing ? 'LANDING' : 'NO TARGET', cx, b.y + b.h / 2 + 4, heli.landing ? C.hud : C.faint, F.label, 'center');
    }
    g.restore();
    return;
  }
  const enemy = e.side !== 'ua';
  text(entityName(e.kind), b.x + 8, b.y + 15, enemy ? C.red : C.blue, F.label, 'left');
  const percent = Math.round(heli.lock * 100);
  const locked = heli.lock >= 1;
  const state = !heli.lockKind ? (targetInfo.distance <= GUN.RANGE_M ? 'GUN RANGE' : 'NO LOCK')
    : locked ? (heli.lockKind === 'aam' ? 'R-60 LOCK' : 'ATGM LOCK') : percent > 0 ? memo(17, percent, asLocking) : 'NO LOCK';
  text(state, b.x + b.w - 8, b.y + 15, locked ? C.red : heli.lockKind && percent > 0 ? C.amber : C.dim, F.small, 'right');
  const rest = b.w < 230 ? F.tiny : F.mono;
  text(memo(0, distanceKey(targetInfo.distance), asDistance), b.x + 8, b.y + 31, C.ink, F.mono, 'left');
  text(memo(1, Math.round(targetInfo.closing * KMH / 5) * 5, asClosing), b.x + b.w * 0.52, b.y + 31, C.dim, rest, 'center');
  text(memo(2, Math.round(Math.max(0, e.y) / 10) * 10, asAlt), b.x + b.w - 8, b.y + 31, C.dim, rest, 'right');
  g.restore();
}

function paintScope(L, game, time) {
  const b = L.scope;
  if (scopePainter) {
    g.save();                       // whatever it sets, the rest of the HUD is painted with our own
    scopePainter(g, b, game, time);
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
/** PULL UP, MISSILE, RADAR, FUEL, GUN HOT: lit pills in a row under the heading tape, the most urgent first. */
function paintWarnings(L, game, sim, time) {
  const heli = sim.heli, warn = heli.warn || NO_WARN;
  active.length = 0;
  if (heli.alive && !heli.landed && !heli.landing && (heli.pullUp || sinkingIntoGround(heli, game.map))) active.push('pullup');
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

const fitted = { source: '', width: 0, text: '' };
/** The objective cut to fit its line, worked out once per objective and width. */
function fitText(source, width, font) {
  if (fitted.source === source && fitted.width === width) return fitted.text;
  g.font = font;
  let out = source;
  while (out.length > 4 && g.measureText(out + '…').width > width) out = out.slice(0, -1).trimEnd();
  fitted.source = source;
  fitted.width = width;
  fitted.text = out === source ? source : out + '…';
  return fitted.text;
}
function paintObjective(L, sim) {
  const mission = sim.mission;
  if (!L.objective || !mission || !mission.objectives) return;
  let line = null;
  for (let i = 0; i < mission.objectives.length; i++) {
    const objective = mission.objectives[i];
    if (!objective.done && !objective.failed) {
      line = objective.text;
      break;
    }
  }
  if (!line) return;
  const b = enter(L.objective, L.zoom);
  const shown = fitText(line, b.w - 18, F.label);
  g.font = F.label;
  const width = g.measureText(shown).width;
  const x = b.x + b.w / 2 - width / 2;
  g.beginPath();
  g.moveTo(x - 11, b.y + 5);
  g.lineTo(x - 5, b.y + 9);
  g.lineTo(x - 11, b.y + 13);
  g.closePath();
  g.fillStyle = C.blue;
  g.fill();
  outlined(shown, x, b.y + 13, C.ink, F.label, 'left');
  g.restore();
}

/** The stick, drawn where the thumb (or the mouse) took hold of it. */
function paintStick(input) {
  g.beginPath();
  g.arc(input.stickX, input.stickY, STICK_RING_PX, 0, TAU);
  g.fillStyle = 'rgba(141,255,154,.05)';
  g.fill();
  g.lineWidth = 1;
  g.strokeStyle = C.faint;
  g.stroke();
  g.beginPath();
  g.arc(input.knobX, input.knobY, 21, 0, TAU);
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

  if (heli.alive) {
    paintLadder(L, heli, project);
    // the instruments' own places first, then the marks in order of what matters most
    patchCount = 0;
    claimBox(L.speed);
    claimBox(L.alt);
    paintTarget(L, sim, project, time);
    if (game.nav) paintNav(L, sim, game.nav, game.map, project);
    paintContacts(L, sim, project);
    paintBases(L, sim, game.nav, project);
    paintPipper(L, sim, game.map, project);
    paintNose(L, heli, project, time);
  } else {
    targetInfo.entity = null;
  }

  paintHeading(L, game, sim);
  paintWarnings(L, game, sim, time);
  paintSpeed(L, sim);
  paintHeight(L, sim);
  paintStatus(L, game, sim);
  paintWeapons(L, sim, time);
  paintTargetBox(L, sim);
  paintScope(L, game, time);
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
 * moves the DOM parts of the flight screen (the three top buttons, the context button, the thumb buttons, the
 * messages) to the same boxes the painter uses. Run on every resize and when the player swaps hands.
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
  place($('#bMap'), layout.bMap);
  place($('#bView'), layout.bView);
  place($('#bMenu'), layout.bMenu);
  place($('#bCtx'), layout.ctx);
  place($('#liftUp'), layout.liftUp);
  place($('#liftDown'), layout.liftDown);
  place($('#btnGun'), layout.gun);
  place($('#btnMsl'), layout.msl);
  place($('#btnRkt'), layout.rkt);
  place($('#btnFlr'), layout.flr);
  place($('#btnTgt'), layout.tgt);
  const log = $('#log').style;
  log.left = px(layout.log.x);
  log.top = px(layout.log.y);
  log.width = px(layout.log.w);
  log.maxHeight = px(layout.log.h);
  $('#banner').style.top = px(layout.bannerTop);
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
