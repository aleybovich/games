// The wooden docks as numbers (js/core/dock-model.js): the cabin dock, the floating dock at home, the supply-run
// dock and the far level of detail, checked against the aircraft that moors at them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/dock-model.js');
const { defaultDockConfig, layoutCabinDock, layoutHomeDock, layoutMissionDock, layoutFarSite, dockPartsBounds, dockWindsockSpot } = globalThis;

const CFG = defaultDockConfig();
const DECK_Y = 1.1; // the cabin record's deckY (cabin-sites.js RULE.dockDeckM)
const BERTH_OFFSET_M = 6; // dock end to berth (RULE.berthOffsetM)
// the aircraft (js/core/aircraft-model.js): floats 1.35 m either side of the centre line, 0.41 m wide, 7.6 m long;
// the wing 1.08 m above the reference point, which sits 2.2 m above the water; 14.6 m span
const FLOAT_OUTER_M = 1.35 + 0.41;
const BEAVER_LENGTH_M = 9.2;
const WING_Y_ON_WATER = 2.2 + 1.08;
const WING_HALF_SPAN_M = 7.32;

/** A beach: ground falls from 3 m at z = 0 to the sea bed, crossing the waterline at z = 12. */
const beach = (x, z) => 3 - z * 0.25;
const SPEC = { pierZ0: 9, headZ: 26, deckY: DECK_Y, ground: beach, seed: 5 };
const dock = layoutCabinDock(SPEC, CFG);

const top = p => p.y1;
const overlapsXZ = (p, x0, x1, z0, z1) => {
  const b = dockPartsBounds([p]);
  return b.max[0] > x0 && b.min[0] < x1 && b.max[2] > z0 && b.min[2] < z1;
};

test('the deck is flat at the record\'s deck height and reaches the dock end of the record, not the berth', () => {
  const b = dockPartsBounds(dock.timber);
  const headZ1 = SPEC.headZ + CFG.head.depthM / 2;
  assert.ok(b.max[2] > headZ1 && b.max[2] < SPEC.headZ + 2, `the berth face is at ${b.max[2] - SPEC.headZ} m past the dock end`);
  assert.ok(SPEC.headZ + BERTH_OFFSET_M - b.max[2] > FLOAT_OUTER_M + 0.5, 'a floatplane at the berth floats clear of it');
  assert.ok(Math.abs(b.max[0] - CFG.head.widthM / 2) < 0.2, 'the head is as wide as the config says');
  assert.ok(CFG.head.widthM >= BEAVER_LENGTH_M, 'a Beaver moored along the head fits beside it');
  const planks = dock.timber.filter(p => CFG.deck.tones.includes(p.tone));
  assert.ok(planks.length > 60, `${planks.length} planks`);
  for (const p of planks) assert.equal(p.y1, DECK_Y, 'every plank top is at deck height');
});

test('the pier\'s planks lie across it, a gap apart, in weathered tones that are the same for the same seed', () => {
  const pier = dock.timber.filter(p => CFG.deck.tones.includes(p.tone) && p.z1 <= SPEC.headZ - CFG.head.depthM / 2 + 1e-9);
  pier.sort((a, b) => a.z0 - b.z0);
  assert.ok(pier.length >= 60, `${pier.length} planks on the pier`);
  for (let i = 1; i < pier.length; i++) {
    assert.ok(Math.abs(pier[i].z0 - pier[i - 1].z1 - CFG.deck.plankGapM) < 1e-6, 'a plank gap apart');
    assert.ok(Math.abs(pier[i].x1 - pier[i].x0 - CFG.deck.widthM) < 1e-9, 'across the full width');
  }
  assert.ok(new Set(pier.map(p => p.tone)).size >= 4, 'tones vary from plank to plank');
  const again = layoutCabinDock(SPEC, CFG);
  assert.deepEqual(again.timber.map(p => p.tone), dock.timber.map(p => p.tone), 'the same seed, the same planks');
  const other = layoutCabinDock({ ...SPEC, seed: 6 }, CFG);
  assert.notDeepEqual(other.timber.map(p => p.tone), dock.timber.map(p => p.tone), 'another seed, other planks');
});

