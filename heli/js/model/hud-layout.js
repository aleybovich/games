// Where everything on the flight screen goes, for any screen: a desktop window, a phone on its side, a phone
// held upright. One function, so that the painted HUD, the touch buttons and the messages agree, and so that
// "nothing overlaps" can be tested as arithmetic (tests/unit/hud-layout.test.js). Pure. All numbers are CSS pixels.
//
// The view of the world is the point: the helicopter has a place of its own (`heli`, low on the screen under a wide
// sky: model/framing.js says how low, and the chase camera holds it at `heliShare`) and nothing is ever laid over
// it; what must be read sits round the edges, as bare numbers where it can.
//
// Three shapes:
//   desktop   status top-left, the two buttons top-right, radar scope bottom-left, the weapon counts bottom-right
//   side      a phone or tablet on its side: scope top-left, lift pair under it, status under the buttons top-right,
//             the weapon buttons bottom-right
//   upright   a phone held upright: one slim band along the top (status, heading tape, buttons), the scope under
//             the buttons up in the sky, the message line beside it, everything the thumbs press along the bottom
//             and the helicopter just over that
// In every shape the heading tape is at the top centre, speed and height stand left and right of the helicopter,
// and one line of words at a time (the objective, or what was just said) has one place: `log`.
import { chaseHeliBox, chaseHeliShare, chaseHeliShareOver, chaseHorizonShare, isUpright, restFovDeg } from './framing.js';

const EDGE_PX = 12;                 // the least gap to the edge of the screen
const INSET_GAP_PX = 6;             // and to a notch or a home bar
const FLOOR_GAP_PX = 14;            // under the lowest control
const GAP_PX = 6;

const TOP_BTN_W = 84, TOP_BTN_W_SMALL = 56;   // View, Menu: with a key hint beside the word, or without
const VIEW_W_TOUCH = 52, MENU_W_TOUCH = 44;   // under a thumb: the word View, and three bars for the menu
const TOP_BTN_H = 34, TOP_BTN_H_TOUCH = 38;
const NARROW_W = 900;               // a desktop window narrower than this drops the key hints

const STATUS_W = 200, STATUS_MIN_W = 96, STATUS_H = 44;     // fuel, hull, clock and score
const STATUS_SIDE_W = 140;
const HEADING_H = 24, HEADING_MIN_W = 180, HEADING_MAX_W = 460;
const HEADING_UPRIGHT_MIN_W = 90;   // between the status and the buttons of a narrow phone
const WARN_W = 320, WARN_H = 22;
const LOG_MAX_W = 560, LOG_LINE_H = 16, LOG_LINES = 3;      // one message, wrapped onto this many rows at most
const LOG_NARROW_W = 260, LOG_NARROWEST_W = 220;             // a narrower line gets a row more, the narrowest two
const ZOOM_FROM_PX = 800, ZOOM_MAX = 1.35;   // instruments grow with the screen's short side past this, up to this much

