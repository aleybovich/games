// Search and rescue: the marker, who the people are, where they wait, the pier they are brought to (its deck, the
// berth alongside it, where a float lies within a step of it, the way along it), the score and the words of the
// objective. How the people move is tests/unit/missions-rescue-people.test.js; their bodies and poses,
// tests/unit/missions-rescue-pose.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESCUE } from '../../js/features/missions/config.js';
import { createSearchMarker, searchCentre, searchMode, shouldSnap, updateSearchMarker } from '../../js/features/missions/rescue/marker-model.js';
import { JACKET, crowdLooks } from '../../js/features/missions/rescue/look-model.js';
import { beachSpot, pickupOffBeach, shoreStands, skiffSeat, skiffStand, standsCentre } from '../../js/features/missions/rescue/party-model.js';
import {
  DECK, deckWalk, fallbackPier, isBerthed, landingPlan, pierLocal, pierOffShore, pierPoint, standOnPier, stepOntoDeck,
} from '../../js/features/missions/rescue/pier-model.js';
import { STEP, TITLE, timeLeftWords, writeObjective } from '../../js/features/missions/rescue/objective-model.js';
import { landingsScore, rescueScore } from '../../js/features/missions/rescue/search-model.js';
import { distance2d } from '../../js/features/missions/shared/geometry.js';
import { loadClassicScripts } from './helpers/load-classic.js';
import { seededRand, straightShore } from './helpers/fake-terrain.js';

loadClassicScripts('js/core/dock-model.js');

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

/* ---------- who they are ---------- */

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

test('on the shore they wait side by side on the dry beach in front of the camp, a step from the water', () => {
  const shore = straightShore(-300, 0.06); // land north of z = -300, 6 % beach
  const target = { x: 50, z: -400, y: 6, seaward: Math.PI }; // the camp 100 m inland; the sea is to the south
  const spot = beachSpot(shore, target);
  assert.ok(shore(spot.x, spot.z) <= 0.3 && shore(spot.x, spot.z) > 0, 'dry, at the water\'s edge: ' + shore(spot.x, spot.z));
  assert.equal(Math.round(spot.x), 50);
  const stands = shoreStands(shore, target, 3);
  assert.equal(stands.length, 3);
  for (const stand of stands) assert.ok(shore(stand.x, stand.z) > 0 && shore(stand.x, stand.z) <= 0.3, 'feet dry');
  assert.ok(close(stands[1].x, 50, 1e-6), 'the middle one in front of the camp');
  assert.ok(Math.abs(stands[0].x - stands[1].x) > 1.2, 'room to wave');
  assert.ok(distance2d(standsCentre(stands), stands[1]) < 1e-6);
  // a camp on flat ground with no beach in reach: they stay near it rather than walk off for ever
  const flat = () => 5;
  assert.ok(distance2d(beachSpot(flat, target), target) <= RESCUE.CAMP_WATER_MAX_M);
});

test('the aircraft is asked to stop a short swim off the beach, where it floats', () => {
  const shore = straightShore(0, 0.2); // deep water close in: 1.6 m deep 8 m out
  const people = { x: 0, z: 1 };
  const near = pickupOffBeach(shore, people, { x: 0, z: 15 });
  assert.deepEqual(near, { x: 0, z: 15 }, 'the planned point is close enough');
  const far = pickupOffBeach(shore, people, { x: 0, z: 61 });
  assert.ok(close(distance2d(far, people), RESCUE.PICKUP_OFF_BEACH_M, 1e-9), 'not further than they should swim');
  assert.ok(far.x === 0 && far.z > 0, 'on the way to the planned point');
  // a shelving beach: further out, to where a floatplane floats, but never past the planned point
  const shelf = straightShore(0, 0.03);
  const out = pickupOffBeach(shelf, people, { x: 0, z: 200 });
  assert.ok(shelf(out.x, out.z) <= -1.6, 'afloat: ' + shelf(out.x, out.z));
  assert.ok(distance2d(out, people) > RESCUE.PICKUP_OFF_BEACH_M && distance2d(out, people) < 70);
  assert.deepEqual(pickupOffBeach(shelf, people, { x: 0, z: 40 }), { x: 0, z: 40 });
  assert.ok(RESCUE.PICKUP_OFF_BEACH_M < RESCUE.BOARD_RANGE_M, 'stopped at the marker, the aircraft is within their reach');
});

