import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CARGO_LABEL, MAX_CARGO_KG, MAX_TAKEOFF_MASS_KG } from '../../js/features/aircraft/config.js';
import {
  addCargo, cargoKg, cargoRoomKg, createManifest, describeCargo, isOverweight, leavableKg, overweightKg,
  reconcileLoad, removeCargo, syncCargo,
} from '../../js/features/aircraft/load-model.js';

test('loading adds cargo, merges the same label and keeps the loading order', () => {
  const manifest = createManifest();
  assert.deepEqual(addCargo(manifest, { kg: 100, label: 'Mail' }), { loadedKg: 100, refusedKg: 0 });
  addCargo(manifest, { kg: 50, label: 'Fuel drums' });
  addCargo(manifest, { kg: 20, label: 'Mail' });
  assert.equal(cargoKg(manifest), 170);
  assert.deepEqual(describeCargo(manifest), {
    kg: 170,
    label: 'Mail + Fuel drums',
    items: [{ label: 'Mail', kg: 120, fixed: false }, { label: 'Fuel drums', kg: 50, fixed: false }],
  });
});

test('cargo without a label gets the default one; bad amounts load nothing', () => {
  const manifest = createManifest();
  addCargo(manifest, { kg: 10 });
  assert.equal(manifest.items[0].label, DEFAULT_CARGO_LABEL);
  assert.equal(addCargo(manifest, { kg: NaN }).loadedKg, 0);
  assert.equal(addCargo(manifest, { kg: -5 }).loadedKg, 0);
  assert.equal(addCargo(manifest, null).loadedKg, 0);
});

test('a bigger airframe: its own hold and take-off weight limits', () => {
  const manifest = createManifest();
  assert.deepEqual(addCargo(manifest, { kg: 900 }, 1000), { loadedKg: 900, refusedKg: 0 });
  assert.deepEqual(addCargo(manifest, { kg: 200 }, 1000), { loadedKg: 100, refusedKg: 100 });
  assert.equal(isOverweight(MAX_TAKEOFF_MASS_KG + 500, 3150), false);
  assert.equal(overweightKg(3200, 3150), 50);
});

test('the hold takes at most MAX_CARGO_KG; the rest is refused', () => {
  const manifest = createManifest();
  const result = addCargo(manifest, { kg: MAX_CARGO_KG + 50 });
  assert.deepEqual(result, { loadedKg: MAX_CARGO_KG, refusedKg: 50 });
  assert.equal(cargoRoomKg(manifest), 0);
});

test('unloading: everything, a part (last loaded first), or one label', () => {
  const manifest = createManifest();
  addCargo(manifest, { kg: 100, label: 'Mail' });
  addCargo(manifest, { kg: 60, label: 'Tools' });
  const part = removeCargo(manifest, { kg: 80 });
  assert.equal(part.kg, 80);
  assert.deepEqual(part.items, [{ label: 'Mail', kg: 20, fixed: false }, { label: 'Tools', kg: 60, fixed: false }]);
  assert.equal(cargoKg(manifest), 80);
  addCargo(manifest, { kg: 30, label: 'Tools' });
  const mail = removeCargo(manifest, { label: 'Mail' });
  assert.equal(mail.kg, 80);
  const rest = removeCargo(manifest);
  assert.equal(rest.kg, 30);
  assert.equal(rest.label, 'Tools');
  assert.equal(cargoKg(manifest), 0);
  assert.equal(removeCargo(manifest).kg, 0);
});

test('fixed cargo (passengers) is not offered to be left behind', () => {
  const manifest = createManifest();
  addCargo(manifest, { kg: 80, label: 'Passenger', fixed: true });
  addCargo(manifest, { kg: 40, label: 'Bags' });
  assert.equal(leavableKg(manifest), 40);
  const left = removeCargo(manifest, { kg: 100, leavableOnly: true });
  assert.equal(left.kg, 40);
  assert.equal(cargoKg(manifest), 80);
});

test('a payload written directly is picked up as unnamed cargo', () => {
  const manifest = createManifest();
  addCargo(manifest, { kg: 50, label: 'Mail' });
  assert.equal(syncCargo(manifest, 50), false, 'in line: nothing changes');
  assert.equal(syncCargo(manifest, 90), true);
  assert.deepEqual(manifest.items, [{ label: DEFAULT_CARGO_LABEL, kg: 90, fixed: false }]);
  assert.equal(reconcileLoad(manifest, 160, 260), 160);
  assert.equal(cargoKg(manifest), 100);
  assert.equal(reconcileLoad(manifest, 160, 80), 80, 'below the crew weight: the crew changed, the hold is empty');
  assert.equal(cargoKg(manifest), 0);
});

test('overweight is a warning figure above the maximum take-off mass', () => {
  assert.equal(isOverweight(MAX_TAKEOFF_MASS_KG), false);
  assert.equal(isOverweight(MAX_TAKEOFF_MASS_KG + 1), true);
  assert.equal(overweightKg(MAX_TAKEOFF_MASS_KG + 25), 25);
  assert.equal(overweightKg(1900), 0);
});
