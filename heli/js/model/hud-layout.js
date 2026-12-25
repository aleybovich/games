// Where everything on the flight screen goes, for any screen: a desktop window, a phone on its side, a phone
// held upright. One function, so that the painted HUD, the touch buttons and the messages agree, and so that
// "nothing overlaps" can be tested as arithmetic (tests/unit/hud-layout.test.js). Pure. All numbers are CSS pixels.
//
// Three shapes:
//   desktop   instruments in the corners: status top-left, radar scope bottom-left, weapons bottom-right
//   side      a phone or tablet on its side: scope top-left, lift pair under it, the weapon buttons bottom-right,
//             the weapons panel and the target line in the strip between the thumbs
//   upright   a phone held upright: everything the thumbs press along the bottom, the scope above the weapon buttons
// In every shape the heading tape, the warnings and the messages stack at the top centre, the speed and height
// boxes sit left and right of the middle, and the middle itself stays empty.

const EDGE_PX = 12;                 // the least gap to the edge of the screen
const INSET_GAP_PX = 6;             // and to a notch or a home bar
const FLOOR_GAP_PX = 14;            // under the lowest control
const GAP_PX = 6;

const TOP_BTN_W = 84, TOP_BTN_W_SMALL = 56;   // Map, View, Menu: with a key hint beside the word, or without
const TOP_BTN_H = 34, TOP_BTN_H_TOUCH = 38;
const NARROW_W = 900;               // a desktop window narrower than this drops the key hints

const STATUS_W = 200, STATUS_H = 50;          // fuel, hull, clock and score
const HEADING_H = 34, HEADING_MIN_W = 180, HEADING_MAX_W = 460;
const WARN_W = 320, WARN_H = 22;
const OBJECTIVE_H = 18;
const LOG_MAX_W = 560, LOG_MIN_H = 56, LOG_MAX_H = 124;
const ZOOM_FROM_PX = 800, ZOOM_MAX = 1.35;   // instruments grow with the screen's short side past this, up to this much
const CENTRE_CLEAR_PX = 44;         // nothing fixed comes closer to the middle of the view than this

const SPEED_W = 80, ALT_W = 88, BOX_H = 60;
const BOX_MIN_GAP = 66;             // from the middle of the view to the inner edge of either box, at least
const BOX_Y_SHARE = 0.47;
const UPRIGHT_BOX_Y_SHARE = 0.56;           // the boxes' middle, as a share of the screen's height: just above centre
const SCOPE_MIN = 150, SCOPE_MAX = 220;
const WEAPONS_W = 250, WEAPONS_H = 38;
const TARGET_H = 40;
const CTX_W = 150, CTX_H = 38;

// the touch controls
const GUN_R = 44, SMALL_R = 27, ARC_GAP = 6;       // GUN, and the four smaller buttons on an arc round it
const ARC_DEG = { rkt: 190, msl: 145, flr: 100, tgt: 55 };   // where on the arc, anticlockwise from "to the right"
const LIFT_W = 64, LIFT_H = 76, LIFT_MIN_H = 52, LIFT_GAP = 8;
const REST_R = 60, REST_MIN_R = 36;                // the patch beside the lift pair where the steering thumb rests

const ROUND = ['scope', 'gun', 'msl', 'rkt', 'flr', 'tgt', 'rest'];
const MIRRORED = ['liftUp', 'liftDown', 'rest', 'gun', 'msl', 'rkt', 'flr', 'tgt', 'ctx', 'weapons', 'target'];
const NAMES = ['heading', 'warn', 'objective', 'log', 'status', 'bMap', 'bView', 'bMenu', 'speed', 'alt', 'target',
  'weapons', 'scope', 'ctx', 'liftUp', 'liftDown', 'gun', 'msl', 'rkt', 'flr', 'tgt', 'rest'];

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

