// Search and rescue: the marker (the party, or a search circle that snaps onto them), the people (what they do,
// how they hold themselves, what they look like, the way they take to the aircraft), the pier (where it stands,
// berthing, the way ashore) and the objective's words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESCUE } from '../../js/features/missions/config.js';
import { createSearchMarker, searchCentre, searchMode, shouldSnap, updateSearchMarker } from '../../js/features/missions/rescue/marker-model.js';
import {
  PHASE, POSE, createCrowd, createPose, isAboard, isVisible, memberProgress, moveSeconds, poseKind, startAshore, startBoarding,
  stepCrowd, writePose,
} from '../../js/features/missions/rescue/people-model.js';
import { JACKET, crowdLooks } from '../../js/features/missions/rescue/look-model.js';
import {
  beachSpot, boardingRise, boardingStep, feetHeight, isSwimming, shoreStands, skiffStand,
} from '../../js/features/missions/rescue/party-model.js';
import {
  ashorePoint, ashoreSeconds, fallbackPier, isBerthed, pierOffShore, pierPoint, standOnPier,
} from '../../js/features/missions/rescue/pier-model.js';
import { STEP, TITLE, timeLeftWords, writeObjective } from '../../js/features/missions/rescue/objective-model.js';
import { landingsScore, rescueScore } from '../../js/features/missions/rescue/search-model.js';
import { distance2d } from '../../js/features/missions/shared/geometry.js';
import { seededRand, straightShore } from './helpers/fake-terrain.js';

const PARTY = { x: 4000, z: -3000 };
const FAR = { x: 0, z: 0 };
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

/* ---------- the marker ---------- */

test('the marker is on the party from the start by default; anything but "area" means the marker', () => {
  assert.equal(searchMode(undefined), RESCUE.SEARCH_MARKER);
  assert.equal(searchMode('nonsense'), RESCUE.SEARCH_MARKER);
  assert.equal(searchMode('area'), RESCUE.SEARCH_AREA);
  const marker = createSearchMarker(PARTY, undefined, seededRand(1));
  assert.equal(marker.exact, true);
  assert.equal(marker.label, 'Rescue');
  assert.ok(distance2d(marker.point, PARTY) <= RESCUE.MARKER_STEP_M);
  assert.equal(marker.point.y, 0);
  assert.equal(updateSearchMarker(marker, PARTY, FAR, false), false, 'nothing to snap');
});

test('the exact marker follows a drifting skiff in steps, not every frame', () => {
  const marker = createSearchMarker({ x: 0, z: 0 }, 'marker', seededRand(1));
  const before = { x: marker.point.x, z: marker.point.z };
  updateSearchMarker(marker, { x: 0.4, z: -0.6 }, FAR, false);
  assert.deepEqual({ x: marker.point.x, z: marker.point.z }, before, 'a small drift moves nothing');
  updateSearchMarker(marker, { x: 40.2, z: -0.6 }, FAR, false);
  assert.ok(Math.abs(marker.point.x - 40.2) <= RESCUE.MARKER_STEP_M / 2);
  assert.equal(marker.point.x % RESCUE.MARKER_STEP_M, 0);
});

test('a search area always has the party inside it, well away from the edge, at any seed', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const centre = searchCentre(PARTY, seededRand(seed));
    assert.ok(distance2d(centre, PARTY) <= RESCUE.AREA_RADIUS_M * RESCUE.AREA_OFFSET_SHARE + 1e-6, 'seed ' + seed);
  }
  const marker = createSearchMarker(PARTY, 'area', seededRand(3));
  assert.equal(marker.exact, false);
  assert.equal(marker.label, 'Search area');
  assert.equal(marker.radiusM, RESCUE.AREA_RADIUS_M);
  assert.deepEqual({ x: marker.point.x, z: marker.point.z }, marker.centre, 'the target is the middle of the circle');
});

