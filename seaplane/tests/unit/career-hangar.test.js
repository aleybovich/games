// Work mode: the hangar (hangar-model.js): the aircraft and upgrades owned, what they make of the
// airframe and the boards, what can be bought; and what the hangar shows (menu-model.js hangarModel).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_JOBS } from '../../js/features/career/config.js';
import { PAINT_PRICE_USD, PAINTS, PLANES, RENAMED_PLANES, START_PLANE, UPGRADES } from '../../js/features/career/hangar-config.js';
import {
  buy, buyBlock, capacityOf, createHangar, fitOf, fitSpecOf, fly, flyBlock, lookOf, paintBlock, planeIdNow, priceOf, restoreHangar,
  showsHangarOnMenu, usePaint,
} from '../../js/features/career/hangar-model.js';
import { hangarModel } from '../../js/features/career/menu-model.js';

/** aircraft.defaultFit() of the game. */
const STANDARD = { emptyMassKg: 1560, fuelCapacityKg: 260, maxTakeoffMassKg: 2310, maxCargoKg: 600, powerScale: 1, liftScale: 1, dragScale: 1 };
const AT_DOCK = { moneyUsd: 100000, atDock: true, hasJob: false };

function hangarWith(...ids) {
  const hangar = createHangar();
  for (const id of ids) buy(hangar, id);
  return hangar;
}

test('a new hangar: the starting aircraft, nothing fitted, exactly the standard airframe', () => {
  const hangar = createHangar();
  assert.deepEqual(hangar, { plane: START_PLANE, planes: [START_PLANE], upgrades: [], paint: 'classic', paints: ['classic'] });
  assert.deepEqual(fitOf(hangar, STANDARD), STANDARD, 'the other modes fly this very aircraft');
  assert.deepEqual(capacityOf(hangar), { cargoKg: 400, seats: 4, boardJobs: BOARD_JOBS });
});

test('the hangar config is well formed: prices, effects in words, ids that do not clash', () => {
  const ids = UPGRADES.map(upgrade => upgrade.id).concat(Object.keys(PLANES));
  assert.equal(new Set(ids).size, ids.length);
  for (const item of UPGRADES.concat(Object.values(PLANES))) {
    assert.ok(item.name && item.effect && item.effect.length <= 64, item.id + ': a name and one short line');
    assert.ok(Number.isFinite(item.priceUsd) && item.priceUsd >= 0, item.id);
  }
  assert.equal(PLANES[START_PLANE].priceUsd, 0);
  assert.deepEqual(PLANES[START_PLANE].fit, {});
});

test('upgrades change the airframe and the boards: each on its own, and together', () => {
  assert.equal(capacityOf(hangarWith('radio')).boardJobs, BOARD_JOBS + 2);
  assert.equal(capacityOf(hangarWith('pod')).cargoKg, 550);
  const pod = fitOf(hangarWith('pod'), STANDARD);
  assert.equal(pod.maxTakeoffMassKg, 2460, 'the pod raises the take-off weight by its load');
  assert.equal(pod.maxCargoKg, 750);
  assert.equal(fitOf(hangarWith('fairings'), STANDARD).dragScale, 0.85);
  assert.equal(fitOf(hangarWith('prop'), STANDARD).powerScale, 1.12);
  assert.equal(fitOf(hangarWith('stol'), STANDARD).liftScale, 1.15);
  const all = fitOf(hangarWith(...UPGRADES.map(upgrade => upgrade.id)), STANDARD);
  assert.deepEqual(all, Object.assign({}, STANDARD, { maxTakeoffMassKg: 2460, maxCargoKg: 750, powerScale: 1.12, liftScale: 1.15, dragScale: 0.85 }));
  assert.deepEqual(fitOf(createHangar(), STANDARD), STANDARD, 'the standard fit was not changed');
});

test('buying: at a dock, with the money, once', () => {
  const hangar = createHangar();
  assert.equal(priceOf('radio'), 1200);
  assert.equal(priceOf('nothing'), null);
  assert.equal(buyBlock(hangar, 'radio', AT_DOCK), null);
  assert.equal(buyBlock(hangar, 'radio', { moneyUsd: 1199, atDock: true, hasJob: false }), 'money');
  assert.equal(buyBlock(hangar, 'radio', { moneyUsd: 5000, atDock: false, hasJob: false }), 'away');
  assert.equal(buyBlock(hangar, 'radio', { moneyUsd: 5000, atDock: true, hasJob: true }), null, 'an upgrade can be fitted with a job aboard');
  assert.equal(buyBlock(hangar, 'nothing', AT_DOCK), 'unknown');
  assert.equal(buy(hangar, 'radio'), 1200);
  assert.deepEqual(hangar.upgrades, ['radio']);
  assert.equal(buyBlock(hangar, 'radio', AT_DOCK), 'owned');
});

