// What stands along the ground war's line (js/model/ground/nearby.js): it stays where it is, can be hit, and the lane feels it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { frontLineOf, hit, hotLanes, mendWar, nearby, newWar, stepWar } from '../../js/model/ground/index.js';
import { landOf } from '../../js/model/ground/land.js';
import { ARMOUR, THEM } from '../../js/model/ground/numbers.js';
import { FRONT_IDS, frontOf, lanesOf } from './ground-helpers.mjs';

const LAND = FRONT_IDS.filter(id => landOf(id).movable > 20);
/** A war at an hour when a lane is in the phase asked for: { war, id, hot }. */
function warWith(phase, side = 'them') {
  for (let seed = 1; seed < 40; seed++) {
    const war = newWar(seed);
    for (let h = 0; h < 120; h++) { stepWar(war, 1); for (const id of LAND) { const hot = hotLanes(war, id).find(one => one.side === side && one.phase === phase && !one.crossing && (phase === 'gathering' ? one.hoursLeft < 5 : one.hoursLeft > 6)); if (hot) return { war, id, hot }; } }
  }
  throw new Error('no attack in all those wars');
}

test('what is built stands where it stood when the player comes back, if the line has not moved', () => {
  const war = newWar(1), id = LAND[0];
  stepWar(war, 30);
  const [x, z] = frontLineOf(war, id)[100], before = nearby(war, id, x, z, 6000), at = frontOf(war, id).version;
  assert.ok(before.length > 30);
  assert.deepEqual(nearby(war, id, x, z, 6000), before);
  // a little way off, those that are near both are the same
  const others = new Map(nearby(war, id, x + 900, z, 6000).map(one => [one.id, one]));
  let same = 0;
  for (const one of before) if (others.has(one.id)) { assert.deepEqual(others.get(one.id), one); same += 1; }
  assert.ok(same > 25);
  // hours later: whoever is still there under the same name has not jumped
  stepWar(war, 3);
  const later = new Map(nearby(war, id, x, z, 6000).map(one => [one.id, one]));
  let kept = 0;
  for (const one of before) if (later.has(one.id) && one.piece && one.kind !== 'squad') { const now = later.get(one.id); assert.ok(Math.hypot(now.x - one.x, now.z - one.z) < 1, one.id); kept += 1; }
  assert.ok(kept > 10 || frontOf(war, id).version !== at);
});

test('an attack that gathers and goes forward can be seen, and moves on smoothly between the ticks', () => {
  const gathering = warWith('gathering'), attack = warWith('attacking');
  const of = ({ war, id, hot }) => nearby(war, id, hot.x, hot.z, 9000).filter(one => one.side === 'them' && /^(tank|ifv)/.test(one.kind) && /-(ta|if)1\d-/.test(one.id));
  assert.ok(of(gathering).length >= 3 && of(gathering).every(one => ['waiting', 'moving'].includes(one.state)));
  assert.ok(of(attack).some(one => ['moving', 'firing'].includes(one.state)));
  // half a minute of play is 4 minutes of the war: nothing drives faster than 20 m/s of play, or appears out of nowhere
  let moved = 0;
  for (let n = 0; n < 40; n++) {
    const before = new Map(of(attack).map(one => [one.id, one]));
    stepWar(attack.war, 1 / 15);
    if (!hotLanes(attack.war, attack.id).some(one => one.laneId === attack.hot.laneId && one.phase === 'attacking')) break;
    for (const one of of(attack)) { const was = before.get(one.id); if (!was) continue; const m = Math.hypot(one.x - was.x, one.z - was.z); assert.ok(m < 900, `${one.id} went ${m.toFixed(0)} m`); if (m > 20) moved += 1; }
  }
  assert.ok(moved > 0);
});

