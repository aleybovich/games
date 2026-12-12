// The mechanic's motor launch as it is seen: its own hull (launch-hull-view.js) with the bow up on the plane, and
// the water it throws about. The wake is a V of two foam lines that open behind it and fade with distance (two
// ribbons with one small foam texture); the white water churned up by the propeller is left on the sea behind it
// and fades there; the bow throws a wave to each side and spray off it (the core's foam and spray particles,
// through sim.world). All of it grows with the speed. THREE only (global THREE).
import { LAUNCH_HULL, createLaunchHull } from './launch-hull-view.js';

/** The bow lifts this far on the plane (radians); the hull rides this much higher then (m). */
const TRIM_RAD = 0.18;
const LIFT_M = 0.14;
/**
 * The wake: each line this long on the plane (m), opening at this half angle (radians; a planing hull's wake is
 * narrower than the 19.5 degrees of a slow one), this wide where it leaves the hull and at its end (m). The lines
 * lie liftM over the swell: the sea's small ripples, which the swell's height does not have, would cover them.
 */
const WAKE = Object.freeze({ lengthM: 38, halfAngle: 0.25, startWidthM: 0.5, endWidthM: 3.4, segments: 8, opacity: 0.95, slowShare: 0.22, liftM: 0.28 });
/** The bow wave: a sheet thrown out and back from each side of the forefoot (m), where the hull meets the water. */
const BOW = Object.freeze({ lengthM: 3.2, heightM: 0.5, outM: 1.7, opacity: 0.85, atZ: 0.9, planingAtZ: -0.2 });
/** The white water right behind the propeller (m). */
const CHURN = Object.freeze({ lengthM: 4.5, widthM: 1.5, opacity: 0.95, rate: 13 });
/** Foam left on the sea and spray thrown up, a second, at full speed; the foam lies this long (s). */
const TRAIL = Object.freeze({ foamPerS: 26, foamLifeS: 5.5, sprayPerS: 34, fullSpeedMs: 14, mostPerStep: 6 });
const FOAM = 0xf6faf8;
const WATER_SKIM_M = 0.09;
/** The sea is drawn at renderOrder 1, after everything solid: the foam goes over it. */
const FOAM_ORDER = 2;
const TEXTURE = Object.freeze({ width: 64, height: 256, cellsX: 10, cellsY: 44 });

/**
 * Foam that fades: broken white, solid where it leaves the hull (v = 0), gone at the far end (v = 1) and soft at
 * both edges. Drawn small and scaled up, so the breaks in it are soft.
 */
function foamTexture() {
  const small = document.createElement('canvas');
  small.width = TEXTURE.cellsX;
  small.height = TEXTURE.cellsY;
  const pen = small.getContext('2d');
  const image = pen.createImageData(TEXTURE.cellsX, TEXTURE.cellsY);
  for (let row = 0; row < TEXTURE.cellsY; row++) {
    const along = row / (TEXTURE.cellsY - 1);
    for (let column = 0; column < TEXTURE.cellsX; column++) {
      const across = Math.sin(Math.PI * (column + 0.5) / TEXTURE.cellsX);
      const broken = 0.35 + 0.65 * Math.random() * (1 - 0.5 * along);
      const index = (row * TEXTURE.cellsX + column) * 4;
      image.data[index] = image.data[index + 1] = image.data[index + 2] = 255;
      image.data[index + 3] = 255 * Math.pow(1 - along, 1.5) * Math.pow(across, 0.7) * broken;
    }
  }
  pen.putImageData(image, 0, 0);
  const canvas = document.createElement('canvas');
  canvas.width = TEXTURE.width;
  canvas.height = TEXTURE.height;
  const large = canvas.getContext('2d');
  large.imageSmoothingEnabled = true;
  large.drawImage(small, 0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  return texture;
}

function foamMaterial(texture, opacity) {
  return new THREE.MeshBasicMaterial({ color: FOAM, map: texture, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, fog: true });
}

function foamMesh(geometry, material) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = FOAM_ORDER;
  return mesh;
}

