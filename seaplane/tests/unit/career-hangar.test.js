// Work mode: the hangar (hangar-model.js): the fleet of aircraft owned and the one flown, the upgrades, what they make
// of the airframe and the boards, what can be bought, older saves; and what the hangar shows (menu-model.js hangarModel).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_JOBS } from '../../js/features/career/config.js';
import { FLEET, PAINT_PRICE_USD, PAINTS, PLANES, RENAMED_PLANES, START_PLANE, UPGRADES } from '../../js/features/career/hangar-config.js';
import {
  aircraftFor, buy, buyBlock, capacityOf, createHangar, fitOf, fitSpecOf, fleetFull, fleetRegistrations, flownAircraft, flownAirframe, flownType, fly,
  flyBlock,
  freeAircraft, lookOf, ownsType, paintBlock, paintColorsOf, paintNameOf, planeIdNow, priceOf, restoreHangar, showsHangarOnMenu, usePaint, wornColorsOf,
} from '../../js/features/career/hangar-model.js';
import { boughtText, hangarModel } from '../../js/features/career/menu-model.js';

/** aircraft.defaultFit() of the game. */
const STANDARD = { emptyMassKg: 1560, fuelCapacityKg: 260, maxTakeoffMassKg: 2310, maxCargoKg: 600, powerScale: 1, liftScale: 1, dragScale: 1 };
const AT_DOCK = { moneyUsd: 100000, atDock: true, hasJob: false };
const START = { id: 'a1', type: START_PLANE, registration: 'C-GFLT' };

function hangarWith(...ids) {
  const hangar = createHangar();
  for (const id of ids) buy(hangar, id);
  return hangar;
}

/** Through the store and back. */
function saved(hangar, taken) {
  return restoreHangar(JSON.parse(JSON.stringify(hangar)), taken);
}

test('a new hangar: the starting Beaver, C-GFLT, flown; nothing fitted; exactly the standard airframe', () => {
  const hangar = createHangar();
  assert.deepEqual(hangar, { v: 2, fleet: [START], flown: 'a1', upgrades: [], paint: 'classic', paints: ['classic'] });
  assert.deepEqual(flownAircraft(hangar), START);
  assert.equal(flownType(hangar), START_PLANE);
  assert.equal(flownAirframe(hangar), null, 'the standard airframe');
  assert.deepEqual(freeAircraft(hangar), [], 'no aircraft free: the one owned is flown');
  assert.deepEqual(fitOf(hangar, STANDARD), STANDARD, 'the other modes fly this very aircraft');
  assert.deepEqual(capacityOf(hangar), { cargoKg: 400, seats: 4, boardJobs: BOARD_JOBS });
});