test('in the skiff they stand one behind the other, inside the hull; rowing, the first takes the oars', () => {
  assert.ok(Math.abs(skiffStand(0, 1)) < 0.5, 'one person amidships');
  const two = [skiffStand(0, 2), skiffStand(1, 2)];
  assert.ok(Math.abs(two[0] - two[1]) >= 1.2);
  for (const along of [...two, skiffStand(0, 3), skiffStand(2, 3)]) assert.ok(Math.abs(along) < 2.0, 'inside a 4.8 m hull');
  assert.equal(skiffSeat(0).faceAft, true, 'a rower faces aft');
  assert.equal(skiffSeat(1).faceAft, false);
  assert.ok(skiffSeat(0).along - skiffSeat(1).along > 1.2, 'on thwarts of their own');
});

/* ---------- the pier ---------- */

const WATER = { x: 1000, z: 500, shoreAng: 0, shoreDist: 120 }; // open water; the shore is 120 m to the east

test('the deck the people walk is the deck of the core\'s mission dock', () => {
  const dock = globalThis.defaultDockConfig().mission;
  const same = (rect, x0, x1, z0, z1, what) => {
    for (const [is, want] of [[rect.x0, x0], [rect.x1, x1], [rect.z0, z0], [rect.z1, z1]]) assert.ok(close(is, want, 1e-9), what + ': ' + is + ' for ' + want);
  };
  same(DECK.pier, -dock.widthM / 2, dock.widthM / 2, dock.z0, dock.z1, 'the pier');
  same(DECK.platform, -dock.platform.widthM / 2, dock.platform.widthM / 2, dock.platform.z0, dock.platform.z1, 'the platform');
  const shed = dock.shed;
  same(DECK.shed, -shed.widthM / 2, shed.widthM / 2, shed.zM - shed.depthM / 2, shed.zM + shed.depthM / 2, 'the shed');
  assert.deepEqual([DECK.door.x, DECK.door.z], [0, DECK.shed.z0], 'the shed\'s door faces down the pier');
});

test('the pier stands off the shore with its berth alongside it, on open water', () => {
  const pier = pierOffShore(WATER);
  assert.equal(pier.x, 1000 + 120 - RESCUE.PIER_FROM_SHORE_M);
  assert.equal(pier.z, 500);
  // the dock's own +z points at the shore (east)
  const out = { x: 0, z: 0 };
  pierPoint(pier, 0, 10, out);
  assert.ok(close(out.x, pier.x + 10, 1e-9) && close(out.z, pier.z, 1e-9));
  const berth = pierLocal(pier, pier.berth.x, pier.berth.z, { x: 0, z: 0 });
  assert.ok(close(berth.x, RESCUE.PIER_BERTH_X_M, 1e-9) && close(berth.z, RESCUE.PIER_BERTH_Z_M, 1e-9));
  assert.ok(Math.abs(berth.x) > DECK.pier.x1 + 1.5 && berth.z > DECK.pier.z0 && berth.z < DECK.pier.z1, 'beside the pier, not off its end');
  assert.ok(pier.berth.x < pier.x, 'on the half of the pier away from the shore');
  for (const [x, z] of [[3, -4], [-7, 12], [0, 0]]) {
    const there = pierLocal(pier, pierPoint(pier, x, z, { x: 0, z: 0 }).x, out.z = pierPoint(pier, x, z, { x: 0, z: 0 }).z, { x: 0, z: 0 });
    assert.ok(close(there.x, x, 1e-9) && close(there.z, z, 1e-9), 'pierLocal undoes pierPoint');
  }
  // a shore closer than the usual stand-off: the dock stays at the water it was given
  assert.equal(pierOffShore({ x: 0, z: 0, shoreAng: 1, shoreDist: 20 }).x, 0);
  const fallback = fallbackPier({ x: 0, z: 0 });
  assert.ok(distance2d(fallback, { x: 0, z: 0 }) > 300, 'clear of the start');
});

