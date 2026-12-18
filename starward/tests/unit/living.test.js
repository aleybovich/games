// The living galaxy: powers, wars, pirates, markets that remember, standing and the news.
import test from 'node:test';
import assert from 'node:assert/strict';
import { genGalaxy, sysDist, eventAt, EVENT_SPAN_DAYS } from '../../js/model/galaxy.js';
import { GOODS, GOOD_INDEX, marketFor, quote, affordable, movedFactor, bestCargoes } from '../../js/model/economy.js';
import {
  factionsOf, neighboursOf, newWorld, advanceWorld, ownerOf, siegeAt, atWar, holdings, conditionAt, piracyAt, piracyTrend,
  standing, repOf, movedAt, marketTerms, recordTrade, recordKill, recordSmuggling, recordContract, newsFor,
  FACTIONS_PER_GALAXY, NEIGHBOUR_LY, UNCLAIMED, STANDINGS,
} from '../../js/model/living.js';
import { newCareer, reviveCareer } from '../../js/model/career.js';

const galaxy = genGalaxy(0);
const clone = value => JSON.parse(JSON.stringify(value));

test('every galaxy has five powers with their own names, colours and capitals, and space nobody holds', () => {
  for (const index of [0, 1, 2, 5]) {
    const g = genGalaxy(index), factions = factionsOf(g);
    assert.equal(factions.length, FACTIONS_PER_GALAXY + 1);
    assert.equal(factions[UNCLAIMED].id, UNCLAIMED);
    const real = factions.slice(1);
    assert.equal(new Set(real.map(f => f.name)).size, FACTIONS_PER_GALAXY);
    assert.equal(new Set(real.map(f => f.color)).size, FACTIONS_PER_GALAXY);
    assert.equal(new Set(real.map(f => f.capital)).size, FACTIONS_PER_GALAXY);
    const world = newWorld(g, 1);
    const held = holdings(world);
    assert.ok(held[UNCLAIMED] > 20, 'the lawless and the far rim belong to nobody');
    for (const faction of real) {
      assert.equal(ownerOf(world, faction.capital), faction.id);
      assert.ok(held[faction.id] >= 6, `${faction.name} holds ${held[faction.id]} systems in galaxy ${index}`);
    }
  }
  assert.equal(factionsOf(galaxy), factionsOf(galaxy), 'and they are the same every time');
});

test('neighbours are the systems within one tank of fuel', () => {
  const near = neighboursOf(galaxy);
  assert.equal(near.length, galaxy.systems.length);
  for (const i of [0, 17, 150]) for (const j of near[i]) assert.ok(sysDist(galaxy.systems[i], galaxy.systems[j]) <= NEIGHBOUR_LY && i !== j);
});

test('a new world already has a past, and the same days always tell the same story', () => {
  const a = newWorld(galaxy, 1), b = newWorld(galaxy, 1);
  assert.deepEqual(a, b);
  assert.ok(a.news.length >= 3, 'there is news on the first day');
  advanceWorld(a, galaxy, 80);
  for (let day = 2; day <= 80; day++) advanceWorld(b, galaxy, day);
  assert.deepEqual(a, b, 'however the days are stepped');
  assert.equal(a.day, 80);
  assert.doesNotThrow(() => JSON.stringify(a));
  assert.deepEqual(clone(a), a, 'and it survives being saved');
});

