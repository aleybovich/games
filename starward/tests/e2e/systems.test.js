// The ship's other systems, each exercised once through the real game: missiles and ECM, mining and
// scooping, fuel scooping at the star, the escape pod, contracts, outfitting, and the jump between galaxies.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
before(async () => { game = await launchGame({ size: 'desktop' }); });
after(async () => { if (game) await game.close(); });

/** In flight, in open space, alone. `career` patches the commander first. */
const openSpace = async (career = {}) => {
  await game.newCareer(career);
  await game.launch();
  await game.advance(3);
  await game.eval(() => {
    const { game, npc } = Starward;
    for (const ship of game.npcs.slice()) npc.removeShip(ship);
    game.spawnTimer = 1e9;
    const p = game.player;
    p.obj.position.copy(game.world.station.pos).addScaledVector(game.world.station.axis, 30000).add(new THREE.Vector3(0, 9000, 0));
    p.obj.quaternion.set(0, 0, 0, 1); p.speed = 0; p.throttle = 0; p.grace = 0;
  });
};
const parkedPirate = (type, z) => game.eval(([type, z]) => {
  const { game, npc } = Starward;
  const ship = npc.spawnShip(type, 'pirate', game.player.obj.position.clone().add(new THREE.Vector3(0, 0, z)), game.player.obj.position);
  ship.target = 'player'; ship.speed = 0; ship.maxSpeed = 0; ship.turn = 0; ship.dmg = 0; ship.ecm = 0;
  game.player.target = ship;
}, [type, z]);

test('a missile locks, flies and kills; the stock goes down', async () => {
  await openSpace({ missiles: 3 });
  await parkedPirate('wasp', -1500);
  await game.page.keyboard.press('KeyM');
  let s = await game.snapshot();
  assert.equal(s.career.missiles, 2);
  for (let i = 0; i < 20 && s.npcs.length; i++) { await game.advance(0.5); s = await game.snapshot(); }
  assert.equal(s.npcs.length, 0, 'the missile destroyed its target');
  assert.equal(s.career.kills, 1);
  game.assertNoErrors();
});

test('the ECM destroys an incoming missile', async () => {
  await openSpace({ up: { ecm: 1 } });
  await game.eval(() => {
    const { game, npc } = Starward;
    const ship = npc.spawnShip('talon', 'pirate', game.player.obj.position.clone().add(new THREE.Vector3(0, 0, -2500)), game.player.obj.position);
    ship.speed = 0; ship.maxSpeed = 0; ship.turn = 0; ship.dmg = 0;
    Starward.weapons.launchMissile(ship, 'player');
  });
  await game.advance(0.3);
  assert.equal(await game.eval(() => Starward.game.missiles.length), 1);
  await game.page.keyboard.press('KeyE');
  await game.advance(0.3);
  assert.equal(await game.eval(() => Starward.game.missiles.length), 0);
  assert.equal((await game.snapshot()).career.hull, 100);
  game.assertNoErrors();
});

test('a mining laser breaks a rock into ore, and the ore scoop takes it aboard', async () => {
  await openSpace({ laser: 'mining', up: { ore: 1, scoop: 1 } });
  const found = await game.eval(() => {
    const { game } = Starward; const galaxy = Starward.genGalaxy(0);
    const system = galaxy.systems.find(s => s.belt);
    game.S.sys = system.i;
    Starward.buildSystem(galaxy, system);
    game.spawnTimer = 1e9;
    const rock = game.world.belt.rocks.filter(r => r.alive).sort((a, b) => a.r - b.r)[0];
    const p = game.player;
    p.obj.position.copy(rock.pos).add(new THREE.Vector3(0, 0, rock.r + 260));
    p.obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(p.obj.position, rock.pos, new THREE.Vector3(0, 1, 0)));
    p.speed = 0; p.throttle = 0; p.grace = 0; p.heat = 0;
    game.input.fire = true;
    return { rocks: game.world.belt.rocks.length, radius: rock.r };
  });
  let cans = 0;
  for (let i = 0; i < 60 && !cans; i++) { await game.advance(0.5); cans = (await game.snapshot()).cans; await game.eval(() => { const p = Starward.game.player; if (p.over) { p.heat = 0; p.over = false; } }); }
  await game.eval(() => { Starward.game.input.fire = false; });
  assert.ok(cans > 0, `the rock (${found.radius.toFixed(0)} m) broke into ore`);
  // fly through the nearest piece
  await game.eval(() => {
    const { game } = Starward; const p = game.player; const can = game.cans[0];
    p.obj.position.copy(can.pos).add(new THREE.Vector3(0, 0, 60));
    p.obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(p.obj.position, can.pos, new THREE.Vector3(0, 1, 0)));
    p.speed = 60; p.throttle = 0.2; p.grace = 3;
  });
  await game.advance(2.5);
  const cargo = (await game.snapshot()).career.cargo;
  assert.ok(Object.values(cargo).reduce((sum, n) => sum + n, 0) > 0, `something was scooped: ${JSON.stringify(cargo)}`);
  game.assertNoErrors();
});

