// The campaign (model/campaign.js): what a night is made of, what it leaves behind, and that it can be flown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../../js/model/sim.js';
import { ASSETS } from '../../js/model/places.js';
import { LOAD } from '../../js/model/config.js';
import {
  CAMPAIGN, NIGHTS, newCampaign, planNight, nightOf, applyNight, choices, repairable, postsFor, loadCampaign, saveCampaign, CAMPAIGN_KEY,
} from '../../js/model/campaign.js';
import { fakeMap, run, addEnemy } from './sim-helpers.mjs';

const flat = fakeMap();
const fly = (campaign, options = {}) => createSim(flat, 'campaign', { seed: 3, night: nightOf(campaign), ...options });
/** A sortie ended by hand, as the game would find it. */
function ended(campaign, result, change = () => {}) {
  const sim = fly(campaign);
  sim.mission.result = result;
  sim.mission.spawnIndex = sim.mission.night.groups.length;
  sim.ents.length = 0;
  change(sim);
  return sim;
}

test('every night of many campaigns can be planned, the same each time it is asked for, and only against what stands', () => {
  assert.equal(NIGHTS.length, CAMPAIGN.NIGHTS);
  for (let seed = 1; seed < 60; seed++) for (let night = 1; night <= CAMPAIGN.NIGHTS; night++) {
    const campaign = newCampaign(seed);
    campaign.night = night;
    campaign.places['odesa-port'] = 0;
    campaign.places['kherson-power'] = 0;
    campaign.closed = 'farp-koblevo';
    const plan = planNight(campaign);
    assert.deepEqual(plan, planNight(JSON.parse(JSON.stringify(campaign))));
    for (const group of plan.groups) {
      assert.ok(group.kinds.length > 0 && !['odesa-port', 'kherson-power', 'base:farp-koblevo'].includes(group.goal), group.goal);
    }
    const data = nightOf(campaign);
    assert.deepEqual(data, JSON.parse(JSON.stringify(data)), 'plain data');
    assert.notEqual(data.baseId, 'farp-koblevo');
    for (const group of data.groups) assert.ok(Number.isFinite(group.startKm) && group.startKm >= CAMPAIGN.LEAST_KM);
  }
});

test('the night takes its places, store, base and dark radar from the campaign', () => {
  const campaign = newCampaign(5);
  campaign.places['odesa-power'] = 0;
  campaign.places['odesa-port'] = 1;
  campaign.stock = 2;
  campaign.closed = 'farp-koblevo';
  const sim = fly(campaign);
  const hp = id => sim.assets.find(asset => asset.id === id).hp;
  assert.equal(hp('odesa-power'), 0);
  assert.equal(hp('odesa-port'), 2, 'the crews mended the worst of them');
  assert.equal(sim.heli.aam, 2);
  assert.equal(sim.store, 0);
  assert.ok(sim.bases.find(base => base.id === 'farp-koblevo').closedUntil > 1e6);
  assert.ok(sim.radarShare < 1);
  assert.equal(sim.heli.baseId, sim.mission.night.baseId);
});

test('missiles come out of the store at a base, and no more than it holds', () => {
  const campaign = newCampaign(5);
  campaign.stock = LOAD.AAM + 1;
  const sim = fly(campaign);
  assert.deepEqual([sim.heli.aam, sim.store], [LOAD.AAM, 1]);
  sim.heli.aam = 1;
  run(sim, flat, 90);
  assert.deepEqual([sim.heli.aam, sim.store], [2, 0]);
  assert.equal(createSim(flat, 'first-watch', { seed: 1 }).store, null);
});

test('a night that was won: damage stays, what is left goes back to the store, the ports bring more', () => {
  const campaign = newCampaign(9);
  applyNight(campaign, ended(campaign, 'won', sim => {
    sim.assets[0].hp = 1;
    sim.heli.aam = 1;
    sim.store = 2;
    sim.kills.geran2 = 4;
    sim.leaks = 2;
  }));
  assert.equal(campaign.night, 2);
  assert.equal(campaign.places[ASSETS[0].id], 1);
  assert.equal(campaign.stock, 3 + Math.ceil(ASSETS.filter(asset => asset.kind === 'port').length / 2));
  assert.equal(campaign.helis, CAMPAIGN.HELIS);
  assert.deepEqual([campaign.last.kills, campaign.last.leaks, campaign.last.hits.length], [4, 2, 1]);
  assert.equal(repairable(campaign)[0].id, ASSETS[0].id);
  campaign.places['varvarivskyi-bridge'] = 0;
  assert.deepEqual(repairable(campaign), []);
});

