// The mechanic's motor launch as it is seen: the rescue's skiff hull with its outboard (skiff-view.js), the oars
// shipped, its bow up on the plane, a bow wave, spray and a V wake that grow with its speed, and the churn of the
// propeller behind the transom. THREE only (global THREE).
import { SKIFF, createSkiff } from '../rescue/skiff-view.js';

/** The bow lifts this far on the plane (radians); the hull sits this much higher then (m). */
const TRIM_RAD = 0.16;
const LIFT_M = 0.12;
/** The wake: each arm this long at full speed (m), opening at this half angle (radians), this wide at its end (m). */
const WAKE = Object.freeze({ lengthM: 26, halfAngle: 0.33, endWidthM: 2.4, opacity: 0.55 });
/** The bow wave: sheets thrown out from the forefoot, this long and high at full speed (m). */
const BOW = Object.freeze({ lengthM: 2.6, heightM: 0.55, outM: 1.5, opacity: 0.75 });
/** The churn behind the outboard (m) and how fast it flickers. */
const CHURN = Object.freeze({ lengthM: 3.4, widthM: 1.1, opacity: 0.7, rate: 14 });
const FOAM = 0xf4f8f6;
const WATER_SKIM_M = 0.05;
/** The sea is drawn at renderOrder 1, after everything solid: the foam goes over it. */
const FOAM_ORDER = 2;

function foamMaterial(opacity) {
  return new THREE.MeshBasicMaterial({ color: FOAM, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, fog: true });
}

function foamMesh(geometry, material) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = FOAM_ORDER;
  return mesh;
}

function triangles(points) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

/** One arm of the wake on the water: a thin wedge from the stern out and back. */
function wakeArm(side) {
  const out = Math.sin(WAKE.halfAngle) * WAKE.lengthM * side;
  const back = -Math.cos(WAKE.halfAngle) * WAKE.lengthM;
  return triangles([0.35 * side, 0, 0, out, 0, back, out - WAKE.endWidthM * side, 0, back]);
}

/** One sheet of the bow wave: from the forefoot out, up and back. */
function bowSheet(side) {
  return triangles([
    0.1 * side, 0, 0, BOW.outM * side, 0, -BOW.lengthM, 0.55 * side, BOW.heightM, -BOW.lengthM * 0.45,
    0.1 * side, 0, 0, 0.55 * side, BOW.heightM, -BOW.lengthM * 0.45, 0.3 * side, 0, -BOW.lengthM * 0.8,
  ]);
}

function churnPatch() {
  const half = CHURN.widthM / 2;
  return triangles([-half, 0, 0, half, 0, 0, 0, 0, -CHURN.lengthM, -half * 0.6, 0.18, -0.5, half * 0.6, 0.18, -0.5, 0, 0, -1.6]);
}

/**
 * createLaunchView(shadows) -> { object, set(skiff, waterY, planing, speedMs, timeS, rock), dispose() }
 * set(): draws the launch where `skiff` is (skiff-model.js: x, z, yaw, rock), on water at waterY, `planing` 0..1.
 */
export function createLaunchView(shadows) {
  const hull = createSkiff(shadows);
  const object = new THREE.Group();
  object.name = 'mechanic-launch';
  const water = new THREE.Group();
  const wakeMaterial = foamMaterial(WAKE.opacity);
  const bowMaterial = foamMaterial(BOW.opacity);
  const churnMaterial = foamMaterial(CHURN.opacity);
  const geometries = [];
  const stern = new THREE.Group();
  stern.position.z = -SKIFF.lengthM / 2;
  const bow = new THREE.Group();
  bow.position.z = SKIFF.lengthM / 2 - 0.9;
  for (const side of [1, -1]) {
    const arm = wakeArm(side);
    const sheet = bowSheet(side);
    geometries.push(arm, sheet);
    stern.add(foamMesh(arm, wakeMaterial));
    bow.add(foamMesh(sheet, bowMaterial));
  }
  const churn = churnPatch();
  geometries.push(churn);
  const churnMesh = foamMesh(churn, churnMaterial);
  stern.add(churnMesh);
  water.add(stern, bow);
  water.position.y = WATER_SKIM_M;
  object.add(hull.object, water);

  function set(skiff, waterY, planing, speedMs, timeS) {
    object.position.set(skiff.x, waterY, skiff.z);
    object.rotation.y = skiff.yaw;
    hull.object.rotation.set(-TRIM_RAD * planing, 0, skiff.rock + Math.sin(timeS * 1.3) * 0.03 * (1 - planing));
    hull.object.position.y = LIFT_M * planing;
    const way = Math.min(1, speedMs / 3);
    stern.scale.set(0.35 + 0.65 * planing, 1, 0.12 + 0.88 * planing);
    bow.scale.setScalar(0.25 + 0.75 * planing);
    bow.position.z = SKIFF.lengthM / 2 - 0.9 - 1.1 * planing;
    wakeMaterial.opacity = WAKE.opacity * way;
    bowMaterial.opacity = BOW.opacity * way;
    churnMaterial.opacity = CHURN.opacity * way * (0.75 + 0.25 * Math.sin(timeS * CHURN.rate));
    churnMesh.scale.set(1, 1 + planing, 0.4 + 0.6 * planing + 0.08 * Math.sin(timeS * CHURN.rate * 0.7));
    water.visible = way > 0.02;
  }

  function dispose() {
    hull.dispose();
    for (const geometry of geometries) geometry.dispose();
    wakeMaterial.dispose();
    bowMaterial.dispose();
    churnMaterial.dispose();
  }

  return { object, set, dispose };
}