test('berthed: afloat, at a crawl, near the pier', () => {
  const pier = pierOffShore(WATER);
  const plane = (dx, speed, onWater = true) => ({ onWater, groundSpeed: speed, pos: { x: pier.berth.x - dx, z: pier.berth.z } });
  assert.equal(isBerthed(plane(10, 0.5), pier), true);
  assert.equal(isBerthed(plane(RESCUE.PIER_BERTH_RADIUS_M - 1, 1.9), pier), true);
  assert.equal(isBerthed(plane(RESCUE.PIER_BERTH_RADIUS_M + 1, 0), pier), false, 'too far off');
  assert.equal(isBerthed(plane(10, 2.5), pier), false, 'still moving');
  assert.equal(isBerthed(plane(10, 0, false), pier), false, 'in the air');
});

/** The aircraft at a place of the dock's own axes, its nose turned `off` radians from pointing at the shore. */
function craftAt(pier, localX, localZ, off = 0) {
  const at = pierPoint(pier, localX, localZ, { x: 0, z: 0 });
  return { x: at.x, z: at.z, yaw: pier.facing + Math.PI + off };
}

test('a float within a step of the deck lets them out, on the side and at the spot nearest the pier', () => {
  const pier = pierOffShore(WATER);
  const plan = { ok: false, gapM: 0, side: 0, floatZ: 0, x: 0, z: 0 };
  // at the berth: alongside, the pier to the left of an aircraft that points at the shore
  landingPlan(pier, craftAt(pier, RESCUE.PIER_BERTH_X_M, RESCUE.PIER_BERTH_Z_M), plan);
  assert.equal(plan.ok, true);
  assert.equal(plan.side, -1, 'the left float: the one against the pier');
  assert.ok(close(plan.gapM, -RESCUE.PIER_BERTH_X_M - RESCUE.FLOAT_X_M + DECK.pier.x0, 1e-6), 'float to deck: ' + plan.gapM);
  assert.ok(Math.abs(plan.floatZ - RESCUE.DOOR_Z_M) < 0.4, 'below the cabin door, where they come down: ' + plan.floatZ);
  assert.ok(plan.x > DECK.pier.x0 && plan.x < 0, 'they land on the deck, in from its edge: ' + plan.x);
  assert.ok(Math.abs(plan.z - (RESCUE.PIER_BERTH_Z_M - plan.floatZ)) < 0.01, 'straight across from where they stand: ' + plan.z);
  // on the other side of the pier: the right float
  landingPlan(pier, craftAt(pier, 3.3, 2), plan);
  assert.equal(plan.ok, true);
  assert.equal(plan.side, 1);
  // across the end of the pier
  landingPlan(pier, craftAt(pier, 0.4, DECK.pier.z0 - 2.3, Math.PI / 2), plan);
  assert.equal(plan.ok, true, 'gap ' + plan.gapM);
  assert.ok(plan.z < DECK.pier.z0 + 1 && Math.abs(plan.x) < DECK.pier.x1, 'onto the end of the pier');
  // nose in to the end: the tip of a float reaches it
  landingPlan(pier, craftAt(pier, -1.35, DECK.pier.z0 - 3.6), plan);
  assert.equal(plan.ok, true);
  assert.ok(plan.floatZ < -2, 'from the front of the float: ' + plan.floatZ);
  // too far off: the gap is told, in metres
  landingPlan(pier, craftAt(pier, -8, -6), plan);
  assert.equal(plan.ok, false);
  assert.ok(close(plan.gapM, 8 - RESCUE.FLOAT_X_M + DECK.pier.x0, 1e-6), 'float to deck: ' + plan.gapM);
  assert.ok(RESCUE.STEP_REACH_M <= 1.3, 'a step, not a leap');
});

