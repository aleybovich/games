// Two fronts on one phone, in a real browser (browser.mjs says how): the south, the made-up region, the south again, Kharkiv.
// Each keeps its own world, says its own names, and loads its own map and not the other's.
//   node tests/harness/regions-walk.mjs <out folder>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openGame, parseOptions, SHOT_TIMEOUT_MS } from './browser.mjs';

const [outDir, ...rest] = process.argv.slice(2);
if (!outDir) throw new Error('usage: regions-walk.mjs <out folder>');
fs.mkdirSync(outDir, { recursive: true });
const game = await openGame({ ...parseOptions(rest), frozen: true }), { page } = game;
const shot = name => page.screenshot({ path: path.join(outDir, `region-${name}.png`), timeout: SHOT_TIMEOUT_MS });
const frames = count => page.evaluate(n => { for (let i = 0; i < n; i++) globalThis.ShahedHunter.frameOnce(1 / 20); }, count);
let asked = [];
page.on('request', request => asked.push(new URL(request.url()).pathname));

/** The page on another region: only a fresh page chooses one. */
async function open(address) {
  await page.evaluate(hash => { location.hash = hash; }, address);
  asked = [];
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.ready === '1', null, { timeout: SHOT_TIMEOUT_MS });
  return asked.filter(url => /\/data\//.test(url));
}
const says = () => page.evaluate(() => document.body.innerText);
const known = () => page.evaluate(() => {
  const { sim, map } = globalThis.ShahedHunter.game;
  return { bases: sim.bases.map(base => base.id), day: Math.floor(sim.front.hours * 10), t: sim.t, cells: map.h.length };
});
const keys = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('.world.')).sort());
/** Begins the endless front, or goes on with it, lets a while of it pass and stops with a save. */
async function play(name, seconds) {
  await page.locator('#tWorld').tap();
  if (await page.locator('#brGo').isVisible()) await page.locator('#brGo').tap();
  await frames(3);
  const before = await known();
  await page.evaluate(s => { for (let i = 0; i < s * 15; i++) globalThis.ShahedHunter.stepGame(1 / 15); }, seconds);
  await frames(2);
  await shot(name + '-flight');
  await page.evaluate(() => globalThis.ShahedHunter.emit('cmd:map'));
  await frames(3);
  await shot(name + '-map');
  const words = await says(), after = await known();
  await page.evaluate(() => globalThis.ShahedHunter.emit('cmd:map'));
  await page.evaluate(() => globalThis.ShahedHunter.emit('cmd:title'));
  await frames(2);
  return { before, after, words };
}

try {
  assert.match(await says(), /Odesa/i);
  const south = await play('south', 90);
  assert.deepEqual(await keys(), ['shahedhunter.world.v1']);
  const southSave = await page.evaluate(() => localStorage.getItem('shahedhunter.world.v1'));

  const loaded = await open('test=1&region=test');
  assert.ok(loaded.length >= 5 && loaded.every(url => url.includes('/data/test/')), 'only its own map: ' + loaded);
  assert.match(await says(), /Test range/i);
  assert.doesNotMatch(await says(), /Odesa|Kherson|coast|Continue/i);
  assert.ok(await page.locator('#tFly').isHidden(), 'it has no missions of its own');
  await shot('test-title');
  const second = await play('test', 90);
  assert.deepEqual(second.before.bases, ['west-field', 'farp-mill', 'point-gate']);
  assert.equal(second.before.cells, 512 * 256);
  assert.doesNotMatch(second.words, /Odesa|Kherson|Dnipro|coast/i);
  assert.deepEqual(await keys(), ['shahedhunter.world.v1', 'shahedhunter.world.v1.test']);
  assert.equal(await page.evaluate(() => localStorage.getItem('shahedhunter.world.v1')), southSave, 'the south waits as it was left');

  // (the made-up region needs both words in the address)
  await open('region=test');
  assert.ok(!asked.some(url => url.includes('/data/test/')));
  assert.match(await says(), /Continue/i);
  const back = await play('south-again', 5);
  assert.deepEqual(back.before.bases, south.before.bases);
  assert.ok(Math.abs(back.before.t - south.after.t) < 3, `the south goes on where it was: ${back.before.t} after ${south.after.t}`);

  // Kharkiv, chosen on the title screen, and kept: the next start opens it too
  asked = [];
  await page.locator('#tFronts .seg', { hasText: 'Kharkiv' }).tap();
  await page.waitForFunction(() => /Chuhuiv/i.test(document.querySelector('#title .eyebrow').textContent) && document.documentElement.dataset.ready === '1', null, { timeout: SHOT_TIMEOUT_MS });
  assert.ok(asked.some(url => url.includes('/data/kharkiv/')));
  await shot('kharkiv-title');
  const third = await play('kharkiv', 90);
  assert.equal(third.before.bases.length, 14);
  assert.doesNotMatch(third.words, /Odesa|Kherson|Dnipro|coast/i);
  await open('test=1');
  assert.match(await page.locator('#title .eyebrow').innerText(), /Kharkiv/i);

  // the Donbas, from there
  asked = [];
  await page.locator('#tFronts .seg', { hasText: 'Donbas' }).tap();
  await page.waitForFunction(() => /Kramatorsk/i.test(document.querySelector('#title .eyebrow').textContent) && document.documentElement.dataset.ready === '1', null, { timeout: SHOT_TIMEOUT_MS });
  assert.ok(asked.some(url => url.includes('/data/donbas/')));
  await shot('donbas-title');
  const fourth = await play('donbas', 90);
  assert.equal(fourth.before.bases.length, 14);
  assert.doesNotMatch(fourth.words, /Odesa|Kherson|Kharkiv|coast/i);
  await open('test=1');
  await page.locator('#tFronts .seg', { hasText: 'south' }).tap();
  await page.waitForFunction(() => /Odesa/i.test(document.querySelector('#title .eyebrow').textContent) && document.documentElement.dataset.ready === '1', null, { timeout: SHOT_TIMEOUT_MS });
  assert.match(await says(), /Continue/i);
} finally {
  await game.close();
}
assert.deepEqual(game.problems, [], 'the page logged no error and no warning');
console.log('walked every region, no error');
