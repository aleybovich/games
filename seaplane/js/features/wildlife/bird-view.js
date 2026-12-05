// Birds as drawn: a gull is a small white body with grey wings and black tips; an eagle is the
// same shape larger and tinted dark brown. Every bird of every flock is an instance of one of
// three meshes, one per wing pose (up, gliding, down), so all birds cost three draw calls. A
// gull flaps in bursts and glides between them; an eagle mostly soars. Wings bank with the turn.
// Model space here: the beak toward +x, the right wing toward +z, one metre of span.
import { BOAT_GULLS } from './config.js';
import { addBox, addQuad, addTriangle, buildGeometry, createKit, createPaintMaterial, linearColor } from './geometry-kit.js';

const THREE = globalThis.THREE;

const PAINT = {
  body: 0xf1f0ea,
  wing: 0xb4babe,
  tip: 0x262728,
  beak: 0xd8a33a,
};

/** Instance tints (sRGB): a gull keeps its paint, an eagle is dark brown all over. */
const TINT = { gull: 0xffffff, eagle: 0x5a4330 };

/** The body and wing outline as shares of the span (x forward, z out along the right wing). */
const SHAPE = {
  bodyFront: 0.17,
  bodyBack: -0.2,
  bodyHalf: 0.035,
  beakTip: 0.24,
  tailBack: -0.32,
  tailHalf: 0.07,
  rootLead: 0.08,
  rootTrail: -0.1,
  elbowZ: 0.22,
  elbowLead: 0.09,
  elbowTrail: -0.07,
  tipZ: 0.5,
  tipX: -0.08,
  /** Share of the outer wing (from the tip) painted as the black tip. */
  tipShare: 0.35,
};

/** Wing poses: angle of the inner wing above the body plane, and of the outer wing above that. */
const POSES = [
  { inner: 0.62, outer: 0.25 },
  { inner: 0.1, outer: -0.12 },
  { inner: -0.5, outer: -0.15 },
];
const POSE_UP = 0;
const POSE_GLIDE = 1;
const POSE_DOWN = 2;
/** Pose through one wing beat: up, through gliding, down, through gliding. */
const BEAT = [POSE_UP, POSE_GLIDE, POSE_DOWN, POSE_GLIDE];

/** Flapping comes in bursts: each bird flaps for this share of every burst period, then glides. */
const FLAP = {
  gull: { burstS: 7, flapShare: 0.45 },
  eagle: { burstS: 23, flapShare: 0.08 },
};

/** A flat panel with a face up and a face down, so it shows from either side. */
function addPanel(kit, color, a, b, c, d) {
  addQuad(kit, color, a, b, c, d);
  addQuad(kit, color, a, d, c, b);
}

function addPanelTriangle(kit, color, a, b, c) {
  addTriangle(kit, color, a, b, c);
  addTriangle(kit, color, a, c, b);
}

/**
 * A point of the right wing, drawn flat at (x, z), bent into the pose: the inner wing hinges at
 * the body's side, the outer wing at the elbow. side -1 mirrors it to the left wing.
 */
function wingPoint(x, z, pose, side) {
  const s = SHAPE;
  if (z <= s.elbowZ) {
    const out = z - s.bodyHalf;
    return [x, out * Math.sin(pose.inner), side * (s.bodyHalf + out * Math.cos(pose.inner))];
  }
  const inner = s.elbowZ - s.bodyHalf;
  const outer = z - s.elbowZ;
  const angle = pose.inner + pose.outer;
  const y = inner * Math.sin(pose.inner) + outer * Math.sin(angle);
  const across = s.bodyHalf + inner * Math.cos(pose.inner) + outer * Math.cos(angle);
  return [x, y, side * across];
}

function addWing(kit, colors, side, pose) {
  const s = SHAPE;
  const along = 1 - s.tipShare;
  const bandZ = s.elbowZ + (s.tipZ - s.elbowZ) * along;
  const rootLead = wingPoint(s.rootLead, s.bodyHalf, pose, side);
  const rootTrail = wingPoint(s.rootTrail, s.bodyHalf, pose, side);
  const elbowLead = wingPoint(s.elbowLead, s.elbowZ, pose, side);
  const elbowTrail = wingPoint(s.elbowTrail, s.elbowZ, pose, side);
  const bandLead = wingPoint(s.elbowLead + (s.tipX - s.elbowLead) * along, bandZ, pose, side);
  const bandTrail = wingPoint(s.elbowTrail + (s.tipX - s.elbowTrail) * along, bandZ, pose, side);
  const tip = wingPoint(s.tipX, s.tipZ, pose, side);
  addPanel(kit, colors.wing, rootLead, rootTrail, elbowTrail, elbowLead);
  addPanel(kit, colors.wing, elbowLead, elbowTrail, bandTrail, bandLead);
  addPanelTriangle(kit, colors.tip, bandLead, bandTrail, tip);
}