test('the Sea Eagle: bought and flown at a dock with no job aboard; carries twice the load; upgrades stay fitted', () => {
  const hangar = hangarWith('pod');
  assert.equal(priceOf('seaeagle'), 10000);
  assert.equal(buyBlock(hangar, 'seaeagle', { moneyUsd: 9999, atDock: true, hasJob: false }), 'money');
  assert.equal(buyBlock(hangar, 'seaeagle', { moneyUsd: 10000, atDock: true, hasJob: true }), 'loaded');
  assert.equal(buyBlock(hangar, 'seaeagle', { moneyUsd: 10000, atDock: false, hasJob: false }), 'away');
  assert.equal(flyBlock(hangar, 'seaeagle', AT_DOCK), 'unknown', 'not owned yet');
  assert.equal(buy(hangar, 'seaeagle'), 10000);
  assert.deepEqual(hangar, { plane: 'seaeagle', planes: [START_PLANE, 'seaeagle'], upgrades: ['pod'], paint: 'classic', paints: ['classic'] });
  assert.deepEqual(capacityOf(hangar), { cargoKg: 950, seats: 8, boardJobs: BOARD_JOBS });
  const seaEagle = fitOf(hangar, STANDARD);
  assert.deepEqual(seaEagle, { emptyMassKg: 2000, fuelCapacityKg: 260, maxTakeoffMassKg: 3300, maxCargoKg: 1150, powerScale: 1.36, liftScale: 1.1, dragScale: 0.85, airframe: 'seaeagle' });
  assert.ok(seaEagle.emptyMassKg + 80 + 260 + 950 <= seaEagle.maxTakeoffMassKg, 'a full load and full tanks stay within the weight limit');

  assert.equal(flyBlock(hangar, 'seaeagle', AT_DOCK), 'flying');
  assert.equal(flyBlock(hangar, START_PLANE, { moneyUsd: 0, atDock: true, hasJob: true }), 'loaded');
  assert.equal(flyBlock(hangar, START_PLANE, { moneyUsd: 0, atDock: false, hasJob: false }), 'away');
  assert.equal(flyBlock(hangar, START_PLANE, { moneyUsd: 0, atDock: true, hasJob: false }), null, 'changing back is free');
  fly(hangar, START_PLANE);
  assert.equal(hangar.plane, START_PLANE);
  assert.equal(fitOf(hangar, STANDARD).emptyMassKg, 1560);
  assert.equal(fitOf(hangar, STANDARD).airframe, undefined, 'the Beaver is the standard airframe');
  assert.deepEqual(restoreHangar(JSON.parse(JSON.stringify(hangar))), hangar);

  const rows = hangarModel(hangar, AT_DOCK).planes;
  assert.deepEqual(rows.map(row => [row.id, row.state, row.button]), [[START_PLANE, 'flying', null], ['seaeagle', 'fly', 'Fly']]);
  const fresh = hangarModel(createHangar(), AT_DOCK).planes[1];
  assert.deepEqual([fresh.state, fresh.button, fresh.price], ['buy', 'Buy', '$10,000']);
});

test('restoring: unknown and repeated ids are dropped; the starting aircraft is always owned', () => {
  assert.deepEqual(restoreHangar(null), createHangar());
  assert.deepEqual(restoreHangar({ plane: 'zeppelin', planes: ['zeppelin'], upgrades: ['stol', 'warp', 'stol', 'pod'] }),
    { plane: START_PLANE, planes: [START_PLANE], upgrades: ['stol', 'pod'], paint: 'classic', paints: ['classic'] });
  const hangar = hangarWith('pod', 'radio');
  assert.deepEqual(restoreHangar(JSON.parse(JSON.stringify(hangar))), hangar);
});

/* ---- older saves: the Otter became the Sea Eagle ---- */

