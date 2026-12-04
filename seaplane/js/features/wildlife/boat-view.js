// Fishing boats as drawn: a small wooden-looking work boat (a Norwegian "sjark") with a
// wheelhouse, a mast and a derrick, in one of a few muted hull colours. One shared geometry per
// variant and one material for all, so a boat is a single draw call. The boat rides the swell
// near the aircraft and sits level farther out.
import { BOAT, BOAT_SHAPE, BOB_RADIUS_M } from './config.js';
import {
  addBar, addBlock, addBox, addHull, addPrism, buildGeometry, createKit, createPaintMaterial, linearColor,
} from './geometry-kit.js';
import { createRider, rideSwell } from './ride-view.js';
import { boatLayout } from './vessel-model.js';

const THREE = globalThis.THREE;

/** Hull colours (sRGB) chosen from the same muted coast palette as the cabins. */
const HULL_COLORS = [0x8c3a2e, 0x34503f, 0x2f4058, 0xd9d4c6, 0x3b3c3a, 0x5e7682];

const PAINT = {
  stripe: 0xe4ddcb,
  stripeOnLight: 0x2f4058,
  antifouling: 0x6b2a22,
  deck: 0x7c6a55,
  house: 0xe8e2d2,
  roof: 0x8e9290,
  glass: 0x1d2629,
  mast: 0x4a4440,
  crateOrange: 0xc8662a,
  crateBlue: 0x3d6f8f,
  drum: 0x2e2f2d,
};

/** Sizes of the parts, metres. The hull itself fills BOAT.halfLengthM by BOAT.halfBeamM. */
const LOOK = {
  houseHalfWidthM: BOAT_SHAPE.house.halfWidthM,
  houseLengthM: BOAT_SHAPE.house.lengthM,
  houseBottomM: 1.3,
  houseTopM: BOAT.topM - 0.2,
  roofThicknessM: 0.2,
  roofOverhangM: 0.12,
  windowBottomM: 2.3,
  windowTopM: 2.8,
  windowInsetM: 0.15,
  windowProudM: 0.03,
  mastRadiusM: 0.07,
  mastTopM: BOAT_SHAPE.mast.topM,
  derrickFromM: 4.6,
  derrickReachM: 2.6,
  derrickLowM: 2.3,
  barM: 0.08,
  crateSizeM: 0.7,
  crateHeightM: 0.45,
  drumRadiusM: 0.45,
  radarSizeM: 0.35,
};

/** Hull stations from bow to stern: gunwale, stripe line, chine, keel. */
const HULL_STATIONS = [
  { z: -4.9, halfBeams: [0.06, 0.06, 0.04, 0], heights: [1.8, 1.5, 0.4, 0.2] },
  { z: -3.9, halfBeams: [0.88, 0.84, 0.6, 0], heights: [1.62, 1.34, 0.15, -0.35] },
  { z: -2.4, halfBeams: [1.42, 1.38, 1.05, 0], heights: [1.46, 1.2, 0.05, -0.55] },
  { z: 0, halfBeams: [1.6, 1.56, 1.25, 0], heights: [1.36, 1.1, 0, -0.6] },
  { z: 2.6, halfBeams: [1.58, 1.54, 1.25, 0], heights: [1.36, 1.1, 0, -0.55] },
  { z: 4.9, halfBeams: [1.45, 1.42, 1.15, 0], heights: [1.42, 1.15, 0.1, -0.3] },
];
const DECK_Y = 1.36;

function colorsOf(hullHex) {
  const isLight = hullHex === HULL_COLORS[3];
  return {
    hull: linearColor(hullHex),
    stripe: linearColor(isLight ? PAINT.stripeOnLight : PAINT.stripe),
    antifouling: linearColor(PAINT.antifouling),
    deck: linearColor(PAINT.deck),
    house: linearColor(PAINT.house),
    roof: linearColor(PAINT.roof),
    glass: linearColor(PAINT.glass),
    mast: linearColor(PAINT.mast),
    crateOrange: linearColor(PAINT.crateOrange),
    crateBlue: linearColor(PAINT.crateBlue),
    drum: linearColor(PAINT.drum),
  };
}

function addWheelhouse(kit, c, frontZ, detailed) {
  const w = LOOK.houseHalfWidthM;
  const backZ = frontZ + LOOK.houseLengthM;
  addBox(kit, c.house, -w, w, LOOK.houseBottomM, LOOK.houseTopM, frontZ, backZ);
  const roofW = w + LOOK.roofOverhangM;
  const roofTop = LOOK.houseTopM + LOOK.roofThicknessM;
  addBox(kit, c.roof, -roofW, roofW, LOOK.houseTopM, roofTop, frontZ - LOOK.roofOverhangM, backZ + LOOK.roofOverhangM);
  const glassW = w - LOOK.windowInsetM;
  const proud = LOOK.windowProudM;
  addBox(kit, c.glass, -glassW, glassW, LOOK.windowBottomM, LOOK.windowTopM, frontZ - proud, frontZ + proud);
  addBox(kit, c.glass, -w - proud, w + proud, LOOK.windowBottomM, LOOK.windowTopM, frontZ + LOOK.windowInsetM, backZ - LOOK.windowInsetM * 3);
  if (!detailed) return;
  addBlock(kit, c.mast, 0, frontZ + LOOK.houseLengthM / 2, LOOK.radarSizeM * 3, LOOK.radarSizeM, roofTop + LOOK.radarSizeM, roofTop + LOOK.radarSizeM * 1.4);
  addPrism(kit, c.mast, 0, frontZ + LOOK.houseLengthM / 2, LOOK.barM, roofTop, roofTop + LOOK.radarSizeM, 4);
}

