// Where an aircraft is put at a dock (js/core/berth-place-model.js), for both airframes, against the docks as the
// core lays them out on real sites of the world (a straight jetty, an L-shaped pier, a stone quay, a floating pontoon
// with its ramp; a village, a lighthouse station, a logging camp and a research station with all that stands there; a
// fishing boat at anchor) and against the home dock: put at a berth it is clear of every solid, whatever the angle
// between its lane and the dock, also once it has settled onto its floats, and near enough for the board; a type put
// where a shorter one fits lies in the dock, and is moved clear, straight ahead; the watch on an aircraft just put
// somewhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { BERTH_RADIUS_M } from '../../js/features/career/config.js';
import { loadTerrain } from './helpers/load-terrain.js';
import { loadClassicScripts } from './helpers/load-classic.js';

const { terrainHeight, createCabinSiteSearch } = loadTerrain();
const API = loadClassicScripts('js/api/airframes.js', 'js/core/dock-model.js', 'js/core/home-site.js', 'js/core/dock-collision-model.js',
  'js/core/structure-model.js', 'js/core/settlement-model.js', 'js/core/berth-place-model.js');
const {
  defaultDockConfig, defaultDockContactConfig, dockSolids, dockSolidToWorld, layoutCabinDock, layoutHomeDock, homeGroundAt, layoutSettlement,
  defaultBerthPlaceConfig, berthAheadM, berthLowSpots, berthPose, berthToWorld, footprintDepth, footprintStruck, footprintInDock,
  footprintClear, clearPose, createPlacementWatch, armPlacementWatch, stepPlacementWatch,
} = globalThis;
const START = vm.runInThisContext('START');
const HOME_PLAN = vm.runInThisContext('HOME_PLAN');
const DOCK = defaultDockConfig();
const CONTACT = defaultDockContactConfig();
const CFG = defaultBerthPlaceConfig();
const search = createCabinSiteSearch(terrainHeight);
const RULE = search.rule;
const FOOTPRINTS = { beaver: API.dockFootprint(API.AIRFRAMES.beaver), seaeagle: API.dockFootprint(API.AIRFRAMES.seaeagle) };
const D2R = Math.PI / 180;
/** What the career put every type ahead of the berth point by, before the types differed (PLAN 63). */
const OLD_PARK_AHEAD_M = 0.8;

/* ---------- real sites, and their docks as the core lays them out ---------- */

function survey(radius) {
  const sites = [];
  for (let cz = -radius; cz <= radius; cz++) {
    for (let cx = -radius; cx <= radius; cx++) {
      const site = search.findSite(cx, cz, 1000);
      if (site) sites.push(site);
    }
  }
  return sites;
}
const SITES = survey(10);
const laneOffDeg = site => (((site.approachHeadingDeg + 180 - site.dockHeadingDeg) % 360) + 540) % 360 - 180;
const KINDS = ['village', 'lighthouse', 'logging', 'research', 'boat'];
/**
 * Three cabins with each kind of dock (the ones whose lane is turned furthest from the dock first), and two sites of
 * every other kind: a village, a lighthouse, a logging camp, a research station, a fishing boat at anchor.
 */
const CASES = [];
for (const style of ['jetty', 'lpier', 'quay', 'pontoon']) {
  const of = SITES.filter(s => s.dock === style && s.kind === 'cabin').sort((a, b) => Math.abs(laneOffDeg(b)) - Math.abs(laneOffDeg(a)));
  for (const site of of.slice(0, 3)) CASES.push({ name: `${style} ${site.id}`, site });
}
for (const kind of KINDS) {
  for (const site of SITES.filter(s => s.kind === kind).slice(0, 2)) CASES.push({ name: `${kind}${site.dock ? ` (${site.dock})` : ''} ${site.id}`, site });
}

/** A point of the world in a site's model space (as js/core/cabin-view.js: +z out along the dock). */
function toModel(site, p) {
  const dirX = Math.cos(site.waterAngle), dirZ = Math.sin(site.waterAngle);
  const dx = p.x - site.x, dz = p.z - site.z;
  return { x: dx * dirZ - dz * dirX, y: p.y, z: dx * dirX + dz * dirZ };
}

