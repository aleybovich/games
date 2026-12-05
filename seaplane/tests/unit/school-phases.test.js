// Landing school's phase machine (js/features/school/phase-model.js): exits, cues and targets, flown by a
// scripted flight that moves through the circuit the way the aircraft does.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as CFG from '../../js/features/school/config.js';
import { createCircuit, toLocal, toWorld } from '../../js/features/school/circuit-model.js';
import {
  CUES, PHASE_IDS, createPhaseMachine, createTargets, cueText, isFinished, jumpToPhase, levelLeadM, phaseAt,
  phaseIndex, phaseTargets, stepPhase, turnLeadM,
} from '../../js/features/school/phase-model.js';

const DT = 0.5;
const circuit = createCircuit({ x: 0, z: 0, headingDeg: 0, side: 'left' }, CFG.CIRCUIT);

function flightAt(along, cross, overrides = {}) {
  const p = toWorld(circuit, along, cross, {});
  const f = {
    x: p.x, z: p.z, along: 0, cross: 0, heightM: 0, kt: 0, vsMs: 0, pitchDeg: 0, bankDeg: 0, headingDeg: 0, trackDeg: 0,
    gsMs: 0, flaps: 0, flapPos: 0, throttle: 0, onWater: true, airTimeS: 0, waterTimeS: 10, stall: false,
    windX: 0, windZ: 0, pitchRateRad: 0, ...overrides,
  };
  toLocal(circuit, f.x, f.z, f);
  return f;
}

/** Steps the machine `seconds` with the same flight and returns the ids of the cues said. */
function hold(machine, f, seconds) {
  const said = [];
  for (let t = 0; t < seconds; t += DT) {
    stepPhase(machine, f, circuit, DT, CFG);
    said.push(...machine.due.map(cue => cue.id));
  }
  return said;
}

const air = (along, cross, more) => flightAt(along, cross, { onWater: false, airTimeS: 30, waterTimeS: 0, gsMs: 40, ...more });

test('the phases, in the order the circuit is flown', () => {
  assert.deepEqual(PHASE_IDS.slice(0, 12), [
    'prepare', 'takeoff', 'rotate', 'climb', 'crosswind', 'downwind', 'abeam', 'base', 'final', 'flare', 'rollout', 'stopped',
  ]);
  for (const id of PHASE_IDS) assert.equal(phaseAt(phaseIndex(id)), id);
  assert.equal(phaseAt(99), 'prepare');
});

test('a whole circuit: every phase in turn, every cue once, in order', () => {
  const m = createPhaseMachine();
  const said = [];
  jumpToPhase(m, 'prepare');
  said.push(...m.due.map(cue => cue.id));
  const fly = (f, seconds = 1) => said.push(...hold(m, f, seconds));
  fly(flightAt(-450, 0, { flaps: 1 }), 3.5);
  assert.equal(m.phase, 'takeoff');
  fly(flightAt(-400, 0, { flaps: 1, throttle: 1, kt: 35 }));
  fly(flightAt(-300, 0, { flaps: 1, throttle: 1, kt: 56 }));
  assert.equal(m.phase, 'rotate');
  fly(air(-100, 0, { flaps: 1, throttle: 1, kt: 62, heightM: 12, vsMs: 3 }));
  assert.equal(m.phase, 'climb');
  fly(air(100, 0, { flaps: 1, throttle: 1, kt: 70, heightM: 70, vsMs: 3 }));
  fly(air(circuit.upwindM - 300, 0, { kt: 80, heightM: 150, vsMs: 3 }));
  assert.equal(m.phase, 'crosswind', 'the crosswind turn starts a turn radius early');
  fly(air(circuit.upwindM, 500, { kt: 80, heightM: circuit.heightM - 2, vsMs: 0.5 }));
  assert.equal(m.levelled, true);
  fly(air(circuit.upwindM, circuit.widthM - 100, { kt: 80, heightM: circuit.heightM }));
  assert.equal(m.phase, 'downwind');
  fly(air(-10, circuit.widthM, { kt: 80, heightM: circuit.heightM }));
  assert.equal(m.phase, 'abeam');
  fly(air(-circuit.finalM + 200, circuit.widthM, { kt: 70, heightM: 200, flaps: 1, trackDeg: 180, headingDeg: 180 }));
  assert.equal(m.phase, 'base');
  fly(air(-circuit.finalM, 600, { kt: 68, heightM: 150, flaps: 1, trackDeg: 90, headingDeg: 90 }), 3);
  fly(air(-circuit.finalM, 600, { kt: 64, heightM: 150, flaps: 2, trackDeg: 90, headingDeg: 90 }));
  fly(air(-circuit.finalM, 200, { kt: 64, heightM: 130, flaps: 2, trackDeg: 90, headingDeg: 90 }));
  assert.equal(m.phase, 'final');
  fly(air(-800, 0, { kt: 63, heightM: 60, flaps: 2 }), 4);
  fly(air(-40, 0, { kt: 61, heightM: 4, flaps: 2 }));
  assert.equal(m.phase, 'flare');
  fly(flightAt(60, 0, { kt: 55, flaps: 2, gsMs: 25, waterTimeS: 0.1 }), 3);
  assert.equal(m.phase, 'rollout');
  fly(flightAt(200, 0, { kt: 2, flaps: 2, gsMs: 1 }), 2);
  assert.equal(m.phase, 'stopped');
  assert.equal(isFinished(m), true);
  assert.deepEqual(said, [
    'flaps-takeoff', 'full-power', 'on-step', 'rotate', 'climb', 'flaps-up', 'crosswind', 'level-off', 'downwind', 'abeam',
    'base', 'flaps-30', 'final', 'lined-up', 'flare', 'touchdown', 'slow-down', 'stopped',
  ]);
});