test('over a year the map changes hands, but no power is wiped out and no capital falls', () => {
  for (const index of [0, 1, 2, 3]) {
    const g = genGalaxy(index), factions = factionsOf(g), world = newWorld(g, 1);
    const before = world.owner.slice();
    let warDays = 0;
    const kinds = new Set();
    for (let day = 2; day <= 365; day++) {
      advanceWorld(world, g, day);
      if (world.wars.length) warDays++;
      for (const item of world.news) kinds.add(item.kind);
      for (const siege of world.sieges) {
        assert.ok(atWar(world, siege.by, ownerOf(world, siege.sys)), 'only enemies blockade each other');
        assert.ok(!factions.some(f => f.capital === siege.sys), 'capitals are never blockaded');
      }
    }
    const changed = world.owner.filter((id, i) => id !== before[i]).length;
    assert.ok(changed >= 8, `${changed} systems changed hands in galaxy ${index}`);
    assert.ok(warDays > 60 && warDays < 340, `there was war on ${warDays} days of the year: neither endless peace nor endless war`);
    for (const kind of ['war', 'siege', 'peace']) assert.ok(kinds.has(kind), `the year saw a ${kind}`);
    const held = holdings(world);
    for (const faction of factions.slice(1)) {
      assert.equal(ownerOf(world, faction.capital), faction.id);
      assert.ok(held[faction.id] >= 3, `${faction.name} still holds ${held[faction.id]}`);
    }
    assert.ok(world.news.length <= 40);
    assert.ok(JSON.stringify(world).length < 20000, 'the saved state stays small');
  }
});

/** A world with a blockade under way, and the blockaded system. */
function worldWithSiege() {
  const world = newWorld(galaxy, 1);
  for (let day = 2; day < 400 && !world.sieges.length; day++) advanceWorld(world, galaxy, day);
  assert.ok(world.sieges.length, 'a blockade begins sooner or later');
  return { world, siege: world.sieges[0] };
}

test('a blockaded system is short of everything and pays a fortune for arms', () => {
  const { world, siege } = worldWithSiege();
  const system = galaxy.systems[siege.sys];
  const condition = conditionAt(world, galaxy, siege.sys, world.day);
  assert.equal(condition.siege, true);
  assert.equal(condition.by, siege.by);
  assert.match(condition.desc, new RegExp(factionsOf(galaxy)[siege.by].name));
  const calm = marketFor(galaxy, system, world.day, { event: null });
  const under = marketFor(galaxy, system, world.day, marketTerms(world, galaxy, siege.sys, world.day));
  assert.ok(under[GOOD_INDEX.weapons].sell > calm[GOOD_INDEX.weapons].sell * 1.5);
  assert.ok(under[GOOD_INDEX.grain].qty <= calm[GOOD_INDEX.grain].qty);
  assert.ok(piracyAt(world, galaxy, siege.sys, world.day) > piracyAt({ ...world, sieges: [] }, galaxy, siege.sys, world.day));
});

test('the player can decide a blockade: guns for the garrison hold it, guns on the garrison break it', () => {
  const outcome = act => {
    const { world, siege } = worldWithSiege();
    const holder = ownerOf(world, siege.sys);
    act(world, siege);
    advanceWorld(world, galaxy, siege.until + 1);
    return { fell: ownerOf(world, siege.sys) === siege.by, world, siege, holder };
  };
  let held = 0, fell = 0;
  // the roll of the dice still counts, so try each side of it on several days' worth of luck
  const helped = outcome((world, siege) => { for (let n = 0; n < 5; n++) recordKill(world, galaxy, siege.sys, 'navy', world.day, siege.by); });
  assert.equal(helped.siege.tilt, -0.4);
  assert.ok(repOf(helped.world, helped.holder) > 10, 'the defenders are grateful');
  assert.ok(repOf(helped.world, helped.siege.by) < -20, 'the attackers are not');
  const betrayed = outcome((world, siege) => { for (let n = 0; n < 5; n++) recordKill(world, galaxy, siege.sys, 'police', world.day); });
  assert.equal(betrayed.siege.tilt, 0.4);
  assert.ok(repOf(betrayed.world, betrayed.holder) < -50);
  // across many blockades, a helped garrison holds far more often than a betrayed one
  for (const index of [0, 1, 2, 3]) {
    const g = genGalaxy(index);
    for (const tilt of [-0.4, 0.4]) {
      const world = newWorld(g, 1);
      const seen = new Set();
      for (let day = 2; day <= 500; day++) {
        advanceWorld(world, g, day);
        for (const siege of world.sieges) { siege.tilt = tilt; seen.add(siege.sys + ':' + siege.since); }
        for (const item of world.news) if (item.day === day && (item.kind === 'fall' || item.kind === 'held')) (item.kind === 'fall' ? (tilt > 0 ? fell++ : 0) : (tilt < 0 ? held++ : 0));
      }
    }
  }
  assert.ok(held > 15 && fell > 15, `helped garrisons held ${held} times, betrayed ones fell ${fell} times`);
});

