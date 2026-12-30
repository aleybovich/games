// Two visits to the south with a visit to another front between them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WORLD_KEY, readWorld, resumeWorld, saveWorld } from '../../js/model/front-save.js';
import { SAVE_KEY, bookFront, loadCareer } from '../../js/model/career.js';

test('worlds keep separate saves and book only new kills into one career', () => {
  const data = {};
  const storage = { getItem: key => data[key], setItem: (key, value) => { data[key] = value; } };
  assert.equal(WORLD_KEY, 'shahedhunter.world.v1');
  const state = { bases: [], assets: [], heli: { aam: 0 }, front: {}, hour: 12, store: 0 };
  assert.ok(saveWorld(storage, state));
  const saved = readWorld(storage);
  assert.equal(saved.region, 'south');
  for (const region of ['other', null, '']) {
    data[WORLD_KEY] = JSON.stringify({ ...saved, region });
    assert.equal(readWorld(storage), null);
    assert.equal(resumeWorld(null, { region, get state() { throw Error(); } }), null);
  }
  delete saved.region;
  data[WORLD_KEY] = JSON.stringify(saved);
  assert.deepEqual(readWorld(storage), saved);
  data[SAVE_KEY] = JSON.stringify({ v: 1, done: {}, kills: { drone: 8 }, front: { drone: 5 } });

  const child = fileURLToPath(new URL('./other-front.mjs', import.meta.url));
  const result = JSON.parse(execFileSync(process.execPath, [child, JSON.stringify(data)]));
  assert.equal(result[WORLD_KEY], data[WORLD_KEY]);
  Object.assign(data, result);
  const career = loadCareer(storage);
  bookFront(career, { drone: 6 });
  assert.equal(career.kills.drone, 12);
  data[WORLD_KEY] = data[WORLD_KEY + '.other'];
  assert.equal(readWorld(storage), null);
});
