// Survivors: who the people are, where they are in their skiff, and the decks they wait on and are brought to (the
// deck, where a float lies within a step of it, the way along it, where they wait and where they end up). How the
// people move is tests/unit/missions-rescue-people.test.js; their bodies and poses,
// tests/unit/missions-rescue-pose.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESCUE } from '../../js/features/missions/config.js';
import { JACKET, crowdLooks } from '../../js/features/missions/rescue/look-model.js';
import { skiffSeat, skiffStand } from '../../js/features/missions/rescue/party-model.js';
import { DECK, deckWalk, landingPlan, pierLocal, standOnPier, stepOntoDeck, waitOnPier } from '../../js/features/missions/rescue/pier-model.js';
import { cabinDeck, deckHeight, deckOf, homeDeck, outpostDeck } from '../../js/features/missions/rescue/deck-model.js';
import { distance2d } from '../../js/features/missions/shared/geometry.js';
import { loadClassicScripts } from './helpers/load-classic.js';
import { seededRand } from './helpers/fake-terrain.js';

loadClassicScripts('js/core/dock-model.js');

const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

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

/** An outpost pier whose own +z (toward the shore) points east. */
const PIER = outpostDeck({ x: 1075, z: 500, facing: Math.PI / 2 });
/** Where the aircraft lies alongside the pier in these tests, in the pier's own axes (m). */
const BERTH = { x: -3.3, z: -6 };

/** A point of the dock's own axes in the world (the reverse of pierLocal). */
function pierPoint(pier, x, z, out) {
  const cos = Math.cos(pier.facing);
  const sin = Math.sin(pier.facing);
  out.x = pier.x + x * cos + z * sin;
  out.z = pier.z - x * sin + z * cos;
  return out;
}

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

test('a point of the world in the pier\'s own axes: +z toward the shore', () => {
  const out = pierPoint(PIER, 0, 10, { x: 0, z: 0 });
  assert.ok(close(out.x, PIER.x + 10, 1e-9) && close(out.z, PIER.z, 1e-9), 'east');
  for (const [x, z] of [[3, -4], [-7, 12], [0, 0]]) {
    const world = pierPoint(PIER, x, z, { x: 0, z: 0 });
    const there = pierLocal(PIER, world.x, world.z, { x: 0, z: 0 });
    assert.ok(close(there.x, x, 1e-9) && close(there.z, z, 1e-9), 'pierLocal undoes pierPoint');
  }
});

/** The aircraft at a place of the dock's own axes, its nose turned `off` radians from pointing at the shore. */
function craftAt(pier, localX, localZ, off = 0) {
  const at = pierPoint(pier, localX, localZ, { x: 0, z: 0 });
  return { x: at.x, z: at.z, yaw: pier.facing + Math.PI + off };
}

