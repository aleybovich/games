import test from 'node:test';
import assert from 'node:assert/strict';
import { LOW_FUEL_KG, MAX_TAKEOFF_MASS_KG } from '../../js/features/aircraft/config.js';
import { createSystems } from '../../js/features/aircraft/systems-model.js';

/** A stand-in for sim.aircraft (js/api/aircraft.js) with the same defaults. */
function standInAircraft() {
  return {
    emptyMassKg: 1560,
    payloadKg: 160,
    fuelKg: 180,
    fuelCapacityKg: 260,
    engine: { running: true, powerScale: 1 },
    totalMassKg() {
      return this.emptyMassKg + this.payloadKg + this.fuelKg;
    },
  };
}

function setUp(level) {
  const aircraft = standInAircraft();
  const systems = createSystems(aircraft);
  systems.setLevel(level);
  return { aircraft, systems };
}

test('cargo goes on top of the crew and writes the payload the physics reads', () => {
  const { aircraft, systems } = setUp('off');
  const result = systems.load({ kg: 120, label: 'Mail' });
  assert.equal(result.loadedKg, 120);
  assert.equal(aircraft.payloadKg, 280);
  const payload = systems.payload();
  assert.equal(payload.kg, 120);
  assert.equal(payload.crewKg, 160);
  assert.equal(payload.massKg, 2020);
  assert.equal(payload.label, 'Mail');
  const removed = systems.unload({ kg: 50 });
  assert.equal(removed.kg, 50);
  assert.equal(aircraft.payloadKg, 230);
  assert.equal(systems.unload().kg, 70);
  assert.equal(aircraft.payloadKg, 160);
});

test('loading above the maximum take-off mass is allowed but reported', () => {
  const { aircraft, systems } = setUp('real');
  const room = MAX_TAKEOFF_MASS_KG - aircraft.totalMassKg();
  assert.equal(systems.load({ kg: room }).overweight, false);
  assert.equal(systems.load({ kg: 30 }).overweight, true);
  assert.equal(systems.payload().overweight, true);
});

test('setCrew changes the crew weight and keeps the cargo; restoreDefaults brings the default crew back', () => {
  const { aircraft, systems } = setUp('off');
  systems.load({ kg: 200, label: 'Groceries' });
  assert.equal(systems.setCrew(80), 80);
  assert.equal(aircraft.payloadKg, 280);
  const payload = systems.payload();
  assert.equal(payload.crewKg, 80);
  assert.equal(payload.kg, 200);
  assert.equal(payload.totalKg, 280);
  assert.equal(systems.setCrew(-5), 0, 'a negative weight reads as none');
  assert.equal(systems.setCrew(Number.NaN), 0);
  systems.restoreDefaults();
  assert.equal(systems.payload().crewKg, 160);
  assert.equal(aircraft.payloadKg, 160);
});

test('a payload written straight into the aircraft is picked up', () => {
  const { aircraft, systems } = setUp('off');
  aircraft.payloadKg = 300;
  assert.equal(systems.payload().kg, 140);
  assert.equal(systems.unload().kg, 140);
  assert.equal(aircraft.payloadKg, 160);
});

test('Off: nothing burns, the fuel stays at its default and cannot be changed', () => {
  const { aircraft, systems } = setUp('off');
  systems.burn(1, 3600);
  assert.equal(aircraft.fuelKg, 180);
  assert.equal(systems.refuel(50), 0);
  assert.equal(systems.setFuel(20), 180);
  assert.equal(aircraft.fuelKg, 180);
  assert.equal(systems.fuel().enduranceMin, Infinity);
  assert.equal(systems.fuel().burning, false);
  assert.equal(systems.takeLowFuelNotice(), false);
});

test('Real: fuel burns with power and the engine stops when the tank runs dry', () => {
  const { aircraft, systems } = setUp('real');
  systems.burn(1, 1800); // half an hour at full power: about 48 kg
  assert.ok(aircraft.fuelKg > 125 && aircraft.fuelKg < 140, `${aircraft.fuelKg} kg left`);
  const fuel = systems.fuel();
  assert.equal(fuel.capacityKg, 260);
  assert.ok(fuel.enduranceMin > 60 && fuel.enduranceMin < 120, `${fuel.enduranceMin} min`);
  systems.burn(1, 4 * 3600);
  assert.equal(aircraft.fuelKg, 0);
  assert.equal(aircraft.engine.running, false);
  assert.deepEqual(systems.engine(), { running: false, failed: true, reason: 'fuel' });
  assert.equal(systems.restore(), false, 'no restart on an empty tank');
  assert.equal(systems.refuel(40), 40);
  assert.equal(aircraft.engine.running, true, 'refuelling brings a starved engine back');
});

test('Real: the low-fuel notice comes once per low spell', () => {
  const { systems } = setUp('real');
  assert.equal(systems.takeLowFuelNotice(), false);
  systems.setFuel(LOW_FUEL_KG - 1);
  assert.equal(systems.takeLowFuelNotice(), true);
  assert.equal(systems.takeLowFuelNotice(), false);
  systems.refuel();
  assert.equal(systems.takeLowFuelNotice(), false);
  systems.setFuel(LOW_FUEL_KG - 5);
  assert.equal(systems.takeLowFuelNotice(), true, 're-armed by refuelling');
});

