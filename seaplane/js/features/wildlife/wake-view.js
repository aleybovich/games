// Wakes as drawn: a ribbon of foam on the water through the points a vessel's stern left
// behind (wake-model.js), widening and fading with age: two bright arms along its edges and the
// propeller wash down the middle, so it reads as the V of a wake from the air. Near the aircraft it follows the swell vertex by
// vertex; farther out it lies just above the highest crest. One mesh per moving vessel.
import {
  RENDER_ORDER, SWELL_CREST_M, WAKE, WAKE_DRAW_RADIUS_M, WAKE_LIFT_M, WAKE_LOOK, WAKE_WAVE_RADIUS_M,
} from './config.js';
import { trailSlot } from './wake-model.js';
import { linearColor } from './geometry-kit.js';

const THREE = globalThis.THREE;
/**
 * Columns across the ribbon, from port to starboard: the soft outer edge, the bright line of the
 * port arm, its soft inner edge, the edge of the propeller wash, the wash in the middle, and the
 * same mirrored. Positions are shares of the half width; the wash columns move with its width.
 */
const ARM_SHARES = [1, 1 - WAKE_LOOK.armWidthShare, 1 - 2 * WAKE_LOOK.armWidthShare];
const ACROSS = 9;
const CENTRE = 4;
const WASH_EDGE_COLUMNS = [3, 5];
const FLOATS_PER_POSITION = 3;
const FLOATS_PER_COLOR = 4;
const INDICES_PER_QUAD = 6;

function buildIndex(rows) {
  const index = [];
  for (let row = 0; row + 1 < rows; row++) {
    for (let col = 0; col + 1 < ACROSS; col++) {
      const a = row * ACROSS + col;
      const b = a + ACROSS;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return index;
}

function createRibbon(rows, material, foam) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(rows * ACROSS * FLOATS_PER_POSITION);
  const colors = new Float32Array(rows * ACROSS * FLOATS_PER_COLOR);
  for (let i = 0; i < rows * ACROSS; i++) {
    colors[i * FLOATS_PER_COLOR] = foam.r;
    colors[i * FLOATS_PER_COLOR + 1] = foam.g;
    colors[i * FLOATS_PER_COLOR + 2] = foam.b;
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, FLOATS_PER_POSITION).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, FLOATS_PER_COLOR).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(buildIndex(rows));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = RENDER_ORDER.wake;
  mesh.name = 'wildlife:wake';
  return { mesh, positions, colors, rows };
}

/**
 * The wakes of boats and ferries. options: { world: sim.world, env: sim.env, capacity } where
 * capacity is the most trail points a vessel keeps (CAPS.wakeSamples).
 */
