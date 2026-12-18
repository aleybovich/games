// The wooden docks as numbers (js/core/dock-model.js): the cabin dock, the home dock on the shore, the supply-run
// dock and the far level of detail, checked against the aircraft that moors at them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/dock-model.js');
const { defaultDockConfig, layoutCabinDock, layoutHomeDock, planHomeDock, turnDockLayout, layoutMissionDock, layoutFarSite, layoutFarDock, dockPartsBounds, dockWindsockSpot } = globalThis;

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
  // everything, the lamp (a low dock light on its shoreward corner) too, stays well under the wing of an aircraft
  // beside the head: a wing over the head strikes nothing
  for (const p of dock.timber.concat(dock.glass)) {
    assert.ok(top(p) < WING_Y_ON_WATER - 1, `a part ${top(p).toFixed(2)} m up`);
  }
  const lampParts = dock.timber.filter(p => overlapsXZ(p, dock.lamp.x - 0.2, dock.lamp.x + 0.2, dock.lamp.z - 0.3, dock.lamp.z + 0.3) && p.y0 >= DECK_Y - 1e-9);
  assert.ok(Math.max(...lampParts.map(top)) > DECK_Y + 1, 'the lamp stands a metre above the deck');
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

/* ---------- the home dock ---------- */
// A made-up shore in home model space (origin at the berth, x to the aircraft's right, -z ahead): the waterline runs
// along z at x = -HOME_SHORE_M, the ground rising 0.3 m per metre inland and the sea bed falling as fast seaward.
const HOME_SHORE_M = 32;
const homeBeach = (x, z) => (-HOME_SHORE_M - x) * 0.3;
const HOME_PLAN = planHomeDock(CFG, homeBeach);
const HOME = layoutHomeDock(CFG, HOME_PLAN, homeBeach);
/** A post's or a box's footprint centre. */
const centreXZ = p => (p.kind === 'post' ? [p.x, p.z] : [(p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2]);

test('the home dock\'s plan: a pier from the gangway straight to the shore, the platform where the ground meets it', () => {
  const P = HOME_PLAN, H = CFG.home;
  assert.ok(P, 'a shore 32 m away is in reach');
  assert.ok(Math.abs(P.shoreX + HOME_SHORE_M) <= H.pier.scanStepM, `the waterline found at x ${P.shoreX}`);
  assert.equal(P.lineZ, H.gangway.lineZM);
  assert.ok(P.lineZ > 1 + CFG.deck.widthM / 2, 'the pier runs behind the wing');
  assert.equal(P.pontoonX0, H.innerXM - H.widthM);
  assert.ok(Math.abs(P.pontoonX0 - P.pierX1 - H.gangway.lengthM) < 1e-9, 'the gangway spans pier end to pontoon');
  assert.equal(P.pierX0, P.platformX1, 'the pier leaves from the platform');
  assert.ok(P.pierX1 - P.pierX0 > 10, `a pier ${(P.pierX1 - P.pierX0).toFixed(1)} m long`);
  // the platform's inland edge: on the bank, the ground there at most groundM, higher just inland of it
  assert.ok(homeBeach(P.platformX0, P.lineZ) <= H.platform.groundM + 1e-9);
  assert.ok(homeBeach(P.platformX0 - 0.5, P.lineZ) > H.platform.groundM - 0.2);
  assert.ok(P.platformX0 < P.shoreX && P.platformX1 > P.shoreX, 'the platform stands across the waterline');
  assert.ok(Math.abs(P.platformZ1 - P.platformZ0 - H.platform.alongM) < 1e-9);
});

test('no home dock plan without a shore in reach, or with one too close for a platform and a pier', () => {
  assert.equal(planHomeDock(CFG, () => -20), null, 'open water all round');
  assert.equal(planHomeDock(CFG, x => (-200 - x) * 0.3), null, 'the shore 200 m away');
  assert.equal(planHomeDock(CFG, x => (-9 - x) * 0.3), null, 'the shore right at the gangway');
});

test('the home pontoon lies beside the left float, clear of it, low enough for the wing', () => {
  const pontoon = HOME.pontoon, H = CFG.home;
  const b = dockPartsBounds(pontoon.timber);
  assert.ok(b.max[0] < -FLOAT_OUTER_M - 0.05, `its inner edge (with fenders and ladder) at x ${b.max[0].toFixed(2)}`);
  assert.ok(b.min[0] >= H.innerXM - H.widthM - 0.3, 'as wide as the config says');
  assert.ok(b.min[2] >= H.z0 - 0.3 && b.max[2] <= H.z1 + 0.3);
  for (const p of pontoon.timber.filter(p => CFG.deck.tones.includes(p.tone))) assert.equal(p.y1, H.deckM, 'deck top at the floating height');
  // as the aircraft takes off along it (to -z), its left wing sweeps over all of it, squatting about half a metre at
  // full power (a part it touches is a crash: js/core/dock-collision-model.js)
  for (const p of pontoon.timber) {
    const pb = dockPartsBounds([p]);
    assert.ok(pb.max[1] < WING_Y_ON_WATER - 0.6, `a part ${pb.max[1].toFixed(2)} m up under the wing`);
  }
  assert.equal(pontoon.roof.length, 0, 'no shed on it');
  assert.equal(pontoon.lamp, null, 'no lamp on it');
});

test('the home pier and platform: planks at the cabin docks\' height, piles in the ground or the sea bed, all left of the pontoon', () => {
  const P = HOME_PLAN, pier = HOME.pier, deckY = CFG.home.pier.deckM;
  const b = dockPartsBounds(pier.timber);
  assert.ok(b.max[0] <= P.pierX1 + 0.5, `nothing of it reaches past the pier end (x ${b.max[0].toFixed(2)})`);
  assert.ok(b.min[0] >= P.platformX0 - 0.6, 'nor inland of the platform');
  assert.ok(b.max[0] < -WING_HALF_SPAN_M - 1, 'all of it out of the wing\'s reach');
  const planks = pier.timber.filter(p => CFG.deck.tones.includes(p.tone));
  assert.ok(planks.length > 100, `${planks.length} planks`);
  for (const p of planks) assert.ok(Math.abs(p.y1 - deckY) < 1e-9, 'every plank top at deck height');
  // the pier's planks lie across it (along z): turned a quarter from the cabin layout
  const pierPlanks = planks.filter(p => p.x0 >= P.pierX0 - 1e-9);
  assert.ok(pierPlanks.length > 40, `${pierPlanks.length} planks on the pier`);
  for (const p of pierPlanks) assert.ok(Math.abs(p.z1 - p.z0 - CFG.deck.widthM) < 1e-9 && p.x1 - p.x0 < 0.25, 'a plank across the pier');
  const piles = pier.timber.filter(p => p.kind === 'post' && (p.tone === CFG.pile.tone || p.tone === CFG.pile.wetTone));
  assert.ok(piles.length >= 16, `${piles.length} pile pieces`);
  for (const p of piles) {
    assert.ok(p.y0 >= CFG.pile.deepestM - 1e-9, 'no deeper than drawn');
    assert.ok(p.y0 <= Math.max(homeBeach(p.x, p.z), CFG.pile.deepestM) + 1e-9 || p.tone === CFG.pile.tone, 'the foot in the ground or the sea bed');
  }
  assert.ok(piles.some(p => p.x > P.shoreX + 5), 'piles out in the water');
});

test('the home shed, drums, crates and lamp stand on the platform at the shore, the lamp at its corner', () => {
  const P = HOME_PLAN, pier = HOME.pier, deckY = CFG.home.pier.deckM;
  const onPlatform = ([x, z]) => x >= P.platformX0 - 0.3 && x <= P.platformX1 + 0.3 && z >= P.platformZ0 - 0.3 && z <= P.platformZ1 + 0.3;
  assert.ok(pier.roof.length >= 2, 'a roof');
  for (const p of pier.roof) assert.ok(onPlatform(centreXZ(p)), 'the shed roof over the platform');
  const drums = pier.timber.filter(p => p.tone === CFG.drum.tone);
  const crates = pier.timber.filter(p => p.tone === CFG.crate.tone);
  const shed = pier.timber.filter(p => p.tone === CFG.home.shed.tone);
  assert.equal(drums.length, 2, 'two drums');
  assert.ok(crates.length >= 2, 'crates');
  for (const p of [...drums, ...crates, ...shed]) {
    assert.ok(onPlatform(centreXZ(p)), 'on the platform');
    assert.ok(p.y0 >= deckY - 1e-9, 'standing on its deck');
  }
  assert.ok(pier.lamp && onPlatform([pier.lamp.x, pier.lamp.z]), 'the lamp on the platform');
  assert.ok(pier.lamp.y > deckY + 2);
  assert.equal(pier.glass.length, 1, 'the lantern');
});

test('the home gangway is planked, railed and reaches from the pier\'s end onto the pontoon', () => {
  const G = CFG.home.gangway, gangway = HOME.gangway;
  const b = dockPartsBounds(gangway.timber);
  assert.ok(Math.abs(b.min[0]) < 1e-9 && Math.abs(b.max[0] - G.lengthM - G.landingM) < 1e-9, 'hinge at x 0, far end on the pontoon');
  assert.ok(b.max[2] <= G.widthM / 2 + 1e-9 && b.min[2] >= -G.widthM / 2 - 1e-9, 'as wide as the config says');
  assert.ok(Math.abs(b.max[1] - G.railM) < 1e-9, 'handrails');
  assert.ok(gangway.timber.filter(p => CFG.deck.tones.includes(p.tone)).length >= 15, 'planked');
});

test('a quarter turn of a layout keeps every box\'s size and turns +z into +x', () => {
  const layout = { timber: [{ kind: 'box', x0: 0, x1: 2, y0: 0, y1: 1, z0: 3, z1: 4, tone: 1, yaw: 0, roll: 0 }], roof: [], glass: [], lamp: { x: 1, y: 2, z: 3 } };
  const out = turnDockLayout(layout, 10, 20);
  assert.deepEqual([out.timber[0].x0, out.timber[0].x1, out.timber[0].z0, out.timber[0].z1], [13, 14, 18, 20]);
  assert.deepEqual(out.lamp, { x: 13, y: 2, z: 19 });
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

test('every deck has a skirt: from its top down, out to the fender posts, the fascia and the cap ends', () => {
  const reach = CFG.fascia.thicknessM + CFG.fender.sizeM;
  const headZ0 = SPEC.headZ - CFG.head.depthM / 2, headZ1 = SPEC.headZ + CFG.head.depthM / 2;
  assert.equal(dock.skirt.length, 2, 'the pier and the head');
  const [pier, head] = dock.skirt;
  assert.deepEqual([pier.z0, pier.z1, pier.y1], [SPEC.pierZ0, headZ0, DECK_Y]);
  assert.ok(Math.abs(pier.x1 - (CFG.deck.widthM / 2 + CFG.cap.overhangM)) < 1e-9 && pier.x0 === -pier.x1, 'out to the cap ends');
  assert.ok(Math.abs(head.z1 - (headZ1 + reach)) < 1e-9 && head.z0 === headZ0, 'out to the outside of the fender posts');
  assert.ok(Math.abs(head.x1 - (CFG.head.widthM / 2 + CFG.fascia.thicknessM)) < 1e-9 && head.x0 === -head.x1, 'and of the end fascias');
  assert.deepEqual([head.y0, head.y1], [CFG.skirt.bottomM, DECK_Y]);
  const fenders = dock.timber.filter(p => p.tone === CFG.fender.tone);
  assert.ok(fenders.length >= 5 && fenders.every(p => p.z1 <= head.z1 + 1e-9 && p.x0 >= head.x0 && p.x1 <= head.x1), 'no fender post stands out of it');
  // the floating pontoon's ends with its floats; the mission dock's pier and platform; a turned layout keeps them
  const pontoon = HOME.pontoon.skirt[0];
  assert.ok(Math.abs(pontoon.x1 - (CFG.home.innerXM + reach)) < 1e-9 && pontoon.y1 === CFG.home.deckM && pontoon.y0 > -1 && pontoon.y0 < 0);
  assert.equal(HOME.pier.skirt.length, 2, 'the home platform and pier');
  assert.equal(HOME.gangway.skirt.length, 0, 'the gangway hangs clear of the water');
  const mission = layoutMissionDock(CFG, DECK_Y).skirt;
  assert.equal(mission.length, 2);
  assert.ok(Math.abs(mission[0].z0 - (CFG.mission.z0 - reach)) < 1e-9, 'the berth end, out to its fender posts');
  const turned = turnDockLayout({ timber: [], roof: [], glass: [], skirt: [{ kind: 'box', x0: 0, x1: 2, y0: -3, y1: 1, z0: 3, z1: 4, tone: null, yaw: 0, roll: 0 }] }, 10, 20);
  assert.deepEqual([turned.skirt[0].x0, turned.skirt[0].x1, turned.skirt[0].z0, turned.skirt[0].z1], [13, 14, 18, 20]);
});

/* ---------- the variety of cabin docks: a jetty, an L-shaped pier, a stone quay, a pontoon ---------- */
// The beach of SPEC (waterline at z = 12, dock end at z = 26); the walk of each style as cabin-sites.js lays it in
// the record (dockWalk), from the end of the steps (pierZ0) to the middle of the head.
const HEAD_Z0 = SPEC.headZ - CFG.head.depthM / 2;
const STYLES = {
  jetty: { spec: {}, walk: [[0, 9], [0, HEAD_Z0], [0, SPEC.headZ]] },
  quay: { spec: {}, walk: [[0, 9], [0, HEAD_Z0], [0, SPEC.headZ]] },
  lpier: { spec: { jogZ: 13, offsetX: 3.9 }, walk: [[0, 9], [0, 13], [3.9, 13], [3.9, HEAD_Z0], [3.9, SPEC.headZ]] },
  pontoon: { spec: { rampTopZ: HEAD_Z0 - 4.2, deckY: 0.5, pierY: DECK_Y }, walk: [[0, 9], [0, HEAD_Z0 - 4.2], [0, HEAD_Z0], [0, SPEC.headZ]] },
};
const styled = style => layoutCabinDock({ ...SPEC, style, ...STYLES[style].spec, props: ['barrels', 'pots', 'net', 'rope', 'crates'], seed: 9 }, CFG);
/** Points every half metre along a walk [[x, z], ...]. */
function along(walk) {
  const points = [];
  for (let i = 1; i < walk.length; i++) {
    const [ax, az] = walk[i - 1], [bx, bz] = walk[i], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.5));
    for (let k = 0; k <= n; k++) points.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
  }
  return points;
}
const inside = (p, x, z) => x >= p.x0 - 1e-9 && x <= p.x1 + 1e-9 && z >= p.z0 - 1e-9 && z <= p.z1 + 1e-9;

test('every dock style ends in the same head: berth face, fittings, the lamp corner and the windsock corner', () => {
  const headZ1 = SPEC.headZ + CFG.head.depthM / 2, reach = CFG.fascia.thicknessM + CFG.fender.sizeM;
  for (const style of Object.keys(STYLES)) {
    const layout = styled(style), head = style === 'pontoon' ? layout.float : layout;
    const deckY = style === 'pontoon' ? 0.5 : DECK_Y;
    const headSkirt = head.skirt.find(s => Math.abs(s.z1 - (headZ1 + reach)) < 1e-9);
    assert.ok(headSkirt, `${style}: a skirt out to the fender posts`);
    assert.ok(Math.abs(headSkirt.x1 - (CFG.head.widthM / 2 + CFG.fascia.thicknessM)) < 1e-9 && headSkirt.y1 === deckY, `${style}: the head's width and height`);
    assert.deepEqual(head.windsock, dockWindsockSpot(CFG, SPEC.headZ, deckY), `${style}: the windsock corner`);
    if (style === 'pontoon') {
      // the floating head is one mesh: its lamp stands on the pier's landing, where the ramp leaves
      assert.equal(head.lamp, null);
      assert.equal(head.glass.length, 0);
      assert.ok(layout.lamp && layout.lamp.x < 0 && Math.abs(layout.lamp.z - STYLES.pontoon.spec.rampTopZ) < 0.5, 'the lamp on the landing');
    } else {
      assert.ok(head.lamp && head.lamp.x < -CFG.head.widthM / 2 + 1 && head.lamp.z < SPEC.headZ, `${style}: the lamp corner`);
    }
    const b = dockPartsBounds(layout.timber.concat(head === layout ? [] : head.timber));
    assert.ok(SPEC.headZ + BERTH_OFFSET_M - b.max[2] > FLOAT_OUTER_M + 0.5, `${style}: a floatplane at the berth floats clear of it`);
    for (const p of layout.timber.concat(layout.glass, head === layout ? [] : head.timber, head === layout ? [] : head.glass)) {
      assert.ok(top(p) < WING_Y_ON_WATER - 1, `${style}: a part ${top(p).toFixed(2)} m up`);
    }
  }
});

test('every dock style decks its whole walk, and what stands on it leaves the middle of the walk clear', () => {
  for (const style of Object.keys(STYLES)) {
    const layout = styled(style);
    const skirts = layout.skirt.concat(layout.float ? layout.float.skirt : []);
    for (const [x, z] of along(STYLES[style].walk)) {
      // the ramp hangs between the pier and the floating head: it has no skirt (it is not in the water)
      if (style === 'pontoon' && z > STYLES.pontoon.spec.rampTopZ + 0.01 && z < HEAD_Z0 - 0.01) continue;
      assert.ok(skirts.some(p => inside(p, x, z)), `${style}: the walk at ${x.toFixed(1)}, ${z.toFixed(1)} is decked`);
    }
    // nothing taller than a plank stands within 0.2 m of the walk's line on the pier (the head has its own fittings)
    const tall = layout.timber.filter(p => p.y1 > DECK_Y + 0.1 && p.y0 >= DECK_Y - 0.1);
    for (const [x, z] of along(STYLES[style].walk.slice(0, -1))) {
      if (z > HEAD_Z0 - 0.3) continue;
      const blocking = tall.filter(p => overlapsXZ(p, x - 0.2, x + 0.2, z - 0.05, z + 0.05));
      assert.deepEqual(blocking.map(p => p.tone), [], `${style}: the walk at ${x.toFixed(1)}, ${z.toFixed(1)} is clear`);
    }
    const props = layout.timber.filter(p => p.y0 >= DECK_Y - 1e-9 && dockPartsBounds([p]).max[2] < HEAD_Z0 && p.y1 > DECK_Y + 0.15);
    assert.ok(props.length > 0, `${style}: props stand on its pier`);
  }
});

test('the pontoon\'s ramp reaches from the pier to the floating head; the stone quay is solid stone to the sea bed', () => {
  const pontoon = styled('pontoon');
  const rampLength = dockPartsBounds(pontoon.ramp.timber).max[2];
  assert.ok(rampLength >= HEAD_Z0 - STYLES.pontoon.spec.rampTopZ, 'the ramp reaches the head');
  assert.ok(rampLength < HEAD_Z0 - STYLES.pontoon.spec.rampTopZ + 1, 'and rests on its edge');
  const float = dockPartsBounds(pontoon.float.timber);
  assert.ok(float.min[1] < 0 && float.min[1] > -1.2, 'the floats are in the water');
  const quay = styled('quay');
  const core = quay.timber.filter(p => p.kind === 'box' && p.y0 < -0.5 && p.x1 - p.x0 > 2);
  assert.ok(core.length >= 2, 'the causeway and the head have stone cores');
  assert.ok(quay.timber.filter(p => p.kind === 'box' && p.y0 > 0.5 && p.y1 <= DECK_Y + 1e-9).length > 20, 'dressed blocks and cap slabs');
});

test('the far dock follows the walk of every style', () => {
  const far = style => layoutFarDock({ style, shoreZ: 12, headZ: SPEC.headZ, deckY: style === 'pontoon' ? 0.5 : DECK_Y, pierY: DECK_Y, ...STYLES[style].spec }, CFG);
  for (const style of Object.keys(STYLES)) {
    const layout = far(style);
    assert.ok(layout.timber.length >= 2 && layout.timber.length <= 4, `${style}: a handful of slabs`);
    for (const [x, z] of along(STYLES[style].walk.slice(1))) {
      assert.ok(layout.timber.some(p => inside(p, x, z)), `${style}: a slab at ${x.toFixed(1)}, ${z.toFixed(1)}`);
    }
  }
});
