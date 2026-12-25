// The stick under the thumb (or the mouse) as numbers: how far it has been dragged from where it landed becomes the
// push the simulation reads, and where the knob is drawn. Pure; ui/input.js feeds it, ui/hud.js draws its rim.
export const STICK = {
  REACH_PX: 60,                  // from the middle to full push
  DEADZONE: 0.1,                 // the first tenth of the way does nothing
  GENTLE: 0.35,                  // how much of the curve is cubed: small pushes make small corrections
  CROSS: 0.3,                    // the smaller of the two pushes counts only for what is over this share of the bigger
};

/** Dead in the middle, gentle near it, full at the rim. v and the result are -1..1. */
export function stickCurve(v) {
  const size = Math.abs(v);
  if (size < STICK.DEADZONE) return 0;
  const a = Math.min(1, (size - STICK.DEADZONE) / (1 - STICK.DEADZONE));
  return Math.sign(v) * (a * a * a * STICK.GENTLE + a * (1 - STICK.GENTLE));
}
/** The smaller push of the two, less what it owes to a thumb that was not dragged dead straight. */
function lessCross(value, other) {
  const size = Math.abs(value), big = Math.abs(other);
  if (size >= big) return value;
  return Math.sign(value) * Math.max(0, size - STICK.CROSS * big) / (1 - STICK.CROSS);
}

const push = { sx: 0, sy: 0, knobX: 0, knobY: 0 };
/**
 * A thumb `dx` px right and `dy` px down of where it landed -> { sx, sy, knobX, knobY }: the stick (sx right, sy
 * forward: up the screen) and where the knob stands, px from the middle. The same object every call unless `out`.
 *
 * The rim is a square: the bigger of the two pushes is full at REACH_PX whatever the other does, and beyond it
 * the thumb's direction is kept. So a drag that is not dead sideways is still the whole turn (a round rim gave 77%
 * of it 30 degrees off and 55% at 45), and the knob stops where the push stops growing. The smaller push is then
 * cut by CROSS times the bigger: a hard turn dragged up to 20 degrees off sideways changes no speed, and at 30
 * degrees less than a round rim did; pushed up, the heading stays. On the diagonal both are full.
 */
export function stickPush(dx, dy, out = push) {
  const reach = STICK.REACH_PX;
  const rim = Math.max(1, Math.abs(dx) / reach, Math.abs(dy) / reach);
  const x = dx / reach / rim, y = -dy / reach / rim;
  out.knobX = dx / rim;
  out.knobY = dy / rim;
  out.sx = stickCurve(lessCross(x, y));
  out.sy = stickCurve(lessCross(y, x));
  return out;
}