test('piles stand in the ground or the sea bed, no deeper than drawn, dark and wet below the swell line', () => {
  const posts = dock.timber.filter(p => p.kind === 'post' && (p.tone === CFG.pile.tone || p.tone === CFG.pile.wetTone));
  assert.ok(posts.length >= 12, `${posts.length} pile pieces`);
  for (const p of posts) {
    assert.ok(p.y0 >= CFG.pile.deepestM - 1e-9, 'not drawn below the deepest height');
    const onWetBand = Math.abs(p.y0 - CFG.pile.wetTopM) < 1e-9; // the dry upper piece of a pile in the water
    assert.ok(onWetBand || p.y0 <= Math.max(beach(p.x, p.z) - CFG.pile.footingM, CFG.pile.deepestM) + 1e-9, 'standing in the ground');
    if (p.tone === CFG.pile.wetTone) assert.ok(p.y1 <= CFG.pile.wetTopM + 1e-9, 'the wet band stays low');
    else assert.ok(p.y0 >= CFG.pile.wetTopM - 1e-9 || p.y0 >= beach(p.x, p.z) - CFG.pile.footingM - 1e-9, 'dry above it');
  }
  const underPier = posts.filter(p => p.z < SPEC.headZ - CFG.head.depthM / 2);
  const spacing = new Set(underPier.map(p => p.z.toFixed(3)));
  assert.ok(spacing.size >= Math.floor((SPEC.headZ - SPEC.pierZ0) / CFG.pile.spacingM) - 1, 'pairs of piles all along the pier');
});

test('the berth side has bollards, cleats and a ladder; nothing on the head reaches a moored aircraft\'s wing', () => {
  const headZ1 = SPEC.headZ + CFG.head.depthM / 2;
  const bollardCaps = dock.timber.filter(p => p.kind === 'post' && p.tone === CFG.bollard.capTone);
  assert.equal(bollardCaps.length, 2, 'two bollards');
  for (const c of bollardCaps) assert.ok(c.z > SPEC.headZ && c.y1 === DECK_Y + CFG.bollard.aboveDeckM, 'on the berth side');
  const cleats = dock.timber.filter(p => p.kind === 'box' && p.tone === CFG.cleat.tone && p.y0 >= DECK_Y - 1e-9 && p.z0 > SPEC.headZ);
  assert.ok(cleats.length >= 4, 'cleats (base and horn)');
  const ladder = dock.timber.filter(p => p.tone === CFG.ladder.tone);
  assert.ok(ladder.length >= 5, 'a ladder');
  assert.ok(Math.min(...ladder.map(p => p.y0)) < 0, 'reaching into the water');
  assert.ok(Math.min(...ladder.map(p => p.z0)) >= headZ1 - 0.4, 'on the berth face (its grab rails bend back over the edge)');
  // everything but the lamp (on its shoreward corner) stays well under the wing of an aircraft beside the head
  const lampX = dock.lamp.x;
  for (const p of dock.timber) {
    if (overlapsXZ(p, lampX - 0.2, lampX + 0.2, dock.lamp.z - 0.3, dock.lamp.z + 0.3)) continue;
    assert.ok(top(p) < WING_Y_ON_WATER - 1, `a part ${top(p).toFixed(2)} m up`);
  }
  assert.ok(dock.lamp.z < SPEC.headZ && dock.lamp.x < -CFG.head.widthM / 2 + 1, 'the lamp is at the shoreward -x corner');
  assert.ok(dock.glass.length === 1, 'its lantern is the one glass part');
});

