// Flying with the mouse. Captured (the normal case): the mouse moves a crosshair that stays on its spot in space
// while the ship turns to it. Free pointer (where capture is refused): the pointer is the crosshair. Either way
// the guns shoot at the crosshair.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
const SIZE = { width: 1280, height: 720 };
before(async () => { game = await launchGame({ size: SIZE }); });
after(async () => { if (game) await game.close(); });

/** Open space, nobody about, the ship still and level, the crosshair on the nose. */
const arena = () => game.eval(() => {
  const { game, npc } = Starward;
  const p = game.player;
  Object.assign(game.S, { hull: 100, shield: 100, laser: 'pulse' });
  game.mode = 'flight'; game.paused = false; game.cruise = false; game.autopilot = false; game.hyper = null;
  for (const ship of game.npcs.slice()) npc.removeShip(ship);
  for (const bolt of game.bolts.splice(0)) bolt.m.parent && bolt.m.parent.remove(bolt.m);
  game.spawnTimer = 1e9;
  p.obj.position.copy(game.world.station.pos).addScaledVector(game.world.station.axis, 30000).add(new THREE.Vector3(0, 9000, 0));
  p.obj.quaternion.set(0, 0, 0, 1); p.rot.set(0, 0, 0); p.speed = 0; p.throttle = 0; p.grace = 999; p.heat = 0; p.over = false; p.target = null; p.cd = 0;
  Starward.setView('cockpit');
  game.input.fire = false; game.input.mouseFire = false; game.input.dx = game.input.dy = 0;
  Starward.renderOnce();
});
/** Moves the captured mouse by so many pixels (the test browser's own captured-mouse events are not to be trusted). */
const push = (dx, dy) => game.eval(([dx, dy]) => { Starward.game.input.dx += dx; Starward.game.input.dy += dy; }, [dx, dy]);
/** Which way the nose points, as [x, y, z] (it starts at [0, 0, -1]). */
const nose = () => game.eval(() => new THREE.Vector3(0, 0, -1).applyQuaternion(Starward.game.player.obj.quaternion).toArray());
/** Where the crosshair is drawn, in pixels from the middle of the view (right and down positive), and where the guns point. */
const crosshair = () => game.eval(() => {
  const { game, gfx, weapons } = Starward;
  Starward.renderOnce();
  const dir = weapons.playerAim(new THREE.Vector3());
  const v = game.player.obj.position.clone().addScaledVector(dir, game.player.aimReach).project(gfx.camera);
  return { x: v.x * innerWidth / 2, y: -v.y * innerHeight / 2, dir: dir.toArray() };
});
const angle = (a, b) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));

test('launching captures the mouse', async () => {
  await game.newCareer();
  await game.launch();
  await game.page.waitForFunction(() => Starward.game.input.locked);
  assert.equal(await game.eval(() => document.pointerLockElement === document.getElementById('gl')), true);
});

test('captured: the crosshair moves exactly as far as the mouse does, at once', async () => {
  await arena();
  await push(120, -60);
  await game.advance(1 / 30, 1 / 30);
  const at = await crosshair();
  // one step of the ship's turn has already carried it a pixel or two back toward the middle
  assert.ok(Math.abs(at.x - 120) < 6 && Math.abs(at.y + 60) < 6, `crosshair at ${at.x.toFixed(1)}, ${at.y.toFixed(1)}`);
});

test('captured: the crosshair holds its spot in space while the nose swings onto it, then everything is at rest', async () => {
  await arena();
  await push(150, -80);
  await game.advance(1 / 30, 1 / 30);
  const start = await crosshair();
  await game.advance(0.3);
  const during = await crosshair();
  assert.ok(angle(start.dir, during.dir) < 0.004, 'the crosshair has not moved in space');
  assert.ok(Math.hypot(during.x, during.y) < Math.hypot(start.x, start.y) * 0.75, 'and the view is turning to centre it');
  await game.advance(2);
  const end = await crosshair();
  assert.ok(angle(start.dir, end.dir) < 0.012, `still on its spot (${angle(start.dir, end.dir)} rad off)`);
  assert.ok(Math.hypot(end.x, end.y) < 12, `the nose has arrived: crosshair ${end.x.toFixed(1)}, ${end.y.toFixed(1)} px from the middle`);
  const settled = await nose();
  await game.advance(0.5);
  const later = await nose();
  assert.ok(angle(settled, later) < 0.003, 'and the ship holds its heading with the mouse still');
});