/** The three buttons at the top right, as one row and one box each. */
function topButtons(right, top, touch, W) {
  const w = touch || W < NARROW_W ? TOP_BTN_W_SMALL : TOP_BTN_W;
  const h = touch ? TOP_BTN_H_TOUCH : TOP_BTN_H;
  const x = right - w * 3 - GAP_PX * 2;
  return {
    topbar: box(x, top, w * 3 + GAP_PX * 2, h),
    bMap: box(x, top, w, h), bView: box(x + w + GAP_PX, top, w, h), bMenu: box(x + (w + GAP_PX) * 2, top, w, h),
  };
}

/** The stack under the heading tape: warnings, then (unless it lives at the bottom) the objective, then messages. */
function topStack(layout, width, objectiveHere) {
  const { W, H, heading } = layout;
  const warnW = Math.min(z(WARN_W), Math.max(heading.w, 240), width);
  layout.warn = box(W / 2 - warnW / 2, bottomOf(heading) + 4, warnW, z(WARN_H));
  let y = bottomOf(layout.warn) + 4;
  if (objectiveHere) {
    layout.objective = box(W / 2 - width / 2, y, width, z(OBJECTIVE_H));
    y += z(OBJECTIVE_H) + 4;
  }
  const logW = Math.min(LOG_MAX_W, width);
  layout.log = box(W / 2 - logW / 2, y, logW, clamp(H / 2 - CENTRE_CLEAR_PX - y, LOG_MIN_H, LOG_MAX_H));
}

function speedAndHeight(layout, innerGap) {
  const { W, H } = layout;
  const y = Math.round(H * BOX_Y_SHARE - z(BOX_H) / 2);
  layout.speed = box(W / 2 - innerGap - z(SPEED_W), y, z(SPEED_W), z(BOX_H));
  layout.alt = box(W / 2 + innerGap, y, z(ALT_W), z(BOX_H));
  // the arrows that point at things out of view circle the middle, inside the two boxes
  layout.ringR = clamp(Math.min(innerGap - 16, H / 2 - CENTRE_CLEAR_PX - 30), 52, 150);
}

function desktopShape(layout, edges) {
  const { W, H } = layout;
  const { left, right, top, floor } = edges;
  Object.assign(layout, topButtons(right, top, false, W));
  layout.status = box(left, top, Math.min(z(STATUS_W), W * 0.24), z(STATUS_H));
  const room = 2 * Math.min(W / 2 - rightOf(layout.status) - 12, layout.topbar.x - 12 - W / 2);
  const headingW = clamp(Math.min(W * 0.32, room), z(HEADING_MIN_W), z(HEADING_MAX_W));
  layout.heading = box(W / 2 - headingW / 2, top, headingW, z(HEADING_H));
  topStack(layout, Math.min(LOG_MAX_W, W * 0.5), true);
  speedAndHeight(layout, clamp(W * 0.2, 150, 280));
  const scope = clamp(H * 0.26, SCOPE_MIN, SCOPE_MAX);
  layout.scope = { ...box(left, floor - scope, scope, scope), round: true };
  layout.weapons = box(right - z(WEAPONS_W), floor - z(WEAPONS_H), z(WEAPONS_W), z(WEAPONS_H));
  const targetX = rightOf(layout.scope) + 14;
  layout.target = box(targetX, floor - z(TARGET_H), clamp(layout.weapons.x - 14 - targetX, 170, z(WEAPONS_W)), z(TARGET_H));
  layout.ctx = box(right - CTX_W - 30, layout.weapons.y - GAP_PX - CTX_H, CTX_W + 30, CTX_H);
}