/** The core's layout of a site's dock, with every prop a dock may have. */
function siteDock(site) {
  const walk = site.dockWalk.map(p => toModel(site, p));
  const headZ = Math.hypot(site.dockX - site.x, site.dockZ - site.z);
  const headZ0 = headZ - DOCK.head.depthM / 2;
  const pierAt = walk.findIndex((p, i) => i >= 2 && p.y === RULE.dockDeckM);
  const corner = walk.findIndex(p => Math.abs(p.x) > 0.5);
  const dirX = Math.cos(site.waterAngle), dirZ = Math.sin(site.waterAngle);
  const ground = (x, z) => terrainHeight(site.x + x * dirZ + z * dirX, site.z - x * dirX + z * dirZ);
  const spec = {
    style: site.dock, pierZ0: walk[Math.max(1, pierAt)].z, pierY: RULE.dockDeckM, headZ, deckY: site.deckY, ground, seed: 11,
    jogZ: corner > 0 ? walk[corner - 1].z : null, offsetX: corner > 0 ? walk[corner].x : null,
    rampTopZ: site.dock === 'pontoon' ? headZ0 - RULE.rampM : null, props: ['barrels', 'pots', 'rope', 'net', 'crates'],
  };
  return { layout: layoutCabinDock(spec, DOCK), spec };
}

/**
 * The solids of a site in the world: its dock, a pontoon's floating head and its ramp (lying flat), and all that
 * stands at the site besides (js/core/cabin-view.js finishSettlement: houses, boathouses and moored boats, a tower,
 * a camp's gear). A fishing boat at anchor has no dock: the boat itself and its buoy.
 */
function siteSolids(site) {
  const yaw = Math.PI / 2 - site.waterAngle;
  const place = (s, dy, dz) => {
    const moved = Object.assign({}, s);
    if (moved.kind === 'post') { moved.z += dz; moved.y0 += dy; moved.y1 += dy; } else { moved.cz += dz; moved.cy += dy; }
    return dockSolidToWorld(moved, site.x, 0, site.z, yaw, {});
  };
  const solids = [];
  if (site.dock) {
    const { layout, spec } = siteDock(site);
    solids.push(...dockSolids(layout, CONTACT).map(s => place(s, 0, 0)));
    if (layout.float) solids.push(...dockSolids(layout.float, CONTACT).map(s => place(s, 0, 0)));
    if (layout.ramp) solids.push(...dockSolids(layout.ramp, CONTACT).map(s => place(s, spec.pierY, spec.rampTopZ)));
  }
  const dirX = Math.cos(site.waterAngle), dirZ = Math.sin(site.waterAngle);
  const ground = (x, z) => terrainHeight(site.x + x * dirZ + z * dirX, site.z - x * dirX + z * dirZ);
  const headZ0 = Math.hypot(site.dockX - site.x, site.dockZ - site.z) - DOCK.head.depthM / 2;
  const seed = ((site.cx * 73856093) ^ (site.cz * 19349663)) & 0xffff; // cabin-view.js cabinSeed
  const settlement = layoutSettlement(site, RULE, { ground, headZ0, seed, detail: true });
  for (const solid of settlement.solids) solids.push(...dockSolids({ timber: [solid] }, CONTACT).map(s => place(s, 0, 0)));
  return solids;
}

/** The home dock's solids in the world: the pier with its platform and shed, the pontoon, the gangway (lying flat). */
function homeSolids() {
  const layout = layoutHomeDock(DOCK, HOME_PLAN, homeGroundAt(START));
  const put = (s, dx, dy, dz) => {
    const moved = Object.assign({}, s);
    if (moved.kind === 'post') { moved.x += dx; moved.z += dz; moved.y0 += dy; moved.y1 += dy; } else { moved.cx += dx; moved.cz += dz; moved.cy += dy; }
    return dockSolidToWorld(moved, START.x, 0, START.z, -START.heading, {});
  };
  return dockSolids(layout.pier, CONTACT).map(s => put(s, 0, 0, 0))
    .concat(dockSolids(layout.pontoon, CONTACT).map(s => put(s, 0, 0, 0)))
    .concat(dockSolids(layout.gangway, CONTACT).map(s => put(s, HOME_PLAN.pierX1, DOCK.home.pier.deckM, HOME_PLAN.lineZ)));
}

