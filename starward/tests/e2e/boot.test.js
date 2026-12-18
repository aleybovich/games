// The game starts, shows its title, and a new career begins docked with the starting kit.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
after(async () => { if (game) await game.close(); });

test('boots to the title screen without errors', async () => {
  game = await launchGame({ size: 'desktop' });
  assert.equal(await game.eval(() => document.getElementById('fatal').hidden), true);
  assert.equal(await game.eval(() => document.getElementById('title').hidden), false);
  assert.equal((await game.snapshot()).mode, 'title');
  game.assertNoErrors();
});

test('New career starts docked with 100 credits, a full tank and an empty hold', async () => {
  await game.page.click('#tNew');
  const s = await game.snapshot();
  assert.equal(s.mode, 'docked');
  assert.equal(s.career.credits, 100);
  assert.equal(s.career.fuel, 7);
  assert.deepEqual(s.career.cargo, {});
  assert.equal(await game.eval(() => document.getElementById('station').hidden), false);
  game.assertNoErrors();
});

test('launching puts the ship in space outside the station, flying', async () => {
  await game.launch();
  await game.advance(2);
  const s = await game.snapshot();
  assert.equal(s.mode, 'flight');
  assert.ok(s.speed > 0);
  assert.ok(s.stationDistance > 150 && s.stationDistance < 3000, `station ${s.stationDistance} m away`);
  await game.screenshot();   // a frame draws
  game.assertNoErrors();
});

test('a saved career is offered again on the next visit', async () => {
  const saved = await game.eval(() => JSON.parse(localStorage.getItem('starward.save.v1') || 'null'));
  assert.ok(saved && saved.credits === 100, 'starting a career saves it');
  await game.page.reload();
  await game.page.waitForFunction(() => document.documentElement.dataset.ready === '1');
  await game.eval(() => Starward.stopLoop());
  assert.equal(await game.eval(() => document.getElementById('tContinue').hidden), false);
  await game.page.click('#tContinue');
  // the last save was made on launch, so the career picks up in space, in the same system
  const s = await game.snapshot();
  assert.equal(s.mode, 'flight');
  assert.equal(s.career.credits, 100);
  assert.ok(s.stationDistance > 0);
  game.assertNoErrors();
});
