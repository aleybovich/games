// The people's bodies and poses (js/features/missions/rescue/body-model.js, pose-model.js). A person's
// proportions, the legs that reach for a spot on the ground, and the poses: standing, waving, walking with planted
// feet, sitting, rowing, working on an engine, pouring fuel, and the moves that take a moment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BODY, HIP_HEIGHT_M, ankleOfLeg, legToAnkle } from '../../js/features/missions/rescue/body-model.js';
import {
  MOVES, POSE_KEYS, ROW_DRIVE, SEAT_HIP_M, copyPose, createPose, mixPose, rowCycle, strideLength,
  writeIdle, writeMove, writePour, writeRow, writeSit, writeWalk, writeWave, writeWork,
} from '../../js/features/missions/rescue/pose-model.js';

const WHO = { offset: 0.7, tempo: 1 };
const OTHER = { offset: 3.1, tempo: 1.12 };
const close = (a, b, eps) => Math.abs(a - b) <= eps;
/** No joint turns (radians) or hip moves (metres) faster than this in a second: a quick limb, not a snap. */
const TOP_JOINT_RATE = 6.5;

/** A pose with every value spoilt, to see that a writer leaves nothing of the pose before. */
function spoilt() {
  const pose = createPose();
  for (const key of POSE_KEYS) pose[key] = 99;
  return pose;
}

function assertClean(pose, what) {
  for (const key of POSE_KEYS) {
    assert.ok(Number.isFinite(pose[key]), what + ': ' + key + ' is a number');
    assert.ok(Math.abs(pose[key]) < 4, what + ': ' + key + ' was written (' + pose[key] + ')');
  }
}

test('a person is seven and a half heads tall, with legs that reach the ground', () => {
  assert.ok(close(BODY.heightM / BODY.headM, 7.5, 0.2), 'heads: ' + BODY.heightM / BODY.headM);
  assert.ok(close(HIP_HEIGHT_M, BODY.ankleM + BODY.shinM + BODY.thighM, 1e-12));
  assert.ok(HIP_HEIGHT_M / BODY.heightM > 0.5 && HIP_HEIGHT_M / BODY.heightM < 0.57, 'the legs are a good half of the height');
  assert.ok(BODY.upperArmM + BODY.forearmM + BODY.handM > 0.38 * BODY.heightM, 'the hands reach mid thigh');
  assert.ok(BODY.shoulderHalfM > BODY.hipHalfM * 1.6, 'shoulders wider than the hips');
});

test('a leg bends so that its ankle is where it is asked to be', () => {
  const leg = { hip: 0, knee: 0, ankle: 0 };
  const at = { fwd: 0, up: 0 };
  for (const [fwd, up] of [[0, -0.86], [0.3, -0.8], [-0.35, -0.75], [0.2, -0.5], [0.5, -0.3], [0, -0.4]]) {
    legToAnkle(fwd, up, 0, leg);
    assert.ok(leg.knee >= -1e-9, 'a knee bends one way only: ' + leg.knee);
    ankleOfLeg(leg.hip, leg.knee, at);
    assert.ok(close(at.fwd, fwd, 1e-6) && close(at.up, up, 1e-6), `asked ${fwd}, ${up}: got ${at.fwd}, ${at.up}`);
  }
  // out of reach: as far that way as the leg goes
  legToAnkle(0, -3, 0, leg);
  ankleOfLeg(leg.hip, leg.knee, at);
  assert.ok(close(at.up, -(BODY.thighM + BODY.shinM), 0.02) && close(at.fwd, 0, 0.05), 'a straight leg: ' + at.up);
  // the foot stays level whatever the leg does: the toes' pitch is asked for separately
  legToAnkle(0.3, -0.7, 0.2, leg);
  assert.ok(Number.isFinite(leg.ankle));
});

test('poses are clean: every joint written and finite, at any time', () => {
  for (const time of [0, 0.37, 1.9, 12.4, 600.25]) {
    assertClean(writeIdle(spoilt(), time, WHO), 'idle');
    assertClean(writeWave(spoilt(), time, WHO, 0), 'wave');
    assertClean(writeWave(spoilt(), time, WHO, 1), 'hail');
    assertClean(writeWork(spoilt(), time, WHO), 'work');
    assertClean(writePour(spoilt(), time, WHO), 'pour');
    assertClean(writeSit(spoilt(), time, WHO), 'sit');
    assertClean(writeRow(spoilt(), time), 'row');
    assertClean(writeWalk(spoilt(), time, false), 'walk');
    assertClean(writeWalk(spoilt(), time, true), 'walk on a float');
  }
  const way = { across: 0, up: 0 };
  for (const move of Object.values(MOVES)) {
    for (let at = 0; at <= 1; at += 0.05) {
      assertClean(writeMove(spoilt(), move, at, false, way), 'a move');
      assertClean(writeMove(spoilt(), move, at, true, way), 'a move backward');
    }
  }
});

