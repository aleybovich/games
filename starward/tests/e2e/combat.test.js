// Fights: how hard the enemy hits, that the player's guns kill, and what happens when the hull fails.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
before(async () => { game = await launchGame({ size: 'desktop' }); });
after(async () => { if (game) await game.close(); });

/** Open space far from the station, nobody about, the player flying straight. */
const arena = (difficulty = 'standard', career = {}) => game.eval(([difficulty, career]) => {
  const { game, npc } = Starward;
  const p = game.player, S = game.S;
  Object.assign(S, { hull: 100, shield: 100, up: {}, laser: 'pulse', missiles: 0 }, career);
  game.settings.difficulty = difficulty;
  game.mode = 'flight'; game.paused = false; game.cruise = false; game.autopilot = false; game.hyper = null;
  for (const ship of game.npcs.slice()) npc.removeShip(ship);
  game.spawnTimer = 1e9;
  p.obj.position.copy(game.world.station.pos).addScaledVector(game.world.station.axis, 30000).add(new THREE.Vector3(0, 9000, 0));
  p.obj.quaternion.set(0, 0, 0, 1); p.speed = 200; p.throttle = 0.7; p.grace = 0; p.heat = 0; p.over = false; p.lastHit = 9; p.target = null;
  game.input.fire = false; game.input.stick = false;
}, [difficulty, career]);

/** After a death in a trial: lets the end screen appear, then puts it away so the next trial starts clean. */
const dismissEndScreen = async () => {
  if ((await game.snapshot()).mode !== 'dead') return;
  await game.page.waitForFunction(() => !document.getElementById('dead').hidden);
  await game.eval(() => { document.getElementById('dead').hidden = true; });
};

const spawnPirate = (type, x, y, z) => game.eval(([type, x, y, z]) => {
  const { game, npc } = Starward;
  const ship = npc.spawnShip(type, 'pirate', game.player.obj.position.clone().add(new THREE.Vector3(x, y, z)), game.player.obj.position);
  ship.target = 'player';
}, [type, x, y, z]);

test('one rookie pirate hurts a pilot who does nothing, but does not kill them in half a minute', async () => {
  await game.newCareer();
  await game.launch();
  await arena('standard');
  await spawnPirate('jackal', 0, 0, -1500);
  let lowestShield = 100;
  for (let i = 0; i < 30; i++) { await game.advance(1); lowestShield = Math.min(lowestShield, (await game.snapshot()).career.shield); }
  const s = await game.snapshot();
  assert.equal(s.mode, 'flight', 'still alive after 30 s');
  assert.ok(lowestShield < 95, `the pirate lands hits (shield got down to ${lowestShield.toFixed(0)})`);
  assert.ok(s.career.hull > 40, `hull ${s.career.hull.toFixed(0)}`);
});

test('the same pirate does kill a sitting duck in the end, and a pack does it quickly', async () => {
  await arena('standard');
  await spawnPirate('jackal', 0, 0, -1500);
  let seconds = 0;
  for (; seconds < 240; seconds += 2) { await game.advance(2); if ((await game.snapshot()).mode !== 'flight') break; }
  assert.ok(seconds > 30 && seconds < 240, `one pirate took ${seconds} s`);
  await dismissEndScreen();
  await arena('standard');
  for (const x of [-300, 0, 300]) await spawnPirate('jackal', x, 0, -1500);
  let pack = 0;
  for (; pack < 240; pack += 2) { await game.advance(2); if ((await game.snapshot()).mode !== 'flight') break; }
  assert.ok(pack < seconds, `three pirates took ${pack} s`);
  await dismissEndScreen();
});

test('Relaxed is gentler than Veteran', async () => {
  const hullAfter = async difficulty => {
    await arena(difficulty);
    await spawnPirate('jackal', -200, 0, -1200); await spawnPirate('jackal', 200, 0, -1200);
    await game.advance(25);
    const s = await game.snapshot();
    const left = s.mode === 'flight' ? s.career.hull + s.career.shield : 0;
    await dismissEndScreen();
    return left;
  };
  const relaxed = await hullAfter('relaxed'), veteran = await hullAfter('veteran');
  assert.ok(relaxed > veteran + 30, `relaxed leaves ${relaxed.toFixed(0)}, veteran ${veteran.toFixed(0)}`);
});

test('holding the trigger on a pirate dead ahead destroys it and pays the bounty', async () => {
  await arena('standard');
  await game.eval(() => {
    const { game, npc } = Starward;
    const ship = npc.spawnShip('jackal', 'pirate', game.player.obj.position.clone().add(new THREE.Vector3(0, 0, -420)), game.player.obj.position);
    ship.target = 'player'; ship.speed = 0; ship.maxSpeed = 0; ship.turn = 0; ship.dmg = 0;   // a parked target
    game.player.target = ship; game.player.speed = 0; game.player.throttle = 0;
    game.input.fire = true;
  });
  const before = (await game.snapshot()).career;
  let seconds = 0;
  for (; seconds < 30; seconds += 0.5) { await game.advance(0.5); if (!(await game.snapshot()).npcs.length) break; }
  await game.eval(() => { Starward.game.input.fire = false; });
  const s = await game.snapshot();
  assert.equal(s.npcs.length, 0, 'the pirate is gone');
  assert.ok(seconds >= 2, `it takes a few seconds of fire, not an instant (${seconds} s)`);
  assert.equal(s.career.kills, before.kills + 1);
  assert.ok(s.career.credits > before.credits, 'bounty paid');
});

test('losing the ship shows the end screen, and Restore brings back the last save', async () => {
  await arena('standard');
  await game.eval(() => { Starward.game.S.credits = 5; });
  for (const x of [-300, 0, 300]) await spawnPirate('talon', x, 0, -900);
  for (let i = 0; i < 120; i++) { await game.advance(2); if ((await game.snapshot()).mode === 'dead') break; }
  assert.equal((await game.snapshot()).mode, 'dead');
  await game.advance(3);
  await game.page.waitForFunction(() => !document.getElementById('dead').hidden);   // it fades in after the blast
  await game.screenshot();
  await game.page.click('#dRestore');
  // the save was made at launch: back in space, whole, with the money as it was
  const s = await game.snapshot();
  assert.equal(s.mode, 'flight');
  assert.equal(s.career.credits, 100);
  assert.equal(s.career.hull, 100);
  game.assertNoErrors();
});
