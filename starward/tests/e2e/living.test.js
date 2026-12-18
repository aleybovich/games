// The living galaxy, met through the real game: markets that remember, the news, the map of who holds what,
// a blockade with warships in it, and powers that take sides against you.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';

let game;
before(async () => { game = await launchGame({ size: 'hd' }); });
after(async () => { if (game) await game.close(); });

const marketLine = k => game.eval(k => ({ ...Starward.game.market[k] }), k);
/** Puts the system the player is in under blockade by another power, and arrives there afresh, in flight. */
const arriveUnderBlockade = (repWithFleet = 0) => game.eval(rep => {
  const { game, travel, living } = Starward;
  const S = game.S, world = living.worldNow();
  if (!world.owner[S.sys]) world.owner[S.sys] = 1;
  const owner = world.owner[S.sys], by = owner === 1 ? 2 : 1;
  world.wars = [{ a: owner, b: by, since: S.day, until: S.day + 60 }];
  world.sieges = [{ sys: S.sys, by, since: S.day, until: S.day + 30, tilt: 0 }];
  world.rep = { [by]: rep };
  game.mode = 'flight';
  travel.arrive(S.sys, {});
  game.spawnTimer = 1e9;
  return { owner, by };
}, repWithFleet);

test('selling floods a market, the price stays down through a launch and a save, and recovers with the days', async () => {
  await game.newCareer({ credits: 5000 });
  const k = 0;   // grain
  const before = await marketLine(k);
  await game.page.click(`[data-buy="${k}"][data-n="max"]`);
  let s = await game.snapshot();
  const bought = s.career.cargo.grain;
  assert.ok(bought >= 10, `bought ${bought} t`);
  const paid = 5000 - s.career.credits;
  assert.ok(paid > bought * before.price, `a big order costs more than the first tonne's price: ${paid} for ${bought} t at ${before.price}`);
  const drained = await marketLine(k);
  assert.ok(drained.price > before.price, 'and leaves the price up');
  assert.equal(drained.qty, before.qty - bought, 'and the shelves that much emptier');
  assert.match(await game.page.textContent('#stBody'), /your trading \+\d+%/);

  // sell it straight back: no profit in that
  await game.page.click(`[data-sell="${k}"][data-n="all"]`);
  s = await game.snapshot();
  assert.ok(s.career.credits < 5000, `back to ${s.career.credits} of 5000 credits`);
  assert.equal((await marketLine(k)).price, before.price);

  // now flood it with grain from elsewhere
  await game.eval(() => { Starward.game.S.cargo.grain = 30; Starward.travel.openStation('market'); });
  await game.page.click(`[data-sell="${k}"][data-n="all"]`);
  const flooded = await marketLine(k);
  assert.ok(flooded.sell < before.sell * 0.9, `the price fell from ${before.sell} to ${flooded.sell}`);

  // the market remembers through a launch and a redock, and through a reload of the save
  await game.launch();
  await game.advance(1);
  await game.eval(() => { Starward.game.mode = 'flight'; Starward.travel.dock(); });
  assert.equal((await marketLine(k)).sell, flooded.sell);
  const saved = await game.eval(() => JSON.parse(localStorage.getItem('starward.save.v1')));
  assert.equal(saved.world.markets[saved.sys].m[k], 30);

  // a fortnight later it is nearly forgotten
  await game.eval(() => { const { game, travel } = Starward; game.S.day += 14; travel.openStation('market'); });
  const later = await marketLine(k);
  assert.ok(Math.abs(later.moved) < 5, `${later.moved.toFixed(1)} t still felt after two weeks`);
  game.assertNoErrors();
});

test('the news screen shows the powers, your standing and what has been happening, and plots a course to it', async () => {
  await game.newCareer();
  await game.page.click('[data-tab="news"]');
  const text = await game.page.textContent('#stBody');
  assert.match(text, /The powers and your standing/);
  assert.equal(await game.page.locator('#stBody .dot').count(), 5, 'five powers');
  assert.equal(await game.page.locator('#stBody .row').count() > 8, true, 'and a column of news under them');
  assert.match(text, /Neutral/);
  assert.match(text, /Pirates are (rare|about|common|everywhere) here/);
  const button = game.page.locator('#stBody .row button[data-course]').last();
  const sys = +(await button.getAttribute('data-course'));
  await button.click();
  assert.equal((await game.snapshot()).career.target, sys, 'a story can be followed');
  assert.match(await game.page.textContent('#stSub'), /Held by the |Unclaimed space/);
  game.assertNoErrors();
});

