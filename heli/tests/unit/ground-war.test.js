// The ground war's rules (js/model/ground/): the same war every time, saved and read back, supplies, the player's help, no collapse,
// and what it costs in time and size.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hasFront, heldByThem, hit, hotLanes, mendWar, nearby, newWar, newsOf, statusOf, stepWar } from '../../js/model/ground/index.js';
import { landOf } from '../../js/model/ground/land.js';
import { isOurs } from '../../js/model/ground/news.js';
import { weigh } from '../../js/model/ground/end.js';
import { vehiclesOf } from '../../js/model/ground/help.js';
import { MEN, SUPPLIES, THEM, US } from '../../js/model/ground/numbers.js';
import { FRONT_IDS, frontOf, goOn, goodPlayer, villagesLost } from './ground-helpers.mjs';

const text = war => JSON.stringify(war);
/** Whether two wars are the same, without printing thirty kilobytes when they are not. */
const same = (a, b, what) => { try { assert.deepEqual(JSON.parse(text(a)), JSON.parse(text(b))); } catch (error) { assert.fail(`${what}: they differ`); } };
const land = id => landOf(id).movable > 20;       // (a front that is mostly river has raids, and hardly loses or wins a village)
const LAND = FRONT_IDS.filter(land);

test('the same seed gives the same war, another seed another', () => {
  const run = seed => { const war = newWar(seed); for (let d = 0; d < 12; d++) stepWar(war, 24, 'kharkiv', d % 3 ? null : { lorries: [{ x: 0, z: 0, n: 3 }] }); return text(war); };
  assert.ok(run(5) === run(5));
  assert.ok(run(5) !== run(6));
});

test('an hour gives the same war in one step as in sixty, and as part of a long one', () => {
  const one = newWar(3), many = newWar(3), long = newWar(3);
  for (let h = 0; h < 100; h++) stepWar(one, 1);
  for (let m = 0; m < 6000; m++) stepWar(many, 1 / 60);
  stepWar(long, 100);
  assert.ok(Math.abs(many.hours - 100) < 1e-6);
  for (const war of [one, many, long]) war.hours = 100;       // (sixty sixtieths are not quite an hour in the clock itself)
  same(many, one, 'sixty steps an hour');
  same(long, one, 'one long step');
});

test('a war that was saved and mended goes on as if it had not been', () => {
  const war = newWar(8);
  for (let round = 0; round < 6; round++) {
    stepWar(war, 37.3, 'south', { attacks: [{ x: 20000, z: 5000, n: 2 }] });
    const line = nearby(war, 'kharkiv', 66000, 3000, 9000);
    if (line.length) hit(war, 'kharkiv', line[0].id, 500);
    const again = mendWar(JSON.parse(text(war)));
    same(again, war, 'mended');
    stepWar(war, 60); stepWar(again, 60);
    same(again, war, 'and gone on from there');
  }
});

test('mending: what cannot be a war is null, what is damaged is made whole', () => {
  for (const wrong of [null, undefined, 5, 'war', {}, { v: 1 }, { v: 1, hours: 3 }, { v: 1, hours: NaN, fronts: [] }, { v: 0, hours: 3, fronts: [] }, { v: 1, hours: -4, fronts: [] }]) assert.equal(mendWar(wrong), null);
  const war = newWar(2);
  stepWar(war, 300);
  const saved = JSON.parse(text(war));
  // a region that came later begins on its first day, one that is gone is dropped, the others are as they were
  const [first, second] = FRONT_IDS;
  const older = { ...saved, fronts: [{ ...saved.fronts[1] }, { id: 'atlantis', lanes: [] }] };
  const mended = mendWar(older);
  assert.deepEqual(mended.fronts.map(one => one.id), FRONT_IDS);
  same(frontOf(mended, second), frontOf(war, second), second);
  assert.ok(frontOf(mended, first).lanes.every(lane => lane.at === 0));
  // numbers that make no sense
  const broken = JSON.parse(text(war));
  broken.pool = 'none'; broken.news = [5, null, ['attack']]; broken.fronts[0].lanes[3] = { at: 'far', side: [[NaN, 1e9], null] }; broken.fronts[0].lanes[4].op = { side: 9 };
  broken.fronts[1].sites = 7; broken.fronts[1].taken = [1, 1, 1e6, 'x']; broken.fronts[1].hits = { a: 4 }; delete broken.fronts[1].seed;
  const whole = mendWar(broken);
  stepWar(whole, 200);
  for (const front of whole.fronts) for (const lane of front.lanes) { assert.ok(Number.isFinite(lane.at)); for (const row of lane.side) assert.ok(row.length === 7 && row.every(v => Number.isFinite(v) && v >= 0), row.join()); }
});