test('the hangar config is well formed: prices, effects in words, ids that do not clash, the fleet\'s numbers', () => {
  const ids = UPGRADES.map(upgrade => upgrade.id).concat(Object.keys(PLANES));
  assert.equal(new Set(ids).size, ids.length);
  for (const item of UPGRADES.concat(Object.values(PLANES))) {
    assert.ok(item.name && item.effect && item.effect.length <= 64, item.id + ': a name and one short line');
    assert.ok(Number.isFinite(item.priceUsd) && item.priceUsd >= 0, item.id);
  }
  assert.deepEqual(PLANES[START_PLANE].fit, {});
  assert.deepEqual([PLANES.beaver.priceUsd, PLANES.seaeagle.priceUsd], [4000, 10000], 'one more Beaver, each Sea Eagle');
  assert.deepEqual([FLEET.MAX_AIRCRAFT, FLEET.FIRST_REGISTRATION, FLEET.VERSION], [5, 'C-GFLT', 2]);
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
  assert.deepEqual(hangar, {
    v: 2, fleet: [START, { id: 'a2', type: 'seaeagle', registration: 'C-GFLA' }], flown: 'a2', upgrades: ['pod'], paint: 'classic', paints: ['classic'],
  });
  assert.deepEqual(freeAircraft(hangar), [START], 'the Beaver left in the hangar is free');
  assert.equal(flownAirframe(hangar), 'seaeagle', 'its own airframe: where it lies at a berth goes by it');
  assert.deepEqual(capacityOf(hangar), { cargoKg: 950, seats: 8, boardJobs: BOARD_JOBS });
  const seaEagle = fitOf(hangar, STANDARD);
  assert.deepEqual(seaEagle, { emptyMassKg: 2000, fuelCapacityKg: 260, maxTakeoffMassKg: 3300, maxCargoKg: 1150, powerScale: 1.36, liftScale: 1.1, dragScale: 0.85, airframe: 'seaeagle' });
  assert.ok(seaEagle.emptyMassKg + 80 + 260 + 950 <= seaEagle.maxTakeoffMassKg, 'a full load and full tanks stay within the weight limit');

  assert.equal(flyBlock(hangar, 'a2', AT_DOCK), 'flying');
  assert.equal(flyBlock(hangar, 'a1', { moneyUsd: 0, atDock: true, hasJob: true }), 'loaded');
  assert.equal(flyBlock(hangar, 'a1', { moneyUsd: 0, atDock: false, hasJob: false }), 'away');
  assert.equal(flyBlock(hangar, 'a1', { moneyUsd: 0, atDock: true, hasJob: false }), null, 'changing back is free');
  assert.equal(flyBlock(hangar, 'a9', AT_DOCK), 'unknown');
  fly(hangar, 'a1');
  assert.equal(flownType(hangar), START_PLANE);
  assert.equal(flownAirframe(hangar), null);
  assert.equal(fitOf(hangar, STANDARD).emptyMassKg, 1560);
  assert.equal(fitOf(hangar, STANDARD).airframe, undefined, 'the Beaver is the standard airframe');
  assert.deepEqual(saved(hangar), hangar);

  const rows = hangarModel(hangar, AT_DOCK).fleet;
  assert.deepEqual(rows.map(row => [row.id, row.type, row.registration, row.state, row.button]),
    [['a1', START_PLANE, 'C-GFLT', 'flying', null], ['a2', 'seaeagle', 'C-GFLA', 'fly', 'Fly']]);
  const fresh = hangarModel(createHangar(), AT_DOCK).planes;
  assert.deepEqual(fresh.map(row => [row.id, row.state, row.button, row.price]), [['beaver', 'buy', 'Buy', '$4,000'], ['seaeagle', 'buy', 'Buy', '$10,000']]);
});

test('the fleet: more than one of a type, each its own registration of the family, up to five aircraft; none sold', () => {
  const hangar = createHangar();
  assert.equal(buyBlock(hangar, 'beaver', AT_DOCK), null, 'a second Beaver can be bought');
  assert.equal(buyBlock(hangar, 'beaver', { moneyUsd: 3999, atDock: true, hasJob: false }), 'money');
  assert.equal(buy(hangar, 'beaver'), 4000);
  buy(hangar, 'seaeagle');
  buy(hangar, 'seaeagle');
  assert.deepEqual(hangar.fleet.map(a => [a.id, a.type, a.registration]),
    [['a1', 'beaver', 'C-GFLT'], ['a2', 'beaver', 'C-GFLA'], ['a3', 'seaeagle', 'C-GFLB'], ['a4', 'seaeagle', 'C-GFLC']]);
  assert.equal(hangar.flown, 'a4', 'the aircraft bought last is flown');
  assert.equal(fleetFull(hangar), false);
  buy(hangar, 'beaver');
  assert.deepEqual(fleetRegistrations(hangar), ['C-GFLT', 'C-GFLA', 'C-GFLB', 'C-GFLC', 'C-GFLD']);
  assert.equal(fleetFull(hangar), true);
  assert.equal(buyBlock(hangar, 'beaver', AT_DOCK), 'full');
  assert.equal(buyBlock(hangar, 'seaeagle', { moneyUsd: 0, atDock: false, hasJob: true }), 'full', 'full comes first');
  assert.equal(buyBlock(hangar, 'radio', AT_DOCK), null, 'upgrades and paints are not aircraft');
  assert.deepEqual(freeAircraft(hangar).map(a => a.id), ['a1', 'a2', 'a3', 'a4']);
  assert.ok(ownsType(hangar, 'seaeagle') && ownsType(hangar, 'beaver'));

  // any aircraft owned can be flown; a type names the one flown when it is of that type, else the first of it
  assert.equal(aircraftFor(hangar, 'beaver').id, 'a5');
  assert.equal(aircraftFor(hangar, 'seaeagle').id, 'a3');
  assert.equal(flyBlock(hangar, 'beaver', AT_DOCK), 'flying');
  fly(hangar, 'seaeagle');
  assert.equal(hangar.flown, 'a3');
  fly(hangar, 'a2');
  assert.deepEqual(flownAircraft(hangar), { id: 'a2', type: 'beaver', registration: 'C-GFLA' });
  assert.equal(aircraftFor(hangar, 'zeppelin'), null);
  assert.deepEqual(saved(hangar), hangar, 'saved and read back as it was');
});

