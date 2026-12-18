// Where everything on the flight screen goes, for any screen: a desktop window, a phone held upright, a phone
// on its side. One function, so that the canvas HUD, the touch buttons and the messages agree, and so that
// "nothing overlaps" can be tested as arithmetic. Pure. All numbers are CSS pixels.

const STATUS_W = 128, STATUS_W_SMALL = 96, SMALL_SCREEN = 560;
const STATUS_H = 150;                 // the four bars and the lines under them
const TOPBAR_H = 38, TOPBAR_TOP = 10;
const EDGE = 12;
const SCANNER_FLAT = 0.34;            // the disc is seen at an angle: its height over its width
const SCANNER_MAX = 175;
const STALK_ROOM = 1.3;               // of the disc's half-height: room above it for contacts that are above you
const SPEED_LINE = 18;                // the line of text under the disc

// the touch controls: a big FIRE button with three smaller ones in an arc round it, the throttle beside them,
// and the corner where the steering thumb usually rests, kept clear (the stick appears wherever the thumb lands)
const FIRE_R = 44, SMALL_R = 28, ARC_GAP = 8, THROTTLE_W = 40, THROTTLE_GAP = 12, STICK_R = 62;
const ARC = FIRE_R + ARC_GAP + SMALL_R;
const LOG_MAX = 560, LOG_MIN = 240;
const CTX_BLOCK_W = 236;              // on a phone on its side: the come-and-go buttons, two to a row