const SPEED_W = 76, ALT_W = 88, READOUT_H = 56;             // a big number over its unit, no box
const ALT_MIN_W = 76;               // on the narrowest phone the height gives up a little width to the helicopter
const READOUT_MIN_GAP = 66;         // from the middle of the view to the inner edge of either, at least
// and this far from the helicopter where they stand close beside it: room for an arrow between, but on a small
// phone on its side, where the thumbs leave less
const READOUT_BESIDE_PX = 24, READOUT_BESIDE_MIN_PX = 14, READOUT_BESIDE_FULL_W = 750;
const HELI_GAP_PX = 4;              // between the helicopter's place and the buttons it flies over
const SCOPE_MIN = 150, SCOPE_MAX = 220;     // a desktop's scope, and (smaller) the two under a thumb's eye
const SIDE_SCOPE_SHARE = 0.3, SIDE_SCOPE_MIN = 104, SIDE_SCOPE_MAX = 150;
const UPRIGHT_SCOPE_SHARE = 0.26, UPRIGHT_SCOPE_MIN = 96, UPRIGHT_SCOPE_MAX = 130;
const TAG_H = 22, TAG_GAP = 4;      // the two small buttons under the scope: its range, and the map
// a thumb needs more than they are painted: each is pressed on a taller patch, up through the gap and a little
// into the scope's lower edge (a press that lands high is still the button, not the map) and down below itself
const TAG_HIT_UP = 10, TAG_HIT_DOWN = 12;
const AMMO_W = 236, AMMO_H = 30;    // a desktop has no weapon buttons to carry the counts
const NOTE_W = 200, NOTE_MIN_W = 130, NOTE_H = 36;          // what the helicopter is doing on the ground
const NOTE_OVER_HORIZON_PX = 16;    // upright it is written in the sky: this far over the horizon, clear of the nose mark
const RING_CLEAR_PX = 16;           // the arrows to things out of view stay this far off the helicopter,
const RING_FLOOR_PX = 16;           // this far over the buttons under it
const RING_EDGE_PX = 20;            // and this far from the bottom of the screen
const ARROW_GAP_PX = 2;             // between two such arrows
const WING_H = 34;                                 // what the second helicopter is told: its button
const CTX_W = 150, CTX_MIN_W = 104, CTX_H = 38;

// the touch controls
const GUN_R = 44, SMALL_R = 27, ARC_GAP = 6;       // GUN, and the four smaller buttons on an arc round it
const ARC_DEG = { rkt: 190, msl: 145, flr: 100, tgt: 55 };   // where on the arc, anticlockwise from "to the right"
const LIFT_W = 64, LIFT_H = 76, LIFT_MIN_H = 52, LIFT_GAP = 8;
const REST_R = 60, REST_MIN_R = 36;                // the patch beside the lift pair where the steering thumb rests

const ROUND = ['scope', 'gun', 'msl', 'rkt', 'flr', 'tgt', 'rest'];
const PRESSED = ['wing', 'ctx', 'ammo', 'liftUp', 'liftDown', 'gun', 'msl', 'rkt', 'flr', 'tgt'];   // out in the view, under the helicopter
const MIRRORED = ['liftUp', 'liftDown', 'rest', 'gun', 'msl', 'rkt', 'flr', 'tgt', 'ctx', 'ammo'];
const NAMES = ['heading', 'warn', 'log', 'status', 'bView', 'bMenu', 'speed', 'alt', 'note', 'scope', 'range', 'mapTag', 'wing',
  'ammo', 'ctx', 'liftUp', 'liftDown', 'gun', 'msl', 'rkt', 'flr', 'tgt', 'rest'];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const box = (x, y, w, h) => ({ x, y, w, h });
const disc = (cx, cy, r) => ({ x: cx - r, y: cy - r, w: r * 2, h: r * 2, round: true });
const bottomOf = b => b.y + b.h;
const rightOf = b => b.x + b.w;
// big screens get bigger instruments: every instrument size below goes through z(). Set at the top of flightLayout
let zoom = 1;
const z = px => Math.round(px * zoom);

/** The weapon buttons with GUN's right edge region ending at `right` and standing on `floor`, scaled by k. */
function weaponCluster(right, floor, k) {
  const gunR = GUN_R * k, smallR = SMALL_R * k, arc = gunR + ARC_GAP + smallR;
  const rad = deg => deg * Math.PI / 180;
  const cx = right - arc * Math.cos(rad(ARC_DEG.tgt)) - smallR;
  const cy = floor - gunR;
  const out = { gun: disc(cx, cy, gunR) };
  for (const name of Object.keys(ARC_DEG)) {
    out[name] = disc(cx + arc * Math.cos(rad(ARC_DEG[name])), cy - arc * Math.sin(rad(ARC_DEG[name])), smallR);
  }
  out.left = Math.min(out.rkt.x, out.msl.x);
  out.top = Math.min(out.flr.y, out.tgt.y);
  return out;
}