test('the step ashore is chosen wherever the aircraft lies against the deck: alongside, end-on, at the platform', () => {
  const pier = pierOffShore(WATER);
  const plan = { ok: false, gapM: 0, side: 0, floatZ: 0, x: 0, z: 0 };
  const onRect = (at, rect) => at.x >= rect.x0 && at.x <= rect.x1 && at.z >= rect.z0 && at.z <= rect.z1;
  const steps = [
    // alongside either side of the pier, nose in or out, the float half a metre off its side
    { name: 'alongside, left float', craft: craftAt(pier, -3.05, -4), side: -1, rect: DECK.pier },
    { name: 'alongside, nose out', craft: craftAt(pier, -3.05, -4, Math.PI), side: 1, rect: DECK.pier },
    { name: 'alongside the other side', craft: craftAt(pier, 3.05, 5), side: 1, rect: DECK.pier },
    // end-on: across the pier's end, or nose in to it with a float's bow at the end
    { name: 'across the end', craft: craftAt(pier, 0, DECK.pier.z0 - 2.4, Math.PI / 2), rect: DECK.pier, end: true },
    { name: 'nose in to the end', craft: craftAt(pier, 0.6, DECK.pier.z0 - 4.1), rect: DECK.pier, end: true },
    // against the platform's front, either side of the pier's head, and along its side
    // (lying across in front of the platform it is beside the pier's head as well: whichever is nearer the door)
    { name: 'across the platform\'s front', craft: craftAt(pier, -2.6, DECK.platform.z0 - 2.0, Math.PI / 2), rect: null },
    { name: 'along the platform\'s side', craft: craftAt(pier, DECK.platform.x1 + 1.9, 13.4), side: 1, rect: DECK.platform },
  ];
  for (const step of steps) {
    landingPlan(pier, step.craft, plan);
    assert.equal(plan.ok, true, `${step.name}: a step (gap ${plan.gapM.toFixed(2)} m)`);
    if (step.side) assert.equal(plan.side, step.side, `${step.name}: the float against the deck`);
    const rects = step.rect ? [step.rect] : [DECK.pier, DECK.platform];
    assert.ok(rects.some(rect => onRect(plan, rect)), `${step.name}: onto the deck at ${plan.x.toFixed(2)}, ${plan.z.toFixed(2)}`);
    if (step.end) assert.ok(plan.z < DECK.pier.z0 + 1, `${step.name}: onto the pier's end`);
    assert.ok(!onRect(plan, DECK.shed), `${step.name}: not into the shed`);
    // from where they land, the way along the deck to their place stays on the deck and out of the shed
    const corners = deckWalk(plan, standOnPier(0, 3), []);
    for (let i = 0; i < corners.length; i += 2) {
      const at = { x: corners[i], z: corners[i + 1] };
      assert.ok(onRect(at, DECK.pier) || onRect(at, DECK.platform), `${step.name}: the way stays on the deck`);
      assert.ok(!onRect(at, { x0: DECK.shed.x0 + 0.05, x1: DECK.shed.x1 - 0.05, z0: DECK.shed.z0 + 0.05, z1: DECK.shed.z1 - 0.05 }), `${step.name}: round the shed`);
    }
  }
});

