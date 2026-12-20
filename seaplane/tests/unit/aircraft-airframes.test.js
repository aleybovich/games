// The airframes (js/api/airframes.js): the shape of each aircraft type as numbers, for the physics, the missions and
// the cameras; and the twin turboprop's sound (js/api/engine-sound.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

const api = loadClassicScripts('js/api/airframes.js', 'js/api/engine-sound.js', 'js/api/aircraft.js');
const { beaver, seaeagle } = api.AIRFRAMES;

test('the Beaver is the default airframe, and its numbers are the game\'s original ones', () => {
  assert.equal(api.DEFAULT_AIRFRAME, 'beaver');
  assert.equal(api.createAircraft().airframe, 'beaver');
  assert.equal(api.airframe(null), beaver);
  assert.equal(api.airframe('otter'), beaver, 'an unknown name is the Beaver');
  assert.equal(api.airframe('toString'), beaver);
  assert.equal(api.airframeId('seaeagle'), 'seaeagle');
  assert.equal(beaver.floatTrackM, 1.35);
  assert.deepEqual(beaver.floatPts, [[-2.15, -2.75], [-2.30, -0.75], [-2.12, 1.45]]);
  assert.deepEqual(beaver.floatTipPts, [[-1.92, -3.35], [-1.9, 3.6]]);
  assert.deepEqual(beaver.hardPts.map(p => p[3]), ['wingtip', 'wingtip', 'fuselage', 'tail', 'propeller', 'nose', 'fin']);
  assert.equal(beaver.sound, 'radial');
  assert.equal(beaver.floatOuterM, 1.35 + 0.41);
});

test('the airframes are frozen all the way down', () => {
  for (const frame of [beaver, seaeagle]) {
    assert.ok(Object.isFrozen(frame) && Object.isFrozen(frame.floatPts) && Object.isFrozen(frame.floatPts[0]));
    assert.ok(Object.isFrozen(frame.people) && Object.isFrozen(frame.view) && Object.isFrozen(frame.treeParts[0].bands));
  }
});

test('every airframe has the same kinds of numbers; the floats\' keel is at the same height', () => {
  assert.deepEqual(Object.keys(seaeagle).sort(), Object.keys(beaver).sort());
  assert.deepEqual(Object.keys(seaeagle.people).sort(), Object.keys(beaver.people).sort());
  assert.deepEqual(Object.keys(seaeagle.view).sort(), Object.keys(beaver.view).sort());
  for (const frame of [beaver, seaeagle]) {
    const keel = Math.min(...frame.floatShape.map(s => s[3]));
    assert.ok(Math.abs(keel - api.AIRFRAME_KEEL_Y) < 1e-9, `${frame.id}: keel at ${keel}`);
    assert.equal(frame.floatPts.length, 3);
    assert.equal(frame.floatTipPts.length, 2);
  }
});

test('the Sea Eagle is the bigger aircraft: wider floats, a longer wing, two propellers, a tall fin', () => {
  assert.ok(seaeagle.floatTrackM > beaver.floatTrackM + 0.5);
  assert.ok(seaeagle.floatOuterM > 2.4 && seaeagle.floatOuterM < 2.7);
  assert.deepEqual(seaeagle.floatPts, beaver.floatPts, 'it rides on the water at the Beaver\'s points');
  const tip = frame => Math.max(...frame.hardPts.filter(p => p[3] === 'wingtip').map(p => p[0]));
  assert.ok(tip(seaeagle) > tip(beaver) + 2);
  assert.equal(seaeagle.hardPts.filter(p => p[3] === 'propeller').length, 2);
  assert.equal(seaeagle.strikePts.filter(p => /Propeller/.test(p[3])).length, 2);
  const fin = frame => frame.hardPts.find(p => p[3] === 'fin')[1];
  assert.ok(fin(seaeagle) > fin(beaver) + 2);
  assert.ok(seaeagle.view.chaseM > beaver.view.chaseM && seaeagle.view.wideM > beaver.view.wideM, 'the cameras sit further back');
  assert.equal(seaeagle.sound, 'twinTurbine');
  assert.ok(seaeagle.people.doorZM > beaver.people.doorZM, 'its door is further aft');
});