test('prepare waits for flaps and a moment, or goes at once when the pilot opens the throttle', () => {
  const m = createPhaseMachine();
  hold(m, flightAt(-450, 0, { flaps: 1 }), 2);
  assert.equal(m.phase, 'prepare');
  const quick = createPhaseMachine();
  hold(quick, flightAt(-450, 0, { throttle: 1 }), DT);
  assert.equal(quick.phase, 'takeoff');
});

test('the level-off begins earlier the faster the climb', () => {
  assert.equal(levelLeadM({ vsMs: 0 }, CFG), CFG.CIRCUIT.LEVEL_LEAD_M);
  assert.ok(levelLeadM({ vsMs: 5 }, CFG) > CFG.CIRCUIT.LEVEL_LEAD_M);
  assert.ok(turnLeadM({ gsMs: 45 }, CFG) > turnLeadM({ gsMs: 30 }, CFG));
});

test('a go-around: too high past the touchdown point, or far off the line late; then climb again', () => {
  const m = createPhaseMachine();
  jumpToPhase(m, 'final');
  hold(m, air(250, 0, { kt: 65, heightM: 40, flaps: 2 }), DT);
  assert.equal(m.phase, 'goaround');
  assert.equal(m.goArounds, 1);
  assert.equal(m.levelled, false);
  hold(m, air(300, 0, { kt: 70, heightM: 60, vsMs: 2, flaps: 1 }), CFG.PHASES.GO_AROUND_S + 1);
  assert.equal(m.phase, 'climb');
  const wide = createPhaseMachine();
  jumpToPhase(wide, 'final');
  hold(wide, air(-300, 200, { kt: 65, heightM: 30, flaps: 2 }), DT);
  assert.equal(wide.phase, 'goaround');
});

test('landing on the water from the circuit, or bouncing off it', () => {
  const m = createPhaseMachine();
  jumpToPhase(m, 'downwind');
  hold(m, flightAt(300, circuit.widthM, { kt: 50, waterTimeS: 1.5 }), DT);
  assert.equal(m.phase, 'rollout');
  hold(m, flightAt(300, circuit.widthM, { onWater: false, airTimeS: 1, heightM: 2, kt: 50 }), DT);
  assert.equal(m.phase, 'flare', 'a bounce flares again');
});

