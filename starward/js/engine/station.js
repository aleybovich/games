// The orbital stations. Three kinds share one hub and docking port (see model/station-model.js for the numbers):
// a bare spindle depot, the classic habitat ring, and the twin-ringed citadel of rich high-tech systems.
import { THREE, TAU, Z_AXIS } from './three.js';
import { plating, boxUV, glowSprite } from './textures.js';
import { PORT_RADIUS, RING_RADIUS, STATION_KINDS } from '../model/station-model.js';

const PLATE_SCALE = 0.011;
const APPROACH_LIGHTS = 9;

function metal(color, options = {}) {
  const plates = plating('station');
  return new THREE.MeshStandardMaterial({ color, metalness: 0.78, roughness: 0.6, flatShading: true, map: plates.map, bumpMap: plates.bumpMap, bumpScale: 1.1, roughnessMap: plates.roughnessMap, envMapIntensity: 1.2, ...options });
}
const hdr = (hex, gain) => new THREE.Color(hex).multiplyScalar(gain);

let hangar = null;
/** The back wall of every docking bay: a lit hangar seen down the tunnel. Painted once. */
function hangarTexture() {
  if (hangar) return hangar;
  const size = 256, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const glow = g.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
  glow.addColorStop(0, '#31506a'); glow.addColorStop(0.55, '#101b26'); glow.addColorStop(1, '#05080c');
  g.fillStyle = glow; g.fillRect(0, 0, size, size);
  // the inner lock: a bright slot with door seams
  g.fillStyle = '#cfefff'; g.fillRect(78, 112, 100, 32);
  g.fillStyle = '#0a1218'; for (let x = 78; x <= 178; x += 25) g.fillRect(x - 1, 112, 2, 32);
  g.fillStyle = '#ffb04a'; g.fillRect(70, 104, 116, 3); g.fillRect(70, 149, 116, 3);
  // landing lights and deck markings
  for (let ring = 0; ring < 3; ring++) {
    const r = 62 + ring * 24, count = 12 + ring * 8;
    for (let k = 0; k < count; k++) {
      const a = k / count * Math.PI * 2;
      g.fillStyle = ring === 1 ? '#7af5e4' : '#ffe2b0';
      g.fillRect(size / 2 + Math.cos(a) * r - 1.5, size / 2 + Math.sin(a) * r - 1.5, 3, 3);
    }
  }
  g.strokeStyle = 'rgba(122,245,228,.35)'; g.lineWidth = 1.5;
  for (const r of [50, 98]) { g.beginPath(); g.arc(size / 2, size / 2, r, 0, Math.PI * 2); g.stroke(); }
  hangar = new THREE.CanvasTexture(canvas);
  hangar.encoding = THREE.sRGBEncoding;
  return hangar;
}

