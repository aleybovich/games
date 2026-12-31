// A page on another front with the same storage and no local landmarks.
import assert from 'node:assert/strict';
import { chooseOnce, region } from '../../js/model/region.js';

chooseOnce({ ...region, id: 'other', campaign: false, ruin: null, pines: [], oldTowns: null, title: null });
const { WORLD_KEY, forgetWar, readWorld, resumeWorld, saveWorld } = await import('../../js/model/front-save.js');
const { FRONT_KEY, bookFront, loadCareer, saveCareer } = await import('../../js/model/career.js');
const { layoutRuins } = await import('../../js/model/sites.js');
const { BASES } = await import('../../js/model/places.js');
const { game } = await import('../../js/game/state.js');
const { titlePose } = await import('../../js/game/title.js');

assert.deepEqual(layoutRuins(null), []);
game.map = { heightAt: () => 0 };
const base = BASES.find(b => b.id === region.firstBase);
for (const dt of [0, 10]) {
  const { heli } = titlePose(dt);
  assert.ok(Math.abs(Math.hypot(heli.x - base.x, heli.z - base.z) - 600) < 1e-8);
}

const data = JSON.parse(process.argv[2]);
const storage = {
  getItem: key => data[key],
  setItem: (key, value) => { data[key] = value; },
  removeItem: key => { delete data[key]; },
};
const south = data['shahedhunter.world.v1'];
assert.equal(WORLD_KEY, 'shahedhunter.world.v1.other');
data[WORLD_KEY] = south;
assert.equal(readWorld(storage), null);
assert.equal(resumeWorld(null, JSON.parse(south)), null);
const state = JSON.parse(south).state;
assert.ok(saveWorld(storage, state));
assert.equal(readWorld(storage).region, 'other');
const career = loadCareer(storage);
bookFront(career, { drone: 2 });
bookFront(career, { drone: 2 });
assert.equal(career.kills.drone, 10);
forgetWar(storage);
assert.equal(data[WORLD_KEY], undefined);
assert.equal(data['shahedhunter.world.v1'], undefined);          // (one war: every front begins anew)
data['shahedhunter.world.v1'] = south;
career[FRONT_KEY] = {};
bookFront(career, { drone: 1 });
saveCareer(storage, career);
assert.ok(saveWorld(storage, state));
const before = JSON.stringify(data);
assert.equal(saveWorld({ ...storage, setItem() { throw Error('full'); } }, state), false);
assert.equal(JSON.stringify(data), before);
process.stdout.write(before);