/** The two buttons at the top right, as one row and one box each. */
function topButtons(right, top, touch, W) {
  const wide = W >= NARROW_W;
  const viewW = touch ? VIEW_W_TOUCH : wide ? TOP_BTN_W : TOP_BTN_W_SMALL;
  const menuW = touch ? MENU_W_TOUCH : wide ? TOP_BTN_W : TOP_BTN_W_SMALL;
  const h = touch ? TOP_BTN_H_TOUCH : TOP_BTN_H;
  const x = right - viewW - GAP_PX - menuW;
  return {
    topbar: box(x, top, viewW + GAP_PX + menuW, h),
    bView: box(x, top, viewW, h), bMenu: box(x + viewW + GAP_PX, top, menuW, h),
  };
}

/** The scope with its two small buttons under it: the range on the left, the map on the right. */
function scopeWithTags(layout, x, y, size) {
  layout.scope = { ...box(x, y, size, size), round: true };
  const tagW = (size - TAG_GAP) / 2, tagY = y + size + TAG_GAP;
  layout.range = box(x, tagY, tagW, TAG_H);
  layout.mapTag = box(x + tagW + TAG_GAP, tagY, tagW, TAG_H);
  const hitH = TAG_HIT_UP + TAG_H + TAG_HIT_DOWN;
  layout.rangeHit = box(x, tagY - TAG_HIT_UP, tagW + TAG_GAP / 2, hitH);
  layout.mapTagHit = box(x + tagW + TAG_GAP / 2, tagY - TAG_HIT_UP, tagW + TAG_GAP / 2, hitH);
}

/** The rows the line of words gets: three, and more where it is narrow, so the longest radio call still fits. */
const logRows = width => LOG_LINES + (width < LOG_NARROW_W ? 1 : 0) + (width < LOG_NARROWEST_W ? 1 : 0);

/** The stack under the heading tape at the top centre: the warnings, then the one line of words. */
function topStack(layout, width) {
  const { W, heading } = layout;
  const warnW = Math.min(z(WARN_W), Math.max(heading.w, 240), width);
  layout.warn = box(W / 2 - warnW / 2, bottomOf(heading) + 4, warnW, z(WARN_H));
  const logW = Math.min(LOG_MAX_W, width);
  layout.log = box(W / 2 - logW / 2, bottomOf(layout.warn) + 4, logW, LOG_LINE_H * logRows(logW) + 2);
}

/**
 * Speed left and height right of the helicopter, `innerGap` from the middle and level with it (or no lower than
 * `lowest`, their bottom edge), and the ring of arrows round it.
 */
function speedAndHeight(layout, innerGap, lowest = Infinity) {
  const { W, H, heli } = layout;
  const cy = heli.y + heli.h / 2;
  const y = Math.round(Math.min(cy - z(READOUT_H) / 2, lowest - z(READOUT_H)));
  layout.speed = box(W / 2 - innerGap - z(SPEED_W), y, z(SPEED_W), z(READOUT_H));
  layout.alt = box(W / 2 + innerGap, y, z(ALT_W), z(READOUT_H));
  // the arrows that point at things out of view circle the helicopter: inside the two readouts, clear of the
  // helicopter itself and of the bottom of the screen
  const clear = Math.hypot(heli.w / 2, heli.h / 2) + RING_CLEAR_PX;
  layout.ringR = clamp(Math.min(innerGap - 14, H - cy - 30, cy - 70), Math.max(52, clear), Math.max(150, clear));
}

