// Looking around (model/look.js, model/glass.js): two fingers on the open view turn it and steer nothing, a thumb on
// the stick beside a thumb on a button is just that, and what flies by itself flies on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLook, dragLook, easeLookBack, stepLook, clearLook, isTurned, canEaseBack, lookedAside, raisedEye, LOOK } from '../../js/model/look.js';
import { createGlass, clearGlass, besideButton, fingerDown, fingerMove, fingerUp, isLooking, mouseDown, mouseMove, mouseUp, GLASS } from '../../js/model/glass.js';
import { flightLayout } from '../../js/model/hud-layout.js';
import { CHASE } from '../../js/model/framing.js';
import { flyThere } from '../../js/model/autopilot.js';
import { AUTOPILOT } from '../../js/model/config.js';
import { fakeMap, emptySim, airborne, run } from './sim-helpers.mjs';

const PHONE = flightLayout({ W: 402, H: 750, touch: true });
const push = glass => [glass.stick.sx, glass.stick.sy];
const middle = b => [b.x + b.w / 2, b.y + b.h / 2];
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9, `${why || ''} ${a} is ${b}`);

test('one finger is the stick at once; the second takes it away that instant, and the pair turns the view', () => {
  const glass = createGlass();
  fingerDown(glass, 1, 100, 400, { first: true });
  assert.equal(glass.stick.id, 1);
  assert.equal(fingerMove(glass, 1, 160, 400), null, 'one finger turns nothing');
  assert.equal(glass.stick.sx, 1);
  fingerDown(glass, 2, 260, 400);
  assert.equal(glass.stick.id, null);
  assert.deepEqual(push(glass), [0, 0], 'the push goes with it, however long it was held');
  assert.ok(isLooking(glass));
  assert.deepEqual({ ...fingerMove(glass, 1, 180, 410) }, { dx: 10, dy: 5 }, 'the middle of the two went half as far');
  assert.deepEqual(push(glass), [0, 0]);
});

test('a finger left behind steers nothing until it has lifted; a new partner looks on', () => {
  const glass = createGlass();
  fingerDown(glass, 1, 100, 400, { first: true });
  fingerDown(glass, 2, 200, 400);
  for (const lifted of [1, 2]) {
    fingerUp(glass, lifted);
    const other = 3 - lifted;
    assert.equal(fingerMove(glass, other, 300, 300), null);
    assert.equal(glass.stick.id, null);
    assert.deepEqual(push(glass), [0, 0]);
    fingerDown(glass, lifted, 150, 400);
    assert.ok(isLooking(glass) && glass.stick.id === null);
    assert.deepEqual({ ...fingerMove(glass, lifted, 150, 400) }, { dx: 0, dy: 0 }, 'and the view does not jump');
  }
  fingerDown(glass, 3, 50, 50);
  assert.equal(fingerMove(glass, 3, 90, 90), null, 'a third finger is nobody');
  fingerUp(glass, 1);
  fingerUp(glass, 2);
  fingerDown(glass, 4, 100, 400);
  assert.equal(glass.stick.id, 4, 'both lifted: the stick is back');
});

test('a thumb on the stick and a thumb on a button are no look, on GUN or a hair beside it', () => {
  const glass = createGlass(), [gunX, gunY] = middle(PHONE.gun);
  fingerDown(glass, 1, 120, 380, { first: true });
  fingerMove(glass, 1, 180, 380);
  // on the button the finger never comes here at all; between the buttons it lands on the view
  const x = gunX - PHONE.gun.w / 2 - 3;
  assert.ok(besideButton(PHONE, x, gunY));
  fingerDown(glass, 2, x, gunY, { beside: true });
  assert.ok(!isLooking(glass));
  assert.equal(fingerMove(glass, 2, x - 40, gunY), null);
  assert.deepEqual([glass.stick.id, glass.stick.sx], [1, 1], 'the stick keeps its thumb and its push');
  fingerUp(glass, 2);
  assert.equal(glass.stick.id, 1);
  // the other hand's thumb still makes a look
  fingerDown(glass, 3, 260, 380);
  assert.ok(isLooking(glass));
});

