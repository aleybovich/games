// Search and rescue: the people's bodies and poses (js/features/missions/rescue/body-model.js, pose-model.js). A
// person's proportions, the legs that reach for a spot on the ground, and the poses: standing, waving, walking and
// wading with planted feet, swimming, treading water, sitting, rowing, and the moves that take a moment.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BODY, HIP_HEIGHT_M, ankleOfLeg, legToAnkle } from '../../js/features/missions/rescue/body-model.js';
import {
  MOVES, POSE_KEYS, ROW_DRIVE, SEAT_HIP_M, copyPose, createPose, mixPose, rowCycle, strideLength, strokeCycle, strokeSurge,
  writeIdle, writeMove, writeRow, writeSit, writeSwim, writeTread, writeWalk, writeWave,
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
    assertClean(writeSwim(spoilt(), time, WHO), 'swim');
    assertClean(writeTread(spoilt(), time, WHO), 'tread');
    assertClean(writeSit(spoilt(), time, WHO), 'sit');
    assertClean(writeRow(spoilt(), time), 'row');
    for (const depth of [0, 0.3, 0.9]) assertClean(writeWalk(spoilt(), time, depth, false), 'walk');
    assertClean(writeWalk(spoilt(), time, 0, true), 'walk on a float');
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
  const a = writeWalk(createPose(), 0.1, 0, false);
  const b = writeWalk(createPose(), 0.6, 0, false);
  assert.ok(a.hipL > 0.3 && a.hipR < -0.2, 'the left leg leads');
  assert.ok(close(a.hipL, b.hipR, 1e-9) && close(a.hipR, b.hipL, 1e-9), 'half a stride on, the right one does');
  assert.ok(a.fwdL < -0.15 && a.fwdR > 0.15, 'the arm on the side of the leading leg swings back');
  assert.ok(close(a.fwdL, -a.fwdR, 1e-9));
  assert.ok(Math.abs(a.spineTwist) > 0.03 && close(a.spineTwist, -b.spineTwist, 1e-9), 'the chest turns with the arms');
  const again = writeWalk(createPose(), 1.1, 0, false);
  for (const key of POSE_KEYS) assert.ok(close(a[key], again[key], 1e-9), key + ' repeats every stride');
  let low = Infinity;
  let high = -Infinity;
  for (let s = 0; s < 1; s += 0.01) {
    const y = writeWalk(createPose(), s, 0, false).pelvisY;
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  assert.ok(high - low > 0.01 && high - low < 0.08, 'the hips bob a little: ' + (high - low));
  assert.ok(high < HIP_HEIGHT_M, 'the legs are never overstretched');
});

test('the stride is shorter in water and on a float; wading lifts the arms out of the water', () => {
  assert.ok(strideLength(0, false) > 1.1 && strideLength(0, false) < 1.5, 'a walking stride: ' + strideLength(0, false));
  assert.ok(strideLength(0.6, false) < strideLength(0, false) - 0.2);
  assert.ok(strideLength(0.9, false) <= strideLength(0.6, false));
  assert.ok(strideLength(0, true) < strideLength(0, false) - 0.2, 'careful steps on a float');
  const dry = writeWalk(createPose(), 0.1, 0, false);
  const wet = writeWalk(createPose(), 0.1, 0.7, false);
  assert.ok(wet.outL > dry.outL + 0.2 && wet.elbowL > dry.elbowL, 'arms out and bent, for balance');
});

test('a swimmer lies on the water, head up, pulling with both arms and gliding; treading water is upright', () => {
  const pose = createPose();
  const reach = { low: Infinity, high: -Infinity };
  for (let t = 0; t < 8; t += 0.04) {
    writeSwim(pose, t, WHO);
    assert.ok(pose.pitch > 1.0 && pose.pitch < 1.5, 'lying forward: ' + pose.pitch);
    assert.ok(pose.neck > 0.6, 'the head is held up out of the water');
    assert.ok(pose.pelvisY < -0.1 && pose.pelvisY > -0.6, 'the hips under the surface: ' + pose.pelvisY);
    assert.ok(close(pose.fwdL, pose.fwdR, 1e-9) && close(pose.hipL, pose.hipR, 1e-9), 'a breaststroke: both sides together');
    reach.low = Math.min(reach.low, pose.fwdL);
    reach.high = Math.max(reach.high, pose.fwdL);
    assert.ok(strokeSurge(t, WHO) > 0.6 && strokeSurge(t, WHO) < 1.4, 'faster after the kick, slower in the glide');
    assert.ok(strokeCycle(t, WHO) >= 0 && strokeCycle(t, WHO) < 1);
  }
  assert.ok(reach.high > 2.7 && reach.high - reach.low > 0.8, 'the arms reach forward and pull: ' + reach.low + '..' + reach.high);
  let surge = 0;
  for (let t = 0; t < 40; t += 0.01) surge += strokeSurge(t, WHO) * 0.01;
  assert.ok(close(surge / 40, 1, 0.02), 'on average the swimmer goes at the swimming speed');
  writeTread(pose, 2, WHO);
  assert.ok(pose.pitch < 0.3 && pose.pelvisY < -0.3, 'upright, the water at the chest');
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

test('a move goes from standing or swimming to its end without a break, and backward is the same in reverse', () => {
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
  // out of the water: from treading water to standing; into the cabin: from standing to ducked in
  const start = writeMove(createPose(), MOVES.climbOut, 0, false, way);
  assert.ok(start.pelvisY < -0.3, 'in the water');
  const end = writeMove(createPose(), MOVES.climbOut, 1, false, way);
  assert.ok(close(end.pelvisY, HIP_HEIGHT_M, 0.01), 'standing on the float');
  assert.ok(close(writeMove(createPose(), MOVES.sitDown, 1, false, way).pelvisY, SEAT_HIP_M, 1e-9));
});

test('two poses blend joint by joint', () => {
  const a = writeIdle(createPose(), 1, WHO);
  const b = writeSwim(createPose(), 1, WHO);
  const half = mixPose(a, b, 0.5, createPose());
  for (const key of POSE_KEYS) assert.ok(close(half[key], (a[key] + b[key]) / 2, 1e-12), key);
  const none = mixPose(a, b, 0, createPose());
  const all = mixPose(a, b, 1, createPose());
  for (const key of POSE_KEYS) assert.ok(close(none[key], a[key], 1e-12) && close(all[key], b[key], 1e-12), key);
});