test('captured: the nose arrives without swinging past', async () => {
  await arena();
  await push(200, 0);
  let furthest = 0;
  for (let i = 0; i < 40; i++) {
    await game.advance(0.05);
    furthest = Math.min(furthest, (await crosshair()).x);
  }
  assert.ok(furthest > -8, `the crosshair crossed the middle by ${-furthest.toFixed(1)} px at most`);
});

test('captured: pushing on against the edge of the guns\' reach keeps the ship turning', async () => {
  await arena();
  for (let i = 0; i < 20; i++) { await push(400, 0); await game.advance(0.05); }
  const heading = await nose();
  assert.ok(heading[0] > 0.7, `the ship has swung well round to the right: ${heading}`);
  const off = await game.eval(() => {
    const { game, weapons } = Starward;
    return [weapons.playerAim(new THREE.Vector3()).angleTo(new THREE.Vector3(0, 0, -1).applyQuaternion(game.player.obj.quaternion)), weapons.GIMBAL];
  });
  assert.ok(off[0] <= off[1] + 1e-6 && off[0] > off[1] * 0.8, `the crosshair sits at the limit: ${off[0]} of ${off[1]} rad`);
});

test('captured: the guns shoot at the crosshair, not along the nose', async () => {
  await arena();
  await push(140, -90);
  await game.advance(1 / 30, 1 / 30);
  const off = await game.eval(() => {
    const { game, weapons } = Starward;
    const aim = weapons.playerAim(new THREE.Vector3());
    weapons.playerFire();
    const bolt = game.bolts[game.bolts.length - 1];
    return { fromAim: bolt.dir.angleTo(aim), fromNose: bolt.dir.angleTo(new THREE.Vector3(0, 0, -1).applyQuaternion(game.player.obj.quaternion)) };
  });
  assert.ok(off.fromAim < 1e-6);
  assert.ok(off.fromNose > 0.12);
});

test('captured: put the crosshair on a pirate off the nose and hold the trigger: it dies, with no chasing', async () => {
  await arena();
  const at = await game.eval(() => {
    const { game, npc, gfx } = Starward;
    const p = game.player;
    const ship = npc.spawnShip('wasp', 'pirate', p.obj.position.clone().add(new THREE.Vector3(170, 80, -600)), null);
    ship.maxSpeed = 0; ship.speed = 0; ship.turn = 0; ship.fireCd = 1e9;
    p.target = ship; window.__prey = ship;
    Starward.renderOnce();
    const v = ship.pos.clone().project(gfx.camera);
    return { x: v.x * innerWidth / 2, y: -v.y * innerHeight / 2 };
  });
  await push(at.x, at.y);                                   // one flick of the mouse, then hands still
  await game.eval(() => { Starward.game.input.mouseFire = true; });
  let alive = true;
  for (let i = 0; i < 80 && alive; i++) { await game.advance(0.1); alive = await game.eval(() => window.__prey.alive); }
  await game.eval(() => { Starward.game.input.mouseFire = false; });
  assert.equal(alive, false, 'the pirate is destroyed');
});

test('captured, looking back: the crosshair and the turn still go the way the mouse does', async () => {
  await arena();
  await game.eval(() => { Starward.game.S.up.aft = true; Starward.setView('rear'); Starward.renderOnce(); });
  await push(120, -70);
  await game.advance(1 / 30, 1 / 30);
  const start = await crosshair();
  assert.ok(start.x > 100 && start.y < -55, `crosshair up and to the right: ${start.x.toFixed(1)}, ${start.y.toFixed(1)}`);
  await game.advance(2);
  const end = await crosshair();
  assert.ok(Math.hypot(end.x, end.y) < 12, `the view came round to it: ${end.x.toFixed(1)}, ${end.y.toFixed(1)}`);
  assert.ok(angle(start.dir, end.dir) < 0.012, 'and it stayed on its spot');
  await game.eval(() => { Starward.game.S.up.aft = false; Starward.setView('cockpit'); });
});

