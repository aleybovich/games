// Ferries as drawn: a double-ended car ferry of the fjords, dark hull with a white band, an open
// car deck between two white side casings, a saloon across the middle with a bridge on top, a
// funnel and orange lifeboats, and navigation lights. The model is symmetric fore and aft
// (it never turns round); the side lights swap red and green with the direction of travel.
import { BOB_RADIUS_M, FERRY } from './config.js';
import { addBlock, addBox, addHull, addPrism, buildGeometry, createKit, createPaintMaterial, linearColor } from './geometry-kit.js';
import { addNavLight } from './lights-view.js';
import { createRider, rideSwell } from './ride-view.js';

const THREE = globalThis.THREE;

const PAINT = {
  band: 0xe9e6dc,
  hull: 0x27344a,
  antifouling: 0x6b2a22,
  carDeck: 0x55595b,
  white: 0xe4e2da,
  glass: 0x1f2a30,
  roof: 0x8f9594,
  funnel: 0xe4e2da,
  funnelTop: 0x26292b,
  funnelBand: 0xa8322a,
  lifeboat: 0xd9772c,
  ramp: 0x4a4f52,
  mast: 0x3e3b38,
};

/** Heights (above the water) and sizes, metres; half lengths are along the hull from the middle. */
const LOOK = {
  deckY: 2.6,
  casingTopY: 7.4,
  casingWidthM: 1.5,
  casingHalfLengthM: 15,
  casingWindowY: [5.6, 6.2],
  casingWindowInsetM: 2,
  saloonTopY: 9.4,
  saloonHalfLengthM: 9.5,
  saloonWindowY: [8.0, 8.8],
  roofThicknessM: 0.2,
  bridgeHalfWidthM: 3.3,
  bridgeHalfLengthM: 2.4,
  bridgeWindowY: [10.15, 10.75],
  windowProudM: 0.04,
  rampHalfWidthM: 3,
  rampLengthM: 2.2,
  rampThicknessM: 0.4,
  funnelX: 4.2,
  funnelZ: 6,
  funnelRadiusM: 0.9,
  funnelBandM: 0.5,
  funnelTopM: 0.4,
  lifeboatLengthM: 4,
  lifeboatWidthM: 1.3,
  lifeboatHeightM: 0.9,
  lifeboatZ: 6,
  mastHalfM: 0.08,
  mastTopY: 14,
  sideLightY: 10.5,
  endLightY: 4.4,
};
const FUNNEL_SIDES = 10;

/** Hull stations from one end to the other: band top, band bottom, boot top, keel. */
function hullStations() {
  const L = FERRY.halfLengthM;
  const B = FERRY.halfBeamM;
  const ends = { halfBeams: [B * 0.58, B * 0.56, B * 0.45, 0], heights: [LOOK.deckY + 0.2, 2.0, 0.4, -1.6] };
  const shoulders = { halfBeams: [B * 0.9, B * 0.88, B * 0.82, 0], heights: [LOOK.deckY, 1.9, 0.3, -2.4] };
  const body = { halfBeams: [B, B, B * 0.94, 0], heights: [LOOK.deckY, 1.9, 0.3, -2.6] };
  return [
    { z: -L, ...ends },
    { z: -L * 0.86, ...shoulders },
    { z: -L * 0.6, ...body },
    { z: L * 0.6, ...body },
    { z: L * 0.86, ...shoulders },
    { z: L, ...ends },
  ];
}

function colors() {
  const c = {};
  for (const name of Object.keys(PAINT)) c[name] = linearColor(PAINT[name]);
  return c;
}

function addCasings(kit, c) {
  const B = FERRY.halfBeamM;
  const outer = B - 0.15;
  const inner = outer - LOOK.casingWidthM;
  const half = LOOK.casingHalfLengthM;
  addBox(kit, c.white, inner, outer, LOOK.deckY, LOOK.casingTopY, -half, half);
  addBox(kit, c.white, -outer, -inner, LOOK.deckY, LOOK.casingTopY, -half, half);
  const proud = LOOK.windowProudM;
  const windowHalf = half - LOOK.casingWindowInsetM;
  addBox(kit, c.glass, outer - proud, outer + proud, LOOK.casingWindowY[0], LOOK.casingWindowY[1], -windowHalf, windowHalf);
  addBox(kit, c.glass, -outer - proud, -outer + proud, LOOK.casingWindowY[0], LOOK.casingWindowY[1], -windowHalf, windowHalf);
}

function addSaloon(kit, c) {
  const B = FERRY.halfBeamM - 0.15;
  const half = LOOK.saloonHalfLengthM;
  const proud = LOOK.windowProudM;
  addBox(kit, c.white, -B, B, LOOK.casingTopY, LOOK.saloonTopY, -half, half);
  addBox(kit, c.glass, -B - proud, B + proud, LOOK.saloonWindowY[0], LOOK.saloonWindowY[1], -half + 1, half - 1);
  addBox(kit, c.glass, -B + 1, B - 1, LOOK.saloonWindowY[0], LOOK.saloonWindowY[1], -half - proud, half + proud);
  const roofTop = LOOK.saloonTopY + LOOK.roofThicknessM;
  addBox(kit, c.roof, -B, B, LOOK.saloonTopY, roofTop, -half, half);
}

