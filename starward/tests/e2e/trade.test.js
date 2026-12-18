// The whole trading loop, played through the real controls: buy, pick a destination on the chart,
// launch, jump, cruise, auto-dock, sell.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
after(async () => { if (game) await game.close(); });

test('buy, jump to the neighbouring system, dock and sell', async () => {
  game = await launchGame({ size: 'hd' });
  await game.page.click('#tNew');
  const home = (await game.snapshot()).career.sys;

  await game.page.click('[data-buy="3"][data-n="max"]');
  let s = await game.snapshot();
  const good = Object.keys(s.career.cargo)[0];
  assert.ok(good && s.career.cargo[good] > 0, 'cargo is aboard');
  assert.ok(s.career.credits < 100, 'and paid for');
  const spent = 100 - s.career.credits;

  // choose the nearest star in range by clicking it on the chart
  await game.page.click('[data-tab="map"]');
  const target = await game.eval(() => {
    const { game } = Starward; const galaxy = Starward.genGalaxy(0); const here = galaxy.systems[game.S.sys];
    let best = null, bestDistance = 1e9;
    for (const system of galaxy.systems) {
      const d = Math.hypot(system.x - here.x, system.y - here.y);
      if (system !== here && d < bestDistance && d > 1.5) { bestDistance = d; best = system; }
    }
    return { i: best.i, dx: best.x - here.x, dy: best.y - here.y };
  });
  const zoom = Math.max(6, Math.min(24, 720 / 34));
  await game.page.mouse.click(640 + target.dx * zoom, 360 + target.dy * zoom);
  assert.equal((await game.snapshot()).career.target, target.i, 'the chart click sets the course');
  await game.page.click('#mClose');

  await game.launch();
  await game.advance(3);
  await game.page.keyboard.press('KeyH');
  await game.advance(11);
  s = await game.snapshot();
  assert.equal(s.career.sys, target.i, 'arrived in the target system');
  assert.ok(s.career.fuel < 7, 'the jump burned fuel');
  assert.equal(s.mode, 'flight');

  // point at the station and cruise in
  await game.eval(() => {
    const { game } = Starward; const p = game.player;
    p.obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(p.obj.position, game.world.station.pos, new THREE.Vector3(0, 1, 0)));
    game.spawnTimer = 1e9;                                    // nobody jumps us on this run
    for (const ship of game.npcs.slice()) if (ship.role !== 'trader') Starward.npc.removeShip(ship);
  });
  await game.page.keyboard.press('KeyJ');
  await game.advance(1.5);
  assert.ok((await game.snapshot()).speed > 2000, 'cruise drive is far faster than normal flight');
  for (let i = 0; i < 60; i++) { await game.advance(1); s = await game.snapshot(); if (s.stationDistance < 13000 || !s.cruise) break; }
  assert.ok(s.stationDistance < 14500, `close to the station (${Math.round(s.stationDistance)} m)`);

  await game.page.keyboard.press('KeyC');
  for (let i = 0; i < 120; i++) { await game.advance(1); s = await game.snapshot(); if (s.mode !== 'flight') break; }
  assert.equal(s.mode, 'docked', 'the docking computer brings the ship in');
  assert.equal(s.career.hull, 100, 'without a scratch');

  await game.page.click('[data-sell="3"][data-n="all"]');
  s = await game.snapshot();
  assert.deepEqual(s.career.cargo, {}, 'the hold is sold');
  assert.ok(s.career.credits > 100 - spent, 'and the money came in');
  assert.notEqual(s.career.sys, home);
  game.assertNoErrors();
});
