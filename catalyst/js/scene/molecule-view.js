// Draws molecules: ball-and-stick atoms with a coloured halo that says what kind it is.
// One view per molecule in the game; geometry and materials are shared between all of them.
import * as THREE from 'three';
import { molecule } from '../model/catalog.js';
import { STRUCTURES, ELEMENTS } from './structures.js';
import { glowTexture } from './textures.js';

const atomGeo = new THREE.SphereGeometry(1, 24, 16);
const bondGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 10, 1);
const hitGeo = new THREE.SphereGeometry(0.95, 8, 6);
const chargeGeo = new THREE.TorusGeometry(0.72, 0.022, 6, 48);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const bondMat = new THREE.MeshStandardMaterial({ color: 0xb8c4d4, roughness: 0.35, metalness: 0.2 });
/** How far each element's colour leans toward the molecule's key colour: carbons carry the
 *  identity (the colour coding players learn), oxygens stay recognisably red. */
const TINT = { C: 0.75, O: 0.3, H: 0.25, P: 0.15, N: 0.4 };
const atomMats = new Map();
function atomMaterial(kind, el) {
  const key = kind + ':' + el;
  if (!atomMats.has(key)) {
    const color = new THREE.Color(ELEMENTS[el].color).lerp(new THREE.Color(molecule(kind).color), TINT[el] ?? 0.4);
    atomMats.set(key, new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.2 }));
  }
  return atomMats.get(key);
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();

/** A three.js group for one molecule kind. `userData.parts` holds what the view animates. */
export function buildMolecule(kind) {
  const def = molecule(kind);
  const s = STRUCTURES[kind];
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  for (const [el, x, y, z] of s.atoms) {
    const m = new THREE.Mesh(atomGeo, atomMaterial(kind, el));
    m.position.set(x, y, z);
    m.scale.setScalar(ELEMENTS[el].r);
    body.add(m);
  }
  for (const [i, j] of s.bonds) {
    tmpA.set(s.atoms[i][1], s.atoms[i][2], s.atoms[i][3]);
    tmpB.set(s.atoms[j][1], s.atoms[j][2], s.atoms[j][3]);
    const bond = new THREE.Mesh(bondGeo, bondMat);
    bond.position.copy(tmpA).add(tmpB).multiplyScalar(0.5);
    bond.scale.set(1, tmpA.distanceTo(tmpB), 1);
    bond.quaternion.setFromUnitVectors(UP, tmpB.sub(tmpA).normalize());
    body.add(bond);
  }
  const haloMat = new THREE.SpriteMaterial({ map: glowTexture(), color: def.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0.75 });
  const halo = new THREE.Sprite(haloMat);
  halo.scale.setScalar(def.role === 'product' ? 1.4 : 2.1);
  halo.position.z = -0.25;
  group.add(halo);
  let charge = null;
  if (def.charge && def.role !== 'product') {
    charge = new THREE.Mesh(chargeGeo, new THREE.MeshBasicMaterial({ color: 0x8fa8ff, transparent: true, opacity: 0.8, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    group.add(charge);
  }
  const hit = new THREE.Mesh(hitGeo, hitMat);
  group.add(hit);
  const scale = def.role === 'product' ? 0.8 : 1.15;
  body.scale.setScalar(scale);
  group.userData.parts = { body, halo, haloMat, charge, hit, baseScale: scale, toxic: !!def.toxic, color: new THREE.Color(def.color) };
  return group;
}

/** Keeps the three.js groups in step with the game's molecules. */
export function createMoleculeLayer(scene, game) {
  const views = new Map();
  const root = new THREE.Group();
  scene.add(root);
  const hitTargets = [];

  function add(m) {
    const g = buildMolecule(m.kind);
    g.userData.id = m.id;
    g.userData.parts.hit.userData.id = m.id;
    g.userData.spin = new THREE.Vector3((m.phase % 1) - 0.5, ((m.phase * 3.1) % 1) - 0.5, ((m.phase * 7.3) % 1) - 0.5).multiplyScalar(0.8);
    g.position.set(m.pos.x, m.pos.y, m.pos.z);
    g.scale.setScalar(m.role === 'product' ? 1 : 0.01);
    root.add(g);
    views.set(m.id, g);
    hitTargets.push(g.userData.parts.hit);
  }

  function drop(m) {
    const g = views.get(m.id);
    if (!g) return;
    root.remove(g);
    g.userData.parts.haloMat.dispose();
    g.userData.parts.charge?.material.dispose();
    views.delete(m.id);
    const i = hitTargets.indexOf(g.userData.parts.hit);
    if (i >= 0) hitTargets.splice(i, 1);
  }

  game.on('spawn', add);
  game.on('remove', drop);

  function reset() {
    for (const m of [...views.keys()]) drop({ id: m });
    for (const m of game.state.molecules) add(m);
  }

  function update(dt, time, ui) {
    for (const m of game.state.molecules) {
      const g = views.get(m.id);
      if (!g) continue;
      const parts = g.userData.parts;
      // ease toward the model position; a held molecule follows the hand tightly
      const k = m.state === 'held' ? 1 : Math.min(1, dt * 20);
      g.position.x += (m.pos.x - g.position.x) * k;
      g.position.y += (m.pos.y - g.position.y) * k;
      g.position.z += (m.pos.z - g.position.z) * k;
      const grow = m.role === 'product' ? m.fade : 1;
      const target = grow * (m.id === ui.hoverId || m.state === 'held' ? 1.12 : 1);
      const s = g.scale.x + (target - g.scale.x) * Math.min(1, dt * 8);
      g.scale.setScalar(Math.max(0.001, s));
      // tumbling: free molecules tumble, held or bound ones settle facing the camera
      const settle = m.state === 'held' || m.state === 'docking' || m.state === 'cofactor';
      if (settle) {
        parts.body.rotation.x *= 1 - Math.min(1, dt * 10);
        parts.body.rotation.y *= 1 - Math.min(1, dt * 10);
        parts.body.rotation.z *= 1 - Math.min(1, dt * 10);
      } else {
        parts.body.rotation.x += g.userData.spin.x * dt;
        parts.body.rotation.y += g.userData.spin.y * dt;
        parts.body.rotation.z += g.userData.spin.z * dt * 0.5;
      }
      let glow = m.role === 'product' ? 0.5 * m.fade : 0.6 + 0.12 * Math.sin(time * 2 + m.phase);
      if (parts.toxic) glow = 0.55 + 0.35 * Math.max(0, Math.sin(time * 5 + m.phase));
      if (m.state === 'leaving') glow *= 0.5;
      if (m.id === ui.hoverId || m.state === 'held') glow += 0.3;
      parts.haloMat.opacity = glow;
      if (parts.charge) {
        parts.charge.rotation.z = time * 1.5 + m.phase;
        parts.charge.rotation.x = 0.6 * Math.sin(time * 0.7 + m.phase);
      }
    }
  }

  return { update, reset, views, hitTargets, root };
}