test('with the player on one side, most blockades go that way', () => {
  const tally = tilt => {
    let falls = 0, total = 0;
    for (const index of [0, 1, 2, 3]) {
      const g = genGalaxy(index), world = newWorld(g, 1);
      for (let day = 2; day <= 400; day++) {
        advanceWorld(world, g, day);
        for (const siege of world.sieges) siege.tilt = tilt;
        for (const item of world.news) if (item.day === day && (item.kind === 'fall' || item.kind === 'held')) { total++; if (item.kind === 'fall') falls++; }
      }
    }
    return falls / total;
  };
  const defended = tally(-0.4), left = tally(0), attacked = tally(0.4);
  assert.ok(defended < left - 0.2 && left < attacked - 0.2, `systems fall ${Math.round(defended * 100)}% / ${Math.round(left * 100)}% / ${Math.round(attacked * 100)}% of the time: defended / left alone / attacked`);
});

test('markets remember: selling floods a market, buying drains it, and both recover in a week or two', () => {
  const world = newWorld(galaxy, 1), sys = world.owner.findIndex(id => id !== UNCLAIMED);
  const system = galaxy.systems[sys], day = world.day, k = GOOD_INDEX.grain;
  const terms = () => marketTerms(world, galaxy, sys, world.day);
  const before = marketFor(galaxy, system, day, terms())[k];
  recordTrade(world, galaxy, sys, k, 40, 40 * before.sell, day);
  const flooded = marketFor(galaxy, system, day, terms())[k];
  assert.ok(flooded.sell < before.sell * 0.85, `the price fell from ${before.sell} to ${flooded.sell}`);
  assert.equal(flooded.qty, before.qty + 40, 'and the grain is on the shelves');
  assert.equal(flooded.moved, 40);
  recordTrade(world, galaxy, sys, k, -40, 0, day);
  assert.equal(marketFor(galaxy, system, day, terms())[k].price, before.price, 'buying it back puts the price where it was');
  recordTrade(world, galaxy, sys, k, -30, 0, day);
  const drained = marketFor(galaxy, system, day, terms())[k];
  assert.ok(drained.price > before.price * 1.1 && drained.qty <= Math.max(0, before.qty - 30) + 0.5);
  // days pass (the base price wobbles by the day, so compare what the player did, not the price itself)
  advanceWorld(world, galaxy, day + 4);
  const fading = movedAt(world, sys, world.day)[k];
  assert.ok(fading < -10 && fading > -20, `after four days ${fading.toFixed(1)} t of the 30 are still felt`);
  advanceWorld(world, galaxy, day + 30);
  assert.equal(movedAt(world, sys, world.day), null, 'after a month it is forgotten');
  assert.equal(world.markets[sys], undefined);
});