const circleBox = c => ({ x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
const flipX = (W, item) => ({ ...item, x: item.w != null ? W - item.x - item.w : W - item.x });

/**
 * The flight screen for a view of W x H.
 *   safe     the insets a notch or home bar needs: { t, r, b, l }
 *   touch    thumbs, not a keyboard: adds the touch controls and moves the instruments out from under them
 *   mirror   touch only: the fire buttons and throttle go on the left, for a pilot who steers with the right thumb
 *   topbarW  the measured width of the row of buttons at the top right
 * Returns positions; anything a layout has no room or use for is null. `ctx` is where the buttons that come and
 * go (cruise, dock, jump, ECM) are: { anchor: 'bottom', cx, bottom, w } is a row centred on cx whose bottom edge is
 * `bottom` px above the screen's; { anchor: 'top-right', right, top, w, h } is a block hung from the top right.
 */
export function flightLayout({ W, H, safe = {}, touch = false, mirror = false, topbarW = 300 }) {
  const s = { t: safe.t || 0, r: safe.r || 0, b: safe.b || 0, l: safe.l || 0 };
  const small = W < SMALL_SCREEN;
  const portrait = touch && H >= W;
  const left = Math.max(EDGE, s.l + 6), right = W - Math.max(EDGE, s.r + 6);
  const status = { x: 16 + s.l, y: 26 + s.t, w: small ? STATUS_W_SMALL : STATUS_W, h: STATUS_H };
  const topbar = { x: right - topbarW + 2, y: s.t + TOPBAR_TOP, w: topbarW, h: TOPBAR_H };
  const layout = { W, H, portrait, small, touch, mirror: touch && mirror, status, topbar, compass: null, rack: null, thrGauge: null, burnGauge: null, controls: null };

  if (!touch) {
    // a desktop window: the scanner at the bottom centre with its instruments either side
    const rx = Math.min(W * 0.18, SCANNER_MAX), ry = rx * SCANNER_FLAT;
    const cx = W / 2, cy = H - ry - 44 - s.b;
    layout.scanner = { cx, cy, rx, ry };
    layout.compass = { x: cx - rx - 34, y: cy, r: 20 };
    layout.rack = { x: cx + rx + 22, y: cy - 10 };
    layout.thrGauge = { x: cx + rx + 50, y: cy - ry, w: 8, h: ry * 2 };
    layout.burnGauge = { x: cx + rx + 68, y: cy - ry, w: 5, h: ry * 2 };
    layout.speedY = cy + ry + 16;
    layout.tipY = H * 0.22 + (small ? 30 : 0);
    layout.alertY = H * 0.3;
    layout.ctx = { anchor: 'bottom', cx, bottom: rx * 0.68 + 90 + s.b, w: Math.max(260, W * 0.6) };
    layout.bannerTop = H * 0.24;
    layout.log = logBetween(W, status, topbar, s.t + 10, true);
    return layout;
  }

  // thumbs: everything they press sits along the bottom edge
  const floor = H - s.b - 14;
  const throttleH = Math.round(Math.min(200, Math.max(120, H * (portrait ? 0.26 : 0.45))));
  const throttle = { x: right - THROTTLE_W, y: floor - throttleH, w: THROTTLE_W, h: throttleH };
  const fire = { x: throttle.x - THROTTLE_GAP - FIRE_R, y: floor - FIRE_R, r: FIRE_R };
  const diagonal = ARC * Math.SQRT1_2;
  let controls = {
    throttle, fire,
    boost: { x: fire.x - ARC, y: fire.y, r: SMALL_R },
    missile: { x: fire.x - diagonal, y: fire.y - diagonal, r: SMALL_R },
    target: { x: fire.x, y: fire.y - ARC, r: SMALL_R },
    stick: { x: left + 4 + STICK_R, y: floor - STICK_R - 4, r: STICK_R },
  };
  // the free strip between the resting thumb and the buttons
  let freeLeft = controls.stick.x + STICK_R + 10, freeRight = controls.boost.x - SMALL_R - 10;
  if (layout.mirror) {
    controls = Object.fromEntries(Object.entries(controls).map(([name, item]) => [name, flipX(W, item)]));
    [freeLeft, freeRight] = [W - freeRight, W - freeLeft];
  }
  layout.controls = controls;
  const bandTop = floor - Math.max(throttleH, ARC + SMALL_R + FIRE_R);     // the top of everything a thumb presses

  if (portrait) {
    // held upright there is no room between the thumbs: the scanner goes to the top, beside the status bars
    const from = status.x + status.w + 14;
    const rx = Math.min(150, (right - from) / 2), ry = rx * SCANNER_FLAT;
    const cx = right - rx, cy = topbar.y + topbar.h + 6 + ry * STALK_ROOM + ry;
    layout.scanner = { cx, cy, rx, ry };
    layout.speedY = cy + ry + 16;
    const under = Math.max(layout.speedY + 8, status.y + status.h);
    layout.log = { left, top: under + 4, width: right - left };
    layout.tipY = Math.max(H * 0.36, under + 64);
    layout.alertY = layout.tipY + 24;
    layout.ctx = { anchor: 'bottom', cx: W / 2, bottom: H - bandTop + 10, w: right - left };
    layout.bannerTop = Math.max(H * 0.28, under + 20);
    return layout;
  }

  // on its side: the scanner sits between the thumbs, as big as the gap allows
  const cx = W / 2;
  const rx = Math.max(60, Math.min(SCANNER_MAX, W * 0.2, H * 0.36, cx - freeLeft, freeRight - cx)), ry = rx * SCANNER_FLAT;
  const cy = H - s.b - 12 - SPEED_LINE - ry;
  layout.scanner = { cx, cy, rx, ry };
  layout.speedY = cy + ry + 16;
  layout.tipY = Math.max(H * 0.2, topbar.y + topbar.h + 22);
  layout.alertY = layout.tipY + 24;
  // no room for a row of buttons between the scanner and the crosshair: they stack under the top-right buttons,
  // down to the top of the highest thumb button
  layout.ctx = { anchor: 'top-right', right: W - right, top: topbar.y + topbar.h + 8, w: CTX_BLOCK_W, h: bandTop - 8 - (topbar.y + topbar.h + 8) };
  layout.bannerTop = H * 0.22;
  layout.log = logBetween(W, status, topbar, s.t + 10, false);
  return layout;
}

/** The message column at the top: centred on the screen when that fits between the status bars and the buttons, else between them. */
function logBetween(W, status, topbar, top, preferCentre) {
  const from = status.x + status.w + 16, to = topbar.x - 12;
  const centred = Math.min(LOG_MAX, 2 * Math.min(W / 2 - from, to - W / 2));
  if (preferCentre && centred >= LOG_MIN + 120) return { left: W / 2 - centred / 2, top, width: centred };
  const width = Math.min(LOG_MAX, to - from);
  // no room beside the buttons: go under them
  if (width < LOG_MIN) return { left: from, top: topbar.y + topbar.h + 8, width: Math.max(LOG_MIN, W - from - 12) };
  return { left: from + (to - from - width) / 2, top, width };
}

/**
 * Every box a layout puts on the screen, by name, for testing that none overlaps another:
 * [{ name, x, y, w, h }]. The scanner's box includes the room above it and the line under it.
 */
export function layoutBoxes(layout) {
  const { scanner, status, topbar, controls } = layout;
  const boxes = [
    { name: 'status', ...status },
    { name: 'topbar', ...topbar },
    { name: 'scanner', x: scanner.cx - scanner.rx, y: scanner.cy - scanner.ry * (1 + STALK_ROOM), w: scanner.rx * 2, h: scanner.ry * (2 + STALK_ROOM) + SPEED_LINE },
  ];
  if (layout.compass) boxes.push({ name: 'compass', ...circleBox(layout.compass) });
  if (layout.rack) boxes.push({ name: 'rack', x: layout.rack.x - 2, y: layout.rack.y, w: 18, h: 40 });
  if (layout.thrGauge) boxes.push({ name: 'thrGauge', ...layout.thrGauge });
  if (layout.burnGauge) boxes.push({ name: 'burnGauge', ...layout.burnGauge });
  if (controls) {
    for (const name of ['fire', 'boost', 'missile', 'target', 'stick']) boxes.push({ name, ...circleBox(controls[name]), round: controls[name] });
    boxes.push({ name: 'throttle', ...controls.throttle });
  }
  return boxes;
}

/** True when two boxes from layoutBoxes overlap (two round ones are compared as circles). */
export function boxesOverlap(a, b) {
  if (a.round && b.round) return Math.hypot(a.round.x - b.round.x, a.round.y - b.round.y) < a.round.r + b.round.r - 0.5;
  return a.x < b.x + b.w - 0.5 && a.x + a.w > b.x + 0.5 && a.y < b.y + b.h - 0.5 && a.y + a.h > b.y + 0.5;
}