test('the berth the mission advertises: lying at its point and heading, the left float is against the pier', () => {
  for (const shoreAng of [0, 1, 2.5, -2, -0.6]) {
    const pier = pierOffShore({ x: 300, z: -200, shoreAng, shoreDist: 90 });
    const h = pier.berth.headingDeg * Math.PI / 180;
    assert.ok(pier.berth.headingDeg >= 0 && pier.berth.headingDeg < 360);
    // the nose points toward the shore: the heading's direction is the dock's +z
    const nose = { x: Math.sin(h), z: -Math.cos(h) };
    const toShore = pierPoint(pier, 0, 1, { x: 0, z: 0 });
    assert.ok(close(nose.x, toShore.x - pier.x, 1e-9) && close(nose.z, toShore.z - pier.z, 1e-9), 'along the pier, toward the shore');
    const plan = { ok: false, gapM: 0, side: 0, floatZ: 0, x: 0, z: 0 };
    landingPlan(pier, { x: pier.berth.x, z: pier.berth.z, yaw: -h }, plan);
    assert.equal(plan.ok, true);
    assert.equal(plan.side, -1, 'the left float');
  }
});

test('stepping onto the deck: at the nearest spot, in from the edge, clear of the crates', () => {
  const pier = pierOffShore(WATER);
  const out = { ok: false, gapM: 0, x: 0, z: 0 };
  const from = pierPoint(pier, -1.9, 3, { x: 0, z: 0 });
  stepOntoDeck(pier, from.x, from.z, out);
  assert.equal(out.ok, true);
  assert.ok(close(out.gapM, 0.7, 1e-9));
  assert.ok(close(out.z, 3, 1e-9) && out.x > DECK.pier.x0 + 0.2 && out.x < -0.5, 'straight across, in from the edge: ' + out.x);
  const crates = pierPoint(pier, -1.9, -8, { x: 0, z: 0 });
  stepOntoDeck(pier, crates.x, crates.z, out);
  assert.ok(Math.hypot(out.x + 0.75, out.z + 8) > 0.8, 'not onto the crates: ' + out.x + ', ' + out.z);
  const off = pierPoint(pier, -4, 3, { x: 0, z: 0 });
  assert.equal(stepOntoDeck(pier, off.x, off.z, out).ok, false);
  const platform = pierPoint(pier, -3.6, 13, { x: 0, z: 0 });
  stepOntoDeck(pier, platform.x, platform.z, out);
  assert.ok(out.ok && out.x < -2 && out.z > 12, 'the platform by the shed is deck too');
});

