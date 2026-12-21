// Where a ferry of each type moors off a dock (js/features/traffic/ferry-docks-model.js mooringSpot, with the type's
// numbers), against the docks as the core lays them out on real sites of the world (tests/unit/helpers/dock-sites.js:
// every site within 10 km of the origin, with each kind of dock, and the home dock): the whole aircraft (its
// footprint: floats, fuselage, wing, tail, propellers) lies on deep water, well clear of everything that stands at
// the dock, and of the player's aircraft of either type at the berth. The one dock of the route table's area with no
// mooring spot takes no Sea Eagle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOOTPRINTS, START, homeSolids, search, siteSolids, survey, terrainHeight } from '../helpers/dock-sites.js';
import { homeDockRecord, mooringSpot } from '../../../js/features/traffic/ferry-docks-model.js';
import { dockTakesType } from '../../../js/features/traffic/ferry-types-model.js';
import { typeConfig } from '../../../js/features/traffic/type-config.js';

const { defaultBerthPlaceConfig, berthPose, berthToWorld, footprintDepth, footprintStruck } = globalThis;
const BERTH = defaultBerthPlaceConfig();
const D2R = Math.PI / 180;
const TYPES = ['beaver', 'seaeagle'];
/** Moored, every part of the aircraft is at least this far from every solid of the dock (m). */
const SOLID_CLEAR_M = 15;
/** ... and from the player's aircraft at the berth, whatever its type (m, between the two outlines' circles). */
const PLAYER_CLEAR_M = 25;

/** How far from its centre an airframe reaches (m). */
function reachM(footprint) {
  let reach = 0;
  for (const p of footprint.probes) reach = Math.max(reach, Math.hypot(p.x, p.z) + p.r);
  for (const p of footprint.points.concat(footprint.tips)) reach = Math.max(reach, Math.hypot(p.x, p.z));
  return reach;
}

/** The highest sea bed under any part of an airframe put at pose (m; negative: under water). */
function shallowestM(footprint, pose) {
  const at = { x: 0, z: 0 };
  let highest = -Infinity;
  for (const p of footprint.probes.concat(footprint.points, footprint.tips)) {
    berthToWorld(pose, p.x, p.z, at);
    highest = Math.max(highest, terrainHeight(at.x, at.z));
  }
  return highest;
}

const SITES = survey(10);
const CASES = SITES.map(site => ({
  name: `${site.kind}${site.dock ? ' (' + site.dock + ')' : ''} ${site.id}`, dock: site, solids: siteSolids(site),
  berth: { x: site.berthX, z: site.berthZ, headingDeg: (site.approachHeadingDeg + 180) % 360, kind: 'head' },
}));
CASES.push({
  name: 'home', dock: homeDockRecord(START, typeConfig('beaver')), solids: homeSolids(),
  berth: { x: START.x, z: START.z, headingDeg: START.heading / D2R, kind: 'pontoon' },
});

test('the sites cover every kind of dock', () => {
  for (const style of ['jetty', 'lpier', 'quay', 'pontoon']) assert.ok(SITES.some(s => s.dock === style), style);
  for (const kind of ['cabin', 'village', 'lighthouse', 'logging', 'research', 'boat']) assert.ok(SITES.some(s => s.kind === kind), kind);
  assert.ok(reachM(FOOTPRINTS.seaeagle) > reachM(FOOTPRINTS.beaver) + 3, 'the Sea Eagle reaches farther');
});

for (const type of TYPES) {
  test(`a ${type} moors off every dock on deep water, clear of the dock and of the player's berth`, () => {
    const cfg = typeConfig(type);
    const footprint = FOOTPRINTS[type];
    for (const c of CASES) {
      const spot = mooringSpot(terrainHeight, c.dock, cfg);
      assert.equal(spot.atBerth, false, `${c.name}: a spot off the berth`);
      const pose = { x: spot.x, z: spot.z, headingDeg: spot.headingDeg };
      assert.equal(footprintDepth(footprint, pose, c.solids, c.solids.length, BERTH, SOLID_CLEAR_M), 0, `${c.name}: floats and fuselage clear`);
      assert.equal(footprintStruck(footprint, pose, c.solids, c.solids.length, BERTH, SOLID_CLEAR_M), false, `${c.name}: wing, tail and propellers clear`);
      assert.ok(shallowestM(footprint, pose) <= -cfg.FERRY.MOOR_DEPTH_M, `${c.name}: deep water under all of it`);
      for (const flown of TYPES) {
        const berthed = berthPose(c.berth, FOOTPRINTS[flown], BERTH);
        const gap = Math.hypot(berthed.x - spot.x, berthed.z - spot.z) - reachM(footprint) - reachM(FOOTPRINTS[flown]);
        assert.ok(gap >= PLAYER_CLEAR_M, `${c.name}: ${gap.toFixed(1)} m from the player's ${flown} at the berth`);
      }
    }
  });
}

test('the fishing boat with no water for a mooring spot takes the Beaver only', () => {
  const boat = search.findSite(22, -6, 1000);
  assert.ok(boat && boat.kind === 'boat');
  assert.equal(mooringSpot(terrainHeight, boat, typeConfig('seaeagle')).atBerth, true);
  assert.equal(dockTakesType(terrainHeight, boat, 'seaeagle'), false);
  assert.equal(dockTakesType(terrainHeight, boat, 'beaver'), true);
  for (const c of CASES) assert.equal(dockTakesType(terrainHeight, c.dock, 'seaeagle'), true, c.name);
});