function sideShape(layout, edges) {
  const { W, H, touch } = layout;
  const { left, right, top, floor } = edges;
  const k = layout.scale;
  Object.assign(layout, topButtons(right, top, touch, W));
  layout.status = box(layout.topbar.x, bottomOf(layout.topbar) + GAP_PX, layout.topbar.w, z(STATUS_H));
  const scope = clamp(H * 0.26, SCOPE_MIN, SCOPE_MAX);
  layout.scope = { ...box(left, top, scope, scope), round: true };
  const room = 2 * Math.min(W / 2 - rightOf(layout.scope) - 10, layout.topbar.x - 10 - W / 2);
  const headingW = clamp(room, z(HEADING_MIN_W), 380);
  layout.heading = box(W / 2 - headingW / 2, top, headingW, z(HEADING_H));
  const short = H < 500;             // a phone: no room for the objective under the warnings
  topStack(layout, headingW, !short);
  // on a phone the speed and height boxes sit beside the scope and the context button, so they may not come
  // further out than those columns let them (the same on both sides, so that left-handed is a true mirror)
  const column = Math.max(layout.scope.w, CTX_W) + 8;
  const beside = Math.min(W / 2 - left - column - z(SPEED_W), right - column - z(ALT_W) - W / 2);
  speedAndHeight(layout, Math.max(BOX_MIN_GAP, Math.min(clamp(W * 0.2, BOX_MIN_GAP, 260), beside)));

  // the thumbs: lift under the scope, the weapons across from it
  const cluster = weaponCluster(right, floor, k);
  const liftRoom = floor - (bottomOf(layout.scope) + GAP_PX + CTX_H + GAP_PX);
  const liftH = clamp((liftRoom - LIFT_GAP) / 2, LIFT_MIN_H, LIFT_H * k);
  const liftW = LIFT_W * k;
  layout.liftUp = box(left, floor - liftH * 2 - LIFT_GAP, liftW, liftH);
  layout.liftDown = box(left, floor - liftH, liftW, liftH);
  layout.ctx = box(left, layout.liftUp.y - GAP_PX - CTX_H, CTX_W, CTX_H);
  const restR = clamp((cluster.left - rightOf(layout.liftUp) - 20) / 2, REST_MIN_R, REST_R * k);
  layout.rest = disc(rightOf(layout.liftUp) + 10 + restR, floor - restR, restR);
  for (const name of ['gun', 'msl', 'rkt', 'flr', 'tgt']) layout[name] = cluster[name];

  // the strip between the thumbs: the objective (on a phone), the weapons panel, the target line
  const stripLeft = rightOf(layout.rest) + 8, stripRight = cluster.left - 8;
  const stripW = Math.min(z(WEAPONS_W), stripRight - stripLeft);
  const stripX = stripLeft + (stripRight - stripLeft - stripW) / 2;
  let y = floor;
  layout.objectiveLow = short;
  if (short) {
    layout.objective = box(stripLeft, y - z(OBJECTIVE_H), stripRight - stripLeft, z(OBJECTIVE_H));
    y -= z(OBJECTIVE_H) + 4;
  }
  layout.weapons = box(stripX, y - z(WEAPONS_H), stripW, z(WEAPONS_H));
  layout.target = box(stripX, layout.weapons.y - GAP_PX - z(TARGET_H), stripW, z(TARGET_H));
  if (!touch) hideThumbs(layout);
}