test('beside a button is within a few px of it; the open view is not', () => {
  for (const name of ['liftUp', 'liftDown', 'gun', 'msl', 'rkt', 'flr', 'tgt']) {
    const b = PHONE[name], [x, y] = middle(b);
    assert.ok(besideButton(PHONE, x, y), name);
    assert.ok(besideButton(PHONE, x, b.y - GLASS.BESIDE_PX + 1), name);
  }
  assert.ok(!besideButton(PHONE, PHONE.liftUp.x + PHONE.liftUp.w / 2, PHONE.liftUp.y - GLASS.BESIDE_PX - 2, ['ctx']));
  assert.ok(!besideButton(PHONE, 201, 350) && !besideButton(PHONE, 60, 420));
  assert.ok(!besideButton(flightLayout({ W: 1280, H: 720 }), 1200, 650, ['ctx']), 'no buttons there on a desktop');
  assert.ok(!besideButton(null, 10, 10));
});

test('a lift the browser never reported ends with the next first finger, or when nothing is on the glass', () => {
  const glass = createGlass();
  fingerDown(glass, 1, 100, 400, { first: true });
  fingerDown(glass, 2, 200, 400);
  fingerDown(glass, 3, 100, 400, { first: true });
  assert.equal(glass.stick.id, 3);
  assert.ok(!isLooking(glass) && !glass.stickOff);
  fingerDown(glass, 4, 200, 400);
  clearGlass(glass);
  assert.ok(!isLooking(glass) && !glass.stickOff);
  fingerUp(glass, 4);
  fingerDown(glass, 5, 100, 400);
  assert.equal(glass.stick.id, 5);
});

test('the right mouse button looks once it has moved, by all of its move, and leaves the stick alone', () => {
  const glass = createGlass();
  mouseDown(glass, 1, 100, 100);
  assert.equal(mouseMove(glass, 1, 104, 100), null);
  assert.deepEqual({ ...mouseMove(glass, 1, 110, 100) }, { dx: 10, dy: 0 });
  assert.deepEqual({ ...mouseMove(glass, 1, 111, 102) }, { dx: 1, dy: 2 });
  assert.equal(glass.stick.id, null);
  assert.ok(!glass.stickOff);
  mouseUp(glass, 1);
  assert.equal(mouseMove(glass, 1, 200, 200), null);
});

test('the autopilot flies on through a look around, and still gives way to a push', () => {
  const flat = fakeMap(), state = emptySim(flat), heli = airborne(state, flat, { agl: 200 }), glass = createGlass();
  flyThere(state, { x: heli.x, z: heli.z - 40000, name: 'far' });
  const steer = input => { [input.sx, input.sy] = push(glass); };
  fingerDown(glass, 1, 100, 400, { first: true });
  fingerMove(glass, 1, 150, 400);                      // the first of the two drags a little before the second is there
  run(state, flat, AUTOPILOT.CANCEL_S - 0.05, steer);
  fingerDown(glass, 2, 200, 400);
  for (let i = 1; i < 20; i++) {
    fingerMove(glass, 1, 100 + i * 8, 400);
    fingerMove(glass, 2, 200 + i * 8, 400);
    run(state, flat, 0.1, steer);
  }
  fingerUp(glass, 1);
  fingerMove(glass, 2, 20, 200);
  run(state, flat, 0.5, steer);
  assert.ok(heli.auto, 'nobody steered');
  fingerUp(glass, 2);
  fingerDown(glass, 3, 100, 400, { first: true });
  fingerMove(glass, 3, 150, 400);
  assert.ok(glass.stick.sx > AUTOPILOT.CANCEL_STICK);
  run(state, flat, AUTOPILOT.CANCEL_S + 0.05, steer);
  assert.equal(heli.auto, null);
});