test('a lane without supplies stops attacking, then loses men, then ground', () => {
  for (const id of LAND) {
    const war = newWar(11), front = frontOf(war, id), own = landOf(id).list.find(one => !one.barred && one.ends[0] < -20 && one.ends[1] > 20 && one.index > 5), l = own.index, lane = front.lanes[l];
    const starve = hours => { let begun = 0; for (let h = 0; h < hours; h++) { lane.side[THEM][SUPPLIES] = 0; stepWar(war, 1); for (const one of newsOf(war)) if (one.regionId === id && one.laneId === l && one.side === 'them' && one.type === 'attack') begun += 1; } return begun; };
    const men = lane.side[THEM][MEN];
    assert.equal(starve(20), 0);
    assert.ok(lane.at >= -0.2 || lane.op, `${id}: no ground given up at first (${lane.at})`);
    assert.equal(starve(140), 0, `${id}: no attack without supplies`);
    assert.ok(lane.side[THEM][MEN] < men * 0.9, `${id}: men lost`);
    assert.ok(lane.at < -1, `${id}: ground lost (${lane.at})`);
  }
});

test('burnt lorries starve the lanes ahead of them; a dump that is gone, all it feeds', () => {
  for (const id of LAND) {
    const quiet = newWar(4), burnt = newWar(4), dumped = newWar(4), { list, lanes } = landOf(id), own = list[Math.floor(list.length / 2)], dump = lanes.sites[own.dump.index];
    for (let h = 0; h < 48; h++) { stepWar(quiet, 1, id); stepWar(burnt, 1, id, { lorries: [{ x: own.x, z: own.z, n: 0.5 }] }); stepWar(dumped, 1, id, h ? null : { dumps: [{ x: dump.x, z: dump.z, hours: 48 }] }); }
    const has = (war, l) => frontOf(war, id).lanes[l].side[THEM][SUPPLIES], fed = list.filter(one => one.dump.index === own.dump.index).map(one => one.index);
    const mean = war => fed.reduce((sum, l) => sum + has(war, l), 0) / fed.length;
    assert.ok(has(burnt, own.index) < has(quiet, own.index) - 0.15, `${id}: ${has(burnt, own.index)} of ${has(quiet, own.index)}`);
    assert.ok(mean(dumped) < mean(quiet) - 0.12, `${id}: ${mean(dumped)} of ${mean(quiet)}`);
  }
});

test('the player turns a losing front: attacks are broken up, and less is lost, or some of it won back', () => {
  for (const id of LAND) {
    let alone = 0, helped = 0, broken = 0;
    for (let seed = 1; seed <= 5; seed++) {
      alone += villagesLost(goOn(newWar(seed), id, 24 * 30));
      const war = newWar(seed), news = goOn(war, id, 24 * 30, goodPlayer(war, id));
      helped += villagesLost(news);
      broken += news.filter(one => one.type === 'stopped' && one.byPlayer).length;
    }
    assert.ok(broken > 30, `${id}: ${broken} broken up`);
    assert.ok(helped < alone / 2, `${id}: ${helped} lost with help, ${alone} without`);
  }
});

test('one attack broken up from the air comes to nothing where it would have won', () => {
  let won = 0, wonShot = 0;
  for (let seed = 1; seed <= 24; seed++) for (const shoot of [false, true]) {
    const id = LAND[seed % LAND.length], war = newWar(seed);
    let target = null, gained = 0;
    for (let h = 0; h < 90; h++) {
      const now = hotLanes(war, id).find(one => one.side === 'them' && one.phase === 'attacking' && !one.crossing && (!target || one.laneId === target.laneId));
      target ||= now;
      stepWar(war, 1, id, shoot && now ? { attacks: [{ x: now.x, z: now.z, n: 2 }] } : null);
      for (const one of newsOf(war)) if (target && one.regionId === id && one.laneId === target.laneId && one.type === 'gained' && one.side === 'them') gained = 1;
    }
    if (shoot) wonShot += gained; else won += gained;
  }
  assert.ok(won >= 5 && wonShot <= won / 3, `${won} won untouched, ${wonShot} under fire`);
});