test('going back to Off puts the default fuel aboard and restarts a starved engine', () => {
  const { aircraft, systems } = setUp('real');
  systems.setFuel(0);
  systems.burn(1, 1);
  assert.equal(aircraft.engine.running, false);
  systems.setLevel('off');
  assert.equal(aircraft.fuelKg, 180);
  assert.equal(aircraft.engine.running, true);
  assert.equal(systems.level(), 'off');
  assert.equal(systems.setLevel('nonsense'), 'off');
});

test('a mission failure stays until restored; restoreDefaults gives the aircraft every task starts with', () => {
  const { aircraft, systems } = setUp('real');
  systems.load({ kg: 200 });
  systems.setFuel(50);
  systems.fail('failure');
  systems.burn(1, 1);
  assert.equal(aircraft.engine.running, false);
  systems.restoreDefaults();
  assert.equal(aircraft.payloadKg, 160);
  assert.equal(aircraft.fuelKg, 180);
  assert.equal(aircraft.engine.running, true);
  assert.equal(systems.payload().kg, 0);
  assert.equal(systems.restore(), true);
});

test('a rewind brings the fuel back and restarts an engine that starved since', () => {
  const { aircraft, systems } = setUp('real');
  systems.setFuel(1);
  const slot = systems.createRewindSlot();
  systems.captureRewind(slot);
  for (let i = 0; i < 600 && aircraft.engine.running; i++) systems.burn(1, 1);
  assert.equal(aircraft.engine.running, false);
  assert.equal(systems.engine().reason, 'fuel');
  systems.restoreRewind(slot);
  assert.equal(aircraft.fuelKg, 1);
  assert.equal(aircraft.engine.running, true);
});

test("a rewind leaves a mission's engine failure and the cargo as they are", () => {
  const { aircraft, systems } = setUp('real');
  const slot = systems.createRewindSlot();
  systems.captureRewind(slot);
  systems.load({ kg: 100, label: 'Mail' });
  systems.fail('failure');
  systems.burn(0.5, 60);
  systems.restoreRewind(slot);
  assert.equal(aircraft.fuelKg, 180);
  assert.equal(aircraft.engine.running, false);
  assert.equal(systems.cargoKg(), 100);
});

test('a rewind brings back whether the low-fuel warning was given', () => {
  const { systems } = setUp('real');
  systems.setFuel(60);
  const slot = systems.createRewindSlot();
  systems.captureRewind(slot);
  systems.setFuel(30);
  assert.equal(systems.takeLowFuelNotice(), true);
  systems.restoreRewind(slot);
  systems.setFuel(30);
  assert.equal(systems.takeLowFuelNotice(), true, 'warned again when the fuel runs low again');
});

test('at Fuel & weight Off a rewind keeps the default fuel', () => {
  const { aircraft, systems } = setUp('off');
  systems.restoreRewind({ fuelKg: 12, lowFuelTold: true });
  assert.equal(aircraft.fuelKg, 180);
  assert.equal(aircraft.engine.running, true);
});

test('fit: another airframe changes what the physics reads and the weight limits, and is checked value by value', () => {
  const { aircraft, systems } = setUp('real');
  assert.deepEqual(systems.defaultFit, {
    emptyMassKg: 1560, fuelCapacityKg: 260, maxTakeoffMassKg: MAX_TAKEOFF_MASS_KG, maxCargoKg: 600, powerScale: 1, liftScale: 1, dragScale: 1,
  });
  const fit = systems.fit({ emptyMassKg: 2000, maxTakeoffMassKg: 3150, maxCargoKg: 1000, powerScale: 1.36, liftScale: 1.1, dragScale: -3 });
  assert.equal(aircraft.emptyMassKg, 2000);
  assert.equal(aircraft.engine.powerScale, 1.36);
  assert.equal(aircraft.liftScale, 1.1);
  assert.equal(aircraft.dragScale, 1, 'a bad value reads as the default');
  assert.equal(fit.fuelCapacityKg, 260, 'what is left out is the default');
  assert.equal(systems.load({ kg: 900 }).loadedKg, 900, 'the bigger hold takes it');
  assert.equal(systems.payload().maxCargoKg, 1000);
  assert.equal(systems.payload().maxTakeoffMassKg, 3150);
  assert.equal(systems.payload().overweight, true, '2000 + 160 + 900 + 180 = 3240 kg');
  assert.equal(systems.overweightNowKg(), 90);
});

test('fit: a smaller tank takes fuel off; the default aircraft comes back at every task start', () => {
  const { aircraft, systems } = setUp('real');
  systems.setFuel(260);
  systems.fit({ fuelCapacityKg: 200, liftScale: 1.15 });
  assert.equal(aircraft.fuelKg, 200);
  assert.equal(systems.fuel().capacityKg, 200);
  systems.restoreDefaults();
  assert.equal(aircraft.fuelCapacityKg, 260);
  assert.equal(aircraft.liftScale, 1);
  assert.equal(aircraft.engine.powerScale, 1);
  assert.deepEqual(systems.currentFit(), systems.defaultFit);
  assert.deepEqual(systems.fit(null), systems.defaultFit);
});