test('there is no money in buying and selling back, however it is sliced', () => {
  const world = newWorld(galaxy, 1);
  for (const sys of [3, 40, 111, 200]) {
    const system = galaxy.systems[sys], opts = marketTerms(world, galaxy, sys, world.day);
    for (const k of [GOOD_INDEX.grain, GOOD_INDEX.machinery, GOOD_INDEX.gold]) {
      for (const tonnes of [1, 10, 35]) {
        const cost = quote(galaxy, system, world.day, opts, k, tonnes, 'buy');
        const moved = (opts.moved || new Array(GOODS.length).fill(0)).slice();
        moved[k] -= tonnes;
        const back = quote(galaxy, system, world.day, { ...opts, moved }, k, tonnes, 'sell');
        assert.ok(back < cost, `${GOODS[k].n} x${tonnes} at system ${sys}: bought for ${cost}, sold back for ${back}`);
        // and the reverse: selling, then buying the same tonnes back, costs more than was paid
        const paid = quote(galaxy, system, world.day, opts, k, tonnes, 'sell');
        const sold = (opts.moved || new Array(GOODS.length).fill(0)).slice();
        sold[k] += tonnes;
        assert.ok(quote(galaxy, system, world.day, { ...opts, moved: sold }, k, tonnes, 'buy') > paid);
      }
    }
  }
  // each tonne of a big purchase costs more than the last
  const system = galaxy.systems[40], opts = marketTerms(world, galaxy, 40, world.day), k = GOOD_INDEX.grain;
  const one = quote(galaxy, system, world.day, opts, k, 1, 'buy');
  assert.ok(quote(galaxy, system, world.day, opts, k, 40, 'buy') > one * 40);
  const most = affordable(galaxy, system, world.day, opts, k, one * 10 + 5, 100);
  assert.ok(most.tonnes <= 10 && most.tonnes >= 8 && most.total <= one * 10 + 5);
  assert.equal(affordable(galaxy, system, world.day, opts, k, 1e9, 7).tonnes, 7);
  assert.ok(movedFactor(40) < 1 && movedFactor(-40) > 1 && movedFactor(0) === 1);
  assert.ok(movedFactor(1e6) >= 0.6 && movedFactor(-1e6) <= 1.5, 'a price only moves so far');
});

/** A system in trouble that wants some good, and that good, on the world's own day. */
function troubleSomewhere(world, wantedKind) {
  for (let day = world.day; day < world.day + 60; day++) {
    for (const system of galaxy.systems) {
      const event = eventAt(galaxy.index, system.i, day);
      if (!event || siegeAt(world, system.i)) continue;
      if (wantedKind === 'raids' ? event.id === 'raids' : (event.id === 'famine' || event.id === 'epidemic')) return { day, system, event };
    }
  }
  throw new Error('no such trouble in sixty days');
}

test('bring a troubled world what it is crying out for and the trouble ends, with thanks', () => {
  const world = newWorld(galaxy, 1);
  const { day, system, event } = troubleSomewhere(world, 'shortage');
  advanceWorld(world, galaxy, day);
  const owner = ownerOf(world, system.i);
  const k = GOOD_INDEX[Object.keys(event.price).find(id => event.price[id] > 1.2)];
  assert.equal(conditionAt(world, galaxy, system.i, day).id, event.id);
  assert.deepEqual(recordTrade(world, galaxy, system.i, k, 10, 500, day), [], 'ten tonnes is a start');
  assert.deepEqual(recordTrade(world, galaxy, system.i, GOOD_INDEX.gold, 30, 500, day).filter(o => o.kind === 'relief'), [], 'gold feeds nobody');
  const outcomes = recordTrade(world, galaxy, system.i, k, 14, 700, day);
  const relief = outcomes.find(o => o.kind === 'relief');
  assert.ok(relief && relief.bonus >= 250, 'the council pays a bonus');
  assert.equal(conditionAt(world, galaxy, system.i, day), null, 'the trouble is over');
  assert.equal(world.news[0].you, true);
  assert.match(world.news[0].text, new RegExp(system.name));
  if (owner) assert.equal(repOf(world, owner), 8);
  // prices come back down at once, and it is not paid twice
  assert.deepEqual(recordTrade(world, galaxy, system.i, k, 30, 500, day).filter(o => o.kind === 'relief'), []);
  // the next trouble there, another time, is a new one
  const later = (Math.floor(day / EVENT_SPAN_DAYS) + 1) * EVENT_SPAN_DAYS;
  advanceWorld(world, galaxy, later);
  assert.deepEqual(conditionAt(world, galaxy, system.i, later), eventAt(galaxy.index, system.i, later));
});