test('targets: speeds, flaps and how the speed is held, by phase', () => {
  const m = createPhaseMachine();
  const t = createTargets();
  jumpToPhase(m, 'climb');
  phaseTargets(m, air(100, 0, { flaps: 1, heightM: 30 }), circuit, CFG, t);
  assert.deepEqual([t.speedKt, t.speedBy, t.power, t.flaps, t.vertical], [70, 'pitch', 1, 1, 'climb']);
  phaseTargets(m, air(100, 0, { flaps: 0, heightM: 90 }), circuit, CFG, t);
  assert.deepEqual([t.speedKt, t.flaps], [CFG.SPEEDS.CLIMB_CLEAN_KT, 0]);
  m.levelled = true;
  jumpToPhase(m, 'downwind');
  m.levelled = true;
  phaseTargets(m, air(500, circuit.widthM, { heightM: circuit.heightM }), circuit, CFG, t);
  assert.deepEqual([t.speedKt, t.speedBy, t.vertical, t.heightM, t.vsRefMs], [80, 'power', 'path', circuit.heightM, 0]);
  jumpToPhase(m, 'abeam');
  phaseTargets(m, air(-100, circuit.widthM, { kt: 85, heightM: circuit.heightM }), circuit, CFG, t);
  assert.equal(t.flaps, 0, 'no flaps above their speed');
  phaseTargets(m, air(-100, circuit.widthM, { kt: 78, heightM: circuit.heightM }), circuit, CFG, t);
  assert.deepEqual([t.speedKt, t.flaps], [CFG.SPEEDS.DESCENT_KT, 1]);
  assert.ok(t.heightM < circuit.heightM && t.vsRefMs < 0, 'coming down after abeam');
  jumpToPhase(m, 'base');
  phaseTargets(m, air(-circuit.finalM, 900, { kt: 70, flaps: 1, trackDeg: 180, bankDeg: 20 }), circuit, CFG, t);
  assert.equal(t.flaps, 1, 'flaps 30 waits for the turn onto base');
  m.timeS = 3;
  phaseTargets(m, air(-circuit.finalM, 900, { kt: 70, flaps: 1, trackDeg: 90, bankDeg: 0 }), circuit, CFG, t);
  assert.deepEqual([t.flaps, t.speedKt], [2, CFG.SPEEDS.APPROACH_KT]);
  jumpToPhase(m, 'final');
  phaseTargets(m, air(-600, 0, { kt: 63, flaps: 2 }), circuit, CFG, t);
  assert.equal(t.bankMaxDeg, CFG.AUTOPILOT.BANK_MAX_FINAL_DEG, 'gentle banks once lined up');
  near(t.heightM, 600 * Math.tan(CFG.CIRCUIT.GLIDE_DEG * Math.PI / 180), 1e-9);
  jumpToPhase(m, 'flare');
  phaseTargets(m, air(-10, 0, { heightM: 3, flaps: 2 }), circuit, CFG, t);
  assert.deepEqual([t.vertical, t.power], ['flare', CFG.AUTOPILOT.POWER_FLARE]);
  phaseTargets(m, air(-10, 0, { heightM: 0.2, flaps: 2 }), circuit, CFG, t);
  assert.equal(t.power, 0, 'idle just above the water');
});

function near(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} vs ${expected}`);
}

test('the words: Watch says what it does, Guided what to do, with headings from the circuit', () => {
  const byId = Object.fromEntries(CUES.map(cue => [cue.id, cue]));
  assert.equal(cueText(byId.abeam, 'watch', circuit, CFG), 'Abeam the landing spot: power back, flaps 15');
  assert.equal(cueText(byId.downwind, 'guided', circuit, CFG), 'Turn left to 180° for downwind');
  assert.equal(cueText(byId.final, 'guided', circuit, CFG), 'Turn final to 360°, line up');
  assert.equal(cueText(byId.climb, 'watch', circuit, CFG), 'Climbing to 800 ft at 70 kt');
  for (const cue of CUES) {
    for (const lesson of ['watch', 'guided']) {
      const text = cueText(cue, lesson, circuit, CFG);
      assert.ok(text.length > 0 && text.length <= 60, `${cue.id} (${lesson}) is one short line: "${text}"`);
    }
  }
});

test('a rewind into an earlier phase says its cues again', () => {
  const m = createPhaseMachine();
  jumpToPhase(m, 'final');
  hold(m, air(-800, 0, { kt: 63, heightM: 60, flaps: 2 }), 4);
  const before = m.saidMask;
  jumpToPhase(m, 'final');
  assert.notEqual(m.saidMask, before);
  assert.deepEqual(m.due.map(cue => cue.id), ['final']);
});