function uprightShape(layout, edges) {
  const { W, H, touch } = layout;
  const { left, right, top, floor } = edges;
  const k = layout.scale;
  Object.assign(layout, topButtons(right, top, true, W));
  layout.status = box(left, top, Math.min(z(STATUS_W), layout.topbar.x - left - 10), z(STATUS_H));
  const headingW = Math.min(right - left, 400);
  layout.heading = box(W / 2 - headingW / 2, top + z(STATUS_H) + GAP_PX, headingW, z(HEADING_H));
  topStack(layout, right - left, true);
  speedAndHeight(layout, W / 2 - left - z(SPEED_W));
  layout.alt.x = right - z(ALT_W);

  // the thumbs along the bottom; a window with no thumbs keeps the same places, standing on the floor
  const cluster = weaponCluster(right, floor, k);
  const liftH = clamp(H * 0.085, 56, LIFT_H) * k, liftW = LIFT_W * k;
  layout.liftUp = box(left, floor - liftH * 2 - LIFT_GAP, liftW, liftH);
  layout.liftDown = box(left, floor - liftH, liftW, liftH);
  const restR = clamp((cluster.left - rightOf(layout.liftUp) - 20) / 2, REST_MIN_R, REST_R * k);
  layout.rest = disc(rightOf(layout.liftUp) + 10 + restR, floor - restR, restR);
  for (const name of ['gun', 'msl', 'rkt', 'flr', 'tgt']) layout[name] = cluster[name];
  const liftTop = touch ? layout.liftUp.y : floor + 8, clusterTop = touch ? cluster.top : floor + 8;

  const scope = clamp(W * 0.4, SCOPE_MIN, SCOPE_MAX);
  layout.scope = { ...box(right - scope, clusterTop - 8 - scope, scope, scope), round: true };
  layout.ctx = box(left, liftTop - 8 - CTX_H, CTX_W, CTX_H);
  const panelW = Math.min(z(WEAPONS_W), layout.scope.x - 10 - left);
  layout.weapons = box(left, layout.ctx.y - 8 - z(WEAPONS_H), panelW, z(WEAPONS_H));
  layout.target = box(left, layout.weapons.y - GAP_PX - z(TARGET_H), panelW, z(TARGET_H));
  // upright, the two boxes go below the horizon, where the edges of the view are quietest; on a short screen
  // the scope and the target line reach up to them, so they move up, and the messages, which run the full
  // width here, stop above them
  const boxY = Math.min(Math.round(H * UPRIGHT_BOX_Y_SHARE - z(BOX_H) / 2), layout.scope.y - 8 - z(BOX_H), layout.target.y - 8 - z(BOX_H));
  layout.speed.y = layout.alt.y = boxY;
  layout.log.h = Math.min(layout.log.h, boxY - GAP_PX - layout.log.y);
  if (!touch) hideThumbs(layout);
}

function hideThumbs(layout) {
  for (const name of ['liftUp', 'liftDown', 'rest', 'gun', 'msl', 'rkt', 'flr', 'tgt']) layout[name] = null;
}

/** Lift and weapons change sides, and what sits with them follows. The top row stays where it is. */
function mirror(layout) {
  const names = [...MIRRORED];
  if (layout.shape === 'upright') names.push('scope');
  if (layout.objectiveLow) names.push('objective');
  for (const name of names) {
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
 * has no use for is null. Also: shape, touch, leftHand, centre { x, y }, ringR (the radius of the circle on which
 * arrows to things out of view are drawn), bannerTop, scale (of the thumb buttons), zoom (of the painted
 * instruments), compact (a phone), topbar (the row of three).
 */
export function flightLayout({ W, H, safe = {}, touch = false, leftHand = false }) {
  const inset = { top: safe.top || 0, right: safe.right || 0, bottom: safe.bottom || 0, left: safe.left || 0 };
  const edges = {
    left: Math.max(EDGE_PX, inset.left + INSET_GAP_PX),
    right: W - Math.max(EDGE_PX, inset.right + INSET_GAP_PX),
    top: inset.top + (touch ? 6 : 10),
    floor: H - inset.bottom - FLOOR_GAP_PX,
  };
  const shape = H > W * 1.1 ? 'upright' : touch ? 'side' : 'desktop';
  zoom = clamp(Math.min(W, H) / ZOOM_FROM_PX, 1, ZOOM_MAX);
  const layout = {
    zoom,                              // the painter draws each instrument this much larger than its design size
    W, H, shape, touch, leftHand: touch && leftHand, safe: inset,
    centre: { x: W / 2, y: H / 2 },
    scale: touch ? clamp(Math.min(W, H) / 420, 1, 1.25) : 1,
    bannerTop: Math.round(H * 0.24), ringR: 100, topbar: null,
    objectiveLow: false,
    compact: Math.min(W, H) < 500,     // a phone: the painter leaves out what there is no room to read
  };
  for (const name of NAMES) layout[name] = null;
  if (shape === 'desktop') desktopShape(layout, edges);
  else if (shape === 'side') sideShape(layout, edges);
  else uprightShape(layout, edges);
  if (layout.leftHand) mirror(layout);
  return layout;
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