test('with a player who does nothing the war is lost in about a month, and not before three weeks; nowhere does the line run away', () => {
  const lost = Object.fromEntries(FRONT_IDS.map(id => [id, 0]));
  // (three of our plants and yards are hit by drones every night when nobody stops them)
  // (and a pilot who only stands there goes to the next front when one has fallen)
  const hitAt = (id, d) => {
    const all = landOf(id).lanes.sites.filter(one => ['power', 'port', 'works'].includes(one.kind)), night = [0, 1, 2].map(k => ({ ...all[(d * 3 + k) % all.length], hours: 30 }));
    return { powerDown: night.filter(one => one.kind === 'power'), yardsDown: night.filter(one => one.kind !== 'power') };
  };
  let days = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const war = newWar(seed);
    let hot = 0, most = 0, d = 0;
    for (; d < 90 && !war.over; d++) {
      const here = war.fronts.find(front => !front.over).id;
      stepWar(war, 24, here, hitAt(here, d));
      for (const one of newsOf(war)) lost[one.regionId] += one.type === 'villageLost' ? 1 : one.type === 'villageTaken' ? -1 : 0;
      for (const id of FRONT_IDS) { const n = hotLanes(war, id).length; hot += n / FRONT_IDS.length; most = Math.max(most, n); }
    }
    days += d / 10;
    assert.ok(war.over && war.over[0] === 1 && d >= 21, `seed ${seed}: ${war.over} after ${d} days`);
    assert.ok(hot / d > 1 && hot / d < 5 && most <= 6, `seed ${seed}: ${(hot / d).toFixed(1)} lanes hot, ${most} at most`);
    for (const front of war.fronts) {
      const { list } = landOf(front.id), at = list.map(own => front.lanes[own.index].at);
      assert.ok(Math.max(...at) < 26, `${front.id} seed ${seed}: ${Math.max(...at)} steps deep`);
      assert.ok(at.reduce((sum, v) => sum + v, 0) / at.length < 6, `${front.id} seed ${seed}: the whole line has gone back too far`);
    }
  }
  assert.ok(days < 45, `${days} days`);
  for (const id of FRONT_IDS) { const week = lost[id] / 10 / days * 7; assert.ok(week < 3.2 && (!land(id) || week > 0.5), `${id}: ${week.toFixed(2)} villages a week`); }
});

test('a front that is won or has fallen stays so: its line stands still, a save keeps it, and two of three end the war', () => {
  for (const [balance, winner] of [[99.99, 0], [-99.99, 1]]) {
    const war = newWar(4), [first, second, third] = war.fronts;
    stepWar(war, 48);
    newsOf(war);
    first.balance = balance;
    first.sites.forEach((row, i) => { if (isOurs(landOf(first.id).lanes.sites[i].kind) === (winner === 1)) row[0] = 1e6; });
    stepWar(war, 24, first.id);
    assert.deepEqual(first.over[0], winner);
    assert.equal(war.over, undefined);
    assert.ok(newsOf(war).some(one => one.type === 'frontOver' && one.side === (winner ? 'them' : 'us') && one.regionId === first.id));
    assert.equal(hotLanes(war, first.id).length, 0);
    const line = text(first.lanes), again = mendWar(JSON.parse(text(war)));
    same(again, war, 'mended');
    stepWar(war, 24 * 6, second.id); stepWar(again, 24 * 6, second.id);
    same(again, war, 'and gone on');
    assert.equal(text(first.lanes), line);
    second.balance = balance;
    second.sites.forEach((row, i) => { if (isOurs(landOf(second.id).lanes.sites[i].kind) === (winner === 1)) row[0] = 1e6; });
    stepWar(war, 24, second.id);
    assert.equal(war.over[0], winner);
    assert.equal(third.over, undefined);
    const status = statusOf(mendWar(JSON.parse(text(war))));
    assert.equal(status.over.side, winner ? 'them' : 'us');
    const last = text(third.lanes);
    stepWar(war, 200, third.id);
    assert.equal(text(third.lanes), last, 'the war is over everywhere');
  }
});