test('skimming the star with a fuel scoop fills the tank, and getting closer cooks the ship', async () => {
  await openSpace({ fuel: 1, up: { scoop: 1 } });
  const place = fraction => game.eval(fraction => {
    const { game } = Starward; const p = game.player, sun = game.world.sun;
    const out = sun.pos.clone().normalize();
    p.obj.position.copy(sun.pos).addScaledVector(out, -sun.R * fraction);
    p.obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(p.obj.position, p.obj.position.clone().add(new THREE.Vector3(0, 1, 0).cross(out)), out));
    p.speed = 0; p.throttle = 0; p.grace = 0;
  }, fraction);
  // find the scooping band by moving in until the tank starts to fill
  let fuel = 1, at = 0;
  for (const fraction of [2.6, 2.2, 1.9, 1.7, 1.5, 1.35]) { await place(fraction); await game.advance(2); fuel = (await game.snapshot()).career.fuel; if (fuel > 1.05) { at = fraction; break; } }
  assert.ok(fuel > 1.05, `fuel rose to ${fuel.toFixed(2)} at ${at} radii`);
  await place(1.08);
  await game.advance(6);
  const s = await game.snapshot();
  assert.ok(s.mode === 'dead' || s.career.hull + s.career.shield < 200, 'far too close does damage');
  game.assertNoErrors();
});

test('with an escape pod, losing the ship costs the cargo but not the career', async () => {
  await game.eval(() => { document.getElementById('dead').hidden = true; });
  await openSpace({ up: { pod: 1 }, cargo: { gold: 3 }, credits: 900 });
  await game.eval(() => { Starward.game.S.hull = 1; Starward.game.S.shield = 0; });
  for (const x of [-200, 0, 200]) await game.eval(x => { const { game, npc } = Starward; const ship = npc.spawnShip('talon', 'pirate', game.player.obj.position.clone().add(new THREE.Vector3(x, 0, -500)), game.player.obj.position); ship.target = 'player'; }, x);
  for (let i = 0; i < 60; i++) { await game.advance(1); if ((await game.snapshot()).mode === 'dead') break; }
  assert.equal((await game.snapshot()).mode, 'dead');
  await game.page.waitForFunction(() => !document.getElementById('dead').hidden);
  assert.match(await game.eval(() => document.getElementById('deadT').textContent), /ejected/i);
  await game.page.click('#dRestore');
  const s = await game.snapshot();
  assert.equal(s.mode, 'docked');
  assert.equal(s.career.credits, 900, 'the money is safe');
  assert.deepEqual(s.career.cargo, {}, 'the cargo is gone');
  assert.ok(!s.career.up.pod, 'the pod is spent');
  assert.equal(s.career.hull, 100);
  game.assertNoErrors();
});

test('at the station: fit a laser and an upgrade, refuel, take a contract', async () => {
  await game.newCareer({ credits: 50000, fuel: 2 });
  await game.page.click('[data-tab="outfit"]');
  await game.page.click('[data-act="fuel"]');
  assert.equal((await game.snapshot()).career.fuel, 7);
  const tech = await game.eval(() => Starward.genGalaxy(0).systems[Starward.game.S.sys].tech);
  const laser = await game.eval(() => { const button = document.querySelector('[data-laser]:not([disabled])'); return button ? button.dataset.laser : null; });
  if (laser) { await game.page.click(`[data-laser="${laser}"]:not([disabled])`); assert.equal((await game.snapshot()).career.laser, laser); }
  const upgrade = await game.eval(() => { const button = document.querySelector('[data-up]:not([disabled])'); return button ? button.dataset.up : null; });
  assert.ok(upgrade, `some upgrade is for sale at tech ${tech}`);
  await game.page.click(`[data-up="${upgrade}"]:not([disabled])`);
  assert.ok((await game.snapshot()).career.up[upgrade], `${upgrade} fitted`);
  await game.page.click('[data-tab="contracts"]');
  const offers = await game.eval(() => document.querySelectorAll('[data-accept]').length);
  assert.ok(offers > 0, 'the board has work on it');
  await game.page.click('[data-accept]:not([disabled])');
  assert.equal((await game.snapshot()).career.missions.length, 1);
  await game.page.click('[data-tab="commander"]');
  await game.screenshot();
  game.assertNoErrors();
});

test('the galactic drive carries the ship to the next galaxy', async () => {
  await openSpace({ galDrives: 1 });
  const before = (await game.snapshot()).career;
  await game.eval(() => Starward.travel.startGalacticJump());
  for (let i = 0; i < 40; i++) { await game.advance(1); const s = await game.snapshot(); if (s.career.gal !== before.gal && !s.hyper) break; }
  const s = await game.snapshot();
  assert.equal(s.career.gal, before.gal + 1);
  assert.equal(s.career.galDrives, 0, 'the drive is single-use');
  assert.equal(s.mode, 'flight');
  await game.screenshot();
  game.assertNoErrors();
});
