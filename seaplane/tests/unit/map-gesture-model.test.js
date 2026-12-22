// The nav map's gesture state machine (js/core/map-gesture-model.js): taps and where they were, one finger that moves
// the panel (from the map or the title bar) or resizes it (a grip) and never pans the map, two fingers that pan and
// zoom together in any order (one finger per event, as a phone sends them; a pan with no pinch; a pinch, then a pan;
// a second finger that joins a finger already dragging; one finger lifted), a finger that lands beside the panel
// (both orders), mouse pan and wheel, a second finger after a panel move, a pointercancel and lost ups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/map-gesture-model.js');
const {
  defaultMapGestureConfig, createMapGesture, mapGestureDown, mapGestureMove, mapGestureUp, mapGestureReset, mapWheelZoomFactor,
  mapGestureTakesOutside, mapGestureAdoptsOutside,
} = globalThis;

const CFG = defaultMapGestureConfig();
const copy = o => ({ type: o.type, capture: o.capture, dx: o.dx, dy: o.dy, factor: o.factor, ax: o.ax, ay: o.ay, area: o.area, onButton: o.onButton });
const down = (s, id, x, y, opts = {}) =>
  copy(mapGestureDown(s, id, x, y, opts.kind || 'touch', opts.button || 0, !!opts.modifier, !!opts.onButton, opts.now || 0, opts.area));