test('a new aircraft\'s registration keeps clear of Coast Air\'s pilots\' aircraft', () => {
  const hangar = createHangar();
  buy(hangar, 'beaver', ['C-GFLA', 'C-GFLB']);
  buy(hangar, 'seaeagle', ['C-GFLA', 'C-GFLB']);
  assert.deepEqual(fleetRegistrations(hangar), ['C-GFLT', 'C-GFLC', 'C-GFLD']);
});

test('the hangar\'s rows: the fleet, then the types to buy; full, a line in their place', () => {
  const hangar = hangarWith('beaver', 'seaeagle');
  fly(hangar, 'a1');
  const model = hangarModel(hangar, { moneyUsd: 5000, atDock: true, hasJob: false });
  assert.equal(model.aircraft, 'Beaver C-GFLT · 400 kg or 4 seats · 3 jobs a board');
  assert.equal(model.fleetTitle, 'Your aircraft · 3 of 5');
  assert.deepEqual(model.fleet[2], {
    id: 'a3', type: 'seaeagle', name: 'Sea Eagle', registration: 'C-GFLB', effect: PLANES.seaeagle.effect, state: 'fly', button: 'Fly',
  });
  assert.equal(model.buyTitle, 'Buy an aircraft');
  assert.deepEqual(model.planes.map(row => [row.id, row.state, row.button]), [['beaver', 'buy', 'Buy'], ['seaeagle', 'wait', null]]);
  assert.equal(model.full, null);

  const loaded = hangarModel(hangar, { moneyUsd: 50000, atDock: true, hasJob: true });
  assert.ok(loaded.fleet.slice(1).every(row => row.state === 'wait' && row.button === null), 'no change with a job aboard');
  assert.equal(loaded.note, 'Deliver your job before changing aircraft.');

  buy(hangar, 'beaver');
  buy(hangar, 'beaver');
  const full = hangarModel(hangar, AT_DOCK);
  assert.equal(full.fleetTitle, 'Your aircraft · 5 of 5');
  assert.deepEqual(full.planes, []);
  assert.equal(full.full, 'The hangar is full: 5 aircraft.');
  assert.equal(full.aircraft, 'Beaver C-GFLD · 400 kg or 4 seats · 3 jobs a board');

  assert.equal(boughtText(hangar, 'beaver'), 'Bought: Beaver C-GFLD');
  assert.equal(boughtText(hangar, 'radio'), 'Fitted');
});

test('restoring: unknown and repeated aircraft, upgrades and paints are dropped; never an empty fleet', () => {
  assert.deepEqual(restoreHangar(null), createHangar());
  assert.deepEqual(restoreHangar({ plane: 'zeppelin', planes: ['zeppelin'], upgrades: ['stol', 'warp', 'stol', 'pod'] }),
    Object.assign(createHangar(), { upgrades: ['stol', 'pod'] }));
  const hangar = hangarWith('pod', 'radio');
  assert.deepEqual(saved(hangar), hangar);

  const damaged = restoreHangar({
    v: 2,
    fleet: [
      { id: 'a1', type: 'beaver', registration: 'C-GFLT' },
      { id: 'a2', type: 'zeppelin', registration: 'C-GFLA' }, // unknown type
      { id: 'a1', type: 'beaver', registration: 'C-GFLB' }, // repeated id
      { id: 'a3', type: 'seaeagle', registration: 'C-GFLT' }, // repeated registration
      { id: 'x4', type: 'beaver', registration: 'C-GFLC' }, // not an aircraft id
      { id: 'a5', type: 'otter', registration: 'C-GFLD' }, // an Otter is the Sea Eagle
      'junk',
    ],
    flown: 'a2',
  });
  assert.deepEqual(damaged.fleet, [START, { id: 'a5', type: 'seaeagle', registration: 'C-GFLD' }]);
  assert.equal(damaged.flown, 'a1', 'the aircraft flown was dropped: the first is flown');
  const next = saved(damaged);
  buy(next, 'beaver');
  assert.equal(next.fleet[2].id, 'a6', 'a new id after the highest');
  assert.deepEqual(restoreHangar({ v: 2, fleet: [] }), createHangar(), 'an empty fleet: the starting one');
  const many = [1, 2, 3, 4, 5, 6, 7].map(n => ({ id: 'a' + n, type: 'beaver', registration: 'R' + n }));
  assert.equal(restoreHangar({ v: 2, fleet: many, flown: 'a7' }).fleet.length, FLEET.MAX_AIRCRAFT, 'never more than the limit');
});