test('a tank that is hit enough burns, stays burnt where it is, and the lane is a tank short', () => {
  const { war, id, hot } = warWith('gathering'), lane = frontOf(war, id).lanes[hot.laneId];
  const tank = nearby(war, id, hot.x, hot.z, 9000).find(one => one.kind === 'tank-t72' && one.id.startsWith(`${hot.laneId}t-ta1`)), had = lane.side[THEM][ARMOUR];
  assert.ok(tank);
  assert.deepEqual(hit(war, id, tank.id, 100), { kind: 'tank-t72', side: 'them', destroyed: false });
  assert.equal(lane.side[THEM][ARMOUR], had);
  assert.deepEqual(hit(war, id, tank.id, 200), { kind: 'tank-t72', side: 'them', destroyed: true });
  assert.equal(lane.side[THEM][ARMOUR], Math.round((had - 1) * 1000) / 1000);
  assert.ok(lane.op.hurt > 1, 'and the attack feels it');
  assert.equal(hit(war, id, tank.id, 200).destroyed, false, 'it burns only once');
  const again = nearby(mendWar(JSON.parse(JSON.stringify(war))), id, hot.x, hot.z, 9000).find(one => one.id === tank.id);
  assert.equal(again.state, 'burnt');
  assert.equal(hit(war, id, 'nonsense', 5), null);
  assert.equal(hit(war, id, '999t-ta1-0', 5), null);
});

test('every kind it names is a model there is', () => {
  const kinds = new Set();
  for (let seed = 1; seed < 6; seed++) { const war = newWar(seed); stepWar(war, 40); for (const id of FRONT_IDS) for (const one of hotLanes(war, id)) for (const thing of nearby(war, id, one.x, one.z, 12000)) kinds.add(thing.kind); }
  assert.ok(kinds.size >= 8, [...kinds].join());
  for (const kind of kinds) assert.ok(existsSync(new URL(`../../js/model/actors/${kind}.js`, import.meta.url)), `js/model/actors/${kind}.js`);
});

test('without the map nothing is stood where the lanes know of water', () => {
  for (const id of FRONT_IDS) {
    const war = newWar(3), lanes = lanesOf(id);
    for (const [x, z] of frontLineOf(war, id).filter((p, i) => i % 15 === 7)) for (const one of nearby(war, id, x, z, 6000)) {
      const at = lanes.locate(one.x, one.z);
      if (at) assert.ok(lanes.ground[Math.min(lanes.count - 1, Math.floor(at.column / lanes.perLane))][Math.min(99, Math.max(0, Math.floor(at.step) + 50))].water <= 0.6, one.id);
    }
  }
});

test('of an attack only the vehicle that was hit is lost, however few there are', () => {
  for (const phase of ['gathering', 'attacking']) {
    const war = newWar(3);
    let hot;
    for (let q = 0; q < 2400 && !hot; q++) { stepWar(war, 0.25); hot = hotLanes(war, 'kharkiv').find(one => one.side === 'them' && one.phase === phase && !one.crossing && one.hoursLeft < 3); }
    const lane = war.fronts.find(front => front.id === 'kharkiv').lanes[hot.laneId];
    lane.side[1][1] = 4; lane.op.vehicles = phase === 'attacking' ? 4 : 0;
    const see = () => nearby(war, 'kharkiv', hot.x, hot.z, 14000).filter(one => one.id.startsWith(`${hot.laneId}t-`) && /-(ta|if)1\d-/.test(one.id));
    const before = see(), alive = before.filter(one => one.state !== 'burnt').map(one => one.id);
    assert.ok(alive.length >= 3, `${phase}: ${alive.length} vehicles`);
    for (const id of alive.slice(0, 2)) assert.equal(hit(war, 'kharkiv', id, 999).destroyed, true);
    const now = see();
    assert.deepEqual(now.map(one => one.id).sort(), before.map(one => one.id).sort(), phase);
    assert.deepEqual(now.filter(one => one.state !== 'burnt').map(one => one.id).sort(), alive.slice(2).sort(), phase);
  }
});