export function createWakeViews(options) {
  const world = options.world;
  const env = options.env;
  const rows = options.capacity + 1;
  const foam = linearColor(WAKE_LOOK.colorHex);
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    fog: true,
  });
  const shown = new Map();
  const frame = { clockS: 0, farY: 0, crestM: 0, centerX: 0, centerZ: 0 };

  function add(vessel) {
    const ribbon = createRibbon(rows, material, foam);
    ribbon.mesh.userData.entityId = vessel.id;
    world.scene.add(ribbon.mesh);
    shown.set(vessel, ribbon);
  }

  function remove(vessel) {
    const ribbon = shown.get(vessel);
    if (!ribbon) return;
    world.scene.remove(ribbon.mesh);
    ribbon.mesh.geometry.dispose();
    shown.delete(vessel);
  }

  // The water mesh is centred on the aircraft and coarser farther out, so the drawn swell strays
  // from waveAt there: the ribbon rises from just above the true surface near the aircraft to
  // above the highest crest at WAKE_WAVE_RADIUS_M, where it goes flat.
  function liftAt(x, z) {
    const share = Math.min(1, Math.hypot(x - frame.centerX, z - frame.centerZ) / WAKE_WAVE_RADIUS_M);
    return WAKE_LIFT_M + frame.crestM * share;
  }

  function surfaceY(x, z, lift, followSwell) {
    return followSwell ? world.waveAt(x, z) + lift : frame.farY;
  }

  // where each column lies (share of the half width) and how bright it is, for one row
  const across = { shares: new Float32Array(ACROSS), brightness: new Float32Array(ACROSS) };

  function shapeRow(halfWidth, washHalfWidth, washShare) {
    const shares = across.shares;
    const brightness = across.brightness;
    for (let i = 0; i < ARM_SHARES.length; i++) {
      shares[i] = -ARM_SHARES[i];
      shares[ACROSS - 1 - i] = ARM_SHARES[i];
      brightness[i] = i === 1 ? 1 : 0;
      brightness[ACROSS - 1 - i] = brightness[i];
    }
    const wash = Math.min(ARM_SHARES[2] * WAKE_LOOK.washMaxShare, washHalfWidth / halfWidth);
    shares[WASH_EDGE_COLUMNS[0]] = -wash;
    shares[WASH_EDGE_COLUMNS[1]] = wash;
    brightness[WASH_EDGE_COLUMNS[0]] = 0;
    brightness[WASH_EDGE_COLUMNS[1]] = 0;
    shares[CENTRE] = 0;
    brightness[CENTRE] = WAKE_LOOK.centreShare + (1 - WAKE_LOOK.centreShare) * washShare;
  }

  function writeRow(ribbon, row, x, z, dirX, dirZ, halfWidth, alpha, followSwell) {
    const sideX = -dirZ * halfWidth;
    const sideZ = dirX * halfWidth;
    const p = ribbon.positions;
    const c = ribbon.colors;
    const lift = followSwell ? liftAt(x, z) : 0;
    for (let col = 0; col < ACROSS; col++) {
      const share = across.shares[col];
      const vx = x + sideX * share;
      const vz = z + sideZ * share;
      const vertex = row * ACROSS + col;
      p[vertex * FLOATS_PER_POSITION] = vx;
      p[vertex * FLOATS_PER_POSITION + 1] = surfaceY(vx, vz, lift, followSwell);
      p[vertex * FLOATS_PER_POSITION + 2] = vz;
      c[vertex * FLOATS_PER_COLOR + 3] = alpha * across.brightness[col];
    }
  }

  function washAt(ageS) {
    return Math.max(0, 1 - ageS / WAKE_LOOK.washS);
  }

  function fadeAt(ageS, maxAgeS) {
    const left = Math.max(0, 1 - ageS / maxAgeS);
    return WAKE_LOOK.opacity * left * left;
  }

  // the live row at the stern: as bright as the vessel is fast
  function writeSternRow(ribbon, vessel, settings, followSwell) {
    const heading = vessel.wakeHeading;
    const dirX = Math.sin(heading);
    const dirZ = -Math.cos(heading);
    const moving = Math.min(1, vessel.speed / (WAKE.minSpeedMps * WAKE_LOOK.fullAtSpeedShare));
    const alpha = fadeAt(0, settings.maxAgeS) * moving;
    shapeRow(settings.sternHalfWidthM, settings.sternHalfWidthM, 1);
    writeRow(ribbon, 0, vessel.sternX, vessel.sternZ, dirX, dirZ, settings.sternHalfWidthM, alpha, followSwell);
  }

  function writeTrailRows(ribbon, vessel, settings, followSwell) {
    const trail = vessel.wake;
    let prevX = vessel.sternX;
    let prevZ = vessel.sternZ;
    for (let back = 0; back < trail.count; back++) {
      const slot = trailSlot(trail, back);
      const x = trail.x[slot];
      const z = trail.z[slot];
      const ageS = frame.clockS - trail.bornS[slot];
      const length = Math.hypot(prevX - x, prevZ - z) || 1;
      const halfWidth = settings.sternHalfWidthM + settings.spreadMps * ageS;
      const alpha = fadeAt(ageS, settings.maxAgeS);
      shapeRow(halfWidth, settings.sternHalfWidthM, washAt(ageS));
      writeRow(ribbon, back + 1, x, z, (prevX - x) / length, (prevZ - z) / length, halfWidth, alpha, followSwell);
      prevX = x;
      prevZ = z;
    }
  }

  function draw(ribbon, vessel) {
    const visible = vessel.wake.count > 0 && vessel.distanceM < WAKE_DRAW_RADIUS_M;
    ribbon.mesh.visible = visible;
    if (!visible) return;
    const settings = WAKE[vessel.kind];
    const followSwell = vessel.distanceM < WAKE_WAVE_RADIUS_M;
    writeSternRow(ribbon, vessel, settings, followSwell);
    writeTrailRows(ribbon, vessel, settings, followSwell);
    const geometry = ribbon.mesh.geometry;
    geometry.setDrawRange(0, vessel.wake.count * (ACROSS - 1) * INDICES_PER_QUAD);
    geometry.attributes.position.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
  }

  /** Redraws every wake for the living world's clock (s); the aircraft is at (centerX, centerZ). */
  function update(clockS, centerX, centerZ) {
    frame.clockS = clockS;
    frame.centerX = centerX;
    frame.centerZ = centerZ;
    frame.crestM = SWELL_CREST_M * env.sea.swellScale;
    frame.farY = frame.crestM + WAKE_LIFT_M;
    shown.forEach(draw);
  }

  /** A wake that is never shown, for sim.world.warmUp. */
  function warmUpObjects() {
    return [createRibbon(rows, material, foam).mesh];
  }

  return { add, remove, update, warmUpObjects };
}
