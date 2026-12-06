// The stranded party: a tent and a signal fire on the shore, or a skiff with a hand flare
// adrift; and the search on the nav map (home, the landmark the tip names and, once spotted,
// the party). THREE and canvas only.
import { RESCUE } from '../config.js';
import { drawDot, drawLabel, drawTriangle, drawWorldRing, projectOnMap } from '../shared/map-view.js';
import { createSmokeColumn } from './smoke-view.js';

const TENT_RADIUS_M = 2.2;
const TENT_HEIGHT_M = 2.4;
const TENT_SIDES = 4;
const TENT_OFFSET_M = 6;
const FLARE_SCALE = 0.55;
const HULL = Object.freeze({ lengthM: 4.6, widthM: 1.6, heightM: 0.7 });
const PERSON = Object.freeze({ radiusM: 0.3, heightM: 1.2 });
const COLORS = Object.freeze({ tent: 0xe8622c, hull: 0xd8d4c8, person: 0xf0b323 });
const MAP = Object.freeze({ home: '#6fe0ff', landmark: 'rgba(238,244,246,0.9)', party: '#ff6a1e', marginPx: 4 });

function linear(hex) {
  return new THREE.Color(hex).convertSRGBToLinear();
}

function solid(hex) {
  return new THREE.MeshStandardMaterial({ color: linear(hex), roughness: 0.8 });
}

function buildCamp(groundY) {
  const group = new THREE.Group();
  const tent = new THREE.Mesh(new THREE.ConeGeometry(TENT_RADIUS_M, TENT_HEIGHT_M, TENT_SIDES), solid(COLORS.tent));
  tent.position.set(TENT_OFFSET_M, groundY + TENT_HEIGHT_M / 2, 0);
  tent.castShadow = true;
  group.add(tent);
  return group;
}

function buildSkiff() {
  const group = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(HULL.widthM, HULL.heightM, HULL.lengthM), solid(COLORS.hull));
  hull.position.y = HULL.heightM / 2;
  const person = new THREE.Mesh(new THREE.CylinderGeometry(PERSON.radiusM, PERSON.radiusM, PERSON.heightM, 8), solid(COLORS.person));
  person.position.y = HULL.heightM + PERSON.heightM / 2;
  group.add(hull, person);
  return group;
}

/**
 * createPartyView(sim, target) -> { update(timeS, position, windX, windZ), dispose() (out of the scene) }
 * target: { kind: 'shore' | 'boat', x, y, z }; position: where it is now (a boat drifts).
 */
export function createPartyView(sim, target) {
  const world = sim.world;
  const shore = target.kind === 'shore';
  const root = new THREE.Group();
  const smoke = createSmokeColumn({ scale: shore ? 1 : FLARE_SCALE, glow: shore });
  root.add(smoke.object);
  if (shore) {
    smoke.object.position.y = target.y;
    root.add(buildCamp(target.y));
  } else {
    root.add(buildSkiff());
  }
  root.position.set(target.x, 0, target.z);
  world.track(root);

  function update(timeS, position, windX, windZ) {
    root.position.x = position.x;
    root.position.z = position.z;
    if (!shore) root.position.y = world.waveAt(position.x, position.z);
    smoke.update(timeS, windX, windZ);
  }

  /** Takes the party out of the scene (the task's end would too: it is tracked). */
  function dispose() {
    if (root.parent) root.parent.remove(root);
  }

  return { update, dispose };
}

/**
 * createSearchMap(sim, search) -> { reveal(), dispose() }
 * search: { home, landmark: { x, z, name } | null, pickup, position } (position: the party now).
 * The party is drawn only after reveal(): the map never gives the search away.
 */
export function createSearchMap(sim, search) {
  let revealed = false;
  const remove = sim.map.addLayer((g, view) => {
    const home = projectOnMap(view, search.home.x, search.home.z, MAP.marginPx);
    if (home) {
      drawDot(g, view, home, MAP.home);
      drawLabel(g, view, home, 'Home', MAP.home);
    }
    if (search.landmark) {
      const peak = projectOnMap(view, search.landmark.x, search.landmark.z, MAP.marginPx);
      if (peak) {
        drawTriangle(g, view, peak, MAP.landmark);
        drawLabel(g, view, peak, search.landmark.name, MAP.landmark);
      }
    }
    if (!revealed) return;
    const pickup = projectOnMap(view, search.pickup.x, search.pickup.z, MAP.marginPx);
    if (pickup) drawWorldRing(g, view, pickup, RESCUE.PICKUP_RADIUS_M, MAP.party);
    const party = projectOnMap(view, search.position.x, search.position.z, MAP.marginPx);
    if (party) drawDot(g, view, party, MAP.party);
  });
  return {
    reveal: () => {
      revealed = true;
    },
    dispose: remove,
  };
}