function desktopShape(layout, edges) {
  const { W, H } = layout;
  const { left, right, top, floor } = edges;
  Object.assign(layout, topButtons(right, top, false, W));
  layout.status = box(left, top, Math.min(z(STATUS_W), W * 0.24), z(STATUS_H));
  const room = 2 * Math.min(W / 2 - rightOf(layout.status) - 12, layout.topbar.x - 12 - W / 2);
  const headingW = clamp(Math.min(W * 0.32, room), z(HEADING_MIN_W), z(HEADING_MAX_W));
  layout.heading = box(W / 2 - headingW / 2, top, headingW, z(HEADING_H));
  topStack(layout, Math.min(LOG_MAX_W, W * 0.5));
  speedAndHeight(layout, clamp(W * 0.2, 150, 280));
  const scope = clamp(H * 0.26, SCOPE_MIN, SCOPE_MAX);
  scopeWithTags(layout, left, floor - TAG_H - TAG_GAP - scope, scope);       // the floor gap is where the buttons' patches reach
  layout.ammo = box(right - z(AMMO_W), floor - z(AMMO_H), z(AMMO_W), z(AMMO_H));
  layout.ctx = box(right - CTX_W - 30, layout.ammo.y - GAP_PX - CTX_H, CTX_W + 30, CTX_H);
  layout.wing = box(layout.scope.x, layout.scope.y - GAP_PX - WING_H, Math.min(layout.scope.w, layout.speed.x - 8 - layout.scope.x), WING_H);
}

function sideShape(layout, edges) {
  const { W, H, touch } = layout;
  const { left, right, top, floor } = edges;
  const k = layout.scale;
  Object.assign(layout, topButtons(right, top, touch, W));
  const statusW = Math.max(layout.topbar.w, z(STATUS_SIDE_W));
  layout.status = box(right - statusW, bottomOf(layout.topbar) + GAP_PX, statusW, z(STATUS_H));
  layout.wing = box(right - layout.topbar.w, bottomOf(layout.status) + GAP_PX, layout.topbar.w, WING_H);
  scopeWithTags(layout, left, top, clamp(H * SIDE_SCOPE_SHARE, SIDE_SCOPE_MIN, SIDE_SCOPE_MAX));
  const room = 2 * Math.min(W / 2 - rightOf(layout.scope) - 10, layout.status.x - 10 - W / 2);
  const headingW = clamp(room, z(HEADING_MIN_W), 380);
  layout.heading = box(W / 2 - headingW / 2, top, headingW, z(HEADING_H));
  topStack(layout, headingW);

  // the thumbs: lift under the scope, the weapons across from it
  const cluster = weaponCluster(right, floor, k);
  const liftRoom = floor - (bottomOf(layout.rangeHit) + 2 + CTX_H + GAP_PX);
  const liftH = clamp((liftRoom - LIFT_GAP) / 2, LIFT_MIN_H, LIFT_H * k);
  const liftW = LIFT_W * k;
  layout.liftUp = box(left, floor - liftH * 2 - LIFT_GAP, liftW, liftH);
  layout.liftDown = box(left, floor - liftH, liftW, liftH);
  for (const name of ['gun', 'msl', 'rkt', 'flr', 'tgt']) layout[name] = cluster[name];
  // speed and height stand close beside the helicopter, between the thumbs and level with it. The resting thumb's
  // patch gives them the room where it can; where it cannot (a small phone with a notch) they stand over it. Either
  // number may be on the side the thumbs change to, so both keep clear of both sides: left-handed is a true mirror
  const beside = clamp(READOUT_BESIDE_PX - (READOUT_BESIDE_FULL_W - W) / 8, READOUT_BESIDE_MIN_PX, READOUT_BESIDE_PX);
  const gap = Math.max(READOUT_MIN_GAP, layout.heli.w / 2 + beside);
  layout.rest = restPatch(layout, cluster, floor, W / 2 - gap - z(ALT_W) - 2);
  let lowest = Infinity;
  for (const name of ['rest', 'liftUp', 'msl', 'rkt', 'flr']) {
    const b = layout[name];
    if (!b) continue;
    for (const [from, to] of [[W / 2 - gap - z(ALT_W), W / 2 - gap], [W / 2 + gap, W / 2 + gap + z(ALT_W)]]) {
      lowest = Math.min(lowest, clearOver(b, from, to), clearOver(b, W - to, W - from));
    }
  }
  speedAndHeight(layout, gap, lowest - 2);
  // the context button is over the lift pair: where a notch leaves it less than its width beside the two numbers (a
  // small phone on its side), it is the button that gives way, on whichever side it stands
  const ctxW = clamp(Math.min(layout.speed.x - 8 - left, right - rightOf(layout.alt) - 8), CTX_MIN_W, CTX_W);
  layout.ctx = box(left, layout.liftUp.y - GAP_PX - CTX_H, ctxW, CTX_H);
  if (!touch) hideThumbs(layout);
}