test('a save that owns the Otter owns the Sea Eagle; one that was flying it flies the Sea Eagle', () => {
  assert.deepEqual(RENAMED_PLANES, { otter: 'seaeagle' });
  assert.equal(planeIdNow('otter'), 'seaeagle');
  assert.equal(planeIdNow('beaver'), 'beaver');
  assert.equal(planeIdNow('constructor'), 'constructor', 'only its own names');

  // flying the Otter at the moment of saving, upgrades and a paint with it
  const flying = restoreHangar({ plane: 'otter', planes: ['beaver', 'otter'], upgrades: ['pod', 'radio'], paint: 'forest', paints: ['classic', 'forest'] });
  assert.deepEqual(flying, { plane: 'seaeagle', planes: ['beaver', 'seaeagle'], upgrades: ['pod', 'radio'], paint: 'forest', paints: ['classic', 'forest'] });
  assert.deepEqual(capacityOf(flying), { cargoKg: 950, seats: 8, boardJobs: BOARD_JOBS + 2 }, 'what it carried, it carries');
  assert.equal(fitOf(flying, STANDARD).airframe, 'seaeagle');
  assert.equal(lookOf(flying).model, 'seaeagle');
  assert.equal(hangarModel(flying, AT_DOCK).planes.find(row => row.id === 'seaeagle').state, 'flying');

  // owned, the Beaver flown
  const owned = restoreHangar({ plane: 'beaver', planes: ['beaver', 'otter'], upgrades: [] });
  assert.deepEqual([owned.plane, owned.planes], ['beaver', ['beaver', 'seaeagle']]);
  assert.equal(flyBlock(owned, 'seaeagle', AT_DOCK), null, 'it can be flown without buying it again');
  assert.equal(buyBlock(owned, 'seaeagle', AT_DOCK), 'owned');
});

test('older saves: a save with both names has one Sea Eagle; the Otter cannot be bought or flown by its old name', () => {
  const both = restoreHangar({ plane: 'otter', planes: ['otter', 'seaeagle', 'beaver', 'otter'], upgrades: [] });
  assert.deepEqual([both.plane, both.planes], ['seaeagle', ['beaver', 'seaeagle']]);
  assert.equal(restoreHangar({ plane: 'otter', planes: ['beaver'] }).plane, START_PLANE, 'flown but never owned: the starting aircraft');
  assert.equal(PLANES.otter, undefined);
  assert.equal(buyBlock(createHangar(), 'otter', AT_DOCK), 'unknown');
  assert.equal(priceOf('seaeagle'), 10000, 'the price is the Otter\'s');
  // a restored hangar saves under the new name
  assert.equal(JSON.stringify(both).indexOf('otter'), -1);
});

test('what the hangar shows: the aircraft in a line, a row per upgrade with Buy where it can be bought', () => {
  const model = hangarModel(hangarWith('pod'), { moneyUsd: 2100, atDock: true, hasJob: false });
  assert.equal(model.aircraft, 'Beaver · 550 kg or 4 seats · 3 jobs a board');
  assert.equal(model.note, null);
  const rows = Object.fromEntries(model.upgrades.map(row => [row.id, row]));
  assert.deepEqual(rows.pod, { id: 'pod', name: 'Cargo pod', effect: UPGRADES[1].effect, price: '$1,500', state: 'fitted', button: null });
  assert.deepEqual([rows.radio.state, rows.radio.button, rows.radio.price], ['buy', 'Buy', '$1,200']);
  assert.deepEqual([rows.fairings.state, rows.fairings.button], ['buy', 'Buy']);
  assert.deepEqual([rows.stol.state, rows.stol.button], ['wait', null], 'not enough money: the price, no button');
  assert.equal(model.planes.find(row => row.id === START_PLANE).state, 'flying');

  const away = hangarModel(createHangar(), { moneyUsd: 99999, atDock: false, hasJob: false });
  assert.equal(away.note, 'Taxi up to a dock to buy or change aircraft.');
  assert.ok(away.upgrades.every(row => row.state === 'wait' && row.button === null));
  assert.equal(hangarModel(createHangar(), { moneyUsd: 0, atDock: true, hasJob: true }).note, 'Deliver your job before changing aircraft.');
});


/* ---- the look: the Sea Eagle's model and the paint ---- */

test('the starting aircraft in its original paint has no look of its own', () => {
  assert.equal(lookOf(createHangar()), null, 'the standard aircraft is drawn as in every other mode');
});

test('the Sea Eagle is drawn as its own model; a paint goes with whichever aircraft is flown', () => {
  const hangar = createHangar();
  buy(hangar, 'seaeagle');
  assert.deepEqual(lookOf(hangar), { model: 'seaeagle', paint: null });
  assert.equal(PLANES.seaeagle.fit.airframe, 'seaeagle', 'and flown as its own airframe');
  buy(hangar, 'forest');
  const forest = PAINTS.find(paint => paint.id === 'forest').colors;
  assert.deepEqual(lookOf(hangar).paint, forest);
  fly(hangar, 'beaver');
  assert.deepEqual(lookOf(hangar), { paint: forest }, 'the Beaver keeps its shape and wears the paint');
});

