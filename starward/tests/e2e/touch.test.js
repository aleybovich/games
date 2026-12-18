// A phone: the touch controls are there and they fly the ship.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
after(async () => { if (game) await game.close(); });

const visible = selector => game.eval(sel => {
  const node = document.querySelector(sel);
  if (!node) return false;
  const box = node.getBoundingClientRect();
  return box.width > 0 && box.height > 0 && getComputedStyle(node).visibility !== 'hidden' && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1 && box.left >= -1 && box.top >= -1;
}, selector);

test('on a phone the stick, throttle and fire buttons are on screen in flight', async () => {
  game = await launchGame({ size: 'phone', touch: true });
  await game.newCareer();
  await game.launch();
  await game.advance(1);
  await game.screenshot();
  for (const id of ['#stickZone', '#throttle', '#btnFire', '#btnMsl', '#btnTgt', '#btnBoost', '#bMap', '#bMenu']) assert.ok(await visible(id), `${id} is on screen`);
  game.assertNoErrors();
});

test('touching Fire shoots, and dragging the stick turns the ship', async () => {
  const centre = async selector => game.eval(sel => { const b = document.querySelector(sel).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, selector);
  // real touches, sent through the browser, so the page sees the pointer events a finger makes
  const cdp = await game.page.context().newCDPSession(game.page);
  const touch = (type, id, point) => cdp.send('Input.dispatchTouchEvent', {
    type: type === 'touchstart' ? 'touchStart' : type === 'touchmove' ? 'touchMove' : 'touchEnd',
    touchPoints: type === 'touchend' ? [] : [{ x: point.x, y: point.y, id }],
  });

  const fire = await centre('#btnFire');
  await touch('touchstart', 1, fire);
  await game.advance(0.6);
  assert.ok((await game.snapshot()).bolts > 0, 'bolts are flying');
  await touch('touchend', 1, fire);

  const facing = () => game.eval(() => new THREE.Vector3(0, 0, -1).applyQuaternion(Starward.game.player.obj.quaternion).toArray());
  const before = await facing();
  const stick = await centre('#stickZone');
  await touch('touchstart', 2, stick);
  await touch('touchmove', 2, { x: stick.x + 60, y: stick.y });
  await game.advance(1);
  await touch('touchend', 2, { x: stick.x + 60, y: stick.y });
  const after = await facing();
  const turned = Math.acos(Math.min(1, before[0] * after[0] + before[1] * after[1] + before[2] * after[2]));
  assert.ok(turned > 0.2, `the ship turned ${turned.toFixed(2)} rad`);
  game.assertNoErrors();
});