test('a search area gives way to the party when the aircraft is close, or has them in sight', () => {
  const far = { x: PARTY.x + RESCUE.SNAP_RANGE_M + 200, z: PARTY.z };
  const near = { x: PARTY.x + RESCUE.SNAP_RANGE_M - 200, z: PARTY.z };
  const marker = createSearchMarker(PARTY, 'area', seededRand(4));
  assert.equal(shouldSnap(marker, PARTY, far, false), false);
  assert.equal(updateSearchMarker(marker, PARTY, far, false), false);
  assert.equal(marker.exact, false);
  assert.equal(updateSearchMarker(marker, PARTY, near, false), true, 'snaps once');
  assert.equal(marker.exact, true);
  assert.equal(marker.label, 'Rescue');
  assert.ok(distance2d(marker.point, PARTY) <= RESCUE.MARKER_STEP_M);
  assert.equal(updateSearchMarker(marker, PARTY, far, false), false, 'and stays on them');
  assert.equal(marker.exact, true);
  const sighted = createSearchMarker(PARTY, 'area', seededRand(5));
  assert.equal(updateSearchMarker(sighted, PARTY, far, true), true, 'in sight from afar');
});

/* ---------- what the people do ---------- */

test('the party waves, jumps while the aircraft is near, and does not flicker at the edge', () => {
  const crowd = createCrowd(3, seededRand(1));
  assert.equal(crowd.phase, PHASE.WAVE);
  assert.equal(crowd.members.length, 3);
  stepCrowd(crowd, 0.1, 2000);
  assert.equal(crowd.phase, PHASE.WAVE);
  stepCrowd(crowd, 0.1, RESCUE.CHEER_NEAR_M - 1);
  assert.equal(crowd.phase, PHASE.CHEER);
  stepCrowd(crowd, 0.1, (RESCUE.CHEER_NEAR_M + RESCUE.CHEER_FAR_M) / 2);
  assert.equal(crowd.phase, PHASE.CHEER, 'between near and far they keep jumping');
  stepCrowd(crowd, 0.1, RESCUE.CHEER_FAR_M + 1);
  assert.equal(crowd.phase, PHASE.WAVE);
  stepCrowd(crowd, 0.1, (RESCUE.CHEER_NEAR_M + RESCUE.CHEER_FAR_M) / 2);
  assert.equal(crowd.phase, PHASE.WAVE, 'and keep waving');
});

test('coming aboard: one after the other, never long, then nobody is to be seen', () => {
  const crowd = createCrowd(3, seededRand(2));
  startBoarding(crowd, 45);
  assert.equal(crowd.phase, PHASE.BOARD);
  assert.equal(crowd.moveS, 45 / RESCUE.BOARD_SPEED_MS);
  assert.equal(moveSeconds(crowd), crowd.moveS + 2 * RESCUE.BOARD_STAGGER_S);
  assert.equal(memberProgress(crowd, 0), 0);
  stepCrowd(crowd, crowd.moveS / 2, 20);
  assert.ok(close(memberProgress(crowd, 0), 0.5));
  assert.ok(memberProgress(crowd, 1) < memberProgress(crowd, 0), 'the second sets off later');
  assert.ok(memberProgress(crowd, 2) < memberProgress(crowd, 1));
  assert.equal(isAboard(crowd), false);
  assert.equal(isVisible(crowd), true);
  for (let t = 0; t < 30 && !isAboard(crowd); t += 0.1) stepCrowd(crowd, 0.1, 20);
  assert.equal(crowd.phase, PHASE.ABOARD);
  assert.equal(isVisible(crowd), false);
  stepCrowd(crowd, 5, 20);
  assert.equal(crowd.phase, PHASE.ABOARD, 'they stay aboard, however close the aircraft is');
  // a stop right beside them still takes a moment; one from far away is cut short
  const beside = createCrowd(1, seededRand(3));
  startBoarding(beside, 3);
  assert.equal(beside.moveS, RESCUE.BOARD_MIN_S);
  startBoarding(beside, 5000);
  assert.equal(beside.moveS, RESCUE.BOARD_MAX_S);
});

