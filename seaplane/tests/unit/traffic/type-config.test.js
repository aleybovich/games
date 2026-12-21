// The aircraft types the traffic flies (js/features/traffic/type-config.js): the Beaver is config.js itself; the Sea
// Eagle's body is the one the work game sells (its fit), its numbers its own where they were measured to differ
// (tests/harness/type-numbers.mjs: the measurements quoted here), and the plan's limits on the safe side of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as CFG from '../../../js/features/traffic/config.js';
import {
  DEFAULT_TYPE, TYPE_BODIES, TYPE_OVERRIDES, configWith, flightNumbers, typeBody, typeConfig, typeId,
} from '../../../js/features/traffic/type-config.js';
import { PLANES } from '../../../js/features/career/hangar-config.js';
import { CAPTAIN } from '../../../js/features/career/company-config.js';

/** Measured with the core's flight model at the Sea Eagle's heaviest here, 2,465 kg (kt; m; m/s). */
const MEASURED = {
  stallCleanKt: 65.4, stallFlaps15Kt: 59.6, stallFlaps30Kt: 56.4,
  liftOffM: 295, at60mM: 778, climbGradient: 0.154, climbTurnGradient: 0.137, climbTurnRadiusM: 350,
  levelRadiusAt30DegM: 541, descentGradient: 0.045, turnDownMs: 4.5, rolloutEndPastPointM: 423,
};

test('a type not known is the Beaver; the Beaver flies by config.js itself', () => {
  assert.equal(DEFAULT_TYPE, 'beaver');
  assert.equal(typeId('seaeagle'), 'seaeagle');
  assert.equal(typeId('otter'), 'beaver');
  assert.equal(typeId(undefined), 'beaver');
  const beaver = typeConfig('beaver');
  for (const section of Object.keys(CFG)) assert.equal(beaver[section], CFG[section], section);
  assert.equal(typeConfig('otter'), beaver);
  assert.equal(typeConfig(), beaver);
  assert.deepEqual(TYPE_OVERRIDES.beaver, {});
  assert.deepEqual(typeBody('beaver').fit, { powerScale: 1, liftScale: 1, dragScale: 1 });
  assert.equal(typeBody('beaver').sound, 'radial');
});

test('the Sea Eagle\'s body is the aircraft the work game sells: its airframe and its fit, between empty and full', () => {
  const body = typeBody('seaeagle');
  const sold = PLANES.seaeagle.fit;
  assert.equal(body, TYPE_BODIES.seaeagle);
  assert.equal(body.airframe, sold.airframe);
  assert.deepEqual(body.fit, { powerScale: sold.powerScale, liftScale: sold.liftScale, dragScale: sold.dragScale });
  assert.ok(body.massKg - body.massSpreadKg / 2 > sold.emptyMassKg, 'never lighter than empty');
  assert.ok(body.massKg + body.massSpreadKg / 2 < sold.maxTakeoffMassKg, 'never over its limit');
  assert.equal(body.massKg + body.massSpreadKg / 2, 2465, 'the heaviest flown is the mass it was measured at');
  assert.equal(body.sound, 'twinTurbine');
});

test('a type\'s numbers are laid over config.js: only names config.js has, every other section the Beaver\'s own', () => {
  const eagle = typeConfig('seaeagle');
  const over = TYPE_OVERRIDES.seaeagle;
  for (const section of Object.keys(CFG)) {
    if (!over[section]) {
      assert.equal(eagle[section], CFG[section], section);
      continue;
    }
    for (const name of Object.keys(over[section])) {
      assert.ok(name in CFG[section], `${section}.${name} is a name of config.js`);
      assert.deepEqual(eagle[section][name], over[section][name]);
    }
    for (const name of Object.keys(CFG[section])) if (!(name in over[section])) assert.equal(eagle[section][name], CFG[section][name], `${section}.${name}`);
    assert.ok(Object.isFrozen(eagle[section]));
  }
  for (const section of Object.keys(over)) assert.ok(section in CFG, section);
  assert.equal(typeConfig('seaeagle'), eagle, 'made once');
  assert.deepEqual(configWith({ A: { x: 1, y: 2 }, B: 3 }, { A: { y: 5 } }), { A: { x: 1, y: 5 }, B: 3 });
});

test('the Sea Eagle\'s speeds: 108 kt in the cruise (the company\'s), each other speed a margin over its stall', () => {
  const S = typeConfig('seaeagle').SPEEDS;
  assert.equal(S.CRUISE_KT, 108);
  assert.equal(S.CRUISE_KT, CAPTAIN.CRUISE_KT.seaeagle, 'what the company counts a leg\'s time with');
  assert.ok(S.ROTATE_KT >= MEASURED.stallFlaps15Kt, 'rotates above the stall with flaps 15');
  assert.ok(S.CLIMB_KT >= 1.25 * MEASURED.stallFlaps15Kt);
  assert.ok(S.CLIMB_CLEAN_KT >= 1.3 * MEASURED.stallCleanKt);
  assert.ok(S.APPROACH_KT >= 1.2 * MEASURED.stallFlaps30Kt);
  assert.ok(S.INBOUND_KT >= 1.2 * MEASURED.stallCleanKt);
  assert.ok(typeConfig('seaeagle').PILOT.TURN_DOWN_KT >= 1.4 * MEASURED.stallCleanKt, 'a descending turn at 33 degrees of bank');
  assert.ok(S.ROTATE_KT < S.CLIMB_KT && S.CLIMB_KT < S.CLIMB_CLEAN_KT && S.CLIMB_CLEAN_KT < S.CRUISE_KT);
  assert.ok(S.APPROACH_KT < S.INBOUND_KT && S.INBOUND_KT < S.FLAPS_30_BELOW_KT && S.FLAPS_30_BELOW_KT < S.CRUISE_KT);
});