test('an end cannot be undone: not by a fight in the same tick, by help, by a hit or by a damaged save', () => {
  const war = newWar(4), [first, second, third] = war.fronts;
  stepWar(war, 30, first.id);
  first.balance = 100;
  weigh(first, -5);
  assert.equal(first.balance, 100);
  first.balance = 80;
  first.over = [0, 20];
  second.over = [0, 25];
  const enemy = nearby(war, first.id, landOf(first.id).list[10].x, landOf(first.id).list[10].z, 20000).find(one => one.side === 'them' && one.kind !== 'trench'), lanes = text(first.lanes);
  assert.ok(enemy);
  assert.equal(hit(war, first.id, enemy.id, 1e4), null);
  stepWar(war, 0, first.id, { vehicles: [{ x: enemy.x, z: enemy.z, n: 5 }] });
  assert.equal(text(first.lanes), lanes);
  // the war's end is what its fronts say, whatever stands in the save
  assert.deepEqual(mendWar(JSON.parse(text(war))).over, [0, 25]);
  delete second.over;
  third.told = -99;
  const mended = mendWar({ ...JSON.parse(text(war)), over: [1, 3] });
  assert.equal(mended.over, undefined);
  assert.equal(mended.fronts[2].told, 0);
  third.told = { toString: 0 };
  assert.equal(mendWar(JSON.parse(text(war))).fronts[2].told, 0);
});

test('good play wins a front in the time in which none loses it, and wearing out is told once until it is better', () => {
  for (const id of FRONT_IDS) {
    const war = newWar(6), help = goodPlayer(war, id), { launch, dumps } = { launch: landOf(id).lanes.sites.filter(one => one.kind === 'launch'), dumps: landOf(id).lanes.sites.filter(one => one.kind === 'dump') };
    const front = frontOf(war, id), told = [];
    for (let h = 0; h < 24 * 40 && !front.over; h++) {
      const extra = h % 24 === 12 ? { launchers: [{ ...launch[(h / 24 | 0) % launch.length], hours: 30 }], dumps: [{ ...dumps[(h / 24 | 0) % dumps.length], hours: 30 }] } : null;
      stepWar(war, 1, id, { ...help(h), ...extra });
      told.push(...newsOf(war).filter(one => one.type === 'wornOut' && one.regionId === id).map(one => one.side + one.by));
    }
    assert.ok(front.over && front.over[0] === 0, `${id}: ${front.balance}`);
    assert.deepEqual(told.filter(one => one.startsWith('them')).slice(0, 2), ['them50', 'them80'], id);
    assert.ok(told.length <= 4, told.join());
  }
});

test('in the fronts the player is not at the war goes on, and all draw on the same reserves', () => {
  const war = newWar(9), pool = text(war.pool);
  stepWar(war, 72, FRONT_IDS[0]);
  const seen = new Set(newsOf(war).map(one => one.regionId));
  assert.deepEqual([...seen].sort(), [...FRONT_IDS].sort());
  assert.notEqual(text(war.pool), pool);
  assert.ok(war.pool[US].every(v => v >= 0) && war.pool[THEM].every(v => v >= 0));
  // with nothing in reserve an attack is not made stronger, and fewer win
  const wins = empty => { let n = 0; for (let seed = 1; seed <= 6; seed++) { const one = newWar(seed); for (let h = 0; h < 480; h++) { if (empty) one.pool[THEM] = [0, 0]; stepWar(one, 1); } n += newsOf(one).length ? one.fronts.reduce((sum, front) => sum + front.taken.length, 0) : 0; } return n; };
  assert.ok(wins(true) < wins(false));
});

test('news is data, oldest first, and taken out once', () => {
  const war = newWar(1);
  stepWar(war, 24 * 20);
  const news = newsOf(war);
  assert.ok(news.length > 20);
  assert.deepEqual(newsOf(war), []);
  news.forEach((one, i) => {
    assert.ok(typeof one.type === 'string' && hasFront(one.regionId) && Number.isInteger(one.laneId) && Number.isFinite(one.at) && ['us', 'them'].includes(one.side));
    assert.ok(one.place && Number.isFinite(one.place.x) && Number.isFinite(one.place.z));
    if (i) assert.ok(one.at >= news[i - 1].at);
  });
  // every village that changed hands is on the side it is said to be on
  const last = new Map(news.filter(one => one.type.startsWith('village')).map(one => [one.regionId + one.place.name + one.place.x, one]));
  for (const one of last.values()) assert.equal(heldByThem(war, one.regionId, one.place.x, one.place.z), one.type === 'villageLost', one.place.name);
});