const headBerth = (site, headingDeg) => ({ x: site.berthX, z: site.berthZ, headingDeg, kind: 'head' });
const HOME_BERTH = { x: START.x, z: START.z, headingDeg: START.heading / D2R, kind: 'pontoon' };
const ahead = (pose, m) => ({ x: pose.x + Math.sin(pose.headingDeg * D2R) * m, z: pose.z - Math.cos(pose.headingDeg * D2R) * m, headingDeg: pose.headingDeg });

/* ---------- the footprint ---------- */

test('the footprint is what the physics meets a dock with: the float slices and the fuselage, the float tips, the wing and the fin', () => {
  for (const id of ['beaver', 'seaeagle']) {
    const frame = API.AIRFRAMES[id], fp = FOOTPRINTS[id];
    assert.equal(fp.probes.length, API.floatSlices(frame).length + frame.bodyProbes.length, id);
    assert.equal(fp.points.length, API.wingStrikePoints(frame).length + frame.strikePts.length, id);
    assert.equal(fp.tips.length, 4, 'a bow and a stern a float');
    assert.equal(fp.floatOuterM, frame.floatOuterM);
    // the physics' body axes: the model's point plus the model's origin
    const first = API.floatSlices(frame)[0];
    assert.deepEqual([fp.probes[0].x, fp.probes[0].y, fp.probes[0].z], [first.x + frame.modelOrigin[0], first.y + frame.modelOrigin[1], first.z + frame.modelOrigin[2]]);
    const stern = Math.max(...fp.tips.map(t => t.z));
    assert.ok(Math.abs(stern - (frame.floatShape[frame.floatShape.length - 1][0] + frame.modelOrigin[2])) < 1e-9, 'the tips are the ends of the floats as drawn');
  }
  const sternOf = fp => Math.max(...fp.tips.map(t => t.z));
  assert.ok(Math.abs(sternOf(FOOTPRINTS.beaver) - 4.85) < 1e-9, 'the Beaver: float sterns 4.85 m behind its middle');
  assert.ok(sternOf(FOOTPRINTS.seaeagle) > sternOf(FOOTPRINTS.beaver) + 1.5, 'the Sea Eagle: more than 1.5 m further');
});

/* ---------- where a type lies at a berth ---------- */

test('off a dock head: nose out, the longer type further out, every low part clear of the fender line at every lane angle', () => {
  const beaver = berthAheadM(FOOTPRINTS.beaver, CFG), eagle = berthAheadM(FOOTPRINTS.seaeagle, CFG);
  assert.ok(beaver > 2.5 && beaver < 3.2, `the Beaver ${beaver} m ahead of the berth point`);
  assert.ok(eagle > beaver + 1 && eagle < 5, `the Sea Eagle ${eagle} m ahead`);
  for (const id of ['beaver', 'seaeagle']) {
    const fp = FOOTPRINTS[id];
    let nearest = Infinity;
    for (let deg = -CFG.laneMaxDeg; deg <= CFG.laneMaxDeg; deg += 5) {
      // the dock runs out along north (-z): its fender line is faceBehindM south of the berth point at the origin
      const pose = berthPose({ x: 0, z: 0, headingDeg: deg, kind: 'head' }, fp, CFG);
      assert.equal(pose.headingDeg, deg, 'nose along the lane');
      assert.ok(Math.abs(Math.hypot(pose.x, pose.z) - berthAheadM(fp, CFG)) < 1e-9, 'straight ahead of the berth point');
      for (const spot of berthLowSpots(fp, CFG)) {
        const at = berthToWorld(pose, spot.x, spot.z, {});
        nearest = Math.min(nearest, CFG.faceBehindM - at.z - spot.r);
      }
    }
    assert.ok(nearest >= CFG.sternClearM - 1e-9 && nearest < CFG.sternClearM + 0.02, `${id}: nearest to the fender line ${nearest} m`);
  }
});

