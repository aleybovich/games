// Draws enzymes: a space-filling protein of two lobes around a cleft (like hexokinase), built
// procedurally from a folded chain of atoms. The lobes swing shut on a hinge when a substrate binds:
// that is the induced fit. The active site glows in its shape's outline (the "lock").
import * as THREE from 'three';
import { enzyme, molecule } from '../model/catalog.js';
import { SITE_OFFSET } from '../model/fit.js';
import { createRng } from '../model/rng.js';
import { pocketOutline } from './structures.js';
import { glowTexture } from './textures.js';

const LOBE = { atoms: 430, step: 0.3, center: [0.98, 0, -0.1], radii: [1.08, 1.42, 1.12] };
const HINGE_Z = -0.95;
const OPEN_ANGLE = 0.26;    // radians each lobe swings out when open
const CLOSED_ANGLE = -0.04;
const atomGeo = new THREE.IcosahedronGeometry(1, 2);
const ringGeo = new THREE.TorusGeometry(0.92, 0.028, 8, 72);
const slotGeo = new THREE.TorusGeometry(0.3, 0.025, 6, 32);

const COLORS = { match: new THREE.Color(0x4dffc3), mismatch: new THREE.Color(0xff8a3d), busy: new THREE.Color(0x8aa0b8) };

/** Atom centres of one lobe, as a folded random walk inside an ellipsoid, minus the cleft. */
export function foldLobe(seed, side) {
  const rng = createRng(seed);
  const [cx0, cy, cz] = LOBE.center;
  const cx = cx0 * side;
  const [rx, ry, rz] = LOBE.radii;
  const atoms = [];
  let p = [cx, cy - ry * 0.6, cz], dir = [0, 1, 0];
  let guard = 0;
  while (atoms.length < LOBE.atoms && guard++ < LOBE.atoms * 20) {
    // keep heading roughly the same way, with a random kink, and turn back at the ellipsoid wall
    const r = [rng() - 0.5, rng() - 0.5, rng() - 0.5];
    dir = norm([dir[0] * 0.55 + r[0], dir[1] * 0.55 + r[1], dir[2] * 0.55 + r[2]]);
    const q = [p[0] + dir[0] * LOBE.step, p[1] + dir[1] * LOBE.step, p[2] + dir[2] * LOBE.step];
    const e = ((q[0] - cx) / rx) ** 2 + ((q[1] - cy) / ry) ** 2 + ((q[2] - cz) / rz) ** 2;
    if (e > 1) { dir = norm([cx - p[0] + r[0], cy - p[1] + r[1], cz - p[2] + r[2]]); continue; }
    // the cleft: nothing in the gap between the lobes at the front
    if (Math.abs(q[0]) < 0.42 && q[2] > -0.35) continue;
    p = q;
    const depth = Math.sqrt(e);   // 0 at the core, 1 at the surface
    atoms.push({ x: q[0], y: q[1], z: q[2], depth, r: 0.23 + rng() * 0.07, t: atoms.length / LOBE.atoms });
  }
  return atoms;
}

function norm(v) { const d = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / d, v[1] / d, v[2] / d]; }

