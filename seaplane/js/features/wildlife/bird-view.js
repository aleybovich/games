// Birds as drawn: a gull is a small white body with grey wings and black tips; an eagle is the
// same shape larger and tinted dark brown. Every bird of every flock is an instance of one of
// three meshes, one per wing pose (up, gliding, down), so all birds cost three draw calls. A
// gull flaps in bursts and glides between them; an eagle mostly soars. Wings bank with the turn.
// Model space here: the beak toward +x, the right wing toward +z, one metre of span.
import { BOAT_GULLS } from './config.js';
import { addBox, addQuad, addTriangle, buildShape, createKit, createPaintMaterial } from './geometry-kit.js';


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
    body: lin(PAINT.body),
    wing: lin(PAINT.wing),
    tip: lin(PAINT.tip),
    beak: lin(PAINT.beak),
  };
  const kit = createKit();
  addBox(kit, colors.body, s.bodyBack, s.bodyFront, -s.bodyHalf, s.bodyHalf, -s.bodyHalf, s.bodyHalf);
  addTriangle(kit, colors.beak, [s.bodyFront, s.bodyHalf / 2, -s.bodyHalf / 2], [s.beakTip, 0, 0], [s.bodyFront, s.bodyHalf / 2, s.bodyHalf / 2]);
  addTriangle(kit, colors.beak, [s.bodyFront, -s.bodyHalf / 2, s.bodyHalf / 2], [s.beakTip, 0, 0], [s.bodyFront, -s.bodyHalf / 2, -s.bodyHalf / 2]);
  addPanel(kit, colors.body, [s.bodyBack, 0, -s.bodyHalf], [s.bodyBack, 0, s.bodyHalf], [s.tailBack, 0, s.tailHalf], [s.tailBack, 0, -s.tailHalf]);
  addWing(kit, colors, 1, pose);
  addWing(kit, colors, -1, pose);
  return buildShape(kit);
}

const NOWHERE = { min: { x: -1, y: -1, z: -1 }, max: { x: 1, y: 1, z: 1 } };

/** Draws the first `count` instances of a mesh of birds. */
function show(mesh, count) {
  mesh.birds = count;
  mesh.setEnabled(count > 0);
  if (count > 0) mesh.thinInstanceCount = count;
  return mesh;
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
  const capacity = options.capacity;
  const material = createPaintMaterial();
  const meshes = POSES.map(pose => {
    const mesh = addMesh(buildBird(pose), material, null, { name: 'wildlife:birds', cast: options.quality !== 'fast' });
    setInstances(mesh, new Float32Array(capacity * 16), new Float32Array(capacity * 4).fill(1), { fixed: false, bounds: NOWHERE });
    mesh.alwaysSelectAsActiveMesh = true; // the birds are far from the mesh's own place
    return show(mesh, 0);
  });
  const tints = { gull: lin(TINT.gull), eagle: lin(TINT.eagle) };
  const shown = new Set();
  const turn = new BABYLON.Quaternion();

  function add(flock) {
    shown.add(flock);
  }

  function remove(flock) {
    shown.delete(flock);
    // with nothing left (the setting turned Off), no further update clears the last frame's birds
    if (shown.size === 0) meshes.forEach(mesh => show(mesh, 0));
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
    if (mesh.birds >= capacity) return;
    BABYLON.Quaternion.RotationYawPitchRollToRef(-flock.course[i], flock.bank[i], 0, turn);
    const span = flock.config.wingSpanM;
    writeInstance(
      mesh.instances.matrices, mesh.birds, flock.homeX + flock.x[i], flock.homeY + flock.y[i], flock.homeZ + flock.z[i],
      turn.x, turn.y, turn.z, turn.w, span, span, span,
    );
    (tints[flock.species] || tints.gull).toArray(mesh.instances.colors, mesh.birds * 4);
    mesh.birds++;
  }

  // the clock of the frame being drawn, so drawFlock can be handed to forEach as it is
  let drawClockS = 0;

  function drawFlock(flock) {
    if (!flock.active) return;
    for (let i = 0; i < flock.count; i++) drawBird(flock, i, drawClockS);
  }

  function update(clockS) {
    drawClockS = clockS;
    for (const mesh of meshes) mesh.birds = 0;
    shown.forEach(drawFlock);
    for (const mesh of meshes) {
      show(mesh, mesh.birds);
      if (mesh.birds === 0) continue;
      mesh.thinInstanceBufferUpdated('matrix');
      mesh.thinInstanceBufferUpdated('color');
    }
  }

  /** A bird that is never shown, for sim.world.warmUp. */
  function warmUpObjects() {
    const mesh = addMesh(buildBird(POSES[0]), material, null, { name: 'wildlife:birds', cast: options.quality !== 'fast' });
    const { matrices } = setInstances(mesh, new Float32Array(16), new Float32Array(4).fill(1), { fixed: true, bounds: NOWHERE }).instances;
    writeInstance(matrices, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1);
    return [mesh];
  }

  function count() {
    return meshes.reduce((sum, mesh) => sum + mesh.birds, 0);
  }

  return { add, remove, update, count, warmUpObjects };
}

/** Birds the view must be able to draw at once for the given caps (flocks of gulls, boat gulls, an eagle). */
export function birdCapacity(caps) {
  return caps.flock * Math.max(caps.gullsPerFlock, BOAT_GULLS.count);
}
