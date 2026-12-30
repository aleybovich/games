// A thing with joints, drawn in one call: a truck with its doors and wheels, a person, anything a module describes
// with JOINTS, POINTS and build(add) (docs/ARCHITECTURE.md, "Actors"). Its parts become one skinned mesh in which
// every corner follows one joint; the material is shared by all of them and lit like the other vehicles. An
// actor's joints are turned in its own frame and only the mesh stands in the world, so nothing shakes far from the
// middle of the map.
import { THREE } from './three.js';
import { lin } from './models-kit.js';
import { withBounce } from './models-paint.js';

const SIDES = 8;                      // of a round bar
const MATT = 0.78, SHINE = 0.12;      // how rough paint is, and glass
/** Whose lamps burn how: the crew's own (the fuel truck and what comes with it), and the vehicles in the field. */
const GLOWS = { crew: { value: new THREE.Vector3(1, 1, 0) }, field: { value: new THREE.Vector3(1, 1, 0) } };

const paints = {};
/** The material, one for each of GLOWS (the same shader): vertex colours; aLook says how much a corner shines (x), glows (y), and glows by turns (z). */
function actorPaint(whose) {
  if (paints[whose]) return paints[whose];
  const uGlow = GLOWS[whose], paint = paints[whose] = withBounce(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: MATT, metalness: 0.02 }), shader => {
    shader.uniforms.uGlow = uGlow;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aLook;varying vec3 vLook;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLook=aLook;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uGlow;varying vec3 vLook;')
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,${SHINE.toFixed(2)},vLook.x);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vColor.rgb*(vLook.y*mix(uGlow.x,uGlow.y,vLook.z)+uGlow.z);');
  });
  paint.customProgramCacheKey = () => 'actor';
  return paint;
}
/** How bright the lamps are now: the steady ones, and those that go on and off (a beacon). work: how much of their own colour shows without any light. */
export function glowActors(steady, turning, work = 0, whose = 'crew') { GLOWS[whose].value.set(steady, turning, work); }

/* ---------- from parts to one geometry ---------- */

