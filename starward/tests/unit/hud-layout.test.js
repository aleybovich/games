// The flight screen's layout: on every screen we care about, nothing sits on top of anything else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flightLayout, layoutBoxes, boxesOverlap } from '../../js/model/hud-layout.js';

const SCREENS = [
  { name: 'iPhone 16 upright', W: 393, H: 852, touch: true },
  { name: 'iPhone 16 upright, installed (notch and home bar)', W: 393, H: 852, touch: true, safe: { t: 59, b: 34 } },
  { name: 'iPhone 16 upright inside an app frame', W: 393, H: 740, touch: true },
  { name: 'iPhone 16 on its side', W: 852, H: 393, touch: true, safe: { l: 59, r: 59, b: 21 } },
  { name: 'iPhone 16 on its side, no insets', W: 852, H: 393, touch: true },
  { name: 'small Android upright', W: 360, H: 640, touch: true },
  { name: 'iPhone SE on its side', W: 667, H: 375, touch: true },
  { name: 'tablet upright', W: 820, H: 1180, touch: true },
  { name: 'tablet on its side', W: 1180, H: 820, touch: true },
  { name: 'laptop', W: 1280, H: 720 },
  { name: 'small window', W: 1100, H: 620 },
  { name: 'desktop', W: 1920, H: 1080 },
];
const describe = box => `${box.name} [${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.w)}x${Math.round(box.h)}]`;

for (const screen of SCREENS) {
  for (const mirror of screen.touch ? [false, true] : [false]) {
    test(`${screen.name}${mirror ? ', mirrored' : ''}: every control is on the screen and none overlaps another`, () => {
      const layout = flightLayout({ ...screen, mirror, topbarW: screen.W < 380 ? 226 : screen.W < 560 ? 250 : 300 });
      const safe = { t: 0, r: 0, b: 0, l: 0, ...screen.safe };
      const boxes = layoutBoxes(layout);
      for (const box of boxes) {
        assert.ok(box.x >= safe.l - 0.5 && box.y >= safe.t - 0.5 && box.x + box.w <= screen.W - safe.r + 0.5 && box.y + box.h <= screen.H - safe.b + 0.5, `${describe(box)} is inside the ${screen.W}x${screen.H} screen`);
      }
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) assert.ok(!boxesOverlap(boxes[i], boxes[j]), `${describe(boxes[i])} overlaps ${describe(boxes[j])}`);
      }
      // the middle of the view, where the crosshair and the target are, is clear of all of it
      const cx = screen.W / 2, cy = screen.H / 2;
      for (const box of boxes) {
        if (box.name === 'scanner') continue;     // its box includes the empty room above the disc, for contacts overhead: the disc is checked below
        assert.ok(!(cx > box.x - 40 && cx < box.x + box.w + 40 && cy > box.y - 40 && cy < box.y + box.h + 40), `${describe(box)} is clear of the crosshair`);
      }
      assert.ok(Math.abs(layout.scanner.cy - cy) - layout.scanner.ry > 40, 'the scanner disc is well clear of it');
      // messages: a readable column that starts on the screen and does not run under the buttons beside it
      const { log, topbar, status } = layout;
      assert.ok(log.width >= 240 && log.left >= safe.l && log.left + log.width <= screen.W - safe.r + 0.5, `messages get ${Math.round(log.width)} px at ${Math.round(log.left)}`);
      if (log.top < topbar.y + topbar.h) assert.ok(log.left + log.width <= topbar.x && log.left >= status.x + status.w, 'messages fit between the status bars and the buttons');
      else assert.ok(log.top >= topbar.y + topbar.h, 'or go under them');
      // the buttons that come and go (cruise, dock, jump) get a place of their own, clear of the crosshair and the thumbs
      const ctx = layout.ctx;
      const thumbs = boxes.filter(box => ['fire', 'boost', 'missile', 'target', 'throttle'].includes(box.name));
      if (ctx.anchor === 'bottom') {
        const ctxBottom = screen.H - ctx.bottom;
        assert.ok(ctxBottom > cy + 30, `the context row ends at ${Math.round(ctxBottom)}, below the crosshair at ${cy}`);
        assert.ok(ctx.w >= 200, `and is ${Math.round(ctx.w)} px wide`);
        for (const box of thumbs) {
          const within = box.x < ctx.cx + ctx.w / 2 && box.x + box.w > ctx.cx - ctx.w / 2;
          assert.ok(!within || box.y >= ctxBottom - 0.5, `${describe(box)} is below the context row`);
        }
      } else {
        const block = { name: 'context block', x: screen.W - ctx.right - ctx.w, y: ctx.top, w: ctx.w, h: ctx.h };
        assert.ok(block.h >= 110, `the context block has ${Math.round(block.h)} px of height: room for three rows`);
        assert.ok(block.x > cx + 60, 'and is off to the side of the crosshair');
        for (const box of [...thumbs, ...boxes.filter(b => b.name === 'topbar' || b.name === 'scanner' || b.name === 'status')]) assert.ok(!boxesOverlap(block, box), `${describe(block)} overlaps ${describe(box)}`);
      }
      assert.ok(layout.tipY > topbar.y + topbar.h && layout.tipY < cy - 20 && layout.alertY < cy - 10);
    });
  }
}

test('upright, the scanner is at the top beside the status bars; on its side, between the thumbs', () => {
  const upright = flightLayout({ W: 393, H: 852, touch: true });
  assert.equal(upright.portrait, true);
  assert.ok(upright.scanner.cy < 852 / 3 && upright.scanner.cx - upright.scanner.rx > upright.status.x + upright.status.w);
  assert.ok(upright.scanner.rx >= 110, `the scanner is ${Math.round(upright.scanner.rx * 2)} px wide`);
  const side = flightLayout({ W: 852, H: 393, touch: true, safe: { l: 59, r: 59, b: 21 } });
  assert.equal(side.portrait, false);
  assert.equal(side.scanner.cx, 426);
  assert.ok(side.scanner.cy > 393 * 0.6 && side.scanner.rx >= 110);
  assert.ok(side.controls.stick.x < side.scanner.cx - side.scanner.rx && side.controls.boost.x > side.scanner.cx + side.scanner.rx);
});

test('the fire button is under the right thumb, or under the left one when mirrored', () => {
  const right = flightLayout({ W: 393, H: 852, touch: true });
  const left = flightLayout({ W: 393, H: 852, touch: true, mirror: true });
  assert.ok(right.controls.fire.x > 393 / 2 && right.controls.stick.x < 393 / 2);
  assert.ok(left.controls.fire.x < 393 / 2 && left.controls.stick.x > 393 / 2);
  assert.equal(left.controls.fire.x, 393 - right.controls.fire.x);
  assert.equal(left.controls.throttle.x, 393 - right.controls.throttle.x - right.controls.throttle.w);
  assert.equal(left.controls.fire.y, right.controls.fire.y);
  // thumb-sized
  for (const name of ['fire', 'boost', 'missile', 'target']) assert.ok(right.controls[name].r * 2 >= 44, `${name} is at least 44 px across`);
});

test('a desktop window keeps its instruments either side of the scanner and has no touch controls', () => {
  const layout = flightLayout({ W: 1280, H: 720 });
  assert.equal(layout.controls, null);
  assert.ok(layout.compass && layout.rack && layout.thrGauge && layout.burnGauge);
  assert.equal(layout.scanner.cx, 640);
  assert.ok(Math.abs(layout.log.left + layout.log.width / 2 - 640) < 1, 'messages are centred');
});