test('a base is threatened as the line comes near, lost when it is there, and comes back after it has gone', () => {
  const id = LAND[0], war = newWar(1), front = frontOf(war, id), { list, lanes } = landOf(id);
  // the forward base or rearm point nearest to the line, and the lane it lies on
  const bases = lanes.sites.filter(site => ['farp', 'point'].includes(site.kind)).map(site => ({ site, at: lanes.locate(site.x, site.z) })).filter(one => one.at && one.at.step > 11 && one.at.step < 30).sort((a, b) => a.at.step - b.at.step);
  const { site, at } = bases[0], l = Math.min(list.length - 1, Math.floor(at.column / lanes.perLane));
  const push = goal => { for (const k of [l - 1, l, l + 1]) if (front.lanes[k]) { const lane = front.lanes[k]; lane.op = undefined; lane.shown ??= lane.at; lane.at = goal; } const out = []; for (let h = 0; h < 2; h++) { stepWar(war, 0.5); out.push(...newsOf(war).filter(one => one.site === site.id)); } return out.map(one => one.type); };
  push(0);
  assert.deepEqual(push(Math.round(at.step - 7)), ['baseThreatened']);
  assert.deepEqual(push(Math.round(at.step - 1)), ['baseLost']);
  const back = push(0);
  assert.deepEqual(back, ['baseBack']);
});