test('pirates: your guns quiet a system, the survivors move next door, and it all drifts back', () => {
  const world = newWorld(galaxy, 1);
  const sys = galaxy.systems.findIndex(s => s.gov === 2 && !siegeAt(world, s.i) && !eventAt(galaxy.index, s.i, 1) && neighboursOf(galaxy)[s.i].length >= 2);
  const day = world.day, before = piracyAt(world, galaxy, sys, day);
  const aroundBefore = neighboursOf(galaxy)[sys].reduce((sum, j) => sum + piracyAt(world, galaxy, j, day), 0);
  assert.equal(piracyTrend(world, sys, day), 'steady');
  let announced = null;
  for (let n = 0; n < 6; n++) announced = recordKill(world, galaxy, sys, 'pirate', day).find(o => o.kind === 'lanes') || announced;
  assert.ok(piracyAt(world, galaxy, sys, day) < before - 0.25, 'six kills make the lanes much safer');
  assert.equal(piracyTrend(world, sys, day), 'falling');
  assert.ok(announced, 'and the traders notice');
  assert.equal(world.news[0].kind, 'lanes');
  const aroundAfter = neighboursOf(galaxy)[sys].reduce((sum, j) => sum + piracyAt(world, galaxy, j, day), 0);
  assert.ok(aroundAfter > aroundBefore, 'the systems around are a little worse off');
  for (let n = 0; n < 40; n++) recordKill(world, galaxy, sys, 'pirate', day);
  assert.ok(piracyAt(world, galaxy, sys, day) >= before - 0.46, 'there is a limit to how quiet it gets');
  advanceWorld(world, galaxy, day + 40);
  assert.ok(Math.abs(piracyAt(world, galaxy, sys, world.day) - before) < 0.12 || siegeAt(world, sys) || conditionAt(world, galaxy, sys, world.day), 'a month on, it is as it was');
});

test('piracy follows money: a fortune sold in one place draws raiders there', () => {
  const world = newWorld(galaxy, 1);
  const sys = galaxy.systems.findIndex(s => s.gov === 6 && !siegeAt(world, s.i) && !eventAt(galaxy.index, s.i, 1));
  const day = world.day, before = piracyAt(world, galaxy, sys, day);
  recordTrade(world, galaxy, sys, GOOD_INDEX.gold, 5, 900, day);
  assert.ok(piracyAt(world, galaxy, sys, day) < before + 0.06, 'an ordinary sale changes little');
  const outcomes = recordTrade(world, galaxy, sys, GOOD_INDEX.gold, 30, 6000, day);
  assert.ok(piracyAt(world, galaxy, sys, day) > before + 0.2);
  assert.ok(outcomes.some(o => o.kind === 'raiders'));
  assert.equal(piracyTrend(world, sys, day), 'rising');
  recordTrade(world, galaxy, sys, GOOD_INDEX.gold, 30, 600000, day);
  assert.ok(piracyAt(world, galaxy, sys, day) <= before + 0.31, 'and only so far');
});

test('standing: favours and injuries are remembered, move prices, and old grudges fade', () => {
  const world = newWorld(galaxy, 1);
  const sys = world.owner.findIndex((id, i) => id !== UNCLAIMED && !siegeAt(world, i)), owner = ownerOf(world, sys);
  assert.equal(standing(world, owner).tier.id, 'neutral');
  assert.equal(standing(world, owner).terms, 1);
  for (let n = 0; n < 6; n++) recordContract(world, sys);
  assert.equal(standing(world, owner).tier.id, 'known');
  assert.ok(standing(world, owner).terms < 1, 'friends pay less');
  const system = galaxy.systems[sys], k = GOOD_INDEX.machinery;
  const fair = marketFor(galaxy, system, world.day, { ...marketTerms(world, galaxy, sys, world.day), terms: 1 })[k];
  world.rep[owner] = 100;
  const friend = marketFor(galaxy, system, world.day, marketTerms(world, galaxy, sys, world.day))[k];
  assert.ok(friend.price < fair.price && friend.sell > fair.sell);
  assert.ok(friend.sell < friend.price, 'but never so much that the station loses on the round trip');
  world.rep[owner] = 0;
  recordKill(world, galaxy, sys, 'police', world.day);
  recordKill(world, galaxy, sys, 'trader', world.day);
  recordSmuggling(world, sys, 12);
  for (let n = 0; n < 2; n++) recordKill(world, galaxy, sys, 'police', world.day);
  const low = standing(world, owner);
  assert.equal(low.tier.id, 'hostile');
  assert.equal(low.hostile, true);
  assert.ok(low.terms > 1, 'enemies pay more');
  const was = repOf(world, owner);
  advanceWorld(world, galaxy, world.day + 20);
  assert.ok(repOf(world, owner) > was && repOf(world, owner) <= -15, 'a grudge fades to distrust, not to friendship');
  assert.equal(standing(world, UNCLAIMED).tier.id, 'neutral');
  assert.equal(standing(world, UNCLAIMED).hostile, false);
  for (const value of [-100, -50, -15, 15, 40, 75, 100]) { world.rep[owner] = value; assert.ok(STANDINGS.includes(standing(world, owner).tier)); }
});