test('the floats sliced for the docks: both floats, inside their length, no wider than the float', () => {
  for (const frame of [beaver, seaeagle]) {
    const slices = api.floatSlices(frame);
    assert.ok(slices.length >= 20 && slices.length % 2 === 0, frame.id);
    for (const s of slices) {
      assert.equal(Math.abs(s.x), frame.floatTrackM);
      assert.ok(s.r > 0 && s.r <= frame.floatOuterM - frame.floatTrackM + 1e-9 && s.hh > 0);
      assert.ok(s.y - s.hh >= api.AIRFRAME_KEEL_Y - 1e-9, 'not below the keel');
    }
  }
  assert.equal(api.floatSlices(beaver).length, 30, 'the Beaver\'s fifteen a float, as ever');
});

test('the wing\'s points over a dock run tip to tip, the outer ones marked', () => {
  for (const frame of [beaver, seaeagle]) {
    const points = api.wingStrikePoints(frame);
    assert.ok(points[0].x < 0 && points[points.length - 1].x > 0);
    assert.ok(points[0].tip && points[points.length - 1].tip && !points[Math.floor(points.length / 2)].tip);
    assert.ok(points[0].y > points[Math.floor(points.length / 2)].y, 'dihedral: the tips are higher');
  }
});

test('a tree part names the crash by where along it the tree stands', () => {
  const wing = seaeagle.treeParts[0];
  assert.equal(api.treePartReason(wing, 0.05), 'Wingtip hit a tree');
  assert.equal(api.treePartReason(wing, 0.5), 'Wing hit a tree');
  assert.equal(api.treePartReason(wing, 0.95), 'Wingtip hit a tree');
  assert.equal(api.treePartReason(beaver.treeParts[0], 0.5), 'Wing hit a tree');
});

/* ---- the twin turboprop's sound ---- */

test('two engines a little apart, a whine above them, rising with the power', () => {
  const idle = api.twinTurbineSound(0.12);
  const full = api.twinTurbineSound(1);
  for (const s of [idle, full]) {
    assert.ok(s.hum2Hz > s.humHz && s.hum2Hz < s.humHz * 1.03, 'the engines beat, a few times a second at most');
    assert.ok(s.whine2Hz > s.whineHz && s.whineHz > s.humHz * 10, 'the whine is far above the hum');
    assert.ok(s.humGain > 0 && s.whineGain > 0 && s.hissGain > 0);
    assert.ok(s.whineGain < s.humGain / 3, 'the whine does not drown the engines');
  }
  assert.ok(full.humHz > idle.humHz && full.whineHz > idle.whineHz && full.hissHz > idle.hissHz && full.lowpassHz > idle.lowpassHz);
  assert.ok(full.humGain > idle.humGain * 2);
  assert.ok(full.humHz < 130, 'a slow propeller: no radial\'s bark');
});

test('stopped, crashed or away from the cockpit: silent, or quieter', () => {
  const stopped = api.twinTurbineSound(0);
  assert.deepEqual([stopped.humGain, stopped.whineGain, stopped.hissGain], [0, 0, 0]);
  const crashed = api.twinTurbineSound(0.8, { silent: true });
  assert.deepEqual([crashed.humGain, crashed.whineGain, crashed.hissGain], [0, 0, 0]);
  const near = api.twinTurbineSound(0.8);
  const away = api.twinTurbineSound(0.8, { away: true });
  assert.ok(Math.abs(away.humGain - near.humGain * api.TWIN_TURBINE.AWAY_SHARE) < 1e-12);
  assert.equal(api.twinTurbineSound(0.8, { note: 1.05 }).humHz, near.humHz * 1.05, 'a rough engine hunts');
  assert.equal(api.twinTurbineSound(7).humHz, api.twinTurbineSound(1).humHz);
});