test('the galaxy map shows who holds what, and what a system thinks of you', async () => {
  await game.newCareer();
  await game.eval(() => { const { game, living } = Starward; living.worldNow().rep[living.holderOf(game.S.sys).id || 1] = 60; });
  await game.page.click('[data-tab="map"]');
  assert.equal(await game.page.locator('#mLegend .dot').count(), 5);
  const info = await game.page.textContent('#mInfo');
  assert.match(info, /Held by/);
  assert.match(info, /Pirates(Rare|Some|Common|Everywhere)/);
  // the territory wash is really on the canvas: some pixel away from any star carries a power's colour
  const tinted = await game.eval(() => {
    const canvas = document.getElementById('mapc'), g = canvas.getContext('2d');
    const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    for (let i = 0; i < data.length; i += 4 * 37) { const max = Math.max(data[i], data[i + 1], data[i + 2]); if (max > 22 && max < 70) n++; }
    return n;
  });
  assert.ok(tinted > 200, `${tinted} sampled pixels are tinted`);
  await game.page.click('#mClose');
  game.assertNoErrors();
});

test('a blockade: warships hold the lanes and fight the wardens, and shooting one is paid for and remembered', async () => {
  await game.newCareer();
  await game.launch();
  const { owner, by } = await arriveUnderBlockade();
  let s = await game.snapshot();
  assert.equal(s.npcs.filter(n => n.role === 'navy').length, 3, 'three blockaders');
  assert.equal(s.npcs.filter(n => n.role === 'trader').length, 0, 'and no freighters getting through');
  assert.ok(await game.eval(() => Starward.game.world.event.siege), 'the system is under blockade');

  // they leave a stranger alone, and go for the wardens
  await game.advance(40);
  const fight = await game.eval(() => {
    const { game } = Starward;
    return {
      atPlayer: game.npcs.filter(n => n.role === 'navy' && n.target === 'player').length,
      atWardens: game.npcs.filter(n => n.role === 'navy' && n.target && n.target.role === 'police').length
        + game.npcs.filter(n => n.role === 'police' && n.target && n.target.role === 'navy').length,
    };
  });
  assert.equal(fight.atPlayer, 0);
  assert.ok(fight.atWardens > 0, 'the fleet and the wardens are fighting');

  // take a side
  const credits = (await game.snapshot()).career.credits;
  await game.eval(() => {
    const { game, npc } = Starward;
    const ship = game.npcs.find(n => n.role === 'navy');
    npc.damageShip(ship, 1e6, 'player', null);
  });
  s = await game.snapshot();
  assert.ok(s.career.credits > credits, 'the defenders pay for a blockader destroyed');
  assert.ok(s.career.world.rep[owner] > 0 && s.career.world.rep[by] < 0, 'and both sides remember');
  assert.equal(s.career.world.sieges[0].tilt, -0.08, 'the odds shift toward the garrison');
  assert.equal(s.career.legal, 0, 'it is no crime');
  game.assertNoErrors();
});

test('a fleet that knows you as a blockade runner opens fire; a power you have wronged sets its wardens on you', async () => {
  await game.newCareer();
  await game.launch();
  await arriveUnderBlockade(-30);
  await game.advance(2);
  assert.equal(await game.eval(() => Starward.game.npcs.filter(n => n.role === 'navy' && n.target === 'player').length), 0, 'not from sixteen kilometres out');
  // fly in toward the port, as a runner must
  await game.eval(() => { const { game } = Starward; game.player.obj.position.copy(game.world.station.pos).addScaledVector(game.world.station.axis, 7000); game.player.grace = 0; });
  await game.advance(1);
  assert.ok(await game.eval(() => Starward.game.npcs.filter(n => n.role === 'navy' && n.target === 'player').length > 0), 'the blockade turns on a known runner');

  await game.newCareer();
  await game.launch();
  await game.eval(() => {
    const { game, travel, living } = Starward;
    const world = living.worldNow();
    if (!world.owner[game.S.sys]) world.owner[game.S.sys] = 1;
    world.sieges = []; world.wars = [];
    world.rep = { [world.owner[game.S.sys]]: -80 };
    game.mode = 'flight';
    travel.arrive(game.S.sys, {});
  });
  assert.equal(await game.eval(() => Starward.game.world.wardensHostile), true);
  await game.eval(() => { const { game } = Starward; game.player.obj.position.copy(game.world.station.pos).addScaledVector(game.world.station.axis, 7000); });
  await game.advance(1);
  const s = await game.snapshot();
  assert.ok(await game.eval(() => Starward.game.npcs.some(n => n.role === 'police' && n.target === 'player')), 'the wardens come for an enemy of the state');
  assert.equal(s.career.legal, 0, 'though the law has nothing on you');
  game.assertNoErrors();
});