function uprightShape(layout, edges) {
  const { W, H, touch } = layout;
  const { left, right, top, floor } = edges;
  const k = layout.scale;
  // one slim band along the top: status, heading tape, the two buttons
  Object.assign(layout, topButtons(right, top, touch, W));
  const statusW = clamp(W * 0.26, STATUS_MIN_W, z(STATUS_W));
  layout.status = box(left, top, statusW, z(STATUS_H));
  const room = 2 * Math.min(W / 2 - rightOf(layout.status) - 8, layout.topbar.x - 8 - W / 2);
  const headingW = clamp(room, HEADING_UPRIGHT_MIN_W, z(HEADING_MAX_W));
  layout.heading = box(W / 2 - headingW / 2, top, headingW, z(HEADING_H));
  // under the band the scope is on the right, up in the sky, and the words run beside it: the line first (it is
  // always there), the warnings under it
  const bandBottom = Math.max(bottomOf(layout.status), bottomOf(layout.topbar));
  const scope = clamp(W * UPRIGHT_SCOPE_SHARE, UPRIGHT_SCOPE_MIN, UPRIGHT_SCOPE_MAX);
  scopeWithTags(layout, right - scope, bandBottom + GAP_PX, scope);
  // (on the smallest phone it leaves the note over the helicopter its least width)
  const wingW = Math.min(scope, right - (W / 2 + NOTE_MIN_W / 2 + 1));
  layout.wing = box(right - wingW, bottomOf(layout.mapTagHit) + 2, wingW, WING_H);
  const wordsW = layout.scope.x - 8 - left;
  layout.log = box(left, bandBottom + GAP_PX, wordsW, LOG_LINE_H * logRows(wordsW) + 2);
  layout.warn = box(left, bottomOf(layout.log) + 4, wordsW, z(WARN_H));

  // the thumbs along the bottom; a window with no thumbs keeps the same places, standing on the floor
  const cluster = weaponCluster(right, floor, k);
  const liftH = clamp(H * 0.085, 56, LIFT_H) * k, liftW = LIFT_W * k;
  layout.liftUp = box(left, floor - liftH * 2 - LIFT_GAP, liftW, liftH);
  layout.liftDown = box(left, floor - liftH, liftW, liftH);
  layout.rest = restPatch(layout, cluster, floor);
  for (const name of ['gun', 'msl', 'rkt', 'flr', 'tgt']) layout[name] = cluster[name];
  const liftTop = touch ? layout.liftUp.y : floor + 8;
  layout.ctx = box(left, liftTop - 8 - CTX_H, CTX_W, CTX_H);
  if (!touch) {
    hideThumbs(layout);
    layout.ammo = box(right - z(AMMO_W), floor - z(AMMO_H), z(AMMO_W), z(AMMO_H));
  }
  // the helicopter flies just over all of that, as low as it leaves room for, with speed and height beside it; an
  // arrow to something behind stands no lower than the buttons let it
  const over = Math.min(layout.ctx.y, layout.ammo ? layout.ammo.y : Infinity);
  placeHeli(layout, chaseHeliShareOver(W, H, over - HELI_GAP_PX));
  speedAndHeight(layout, W / 2 - left - z(SPEED_W));
  layout.alt.w = clamp(right - rightOf(layout.heli) - 4, ALT_MIN_W, z(ALT_W));
  layout.alt.x = right - layout.alt.w;
  layout.ringFloor = over - RING_FLOOR_PX;
}