function buildBird(pose) {
  const s = SHAPE;
  const colors = {
    body: linearColor(PAINT.body),
    wing: linearColor(PAINT.wing),
    tip: linearColor(PAINT.tip),
    beak: linearColor(PAINT.beak),
  };
  const kit = createKit();
  addBox(kit, colors.body, s.bodyBack, s.bodyFront, -s.bodyHalf, s.bodyHalf, -s.bodyHalf, s.bodyHalf);
  addTriangle(kit, colors.beak, [s.bodyFront, s.bodyHalf / 2, -s.bodyHalf / 2], [s.beakTip, 0, 0], [s.bodyFront, s.bodyHalf / 2, s.bodyHalf / 2]);
  addTriangle(kit, colors.beak, [s.bodyFront, -s.bodyHalf / 2, s.bodyHalf / 2], [s.beakTip, 0, 0], [s.bodyFront, -s.bodyHalf / 2, -s.bodyHalf / 2]);
  addPanel(kit, colors.body, [s.bodyBack, 0, -s.bodyHalf], [s.bodyBack, 0, s.bodyHalf], [s.tailBack, 0, s.tailHalf], [s.tailBack, 0, -s.tailHalf]);
  addWing(kit, colors, 1, pose);
  addWing(kit, colors, -1, pose);
  return buildGeometry(kit);
}

function fract(value) {
  return value - Math.floor(value);
}

/**
 * The birds' views. options: { world: sim.world, quality, capacity } (capacity: how many birds
 * may be drawn at once; more are left out). add(flock) / remove(flock) follow the model;
 * update(clockS) draws every bird of every flock the model is stepping (flock.active).
 */
export function createBirdViews(options) {
  const world = options.world;
  const capacity = options.capacity;
  const material = createPaintMaterial();
  const meshes = POSES.map(pose => {
    const mesh = new THREE.InstancedMesh(buildBird(pose), material, capacity);
    mesh.name = 'wildlife:birds';
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // the first setColorAt sizes the colour buffer by the count, so it comes before count = 0
    mesh.setColorAt(0, linearColor(TINT.gull));
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    // instances spread far from the mesh's origin: its own bounds say nothing about them
    mesh.frustumCulled = false;
    mesh.castShadow = options.quality !== 'fast';
    world.add(mesh);
    return mesh;
  });
  const tints = { gull: linearColor(TINT.gull), eagle: linearColor(TINT.eagle) };
  const shown = new Set();
  const place = new THREE.Object3D();
  place.rotation.order = 'YXZ';

  function add(flock) {
    shown.add(flock);
  }

  function remove(flock) {
    shown.delete(flock);
    // with nothing left (the setting turned Off), no further update clears the last frame's birds
    if (shown.size === 0) meshes.forEach(mesh => (mesh.count = 0));
  }

  function poseOf(flock, i, clockS) {
    const flap = FLAP[flock.species] || FLAP.gull;
    const seed = flock.seed[i];
    const flapping = fract(clockS / flap.burstS + seed) < flap.flapShare;
    if (!flapping) return POSE_GLIDE;
    const beat = fract(clockS * flock.config.flapHz + seed * BEAT.length);
    return BEAT[Math.floor(beat * BEAT.length)];
  }

  function drawBird(flock, i, clockS) {
    const mesh = meshes[poseOf(flock, i, clockS)];
    if (mesh.count >= capacity) return;
    place.position.set(flock.homeX + flock.x[i], flock.homeY + flock.y[i], flock.homeZ + flock.z[i]);
    place.rotation.set(flock.bank[i], -flock.course[i], 0);
    const span = flock.config.wingSpanM;
    place.scale.set(span, span, span);
    place.updateMatrix();
    mesh.setMatrixAt(mesh.count, place.matrix);
    mesh.setColorAt(mesh.count, tints[flock.species] || tints.gull);
    mesh.count++;
  }

  // the clock of the frame being drawn, so drawFlock can be handed to forEach as it is
  let drawClockS = 0;

  function drawFlock(flock) {
    if (!flock.active) return;
    for (let i = 0; i < flock.count; i++) drawBird(flock, i, drawClockS);
  }

  function update(clockS) {
    drawClockS = clockS;
    for (let i = 0; i < meshes.length; i++) meshes[i].count = 0;
    shown.forEach(drawFlock);
    for (let i = 0; i < meshes.length; i++) {
      meshes[i].instanceMatrix.needsUpdate = true;
      meshes[i].instanceColor.needsUpdate = true;
    }
  }

  function count() {
    return meshes.reduce((sum, mesh) => sum + mesh.count, 0);
  }

  return { add, remove, update, count };
}

/** Birds the view must be able to draw at once for the given caps (flocks of gulls, boat gulls, an eagle). */
export function birdCapacity(caps) {
  return caps.flock * Math.max(caps.gullsPerFlock, BOAT_GULLS.count);
}