function addRig(kit, c, mastZ) {
  addPrism(kit, c.mast, 0, mastZ, LOOK.mastRadiusM, DECK_Y, LOOK.mastTopM, 6);
  const derrickEnd = [0, LOOK.derrickLowM, mastZ - LOOK.derrickReachM];
  addBar(kit, c.mast, [0, LOOK.derrickFromM, mastZ], derrickEnd, LOOK.barM);
  addBar(kit, c.mast, [0, LOOK.mastTopM, mastZ], derrickEnd, LOOK.barM / 2);
}

function addDeckGear(kit, c, layout) {
  const size = LOOK.crateSizeM;
  const top = DECK_Y + LOOK.crateHeightM;
  const gearZ = layout === 0 ? 2.6 : -1.2;
  addBlock(kit, c.crateOrange, -0.6, gearZ, size, size, DECK_Y, top);
  addBlock(kit, c.crateBlue, 0.25, gearZ + 0.2, size, size, DECK_Y, top);
  addBlock(kit, c.crateOrange, -0.45, gearZ - 0.05, size, size, top, top + LOOK.crateHeightM);
  const drumZ = layout === 0 ? 3.9 : -3.6;
  addPrism(kit, c.drum, 0.7, drumZ, LOOK.drumRadiusM, DECK_Y, DECK_Y + LOOK.drumRadiusM * 1.6, 8);
}

/** The geometry of variant n (0..BOAT.variants-1): hull colour and wheelhouse layout. */
function buildBoatGeometry(variant, detailed) {
  const c = colorsOf(HULL_COLORS[variant % BOAT_SHAPE.hullColors]);
  const layoutIndex = boatLayout(variant);
  const layout = BOAT_SHAPE.layouts[layoutIndex];
  const kit = createKit();
  addHull(kit, HULL_STATIONS, [c.stripe, c.hull, c.antifouling], c.deck);
  addWheelhouse(kit, c, layout.houseFrontZ, detailed);
  addRig(kit, c, layout.mastZ);
  if (detailed) addDeckGear(kit, c, layoutIndex);
  return buildGeometry(kit);
}

/**
 * The fishing boats' views. options: { world: sim.world, quality: 'high' | 'fast' }.
 * add(boat) / remove(boat) follow the model's spawns; update(timeS) places every boat.
 */
export function createBoatViews(options) {
  const world = options.world;
  const detailed = options.quality !== 'fast';
  const material = createPaintMaterial();
  const geometries = new Map();
  const shown = new Map();

  function geometryFor(variant) {
    let geometry = geometries.get(variant);
    if (!geometry) {
      geometry = buildBoatGeometry(variant, detailed);
      geometries.set(variant, geometry);
    }
    return geometry;
  }

  function add(boat) {
    const mesh = new THREE.Mesh(geometryFor(boat.variant % BOAT.variants), material);
    mesh.castShadow = detailed;
    mesh.receiveShadow = true;
    mesh.rotation.order = 'YXZ';
    mesh.name = 'wildlife:boat';
    mesh.userData.entityId = boat.id;
    world.add(mesh);
    shown.set(boat, { mesh, rider: createRider() });
  }

  function remove(boat) {
    const view = shown.get(boat);
    if (!view) return;
    world.scene.remove(view.mesh);
    shown.delete(boat);
  }

  function place(view, boat) {
    const nearby = boat.distanceM < BOB_RADIUS_M;
    rideSwell(view.rider, world, boat.x, boat.z, boat.heading, BOAT.halfLengthM, BOAT.halfBeamM, nearby);
    view.mesh.position.set(boat.x, view.rider.y, boat.z);
    view.mesh.rotation.set(view.rider.pitch, -boat.heading, view.rider.roll);
  }

  function update() {
    shown.forEach(place);
  }

  function count() {
    return shown.size;
  }

  /** A boat that is never shown, for sim.world.warmUp: its shaders compile while the game loads. */
  function warmUpObjects() {
    const mesh = new THREE.Mesh(geometryFor(0), material);
    mesh.castShadow = detailed;
    mesh.receiveShadow = true;
    return [mesh];
  }

  return { add, remove, update, count, warmUpObjects };
}