test('at the home pontoon: the Beaver where every flight starts, the Sea Eagle beside it, further right by its wider floats', () => {
  const beaver = berthPose(HOME_BERTH, FOOTPRINTS.beaver, CFG);
  assert.deepEqual(beaver, { x: START.x, z: START.z, headingDeg: START.heading / D2R });
  const eagle = berthPose(HOME_BERTH, FOOTPRINTS.seaeagle, CFG);
  const wider = API.AIRFRAMES.seaeagle.floatOuterM - API.AIRFRAMES.beaver.floatOuterM;
  assert.ok(wider > 0.7 && wider < 0.9);
  assert.ok(Math.abs((eagle.x - START.x) * Math.cos(START.heading) + (eagle.z - START.z) * Math.sin(START.heading) - wider) < 1e-9, 'to its right');
  assert.ok(Math.abs((eagle.x - START.x) * Math.sin(START.heading) - (eagle.z - START.z) * Math.cos(START.heading)) < 1e-9, 'not ahead');
});

/* ---------- against the docks as they are built ---------- */

test('there are real sites of every kind of dock, some with the lane well off the dock line', () => {
  for (const style of ['jetty', 'lpier', 'quay', 'pontoon']) assert.ok(CASES.some(c => c.site.dock === style), style);
  for (const kind of KINDS) assert.ok(CASES.some(c => c.site.kind === kind), kind);
  assert.ok(CASES.some(c => Math.abs(laneOffDeg(c.site)) >= 30), 'a lane 30 degrees or more off the dock');
  assert.ok(SITES.every(s => Math.abs(laneOffDeg(s)) <= CFG.laneMaxDeg + 1e-6), 'no lane further off than laneMaxDeg');
});

for (const { name, site } of CASES) {
  test(`${name}: both types put at the berth are clear of the dock, near enough for the board`, () => {
    const solids = siteSolids(site);
    assert.ok(solids.length > 3, 'the dock is there');
    const own = site.approachHeadingDeg + 180;
    const headings = [own];
    // (a boat's wheelhouse and mast stand taller than a wing: boats are asked with their own lanes, all of them, below)
    for (let off = -CFG.laneMaxDeg; off <= CFG.laneMaxDeg && site.kind !== 'boat'; off += 10) headings.push(site.dockHeadingDeg + off);
    for (const id of ['beaver', 'seaeagle']) {
      const fp = FOOTPRINTS[id];
      for (const headingDeg of headings) {
        const pose = berthPose(headBerth(site, headingDeg), fp, CFG);
        const what = `${id}, nose ${Math.round(headingDeg - site.dockHeadingDeg)} degrees off the dock`;
        assert.equal(footprintDepth(fp, pose, solids, solids.length, CFG, 0), 0, `${what}: in the dock`);
        assert.equal(footprintStruck(fp, pose, solids, solids.length, CFG, 0), false, `${what}: a wing or the tail in something`);
        assert.equal(footprintClear(fp, pose, solids, solids.length, CFG), true, `${what}: nearer than ${CFG.clearM} m to something`);
        assert.ok(Math.hypot(pose.x - site.berthX, pose.z - site.berthZ) < BERTH_RADIUS_M / 4, `${what}: at the berth (BOARD)`);
        // and it stays clear as it taxies straight off
        for (const m of [1, 2, 4, 8, 16]) assert.equal(footprintDepth(fp, ahead(pose, m), solids, solids.length, CFG, 0), 0, `${what}: ${m} m on`);
      }
    }
  });
}