test('standing, the hips are at standing height and hardly move; two people are out of step', () => {
  const pose = createPose();
  let low = Infinity;
  let high = -Infinity;
  for (let t = 0; t < 20; t += 0.05) {
    writeIdle(pose, t, WHO);
    low = Math.min(low, pose.pelvisY);
    high = Math.max(high, pose.pelvisY);
    assert.ok(Math.abs(pose.fwdL) < 0.3 && Math.abs(pose.outL) < 0.3, 'the arms hang');
  }
  assert.ok(close(low, HIP_HEIGHT_M, 0.03) && high - low < 0.03, 'breathing, a shift of weight: ' + (high - low));
  const a = writeIdle(createPose(), 3, WHO);
  const b = writeIdle(createPose(), 3, OTHER);
  assert.ok(POSE_KEYS.some(key => Math.abs(a[key] - b[key]) > 0.01), 'not in unison');
});

test('a wave lifts one arm over the head and swings the forearm; hailing lifts both; the feet stay down', () => {
  const pose = createPose();
  const swing = { low: Infinity, high: -Infinity };
  for (let t = 0; t < 6; t += 0.05) {
    writeWave(pose, t, WHO, 0);
    assert.ok(pose.outR > 1.9, 'the right arm is up: ' + pose.outR);
    assert.ok(pose.outL < 0.4, 'the left hangs');
    assert.ok(close(pose.pelvisY, HIP_HEIGHT_M, 0.03), 'no jumping');
    swing.low = Math.min(swing.low, pose.outR + pose.elbowInR);
    swing.high = Math.max(swing.high, pose.outR + pose.elbowInR);
    writeWave(pose, t, WHO, 1);
    assert.ok(pose.outL > 1.9 && pose.outR > 1.9, 'both arms up');
    assert.ok(close(pose.pelvisY, HIP_HEIGHT_M, 0.03), 'no jumping');
  }
  assert.ok(swing.high - swing.low > 0.6, 'the arm goes to and fro: ' + (swing.high - swing.low));
});