test('the shoreward +x corner is left free for a windsock', () => {
  const spot = dock.windsock;
  assert.deepEqual(spot, dockWindsockSpot(CFG, SPEC.headZ, DECK_Y));
  assert.equal(spot.y, DECK_Y);
  // the whole shoreward quarter on that side: the work mode's dock windsock stands in it (2.6 m along, 0.8 m back)
  const x0 = CFG.deck.widthM / 2 + 0.2, x1 = CFG.head.widthM / 2, z0 = SPEC.headZ - CFG.head.depthM / 2, z1 = SPEC.headZ;
  assert.ok(spot.x > x0 && spot.x < x1 && spot.z > z0 && spot.z < z1);
  const onDeck = dock.timber.filter(p => p.y0 >= DECK_Y - 1e-9 && overlapsXZ(p, x0, x1, z0, z1));
  assert.deepEqual(onDeck, [], 'nothing stands on that part of the deck');
});

test('the floating dock at home lies beside the left float, clear of it, low enough for the wing', () => {
  const home = layoutHomeDock(CFG);
  const H = CFG.home;
  const b = dockPartsBounds(home.timber);
  assert.ok(b.max[0] < -FLOAT_OUTER_M - 0.05, `its inner edge (with fenders and ladder) at x ${b.max[0].toFixed(2)}`);
  assert.ok(b.min[0] >= H.innerXM - H.widthM - 0.3, 'as wide as the config says');
  const planks = home.timber.filter(p => CFG.deck.tones.includes(p.tone));
  for (const p of planks) assert.equal(p.y1, H.deckM, 'deck top at the floating height');
  // as the aircraft takes off along it (to -z), its left wing sweeps over everything ahead of the wing, squatting about
  // half a metre at full power (a part it touches is a crash: js/core/dock-collision-model.js)
  for (const p of [...home.timber, ...home.glass]) {
    if (p.kind === 'box' && p.z0 > 1) continue;
    if (p.kind === 'post' && p.z > 1) continue;
    const pb = dockPartsBounds([p]);
    if (pb.min[0] > -WING_HALF_SPAN_M) assert.ok(pb.max[1] < WING_Y_ON_WATER - 0.6, `a part ${pb.max[1].toFixed(2)} m up under the wing`);
  }
  // the shed stands astern, behind the chase camera (15.5 m back) as a flight starts
  const roof = dockPartsBounds(home.roof);
  assert.ok(roof.min[2] > 15.5, 'the shed is behind the camera');
});

test('the supply-run dock: a pier on piles at deck height, the berth end at -z, the shed at the shore end', () => {
  const m = layoutMissionDock(CFG, DECK_Y);
  const b = dockPartsBounds(m.timber);
  assert.ok(b.min[2] < CFG.mission.z0 && b.min[2] > CFG.mission.z0 - 0.5, 'the berth end');
  assert.ok(b.min[1] >= CFG.pile.deepestM - 1e-9, 'piles no deeper than drawn');
  assert.ok(dockPartsBounds(m.roof).min[2] > CFG.mission.platform.z0, 'the shed roof over the platform');
  for (const p of m.timber.filter(p => CFG.deck.tones.includes(p.tone))) assert.equal(p.y1, DECK_Y);
  for (const p of m.timber.filter(p => p.y0 >= DECK_Y - 1e-9 && p.tone === CFG.crate.tone)) {
    assert.ok(p.x0 >= -CFG.mission.widthM / 2 && p.x1 <= CFG.mission.widthM / 2 || p.z0 > CFG.mission.z1, 'crates stand on the pier');
  }
});

test('the far level of detail is a handful of boxes: the cabin block and two dock slabs', () => {
  const far = layoutFarSite({ halfWidth: 3, halfDepth: 2.5, bottomY: 1, eavesY: 7, shoreZ: 12, headZ: 26, deckY: DECK_Y }, CFG);
  assert.equal(far.timber.length, 3);
  const b = dockPartsBounds(far.timber);
  assert.ok(Math.abs(b.max[2] - (26 + CFG.head.depthM / 2)) < 1e-9, 'out to the berth face');
  assert.equal(b.max[1], 7, 'up to the eaves');
  assert.equal(far.roof.length + far.glass.length, 0, 'the roof is the cabin view\'s');
});
