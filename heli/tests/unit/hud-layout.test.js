// The flight screen's layout: on every screen we care about, nothing sits on top of anything else, everything is
// inside the safe area, and the middle of the view stays empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flightLayout, layoutBoxes, boxesOverlap } from '../../js/model/hud-layout.js';

const SCREENS = [
  { name: 'phone on its side (844x390)', W: 844, H: 390, touch: true },
  { name: 'phone on its side with a notch and a home bar', W: 844, H: 390, touch: true, safe: { left: 47, right: 47, bottom: 21 } },
  { name: 'small phone on its side (667x375)', W: 667, H: 375, touch: true },
  { name: 'big phone on its side (932x430) with insets', W: 932, H: 430, touch: true, safe: { left: 47, right: 47, bottom: 21 } },
  { name: 'small Android on its side (640x360)', W: 640, H: 360, touch: true },
  { name: 'phone upright (390x844)', W: 390, H: 844, touch: true },
  { name: 'phone upright, installed (notch and home bar)', W: 390, H: 844, touch: true, safe: { top: 47, bottom: 34 } },
  { name: 'phone upright inside an app frame (393x740)', W: 393, H: 740, touch: true },
  { name: 'small Android upright (360x640)', W: 360, H: 640, touch: true },
  { name: 'tablet on its side (1024x768)', W: 1024, H: 768, touch: true },
  { name: 'tablet upright (768x1024)', W: 768, H: 1024, touch: true },
  { name: 'big tablet on its side (1180x820)', W: 1180, H: 820, touch: true },
  { name: 'laptop (1366x768)', W: 1366, H: 768 },
  { name: 'desktop (1920x1080)', W: 1920, H: 1080 },
  { name: 'small window (1100x620)', W: 1100, H: 620 },
  { name: 'narrow window (800x600)', W: 800, H: 600 },
  { name: 'tall window (600x900)', W: 600, H: 900 },
];
const CENTRE_CLEAR = 40;
const THUMBS = ['liftUp', 'liftDown', 'gun', 'msl', 'rkt', 'flr', 'tgt'];
const describe = box => `${box.name} [${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.w)}x${Math.round(box.h)}]`;
const named = (boxes, name) => boxes.find(box => box.name === name);

for (const screen of SCREENS) {
  for (const leftHand of screen.touch ? [false, true] : [false]) {
    test(`${screen.name}${leftHand ? ', left-handed' : ''}: everything is on the screen and nothing overlaps`, () => {
      const layout = flightLayout({ ...screen, leftHand });
      const safe = { top: 0, right: 0, bottom: 0, left: 0, ...screen.safe };
      const boxes = layoutBoxes(layout);
      for (const box of boxes) {
        const inside = box.x >= safe.left - 0.5 && box.y >= safe.top - 0.5
          && box.x + box.w <= screen.W - safe.right + 0.5 && box.y + box.h <= screen.H - safe.bottom + 0.5;
        assert.ok(inside, `${describe(box)} is inside the safe area of ${screen.W}x${screen.H}`);
        assert.ok(box.w > 0 && box.h > 0, `${describe(box)} has a size`);
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          assert.ok(!boxesOverlap(boxes[i], boxes[j]), `${describe(boxes[i])} overlaps ${describe(boxes[j])}`);
        }
      }
      // the middle of the view, where the helicopter and its target are, is clear of all of it
      const cx = screen.W / 2, cy = screen.H / 2;
      for (const box of boxes) {
        if (box.round) {
          const gap = Math.hypot(box.x + box.w / 2 - cx, box.y + box.h / 2 - cy) - box.w / 2;
          assert.ok(gap >= CENTRE_CLEAR, `${describe(box)} is ${Math.round(gap)} px from the middle`);
        } else {
          const near = cx > box.x - CENTRE_CLEAR && cx < box.x + box.w + CENTRE_CLEAR && cy > box.y - CENTRE_CLEAR && cy < box.y + box.h + CENTRE_CLEAR;
          assert.ok(!near, `${describe(box)} is clear of the middle`);
        }
      }
      // every instrument is there, and big enough to read
      for (const name of ['heading', 'warn', 'objective', 'log', 'status', 'bMap', 'bView', 'bMenu', 'speed', 'alt', 'target', 'weapons', 'scope', 'ctx']) {
        assert.ok(named(boxes, name), `${name} has a place`);
      }
      assert.ok(layout.scope.w >= 150 && layout.scope.w <= 220 && layout.scope.w === layout.scope.h, `the scope is ${layout.scope.w} px`);
      assert.ok(layout.heading.w >= 180, `the heading tape is ${layout.heading.w} px wide`);
      assert.ok(Math.abs(layout.heading.x + layout.heading.w / 2 - cx) < 1, 'and centred');
      assert.ok(Math.abs(layout.warn.x + layout.warn.w / 2 - cx) < 1 && layout.warn.y >= layout.heading.y + layout.heading.h, 'the warnings are under it');
      assert.ok(layout.log.w >= 230 && layout.log.h >= 56, `messages get ${Math.round(layout.log.w)}x${Math.round(layout.log.h)}`);
      assert.ok(layout.weapons.w >= 170 && layout.target.w >= 170, `weapons ${Math.round(layout.weapons.w)}, target ${Math.round(layout.target.w)} px wide`);
      assert.ok(layout.status.w >= 140, `status is ${Math.round(layout.status.w)} px wide`);
      assert.ok(layout.speed.x + layout.speed.w <= cx - 60 && layout.alt.x >= cx + 60, 'speed left and height right of the middle');
      assert.ok(layout.ringR >= 50, 'the arrows to things out of view have a circle to run on');
      assert.ok(layout.ctx.w >= 140 && layout.ctx.h >= 36, 'the context button is big enough to press');
      // thumbs
      if (!screen.touch) {
        for (const name of [...THUMBS, 'rest']) assert.equal(layout[name], null, `${name} is not on a desktop`);
        return;
      }
      for (const name of THUMBS) assert.ok(layout[name].w >= 44 && layout[name].h >= 44, `${name} is thumb-sized`);
      assert.ok(layout.liftUp.h >= 52 && layout.liftDown.h >= 52 && layout.liftUp.w >= 60, 'the lift buttons are tall');
      assert.ok(layout.liftUp.y + layout.liftUp.h <= layout.liftDown.y && layout.liftUp.x === layout.liftDown.x, 'up over down');
      for (const name of ['msl', 'rkt', 'flr', 'tgt']) assert.ok(layout.gun.w > layout[name].w, `GUN is bigger than ${name}`);
      // one thumb for lift, the other for weapons, both near the bottom corners
      const liftSide = layout.liftUp.x + layout.liftUp.w / 2 < cx ? 'left' : 'right';
      const gunSide = layout.gun.x + layout.gun.w / 2 < cx ? 'left' : 'right';
      assert.equal(liftSide, leftHand ? 'right' : 'left');
      assert.equal(gunSide, leftHand ? 'left' : 'right');
      const floor = screen.H - safe.bottom;
      assert.ok(floor - (layout.gun.y + layout.gun.h) <= 20 && floor - (layout.liftDown.y + layout.liftDown.h) <= 20, 'both stand on the bottom edge');
      // the weapon buttons are on an arc within reach of GUN
      const gx = layout.gun.x + layout.gun.w / 2, gy = layout.gun.y + layout.gun.h / 2;
      for (const name of ['msl', 'rkt', 'flr', 'tgt']) {
        const reach = Math.hypot(layout[name].x + layout[name].w / 2 - gx, layout[name].y + layout[name].h / 2 - gy);
        assert.ok(reach < 110 * layout.scale, `${name} is ${Math.round(reach)} px from GUN`);
      }
      // the resting thumb has its patch beside the lift pair
      assert.ok(layout.rest.w >= 72, `the resting thumb gets ${Math.round(layout.rest.w)} px`);
    });
  }
}