test('every fishing boat at anchor within 16 chunks of home: both types at its berth are clear of the hull, the wheelhouse, the mast and the buoy', () => {
  const boats = survey(16).filter(s => s.kind === 'boat');
  assert.ok(boats.length >= 5, `${boats.length} boats`);
  assert.ok(boats.some(s => Math.abs(laneOffDeg(s)) >= 30), 'one with its lane well off the line across the hull');
  for (const site of boats) {
    const solids = siteSolids(site);
    for (const id of ['beaver', 'seaeagle']) {
      const fp = FOOTPRINTS[id], pose = berthPose(headBerth(site, site.approachHeadingDeg + 180), fp, CFG);
      assert.equal(footprintClear(fp, pose, solids, solids.length, CFG), true, `${id} at the boat ${site.id}`);
    }
  }
});

test('a Beaver put as near a boat as it was put near a dock: its tail, over the hull\'s side at first, is in it once the aircraft has settled', () => {
  const site = SITES.find(s => s.kind === 'boat' && Math.abs(laneOffDeg(s)) < 1);
  const solids = siteSolids(site), fp = FOOTPRINTS.beaver;
  const old = ahead({ x: site.berthX, z: site.berthZ, headingDeg: site.approachHeadingDeg + 180 }, OLD_PARK_AHEAD_M);
  const asPut = Object.assign({}, CFG, { settleM: 0 });
  assert.equal(footprintDepth(fp, old, solids, solids.length, asPut, 0), 0, 'clear where it is put, 2.3 m up');
  const depth = footprintDepth(fp, old, solids, solids.length, CFG, 0);
  assert.ok(depth > 1, `settled: ${depth} m in the hull`);
  assert.equal(footprintInDock(fp, old, solids, solids.length, CFG), true);
  const clear = clearPose(fp, old, { solids, count: solids.length, afloat: null }, CFG);
  assert.ok(clear && clear.movedM > 1.5 && clear.movedM < 3, `moved ${clear && clear.movedM} m ahead`);
});

test('a lane that swings the Sea Eagle\'s tail into a boat\'s wheelhouse: the aircraft counts as in it, and the way out is straight ahead', () => {
  const fp = FOOTPRINTS.seaeagle;
  let found = null;
  for (const site of SITES.filter(s => s.kind === 'boat')) {
    const solids = siteSolids(site);
    for (const off of [-60, 60]) {
      const pose = berthPose(headBerth(site, site.dockHeadingDeg + off), fp, CFG);
      if (footprintStruck(fp, pose, solids, solids.length, CFG, 0)) found = found || { pose, solids };
    }
  }
  assert.ok(found, 'such a lane');
  const { pose, solids } = found;
  assert.equal(footprintDepth(fp, pose, solids, solids.length, CFG, 0), 0, 'no part of it in the hull');
  assert.equal(footprintInDock(fp, pose, solids, solids.length, CFG), true);
  const clear = clearPose(fp, pose, { solids, count: solids.length, afloat: null }, CFG);
  assert.ok(clear && clear.movedM < 10, `moved ${clear && clear.movedM} m`);
  assert.equal(footprintClear(fp, clear, solids, solids.length, CFG), true);
  const h = pose.headingDeg * D2R;
  assert.ok(Math.abs((clear.x - pose.x) * Math.sin(h) - (clear.z - pose.z) * Math.cos(h) - clear.movedM) < 1e-9, 'straight ahead');
});