/** The helicopter's place for a chase camera that holds its origin at `share` of the screen's height. */
function placeHeli(layout, share) {
  layout.heliShare = share;
  layout.heli = chaseHeliBox(layout.W, layout.H, share);
}

/**
 * The patch between the lift pair and the weapons where the steering thumb rests; none on a phone too narrow for one.
 * It ends at `until` where that leaves it big enough for a thumb.
 */
function restPatch(layout, cluster, floor, until = Infinity) {
  const from = rightOf(layout.liftUp) + 10;
  const room = (cluster.left - 10 - from) / 2;
  if (room < REST_MIN_R) return null;
  const r = Math.min(room, REST_R * layout.scale, Math.max(REST_MIN_R, (until - from) / 2));
  return disc(from + r, floor - r, r);
}
/** How far down the screen a box across `from`..`to` may reach and stay over `b` (a box, or a round thing); Infinity where `b` is not under it. */
function clearOver(b, from, to) {
  if (!b.round) return from < rightOf(b) && to > b.x ? b.y : Infinity;
  const r = b.w / 2, cx = b.x + r;
  const aside = Math.max(from - cx, cx - to, 0);
  return aside >= r ? Infinity : b.y + r - Math.sqrt(r * r - aside * aside);
}
/**
 * What the helicopter says on the ground, upright: the buttons are under the helicopter there, so it is written over
 * it, in the sky just over the horizon, no wider than the scope's column lets it be.
 */
function noteOverHeli(layout) {
  const { W, H } = layout;
  const y = Math.round(H * chaseHorizonShare(W, H, layout.heliShare)) - NOTE_OVER_HORIZON_PX - NOTE_H;
  let half = NOTE_W / 2;
  for (const name of ['scope', 'rangeHit', 'mapTagHit', 'wing']) {
    const b = layout[name];
    if (b.y < y + NOTE_H && bottomOf(b) > y) half = Math.min(half, b.x - W / 2 - 4);
  }
  half = Math.max(half, NOTE_MIN_W / 2);
  return box(W / 2 - half, y, half * 2, NOTE_H);
}
/** The same on a wide screen: under the helicopter, with the width the thumbs leave it at that height (all of it, but on a small phone on its side). */
function noteUnderHeli(layout) {
  const { W, H, heli } = layout;
  const y = bottomOf(heli) + clamp(H - layout.safe.bottom - 1 - NOTE_H - bottomOf(heli), HELI_GAP_PX, 10);
  let half = NOTE_W / 2;
  for (const name of ['rest', 'liftUp', 'liftDown', 'ctx', 'gun', 'msl', 'rkt']) {
    const b = layout[name];
    if (!b || b.y >= y + NOTE_H || bottomOf(b) <= y) continue;
    half = Math.min(half, b.x >= W / 2 ? b.x - W / 2 - 2 : W / 2 - rightOf(b) - 2);
  }
  half = Math.max(half, NOTE_MIN_W / 2);
  return box(W / 2 - half, y, half * 2, NOTE_H);
}
function hideThumbs(layout) {
  for (const name of ['liftUp', 'liftDown', 'rest', 'gun', 'msl', 'rkt', 'flr', 'tgt']) layout[name] = null;
}

/** Lift and weapons change sides, and what sits with them follows. The top of the screen stays where it is. */
function mirror(layout) {
  for (const name of MIRRORED) {
    const item = layout[name];
    if (item) item.x = layout.W - item.x - item.w;
  }
}