/** A ribbon through `rows` ([left, right] corners, [x, y, z] each) from the hull outward: v runs 0..1 along it. */
function ribbon(rows) {
  const positions = [];
  const uvs = [];
  const index = [];
  rows.forEach(([left, right], row) => {
    positions.push(...left, ...right);
    uvs.push(0, row / (rows.length - 1), 1, row / (rows.length - 1));
    if (row > 0) index.push(row * 2 - 2, row * 2 - 1, row * 2, row * 2 - 1, row * 2 + 1, row * 2);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return geometry;
}

/** One line of the wake on the water, from the quarter out and back. */
function wakeLine(side) {
  const rows = [];
  for (let step = 0; step <= WAKE.segments; step++) {
    const share = step / WAKE.segments;
    const alongM = WAKE.lengthM * share;
    const half = (WAKE.startWidthM + (WAKE.endWidthM - WAKE.startWidthM) * share) / 2;
    const x = side * (0.45 + Math.sin(WAKE.halfAngle) * alongM);
    const z = -Math.cos(WAKE.halfAngle) * alongM;
    rows.push([[x - side * half, 0, z], [x + side * half, 0, z]]);
  }
  return ribbon(rows);
}

/** One sheet of the bow wave: from the forefoot out, up and back, falling to the water again. */
function bowSheet(side) {
  const rows = [];
  for (let step = 0; step <= 4; step++) {
    const share = step / 4;
    const out = side * (0.25 + BOW.outM * share);
    const z = -BOW.lengthM * share;
    const crest = BOW.heightM * Math.sin(Math.PI * Math.min(1, share * 1.5)) * (1 - 0.5 * share);
    rows.push([[side * 0.2 + out * 0.35, 0, z], [out, crest, z]]);
  }
  return ribbon(rows);
}

function churnPatch() {
  const half = CHURN.widthM / 2;
  return ribbon([[[-half * 0.5, 0.1, 0], [half * 0.5, 0.1, 0]], [[-half, 0.16, -CHURN.lengthM * 0.3], [half, 0.16, -CHURN.lengthM * 0.3]], [[-half * 1.2, 0, -CHURN.lengthM], [half * 1.2, 0, -CHURN.lengthM]]]);
}

/**
 * Lays a wake line on the swell: every corner of it at the height of the sea where it is. The line hangs in a
 * group at (0, groupZ) of the launch, scaled (scaleX, scaleZ); the launch is at (skiff.x, waterY, skiff.z).
 */
function drape(line, groupZ, scaleX, scaleZ, skiff, waterY, height) {
  const sin = Math.sin(skiff.yaw);
  const cos = Math.cos(skiff.yaw);
  const position = line.geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) * scaleX;
    const z = position.getZ(i) * scaleZ + groupZ;
    position.setY(i, height(skiff.x + x * cos + z * sin, skiff.z - x * sin + z * cos) - waterY + WAKE.liftM);
  }
  position.needsUpdate = true;
}

/** How many of something made `perS` times a second are due in this step (a share of one becomes a chance). */
function due(perS, dt) {
  const count = perS * dt;
  return Math.min(TRAIL.mostPerStep, Math.floor(count) + (Math.random() < count % 1 ? 1 : 0));
}

/**
 * What the launch leaves on the sea, in the world: foam where the propeller was, and spray off the bow wave.
 * water: { foam(x, z, vx, vz, sizeM, growM, lifeS, alpha), spray(x, y, z, vx, vy, vz, sizeM, lifeS, alpha) }
 * (sim.world.boatFoam, boatSpray), height(x, z) (the sea there now: sim.world.waveAt).
 */
function createTrail(water) {
  function leave(skiff, waterY, planing, speedMs, dt) {
    const way = Math.min(1, speedMs / TRAIL.fullSpeedMs);
    if (way < 0.1 || dt <= 0) return;
    const sin = Math.sin(skiff.yaw);
    const cos = Math.cos(skiff.yaw);
    for (let i = due(TRAIL.foamPerS * way, dt); i > 0; i--) {
      const back = -LAUNCH_HULL.sternZ + 0.6 + Math.random() * speedMs * dt;
      const off = (Math.random() - 0.5) * 0.9;
      water.foam(skiff.x - sin * back + cos * off, skiff.z - cos * back - sin * off, sin * 0.6, cos * 0.6, 0.8 + 0.5 * way, 2 + 1.2 * way, TRAIL.foamLifeS * (0.6 + 0.4 * Math.random()), 0.42 * way);
    }
    for (let i = due(TRAIL.sprayPerS * planing, dt); i > 0; i--) {
      const side = Math.random() < 0.5 ? 1 : -1;
      const ahead = BOW.planingAtZ + Math.random() * 0.9;
      const out = side * (0.7 + Math.random() * 0.4);
      const throwMs = 1.5 + Math.random() * 2.5;
      water.spray(
        skiff.x + sin * ahead + cos * out, waterY + 0.25, skiff.z + cos * ahead - sin * out,
        sin * speedMs * 0.55 + cos * side * throwMs, 1.2 + Math.random() * 1.8, cos * speedMs * 0.55 - sin * side * throwMs,
        0.5, 0.5 + Math.random() * 0.3, 0.5,
      );
    }
  }

  return { leave };
}