const BAR = { area: 'bar' };
const GRIP = { area: 'grip' };
const move = (s, id, x, y) => copy(mapGestureMove(s, id, x, y));
const up = (s, id, cancelled) => copy(mapGestureUp(s, id, cancelled));
const close = (a, b, tol, label) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b}`);

test('a finger that stays within the slop is a tap, wherever it is; on a button the pointer is not captured', () => {
  const s = createMapGesture(CFG);
  assert.equal(down(s, 1, 100, 100).capture, true, 'the map area takes the pointer at once');
  assert.equal(move(s, 1, 104, 103).type, 'none');
  const tap = up(s, 1);
  assert.equal(tap.type, 'tap');
  assert.deepEqual([tap.ax, tap.ay, tap.area, tap.onButton], [104, 103, 'map', false], 'a tap on the map, with its place');
  assert.equal(s.mode, 'idle');
  // exactly at the slop it is still a tap; one pixel more is a drag, and no tap follows
  down(s, 1, 100, 100);
  assert.equal(move(s, 1, 100 + CFG.tapSlopTouchPx, 100).type, 'none');
  assert.equal(up(s, 1).type, 'tap', 'at the slop: a tap');
  down(s, 1, 100, 100);
  assert.equal(move(s, 1, 100 + CFG.tapSlopTouchPx + 1, 100).type, 'panel-move');
  assert.equal(move(s, 1, 100, 100).type, 'panel-move', 'back where it began: still a drag');
  assert.equal(up(s, 1).type, 'panel-end', 'a drag never ends in a tap');
  // the title bar and a grip tap too, each with its area
  for (const [opts, area] of [[BAR, 'bar'], [GRIP, 'grip']]) {
    down(s, 1, 10, 10, opts);
    assert.equal(up(s, 1).area, area);
  }
  const b = down(s, 2, 50, 50, { onButton: true });
  assert.equal(b.capture, false, 'a button keeps its pointer, so its click comes through');
  const tapped = up(s, 2);
  assert.equal(tapped.type, 'tap');
  assert.equal(tapped.onButton, true);
  assert.equal(down(s, 3, 0, 0).type, 'none');
  assert.equal(up(s, 3, true).type, 'none', 'a cancelled pointer never taps');
});

test('one finger moves the panel from the map and from the title bar, and resizes it by a grip: the total distance from the press', () => {
  for (const [opts, name] of [[{}, 'panel'], [BAR, 'panel'], [GRIP, 'resize']]) {
    const s = createMapGesture(CFG);
    down(s, 1, 100, 100, { ...opts, onButton: opts === BAR });
    const first = move(s, 1, 100, 100 + CFG.tapSlopTouchPx + 1);
    assert.equal(first.type, name + '-move', 'one finger never pans the map');
    assert.equal(first.capture, true, 'captured once it drags, even from a button');
    assert.deepEqual([first.dx, first.dy], [0, CFG.tapSlopTouchPx + 1], 'nothing of the move is lost to the slop');
    const next = move(s, 1, 140, 60);
    assert.deepEqual([next.type, next.dx, next.dy], [name + '-move', 40, -40]);
    assert.equal(s.mode, name);
    assert.equal(up(s, 1).type, name + '-end');
    assert.equal(s.mode, 'idle');
  }
});

test('the mouse slop is smaller; the left button moves the panel from the map and the bar and resizes it by a grip', () => {
  for (const [opts, type] of [[{}, 'panel-move'], [BAR, 'panel-move'], [GRIP, 'resize-move']]) {
    const s = createMapGesture(CFG);
    down(s, 1, 0, 0, { kind: 'mouse', ...opts });
    assert.equal(move(s, 1, CFG.tapSlopMousePx, 0).type, 'none');
    assert.equal(move(s, 1, CFG.tapSlopMousePx + 1, 0).type, type);
  }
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
  assert.equal(s.mode, 'done', 'the finger left waits');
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

test('two fingers moved together with no pinch pan at once: the first event past the dead zone carries the whole move', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 100, 100);
  down(s, 2, 170, 100);
  let dx = 0, dy = 0;
  const types = [];
  for (let i = 1; i <= 6; i++) {
    for (const [id, x] of [[1, 100], [2, 170]]) {
      const o = move(s, id, x, 100 + 4 * i);
      types.push(o.type);
      dx += o.dx;
      dy += o.dy;
      assert.equal(o.factor, 1, 'never a zoom: the fingers stay as far apart');
    }
  }
  assert.ok(!types.includes('zoom'));
  assert.equal(types.indexOf('pan'), 4, 'panning from the fifth event: the midpoint is 10 px down, past the 8 px dead zone');
  assert.deepEqual([dx, dy], [0, 24], 'the map moved exactly as far as the fingers, the dead zone included');
});

test('a pinch, then a pan, then a pinch again, all in one gesture', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 100, 100);
  down(s, 2, 140, 100);
  // pinch out about the midpoint (120, 100): both fingers move apart
  const z1 = move(s, 1, 80, 100), z2 = move(s, 2, 160, 100);
  assert.deepEqual([z1.type, z2.type], ['zoom', 'zoom']);
  close(z1.factor * z2.factor, 2 / (1 + CFG.twoZoomDeadRatio), 1e-12, 'twice as far apart');
  assert.deepEqual([z2.dx, z2.dy], [0, 0], 'a pinch about the middle is no pan');
  // then both slide down by 50: a pan, with the zoom kept
  const p1 = move(s, 1, 80, 150), p2 = move(s, 2, 160, 150);
  assert.equal(p1.dy + p2.dy, 50, 'the midpoint moved 50 px down');
  close(p1.factor * p2.factor, 1, 1e-12, 'the slide undid its own wobble: no zoom left over');
  // and they close again while still down
  const z3 = move(s, 1, 100, 150), z4 = move(s, 2, 140, 150);
  close(z3.factor * z4.factor, (1 + CFG.twoZoomDeadRatio) / 2, 1e-12, 'back to the first distance');
  assert.deepEqual([z4.ax, z4.ay], [120, 150], 'about the point between the fingers, where they are now');
});

test('a second finger that joins a finger already dragging the panel pans at once: no dead zone, no jump', () => {
  const s = createMapGesture(CFG);
  down(s, 1, 100, 100, { now: 1000 });
  assert.equal(move(s, 1, 100, 140).type, 'panel-move', 'the first finger began to move the panel');
  const second = down(s, 2, 180, 140, { now: 1100 });
  assert.deepEqual([second.type, second.capture, second.dx, second.dy], ['panel-cancel', true, 0, 0], 'the panel goes back; landing a finger pans nothing');
  assert.equal(s.mode, 'two');
  const pan = move(s, 1, 100, 142);
  assert.deepEqual([pan.type, pan.dx, pan.dy], ['pan', 0, 1], 'the pan begins at once: the midpoint moved 1 px');
  const zoom = move(s, 2, 260, 142);
  assert.equal(zoom.type, 'zoom');
  close(zoom.factor, 2 / (1 + CFG.twoZoomDeadRatio), 1e-9, 'and the pinch zooms');
  assert.deepEqual([zoom.dx, zoom.dy], [40, 1], 'panning by the midpoint in the same event');
});

test('one of two fingers lifted: nothing jumps, the one left does nothing and never taps; a new second finger starts afresh', () => {
  for (const lifted of [1, 2]) {
    const s = createMapGesture(CFG);
    down(s, 1, 100, 100);
    down(s, 2, 200, 100);
    move(s, 1, 100, 160);
    move(s, 2, 200, 160);
    const lift = up(s, lifted);
    assert.deepEqual([lift.type, lift.dx, lift.dy, lift.factor], ['end', 0, 0, 1], 'lifting moves nothing');
    assert.equal(s.mode, 'done');
    const left = lifted === 1 ? 2 : 1, x = lifted === 1 ? 200 : 100;
    const on = move(s, left, x + 50, 240);
    assert.deepEqual([on.type, on.dx, on.dy], ['none', 0, 0], 'the finger left neither pans the map nor moves the panel');
    assert.equal(up(s, left).type, 'none', 'no tap, no second end');
    assert.equal(s.mode, 'idle');
  }
  // two fingers put down and lifted without a move: nothing, and no tap
  const t = createMapGesture(CFG);
  down(t, 1, 100, 100);
  down(t, 2, 200, 100);
  assert.equal(up(t, 2).type, 'end');
  assert.equal(up(t, 1).type, 'none');
  // a new finger next to the one left starts a new two-finger gesture, measured from where they are now
  down(t, 1, 100, 100);
  down(t, 2, 200, 100);
  up(t, 2);
  move(t, 1, 120, 130);
  const again = down(t, 3, 150, 150);
  assert.deepEqual([again.type, again.capture], ['none', true]);
  assert.equal(t.mode, 'two');
  const still = move(t, 3, 150, 151);
  assert.deepEqual([still.type, still.dx, still.dy], ['none', 0, 0], 'no jump from the gesture before');
  assert.equal(move(t, 3, 150, 250).type, 'zoom');
});

test('a second finger soon after a panel move or a resize undoes it, a later one keeps it; then the two pan and zoom', () => {
  for (const [opts, name] of [[{}, 'panel'], [BAR, 'panel'], [GRIP, 'resize']]) {
    const s = createMapGesture(CFG);
    down(s, 1, 100, 100, { ...opts, now: 1000 });
    assert.equal(move(s, 1, 120, 100).type, name + '-move', 'the first finger landed and moved on its own');
    const second = down(s, 2, 200, 100, { now: 1000 + CFG.secondFingerGraceMs - 1 });
    assert.equal(second.type, name + '-cancel', 'the panel goes back');
    assert.equal(second.capture, true);
    const pan = move(s, 2, 200, 110);
    assert.deepEqual([pan.type, pan.dx, pan.dy], ['pan', 0, 5], 'and the two fingers pan, by their midpoint');
    assert.equal(up(s, 2).type, 'end');
    assert.equal(move(s, 1, 120, 130).type, 'none', 'the finger left never moves or resizes the panel');
    assert.equal(up(s, 1).type, 'none', 'and lifting it is no tap');
    assert.equal(s.mode, 'idle');

    const t = createMapGesture(CFG);
    down(t, 1, 100, 100, { ...opts, now: 1000 });
    move(t, 1, 160, 100);
    assert.equal(down(t, 2, 200, 100, { now: 1000 + CFG.secondFingerGraceMs + 1 }).type, name + '-end', 'kept where it is');
    assert.equal(t.mode, 'two');
  }
  // a finger resting on a grip or the bar (not moved yet) and a second one on the map: a two-finger gesture
  const s = createMapGesture(CFG);
  down(s, 1, 10, 200, GRIP);
  assert.equal(down(s, 2, 90, 150).type, 'none');
  assert.equal(s.mode, 'two');
});

test('a finger that lands beside the panel while one rests on the map is the gesture\'s second finger', () => {
  const takes = (s, x, y, now, kind = 'touch') => mapGestureTakesOutside(s, x, y, kind, now);
  const s = createMapGesture(CFG);
  assert.equal(takes(s, 150, 100, 0), false, 'no finger on the map: the flight controls\' finger');
  down(s, 1, 250, 200, { now: 1000 });
  // two fingertips side by side: 95 to 190 px apart (15 to 30 mm on a phone 390 px wide)
  for (const apart of [95, 140, 190]) assert.equal(takes(s, 250 - apart, 200, 1100), true, `${apart} px beside it`);
  assert.equal(takes(s, 250, 200 + CFG.outsideReachPx, 1100), true, 'at the reach');
  assert.equal(takes(s, 250, 200 + CFG.outsideReachPx + 1, 1100), false, 'farther away: another hand, the flight controls\'');
  assert.equal(takes(s, 150, 200, 1000 + CFG.outsidePressMs), true, 'a finger resting on the map and one put beside it later');
  assert.equal(takes(s, 150, 200, 1000 + CFG.outsidePressMs + 1), false, 'long after: the stick\'s');
  assert.equal(takes(s, 150, 200, 1100, 'mouse'), false, 'only fingers');
  // the first finger began to move the panel: only as long as that move is still undone by a second finger
  move(s, 1, 250, 230);
  assert.equal(s.mode, 'panel');
  assert.equal(takes(s, 150, 230, 1000 + CFG.secondFingerGraceMs), true);
  assert.equal(down(s, 2, 150, 230, { now: 1000 + CFG.secondFingerGraceMs }).type, 'panel-cancel', 'taken: the panel goes back, the two pan the map');
  assert.equal(takes(s, 150, 230, 1100), false, 'two fingers are down already');
  const late = createMapGesture(CFG);
  down(late, 1, 250, 200, { now: 1000 });
  move(late, 1, 250, 260);
  assert.equal(takes(late, 150, 260, 1000 + CFG.secondFingerGraceMs + 1), false, 'the pilot is moving the panel: a finger beside it is the stick\'s');
  // the reach is measured from where the first finger is now
  assert.equal(takes(late, 250, 260 + CFG.outsideReachPx, 1100), true);
  // not from the title bar, a grip, a button, or a finger left behind by a two-finger gesture
  for (const opts of [BAR, GRIP, { onButton: true }]) {
    const t = createMapGesture(CFG);
    down(t, 1, 250, 200, { ...opts, now: 1000 });
    assert.equal(takes(t, 150, 200, 1100), false, JSON.stringify(opts));
  }
  const done = createMapGesture(CFG);
  down(done, 1, 250, 200, { now: 1000 });
  down(done, 2, 300, 200, { now: 1010 });
  up(done, 2);
  assert.equal(takes(done, 150, 200, 1100), false);
});

test('the other order: a finger that landed beside the panel a moment before the one on the map is taken over', () => {
  const adopts = (s, age, moved, dist, kind = 'touch', area = 'map', onButton = false) => mapGestureAdoptsOutside(s, kind, area, onButton, age, moved, dist);
  const s = createMapGesture(CFG);
  assert.equal(adopts(s, 80, 0, 140), true, 'landed together, side by side');
  assert.equal(adopts(s, CFG.outsideFirstMs, CFG.outsideStillPx, CFG.outsideReachPx), true, 'at every limit');
  assert.equal(adopts(s, CFG.outsideFirstMs + 1, 0, 140), false, 'a finger that has the stick for longer keeps it');
  assert.equal(adopts(s, 80, CFG.outsideStillPx + 1, 140), false, 'a finger that is steering or turning the view keeps it');
  assert.equal(adopts(s, 80, 0, CFG.outsideReachPx + 1), false, 'far from the map: the flight controls\'');
  assert.equal(adopts(s, -5, 0, 140), false);
  assert.equal(adopts(s, 80, 0, 140, 'mouse'), false);
  assert.equal(adopts(s, 80, 0, 140, 'touch', 'bar'), false, 'only for a finger on the map itself');
  assert.equal(adopts(s, 80, 0, 140, 'touch', 'grip'), false);
  assert.equal(adopts(s, 80, 0, 140, 'touch', 'map', true), false, 'not for a press of a button');
  assert.ok(CFG.outsideStillPx <= CFG.tapSlopTouchPx && CFG.outsideFirstMs <= CFG.secondFingerGraceMs, 'no wider than the rules for fingers on the panel');
  // taken over: the older finger first, then the one on the map: a two-finger gesture, no panel move, no tap
  assert.equal(down(s, 7, 110, 200, { now: 920 }).capture, true);
  assert.equal(down(s, 8, 250, 200, { now: 1000 }).type, 'none');
  assert.equal(s.mode, 'two');
  assert.equal(adopts(s, 80, 0, 140), false, 'a gesture is under way: nothing more is taken over');
  const first = move(s, 7, 110, 230);
  const pan = move(s, 8, 250, 230);
  assert.deepEqual([first.type, pan.type, first.dy + pan.dy], ['pan', 'pan', 30], 'the two pan the map, by the whole move');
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
  down(s, 5, 100, 100, BAR);
  assert.equal(move(s, 5, 100, 130).type, 'panel-move');
  assert.equal(copy(mapGestureReset(s)).type, 'panel-end', 'a panel drag is kept');
  down(s, 5, 100, 100, GRIP);
  move(s, 5, 100, 130);
  assert.equal(copy(mapGestureReset(s)).type, 'resize-end', 'and so is a resize');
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

test('a mouse drag with the right or middle button or a modifier pans the map from anywhere on the panel', () => {
  for (const opts of [{ button: 2 }, { button: 1 }, { modifier: true }, { button: 2, area: 'bar' }, { modifier: true, area: 'grip' }]) {
    const s = createMapGesture(CFG);
    down(s, 1, 10, 10, { kind: 'mouse', ...opts });
    const first = move(s, 1, 20, 10);
    assert.deepEqual([first.type, first.dx, first.dy], ['pan', 10, 0], JSON.stringify(opts));
    const next = move(s, 1, 25, 13);
    assert.deepEqual([next.type, next.dx, next.dy], ['pan', 5, 3], 'then since the last event');
    assert.equal(up(s, 1).type, 'end');
  }
  const s = createMapGesture(CFG);
  down(s, 1, 10, 10, { kind: 'mouse', area: 'bar' });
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
  assert.equal(down(s, 1, 100, 100, { kind: 'mouse', area: 'bar' }).capture, true);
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