test('what aircraft.fit takes: the airframe with its upgrades and the look; the standard one for a new hangar', () => {
  assert.deepEqual(fitSpecOf(createHangar(), STANDARD), Object.assign({}, STANDARD, { look: null }));
  const hangar = hangarWith('prop', 'seaeagle', 'night');
  const spec = fitSpecOf(hangar, STANDARD);
  assert.deepEqual(spec.look, lookOf(hangar));
  assert.equal(spec.look.model, 'seaeagle');
  assert.equal(spec.airframe, 'seaeagle');
  assert.equal(spec.powerScale, fitOf(hangar, STANDARD).powerScale);
});

test('the menu shows the hangar\'s aircraft only with no flight behind it', () => {
  assert.equal(showsHangarOnMenu({ mode: 'menu', taskId: null, crashed: false }), true, 'the game just loaded, or a task ended');
  assert.equal(showsHangarOnMenu({ mode: 'menu', taskId: 'career', crashed: false }), false, 'work paused: the flight shows itself');
  assert.equal(showsHangarOnMenu({ mode: 'menu', taskId: 'school', crashed: false }), false, 'a lesson paused');
  assert.equal(showsHangarOnMenu({ mode: 'menu', taskId: null, crashed: true }), false, 'a wreck stays one');
  assert.equal(showsHangarOnMenu({ mode: 'loading', taskId: null, crashed: false }), false, 'not while loading');
  assert.equal(showsHangarOnMenu({ mode: 'fly', taskId: null, crashed: false }), false);
});

test('paints: bought at a dock for the money, put on at once, changed for nothing among those owned', () => {
  const hangar = createHangar();
  const atDock = { moneyUsd: 300, atDock: true, hasJob: true };
  assert.equal(priceOf('ocean'), PAINT_PRICE_USD);
  assert.equal(buyBlock(hangar, 'classic', atDock), 'owned');
  assert.equal(buyBlock(hangar, 'ocean', atDock), null, 'a job aboard is no obstacle to a paint');
  assert.equal(buyBlock(hangar, 'ocean', { moneyUsd: 299, atDock: true, hasJob: false }), 'money');
  assert.equal(buyBlock(hangar, 'ocean', { moneyUsd: 300, atDock: false, hasJob: false }), 'away');
  assert.equal(buy(hangar, 'ocean'), PAINT_PRICE_USD);
  assert.deepEqual([hangar.paint, hangar.paints], ['ocean', ['classic', 'ocean']]);
  assert.equal(paintBlock(hangar, 'ocean', atDock), 'on');
  assert.equal(paintBlock(hangar, 'sun', atDock), 'unknown', 'not owned');
  assert.equal(paintBlock(hangar, 'classic', { atDock: false }), 'away');
  assert.equal(paintBlock(hangar, 'classic', atDock), null);
  usePaint(hangar, 'classic');
  assert.equal(lookOf(hangar), null);
});

test('the paint is saved with the hangar; an unknown or unowned one falls back to the original', () => {
  const hangar = createHangar();
  buy(hangar, 'night');
  assert.deepEqual(restoreHangar(JSON.parse(JSON.stringify(hangar))), hangar);
  assert.equal(restoreHangar({ paint: 'sun', paints: ['night'] }).paint, 'classic', 'not owned');
  assert.deepEqual(restoreHangar({ paint: 'pink', paints: ['pink', 'night', 'night'] }).paints, ['classic', 'night']);
  const old = restoreHangar({ plane: 'beaver', planes: ['beaver'], upgrades: ['pod'] });
  assert.deepEqual([old.paint, old.paints], ['classic', ['classic']], 'a hangar saved before there was paint');
});

test('the hangar shows the paints as chips: on, owned, to buy, out of reach', () => {
  const hangar = createHangar();
  buy(hangar, 'ocean');
  const chips = hangarModel(hangar, { moneyUsd: 300, atDock: true, hasJob: false }).paints;
  assert.deepEqual(chips.map(chip => [chip.id, chip.state, chip.price]), [
    ['classic', 'use', 'Owned'], ['ocean', 'on', 'On'], ['forest', 'buy', '$300'], ['sun', 'buy', '$300'], ['night', 'buy', '$300'],
  ]);
  assert.deepEqual(chips[0].swatch, ['#dcdeda', '#9e1b1d'], 'the original body and accent');
  assert.deepEqual(chips[1].swatch, ['#dcdeda', '#1d5a8c'], 'a scheme that keeps the white body');
  const away = hangarModel(hangar, { moneyUsd: 0, atDock: false, hasJob: false }).paints;
  assert.deepEqual(away.map(chip => chip.state), ['wait', 'on', 'wait', 'wait', 'wait']);
});