function addBridge(kit, c) {
  const w = LOOK.bridgeHalfWidthM;
  const half = LOOK.bridgeHalfLengthM;
  const bottom = LOOK.saloonTopY + LOOK.roofThicknessM;
  const proud = LOOK.windowProudM;
  addBox(kit, c.white, -w, w, bottom, FERRY.topM - LOOK.roofThicknessM, -half, half);
  addBox(kit, c.glass, -w - proud, w + proud, LOOK.bridgeWindowY[0], LOOK.bridgeWindowY[1], -half - proud, half + proud);
  addBox(kit, c.roof, -w - 0.2, w + 0.2, FERRY.topM - LOOK.roofThicknessM, FERRY.topM, -half - 0.2, half + 0.2);
  addBox(kit, c.mast, -LOOK.mastHalfM, LOOK.mastHalfM, FERRY.topM, LOOK.mastTopY, -LOOK.mastHalfM, LOOK.mastHalfM);
}

function addFunnel(kit, c) {
  const x = LOOK.funnelX;
  const z = LOOK.funnelZ;
  const r = LOOK.funnelRadiusM;
  const top = FERRY.topM - 0.2;
  const bandBottom = top - LOOK.funnelTopM - LOOK.funnelBandM;
  addPrism(kit, c.funnel, x, z, r, LOOK.casingTopY, bandBottom, FUNNEL_SIDES);
  addPrism(kit, c.funnelBand, x, z, r, bandBottom, top - LOOK.funnelTopM, FUNNEL_SIDES);
  addPrism(kit, c.funnelTop, x, z, r, top - LOOK.funnelTopM, top, FUNNEL_SIDES);
}

function addLifeboats(kit, c) {
  const x = FERRY.halfBeamM - LOOK.lifeboatWidthM / 2 - 0.3;
  const bottom = LOOK.saloonTopY + LOOK.roofThicknessM;
  for (const side of [-1, 1]) {
    addBlock(kit, c.lifeboat, -side * x, side * LOOK.lifeboatZ, LOOK.lifeboatWidthM, LOOK.lifeboatLengthM, bottom, bottom + LOOK.lifeboatHeightM);
  }
}

function addRamps(kit, c) {
  const end = FERRY.halfLengthM;
  for (const side of [-1, 1]) {
    const z0 = side * (end - LOOK.rampLengthM);
    const z1 = side * end;
    addBox(kit, c.ramp, -LOOK.rampHalfWidthM, LOOK.rampHalfWidthM, LOOK.deckY, LOOK.deckY + LOOK.rampThicknessM, Math.min(z0, z1), Math.max(z0, z1));
  }
}

function buildFerryGeometry(detailed) {
  const c = colors();
  const kit = createKit();
  addHull(kit, hullStations(), [c.band, c.hull, c.antifouling], c.carDeck);
  addCasings(kit, c);
  addSaloon(kit, c);
  addBridge(kit, c);
  addFunnel(kit, c);
  if (detailed) {
    addLifeboats(kit, c);
    addRamps(kit, c);
  }
  return buildGeometry(kit);
}

function addLights(group, lights) {
  const sideX = LOOK.bridgeHalfWidthM + 0.3;
  return {
    port: addNavLight(group, lights.red, -sideX, LOOK.sideLightY, 0),
    starboard: addNavLight(group, lights.green, sideX, LOOK.sideLightY, 0),
    mast: addNavLight(group, lights.white, 0, LOOK.mastTopY, 0),
    endA: addNavLight(group, lights.white, 0, LOOK.endLightY, -FERRY.halfLengthM),
    endB: addNavLight(group, lights.white, 0, LOOK.endLightY, FERRY.halfLengthM),
  };
}

/**
 * The ferries' views. options: { world: sim.world, quality, lights } (lights from
 * createNavLightMaterials). add / remove follow the model; update() places every ferry.
 */
export function createFerryViews(options) {
  const world = options.world;
  const lights = options.lights;
  const detailed = options.quality !== 'fast';
  const material = createPaintMaterial();
  const geometry = buildFerryGeometry(detailed);
  const shown = new Map();

  function add(ferry) {
    const group = new THREE.Group();
    group.name = 'wildlife:ferry';
    group.userData.entityId = ferry.id;
    group.rotation.order = 'YXZ';
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = detailed;
    mesh.receiveShadow = true;
    group.add(mesh);
    world.add(group);
    shown.set(ferry, { group, lights: addLights(group, lights), rider: createRider(), dir: 0 });
  }

  function remove(ferry) {
    const view = shown.get(ferry);
    if (!view) return;
    world.scene.remove(view.group);
    shown.delete(ferry);
  }

  // red to port and green to starboard of the way the ferry is going
  function showSideLights(view, dir) {
    if (view.dir === dir) return;
    view.dir = dir;
    view.lights.port.material = dir > 0 ? lights.red : lights.green;
    view.lights.starboard.material = dir > 0 ? lights.green : lights.red;
  }

  function place(view, ferry) {
    const nearby = ferry.distanceM < BOB_RADIUS_M;
    rideSwell(view.rider, world, ferry.x, ferry.z, ferry.heading, FERRY.halfLengthM, FERRY.halfBeamM, nearby);
    view.group.position.set(ferry.x, view.rider.y, ferry.z);
    view.group.rotation.set(view.rider.pitch, -ferry.heading, view.rider.roll);
    showSideLights(view, ferry.dir);
  }

  function update() {
    shown.forEach(place);
  }

  /** A ferry with its lights that is never shown, for sim.world.warmUp. */
  function warmUpObjects() {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = detailed;
    mesh.receiveShadow = true;
    group.add(mesh);
    addLights(group, lights);
    return [group];
  }

  return { add, remove, update, warmUpObjects };
}