test('coming ashore at the pier ends with everybody waving their thanks', () => {
  const crowd = createCrowd(2, seededRand(4));
  startBoarding(crowd, 40);
  stepCrowd(crowd, 60, 10);
  startAshore(crowd, 4);
  assert.equal(crowd.phase, PHASE.ASHORE);
  assert.equal(isVisible(crowd), true);
  stepCrowd(crowd, 2, 10);
  assert.ok(close(memberProgress(crowd, 0), 0.5));
  stepCrowd(crowd, 2 + RESCUE.BOARD_STAGGER_S + 0.01, 10);
  assert.equal(crowd.phase, PHASE.THANKS);
  stepCrowd(crowd, 100, 10);
  assert.equal(crowd.phase, PHASE.THANKS);
});

test('the pose follows the phase and where the figure is', () => {
  assert.equal(poseKind(PHASE.WAVE, false, false), POSE.WAVE);
  assert.equal(poseKind(PHASE.CHEER, false, false), POSE.CHEER);
  assert.equal(poseKind(PHASE.BOARD, false, false), POSE.RUN);
  assert.equal(poseKind(PHASE.BOARD, true, false), POSE.SWIM);
  assert.equal(poseKind(PHASE.ASHORE, false, true), POSE.CLIMB);
  assert.equal(poseKind(PHASE.ASHORE, false, false), POSE.WALK);
  assert.equal(poseKind(PHASE.THANKS, false, false), POSE.THANKS);
});

/** Every pose of `kind` over a few seconds for one member. */
function posesOver(kind, member, seconds = 4, step = 0.02) {
  const poses = [];
  for (let t = 0; t < seconds; t += step) poses.push(Object.assign({}, writePose(kind, t, member, createPose())));
  return poses;
}

const span = (poses, key) => Math.max(...poses.map(p => p[key])) - Math.min(...poses.map(p => p[key]));
const MEMBER = { offset: 0.7, tempo: 1 };
const OVERHEAD = Math.PI / 2; // an arm raised beyond this is above the shoulder

test('waiting, both arms are overhead and sweep from side to side together', () => {
  const poses = posesOver(POSE.WAVE, MEMBER);
  for (const pose of poses) {
    assert.ok(pose.raiseL > OVERHEAD + 0.4 && pose.raiseR > OVERHEAD + 0.4, 'both arms stay up');
    assert.ok(pose.raiseL < Math.PI + 0.2 && pose.raiseR < Math.PI + 0.2, 'and never fold through the head');
    assert.equal(pose.hop, 0, 'feet on the ground');
  }
  assert.ok(span(poses, 'raiseL') > 0.6, 'a wave to be seen from the air');
  // together: when the left arm tips one way the right tips the same way in the world (their angles mirror)
  const sum = poses.map(p => p.raiseL + p.raiseR);
  assert.ok(Math.max(...sum) - Math.min(...sum) < 1e-9);
});

test('near the aircraft they jump: off the ground, arms thrown higher, bigger than the wave', () => {
  const poses = posesOver(POSE.CHEER, MEMBER);
  const hops = poses.map(p => p.hop);
  assert.ok(Math.max(...hops) > 0.3, 'a real jump');
  assert.equal(Math.min(...hops), 0, 'and back on the ground');
  assert.ok(poses.some(p => p.drop > 0.1 && p.hop === 0), 'a crouch before the leap');
  for (const pose of poses) {
    assert.ok(pose.hop === 0 || pose.drop === 0, 'never crouched in the air');
    assert.ok(pose.raiseL > OVERHEAD && pose.raiseR > OVERHEAD, 'arms up all the way through');
    assert.ok(pose.raiseL < Math.PI + 0.45 && pose.raiseR < Math.PI + 0.45);
  }
  const top = poses.reduce((best, p) => (p.hop > best.hop ? p : best));
  const ground = poses.find(p => p.hop === 0);
  assert.ok((top.raiseL + top.raiseR) / 2 > (ground.raiseL + ground.raiseR) / 2, 'highest at the top of the jump');
  const waving = posesOver(POSE.WAVE, MEMBER);
  assert.ok(span(poses, 'hop') > span(waving, 'hop'));
  assert.ok(span(poses, 'drop') > span(waving, 'drop'));
});