/** Builds a station at `pos` whose port faces along `axis`. `kind`: 'spindle' | 'ring' | 'citadel'. */
export function buildStation(pos, axis, rand, kind = 'ring') {
  const root = new THREE.Group();
  root.position.copy(pos);
  root.quaternion.setFromUnitVectors(Z_AXIS, axis);
  const spin = new THREE.Group();
  root.add(spin);
  const hull = metal(0x9aa3ae);
  const smoothHull = metal(0x9aa3ae, { flatShading: false });
  const dark = metal(0x3a414b, { roughness: 0.75 });
  const accent = metal(new THREE.Color().setHSL(rand(), 0.62, 0.48), { metalness: 0.5 });
  const part = (geometry, material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geometry.attributes.uv && geometry.userData.plated ? geometry : plated(geometry), material);
    mesh.position.set(x, y, z);
    spin.add(mesh);
    return mesh;
  };
  const plated = geometry => { const g = boxUV(geometry, PLATE_SCALE); g.userData.plated = true; return g; };
  const raw = (geometry, material, x = 0, y = 0, z = 0) => { const mesh = new THREE.Mesh(geometry, material); mesh.position.set(x, y, z); spin.add(mesh); return mesh; };
  const alongZ = geometry => { geometry.rotateX(Math.PI / 2); return geometry; };

  // hub: one lathed shell with a real hole in its front face, so the bay behind it is open to space
  const shell = [[0, -150], [132, -150], [119, 148], [98, 178], [PORT_RADIUS + 3, 178], [PORT_RADIUS, 171]].map(([r, z]) => new THREE.Vector2(r, z));
  part(alongZ(new THREE.LatheGeometry(shell, 28)), metal(0x9aa3ae, { side: THREE.DoubleSide }));
  // the bay: dark walls, light strips, hoops of amber, and a lit hangar at the back
  const wall = plated(alongZ(new THREE.CylinderGeometry(PORT_RADIUS, PORT_RADIUS, 112, 28, 1, true)));
  raw(wall, metal(0x4a525c, { side: THREE.BackSide, flatShading: false, roughness: 0.5 }), 0, 0, 116);
  raw(new THREE.CircleGeometry(PORT_RADIUS, 40), new THREE.MeshBasicMaterial({ map: hangarTexture(), color: hdr(0xffffff, 1.1) }), 0, 0, 61);
  raw(new THREE.TorusGeometry(PORT_RADIUS + 4, 2.2, 8, 56), new THREE.MeshBasicMaterial({ color: hdr(0x7af5e4, 1.25) }), 0, 0, 179);
  const amber = new THREE.MeshBasicMaterial({ color: hdr(0xffb04a, 1.1) });
  for (let z = 80; z <= 160; z += 40) raw(new THREE.TorusGeometry(PORT_RADIUS - 1.5, 1.1, 4, 48), amber, 0, 0, z);
  const strip = new THREE.MeshBasicMaterial({ color: hdr(0xd8f4ff, 1.05) });
  for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; const m = raw(new THREE.BoxGeometry(2.4, 1, 104), strip, Math.cos(a) * (PORT_RADIUS - 1), Math.sin(a) * (PORT_RADIUS - 1), 116); m.rotation.z = a + Math.PI / 2; }
  // the bay lights spill onto whatever flies in
  const bayLight = new THREE.PointLight(0xbfe9ff, 0.5, 380, 1.4);
  bayLight.position.set(0, 0, 120);
  spin.add(bayLight);
  part(alongZ(new THREE.CylinderGeometry(60, 118, 90, 14)).rotateX(Math.PI), dark, 0, 0, -195);
  // hub windows
  const warm = new THREE.MeshBasicMaterial({ color: hdr(0xffd9a0, 1.35) });
  const hubWindows = new THREE.InstancedMesh(new THREE.BoxGeometry(5, 2.2, 9), warm, 90);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 90; i++) {
    const a = Math.floor(rand() * 40) / 40 * TAU, z = -130 + Math.floor(rand() * 12) * 22;
    const radius = 119 + (132 - 119) * (0.5 - z / 300) + 0.8;
    dummy.position.set(Math.cos(a) * radius, Math.sin(a) * radius, z); dummy.rotation.set(0, 0, a + Math.PI / 2); dummy.updateMatrix();
    hubWindows.setMatrixAt(i, dummy.matrix);
  }
  spin.add(hubWindows);

  const shape = STATION_KINDS[kind] || STATION_KINDS.ring;
  for (const [index, ring] of shape.rings.entries()) {
    raw(boxUV(new THREE.TorusGeometry(ring.r, ring.tube * 0.86, 18, 120), PLATE_SCALE, true), smoothHull, 0, 0, ring.z);
    raw(new THREE.TorusGeometry(ring.r + ring.tube * 0.9, 4, 6, 72), accent, 0, 0, ring.z);
    const spokes = index === 0 ? 4 : 3;
    for (let k = 0; k < spokes; k++) {
      const a = k / spokes * TAU + (index ? 0.5 : Math.PI / 4);
      const length = ring.r - 120;
      const spoke = part(new THREE.BoxGeometry(22, length, 26), dark, Math.cos(a) * (120 + length / 2), Math.sin(a) * (120 + length / 2), ring.z);
      spoke.rotation.z = a + Math.PI / 2;
    }
    // habitat windows around the rim, inside and out
    const count = Math.round(ring.r * 1.3);
    const windows = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 5, 2.6), warm, count);
    for (let i = 0; i < count; i++) {
      const a = i / count * TAU + (rand() - 0.5) * 0.02;
      const outer = rand() < 0.6;
      const radius = ring.r + (outer ? 1 : -1) * ring.tube * 0.83;
      dummy.position.set(Math.cos(a) * radius, Math.sin(a) * radius, ring.z + (Math.floor(rand() * 5) - 2) * ring.tube * 0.17);
      dummy.rotation.set(0, 0, a); dummy.updateMatrix();
      windows.setMatrixAt(i, dummy.matrix);
    }
    spin.add(windows);
  }

  const panel = new THREE.MeshStandardMaterial({ color: 0x15296a, metalness: 0.95, roughness: 0.22, emissive: 0x0a1638, flatShading: true, envMapIntensity: 2.2 });
  if (kind === 'spindle') {
    // a truss spine of cargo drums, with solar wings at the far end
    const spine = shape.spine;
    part(alongZ(new THREE.CylinderGeometry(16, 16, -spine.z0 - 150, 8)), dark, 0, 0, (spine.z0 - 150) / 2);
    const drums = [metal(0xb5532c), metal(0x3f7f8f), metal(0xb9a04a), metal(0x7c838d)];
    for (let row = 0; row < 4; row++) for (let k = 0; k < 4; k++) {
      const a = k / 4 * TAU + row * 0.4;
      part(alongZ(new THREE.CylinderGeometry(24, 24, 96, 10)), drums[(row + k) % 4], Math.cos(a) * 46, Math.sin(a) * 46, -230 - row * 118);
    }
    for (const a of [0, Math.PI / 2]) { const wing = raw(new THREE.BoxGeometry(620, 3, 120), panel, 0, 0, spine.z0 + 60); wing.rotation.z = a; }
    part(alongZ(new THREE.CylinderGeometry(30, 46, 60, 10)), hull, 0, 0, spine.z0 + 10);
  } else {
    part(alongZ(new THREE.CylinderGeometry(4, 4, 260, 6)), hull, 0, 0, -340);
    raw(new THREE.BoxGeometry(560, 3, 110), panel, 0, 0, -260);
    raw(new THREE.BoxGeometry(3, 560, 110), panel, 0, 0, -260);
    const dish = raw(new THREE.SphereGeometry(46, 16, 8, 0, TAU, 0, 1.1), metal(0xd8dde4, { side: THREE.DoubleSide }), 0, 0, -470);
    dish.rotation.x = -Math.PI / 2;
  }
  if (kind === 'citadel') {
    // towers standing on the main ring, each with a beacon
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * TAU;
      const tower = part(new THREE.BoxGeometry(34, 34, 150), hull, Math.cos(a) * RING_RADIUS, Math.sin(a) * RING_RADIUS, 70);
      tower.rotation.z = a;
      const tip = glowSprite(hdr(k % 2 ? 0xff5040 : 0x7af5e4, 1.6), 46, 1);
      tip.position.set(Math.cos(a) * RING_RADIUS, Math.sin(a) * RING_RADIUS, 152);
      spin.add(tip);
    }
  }

  // port beacons and the approach lane: pairs of lights that chase toward the port
  const beaconRed = glowSprite(hdr(0xff3b3b, 1.8), 46, 1), beaconGreen = glowSprite(hdr(0x3bff7a, 1.8), 46, 1);
  beaconRed.position.set(-92, 0, 180); beaconGreen.position.set(92, 0, 180);
  spin.add(beaconRed, beaconGreen);
  const lane = [];
  for (let k = 0; k < APPROACH_LIGHTS; k++) {
    const z = 420 + k * 330;
    const pair = [glowSprite(hdr(0x7af5e4, 1.5), 34, 1), glowSprite(hdr(0x7af5e4, 1.5), 34, 1)];
    pair[0].position.set(-110, 0, z); pair[1].position.set(110, 0, z);
    root.add(pair[0], pair[1]);
    lane.push(pair);
  }

  const q = root.quaternion.clone();
  return {
    root, spin, kind, pos: pos.clone(), axis: axis.clone(), q, qInv: q.clone().invert(),
    update(dt, time) {
      spin.rotation.z += dt * 0.12;
      const on = time % 1.2 < 0.6;
      beaconRed.material.opacity = on ? 1 : 0.15;
      beaconGreen.material.opacity = on ? 0.15 : 1;
      const lit = APPROACH_LIGHTS - 1 - Math.floor((time * 5) % APPROACH_LIGHTS);
      lane.forEach((pair, k) => { const opacity = k === lit ? 1 : k === lit + 1 ? 0.45 : 0.12; pair[0].material.opacity = opacity; pair[1].material.opacity = opacity; });
    },
  };
}