test('killing pirates makes the lanes safer, and relief cargo ends a famine and is paid for', async () => {
  await game.newCareer();
  await game.launch();
  await game.advance(2);
  const before = await game.eval(() => Starward.living.piracyOf(Starward.game.S.sys));
  await game.eval(() => {
    const { game, npc } = Starward;
    for (let n = 0; n < 6; n++) {
      const ship = npc.spawnShip('jackal', 'pirate', game.player.obj.position.clone().add(new THREE.Vector3(0, 0, -900 - n * 50)), game.player.obj.position);
      npc.damageShip(ship, 1e6, 'player', null);
    }
  });
  const after = await game.eval(() => ({ piracy: Starward.living.piracyOf(Starward.game.S.sys), news: Starward.game.S.world.news[0] }));
  assert.ok(after.piracy < before - 0.2 || before < 0.25, `piracy went from ${before.toFixed(2)} to ${after.piracy.toFixed(2)}`);
  assert.equal(after.news.you, true, 'and it made the news');

  // find a famine or an epidemic somewhere, go there, and sell what it needs
  const trouble = await game.eval(() => {
    const { game, travel, living, genGalaxy } = Starward;
    const S = game.S, galaxy = genGalaxy(S.gal);
    for (let day = S.day + 1; day < S.day + 80; day++) {
      for (const system of galaxy.systems) {
        const world = living.worldNow();
        if (world.sieges.some(siege => siege.sys === system.i)) continue;
        S.day = day - 1;                      // arrive() adds the day of the jump
        S.sys = system.i;
        game.mode = 'flight';
        // look before leaping: only go where there is trouble of the kind that cargo ends
        const saved = JSON.stringify(S.world);
        S.day = day;
        const condition = living.conditionOf(system.i);
        S.world = JSON.parse(saved); S.day = day - 1;
        if (!condition || !['famine', 'epidemic'].includes(condition.id)) continue;
        travel.arrive(system.i, {});
        const now = game.world.event;
        if (!now || now.id !== condition.id) continue;
        const good = Object.keys(now.price).find(id => now.price[id] > 1.2);
        S.cargo = { [good]: 30 };
        travel.dock();
        return { name: now.name, good, credits: S.credits };
      }
    }
    return null;
  });
  assert.ok(trouble, 'there is a famine or an epidemic somewhere in eighty days');
  const k = await game.eval(id => Starward.game.market.findIndex((line, i) => ['grain', 'textiles', 'spirits', 'pelts', 'ore', 'alloys', 'machinery', 'medicine', 'electronics', 'luxuries', 'robotics', 'weapons', 'stims', 'gold', 'gems', 'relics'][i] === id), trouble.good);
  assert.match(await game.page.textContent('#stBody'), new RegExp(trouble.name));
  await game.page.click(`[data-sell="${k}"][data-n="all"]`);
  const s = await game.snapshot();
  assert.equal(await game.eval(() => Starward.game.world.event), null, `the ${trouble.name.toLowerCase()} is over`);
  assert.doesNotMatch(await game.page.textContent('#stBody'), new RegExp(trouble.name));
  assert.equal(s.career.world.news[0].kind, 'relief');
  assert.ok(Object.values(s.career.world.rep).some(value => value >= 8) || s.career.world.owner[s.career.sys] === 0, 'the holder is grateful');
  game.assertNoErrors();
});

test('a save from before the galaxy came alive loads, and gets a world of its own', async () => {
  const old = await game.eval(() => { const S = JSON.parse(JSON.stringify(Starward.newCareer())); delete S.world; S.day = 40; return S; });
  const second = await launchGame({ size: 'desktop', career: old });
  try {
    await second.page.click('#tContinue');
    const s = await second.snapshot();
    assert.equal(s.career.world.day, 40);
    assert.equal(s.career.world.owner.length, 300);
    assert.ok(s.career.world.news.length > 0);
    second.assertNoErrors();
  } finally { await second.close(); }
});