/** What a module's build() writes into: joint(name) says which joint the parts after it hang on. */
function recorder(order, faces) {
  let joint = 0;
  const face = (colour, tag, ...points) => { faces.push({ colour, tag, joint, points }); };
  const prism = (colour, tag, a, b) => {
    face(colour, tag, ...a.slice().reverse());
    face(colour, tag, ...b);
    for (let i = 0; i < a.length; i++) { const j = (i + 1) % a.length; face(colour, tag, a[i], a[j], b[j], b[i]); }
  };
  return {
    joint(name) { joint = name === null ? 0 : order.indexOf(name) + 1; },
    face,
    box(x, y, z, w, h, d, colour, tag = 'body', yaw = 0) {
      const cos = Math.cos(yaw), sin = Math.sin(yaw);
      const ring = end => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
        const px = u * w / 2, pz = end * d / 2;
        return [x + px * cos + pz * sin, y + v * h / 2, z - px * sin + pz * cos];
      });
      prism(colour, tag, ring(-1), ring(1));
    },
    cyl(ax, ay, az, bx, by, bz, radius, colour, tag = 'body') {
      const n = new THREE.Vector3(bx - ax, by - ay, bz - az).normalize();
      const u = new THREE.Vector3().crossVectors(n, Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
      const v = new THREE.Vector3().crossVectors(n, u);
      const ring = (x, y, z) => Array.from({ length: SIDES }, (_, i) => {
        const c = radius * Math.cos(i * 2 * Math.PI / SIDES), s = radius * Math.sin(i * 2 * Math.PI / SIDES);
        return [x + u.x * c + v.x * s, y + u.y * c + v.y * s, z + u.z * c + v.z * s];
      });
      prism(colour, tag, ring(ax, ay, az), ring(bx, by, bz));
    },
  };
}
/** An empty geometry for `count` corners with everything the material reads. */
function blank(count) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aLook', new THREE.BufferAttribute(new Uint8Array(count * 4), 4, true));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(count * 4), 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(count * 4), 4, true));
  const weight = geometry.attributes.skinWeight;
  for (let i = 0; i < count; i++) weight.setX(i, 1);
  return geometry;
}
/** What a module builds: every flat face as { colour, tag, joint (0: fixed, else 1 + its place in `order`), points }, in the module's own space (+z the front). */
export function facesOf(module, options, order = Object.keys(module.JOINTS)) {
  const faces = [];
  module.build(recorder(order, faces), options);
  return faces;
}
/** What a module builds as one geometry, to be shared by every rig of that module. turning: the joints whose lamps go on and off; repaint: colour -> the colour to have instead. */
export function actorGeometry(module, options, turning = [], repaint = {}) {
  const order = Object.keys(module.JOINTS), blinks = new Set(turning);
  const faces = facesOf(module, options, order);
  let count = 0;
  for (const face of faces) count += (face.points.length - 2) * 3;
  const geometry = blank(count), { position, normal, color, aLook, skinIndex } = geometry.attributes;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3(), colours = new Map();
  let at = 0;
  for (const { colour, tag, joint, points } of faces) {
    const [p, q, r] = points;
    a.set(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    b.set(r[0] - p[0], r[1] - p[1], r[2] - p[2]);
    n.crossVectors(a, b).normalize();
    if (!colours.has(colour)) colours.set(colour, lin(repaint[colour] || colour));
    const light = colours.get(colour), beacon = blinks.has(order[joint - 1]);
    for (let i = 2; i < points.length; i++) {
      for (const corner of [p, points[i - 1], points[i]]) {
        position.setXYZ(at, corner[0], corner[1], corner[2]);
        normal.setXYZ(at, n.x, n.y, n.z);
        color.setXYZ(at, light[0], light[1], light[2]);
        aLook.setXYZ(at, tag === 'glass' ? 1 : 0, tag === 'light' ? 1 : 0, tag === 'light' && beacon ? 1 : 0);
        skinIndex.setX(at, joint);
        at++;
      }
    }
  }
  return geometry;
}

/* ---------- actors ---------- */

const NOWHERE = new THREE.Matrix4();
function skinned(geometry, bones, inverses, reachM, whose = 'crew') {
  const mesh = new THREE.SkinnedMesh(geometry, actorPaint(whose));
  mesh.bindMode = THREE.DetachedBindMode;               // the bones are in the actor's own frame, not the world's
  mesh.bind(new THREE.Skeleton(bones, inverses), NOWHERE);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), reachM);
  if (!geometry.boundingSphere) geometry.boundingSphere = mesh.boundingSphere;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.rotation.order = 'YXZ';
  mesh.visible = false;
  return mesh;
}
/**
 * An actor made from a module of parts. options go to its build(); reachM: nothing of it is ever farther than this
 * from a point a metre over its origin; turning: the joints whose lamps go on and off. Returns
 *   mesh        to add to the scene and stand somewhere (it faces its own +z, as the module has it)
 *   joints      name -> the joint, whose `rotation` is set (x y z, in the module's order)
 *   settle()    after the rotations are set, before asking for points
 *   point(name, out)   one of the module's POINTS, in the actor's own frame
 *   at(joint, out)     any place given at rest in that joint's keeping, moved to where the joint has it
 *   triangles
 */