test('walking swings the legs against each other and the arms against the legs, one cycle a stride', () => {
  const a = writeWalk(createPose(), 0.1, false);
  const b = writeWalk(createPose(), 0.6, false);
  assert.ok(a.hipL > 0.3 && a.hipR < -0.2, 'the left leg leads');
  assert.ok(close(a.hipL, b.hipR, 1e-9) && close(a.hipR, b.hipL, 1e-9), 'half a stride on, the right one does');
  assert.ok(a.fwdL < -0.15 && a.fwdR > 0.15, 'the arm on the side of the leading leg swings back');
  assert.ok(close(a.fwdL, -a.fwdR, 1e-9));
  assert.ok(Math.abs(a.spineTwist) > 0.03 && close(a.spineTwist, -b.spineTwist, 1e-9), 'the chest turns with the arms');
  const again = writeWalk(createPose(), 1.1, false);
  for (const key of POSE_KEYS) assert.ok(close(a[key], again[key], 1e-9), key + ' repeats every stride');
  let low = Infinity;
  let high = -Infinity;
  for (let s = 0; s < 1; s += 0.01) {
    const y = writeWalk(createPose(), s, false).pelvisY;
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  assert.ok(high - low > 0.01 && high - low < 0.08, 'the hips bob a little: ' + (high - low));
  assert.ok(high < HIP_HEIGHT_M, 'the legs are never overstretched');
});

test('the stride is shorter on a float, and the arms are held out a little', () => {
  assert.ok(strideLength(false) > 1.1 && strideLength(false) < 1.5, 'a walking stride: ' + strideLength(false));
  assert.ok(strideLength(true) < strideLength(false) - 0.2, 'careful steps on a float');
  const wide = writeWalk(createPose(), 0.1, false);
  const narrow = writeWalk(createPose(), 0.1, true);
  assert.ok(narrow.outL > wide.outL + 0.2, 'arms out, for balance');
  assert.ok(Math.abs(narrow.fwdL) < Math.abs(wide.fwdL), 'and swung less');
});

test('working on an engine and pouring fuel: both hands up and forward, the feet on the float', () => {
  for (const [name, write] of [['work', writeWork], ['pour', writePour]]) {
    const before = createPose();
    const pose = createPose();
    write(before, 0, WHO);
    for (let t = 0.02; t < 6; t += 0.02) {
      write(pose, t, WHO);
      assert.ok(pose.fwdL > 0.5 && pose.fwdR > 0.5, `${name}: the arms reach forward: ${pose.fwdL}, ${pose.fwdR}`);
      assert.ok(pose.pelvisY > HIP_HEIGHT_M - 0.25 && pose.pelvisY <= HIP_HEIGHT_M, `${name}: standing: ${pose.pelvisY}`);
      for (const key of POSE_KEYS) {
        const rate = Math.abs(pose[key] - before[key]) / 0.02;
        assert.ok(rate < TOP_JOINT_RATE, `${name}: ${key} turns at ${rate.toFixed(1)} a second`);
      }
      copyPose(pose, before);
    }
  }
});

test('sitting and rowing: on the thwart, the stroke reaching forward and pulling back', () => {
  const sit = writeSit(createPose(), 1, WHO);
  assert.ok(close(sit.pelvisY, SEAT_HIP_M, 1e-9) && sit.hipL > 1.4 && sit.kneeL > 1.0, 'sat down');
  const catchPose = copyPose(writeRow(createPose(), 0), createPose());
  const finish = copyPose(writeRow(createPose(), ROW_DRIVE / 0.55), createPose());
  assert.ok(close(rowCycle(ROW_DRIVE / 0.55), ROW_DRIVE, 1e-9), 'the stroke takes ' + (1 / 0.55).toFixed(1) + ' s');
  assert.ok(catchPose.spine > finish.spine + 0.5, 'leaning forward at the catch, back at the finish');
  assert.ok(catchPose.elbowL < 0.3 && finish.elbowL > 1.4, 'arms straight, then pulled in');
  assert.ok(close(catchPose.pelvisY, SEAT_HIP_M, 1e-9) && close(finish.pelvisY, SEAT_HIP_M, 1e-9), 'the seat stays on the thwart');
});

test('a move goes from standing or sitting to its end without a break, and backward is the same in reverse', () => {
  const way = { across: 0, up: 0 };
  const back = { across: 0, up: 0 };
  for (const [name, move] of Object.entries(MOVES)) {
    assert.ok(move.seconds >= 1 && move.seconds <= 4, name + ' takes a moment: ' + move.seconds);
    const before = createPose();
    const pose = createPose();
    let last = { across: 0, up: 0 };
    writeMove(before, move, 0, false, way);
    assert.deepEqual(way, { across: 0, up: 0 }, name + ' starts where the person is');
    for (let at = 0.01; at <= 1.0001; at += 0.01) {
      writeMove(pose, move, Math.min(1, at), false, way);
      for (const key of POSE_KEYS) {
        const rate = Math.abs(pose[key] - before[key]) / (0.01 * move.seconds);
        assert.ok(rate < TOP_JOINT_RATE, `${name}: ${key} turns at ${rate.toFixed(1)} a second at ${at.toFixed(2)}`);
      }
      assert.ok(way.across >= last.across - 1e-9 && way.up >= last.up - 1e-9, name + ' never goes back on its way');
      assert.ok(way.across - last.across < 0.04 && way.up - last.up < 0.05, name + ' never skips a part of its way');
      last = { across: way.across, up: way.up };
      copyPose(pose, before);
      writeMove(createPose(), move, 1 - Math.min(1, at), true, back);
      assert.ok(close(back.across, 1 - way.across, 1e-9) && close(back.up, 1 - way.up, 1e-9), name + ' backward');
    }
    assert.deepEqual(way, { across: 1, up: 1 }, name + ' ends where it is going');
  }
  // across a gap: standing at both ends; into the cabin: from standing to ducked in
  assert.ok(close(writeMove(createPose(), MOVES.stepAcross, 0, false, way).pelvisY, HIP_HEIGHT_M, 0.01), 'standing before the step');
  assert.ok(close(writeMove(createPose(), MOVES.stepAcross, 1, false, way).pelvisY, HIP_HEIGHT_M, 0.01), 'and after it');
  assert.ok(writeMove(createPose(), MOVES.climbIn, 1, false, way).pelvisY < 0.6, 'ducked in at the door');
  assert.ok(close(writeMove(createPose(), MOVES.sitDown, 1, false, way).pelvisY, SEAT_HIP_M, 1e-9));
});

test('two poses blend joint by joint', () => {
  const a = writeIdle(createPose(), 1, WHO);
  const b = writeSit(createPose(), 1, WHO);
  const half = mixPose(a, b, 0.5, createPose());
  for (const key of POSE_KEYS) assert.ok(close(half[key], (a[key] + b[key]) / 2, 1e-12), key);
  const none = mixPose(a, b, 0, createPose());
  const all = mixPose(a, b, 1, createPose());
  for (const key of POSE_KEYS) assert.ok(close(none[key], a[key], 1e-12) && close(all[key], b[key], 1e-12), key);
});