test('left-handed is the mirror image of right-handed for everything a thumb presses', () => {
  const right = flightLayout({ W: 844, H: 390, touch: true });
  const left = flightLayout({ W: 844, H: 390, touch: true, leftHand: true });
  for (const name of [...THUMBS, 'rest', 'ctx']) {
    assert.ok(Math.abs(left[name].x - (844 - right[name].x - right[name].w)) < 1e-9, `${name} is mirrored`);
    assert.equal(left[name].y, right[name].y);
  }
  for (const name of ['bMap', 'bView', 'bMenu', 'heading', 'status']) assert.deepEqual(left[name], right[name], `${name} stays put`);
  assert.equal(flightLayout({ W: 1366, H: 768, leftHand: true }).leftHand, false, 'a desktop has no hands to swap');
});

test('the three shapes', () => {
  assert.equal(flightLayout({ W: 1366, H: 768 }).shape, 'desktop');
  assert.equal(flightLayout({ W: 844, H: 390, touch: true }).shape, 'side');
  assert.equal(flightLayout({ W: 390, H: 844, touch: true }).shape, 'upright');
  // on its side the scope is top-left with the lift pair under it; upright it sits above the weapon buttons
  const side = flightLayout({ W: 844, H: 390, touch: true });
  assert.ok(side.scope.y < 20 && side.scope.x < 30 && side.liftUp.y > side.scope.y + side.scope.h);
  const upright = flightLayout({ W: 390, H: 844, touch: true });
  assert.ok(upright.scope.y + upright.scope.h <= upright.flr.y && upright.scope.x > 195);
  // a desktop keeps the scope bottom-left and the weapons panel bottom-right
  const desk = flightLayout({ W: 1366, H: 768 });
  assert.ok(desk.scope.x < 30 && desk.scope.y + desk.scope.h > 740 && desk.weapons.x > 1000);
});

test('boxesOverlap knows a circle from its box', () => {
  const round = { x: 0, y: 0, w: 100, h: 100, round: true };
  assert.equal(boxesOverlap(round, { x: 90, y: 90, w: 20, h: 20 }), false, 'a box in the corner of the circle\'s box misses the circle');
  assert.equal(boxesOverlap(round, { x: 60, y: 60, w: 20, h: 20 }), true);
  assert.equal(boxesOverlap(round, { x: 95, y: 95, w: 100, h: 100, round: true }), false);
  assert.equal(boxesOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }), false, 'touching is not overlapping');
});