test('the owner\'s bug: a Sea Eagle put where the Beaver fits has its float sterns in the dock head; it is moved clear straight ahead', () => {
  const site = SITES.find(s => s.dock === 'jetty' && s.kind === 'cabin' && Math.abs(laneOffDeg(s)) < 1);
  const solids = siteSolids(site), world = { solids, count: solids.length, afloat: null };
  const nose = site.approachHeadingDeg + 180;
  const old = ahead({ x: site.berthX, z: site.berthZ, headingDeg: nose }, OLD_PARK_AHEAD_M);
  assert.equal(footprintInDock(FOOTPRINTS.beaver, old, solids, solids.length, CFG), false, 'the Beaver was clear there');
  const depth = footprintDepth(FOOTPRINTS.seaeagle, old, solids, solids.length, CFG, 0);
  assert.ok(depth > 1, `the Sea Eagle ${depth} m in the dock`);
  assert.equal(footprintInDock(FOOTPRINTS.seaeagle, old, solids, solids.length, CFG), true);
  // as it lay wedged after the dock threw it about: 1 m ahead of the berth point, 1.2 m to the right
  const h = nose * D2R;
  const wedged = { x: site.berthX + Math.sin(h) * 1 + Math.cos(h) * 1.2, z: site.berthZ - Math.cos(h) * 1 + Math.sin(h) * 1.2, headingDeg: nose };
  assert.equal(footprintInDock(FOOTPRINTS.seaeagle, wedged, solids, solids.length, CFG), true);
  for (const pose of [old, wedged]) {
    const clear = clearPose(FOOTPRINTS.seaeagle, pose, world, CFG);
    assert.ok(clear, 'a way out');
    assert.equal(clear.headingDeg, pose.headingDeg, 'the nose as it was');
    const moved = { x: clear.x - pose.x, z: clear.z - pose.z };
    assert.ok(Math.abs(moved.x * Math.sin(h) - moved.z * Math.cos(h) - clear.movedM) < 1e-9, 'straight ahead');
    assert.ok(clear.movedM > 1 && clear.movedM < 3, `${clear.movedM} m`);
    assert.equal(footprintClear(FOOTPRINTS.seaeagle, clear, solids, solids.length, CFG), true);
    assert.ok(Math.hypot(clear.x - site.berthX, clear.z - site.berthZ) < BERTH_RADIUS_M / 4, 'still at the berth (BOARD)');
  }
  // an aircraft that only lies against the fenders is left where it is
  // (straight off the dock its stern tips lie `gap` off the fender line: put 0.3 m further back than that)
  const gap = CFG.faceBehindM + berthAheadM(FOOTPRINTS.seaeagle, CFG) - Math.max(...FOOTPRINTS.seaeagle.tips.map(t => t.z));
  assert.ok(gap >= CFG.sternClearM && gap < 2.6, `the float sterns ${gap} m off the fenders`);
  const against = ahead(berthPose(headBerth(site, nose), FOOTPRINTS.seaeagle, CFG), -(gap + 0.3));
  const lying = footprintDepth(FOOTPRINTS.seaeagle, against, solids, solids.length, CFG, 0);
  assert.ok(lying > 0 && lying < CFG.stuckDepthM, `against the fenders: ${lying} m`);
  assert.equal(footprintInDock(FOOTPRINTS.seaeagle, against, solids, solids.length, CFG), false);
});

test('the home dock: both types at their berth are clear of the pontoon, the pier and the shed; a Sea Eagle at the Beaver\'s place is moved to its right', () => {
  const solids = homeSolids(), world = { solids, count: solids.length, afloat: null };
  for (const id of ['beaver', 'seaeagle']) {
    const pose = berthPose(HOME_BERTH, FOOTPRINTS[id], CFG);
    assert.equal(footprintDepth(FOOTPRINTS[id], pose, solids, solids.length, CFG, 0), 0, id);
    assert.equal(footprintStruck(FOOTPRINTS[id], pose, solids, solids.length, CFG, 0), false, id);
    assert.equal(footprintClear(FOOTPRINTS[id], pose, solids, solids.length, CFG), true, id);
  }
  const start = { x: START.x, z: START.z, headingDeg: START.heading / D2R };
  assert.equal(footprintInDock(FOOTPRINTS.seaeagle, start, solids, solids.length, CFG), true, 'its left float in the pontoon');
  const clear = clearPose(FOOTPRINTS.seaeagle, start, world, CFG);
  const right = (clear.x - START.x) * Math.cos(START.heading) + (clear.z - START.z) * Math.sin(START.heading);
  assert.ok(right > 0.6 && right < 1.6 && clear.movedM < 1.6, `to its right by ${right} m, not past the pontoon's end`);
  assert.equal(footprintClear(FOOTPRINTS.seaeagle, clear, solids, solids.length, CFG), true);
});