function buildLobe(def, seed, side) {
  const atoms = foldLobe(seed, side);
  const mat = new THREE.MeshPhysicalMaterial({
    roughness: 0.42, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.4,
    sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color(def.colors[1]),
    emissive: new THREE.Color(def.colors[0]), emissiveIntensity: 0.0,
  });
  const mesh = new THREE.InstancedMesh(atomGeo, mat, atoms.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const c0 = new THREE.Color(def.colors[0]), c1 = new THREE.Color(def.colors[1]), c = new THREE.Color();
  atoms.forEach((a, i) => {
    // positions relative to the hinge, so rotating the pivot swings the lobe
    p.set(a.x, a.y, a.z - HINGE_Z);
    s.setScalar(a.r);
    m4.compose(p, q, s);
    mesh.setMatrixAt(i, m4);
    // colour runs along the chain (like a ribbon diagram); buried atoms are darker, which reads as
    // ambient occlusion in the crevices
    c.copy(c0).lerp(c1, 0.5 + 0.5 * Math.sin(a.t * Math.PI * 3 + side));
    const shade = 0.35 + 0.65 * Math.min(1, a.depth * 1.1) ** 1.5;
    c.multiplyScalar(shade);
    mesh.setColorAt(i, c);
  });
  mesh.instanceMatrix.needsUpdate = true;
  const pivot = new THREE.Group();
  pivot.position.z = HINGE_Z;
  pivot.add(mesh);
  return { pivot, mesh, mat };
}

function buildOutline(shape, color) {
  const { points, closed } = pocketOutline(shape);
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
  const geo = new THREE.CylinderGeometry(0.045, 0.045, 1, 6, 1);
  const n = closed ? points.length : points.length - 1;
  const up = new THREE.Vector3(0, 1, 0), a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    a.set(points[i][0], points[i][1], 0);
    b.set(points[(i + 1) % points.length][0], points[(i + 1) % points.length][1], 0);
    const seg = new THREE.Mesh(geo, mat);
    seg.position.copy(a).add(b).multiplyScalar(0.5);
    seg.scale.set(1, a.distanceTo(b) + 0.03, 1);
    seg.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
    group.add(seg);
  }
  const dotGeo = new THREE.SphereGeometry(0.085, 10, 8);
  for (const [x, y] of points) {
    const dot = new THREE.Mesh(dotGeo, mat);
    dot.position.set(x, y, 0);
    group.add(dot);
  }
  return { group, mat };
}