/* ---- older saves: types owned become the fleet; the Otter became the Sea Eagle ---- */

test('a save from before the fleet: each type owned becomes an aircraft; the one flown keeps C-GFLT', () => {
  const both = restoreHangar({ plane: 'beaver', planes: ['beaver', 'seaeagle'], upgrades: ['pod'], paint: 'ocean', paints: ['classic', 'ocean'] });
  assert.deepEqual(both, {
    v: 2,
    fleet: [START, { id: 'a2', type: 'seaeagle', registration: 'C-GFLA' }],
    flown: 'a1',
    upgrades: ['pod'],
    paint: 'ocean',
    paints: ['classic', 'ocean'],
  });
  const seaEagle = restoreHangar({ plane: 'seaeagle', planes: ['beaver', 'seaeagle'], upgrades: [] });
  assert.deepEqual(seaEagle.fleet, [{ id: 'a1', type: 'beaver', registration: 'C-GFLA' }, { id: 'a2', type: 'seaeagle', registration: 'C-GFLT' }]);
  assert.deepEqual(flownAircraft(seaEagle), { id: 'a2', type: 'seaeagle', registration: 'C-GFLT' }, 'the aircraft flown keeps the registration its model wears');
  assert.deepEqual(restoreHangar({ plane: 'beaver', planes: ['beaver'] }), createHangar(), 'the Beaver alone: as a new hangar');
  // converted once: read again it is the same
  assert.deepEqual(saved(seaEagle), seaEagle);
});

test('a save from before the fleet with Coast Air pilots: the fleet\'s registrations keep clear of theirs', () => {
  const pilots = ['C-GFLA', 'C-GFLB'];
  const hangar = restoreHangar({ plane: 'beaver', planes: ['beaver', 'seaeagle'] }, pilots);
  assert.deepEqual(fleetRegistrations(hangar), ['C-GFLT', 'C-GFLC']);
  buy(hangar, 'beaver', pilots);
  assert.deepEqual(fleetRegistrations(hangar), ['C-GFLT', 'C-GFLC', 'C-GFLD']);
  // a fleet save is read as it is: its registrations were kept clear when they were given
  assert.deepEqual(saved(hangar, ['C-GFLC']), hangar);
});

test('a save that owns the Otter owns the Sea Eagle; one that was flying it flies the Sea Eagle', () => {
  assert.deepEqual(RENAMED_PLANES, { otter: 'seaeagle' });
  assert.equal(planeIdNow('otter'), 'seaeagle');
  assert.equal(planeIdNow('beaver'), 'beaver');
  assert.equal(planeIdNow('constructor'), 'constructor', 'only its own names');

  // flying the Otter at the moment of saving, upgrades and a paint with it
  const flying = restoreHangar({ plane: 'otter', planes: ['beaver', 'otter'], upgrades: ['pod', 'radio'], paint: 'forest', paints: ['classic', 'forest'] });
  assert.deepEqual(flying, {
    v: 2,
    fleet: [{ id: 'a1', type: 'beaver', registration: 'C-GFLA' }, { id: 'a2', type: 'seaeagle', registration: 'C-GFLT' }],
    flown: 'a2',
    upgrades: ['pod', 'radio'],
    paint: 'forest',
    paints: ['classic', 'forest'],
  });
  assert.deepEqual(capacityOf(flying), { cargoKg: 950, seats: 8, boardJobs: BOARD_JOBS + 2 }, 'what it carried, it carries');
  assert.equal(fitOf(flying, STANDARD).airframe, 'seaeagle');
  assert.equal(lookOf(flying).model, 'seaeagle');
  assert.equal(hangarModel(flying, AT_DOCK).fleet.find(row => row.type === 'seaeagle').state, 'flying');

  // owned, the Beaver flown
  const owned = restoreHangar({ plane: 'beaver', planes: ['beaver', 'otter'], upgrades: [] });
  assert.deepEqual([flownType(owned), owned.fleet.map(a => a.type)], ['beaver', ['beaver', 'seaeagle']]);
  assert.equal(flyBlock(owned, 'seaeagle', AT_DOCK), null, 'it can be flown without buying it again');
});