test('the way out: only where the aircraft may float; another way when straight ahead is closed; none when there is none', () => {
  // a wall 1 m thick across the aircraft's middle, 30 m long: ahead and astern are the ways out
  const wall = [dockSolidToWorld({ kind: 'box', cx: 0, cy: 0.5, cz: 0, hx: 15, hy: 1.5, hz: 0.5, yaw: 0, roll: 0 }, 0, 0, 0, 0, {})];
  const fp = FOOTPRINTS.beaver, pose = { x: 0, z: 0, headingDeg: 0 };
  assert.equal(footprintInDock(fp, pose, wall, 1, CFG), true);
  const free = clearPose(fp, pose, { solids: wall, count: 1, afloat: null }, CFG);
  assert.ok(free.x === 0 && free.z < -4 && free.z > -6.5, `straight ahead: ${free.z}`);
  const astern = clearPose(fp, pose, { solids: wall, count: 1, afloat: at => at.z > 0 }, CFG);
  assert.ok(Math.abs(astern.x) < 1e-9 && astern.z > 3 && astern.z < 6.5, `land ahead: astern, ${astern.z}`);
  assert.equal(footprintClear(fp, astern, wall, 1, CFG), true);
  assert.equal(clearPose(fp, pose, { solids: wall, count: 1, afloat: () => false }, CFG), null);
  // nothing near: nothing to get out of
  assert.equal(footprintInDock(fp, { x: 0, z: -40, headingDeg: 0 }, wall, 1, CFG), false);
});

test('a wing inside something that stands on a dock counts as in the dock', () => {
  // a shed 5.5 m high under the Sea Eagle's left wingtip: no probe of the floats or the fuselage reaches it
  const shed = [dockSolidToWorld({ kind: 'box', cx: -9, cy: 3, cz: 0.5, hx: 0.7, hy: 2.5, hz: 1, yaw: 0, roll: 0 }, 0, 0, 0, 0, {})];
  const fp = FOOTPRINTS.seaeagle, pose = { x: 0, z: 0, headingDeg: 0 };
  assert.equal(footprintDepth(fp, pose, shed, 1, CFG, 0), 0);
  assert.equal(footprintStruck(fp, pose, shed, 1, CFG, 0), true);
  assert.equal(footprintInDock(fp, pose, shed, 1, CFG), true);
  assert.equal(footprintStruck(FOOTPRINTS.beaver, pose, shed, 1, CFG, 0), false, 'the Beaver\'s wing ends short of it');
});

/* ---------- the watch ---------- */

test('the watch: from the moment the aircraft is put somewhere until the pilot moves it, it leaves, or half a minute has gone', () => {
  const watch = createPlacementWatch();
  const facts = { x: 10, z: 20, onWater: true, crashed: false, throttle: 0 };
  assert.equal(stepPlacementWatch(watch, facts, CFG), false, 'not put anywhere yet');
  const put = () => armPlacementWatch(watch, 10, 20);
  put();
  for (let i = 0; i < 200; i++) assert.equal(stepPlacementWatch(watch, facts, CFG), true);
  assert.equal(stepPlacementWatch(watch, Object.assign({}, facts, { x: 10 + CFG.watchM / 2 }), CFG), true, 'drifting a little');
  assert.equal(stepPlacementWatch(watch, Object.assign({}, facts, { throttle: 0.3 }), CFG), false, 'the pilot opens the throttle');
  assert.equal(stepPlacementWatch(watch, facts, CFG), false, 'over until it is put somewhere again');
  for (const change of [{ x: 10 + CFG.watchM + 0.1 }, { onWater: false }, { crashed: true }]) {
    put();
    assert.equal(stepPlacementWatch(watch, facts, CFG), true);
    assert.equal(stepPlacementWatch(watch, Object.assign({}, facts, change), CFG), false, JSON.stringify(change));
  }
  put();
  let steps = 0;
  while (stepPlacementWatch(watch, facts, CFG)) steps++;
  assert.equal(steps, CFG.watchSteps);
});