export function makeActor(module, options = {}, { reachM = 6, turning = [] } = {}) {
  const geometry = actorGeometry(module, options, turning);
  return Object.assign(makeRig(module, geometry, reachM), { triangles: geometry.attributes.position.count / 3 });
}
/** The same with a geometry that is already there (actorGeometry), and may be shared: only the joints are its own. whose: one of GLOWS. */
export function makeRig(module, geometry, reachM, whose = 'crew') {
  const order = Object.keys(module.JOINTS), root = new THREE.Bone(), joints = {}, bones = [root], inverses = [new THREE.Matrix4()];
  for (const name of order) {
    const { parent, at } = module.JOINTS[name], bone = new THREE.Bone(), from = parent ? module.JOINTS[parent].at : [0, 0, 0];
    bone.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    bone.rotation.order = 'ZYX';
    joints[name] = bone;
    bones.push(bone);
    inverses.push(new THREE.Matrix4().makeTranslation(-at[0], -at[1], -at[2]));
  }
  for (const name of order) (joints[module.JOINTS[name].parent] || root).add(joints[name]);
  const actor = {
    mesh: skinned(geometry, bones, inverses, reachM, whose), joints,
    settle() { root.updateMatrixWorld(true); },
    at(joint, out) {
      if (!joint) return out;
      const { at } = module.JOINTS[joint];
      out.x -= at[0]; out.y -= at[1]; out.z -= at[2];
      return out.applyMatrix4(joints[joint].matrixWorld);
    },
    point(name, out) { const { joint, at } = module.POINTS[name]; return actor.at(joint, out.set(at[0], at[1], at[2])); },
  };
  actor.settle();
  return actor;
}

/* ---------- a hose ---------- */

const ROUND = 7;
/**
 * A tube through points that change every frame, drawn as an actor is. path: Float32Array of x y z in the mesh's own
 * frame, filled by the caller; update() then lays the tube along it.
 */
export function makeHose(points, radius, colour, reachM) {
  const geometry = blank(points * ROUND), path = new Float32Array(points * 3), light = lin(colour);
  const { position, normal, color } = geometry.attributes, index = [];
  for (let i = 0; i < points; i++) for (let k = 0; k < ROUND; k++) {
    color.setXYZ(i * ROUND + k, light[0], light[1], light[2]);
    if (i === points - 1) continue;
    const a = i * ROUND + k, b = i * ROUND + (k + 1) % ROUND;
    index.push(a, b, b + ROUND, a, b + ROUND, a + ROUND);
  }
  geometry.setIndex(index);
  position.setUsage(THREE.DynamicDrawUsage);
  normal.setUsage(THREE.DynamicDrawUsage);
  const mesh = skinned(geometry, [new THREE.Bone()], [new THREE.Matrix4()], reachM);
  const cos = Array.from({ length: ROUND }, (_, k) => Math.cos(k / ROUND * 2 * Math.PI)), sin = Array.from({ length: ROUND }, (_, k) => Math.sin(k / ROUND * 2 * Math.PI));
  function update() {
    const p = position.array, n = normal.array;
    let ux = 1, uy = 0, uz = 0;
    for (let i = 0; i < points; i++) {
      const a = Math.max(0, i - 1) * 3, b = Math.min(points - 1, i + 1) * 3;
      let tx = path[b] - path[a], ty = path[b + 1] - path[a + 1], tz = path[b + 2] - path[a + 2];
      const length = Math.hypot(tx, ty, tz) || 1;
      tx /= length; ty /= length; tz /= length;
      // the side of the last ring, made square to the new direction: the tube never twists
      const along = ux * tx + uy * ty + uz * tz;
      ux -= tx * along; uy -= ty * along; uz -= tz * along;
      let size = Math.hypot(ux, uy, uz);
      if (size < 1e-3) { ux = tz; uy = 0; uz = -tx; size = Math.hypot(ux, uz); if (size < 1e-3) { ux = 1; uz = 0; size = 1; } }
      ux /= size; uy /= size; uz /= size;
      const vx = ty * uz - tz * uy, vy = tz * ux - tx * uz, vz = tx * uy - ty * ux;
      for (let k = 0; k < ROUND; k++) {
        const at = (i * ROUND + k) * 3, nx = ux * cos[k] + vx * sin[k], ny = uy * cos[k] + vy * sin[k], nz = uz * cos[k] + vz * sin[k];
        n[at] = nx; n[at + 1] = ny; n[at + 2] = nz;
        p[at] = path[i * 3] + nx * radius; p[at + 1] = path[i * 3 + 1] + ny * radius; p[at + 2] = path[i * 3 + 2] + nz * radius;
      }
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
  }
  return { mesh, path, update, triangles: index.length / 3 };
}