test('the size and the speed', () => {
  const war = newWar(7);
  let most = 0;
  for (let d = 0; d < 60; d++) { stepWar(war, 24, 'south', { attacks: [{ x: 0, z: 0 }] }); most = Math.max(most, text(war).length); }
  // (with every hit it can remember)
  for (const id of FRONT_IDS) { const { x, z } = landOf(id).list[4]; for (const one of nearby(war, id, x, z, 20000)) hit(war, id, one.id, 5); }
  most = Math.max(most, text(war).length);
  assert.ok(most <= 30 * 1024, `${most} bytes`);
  const time = work => { const t0 = performance.now(); work(); return performance.now() - t0; };
  const hour = Math.min(...[0, 1, 2, 3, 4].map(() => time(() => { for (let h = 0; h < 40; h++) stepWar(war, 1); }) / 40)), away = Math.min(...[0, 1, 2].map(() => time(() => stepWar(war, 200))));
  assert.ok(hour < 2, `${hour.toFixed(2)} ms an hour`);
  assert.ok(away < 500, `${away.toFixed(0)} ms for 200 hours`);
  const [id] = LAND, { worldWM, worldHM } = landOf(id).lanes;
  heldByThem(war, id, 0, 0);
  const asked = time(() => { for (let i = 0; i < 20000; i++) heldByThem(war, id, (i * 7919) % worldWM - worldWM / 2, (i * 104729) % worldHM - worldHM / 2); });
  assert.ok(asked < 60, `${asked.toFixed(1)} ms for 20,000 questions`);
});
test('no strip over the water is there for good', () => {
  const war = newWar(1), since = new Map();
  let longest = 0;
  for (let day = 0; day < 400; day++) {
    stepWar(war, 24, FRONT_IDS[0]);
    for (const front of war.fronts) front.lanes.forEach((lane, l) => {
      const key = front.id + l;
      if (!lane.head) since.delete(key); else if (!since.has(key)) since.set(key, day); else longest = Math.max(longest, day - since.get(key));
    });
  }
  assert.ok(longest < 150, String(longest));
});
test('an attack that loses more than half of its vehicles while it gathers is called off, and no luck is beyond what a save keeps', () => {
  let called = 0, asked = 0;
  for (let seed = 1; seed < 30; seed++) {
    const war = newWar(seed), id = FRONT_IDS[seed % FRONT_IDS.length];
    let hot = null;
    for (let h = 0; h < 200 && !hot; h++) { stepWar(war, 1, id); hot = hotLanes(war, id).find(one => one.side === 'them' && one.phase === 'gathering' && !one.crossing && one.hoursLeft < 4 && one.hoursLeft > 1 && one.vehicles >= 3); }
    if (!hot) continue;
    const seen = nearby(war, id, hot.x, hot.z, 9000).filter(one => one.side === 'them' && one.id.startsWith(hot.laneId + 't-') && /-(ta|if)1\d-/.test(one.id));
    const enough = Math.floor(hot.vehicles / 2) + 1, { op } = frontOf(war, id).lanes[hot.laneId];
    if (seen.length < enough) continue;
    seen.slice(0, enough).forEach((one, n) => {
      if (n === enough - 1) { stepWar(war, 0.25, id); assert.equal(frontOf(war, id).lanes[hot.laneId].op, op, 'half is not enough'); }
      hit(war, id, one.id, 1e4);
      assert.equal(hotLanes(war, id).find(lane => lane.laneId === hot.laneId).vehicles, hot.vehicles - n - 1);
    });
    assert.deepEqual(mendWar(JSON.parse(JSON.stringify(war))).fronts.find(front => front.id === id).lanes[hot.laneId].op, op);
    stepWar(war, 0.25, id);
    asked++;
    if (!frontOf(war, id).lanes[hot.laneId].op) called++;
  }
  assert.ok(asked >= 5 && called === asked, `${called} of ${asked}`);
  const war = newWar(1);
  let far = 0;
  for (let h = 0; h < 200; h++) {
    stepWar(war, 1, FRONT_IDS[0], { vehicles: hotLanes(war, FRONT_IDS[0]).flatMap(({ x, z }) => Array(5).fill({ x, z, n: 9 })) });
    for (const front of war.fronts) for (const { op } of front.lanes) if (op) far = Math.max(far, op.luck, 1 / op.luck);
  }
  assert.ok(far <= 10, String(far));
});
test('the map counts the vehicles of an attack that stand there, whoever burnt the others', () => {
  let compared = 0;
  for (let seed = 1; seed < 12; seed++) {
    const war = newWar(seed), id = FRONT_IDS[seed % FRONT_IDS.length];
    let shot = 0;
    for (let h = 0; h < 60; h += 0.5) {
      stepWar(war, 0.5, id);
      for (const hot of hotLanes(war, id).filter(one => one.side === 'them' && !one.crossing && one.vehicles > 1)) {
        const { op } = frontOf(war, id).lanes[hot.laneId], all = nearby(war, id, hot.x, hot.z, 14000).filter(one => new RegExp(`^${hot.laneId}t-(ta|if)1\\d-`).test(one.id)), alive = all.filter(one => one.state !== 'burnt');
        if (op.phase && op.whole - op.left > 1 && alive.length && shot++ % 3 === 0) { hit(war, id, alive[0].id, 1e4); continue; }
        // (once all of them have come up: what the fighting burns is only seen burnt where it got to)
        if (!op.phase || op.whole - op.left < 4.5 || all.length < vehiclesOf(frontOf(war, id).lanes[hot.laneId]).had) continue;
        assert.equal(hot.vehicles, alive.length, `${id} ${seed} ${h}: ${hot.vehicles} said, ${alive.length} there of ${all.length}`);
        compared++;
      }
    }
  }
  assert.ok(compared > 10, String(compared));
});
test('what the player destroyed of an attack stays destroyed until it is over, a save in between or not', () => {
  let war = newWar(1), was = null;
  const id = 'kharkiv', lane = () => frontOf(war, id).lanes[11], column = () => { const [hot] = hotLanes(war, id).filter(one => one.laneId === 11); return nearby(war, id, hot.x, hot.z, 14000).filter(one => /^11t-(ta|if)1\d-/.test(one.id)); };
  while (!was) { stepWar(war, 0.25, id); if (lane().op && lane().op.side === 1 && column().length >= 5) was = lane().op.begun; }
  const names = column().slice(0, 2).map(one => one.id);
  for (const name of names) assert.ok(hit(war, id, name, 1e4).destroyed);
  let hours = 0;
  for (; lane().op && lane().op.begun === was; hours += 0.5) {
    const seen = column().filter(one => names.includes(one.id));
    assert.ok(seen.every(one => one.state === 'burnt'), 'after ' + hours);
    assert.equal(hit(war, id, names[0], 1e4).destroyed, false);
    war = mendWar(JSON.parse(JSON.stringify(war)));
    stepWar(war, 0.5, id);
  }
  assert.ok(hours > 14, String(hours));
});