test('a lost helicopter costs one of the three, its missiles, and some of what it did not stop', () => {
  let through = 0;
  for (let seed = 1; seed < 20; seed++) {
    const campaign = newCampaign(seed);
    const sim = ended(campaign, 'lost', one => { one.mission.spawnIndex = 0; });
    applyNight(campaign, sim);
    assert.equal(campaign.helis, CAMPAIGN.HELIS - 1);
    assert.equal(campaign.stock, Math.min(CAMPAIGN.STOCK_MAX, CAMPAIGN.STOCK - LOAD.AAM + campaign.last.supply));
    through += campaign.last.unfought;
  }
  assert.ok(through > 19, 'an empty sky is not a safe one: ' + through);
});

test('it ends: after ten nights, with too many places gone, or without helicopters', () => {
  const held = newCampaign(1);
  for (let night = 1; night <= CAMPAIGN.NIGHTS; night++) { assert.equal(held.over, ''); applyNight(held, ended(held, 'won')); }
  assert.equal(held.over, 'won');
  const night = held.night;
  applyNight(held, ended(newCampaign(1), 'won'));
  assert.equal(held.night, night, 'nothing more is booked');
  const helis = newCampaign(2);
  for (let i = 0; i < CAMPAIGN.HELIS; i++) applyNight(helis, ended(helis, 'lost'));
  assert.notEqual(helis.over, '');
  const places = newCampaign(3);
  applyNight(places, ended(places, 'won', sim => { for (let i = 0; i < CAMPAIGN.LOST_AT; i++) sim.assets[i].hp = 0; }));
  assert.equal(places.over, 'places');
});

test('Two can be sent to one of tonight\'s places, and a choice that is gone falls back', () => {
  const campaign = newCampaign(4), plan = planNight(campaign), post = postsFor(plan)[0];
  campaign.two = post;
  const sim = fly(campaign);
  assert.ok(sim.wing.post && sim.wing.order === 'guard');
  run(sim, flat, 30);
  const asset = ASSETS.find(one => one.id === post);
  assert.ok(Math.hypot(sim.wing.x - asset.x, sim.wing.z - asset.z) < 30000, 'it is there, not at the player\'s base');
  campaign.two = 'nowhere';
  campaign.base = 'farp-koblevo';
  campaign.closed = 'farp-koblevo';
  assert.equal(choices(campaign).two, 'with');
  assert.notEqual(choices(campaign).base, 'farp-koblevo');
});

test('sent to a place alone, Two shoots only at what comes for that place', () => {
  const campaign = newCampaign(4), plan = planNight(campaign), post = postsFor(plan)[1];
  campaign.two = post;
  const sim = fly(campaign, { threats: 'off' }), asset = ASSETS.find(one => one.id === post);
  run(sim, flat, 30);
  sim.ents.length = 0;
  const mine = addEnemy(sim, flat, 'geran2', asset.x + 7000, asset.z, { up: 300, yaw: -Math.PI / 2 });
  const other = addEnemy(sim, flat, 'geran2', asset.x + 3000, asset.z, { up: 300, yaw: -Math.PI / 2 });
  mine.goalAsset = post;
  other.goalAsset = 'somewhere-else';
  let sawOther = false;
  run(sim, flat, 60, () => { sawOther ||= sim.wing.targetId === other.id; });
  assert.equal(sawOther, false);
  assert.ok(sim.wing.targetId === mine.id || !mine.alive);
});

test('left alone every night runs out: all groups come, places are hit, nothing breaks', () => {
  for (let night = 1; night <= CAMPAIGN.NIGHTS; night++) {
    const campaign = newCampaign(20 + night);
    campaign.night = night;
    const sim = fly(campaign, { threats: 'off' });
    sim.wing = null;
    run(sim, flat, 1500);
    assert.equal(sim.mission.spawnIndex, sim.mission.night.groups.length, 'night ' + night);
    assert.ok(sim.leaks > 0, 'night ' + night);
  }
});

test('it is kept between visits, and a broken save is no campaign', () => {
  const kept = {};
  const storage = { getItem: key => kept[key] || null, setItem: (key, value) => { kept[key] = value; } };
  assert.equal(loadCampaign(storage), null);
  const campaign = newCampaign(77);
  saveCampaign(storage, campaign);
  assert.deepEqual(loadCampaign(storage), campaign);
  kept[CAMPAIGN_KEY] = '{"v":1}';
  assert.equal(loadCampaign(storage), null);
});