export function buildEnzyme(kind, seed) {
  const def = enzyme(kind);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const left = buildLobe(def, seed, -1);
  const right = buildLobe(def, seed + 101, 1);
  body.add(left.pivot, right.pivot);

  const site = new THREE.Group();
  site.position.set(SITE_OFFSET.x, SITE_OFFSET.y, SITE_OFFSET.z);
  root.add(site);
  const substrateKind = Object.keys(KEY_BY_SHAPE).find(k => KEY_BY_SHAPE[k] === def.site.shape);
  const keyColor = new THREE.Color(substrateKind ? molecule(substrateKind).color : def.colors[1]);
  const outline = buildOutline(def.site.shape, keyColor);
  outline.group.position.z = 0.05;
  outline.group.traverse(o => { o.renderOrder = 10; });
  site.add(outline.group);
  const ringMat = new THREE.MeshBasicMaterial({ color: keyColor, transparent: true, opacity: 0.6, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.renderOrder = 10;
  site.add(ring);
  const glowMat = new THREE.SpriteMaterial({ map: glowTexture(), color: keyColor, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0.5 });
  const glow = new THREE.Sprite(glowMat);
  glow.scale.setScalar(2.0);
  glow.position.z = -0.45;
  site.add(glow);
  // charged pockets show a second, finer ring (the charge the substrate must match)
  let chargeRing = null;
  if (def.site.charge) {
    chargeRing = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.016, 6, 64), new THREE.MeshBasicMaterial({ color: 0x8fa8ff, transparent: true, opacity: 0.7, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    site.add(chargeRing);
  }
  // the ATP slot, beside the pocket, only on enzymes that need one this wave
  const slotMat = new THREE.MeshBasicMaterial({ color: molecule('atp').color, transparent: true, opacity: 0.8, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false });
  const slot = new THREE.Mesh(slotGeo, slotMat);
  slot.position.set(0.55, -0.45, -0.1);
  slot.visible = false;
  site.add(slot);

  root.userData.parts = { body, left, right, site, outline, ring, ringMat, glow, glowMat, chargeRing, slot, slotMat, keyColor };
  return root;
}

/** Which substrate's colour lights each pocket shape. */
const KEY_BY_SHAPE = { glucose: 'hex', peroxide: 'pair', pyruvate: 'tri' };

/** Keeps the enzyme views in step with the game. `ui.preview` says what the held molecule would do. */
export function createEnzymeLayer(scene, game) {
  const views = new Map();
  const root = new THREE.Group();
  scene.add(root);
  const tmpColor = new THREE.Color();

  function reset() {
    for (const g of views.values()) {
      root.remove(g);
      g.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
    }
    views.clear();
    game.state.enzymes.forEach((enz, i) => {
      const g = buildEnzyme(enz.kind, 1000 + i * 37 + enz.kind.length);
      g.userData.id = enz.id;
      root.add(g);
      views.set(enz.id, g);
    });
  }

  const flashes = new Map();
  game.on('convert', ({ enzyme: enz }) => flashes.set(enz.id, 1));

  function update(dt, time, ui) {
    for (const enz of game.state.enzymes) {
      const g = views.get(enz.id);
      if (!g) continue;
      const P = g.userData.parts;
      g.position.set(enz.pos.x, enz.pos.y, enz.pos.z);
      // induced fit: the lobes swing on the hinge from open to closed
      const angle = OPEN_ANGLE + (CLOSED_ANGLE - OPEN_ANGLE) * enz.closed;
      const breathe = Math.sin(time * 1.3 + enz.id) * 0.015;
      P.left.pivot.rotation.y = -(angle + breathe);
      P.right.pivot.rotation.y = angle + breathe;
      // while catalysing, the protein strains: a fast small tremble and a warm glow
      const straining = enz.phase === 'catalyzing';
      P.body.position.x = straining ? Math.sin(time * 60) * 0.012 : 0;
      P.body.rotation.z = Math.sin(time * 0.4 + enz.id) * 0.03;
      const flash = flashes.get(enz.id) || 0;
      if (flash > 0) flashes.set(enz.id, Math.max(0, flash - dt * 1.6));
      const emissive = (straining ? 0.12 + 0.08 * Math.sin(time * 14) : 0) + flash * 0.35;
      P.left.mat.emissiveIntensity = P.right.mat.emissiveIntensity = emissive;

      // the lock ring: soft pulse when idle; green when the held molecule fits, amber when not
      const pv = ui.preview && ui.preview.enzymeId === enz.id ? ui.preview : null;
      let ringOpacity = 0.35 + 0.2 * Math.sin(time * 2.4 + enz.id);
      let ringScale = 1;
      tmpColor.copy(P.keyColor);
      if (enz.phase !== 'open') { tmpColor.copy(COLORS.busy); ringOpacity = 0.15; }
      if (pv) {
        const near = 1 - Math.min(1, pv.dist / 3.4);
        if (pv.fit.ok) {
          tmpColor.copy(COLORS.match);
          ringOpacity = 0.6 + 0.4 * near;
          ringScale = 1 + 0.12 * near + 0.04 * Math.sin(time * 10);
        } else if (pv.fit.reason !== 'busy') {
          tmpColor.copy(COLORS.mismatch);
          ringOpacity = 0.4 + 0.5 * near * (0.5 + 0.5 * Math.sin(time * 16));
          ringScale = 1 - 0.06 * near;
        }
      }
      P.ringMat.color.lerp(tmpColor, Math.min(1, dt * 10));
      P.ringMat.opacity = ringOpacity;
      P.ring.scale.setScalar(P.ring.scale.x + (ringScale - P.ring.scale.x) * Math.min(1, dt * 12));
      P.ring.rotation.z += dt * 0.4;
      P.outline.mat.opacity = enz.phase === 'open' ? 0.65 + 0.25 * Math.sin(time * 2.4 + enz.id) : 0.2;
      P.glowMat.opacity = (enz.phase === 'open' ? 0.45 : 0.2) + (straining ? 0.3 : 0) + flash * 0.6;
      if (P.chargeRing) P.chargeRing.rotation.z = -time * 0.8;
      P.slot.visible = enz.needsCofactor;
      P.slotMat.opacity = enz.cofactorLoaded ? 1 : 0.35 + 0.3 * Math.sin(time * 4);
    }
  }

  return { update, reset, views, root };
}
