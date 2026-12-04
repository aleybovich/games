// Reaction effects: spark bursts, shockwave rings and the tether from a held molecule to the
// nearest pocket. Everything is pooled: nothing is allocated per frame.
import * as THREE from 'three';
import { molecule } from '../model/catalog.js';
import { sitePosition } from '../model/fit.js';
import { glowTexture } from './textures.js';

const SPARKS = 700;
const RINGS = 6;
const TETHER_DOTS = 26;

export function createEffects(scene, game) {
  /* ---------- sparks ---------- */
  const pos = new Float32Array(SPARKS * 3), col = new Float32Array(SPARKS * 3), size = new Float32Array(SPARKS);
  const vel = new Float32Array(SPARKS * 3), life = new Float32Array(SPARKS), maxLife = new Float32Array(SPARKS);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uMap: { value: glowTexture() }, uScale: { value: 300 } },
    vertexShader: `attribute float aSize; attribute vec3 color; varying vec3 vColor; uniform float uScale;
      void main(){ vColor = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = aSize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D uMap; varying vec3 vColor;
      void main(){ float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(vColor * a, 1.0); }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  let cursor = 0;
  const c = new THREE.Color();

  function burst(at, color, count = 60, speed = 3) {
    c.set(color);
    for (let n = 0; n < count; n++) {
      const i = cursor;
      cursor = (cursor + 1) % SPARKS;
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      const s = speed * (0.3 + Math.random() * 0.7);
      pos[i * 3] = at.x; pos[i * 3 + 1] = at.y; pos[i * 3 + 2] = at.z;
      vel[i * 3] = Math.cos(a) * r * s; vel[i * 3 + 1] = Math.sin(a) * r * s; vel[i * 3 + 2] = u * s * 0.6 + 0.8;
      maxLife[i] = life[i] = 0.5 + Math.random() * 0.7;
      const white = Math.random() < 0.25 ? 1 : 0;
      col[i * 3] = white || c.r; col[i * 3 + 1] = white || c.g; col[i * 3 + 2] = white || c.b;
      size[i] = 0.08 + Math.random() * 0.18;
    }
  }

  /* ---------- shockwave rings ---------- */
  const ringGeo = new THREE.RingGeometry(0.9, 1, 64);
  const rings = Array.from({ length: RINGS }, () => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    m.visible = false;
    m.userData.t = 1;
    scene.add(m);
    return m;
  });
  let ringCursor = 0;
  function shockwave(at, color, size = 2.6) {
    const r = rings[ringCursor];
    ringCursor = (ringCursor + 1) % RINGS;
    r.position.set(at.x, at.y, at.z);
    r.material.color.set(color);
    r.userData.t = 0;
    r.userData.size = size;
    r.visible = true;
  }

  /* ---------- tether ---------- */
  const tPos = new Float32Array(TETHER_DOTS * 3), tCol = new Float32Array(TETHER_DOTS * 3), tSize = new Float32Array(TETHER_DOTS);
  const tGeo = new THREE.BufferGeometry();
  tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3).setUsage(THREE.DynamicDrawUsage));
  tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3).setUsage(THREE.DynamicDrawUsage));
  tGeo.setAttribute('aSize', new THREE.BufferAttribute(tSize, 1).setUsage(THREE.DynamicDrawUsage));
  const tether = new THREE.Points(tGeo, mat);
  tether.frustumCulled = false;
  tether.visible = false;
  scene.add(tether);
  const site = { x: 0, y: 0, z: 0 };
  const match = new THREE.Color(0x4dffc3), miss = new THREE.Color(0xff8a3d);

  function updateTether(time, ui) {
    const held = game.byId(game.state.heldId);
    const pv = ui.preview;
    if (!held || !pv) { tether.visible = false; return; }
    const enz = game.enzymeById(pv.enzymeId);
    if (!enz) { tether.visible = false; return; }
    tether.visible = true;
    sitePosition(enz, site);
    const color = pv.fit.ok ? match : miss;
    const near = 1 - Math.min(1, pv.dist / 3.4);
    for (let i = 0; i < TETHER_DOTS; i++) {
      const u = i / (TETHER_DOTS - 1);
      // a slight arc toward the camera, with dots flowing toward the pocket
      const bow = Math.sin(u * Math.PI) * 0.6;
      tPos[i * 3] = held.pos.x + (site.x - held.pos.x) * u;
      tPos[i * 3 + 1] = held.pos.y + (site.y - held.pos.y) * u + bow * 0.3;
      tPos[i * 3 + 2] = held.pos.z + (site.z - held.pos.z) * u + bow;
      const flow = 0.5 + 0.5 * Math.sin(u * 18 - time * 9);
      const a = (0.25 + 0.75 * near) * (0.35 + 0.65 * flow);
      tCol[i * 3] = color.r * a; tCol[i * 3 + 1] = color.g * a; tCol[i * 3 + 2] = color.b * a;
      tSize[i] = 0.4 + 0.3 * flow;
    }
    tGeo.attributes.position.needsUpdate = true;
    tGeo.attributes.color.needsUpdate = true;
    tGeo.attributes.aSize.needsUpdate = true;
  }

  /* ---------- reacting to the game ---------- */
  game.on('convert', ({ enzyme: enz, products }) => {
    sitePosition(enz, site);
    const color = products.length ? molecule(products[0].kind).color : 0xffffff;
    burst(site, color, 90, 4.2);
    burst(site, 0xffffff, 30, 2);
    shockwave(site, color, 3.2);
  });
  game.on('dock', ({ enzyme: enz, molecule: m }) => {
    sitePosition(enz, site);
    shockwave(site, 0x4dffc3, 1.6);
    burst(site, molecule(m.kind).color, 24, 1.6);
  });
  game.on('cofactor', ({ enzyme: enz }) => {
    sitePosition(enz, site);
    burst({ x: site.x + 0.55, y: site.y - 0.45, z: site.z }, molecule('atp').color, 30, 1.8);
  });
  game.on('reject', ({ molecule: m }) => {
    shockwave(m.pos, 0xff8a3d, 1.4);
    burst(m.pos, 0xff8a3d, 18, 2);
  });

  function update(dt, time, ui) {
    for (let i = 0; i < SPARKS; i++) {
      if (life[i] <= 0) { size[i] = 0; continue; }
      life[i] -= dt;
      const damp = 1 - dt * 2.2;
      vel[i * 3] *= damp; vel[i * 3 + 1] *= damp; vel[i * 3 + 2] *= damp;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const fade = Math.max(0, life[i] / maxLife[i]);
      col[i * 3] *= 0.5 + 0.5 * fade; col[i * 3 + 1] *= 0.5 + 0.5 * fade; col[i * 3 + 2] *= 0.5 + 0.5 * fade;
      if (life[i] <= 0) size[i] = 0;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    for (const r of rings) {
      if (!r.visible) continue;
      r.userData.t += dt / 0.7;
      const t = r.userData.t;
      if (t >= 1) { r.visible = false; continue; }
      const e = 1 - (1 - t) ** 3;
      r.scale.setScalar(0.3 + e * r.userData.size);
      r.material.opacity = (1 - t) * 0.9;
    }
    updateTether(time, ui);
  }

  return { update, burst, shockwave };
}