test('the way along the deck leads up the middle of the pier, between the crates and the drum, to a place by the shed', () => {
  for (const count of [1, 2, 3, 4]) {
    const places = [];
    for (let i = 0; i < count; i++) {
      const stand = standOnPier(i, count);
      places.push(stand);
      assert.ok(Math.abs(stand.x) < DECK.pier.x1 - 0.3, 'on the deck');
      assert.ok(stand.z > 5 && stand.z < DECK.pier.z1 - 0.3, 'at the shore end of the pier, before the shed');
    }
    assert.equal(new Set(places).size, count, 'nobody shares a place');
    for (let i = 1; i < count; i++) {
      assert.ok(places[i].z < places[i - 1].z, 'the first out walks furthest');
      assert.ok(distance2d(places[i], places[i - 1]) > 1, 'room for each');
    }
  }
  const onPier = (x, z) => x >= DECK.pier.x0 + 0.2 && x <= DECK.pier.x1 - 0.2 && z >= DECK.pier.z0 && z <= DECK.pier.z1;
  const onPlatform = (x, z) => Math.abs(x) <= DECK.platform.x1 && z >= DECK.platform.z0 && z <= DECK.platform.z1;
  const clutter = [[-0.75, -8, 0.45], [0.6, -9.4, 0.35], [-0.6, 10.6, 0.45]];
  for (const from of [{ x: -0.8, z: -12 }, { x: 0.8, z: -6 }, { x: -0.8, z: 2 }, { x: 0, z: -12.6 }, { x: 2.6, z: 14 }, { x: -2.6, z: 12 }]) {
    const stand = standOnPier(1, 3);
    const corners = deckWalk(from, stand, [from.x, from.z]);
    assert.deepEqual(corners.slice(-2), [stand.x, stand.z], 'it ends at the place');
    for (let i = 0; i + 3 < corners.length; i += 2) {
      for (let share = 0; share <= 1; share += 0.05) {
        const x = corners[i] + (corners[i + 2] - corners[i]) * share;
        const z = corners[i + 1] + (corners[i + 3] - corners[i + 1]) * share;
        assert.ok(onPier(x, z) || onPlatform(x, z), `on the deck at ${x.toFixed(2)}, ${z.toFixed(2)}`);
        assert.ok(!(Math.abs(x) < DECK.shed.x1 && z > DECK.shed.z0), 'not through the shed');
        for (const [cx, cz, r] of clutter) assert.ok(Math.hypot(x - cx, z - cz) > r, `clear of what stands on the pier at ${x.toFixed(2)}, ${z.toFixed(2)}`);
      }
    }
  }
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
  step: STEP.SEARCH, tip: TIP, exact: true, found: false, tookOff: false, onWater: true, nearPickup: false, stoppedShort: false,
  nearPier: false, flownSincePickup: false, gapM: null, ashore: false, timeS: 30,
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
  assert.match(words({ tookOff: true, found: true, nearPickup: true, stoppedShort: true }).text, /Closer: taxi in toward the beach/);
  assert.match(words({ tookOff: true, found: true, nearPickup: true, stoppedShort: true, tip: Object.assign({}, TIP, { kind: 'boat' }) }).text, /Closer: taxi right up to the skiff/);
  assert.match(words({ step: STEP.BOARDING }).text, /Hold still: they swim out and are coming aboard/);
  const skiff = boarding => words({ step: STEP.BOARDING, boarding, tip: Object.assign({}, TIP, { kind: 'boat' }) }).text;
  assert.match(skiff('coming'), /Engine stopped: they row over with a line for your float/);
  assert.match(skiff(undefined), /they row over with a line/);
  assert.match(skiff('tooFast'), /Too fast for the skiff: let her lose her way/);
  assert.match(skiff('line'), /Line fast: they haul the skiff alongside your float/);
  assert.match(skiff('climbing'), /Skiff alongside: they step onto the float and climb in/);
  assert.match(words({ step: STEP.DELIVER }).text, /Take off for the pier/);
  assert.match(words({ step: STEP.DELIVER }).title, /to the pier/);
  assert.match(words({ step: STEP.DELIVER, onWater: false, flownSincePickup: true }).text, /Fly them to the pier/);
  assert.match(words({ step: STEP.DELIVER, onWater: false, nearPier: true }).text, /Land on the water in front of the pier/);
  assert.match(words({ step: STEP.DELIVER, flownSincePickup: true }).text, /Taxi to the pier/);
  assert.match(words({ step: STEP.DELIVER, nearPier: true }).text, /alongside the pier and stop/);
  assert.match(words({ step: STEP.DELIVER, nearPier: true }).text, /a float against it/);
  assert.match(words({ step: STEP.ASHORE, gapM: 4.4 }).text, /Come alongside: lay a float against the pier, 4 m to go/);
  assert.match(words({ step: STEP.ASHORE, gapM: 0.3 }).text, /1 m to go/);
  assert.match(words({ step: STEP.ASHORE, gapM: 4.4 }).title, /to the pier/);
  assert.match(words({ step: STEP.ASHORE }).text, /Hold still: they step out onto the pier/);
  assert.match(words({ step: STEP.ASHORE, ashore: true }).text, /Safe ashore/);
  assert.match(words({ step: STEP.ASHORE, ashore: true }).title, /safe/);
});

test('the time left shows only near the end of the search', () => {
  assert.equal(timeLeftWords(60), '');
  assert.equal(timeLeftWords(RESCUE.TIME_LIMIT_S - 90), ' 1:30 left.');
  assert.match(words({ tookOff: true, timeS: RESCUE.TIME_LIMIT_S - 90 }).text, /1:30 left/);
  assert.doesNotMatch(words({ step: STEP.DELIVER, timeS: RESCUE.TIME_LIMIT_S - 90 }).text, /left/);
});