/**
 * The flight screen for a view of W x H.
 *   safe      what a notch or a home bar needs kept clear: { top, right, bottom, left }
 *   touch     thumbs, not a keyboard: adds the lift pair and the weapon buttons and moves the instruments clear of them
 *   leftHand  touch only: weapons on the left, lift on the right
 * Returns named boxes { x, y, w, h } (round things carry `round: true`: a circle inscribed in the box); what a shape
 * has no use for is null. `range` and `mapTag` are the two small buttons under the scope as they are painted, and
 * `rangeHit` and `mapTagHit` the taller patches on which they are pressed; `ammo` is the line of
 * weapon counts where there are no weapon buttons to carry them; `note` is where the helicopter says what it is
 * doing on the ground. Also: shape, touch, leftHand, centre { x, y }, heli (the helicopter's own place in the chase
 * view: nothing else is put there) and heliShare (how far down the screen its origin is, as a share of the height:
 * the chase camera aims by it), ringR (the radius of the circle round the helicopter on which arrows to things
 * out of view are drawn) and ringFloor (how far down the screen such an arrow may stand: arrowPlace works by both),
 * focal (the pixels from the eye to the screen, with the camera's resting field of view), pressed (the boxes of the
 * buttons out in the view, and of the line of weapon counts: no place for a label), bannerTop, scale (of the thumb
 * buttons), zoom (of the painted instruments), compact (a phone), topbar (the row of two).
 */
export function flightLayout({ W, H, safe = {}, touch = false, leftHand = false }) {
  const inset = { top: safe.top || 0, right: safe.right || 0, bottom: safe.bottom || 0, left: safe.left || 0 };
  const edges = {
    left: Math.max(EDGE_PX, inset.left + INSET_GAP_PX),
    right: W - Math.max(EDGE_PX, inset.right + INSET_GAP_PX),
    top: inset.top + (touch ? 6 : 10),
    floor: H - inset.bottom - FLOOR_GAP_PX,
  };
  const shape = isUpright(W, H) ? 'upright' : touch ? 'side' : 'desktop';
  zoom = clamp(Math.min(W, H) / ZOOM_FROM_PX, 1, ZOOM_MAX);
  const layout = {
    zoom,                              // the painter draws each instrument this much larger than its design size
    W, H, shape, touch, leftHand: touch && leftHand, safe: inset,
    centre: { x: W / 2, y: H / 2 },
    heli: null, heliShare: 0, ringFloor: H - inset.bottom - RING_EDGE_PX,
    focal: H / (2 * Math.tan(restFovDeg(W, H) * Math.PI / 360)), pressed: [],
    scale: touch ? clamp(Math.min(W, H) / 420, 1, 1.25) : 1,
    bannerTop: Math.round(H * 0.24), ringR: 100, topbar: null,
    compact: Math.min(W, H) < 500,     // a phone: the painter leaves out what there is no room to read
  };
  for (const name of NAMES) layout[name] = null;
  placeHeli(layout, chaseHeliShare(W, H));
  if (shape === 'desktop') desktopShape(layout, edges);
  else if (shape === 'side') sideShape(layout, edges);
  else uprightShape(layout, edges);
  layout.note = shape === 'upright' ? noteOverHeli(layout) : noteUnderHeli(layout);
  // the banner's big words come under the line of words, never on it
  layout.bannerTop = Math.max(layout.bannerTop, Math.round(bottomOf(layout.log) + GAP_PX));
  if (layout.leftHand) mirror(layout);
  for (const name of PRESSED) if (layout[name]) layout.pressed.push(layout[name]);
  return layout;
}