/**
 * createLaunchView(shadows, water) -> { object, set(skiff, waterY, planing, speedMs, timeS), dispose() }
 * set(): draws the launch where `skiff` is (skiff-model.js: x, z, yaw, rock), on water at waterY, `planing` 0..1.
 * water: the sea's particles and its height (see createTrail).
 */
export function createLaunchView(shadows, water) {
  const hull = createLaunchHull(shadows);
  const object = new THREE.Group();
  object.name = 'mechanic-launch';
  const texture = foamTexture();
  const wakeMaterial = foamMaterial(texture, WAKE.opacity);
  const bowMaterial = foamMaterial(texture, BOW.opacity);
  const churnMaterial = foamMaterial(texture, CHURN.opacity);
  const geometries = [];
  const lines = [];
  const sea = new THREE.Group();
  const stern = new THREE.Group();
  stern.position.z = LAUNCH_HULL.sternZ + 0.5;
  const bow = new THREE.Group();
  for (const side of [1, -1]) {
    const line = wakeLine(side);
    const sheet = bowSheet(side);
    geometries.push(line, sheet);
    lines.push(foamMesh(line, wakeMaterial));
    stern.add(lines[lines.length - 1]);
    bow.add(foamMesh(sheet, bowMaterial));
  }
  const churn = churnPatch();
  geometries.push(churn);
  const churnMesh = foamMesh(churn, churnMaterial);
  churnMesh.position.z = LAUNCH_HULL.sternZ - 0.4;
  sea.add(stern, bow, churnMesh);
  sea.position.y = WATER_SKIM_M;
  object.add(hull.object, sea);
  const trail = createTrail(water);
  let lastTimeS = null;

  function set(skiff, waterY, planing, speedMs, timeS) {
    const dt = lastTimeS === null ? 0 : Math.max(0, Math.min(0.25, timeS - lastTimeS));
    lastTimeS = timeS;
    object.position.set(skiff.x, waterY, skiff.z);
    object.rotation.y = skiff.yaw;
    hull.object.rotation.set(-TRIM_RAD * planing, 0, skiff.rock + Math.sin(timeS * 1.3) * 0.03 * (1 - planing));
    hull.object.position.y = LIFT_M * planing;
    const way = Math.min(1, speedMs / 3);
    const reach = WAKE.slowShare + (1 - WAKE.slowShare) * planing;
    stern.scale.set(0.6 + 0.4 * planing, 1, reach);
    for (const line of lines) drape(line, stern.position.z, stern.scale.x, reach, skiff, waterY, water.height);
    bow.scale.setScalar(0.3 + 0.7 * planing);
    bow.position.z = BOW.atZ + (BOW.planingAtZ - BOW.atZ) * planing;
    wakeMaterial.opacity = WAKE.opacity * way * (0.45 + 0.55 * planing);
    bowMaterial.opacity = BOW.opacity * way;
    churnMaterial.opacity = CHURN.opacity * way * (0.8 + 0.2 * Math.sin(timeS * CHURN.rate));
    churnMesh.scale.set(0.7 + 0.3 * planing, 1 + planing, 0.4 + 0.6 * planing + 0.06 * Math.sin(timeS * CHURN.rate * 0.7));
    sea.visible = way > 0.02;
    trail.leave(skiff, waterY, planing, speedMs, dt);
  }

  function dispose() {
    hull.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const material of [wakeMaterial, bowMaterial, churnMaterial]) material.dispose();
    texture.dispose();
  }

  return { object, set, dispose };
}
