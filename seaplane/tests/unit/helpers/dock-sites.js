// Real sites of the world and their docks as the core lays them out, with the solids an aircraft meets there, for the
// unit tests that put an aircraft at a dock (tests/unit/berth-place-model.test.js, tests/unit/traffic/type-moorings
// .test.js): a straight jetty, an L-shaped pier, a stone quay, a floating pontoon with its ramp; a village, a
// lighthouse station, a logging camp and a research station with all that stands there; a fishing boat at anchor;
// the home dock.
import vm from 'node:vm';
import { loadTerrain } from './load-terrain.js';
import { loadClassicScripts } from './load-classic.js';

export const { terrainHeight, createCabinSiteSearch } = loadTerrain();
export const API = loadClassicScripts('js/api/airframes.js', 'js/core/dock-model.js', 'js/core/home-site.js', 'js/core/dock-collision-model.js',
  'js/core/structure-model.js', 'js/core/settlement-model.js', 'js/core/berth-place-model.js');
const {
  defaultDockConfig, defaultDockContactConfig, dockSolids, dockSolidToWorld, layoutCabinDock, layoutHomeDock, homeGroundAt, layoutSettlement,
} = globalThis;
export const START = vm.runInThisContext('START');
export const HOME_PLAN = vm.runInThisContext('HOME_PLAN');
export const DOCK = defaultDockConfig();
export const CONTACT = defaultDockContactConfig();
export const search = createCabinSiteSearch(terrainHeight);
export const RULE = search.rule;
export const FOOTPRINTS = { beaver: API.dockFootprint(API.AIRFRAMES.beaver), seaeagle: API.dockFootprint(API.AIRFRAMES.seaeagle) };

/** Every site within `radius` cells of the origin. */
export function survey(radius) {
  const sites = [];
  for (let cz = -radius; cz <= radius; cz++) {
    for (let cx = -radius; cx <= radius; cx++) {
      const site = search.findSite(cx, cz, 1000);
      if (site) sites.push(site);
    }
  }
  return sites;
}

/** A point of the world in a site's model space (as js/core/cabin-view.js: +z out along the dock). */
export function toModel(site, p) {
  const dirX = Math.cos(site.waterAngle), dirZ = Math.sin(site.waterAngle);
  const dx = p.x - site.x, dz = p.z - site.z;
  return { x: dx * dirZ - dz * dirX, y: p.y, z: dx * dirX + dz * dirZ };
}

/** The core's layout of a site's dock, with every prop a dock may have. */
export function siteDock(site) {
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
export function siteSolids(site) {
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
export function homeSolids() {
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
