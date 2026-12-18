// The saved career: storage round trip, the hold, contracts, and what ejecting costs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newCareer, reviveCareer, loadCareer, saveCareer, loadSettings, saveSettings, DEFAULT_SETTINGS, cargoUsed, cargoFree, addCargo, removeCargo, ejectCareer, SAVE_KEY } from '../../js/model/career.js';
import { genOffers, describeContract, contractTitle, expiredContracts, settleOnDock } from '../../js/model/contracts.js';
import { genGalaxy } from '../../js/model/galaxy.js';
import { shipStats, UPGRADES, LASERS, RANKS, rankOf, legalName, WANTED_AT } from '../../js/model/equipment.js';

function memoryStorage() {
  const data = new Map();
  return { getItem: key => (data.has(key) ? data.get(key) : null), setItem: (key, value) => data.set(key, String(value)) };
}

test('a career survives a save and a load', () => {
  const storage = memoryStorage();
  assert.equal(loadCareer(storage), null);
  const career = newCareer();
  career.credits = 4321; career.cargo.grain = 5;
  saveCareer(storage, career);
  assert.deepEqual(loadCareer(storage), career);
});

test('a damaged or foreign save is ignored, and old saves gain new fields', () => {
  assert.equal(reviveCareer('not json'), null);
  assert.equal(reviveCareer('{"v":99,"credits":1}'), null);
  const old = { v: 1, credits: 50, gal: 0, sys: 3, cargo: {}, up: {}, missions: [], visited: {} };
  const revived = reviveCareer(JSON.stringify(old));
  assert.equal(revived.credits, 50);
  assert.equal(revived.shocks, 0);
  assert.equal(revived.laser, 'pulse');
});

test('storage that throws does not stop the game', () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
  assert.equal(loadCareer(broken), null);
  assert.doesNotThrow(() => saveCareer(broken, newCareer()));
  assert.deepEqual(loadSettings(broken), DEFAULT_SETTINGS);
});

test('settings keep unknown keys out and defaults in', () => {
  const storage = memoryStorage();
  saveSettings(storage, { ...DEFAULT_SETTINGS, difficulty: 'relaxed', sound: false });
  const settings = loadSettings(storage);
  assert.equal(settings.difficulty, 'relaxed');
  assert.equal(settings.sound, false);
  assert.equal(settings.music, DEFAULT_SETTINGS.music);
});

test('the hold never takes more than it has room for', () => {
  const career = newCareer();
  const cap = shipStats(career.up).cap;
  assert.equal(addCargo(career, 'grain', cap + 10), cap);
  assert.equal(cargoFree(career), 0);
  assert.equal(addCargo(career, 'ore', 1), 0);
  assert.equal(removeCargo(career, 'grain', 5), 5);
  assert.equal(cargoUsed(career), cap - 5);
  assert.equal(removeCargo(career, 'grain', 999), cap - 5);
  assert.deepEqual(career.cargo, {});
});

test('upgrades change the ship the way their descriptions say', () => {
  const plain = shipStats({});
  assert.ok(shipStats({ bay: 1 }).cap > plain.cap);
  assert.ok(shipStats({ shield: 1 }).maxShield > plain.maxShield);
  assert.ok(shipStats({ engine: 1 }).maxSpeed > plain.maxSpeed);
  assert.ok(shipStats({ hull: 1 }).maxHull > plain.maxHull);
  for (const upgrade of UPGRADES) assert.ok(upgrade.id && upgrade.name && upgrade.price > 0 && upgrade.tech >= 1, upgrade.id);
  for (const [id, laser] of Object.entries(LASERS)) assert.ok(laser.dmg > 0 && laser.cd > 0 && laser.name, id);
});

test('ranks climb with kills and the law has three states', () => {
  assert.equal(rankOf(0), 0);
  assert.equal(rankOf(RANKS[3][0]), 3);
  assert.equal(rankOf(1e6), RANKS.length - 1);
  assert.equal(legalName(0), 'Clean');
  assert.equal(legalName(WANTED_AT - 1), 'Flagged');
  assert.equal(legalName(WANTED_AT), 'Outlaw');
});

test('a contract board is the same all day and its offers read well', () => {
  const galaxy = genGalaxy(0);
  const a = genOffers(galaxy, 10, 5, 0), b = genOffers(galaxy, 10, 5, 0);
  assert.deepEqual(a, b);
  let seen = 0;
  for (let sys = 0; sys < 40; sys++) {
    for (const offer of genOffers(galaxy, sys, 2, 3)) {
      seen++;
      assert.ok(['courier', 'supply', 'bounty'].includes(offer.type));
      assert.ok(offer.reward > 0 && offer.sys !== sys);
      assert.ok(contractTitle(offer).length > 5);
      assert.ok(describeContract(offer, 2).includes(offer.destName));
    }
  }
  assert.ok(seen > 40);
});

test('docking pays couriers, takes supply cargo, and leaves the rest', () => {
  const career = newCareer();
  career.sys = 7;
  career.cargo.medicine = 9;
  career.missions = [
    { type: 'courier', gal: 0, sys: 7, reward: 200, deadline: 9 },
    { type: 'supply', gal: 0, sys: 7, good: 'medicine', tonnes: 6, reward: 500, deadline: 9 },
    { type: 'supply', gal: 0, sys: 7, good: 'grain', tonnes: 6, reward: 900, deadline: 9 },
    { type: 'courier', gal: 0, sys: 8, reward: 300, deadline: 9 },
    { type: 'bounty', gal: 0, sys: 7, reward: 1000, name: 'X' },
  ];
  const credits = career.credits;
  const done = settleOnDock(career);
  assert.equal(done.length, 2);
  assert.equal(career.credits, credits + 700);
  assert.equal(career.cargo.medicine, 3);
  assert.equal(career.missions.length, 3);
});

test('contracts run out of time; bounties do not', () => {
  const missions = [{ type: 'courier', deadline: 4 }, { type: 'supply', deadline: 6 }, { type: 'bounty' }];
  assert.equal(expiredContracts(missions, 4).length, 0);
  assert.deepEqual(expiredContracts(missions, 5), [missions[0]]);
  assert.equal(expiredContracts(missions, 99).length, 2);
});

test('ejecting keeps the pilot, the ship and the money, and loses the cargo and the pod', () => {
  const career = newCareer();
  career.up.pod = 1; career.up.bay = 1;
  career.cargo.gold = 4; career.credits = 900; career.hull = 3; career.docked = false;
  career.missions = [{ type: 'courier', sys: 1 }, { type: 'bounty', sys: 2 }];
  ejectCareer(career);
  assert.equal(career.up.pod, undefined);
  assert.equal(career.up.bay, 1);
  assert.deepEqual(career.cargo, {});
  assert.equal(career.credits, 900);
  assert.equal(career.hull, shipStats(career.up).maxHull);
  assert.equal(career.docked, true);
  assert.deepEqual(career.missions.map(m => m.type), ['bounty']);
  assert.equal(JSON.parse(JSON.stringify(career))[SAVE_KEY], undefined);
});
