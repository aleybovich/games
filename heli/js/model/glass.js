// The fingers on the open view: which one steers, and when two of them look around instead. Pure; ui/input.js feeds it
// the pointers that land on the view itself. A thumb on a button never comes here, so stick and GUN together are
// always just that.
//
// One finger is the stick, at once and wherever it lands. When a second one lands the two turn the view: the stick
// lets go that instant, however long it was held, and is off until both have lifted. A finger left behind steers
// nothing; joined by a new one it looks around again. A third finger is nobody. A mouse looks with its right button.
import { stickPush } from './stick.js';

export const GLASS = {
  SLOP_PX: 6,                    // a mouse that moved less than this is not looking around yet
  BESIDE_PX: 8,                  // a thumb that misses a button by no more than this meant the button
  HELD_MS: 400,                  // and one that has stood there this long is not the first of two that look around
};
const BUTTONS = ['liftUp', 'liftDown', 'gun', 'msl', 'rkt', 'flr', 'tgt', 'ctx', 'wing', 'bView', 'bMenu', 'scope', 'rangeHit', 'mapTagHit'];

export function createGlass() {
  return {
    stick: { id: null, x0: 0, y0: 0, sx: 0, sy: 0, knobX: 0, knobY: 0 },     // sx, sy: the push (model/stick.js)
    stickOff: false,             // two fingers have looked around, and not all of them have lifted
    fingers: [],                 // { id, x, y, beside, at }: at most two
    midX: 0, midY: 0,            // the middle between the two at the last move
    mouse: { id: null, x: 0, y: 0, dragging: false },
    turn: { dx: 0, dy: 0 },      // what the move functions return, px
  };
}

/** The point is on a button of the flight layout, or missed it by a hair. `away`: the names of those not shown now. */
export function besideButton(layout, x, y, away = []) {
  for (const name of BUTTONS) {
    const b = layout && layout[name];
    if (!b || away.includes(name)) continue;
    const r = b.round ? b.w / 2 : 0;                  // a round button is its middle, with its radius to spare
    const dx = Math.max(b.x + r - x, x - (b.x + b.w - r), 0), dy = Math.max(b.y + r - y, y - (b.y + b.h - r), 0);
    if (Math.hypot(dx, dy) <= r + GLASS.BESIDE_PX) return true;
  }
  return false;
}

function letGo(stick) {
  stick.id = null;
  stick.sx = stick.sy = 0;
}
function findMiddle(glass) {
  const [a, b] = glass.fingers;
  glass.midX = (a.x + b.x) / 2;
  glass.midY = (a.y + b.y) / 2;
}
export const isLooking = glass => glass.fingers.length === 2 || glass.mouse.dragging;

/** Nothing is on the view any more. */
export function clearGlass(glass) {
  letGo(glass.stick);
  glass.stickOff = false;
  glass.fingers.length = 0;
  glass.mouse.id = null;
  glass.mouse.dragging = false;
}

/**
 * A finger (or the mouse's left button) landed on the view. `first`: the browser says that no other finger is on the
 * glass, so whatever was thought to be there has gone. `beside`: it missed a button by a hair (besideButton): it
 * may be the stick, like any first finger, but does not turn a thumb that is steering into a look around; and when
 * it has been held there for a while, thinking it has the button, the next finger gets the stick. at: when, ms.
 */
export function fingerDown(glass, id, x, y, { first = false, beside = false, at = 0 } = {}) {
  const { stick, fingers } = glass;
  if (first || fingers.some(finger => finger.id === id)) clearGlass(glass);
  if (!beside && fingers.length === 1 && fingers[0].beside && !glass.stickOff && at - fingers[0].at > GLASS.HELD_MS) {
    fingers.length = 0;
    letGo(stick);
  }
  if (stick.id === null && !glass.stickOff) {
    stick.id = id;
    stick.x0 = stick.knobX = x;
    stick.y0 = stick.knobY = y;
    stick.sx = stick.sy = 0;
  } else if (beside) return;
  if (fingers.length === 2) return;
  fingers.push({ id, x, y, beside, at });
  if (fingers.length < 2) return;
  letGo(stick);
  glass.stickOff = true;
  findMiddle(glass);
}

/** It moved. Returns { dx, dy }, how far the pair's middle went (px), when that turns the view; else null. */
export function fingerMove(glass, id, x, y) {
  const { stick, fingers, turn } = glass;
  if (id === stick.id) {
    const push = stickPush(x - stick.x0, y - stick.y0);
    stick.knobX = stick.x0 + push.knobX;
    stick.knobY = stick.y0 + push.knobY;
    stick.sx = push.sx;
    stick.sy = push.sy;
  }
  const finger = fingers.find(one => one.id === id);
  if (!finger) return null;
  finger.x = x;
  finger.y = y;
  if (fingers.length < 2) return null;
  const { midX, midY } = glass;
  findMiddle(glass);
  turn.dx = glass.midX - midX;
  turn.dy = glass.midY - midY;
  return turn;
}

/** It lifted, or the browser took it away. */
export function fingerUp(glass, id) {
  if (id === glass.stick.id) letGo(glass.stick);
  const at = glass.fingers.findIndex(finger => finger.id === id);
  if (at >= 0) glass.fingers.splice(at, 1);
  if (!glass.fingers.length) glass.stickOff = false;
}

/* ---------- the mouse's right button: looks around by itself and leaves the stick (the keys) alone ---------- */
export function mouseDown(glass, id, x, y) {
  Object.assign(glass.mouse, { id, x, y, dragging: false });
}
/** Returns { dx, dy } like fingerMove, once it has moved past the slop. */
export function mouseMove(glass, id, x, y) {
  const { mouse, turn } = glass;
  if (mouse.id === null || id !== mouse.id) return null;
  turn.dx = x - mouse.x;
  turn.dy = y - mouse.y;
  if (!mouse.dragging && Math.hypot(turn.dx, turn.dy) <= GLASS.SLOP_PX) return null;
  mouse.dragging = true;
  mouse.x = x;
  mouse.y = y;
  return turn;
}
export function mouseUp(glass, id) {
  if (id !== glass.mouse.id) return;
  glass.mouse.id = null;
  glass.mouse.dragging = false;
}