test('the news at a station: what happened lately, what you did, and the troubles nearby', () => {
  const world = newWorld(galaxy, 1);
  advanceWorld(world, galaxy, 30);
  const from = factionsOf(galaxy)[1].capital;
  const items = newsFor(world, galaxy, from, world.day);
  assert.ok(items.length >= 5 && items.length <= 14);
  for (let i = 1; i < items.length; i++) assert.ok(items[i - 1].day >= items[i].day, 'newest first');
  for (const item of items) {
    assert.ok(item.text.length > 20 && item.distance >= 0 && galaxy.systems[item.sys]);
    if (item.kind === 'event') assert.ok(item.distance <= 14 && item.day === world.day);
  }
  recordKill(world, galaxy, from, 'pirate', world.day);
  for (let n = 0; n < 6; n++) recordKill(world, galaxy, from, 'pirate', world.day);
  const mine = newsFor(world, galaxy, from, world.day).filter(item => item.you);
  assert.ok(mine.length >= 1 && mine[0].distance === 0);
});

test('route hints use the living market: a blockade and a flooded market both show', () => {
  const { world, siege } = worldWithSiege();
  const to = galaxy.systems[siege.sys];
  const from = galaxy.systems[neighboursOf(galaxy)[siege.sys].find(j => galaxy.systems[j].tech >= 7 && galaxy.systems[j].gov < 4) ?? neighboursOf(galaxy)[siege.sys][0]];
  const optsOf = system => marketTerms(world, galaxy, system.i, world.day);
  const plain = bestCargoes(galaxy, from, to, world.day, 16, () => ({ event: null }));
  const living = bestCargoes(galaxy, from, to, world.day, 16, optsOf);
  const margin = (rows, id) => (rows.find(row => row.good.id === id) || { margin: -Infinity }).margin;
  if (margin(plain, 'alloys') > -Infinity) assert.ok(margin(living, 'alloys') > margin(plain, 'alloys'), 'alloys pay more into a blockade');
  // flood the destination with the best cargo and it stops being the best
  const best = living[0];
  if (best) {
    recordTrade(world, galaxy, to.i, GOOD_INDEX[best.good.id], 120, 0, world.day);
    assert.ok(margin(bestCargoes(galaxy, from, to, world.day, 16, optsOf), best.good.id) < best.margin);
  }
});

test('a career carries its world: new ones start with one, old saves grow one, and it reloads intact', () => {
  const fresh = newCareer();
  assert.equal(fresh.world.gal, 0);
  assert.equal(fresh.world.day, fresh.day);
  assert.ok(fresh.world.news.length > 0);
  const text = JSON.stringify(fresh);
  assert.deepEqual(reviveCareer(text).world, fresh.world);
  const old = JSON.parse(text);
  delete old.world;
  old.day = 57; old.gal = 2;
  const revived = reviveCareer(JSON.stringify(old));
  assert.equal(revived.world.gal, 2);
  assert.equal(revived.world.day, 57);
  assert.equal(revived.world.owner.length, genGalaxy(2).systems.length);
});
