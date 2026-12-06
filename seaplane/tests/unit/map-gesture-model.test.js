// The nav map's gesture state machine (js/core/map-gesture-model.js): taps, moving the panel, pinch, two-finger
// pan, mouse pan and wheel, and that a two-finger gesture never moves the panel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/map-gesture-model.js');
const { defaultMapGestureConfig, createMapGesture, mapGestureDown, mapGestureMove, mapGestureUp, mapWheelZoomFactor } = globalThis;

const CFG = defaultMapGestureConfig();
const copy = o => ({ type: o.type, capture: o.capture, dx: o.dx, dy: o.dy, factor: o.factor, ax: o.ax, ay: o.ay, onButton: o.onButton });
const down = (s, id, x, y, opts = {}) =>
  copy(mapGestureDown(s, id, x, y, opts.kind || 'touch', opts.button || 0, !!opts.modifier, !!opts.onButton));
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

test('two fingers spreading pinch-zoom about their midpoint, with the pan of the midpoint', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 100, 100);
  const second = down(s, 2, 200, 100);
  assert.equal(second.type, 'none');
  assert.equal(second.capture, true);
  assert.equal(move(s, 2, 202, 100).type, 'none', 'below both thresholds: undecided');
  const z = move(s, 2, 220, 100);
  assert.equal(z.type, 'zoom');
  close(z.factor, 120 / 100, 1e-9, 'factor since the start');
  assert.deepEqual([z.ax, z.ay, z.dx, z.dy], [160, 100, 10, 0]);
  const z2 = move(s, 1, 80, 100);
  close(z2.factor, 140 / 120, 1e-9, 'then since the last event');
  assert.deepEqual([z2.dx, z2.dy], [-10, 0]);
  assert.equal(s.mode, 'pinch');
  assert.equal(up(s, 1).type, 'end');
  assert.equal(s.mode, 'done');
});

test('the product of the zoom factors is the ratio of the finger distances', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 0, 0);
  down(s, 2, 50, 0);
  let product = 1;
  for (let x = 52; x <= 300; x += 7) {
    const o = move(s, 2, x, 0);
    if (o.type === 'zoom') product *= o.factor;
  }
  close(product, 297 / 50, 1e-9, 'no zoom lost');
});

test('two fingers moving together pan the map; spreading far enough turns it into a pinch', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 100, 100);
  down(s, 2, 200, 100);
  move(s, 1, 100, 106);
  assert.equal(move(s, 2, 200, 112).type, 'none', 'the midpoint moved 9 px: not yet');
  const p = move(s, 2, 200, 116);
  assert.equal(p.type, 'pan');
  assert.deepEqual([p.dx, p.dy], [0, 11], 'the midpoint moved 11 px since the start');
  const p2 = move(s, 1, 100, 160);
  assert.equal(p2.type, 'pan');
  assert.equal(s.mode, 'pan2');
  // spreading by 10% of the distance at the start of the pan: still a pan; by 25%: a pinch
  const dist = Math.hypot(100, 116 - 106);
  move(s, 2, 100 + dist * 1.1, 160);
  assert.equal(s.mode, 'pan2');
  const z = move(s, 2, 100 + dist * 1.25, 160);
  assert.equal(z.type, 'zoom');
  assert.equal(s.mode, 'pinch');
});

test('a second finger cancels a panel move; the finger left behind never moves the panel', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 100, 100);
  assert.equal(move(s, 1, 120, 100).type, 'panel-move');
  const second = down(s, 2, 200, 100);
  assert.equal(second.type, 'panel-cancel', 'the panel goes back');
  move(s, 2, 260, 100);
  assert.equal(up(s, 2).type, 'end');
  assert.equal(move(s, 1, 300, 300).type, 'none', 'the remaining finger does nothing');
  assert.equal(up(s, 1).type, 'none', 'and lifting it is no tap');
  assert.equal(s.mode, 'idle');
  // and a new finger next to the one left behind starts a new two-finger gesture
  down(s, 1, 100, 100);
  down(s, 2, 200, 100);
  up(s, 2);
  down(s, 3, 150, 150);
  assert.equal(s.mode, 'two');
  assert.equal(move(s, 3, 150, 250).type, 'zoom');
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