test('the menu and the map give the mouse back, and flying takes it again', async () => {
  await arena();
  const frame = () => game.eval(() => Starward.renderOnce());
  await game.page.keyboard.press('KeyG');
  await frame();
  await game.page.waitForFunction(() => !Starward.game.input.locked);
  await game.page.keyboard.press('KeyG');
  await game.page.waitForFunction(() => Starward.game.input.locked);
  await game.page.keyboard.press('KeyP');
  await frame();
  await game.page.waitForFunction(() => !Starward.game.input.locked && Starward.game.paused);
  await game.page.keyboard.press('KeyP');
  await game.page.waitForFunction(() => Starward.game.input.locked && !Starward.game.paused);
});

test('Esc while flying frees the mouse and opens the menu, once', async () => {
  await arena();
  // the browser keeps Esc to itself while it holds the mouse: all the page sees is the capture ending
  await game.eval(() => document.exitPointerLock());
  await game.page.waitForFunction(() => !Starward.game.input.locked && Starward.game.paused && !document.getElementById('menu').hidden);
  // a browser that passes the same Esc on as a key must not close the menu it just opened
  await game.page.keyboard.press('Escape');
  assert.equal(await game.eval(() => !document.getElementById('menu').hidden), true);
  await game.page.waitForTimeout(350);
  await game.page.keyboard.press('Escape');
  await game.page.waitForFunction(() => Starward.game.input.locked && !Starward.game.paused);
});

/* ---------- where the browser will not let go of its pointer ---------- */

const freePointer = async () => {
  await game.eval(() => { Starward.game.input.lockRefused = true; document.exitPointerLock(); Starward.game.paused = false; });
  await game.page.waitForFunction(() => !Starward.game.input.locked);
  await game.eval(() => { document.getElementById('menu').hidden = true; Starward.game.paused = false; });
};
const pointAt = (x, y) => game.page.mouse.move(x, y);

test('free pointer: the crosshair is the pointer, and the guns shoot at it', async () => {
  await freePointer();
  await arena();
  const spot = { x: SIZE.width / 2 + 180, y: SIZE.height / 2 - 90 };
  await pointAt(spot.x, spot.y);
  const at = await crosshair();
  assert.ok(Math.abs(at.x - 180) < 1.5 && Math.abs(at.y + 90) < 1.5, `crosshair at ${at.x}, ${at.y}`);
  const off = await game.eval(() => {
    const { game, weapons } = Starward;
    const aim = weapons.playerAim(new THREE.Vector3());
    weapons.playerFire();
    return game.bolts[game.bolts.length - 1].dir.angleTo(aim);
  });
  assert.ok(off < 1e-6);
});

test('free pointer: the ship turns toward the pointer and holds still with it in the middle', async () => {
  await arena();
  await pointAt(SIZE.width / 2 + 150, SIZE.height / 2);
  await game.advance(0.5);
  const right = await nose();
  assert.ok(right[0] > 0.05 && Math.abs(right[1]) < 0.01, `the nose swings right: ${right}`);
  await arena();
  await pointAt(SIZE.width / 2, SIZE.height / 2 - 150);
  await game.advance(0.5);
  const up = await nose();
  assert.ok(up[1] > 0.05, `the nose swings up: ${up}`);
  assert.ok(up[1] / right[0] > 0.9 && up[1] / right[0] < 1.5, 'the same reach turns about as much up as sideways');
  await pointAt(SIZE.width / 2, SIZE.height / 2);
  await game.advance(0.6);
  const settled = await nose();
  await game.advance(0.5);
  assert.ok(angle(settled, await nose()) < 0.003);
});

test('with mouse flying switched off the guns fire straight ahead', async () => {
  await arena();
  await pointAt(SIZE.width / 2 + 200, SIZE.height / 2 + 100);
  const off = await game.eval(() => {
    const { game, weapons } = Starward;
    game.settings.mouse = false;
    weapons.playerFire();
    const result = game.bolts[game.bolts.length - 1].dir.angleTo(new THREE.Vector3(0, 0, -1).applyQuaternion(game.player.obj.quaternion));
    game.settings.mouse = true;
    return result;
  });
  assert.ok(off < 1e-6);
  game.assertNoErrors();
});
