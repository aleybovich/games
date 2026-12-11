// The nav map's gesture state machine (js/core/map-gesture-model.js): taps, moving the panel, two fingers that pan
// and zoom together (one finger per event, as a phone sends them), mouse pan and wheel, a second finger after a panel
// move, a pointercancel and lost ups, and that a two-finger gesture never moves the panel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/map-gesture-model.js');
const { defaultMapGestureConfig, createMapGesture, mapGestureDown, mapGestureMove, mapGestureUp, mapGestureReset, mapWheelZoomFactor } = globalThis;

const CFG = defaultMapGestureConfig();
const copy = o => ({ type: o.type, capture: o.capture, dx: o.dx, dy: o.dy, factor: o.factor, ax: o.ax, ay: o.ay, onButton: o.onButton });
const down = (s, id, x, y, opts = {}) =>
  copy(mapGestureDown(s, id, x, y, opts.kind || 'touch', opts.button || 0, !!opts.modifier, !!opts.onButton, opts.now || 0));
const move = (s, id, x, y) => copy(mapGestureMove(s, id, x, y));
const up = (s, id, cancelled) => copy(mapGestureUp(s, id, cancelled));
const close = (a, b, tol, label) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b}`);

test('a finger that stays within the slop is a tap; on a button the pointer is not captured', () => {
  const s = createMapGesture(CFG);
  assert.equal(down(s, 1, 100, 100).capture, true, 'the map area takes the pointer at once');
  assert.equal(move(s, 1, 104, 103).type, 'none');
  const tap = up(s, 1);
  assert.equal(tap.type, 'tap');
  assert.deepEqual([tap.ax, tap.ay, tap.onButton], [104, 103, false]);
  assert.equal(s.mode, 'idle');
  const b = down(s, 2, 50, 50, { onButton: true });
  assert.equal(b.capture, false, 'a button keeps its pointer, so its click comes through');
  const tapped = up(s, 2);
  assert.equal(tapped.type, 'tap');
  assert.equal(tapped.onButton, true);
  assert.equal(down(s, 3, 0, 0).type, 'none');
  assert.equal(up(s, 3, true).type, 'none', 'a cancelled pointer never taps');
});

test('one finger beyond the slop moves the panel, by the total distance from the press', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 100, 100, { onButton: true });
  const first = move(s, 1, 100, 100 + CFG.tapSlopTouchPx + 1);
  assert.equal(first.type, 'panel-move');
  assert.equal(first.capture, true, 'captured once it drags, even from a button');
  assert.deepEqual([first.dx, first.dy], [0, CFG.tapSlopTouchPx + 1]);
  const next = move(s, 1, 140, 60);
  assert.deepEqual([next.type, next.dx, next.dy], ['panel-move', 40, -40]);
  assert.equal(up(s, 1).type, 'panel-end');
  assert.equal(s.mode, 'idle');
});

test('the mouse slop is smaller', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 0, 0, { kind: 'mouse' });
  assert.equal(move(s, 1, CFG.tapSlopMousePx + 1, 0).type, 'panel-move');
});

test('two fingers zoom by the change of their distance, about where they went down until they pan', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 100, 100);
  const second = down(s, 2, 200, 100);
  assert.equal(second.type, 'none');
  assert.equal(second.capture, true);
  assert.equal(move(s, 2, 202, 100).type, 'none', 'within both dead zones: nothing moves');
  const z = move(s, 2, 220, 100);
  assert.equal(z.type, 'zoom');
  const k = 1 + CFG.twoZoomDeadRatio;
  close(z.factor, 1.2 / k, 1e-12, 'the ratio of the distances, less the dead zone');
  assert.deepEqual([z.ax, z.ay, z.dx, z.dy], [150, 100, 0, 0], 'a spread is no pan: about the first midpoint');
  const z2 = move(s, 1, 80, 100);
  close(z2.factor, 1.4 / 1.2, 1e-12, 'then since the last event');
  assert.deepEqual([z2.dx, z2.dy], [0, 0]);
  assert.equal(s.mode, 'two');
  assert.equal(up(s, 1).type, 'end');
  assert.equal(s.mode, 'done');
});

test('the product of the zoom factors is the ratio of the finger distances, less the dead zone', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 0, 0);
  down(s, 2, 50, 0);
  let product = 1;
  for (let x = 52; x <= 300; x += 7) {
    const o = move(s, 2, x, 0);
    if (o.type === 'zoom') product *= o.factor;
  }
  close(product, 297 / 50 / (1 + CFG.twoZoomDeadRatio), 1e-9, 'no zoom lost');
});

// A phone sends one finger's move per event: the fingers' distance wobbles at every step of a parallel slide.
function slide(s, fingers, step, steps) {
  const sum = { dx: 0, dy: 0, zoom: 1, types: new Set() };
  for (let i = 0; i < steps; i++) {
    for (const f of fingers) {
      f.x += step[0];
      f.y += step[1];
      const o = move(s, f.id, f.x, f.y);
      sum.types.add(o.type);
      sum.dx += o.dx;
      sum.dy += o.dy;
      sum.zoom *= o.factor;
    }
  }
  return sum;
}

test('two fingers sliding together pan from the first gesture, one finger per event as a phone sends them', () => {
  // side by side, sliding down: the distance barely changes
  const s = createMapGesture(CFG);
  const a = { id: 1, x: 100, y: 100 }, b = { id: 2, x: 160, y: 100 };
  down(s, a.id, a.x, a.y);
  down(s, b.id, b.x, b.y);
  assert.equal(move(s, a.id, a.x, a.y + 5).type, 'none', 'a wobble of the midpoint is no pan');
  a.y += 5;
  const sum = slide(s, [b, a], [0, 5], 12);
  assert.ok(sum.types.has('pan'));
  assert.equal(sum.dx, 0);
  assert.equal(sum.dy, (165 + 160) / 2 - 100, 'the whole move of the midpoint, the dead zone included');
  assert.equal(sum.zoom, 1, 'no zoom');

  // one behind the other along the slide: the distance swings by the step at every event, the zoom comes back
  const t = createMapGesture(CFG);
  const c = { id: 1, x: 100, y: 200 }, d = { id: 2, x: 160, y: 200 };
  down(t, c.id, c.x, c.y);
  down(t, d.id, d.x, d.y);
  const along = slide(t, [c, d], [-6, 0], 15);
  assert.ok(along.types.has('zoom'), 'each event zooms in or back (and pans once the pan has begun)');
  close(along.dx, -6 * 15, 1e-9, 'the map moved with the fingers');
  assert.equal(along.dy, 0);
  close(along.zoom, 1, 1e-12, 'every zoom of the wobble is undone by the next event');
});

test('a pinch that wobbles is no pan; a pan that also spreads zooms at the same time', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 100, 100);
  down(s, 2, 140, 100);
  // spreading from 40 to 101 px, the midpoint drifting up to 12.5 px: the pan's dead zone grew with the spread
  assert.equal(move(s, 1, 75, 100).type, 'zoom');
  const o = move(s, 2, 176, 100);
  assert.equal(o.type, 'zoom');
  assert.deepEqual([o.dx, o.dy, o.ax, o.ay], [0, 0, 120, 100], 'no pan; about the first midpoint');
  // then a finger slides on: the pan takes the whole move of the midpoint since the start, and the zoom goes on
  const p = move(s, 2, 176, 160);
  assert.equal(p.type, 'zoom', 'panning and zooming in the same event');
  assert.deepEqual([p.dx, p.dy, p.ax, p.ay], [5.5, 30, 125.5, 130], 'pan first, then zoom about the midpoint');
  const q = move(s, 1, 75, 160);
  assert.deepEqual([q.dx, q.dy], [0, 30]);
  close(p.factor * q.factor, 1, 1e-12, 'the fingers are as far apart as before the slide: the zoom is undone');
});

test('a second finger soon after a panel move undoes it, a later one keeps it; the finger left behind never moves the panel', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 100, 100, { now: 1000 });
  assert.equal(move(s, 1, 120, 100).type, 'panel-move', 'the first finger landed and moved on its own');
  const second = down(s, 2, 200, 100, { now: 1000 + CFG.secondFingerGraceMs - 1 });
  assert.equal(second.type, 'panel-cancel', 'the panel goes back');
  assert.equal(second.capture, true);
  assert.equal(move(s, 1, 120, 110).type, 'none');
  const pan = move(s, 2, 200, 110);
  assert.deepEqual([pan.type, pan.dx, pan.dy], ['pan', 0, 10], 'and the two fingers pan');
  assert.equal(up(s, 2).type, 'end');
  assert.equal(move(s, 1, 300, 300).type, 'none', 'the remaining finger does nothing');
  assert.equal(up(s, 1).type, 'none', 'and lifting it is no tap');
  assert.equal(s.mode, 'idle');

  const t = createMapGesture(CFG);
  down(t, 1, 100, 100, { now: 1000 });
  move(t, 1, 160, 100);
  assert.equal(down(t, 2, 200, 100, { now: 1000 + CFG.secondFingerGraceMs + 1 }).type, 'panel-end', 'a panel drag kept');
  assert.equal(t.mode, 'two');

  // and a new finger next to the one left behind starts a new two-finger gesture
  down(s, 1, 100, 100);
  down(s, 2, 200, 100);
  up(s, 2);
  down(s, 3, 150, 150);
  assert.equal(s.mode, 'two');
  assert.equal(move(s, 3, 150, 250).type, 'zoom');
});

test('a pointercancel mid-gesture ends it where it is; no finger left on the screen forgets every pointer', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 100, 100);
  down(s, 2, 200, 100);
  move(s, 2, 200, 140);
  assert.equal(up(s, 1, true).type, 'end', 'iOS cancelled one finger: the pan so far stays');
  assert.equal(s.mode, 'done');
  // its partner's up never came either; the screen is empty now
  assert.equal(copy(mapGestureReset(s)).type, 'none');
  assert.equal(s.mode, 'idle');
  assert.equal(s.count, 0);
  // the next touch is a fresh gesture, not a two-finger one with a stale pointer
  down(s, 5, 100, 100);
  assert.equal(move(s, 5, 100, 130).type, 'panel-move');
  assert.equal(copy(mapGestureReset(s)).type, 'panel-end', 'a panel drag is kept');
  down(s, 6, 0, 0);
  down(s, 7, 100, 0);
  move(s, 7, 100, 60);
  assert.equal(copy(mapGestureReset(s)).type, 'end');
});

test('a third finger is ignored', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 0, 0);
  down(s, 2, 100, 0);
  assert.equal(down(s, 3, 50, 50).type, 'none');
  assert.equal(move(s, 3, 90, 90).type, 'none');
  assert.equal(up(s, 3).type, 'none');
  assert.equal(s.count, 2);
});

test('a mouse drag with the right or middle button or a modifier pans the map; the left button moves the panel', () => {
  for (const opts of [{ button: 2 }, { button: 1 }, { modifier: true }]) {
    const s = createMapGesture(CFG);
    down(s, 1, 10, 10, { kind: 'mouse', ...opts });
    const first = move(s, 1, 20, 10);
    assert.deepEqual([first.type, first.dx, first.dy], ['pan', 10, 0], JSON.stringify(opts));
    const next = move(s, 1, 25, 13);
    assert.deepEqual([next.type, next.dx, next.dy], ['pan', 5, 3], 'then since the last event');
    assert.equal(up(s, 1).type, 'end');
  }
  const s = createMapGesture(CFG);
  down(s, 1, 10, 10, { kind: 'mouse' });
  assert.equal(move(s, 1, 30, 10).type, 'panel-move');
  assert.equal(down(s, 2, 0, 0, { kind: 'touch' }).type, 'none', 'no pinch mixed with a mouse');
});

test('pointers that were never down on the panel are ignored', () => {
  const s = createMapGesture(CFG);
  assert.equal(move(s, 9, 1, 1).type, 'none');
  assert.equal(up(s, 9).type, 'none');
});

test('a mouse let go off the panel before it was captured: no stuck press, no panel that follows the hover', () => {
  // pressed on a panel button (not captured, so a tap can click it), flicked off the panel and let go there:
  // the panel never hears the up
  const s = createMapGesture(CFG);
  down(s, 1, 50, 50, { kind: 'mouse', onButton: true });
  // the mouse comes back over the panel with no button held: that press is over, and the panel does not move
  const hover = copy(mapGestureMove(s, 1, 90, 90, true));
  assert.equal(hover.type, 'none');
  assert.equal(s.mode, 'idle');
  assert.equal(move(s, 1, 120, 120).type, 'none', 'later hover moves are not tracked');
  // the next press works as usual
  assert.equal(down(s, 1, 100, 100, { kind: 'mouse' }).capture, true);
  assert.equal(move(s, 1, 100, 120).type, 'panel-move');
  assert.equal(up(s, 1).type, 'panel-end');

  // the same press again without a move in between (the down comes first): it starts afresh, never ignored
  const t = createMapGesture(CFG);
  down(t, 1, 50, 50, { kind: 'mouse', onButton: true });
  const again = down(t, 1, 200, 200, { kind: 'mouse', button: 2 });
  assert.equal(again.capture, true);
  assert.equal(t.count, 1);
  const pan = move(t, 1, 200, 230);
  assert.equal(pan.type, 'pan', 'a right-button drag pans the map, as on a first press');
  assert.equal(up(t, 1).type, 'end');
  assert.equal(t.mode, 'idle');
});

test('the wheel zooms in on a scroll up, out on a scroll down; lines and pages count as pixels', () => {
  assert.ok(mapWheelZoomFactor(CFG, -100, 0) > 1);
  assert.ok(mapWheelZoomFactor(CFG, 100, 0) < 1);
  close(mapWheelZoomFactor(CFG, 100, 0) * mapWheelZoomFactor(CFG, -100, 0), 1, 1e-12, 'symmetric');
  close(mapWheelZoomFactor(CFG, 3, 1), mapWheelZoomFactor(CFG, 120, 0), 1e-12, 'three lines');
  close(mapWheelZoomFactor(CFG, 1e5, 0), mapWheelZoomFactor(CFG, CFG.wheelMaxPx, 0), 1e-12, 'capped');
});

test('the output object is reused (no allocation per event)', () => {
  const s = createMapGesture(CFG);
  const a = mapGestureDown(s, 1, 0, 0, 'touch', 0, false, false);
  const b = mapGestureMove(s, 1, 50, 0);
  assert.equal(a, b);
});