/**
 * Where the arrow to something out of view stands, and which way it points: on the circle round the helicopter
 * (`ringR`), towards the thing.
 *   p       where the camera's projection puts the thing: { x, y, behind }
 *   size    of the arrow, px from its middle to its point
 *   taken   the arrows already placed in this picture, as x, y, size, x, y, size ...: this one is added to it
 *   out     gets { x, y } (the arrow's middle), { dx, dy } (the unit vector it points along) and `floored`
 * Something behind the camera is projected mirrored about the middle of the screen, and with the helicopter low on
 * the screen that says nothing true about up and down: its arrow says "turn round", by the shorter way. Straight
 * down for dead astern, nearly level for just aft of abeam, never up, however high the thing is.
 * The bottom of the circle would run among the buttons (upright) or off the screen, so an arrow that points down
 * there stands on the floor instead (`ringFloor`), beside the helicopter; on a narrow screen the circle also runs
 * through the speed and the height, and there the arrow comes in to stand between the number and the helicopter.
 * Two arrows never stand on one spot: the later one stands clear of the earlier, over it in the column beside the
 * helicopter or further out along the top of the circle (the missile's arrow is the last, so it is never the one
 * that is hidden).
 */
export function arrowPlace(layout, p, size, taken, out) {
  const { heli, ringR, ringFloor } = layout;
  const cx = heli.x + heli.w / 2, cy = heli.y + heli.h / 2;      // the middle of the helicopter's place
  let dx = p.behind ? layout.centre.x - p.x : p.x - cx;
  let dy = p.behind ? layout.focal : p.y - cy;
  let length = Math.hypot(dx, dy);
  if (!(length >= 1)) {
    dx = 0;
    dy = 1;
    length = 1;
  }
  dx /= length;
  dy /= length;
  let r = ringR;
  const beside = dx > 0 ? layout.alt : layout.speed;
  if (cy + dy * r + size > beside.y && cy + dy * r - size < beside.y + beside.h) {
    const room = dx > 0 ? beside.x - cx : cx - beside.x - beside.w;
    if (Math.abs(dx) * r + size > room) r = Math.max((room - size - 1) / Math.abs(dx), heli.w / 2 + size * 0.6 + 2);
  }
  let x = cx + dx * r, y = cy + dy * r;
  const floored = y > ringFloor;
  if (floored) {
    const aside = heli.w / 2 + size + 4;
    y = ringFloor;
    if (Math.abs(x - cx) < aside) x = cx + (dx < 0 ? -aside : aside);
  }
  const column = floored || Math.abs(dx) >= Math.abs(dy);
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (let i = 0; i < taken.length; i += 3) {
      const reach = size + taken[i + 2] + ARROW_GAP_PX;
      if (Math.abs(x - taken[i]) >= reach || Math.abs(y - taken[i + 1]) >= reach) continue;
      if (column) y = taken[i + 1] - reach;
      else x = taken[i] + (x < cx ? -reach : reach);
      moved = true;
    }
    if (!moved) break;
  }
  taken.push(x, y, size);
  out.x = x;
  out.y = y;
  out.dx = dx;
  out.dy = dy;
  out.floored = floored;
  return out;
}

/** Every box a layout puts on the screen, by name: [{ name, x, y, w, h, round? }]. For the tests and the test pictures. */
export function layoutBoxes(layout) {
  const boxes = [];
  for (const name of NAMES) {
    if (layout[name]) boxes.push({ name, ...layout[name], round: ROUND.includes(name) });
  }
  return boxes;
}

function discHitsBox(d, b) {
  const cx = d.x + d.w / 2, cy = d.y + d.h / 2, r = d.w / 2;
  const nx = clamp(cx, b.x, b.x + b.w), ny = clamp(cy, b.y, b.y + b.h);
  return Math.hypot(cx - nx, cy - ny) < r - 0.5;
}

/** True when two boxes from layoutBoxes overlap. Round ones are compared as the circles they are. */
export function boxesOverlap(a, b) {
  if (a.round && b.round) {
    return Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2) < (a.w + b.w) / 2 - 0.5;
  }
  if (a.round) return discHitsBox(a, b);
  if (b.round) return discHitsBox(b, a);
  return a.x < b.x + b.w - 0.5 && a.x + a.w > b.x + 0.5 && a.y < b.y + b.h - 0.5 && a.y + a.h > b.y + 0.5;
}