test('older saves: a save with both names has one Sea Eagle; the Otter cannot be bought or flown by its old name', () => {
  const both = restoreHangar({ plane: 'otter', planes: ['otter', 'seaeagle', 'beaver', 'otter'], upgrades: [] });
  assert.deepEqual([flownType(both), both.fleet.map(a => a.type)], ['seaeagle', ['beaver', 'seaeagle']]);
  assert.equal(flownType(restoreHangar({ plane: 'otter', planes: ['beaver'] })), START_PLANE, 'flown but never owned: the starting aircraft');
  assert.equal(PLANES.otter, undefined);
  assert.equal(buyBlock(createHangar(), 'otter', AT_DOCK), 'unknown');
  assert.equal(flyBlock(both, 'otter', AT_DOCK), 'unknown');
  assert.equal(priceOf('seaeagle'), 10000, 'the price is the Otter\'s');
  // a restored hangar saves under the new name
  assert.equal(JSON.stringify(both).indexOf('otter'), -1);
});

test('what the hangar shows: the aircraft in a line, a row per upgrade with Buy where it can be bought', () => {
  const model = hangarModel(hangarWith('pod'), { moneyUsd: 2100, atDock: true, hasJob: false });
  assert.equal(model.aircraft, 'Beaver C-GFLT · 550 kg or 4 seats · 3 jobs a board');
  assert.equal(model.note, null);
  const rows = Object.fromEntries(model.upgrades.map(row => [row.id, row]));
  assert.deepEqual(rows.pod, { id: 'pod', name: 'Cargo pod', effect: UPGRADES[1].effect, price: '$1,500', state: 'fitted', button: null });
  assert.deepEqual([rows.radio.state, rows.radio.button, rows.radio.price], ['buy', 'Buy', '$1,200']);
  assert.deepEqual([rows.fairings.state, rows.fairings.button], ['buy', 'Buy']);
  assert.deepEqual([rows.stol.state, rows.stol.button], ['wait', null], 'not enough money: the price, no button');
  assert.equal(model.fleet.find(row => row.id === 'a1').state, 'flying');

  const away = hangarModel(createHangar(), { moneyUsd: 99999, atDock: false, hasJob: false });
  assert.equal(away.note, 'Taxi up to a dock to buy or change aircraft.');
  assert.ok(away.upgrades.every(row => row.state === 'wait' && row.button === null));
  assert.ok(away.planes.every(row => row.state === 'wait' && row.button === null));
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

test('each type has factory colours of its own: the Beaver red and white, the Sea Eagle steel blue over white', () => {
  const parts = ['accent', 'body', 'nose', 'trim'];
  for (const id of Object.keys(PLANES)) {
    const factory = PLANES[id].factory;
    assert.equal(typeof factory.name, 'string');
    assert.deepEqual(Object.keys(factory.colors).sort(), parts, id);
    for (const part of parts) assert.ok(Number.isInteger(factory.colors[part]) && factory.colors[part] <= 0xffffff, `${id} ${part}`);
    assert.equal(new Set(parts.map(part => factory.colors[part])).size, 4, `${id}: four colours apart, so each part is found by its colour`);
    assert.equal(PLANES[id].swatch.length, 2);
    for (const part of PLANES[id].swatch) assert.ok(parts.includes(part), `${id} swatch ${part}`);
  }
  assert.deepEqual(PLANES.beaver.factory, { name: 'Red & white', colors: { body: 0xdcdeda, accent: 0x9e1b1d, trim: 0xd29a32, nose: 0x1a283a } },
    'the Beaver\'s are the paint its model is built with (aircraft-look.js basePaint)');
  assert.equal(PLANES.seaeagle.factory.name, 'Steel blue & white');
  const blue = PLANES.seaeagle.factory.colors.accent;
  const [r, g, b] = [blue >> 16, (blue >> 8) & 0xff, blue & 0xff];
  assert.ok(b > g && g > r && b - r > 50 && b < 0xa0, `a deep, greyish steel blue: #${blue.toString(16)}`);
  // the factory paint is no paint: either type is drawn as its model is built
  assert.equal(paintColorsOf('classic', 'beaver'), null);
  assert.equal(paintColorsOf('classic', 'seaeagle'), null);
  assert.deepEqual(wornColorsOf('classic', 'seaeagle'), PLANES.seaeagle.factory.colors);
  assert.deepEqual(wornColorsOf('classic', 'beaver'), PLANES.beaver.factory.colors);
  assert.equal(paintColorsOf('pink', 'beaver'), null, 'an unknown paint is none');
});

test('a paint is laid out on the type flown: the Beaver wears every scheme as it is, the Sea Eagle its own where it has one', () => {
  for (const paint of PAINTS) assert.equal(paintColorsOf(paint.id, 'beaver'), paint.colors, `${paint.id} on the Beaver`);
  const ocean = PAINTS.find(paint => paint.id === 'ocean');
  assert.equal(paintColorsOf('ocean', 'seaeagle'), ocean.colors, 'blue over the factory white');
  assert.deepEqual(wornColorsOf('ocean', 'seaeagle'), Object.assign({}, PLANES.seaeagle.factory.colors, ocean.colors));
  // over the split the Sea Eagle wears the accent: Bush yellow and Midnight would be black and orange there
  const sun = paintColorsOf('sun', 'seaeagle');
  assert.deepEqual([sun.body, sun.accent], [0xe2b02a, 0xe2b02a], 'yellow all over');
  assert.equal(sun.trim, 0x1b1c1f, 'with a black line');
  const night = paintColorsOf('night', 'seaeagle');
  assert.deepEqual([night.body, night.accent, night.trim], [0x2a3540, 0x2a3540, 0xe0742a], 'dark all over, an orange line');
  for (const paint of PAINTS) {
    for (const colors of Object.values(paint.byPlane || {})) {
      assert.deepEqual(Object.keys(colors).sort(), ['accent', 'body', 'nose', 'trim'], `${paint.id}: a type's own layout gives every part`);
    }
  }
  const hangar = createHangar();
  buy(hangar, 'seaeagle');
  buy(hangar, 'sun');
  assert.deepEqual(lookOf(hangar), { model: 'seaeagle', paint: sun });
  fly(hangar, 'beaver');
  assert.deepEqual(lookOf(hangar), { paint: PAINTS.find(paint => paint.id === 'sun').colors });
});

test('the factory paint is called by the colours of the type flown; the others by their names', () => {
  assert.equal(paintNameOf('classic', 'beaver'), 'Red & white');
  assert.equal(paintNameOf('classic', 'seaeagle'), 'Steel blue & white');
  assert.equal(paintNameOf('forest', 'seaeagle'), 'Forest green');
  assert.equal(paintNameOf('pink', 'beaver'), '');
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
  assert.equal(chips[0].name, 'Red & white');
  const away = hangarModel(hangar, { moneyUsd: 0, atDock: false, hasJob: false }).paints;
  assert.deepEqual(away.map(chip => chip.state), ['wait', 'on', 'wait', 'wait', 'wait']);
});

test('with the Sea Eagle flown, the chips show what the Sea Eagle wears: its factory colours by name and swatch', () => {
  const hangar = createHangar();
  buy(hangar, 'seaeagle');
  const hex = n => '#' + n.toString(16).padStart(6, '0');
  const chips = hangarModel(hangar, { moneyUsd: 0, atDock: true, hasJob: false }).paints;
  const factory = PLANES.seaeagle.factory.colors;
  assert.deepEqual([chips[0].name, chips[0].state], ['Steel blue & white', 'on']);
  assert.deepEqual(chips[0].swatch, [hex(factory.accent), hex(factory.body)], 'steel blue over white, as it lies on the aircraft');
  assert.deepEqual(chips.slice(1).map(chip => chip.name), ['Ocean blue', 'Forest green', 'Bush yellow', 'Midnight']);
  const swatch = id => chips.find(chip => chip.id === id).swatch;
  assert.deepEqual(swatch('ocean'), ['#1d5a8c', hex(factory.body)], 'over the Sea Eagle\'s own white');
  assert.deepEqual(swatch('forest'), ['#24573b', '#e4dcc2'], 'green over cream');
  assert.deepEqual(swatch('sun'), ['#e2b02a', '#1b1c1f'], 'one colour all over: its line is the second');
  assert.deepEqual(swatch('night'), ['#2a3540', '#e0742a']);
  fly(hangar, 'beaver');
  assert.equal(hangarModel(hangar, { moneyUsd: 0, atDock: true, hasJob: false }).paints[0].name, 'Red & white', 'back on the Beaver');
});