test('outside the view goes all the way round, and from level to high above; in the seat only as far as a head turns', () => {
  const look = createLook();
  dragLook(look, 100, 0);
  near(look.yaw, 100 * LOOK.YAW_PER_PX, 'dragged right the helicopter turns right');
  // flying north the eye stands to the south; it has gone round to the west, the left of the picture (game/camera.js: chase)
  assert.ok(-Math.sin(look.yaw) * CHASE.BACK_M < 0);
  dragLook(look, 1000, 0);
  assert.ok(look.yaw > Math.PI * 2, 'all the way round');
  const rest = Math.hypot(CHASE.BACK_M, CHASE.UP_M);
  for (const [dy, elevation] of [[5000, LOOK.HIGHEST_RAD], [-9999, LOOK.LOWEST_RAD]]) {
    dragLook(look, 0, dy);
    const { back, up } = raisedEye(CHASE.BACK_M, CHASE.UP_M, look.pitch);
    near(Math.atan2(up, back), elevation);
    near(Math.hypot(back, up), rest, 'at the same distance');
  }
  const seat = createLook();
  dragLook(seat, 9999, 9999, true);
  assert.deepEqual([seat.yaw, seat.pitch], [-LOOK.SEAT_SIDE_RAD, LOOK.SEAT_UP_RAD]);
  dragLook(seat, -9999, -9999, true);
  assert.deepEqual([seat.yaw, seat.pitch], [LOOK.SEAT_SIDE_RAD, -LOOK.SEAT_DOWN_RAD]);
});

test('an eye that rests outside the limits is not pushed further out, and not moved by no look', () => {
  for (const up of [-6, 5.4, 300]) {
    const still = { ...raisedEye(26, up, 0) };
    near(still.back, 26);
    near(still.up, up);
  }
  near(raisedEye(26, -6, -0.2).up, -6);
});

test('the view stays where it was put; only the way back moves it, eased and the short way round', () => {
  const look = createLook();
  dragLook(look, 580, 30);                    // most of a whole turn to the right
  const { yaw, pitch } = look;
  for (let i = 0; i < 600; i++) stepLook(look, 1 / 60);
  assert.deepEqual([look.yaw, look.pitch], [yaw, pitch], 'no timer');
  assert.ok(canEaseBack(look) && lookedAside(look) > 0);
  easeLookBack(look);
  near(look.yaw, 5.8 - Math.PI * 2, 'the short way');
  assert.ok(!canEaseBack(look) && isTurned(look));
  let last = Math.abs(look.yaw);
  for (let t = 0; t < LOOK.BACK_S - 0.02; t += 0.01) {
    stepLook(look, 0.01);
    assert.ok(Math.abs(look.yaw) <= last);
    last = Math.abs(look.yaw);
  }
  dragLook(look, 50, 0);                       // a new drag stops it there
  const there = look.yaw;
  stepLook(look, 1);
  assert.equal(look.yaw, there);
  easeLookBack(look);
  stepLook(look, LOOK.BACK_S);
  assert.ok(!isTurned(look));
  assert.equal(lookedAside(look), 0);
  dragLook(look, 50, 50);
  clearLook(look);
  assert.ok(!isTurned(look));
});

test('a thumb held just off a button leaves the stick to the next one; two fingers landing together there still look', () => {
  const glass = createGlass();
  fingerDown(glass, 1, 300, 700, { first: true, beside: true, at: 1000 });
  fingerDown(glass, 2, 100, 400, { at: 2000 });
  assert.equal(isLooking(glass), false);
  fingerMove(glass, 2, 150, 400);
  fingerMove(glass, 1, 300, 600);
  assert.ok(glass.stick.sx > 0 && glass.stick.id === 2, 'the second one steers, from where it landed');
  clearGlass(glass);
  fingerDown(glass, 1, 300, 700, { first: true, beside: true, at: 1000 });
  fingerDown(glass, 2, 100, 400, { at: 1100 });
  assert.ok(isLooking(glass) && glass.stick.id === null);
});

test('every button of the flight screen has its margin, but not one that is not shown', () => {
  const layout = flightLayout({ W: 402, H: 750, touch: true, leftHand: false });
  for (const name of ['ctx', 'wing', 'bView', 'bMenu', 'gun', 'liftUp']) {
    const b = layout[name];
    assert.ok(besideButton(layout, b.x - 3, b.y + b.h / 2), name);
  }
  const { ctx } = layout;
  assert.equal(besideButton(layout, ctx.x + ctx.w - 20, ctx.y + 10, ['ctx']), false);
});