test('running and walking swing the legs against each other and the arms against the legs', () => {
  for (const kind of [POSE.RUN, POSE.WALK]) {
    for (const pose of posesOver(kind, MEMBER)) {
      assert.ok(close(pose.legL, -pose.legR), kind);
      assert.ok(pose.legL * pose.fwdL <= 1e-12, 'left arm against left leg');
      assert.ok(pose.kneeL >= 0 && pose.kneeR >= 0, 'knees bend one way only');
    }
  }
  assert.ok(span(posesOver(POSE.RUN, MEMBER), 'legL') > span(posesOver(POSE.WALK, MEMBER), 'legL') * 1.5, 'a run is a bigger stride');
});

test('swimming lies flat with the arms going over in turn; climbing reaches up; thanks waves an arm', () => {
  for (const pose of posesOver(POSE.SWIM, MEMBER)) {
    assert.ok(pose.lean > 1, 'flat in the water');
    const apart = Math.abs(((pose.fwdL - pose.fwdR + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    assert.ok(apart > Math.PI - 1e-6, 'arms half a turn apart');
  }
  for (const pose of posesOver(POSE.CLIMB, MEMBER)) assert.ok(pose.fwdL > 1.5 && pose.fwdR > 1.5, 'hands above the shoulders');
  const thanks = posesOver(POSE.THANKS, MEMBER, 20);
  assert.ok(thanks.every(p => p.raiseR > OVERHEAD), 'the right arm is always up');
  assert.ok(span(thanks, 'raiseR') > 0.5);
  assert.ok(Math.max(...thanks.map(p => p.hop)) > 0.05, 'a hop of joy now and then');
});

test('poses are clean: every value finite, nothing left over from the pose before', () => {
  const pose = createPose();
  for (const kind of Object.values(POSE)) {
    for (let t = 0; t < 3; t += 0.37) {
      writePose(kind, t, MEMBER, pose);
      for (const [key, value] of Object.entries(pose)) assert.ok(Number.isFinite(value), kind + ' ' + key);
    }
  }
  writePose(POSE.SWIM, 1, MEMBER, pose);
  writePose(POSE.WAVE, 1, MEMBER, pose);
  assert.equal(pose.lean, 0);
  assert.equal(pose.fwdL, 0);
  assert.deepEqual(writePose('nonsense', 1, MEMBER, createPose()), writePose(POSE.WAVE, 1, MEMBER, createPose()));
});

test('two people of a party are out of step', () => {
  const crowd = createCrowd(3, seededRand(7));
  const [a, b] = crowd.members;
  assert.notEqual(a.offset, b.offset);
  const pa = writePose(POSE.WAVE, 1, a, createPose());
  const pb = writePose(POSE.WAVE, 1, b, createPose());
  assert.notEqual(pa.raiseL, pb.raiseL);
});

/* ---------- what they look like ---------- */

test('no two people of a party look alike, the same seed gives the same people, and the jacket is bright orange', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const looks = crowdLooks(4, seededRand(seed));
    assert.equal(looks.length, 4);
    for (const key of ['skin', 'hairStyle', 'shirt']) {
      assert.equal(new Set(looks.map(look => look[key])).size, 4, key + ' differs, seed ' + seed);
    }
    for (const look of looks) {
      assert.ok(look.height > 0.9 && look.height < 1.1);
      assert.ok(look.build > 0.9 && look.build < 1.15);
      for (const key of ['skin', 'hair', 'hat', 'shirt', 'trousers', 'boots']) assert.ok(Number.isInteger(look[key]), key);
    }
    assert.deepEqual(crowdLooks(4, seededRand(seed)), looks);
  }
  assert.equal(crowdLooks(9, seededRand(1)).length, 9, 'more people than the lists hold still works');
  const [r, g, b] = [JACKET.color >> 16, (JACKET.color >> 8) & 255, JACKET.color & 255];
  assert.ok(r > 230 && g > 60 && g < 140 && b < 60, 'orange');
});

/* ---------- where they are ---------- */

test('on the shore they wait side by side in the shallows off the camp, as near the aircraft as they can wade', () => {
  const shore = straightShore(-300, 0.06); // land north of z = -300, 6 % beach
  const target = { x: 50, z: -400, y: 6, seaward: Math.PI }; // the camp 100 m inland; the sea is to the south
  const spot = beachSpot(shore, target);
  assert.ok(shore(spot.x, spot.z) <= -0.3 && shore(spot.x, spot.z) > -0.45, 'knee-deep');
  assert.equal(Math.round(spot.x), 50);
  const stands = shoreStands(shore, target, 3);
  assert.equal(stands.length, 3);
  for (const stand of stands) {
    assert.ok(stand.y >= -0.45 && stand.y <= -0.25, 'feet on the sea bed: ' + stand.y);
    assert.ok(stand.z > -300 && stand.z < -290, 'just off the waterline');
    assert.equal(isSwimming(stand.y, 0), false, 'wading, not swimming');
  }
  assert.ok(close(stands[1].x, 50, 1e-6), 'the middle one in front of the camp');
  assert.ok(Math.abs(stands[0].x - stands[1].x) > 1.2, 'room to wave');
  // a camp on flat ground with no beach in reach: they stay near it rather than walk off for ever
  const flat = () => 5;
  assert.ok(distance2d(beachSpot(flat, target), target) <= RESCUE.CAMP_WATER_MAX_M);
});

test('in the skiff they stand one behind the other, inside the hull', () => {
  assert.ok(Math.abs(skiffStand(0, 1)) < 0.5, 'one person amidships');
  const two = [skiffStand(0, 2), skiffStand(1, 2)];
  assert.ok(Math.abs(two[0] - two[1]) >= 1.2);
  for (const along of [...two, skiffStand(0, 3), skiffStand(2, 3)]) assert.ok(Math.abs(along) < 2.0, 'inside a 4.8 m hull');
});

test('the way to the aircraft: down to the ground, swimming where it is deep, up onto the float and gone', () => {
  assert.equal(isSwimming(-0.5, 0), false, 'wading');
  assert.equal(isSwimming(-3, 0), true);
  assert.equal(feetHeight(0.4, 0), 0.4, 'on the beach');
  assert.ok(feetHeight(-3, 0.2) < -0.5 && feetHeight(-3, 0.2) > -1.5, 'a swimmer hangs in the water');
  const from = { x: 0, y: 1, z: 0 };
  const door = { x: 60, y: 0.5, z: 0 };
  const out = { x: 0, y: 0, z: 0, scale: 1 };
  boardingStep(from, door, 0, out);
  boardingRise(from, door, 0, -1, out);
  assert.deepEqual({ x: out.x, y: out.y, z: out.z, scale: out.scale }, { x: 0, y: 1, z: 0, scale: 1 }, 'starts where they stood');
  boardingStep(from, door, 0.5, out);
  boardingRise(from, door, 0.5, -1, out);
  assert.equal(out.x, 30);
  assert.equal(out.y, -1, 'in the water on the way');
  assert.equal(out.scale, 1);
  boardingStep(from, door, 1, out);
  boardingRise(from, door, 1, -1, out);
  assert.deepEqual({ x: out.x, y: out.y, scale: out.scale }, { x: 60, y: 0.5, scale: 0 }, 'on the float, and in');
  let last = -1;
  for (let p = 0; p <= 1.0001; p += 0.05) {
    boardingStep(from, door, p, out);
    assert.ok(out.x >= last, 'never backward');
    last = out.x;
  }
});

/* ---------- the pier ---------- */

const WATER = { x: 1000, z: 500, shoreAng: 0, shoreDist: 120 }; // the shore lies to the east (+x)

test('the pier stands off the shore with its berth on the open-water side', () => {
  const pier = pierOffShore(WATER);
  assert.equal(pier.x, 1000 + 120 - RESCUE.PIER_FROM_SHORE_M);
  assert.equal(pier.z, 500);
  assert.ok(close(pier.berth.x, pier.x - RESCUE.PIER_BERTH_M) && close(pier.berth.z, 500), 'the berth is seaward of the dock');
  // the dock's own +z points at the shore (east)
  const out = { x: 0, z: 0 };
  pierPoint(pier, 0, 10, out);
  assert.ok(close(out.x, pier.x + 10, 1e-9) && close(out.z, pier.z, 1e-9));
  pierPoint(pier, 0, -RESCUE.PIER_BERTH_M, out);
  assert.ok(distance2d(out, pier.berth) < 1e-9, 'the berth lies off the -z end');
  // a shore closer than the usual stand-off: the dock stays at the water it was given
  assert.equal(pierOffShore({ x: 0, z: 0, shoreAng: 1, shoreDist: 20 }).x, 0);
  const fallback = fallbackPier({ x: 0, z: 0 });
  assert.ok(distance2d(fallback, { x: 0, z: 0 }) > 300, 'clear of the start');
  assert.ok(distance2d(fallback.berth, { x: 0, z: 0 }) < distance2d(fallback, { x: 0, z: 0 }), 'its berth toward home');
});

test('berthed: afloat, at a crawl, alongside', () => {
  const pier = pierOffShore(WATER);
  const plane = (dx, speed, onWater = true) => ({ onWater, groundSpeed: speed, pos: { x: pier.berth.x - dx, z: pier.berth.z } });
  assert.equal(isBerthed(plane(10, 0.5), pier), true);
  assert.equal(isBerthed(plane(RESCUE.PIER_BERTH_RADIUS_M - 1, 1.9), pier), true);
  assert.equal(isBerthed(plane(RESCUE.PIER_BERTH_RADIUS_M + 1, 0), pier), false, 'too far off');
  assert.equal(isBerthed(plane(10, 2.5), pier), false, 'still moving');
  assert.equal(isBerthed(plane(10, 0, false), pier), false, 'in the air');
});

test('ashore: up the ladder at the berth end, along the deck, each to a place of their own on the pier', () => {
  const half = 1.2; // the pier is 2.4 m wide
  for (const count of [1, 2, 3, 4]) {
    const places = [];
    for (let i = 0; i < count; i++) {
      const stand = standOnPier(i, count);
      places.push(stand);
      assert.ok(Math.abs(stand.x) < half - 0.3, 'on the deck');
      assert.ok(stand.z > RESCUE.PIER_END_Z_M && stand.z < 10, 'on the pier, not the platform');
    }
    assert.equal(new Set(places).size, count, 'nobody shares a place');
    for (let i = 1; i < count; i++) assert.ok(places[i].z < places[i - 1].z, 'the first out walks furthest');
  }
  const out = { x: 0, y: 0, z: 0, climbing: false };
  ashorePoint(0, 3, 0, out);
  assert.equal(out.climbing, true);
  assert.ok(out.y < 0.2, 'from the water');
  assert.ok(out.z < RESCUE.PIER_END_Z_M, 'off the end, at the ladder');
  assert.equal(out.x, RESCUE.PIER_LADDER_X_M);
  let lastY = -Infinity;
  for (let p = 0; p <= 1.0001; p += 0.02) {
    ashorePoint(0, 3, Math.min(1, p), out);
    assert.ok(out.y >= lastY - 1e-9 && out.y <= RESCUE.PIER_DECK_M + 1e-9, 'up, never above the deck');
    lastY = out.y;
    if (!out.climbing) assert.ok(close(out.y, RESCUE.PIER_DECK_M), 'walking on the deck');
  }
  ashorePoint(0, 3, 1, out);
  assert.deepEqual({ x: out.x, z: out.z }, { x: standOnPier(0, 3).x, z: standOnPier(0, 3).z });
  // the crates (x about -0.75, z -8) and the fuel drum (x 0.6, z -9.4) stand on the pier: the walk goes between them
  for (let index = 0; index < 3; index++) {
    for (let p = 0.3; p <= 1; p += 0.005) {
      ashorePoint(index, 3, p, out);
      if (out.z > -10.4 && out.z < -7.4) assert.ok(Math.abs(out.x + 0.05) < 0.12, 'in the aisle at z ' + out.z + ': x ' + out.x);
    }
  }
  assert.ok(ashoreSeconds(3) > 2 && ashoreSeconds(3) < 8, 'a few seconds: ' + ashoreSeconds(3));
  assert.ok(ashoreSeconds(1) < ashoreSeconds(3));
});

/* ---------- the score and the words ---------- */

test('the two landings count as one: their mean, or the one that was made', () => {
  assert.equal(landingsScore({ score: 90 }, { score: 70 }), 80);
  assert.equal(landingsScore({ score: 90 }, null), 90);
  assert.equal(landingsScore(null, { score: 64 }), 64);
  assert.equal(landingsScore(null, null), 0);
  assert.equal(rescueScore(RESCUE.PAR_TIME_S, 100).score, 100, 'a quick run to the pier with two fine landings');
  assert.ok(RESCUE.PAR_TIME_S < RESCUE.SLOW_TIME_S);
});

const TIP = { kind: 'shore', sector: 1, bandKm: [4, 6], referenceName: null, wind: null };
const state = more => Object.assign({
  step: STEP.SEARCH, tip: TIP, exact: true, found: false, tookOff: false, onWater: true, nearPickup: false, nearPier: false,
  flownSincePickup: false, timeS: 30,
}, more);
const words = more => writeObjective(state(more), { title: '', text: '' });

test('the objective always says where to go: the marker, the people, the pier', () => {
  assert.match(words({}).text, /Smoke reported north-east of home.*follow the marker/);
  assert.equal(words({}).title, TITLE + ' · the tip');
  assert.match(words({ exact: false }).text, /reported.*search area/);
  assert.match(words({ tookOff: true, onWater: false }).text, /Follow the marker to the camp, north-east of home/);
  assert.match(words({ tookOff: true, onWater: false, tip: Object.assign({}, TIP, { kind: 'boat' }) }).text, /marker to the skiff/);
  assert.match(words({ tookOff: true, onWater: false, exact: false }).text, /Look for smoke in the search area/);
  assert.match(words({ tookOff: true, found: true, onWater: false }).text, /Land on the water near them/);
  assert.match(words({ tookOff: true, found: true }).text, /Taxi to them/);
  assert.match(words({ tookOff: true, found: true, nearPickup: true }).text, /slowly up to them and stop/);
  assert.match(words({ tookOff: true, found: true }).title, /pick up/);
  assert.match(words({ step: STEP.BOARDING }).text, /coming aboard/);
  assert.match(words({ step: STEP.DELIVER }).text, /Take off for the pier/);
  assert.match(words({ step: STEP.DELIVER }).title, /to the pier/);
  assert.match(words({ step: STEP.DELIVER, onWater: false, flownSincePickup: true }).text, /Fly them to the pier/);
  assert.match(words({ step: STEP.DELIVER, onWater: false, nearPier: true }).text, /Land on the water in front of the pier/);
  assert.match(words({ step: STEP.DELIVER, flownSincePickup: true }).text, /Taxi to the pier/);
  assert.match(words({ step: STEP.DELIVER, nearPier: true }).text, /alongside the pier and stop/);
  assert.match(words({ step: STEP.ASHORE }).text, /Safe ashore/);
});

test('the time left shows only near the end of the search', () => {
  assert.equal(timeLeftWords(60), '');
  assert.equal(timeLeftWords(RESCUE.TIME_LIMIT_S - 90), ' 1:30 left.');
  assert.match(words({ tookOff: true, timeS: RESCUE.TIME_LIMIT_S - 90 }).text, /1:30 left/);
  assert.doesNotMatch(words({ step: STEP.DELIVER, timeS: RESCUE.TIME_LIMIT_S - 90 }).text, /left/);
});
