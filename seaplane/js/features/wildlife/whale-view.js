// Whales as drawn: a humpback (long, dark, a small hump of a dorsal fin, white under the flukes)
// or an orca (black and white, tall dorsal fin, white eye patch). The model's pose says where
// the body is on its arc through the surface (whale-model.js); the water hides what is under
// it. At the end of a fluke-up dive the tail rises clear and the flukes lift. Each roll starts
// with a blow: a soft plume of spray that rises and drifts away.
import { BLOW_S, HUMPBACK, ORCA, RENDER_ORDER } from './config.js';
import { addBox, addFin, addLoft, addQuad, addTriangle, buildGeometry, createKit, createPaintMaterial, linearColor } from './geometry-kit.js';
import { blowholePosition } from './whale-model.js';

const THREE = globalThis.THREE;
const BODY_SIDES = 8;
const BLOW_TEXTURE_PX = 64;

/** Body rings as shares: z of the length (snout at -0.5), half width and half height of the body radius. */
const BODY_RINGS = [
  [-0.5, 0.22, 0.18], [-0.42, 0.55, 0.5], [-0.26, 0.95, 0.86], [-0.06, 1, 0.94],
  [0.14, 0.86, 0.8], [0.3, 0.55, 0.55], [0.42, 0.26, 0.3], [0.5, 0.12, 0.16],
];

const LOOK = {
  humpback: {
    back: 0x2b3034,
    belly: 0x707679,
    flukeUnder: 0xd8d6cf,
    /** Dorsal fin: root front, tip and root back as shares of the length; tip height in metres. */
    dorsal: { front: 0.1, tip: 0.2, back: 0.24, heightM: 0.45 },
    flukeSpanShare: 0.34,
    flukeChordShare: 0.1,
  },
  orca: {
    back: 0x15181b,
    belly: 0xe4e3dc,
    flukeUnder: 0x2a2d30,
    dorsal: { front: -0.08, tip: 0.04, back: 0.1, heightM: 1.5 },
    flukeSpanShare: 0.3,
    flukeChordShare: 0.1,
    eyePatch: { z: -0.3, y: 0.18, lengthM: 0.7, heightM: 0.28 },
  },
  /** Faces whose middle is lower than this angle (radians, 0 = the side) are belly-coloured. */
  bellyBelowRad: -0.75,
  finHalfThicknessM: 0.06,
  /** In a fluke-up dive the whole whale rises this far and the flukes swing up this far. */
  flukeRaiseM: 3.2,
  flukeLiftRad: 1.2,
  /** Otherwise the flukes bend down by this multiple of the body's nose-down pitch. */
  flukeDroopShare: 2.5,
  blow: { color: 0xf2f4f3, opacity: 0.8, widthShare: 0.42, riseS: 0.7, driftMps: 1.2 },
};

function speciesConfig(species) {
  return species === 'orca' ? ORCA : HUMPBACK;
}

function bodyStations(config) {
  return BODY_RINGS.map(([z, rx, ry]) => ({
    z: z * config.lengthM,
    y: 0,
    rx: rx * config.bodyRadiusM,
    ry: ry * config.bodyRadiusM,
  }));
}

function addDorsal(kit, color, config, dorsal) {
  const L = config.lengthM;
  const rootY = config.bodyRadiusM * 0.8;
  addFin(
    kit, color,
    [0, rootY, dorsal.front * L],
    [0, config.bodyRadiusM + dorsal.heightM, dorsal.tip * L],
    [0, rootY, dorsal.back * L],
    LOOK.finHalfThicknessM,
  );
}

function addEyePatches(kit, color, config, patch) {
  const L = config.lengthM;
  const r = config.bodyRadiusM;
  const z = patch.z * L;
  const y = patch.y * r;
  const x = r * 0.72;
  const proud = 0.04;
  for (const side of [-1, 1]) {
    addBox(kit, color, side * x - proud, side * x + proud, y - patch.heightM / 2, y + patch.heightM / 2, z - patch.lengthM / 2, z + patch.lengthM / 2);
  }
}

function buildBody(species) {
  const config = speciesConfig(species);
  const look = LOOK[species];
  const back = linearColor(look.back);
  const belly = linearColor(look.belly);
  const kit = createKit();
  addLoft(kit, bodyStations(config), BODY_SIDES, angle => (angle < LOOK.bellyBelowRad ? belly : back));
  addDorsal(kit, back, config, look.dorsal);
  if (look.eyePatch) addEyePatches(kit, belly, config, look.eyePatch);
  return buildGeometry(kit);
}

/** Flukes in their own space: the root at the origin, spreading behind (+z), flat in x-z. */
function buildFlukes(species) {
  const config = speciesConfig(species);
  const look = LOOK[species];
  const top = linearColor(look.back);
  const under = linearColor(look.flukeUnder);
  const halfSpan = (look.flukeSpanShare * config.lengthM) / 2;
  const chord = look.flukeChordShare * config.lengthM;
  const kit = createKit();
  for (const side of [-1, 1]) {
    const root = [0, 0, 0];
    const tip = [side * halfSpan, 0, chord * 1.4];
    const notch = [0, 0, chord];
    const lead = [side * halfSpan * 0.5, 0, chord * 0.2];
    if (side > 0) {
      addQuad(kit, top, root, notch, tip, lead);
      addQuad(kit, under, root, lead, tip, notch);
    } else {
      addQuad(kit, top, root, lead, tip, notch);
      addQuad(kit, under, root, notch, tip, lead);
    }
  }
  addTriangle(kit, top, [0, 0.05, -0.3], [0.1, 0, 0.2], [-0.1, 0, 0.2]);
  return buildGeometry(kit);
}

function blowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = BLOW_TEXTURE_PX;
  canvas.height = BLOW_TEXTURE_PX;
  const g = canvas.getContext('2d');
  const middle = BLOW_TEXTURE_PX / 2;
  const plume = g.createRadialGradient(middle, middle * 0.8, 0, middle, middle * 0.8, middle);
  plume.addColorStop(0, 'rgba(255,255,255,1)');
  plume.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  plume.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = plume;
  g.fillRect(0, 0, BLOW_TEXTURE_PX, BLOW_TEXTURE_PX);
  return new THREE.CanvasTexture(canvas);
}

/**
 * The whales' views. options: { world: sim.world, quality }. add(pod) / remove(pod) follow the
 * model; update() draws every whale of every pod near enough to be stepped.
 */
export function createWhaleViews(options) {
  const world = options.world;
  const detailed = options.quality !== 'fast';
  const material = createPaintMaterial();
  const blowMap = blowTexture();
  const geometries = {
    humpback: { body: buildBody('humpback'), flukes: buildFlukes('humpback') },
    orca: { body: buildBody('orca'), flukes: buildFlukes('orca') },
  };
  const shown = new Map();
  const blowhole = { x: 0, z: 0 };

  function createWhaleView(species, parts) {
    const config = speciesConfig(species);
    const group = new THREE.Group();
    group.rotation.order = 'YXZ';
    group.name = 'wildlife:whale';
    const body = new THREE.Mesh(parts.body, material);
    body.castShadow = detailed;
    body.receiveShadow = true;
    group.add(body);
    const flukePivot = new THREE.Group();
    flukePivot.position.z = config.lengthM / 2;
    flukePivot.add(new THREE.Mesh(parts.flukes, material));
    group.add(flukePivot);
    const blowMaterial = new THREE.SpriteMaterial({
      map: blowMap, color: linearColor(LOOK.blow.color), transparent: true, depthWrite: false, fog: true,
    });
    const blow = new THREE.Sprite(blowMaterial);
    blow.name = 'wildlife:blow';
    blow.renderOrder = RENDER_ORDER.glow;
    blow.visible = false;
    return { group, flukePivot, blow };
  }

  function add(pod) {
    const parts = geometries[pod.species] || geometries.humpback;
    const whales = pod.whales.map(() => createWhaleView(pod.species, parts));
    for (const view of whales) {
      view.group.userData.entityId = pod.id;
      view.blow.userData.entityId = pod.id;
      world.add(view.group);
      world.scene.add(view.blow);
    }
    shown.set(pod, whales);
  }

  function remove(pod) {
    const whales = shown.get(pod);
    if (!whales) return;
    for (const view of whales) {
      world.scene.remove(view.group);
      world.scene.remove(view.blow);
      view.blow.material.dispose();
    }
    shown.delete(pod);
  }

  function placeBlow(view, pod, whale) {
    const pose = whale.pose;
    const config = pod.config;
    const visible = pod.near && pose.blowAgeS < BLOW_S;
    view.blow.visible = visible;
    if (!visible) return;
    const age = pose.blowAgeS;
    const rise = Math.min(1, age / LOOK.blow.riseS);
    const height = config.blowHeightM * (0.4 + 0.6 * rise);
    blowholePosition(pod, whale, blowhole);
    const drift = age * LOOK.blow.driftMps;
    view.blow.position.set(blowhole.x - Math.sin(pose.heading) * drift, height / 2, blowhole.z + Math.cos(pose.heading) * drift);
    view.blow.scale.set(height * LOOK.blow.widthShare * (1 + age / BLOW_S), height, 1);
    view.blow.material.opacity = LOOK.blow.opacity * (1 - age / BLOW_S);
  }

  // the flukes bend down to follow the arc as the whale goes under, unless it lifts them
  function flukeAngle(pose) {
    const droop = Math.max(0, -pose.pitch) * LOOK.flukeDroopShare;
    return droop * (1 - pose.fluke) - pose.fluke * LOOK.flukeLiftRad;
  }

  function placeWhale(view, pod, whale) {
    const pose = whale.pose;
    const visible = pod.near && pose.roll >= 0;
    view.group.visible = visible;
    placeBlow(view, pod, whale);
    if (!visible) return;
    view.group.position.set(pose.bodyX, pose.bodyY + pose.fluke * LOOK.flukeRaiseM, pose.bodyZ);
    view.group.rotation.set(pose.pitch, -pose.heading, 0);
    view.flukePivot.rotation.x = flukeAngle(pose);
  }

  function placePod(whales, pod) {
    for (let i = 0; i < whales.length; i++) placeWhale(whales[i], pod, pod.whales[i]);
  }

  function update() {
    shown.forEach(placePod);
  }

  /** A whale and its blow that are never shown, for sim.world.warmUp. */
  function warmUpObjects() {
    const view = createWhaleView('humpback', geometries.humpback);
    view.blow.visible = true;
    return [view.group, view.blow];
  }

  return { add, remove, update, warmUpObjects };
}