test('the planner counts on the safe side of what the Sea Eagle was measured to do', () => {
  const n = flightNumbers('seaeagle');
  const cfg = n.config;
  assert.ok(n.turnRadiusM > MEASURED.levelRadiusAt30DegM, 'level turns planned wider than flown: ' + n.turnRadiusM);
  assert.ok(n.climbTurnRadiusM > MEASURED.climbTurnRadiusM, 'climbing turns planned wider than flown');
  assert.ok(n.climbGradient < MEASURED.climbGradient && n.climbTurnGradient < MEASURED.climbTurnGradient, 'climbs planned flatter than flown');
  assert.ok(n.descentGradient < MEASURED.descentGradient, 'the way down planned flatter than flown');
  assert.ok(cfg.FERRY.CLIMB_AHEAD_GRADIENT < MEASURED.descentGradient, 'the cruise climbs as it descends: 2.5 m/s');
  assert.ok(n.turnDownMs < MEASURED.turnDownMs, 'a descending turn planned slower down than flown');
  assert.ok(n.liftoffM > MEASURED.liftOffM && n.takeoffWaterM <= MEASURED.at60mM, 'off the water before the lift-off planned; 60 m up past the water asked for');
  assert.ok(n.landingWaterM - CFG.FERRY.LANDING_RUN_M >= 140, 'the landing floats 140 m farther than the Beaver\'s');
  assert.ok(cfg.APPROACH.RUN_MIN_M >= MEASURED.rolloutEndPastPointM + 200, 'a traffic arrival\'s water past the touchdown point');
  assert.ok(Math.abs(cfg.PLAN.TURN_RADIUS_M - n.turnRadiusM) < 10, 'a turn is led by the planned radius');
});

test('the Sea Eagle looks at the ground as far ahead in metres as the Beaver; its plan looks farther than its pilot', () => {
  const eagle = typeConfig('seaeagle');
  const kt = 1 / CFG.UNITS.KT_PER_MS;
  const last = list => list[list.length - 1];
  const beaverM = last(CFG.TERRAIN.LOOK_S) * CFG.SPEEDS.CRUISE_KT * kt;
  const eagleM = last(eagle.TERRAIN.LOOK_S) * eagle.SPEEDS.CRUISE_KT * kt;
  assert.ok(Math.abs(eagleM - beaverM) < 0.05 * beaverM, `${eagleM} m beside the Beaver's ${beaverM} m`);
  assert.equal(eagle.TERRAIN.LOOK_S.length, CFG.TERRAIN.LOOK_S.length);
  assert.ok(eagle.FERRY.FLOOR_SPEED_MS * last(eagle.TERRAIN.LOOK_S) > eagleM + 100, 'the plan looks farther along the path');
  assert.ok(eagle.FERRY.FLOOR_SPEED_MS > eagle.SPEEDS.CRUISE_KT * kt);
});

test('the Sea Eagle holds a terrain floor on the path, at a rate it was measured to hold, and climbs at full power only from 250 m', () => {
  const eagle = typeConfig('seaeagle');
  const A = eagle.AUTOPILOT;
  // measured at 2,465 kg at the cruise: 4 m/s up at 0.92 of the power (0.96 in a turn at 34 degrees), 5 m/s wants all of it
  assert.equal(A.PATH_VS_MAX_MS, 4);
  assert.ok(A.PATH_VS_MAX_MS > CFG.AUTOPILOT.PATH_VS_MAX_MS, 'more than the Beaver\'s');
  assert.ok(eagle.PILOT.CLIMB_FOR_FLOOR_M >= 4 * CFG.PILOT.CLIMB_FOR_FLOOR_M, 'no full-power climb for a floor seen for a moment');
  // the plan still counts on the cautious way: up to a higher leg and down flatter than the path's 4 m/s at the cruise
  const cruiseMs = eagle.SPEEDS.CRUISE_KT / CFG.UNITS.KT_PER_MS;
  assert.ok(eagle.FERRY.CLIMB_AHEAD_GRADIENT < A.PATH_VS_MAX_MS / cruiseMs);
  assert.ok(eagle.FERRY.DESCENT_MS / eagle.FERRY.DESCENT_SPEED_MS < A.PATH_VS_MAX_MS / cruiseMs);
  for (const name of Object.keys(CFG.AUTOPILOT)) if (name !== 'PATH_VS_MAX_MS') assert.equal(A[name], CFG.AUTOPILOT[name], name);
});

test('flightNumbers: what a type flies by, for whoever plans with it', () => {
  const beaver = flightNumbers('beaver');
  const eagle = flightNumbers('seaeagle');
  assert.equal(beaver.type, 'beaver');
  assert.equal(flightNumbers('otter').type, 'beaver');
  assert.equal(beaver.config, typeConfig('beaver'));
  assert.equal(beaver.cruiseKt, CFG.SPEEDS.CRUISE_KT);
  assert.equal(eagle.cruiseKt, 108);
  assert.equal(eagle.body, TYPE_BODIES.seaeagle);
  assert.ok(eagle.turnRadiusM > beaver.turnRadiusM && eagle.climbTurnRadiusM > beaver.climbTurnRadiusM, 'faster: wider turns');
  assert.ok(eagle.descentGradient < beaver.descentGradient, 'the same 2.5 m/s down at a higher speed is flatter');
  assert.ok(eagle.approachKt > beaver.approachKt && eagle.rotateKt > beaver.rotateKt);
  assert.equal(eagle.taxiMs, beaver.taxiMs);
  assert.equal(eagle.landingWaterM, 1000);
  assert.equal(beaver.landingWaterM, CFG.FERRY.LANDING_RUN_M);
});