test('a float within a step of the deck lets them out, on the side and at the spot nearest the pier', () => {
  const pier = PIER;
  const plan = { ok: false, gapM: 0, side: 0, floatZ: 0, x: 0, z: 0 };
  // at the berth: alongside, the pier to the left of an aircraft that points at the shore
  landingPlan(pier, craftAt(pier, BERTH.x, BERTH.z), plan);
  assert.equal(plan.ok, true);
  assert.equal(plan.side, -1, 'the left float: the one against the pier');
  assert.ok(close(plan.gapM, -BERTH.x - RESCUE.FLOAT_X_M + DECK.pier.x0, 1e-6), 'float to deck: ' + plan.gapM);
  assert.ok(Math.abs(plan.floatZ - RESCUE.DOOR_Z_M) < 0.4, 'below the cabin door, where they come down: ' + plan.floatZ);
  assert.ok(plan.x > DECK.pier.x0 && plan.x < 0, 'they land on the deck, in from its edge: ' + plan.x);
  assert.ok(Math.abs(plan.z - (BERTH.z - plan.floatZ)) < 0.01, 'straight across from where they stand: ' + plan.z);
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
  const pier = PIER;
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

test('stepping onto the deck: at the nearest spot, in from the edge, clear of the crates', () => {
  const pier = PIER;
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

/* ---------- the docks of the world as decks ---------- */

const onRect = (at, rect) => at.x >= rect.x0 && at.x <= rect.x1 && at.z >= rect.z0 && at.z <= rect.z1;
const clearOf = (at, clutter) => clutter.every(([x, z, r]) => Math.hypot(at.x - x, at.z - z) > r);

test('a dock is told by its shape: a cabin dock, the home pontoon, an outpost pier', () => {
  const site = { dockX: 10, dockZ: 20, waterAngle: Math.PI / 2, deckY: 1.1, dockLengthM: 8 };
  const cabin = deckOf(Object.assign({ shape: 'cabin' }, site));
  assert.deepEqual(cabin, cabinDeck(site));
  assert.ok(close(Math.abs(cabin.facing), Math.PI, 1e-9), 'the water is to +z of the shore: the deck faces back at it');
  assert.equal(cabin.rects.length, 2, 'the head and the walk to the shore');
  assert.equal(cabinDeck(Object.assign({}, site, { dockLengthM: 0 })).rects.length, 1, 'no walk: the head only');
  const home = deckOf({ shape: 'home', x: 1, z: 2, heading: 0.5 });
  assert.deepEqual(home, homeDeck({ x: 1, z: 2, heading: 0.5 }));
  assert.equal(home.facing, -0.5);
  const pier = deckOf({ shape: 'pier', x: 5, z: 6, facing: 1 });
  assert.equal(pier.rects, undefined, 'the outpost pier has the shape pier-model.js knows');
  assert.equal(deckHeight(pier, () => 0.4), 1.1, 'on piles');
  assert.ok(close(deckHeight(home, () => 0.4), 0.45 + 0.4 * 0.85, 1e-9), 'the pontoon rides the water as drawn (bobScale)');
});

test('the pontoon of the deck model is the home pontoon of the core', () => {
  const core = globalThis.defaultDockConfig().home;
  const home = homeDeck({ x: 0, z: 0, heading: 0 });
  assert.deepEqual(home.rects[0], { x0: core.innerXM - core.widthM, x1: core.innerXM, z0: core.z0, z1: core.z1 });
  assert.equal(home.deckY, core.deckM);
});

test('people wait at the water\'s edge of a deck, where a float comes alongside; they end up further in', () => {
  const cabin = cabinDeck({ dockX: 0, dockZ: 0, waterAngle: 0, deckY: 1.1, dockLengthM: 6 });
  const home = homeDeck({ x: 0, z: 0, heading: 0 });
  for (let i = 0; i < 4; i++) {
    const onCabin = waitOnPier(i, cabin);
    assert.ok(onRect(onCabin, cabin.rects[0]) && clearOf(onCabin, cabin.clutter), 'on the head of the cabin dock, clear of what stands on it');
    assert.ok(onCabin.z < -0.5, 'at its seaward edge: ' + onCabin.z);
    assert.ok(standOnPier(i, cabin).z > 0.5, 'those brought there stand on its shoreward half');
    const onHome = waitOnPier(i, home);
    assert.ok(onRect(onHome, home.rects[0]), 'on the pontoon');
    assert.ok(home.rects[0].x1 - onHome.x < 1, 'at the berth face, beside the left float: ' + onHome.x);
    assert.ok(standOnPier(i, home).x < onHome.x - 0.8, 'those brought there stand further in');
    const onPier = waitOnPier(i, PIER);
    assert.ok(onRect(onPier, DECK.pier) && onPier.z < -9, 'at the berth end of the outpost pier: ' + onPier.z);
    assert.ok(clearOf(onPier, [[-0.75, -8, 0.55], [-0.1, -7.95, 0.4], [0.6, -9.4, 0.45]]), 'clear of the crates and the drum');
  }
  for (const deck of [cabin, home, PIER]) {
    const places = [0, 1, 2, 3].map(i => waitOnPier(i, deck));
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) assert.ok(distance2d(places[i], places[j]) > 0.9, 'room for each');
    assert.equal(waitOnPier(9, deck), places[3], 'more people than places: the last place');
  }
});

test('a shaped deck is open between any two of its places', () => {
  const cabin = cabinDeck({ dockX: 0, dockZ: 0, waterAngle: 0, deckY: 1.1, dockLengthM: 6 });
  assert.deepEqual(deckWalk({ x: 0, z: -1 }, standOnPier(0, cabin), [], cabin), [-0.9, 0.75]);
});

/* ---------- the walk of the record: an L-shaped pier and a floating head (js/core/cabin-sites.js dockWalk) ---------- */
// A site with the water to +x of the world: model x (along the shore) is world -z, model z (out along the dock) world x.
const modelWalk = points => points.map(([x, y, z]) => ({ x: z, y, z: -x }));
const L_SITE = {
  dockX: 26, dockZ: 0, waterAngle: 0, deckY: 1.1, dockLengthM: 14, deckFloats: false,
  dockWalk: modelWalk([[0, 3.5, 2.5], [0, 3.5, 4.9], [0, 1.1, 9], [0, 1.1, 13], [3.9, 1.1, 13], [3.9, 1.1, 24.5], [3.9, 1.1, 26], [0, 1.1, 26]]),
};
const PONTOON_SITE = {
  dockX: 26, dockZ: 0, waterAngle: 0, deckY: 0.5, dockLengthM: 14, deckFloats: true,
  dockWalk: modelWalk([[0, 3.5, 2.5], [0, 3.5, 4.9], [0, 1.1, 9], [0, 1.1, 20.3], [0, 0.5, 24.5], [0, 0.5, 26]]),
};

test('an L-shaped pier: its legs are deck, people come onto the head at its end and never walk over the water', () => {
  const deck = cabinDeck(L_SITE);
  assert.equal(deck.rects.length, 4, 'the head, out along the dock line, across, and out to the head');
  assert.ok(close(Math.abs(deck.entry.x), 3.9, 1e-9) && close(deck.entry.z, 1.5, 1e-9), `onto the head at its end: ${JSON.stringify(deck.entry)}`);
  assert.ok(close(deck.start.x, deck.entry.x, 1e-9) && deck.start.z > 1.5 && deck.start.z < 1.5 + 11, 'setting off up the last leg');
  const onDeck = (x, z) => deck.rects.some(r => x >= r.x0 - 1e-9 && x <= r.x1 + 1e-9 && z >= r.z0 - 1e-9 && z <= r.z1 + 1e-9);
  for (let i = 0; i < 4; i++) {
    const stand = standOnPier(i, deck);
    for (const [from, to] of [[deck.start, stand], [stand, deck.start]]) {
      const corners = deckWalk(from, to, [from.x, from.z], deck);
      for (let k = 0; k + 3 < corners.length; k += 2) {
        for (let share = 0; share <= 1; share += 0.05) {
          const x = corners[k] + (corners[k + 2] - corners[k]) * share;
          const z = corners[k + 1] + (corners[k + 3] - corners[k + 1]) * share;
          assert.ok(onDeck(x, z), `on the deck at ${x.toFixed(2)}, ${z.toFixed(2)}`);
        }
      }
    }
  }
  assert.equal(deckHeight(deck, () => 0.4), 1.1, 'on piles');
});

test('a floating head: people come down the ramp onto it and stay on it; it rides the water', () => {
  const deck = cabinDeck(PONTOON_SITE);
  assert.equal(deck.rects.length, 1, 'the head alone (the pier above it is higher)');
  assert.equal(deck.floats, true);
  assert.ok(close(deck.entry.x, 0, 1e-9) && close(deck.entry.z, 1.5, 1e-9), 'the foot of the ramp');
  assert.ok(deck.start.z <= 1.5 && deck.start.z > 0.5, 'setting off from the foot of the ramp');
  assert.ok(close(deckHeight(deck, () => 0.3), 0.5 + 0.3 * 0.85, 1e-9), 'riding the water as drawn (bobScale)');
});
