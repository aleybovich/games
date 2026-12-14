// Da Nang 3D map viewer: the same world the game drives in (js/world.js), seen from above with place pins,
// street names and a few preset views. ?view=beach (or any view name without spaces) picks the start view.
(async function () {
  'use strict';
  const data = await DN.loadWorldData('data/');
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xcfe3ee, 2500, 11000);
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 60000);
  const sky = DN.createSky(renderer, scene, { shadowSize: 2048, shadowRange: 350 });
  scene.environment = sky.env;
  const world = DN.buildWorld({ renderer, scene, data, pins: true });
  const { heightAt, inZone, pois, KINDS } = world, ZX = world.zone.x, ZZ = world.zone.z;
  document.getElementById('legend').innerHTML = Object.values(KINDS).map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`).join('');

  const streets = [];   // one label per named street, at the middle of its longest piece
  { const best = new Map();
    for (const r of world.data.A.roads) {
      if (!r[4] || r[0] > 3) continue; const f = r[3]; let L = 0; for (let i = 0; i + 3 < f.length; i += 2) L += Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]);
      if (!best.has(r[4]) || best.get(r[4]).L < L) best.set(r[4], { L, f });
    }
    for (const [name, { f }] of best) { const m = (f.length / 4 | 0) * 2, x = f[m], z = f[m + 1]; if (inZone(x, z)) streets.push({ name: name.replace(/^Đường /, ''), x, z, y: heightAt(x, z) + 2 }); } }

  const lblBox = document.getElementById('labels'), pool = [];
  const lbl = i => { while (pool.length <= i) { const e = document.createElement('div'); lblBox.appendChild(e); pool.push(e); } return pool[i]; };
  const landmarks = world.landmarks.map(l => ({ name: l[0], x: l[1], z: l[2], y: heightAt(l[1], l[2]) + (/Peninsula/.test(l[0]) ? 80 : 40) }));
  const tmp = new THREE.Vector3();
  function placeLabels() {
    const dTarget = camera.position.distanceTo(controls.target), near = dTarget < 1600, boxes = []; let n = 0;
    const put = (x, y, z, html, cls) => {
      tmp.set(x, y, z).project(camera); if (tmp.z > 1 || Math.abs(tmp.x) > 1.05 || Math.abs(tmp.y) > 1.05) return;
      const sx = (tmp.x + 1) / 2 * innerWidth, sy = (1 - tmp.y) / 2 * innerHeight, w = html.replace(/<[^>]+>/g, '').length * 6.6 + 22;
      const bx = cls.includes('street') ? [sx - w / 2, sy - 9, sx + w / 2, sy + 9] : [sx - w / 2, sy - 20, sx + w / 2, sy];
      for (const b of boxes) if (bx[0] < b[2] && bx[2] > b[0] && bx[1] < b[3] && bx[3] > b[1]) return;
      boxes.push(bx); const e = lbl(n++); e.className = 'lbl ' + cls; e.innerHTML = html; e.style.left = sx + 'px'; e.style.top = sy + 'px'; e.style.display = '';
    };
    for (const l of landmarks) if (!(near && /An Thuong/.test(l.name))) put(l.x, l.y, l.z, l.name, 'big');
    if (near) {
      const cp = camera.position, reach = Math.max(220, Math.min(700, dTarget * 0.9));
      const cand = pois.filter(p => p.name && Math.hypot(p.x - cp.x, p.z - cp.z) < reach * 1.6)
        .map(p => [p, Math.hypot(p.x - controls.target.x, p.z - controls.target.z) + Math.hypot(p.x - cp.x, p.z - cp.z) * 0.5])
        .sort((a, b) => a[1] - b[1]).slice(0, 60);
      const order = { bar: 0, cafe: 1, food: 2, stay: 3, gym: 4, shop: 5, service: 6 };
      cand.sort((a, b) => (a[1] - b[1]) + (order[a[0].kind] - order[b[0].kind]) * 40);
      const maxN = camera.position.y - controls.target.y < 60 ? 14 : 34;
      for (const [p] of cand) { if (n > maxN) break; put(p.x, p.y + 6, p.z, `<i style="background:${KINDS[p.kind][0]}"></i>${p.name}`, ''); }
      for (const s of streets) if (Math.hypot(s.x - cp.x, s.z - cp.z) < reach * 1.4) put(s.x, s.y, s.z, s.name, 'street');
    }
    for (let i = n; i < pool.length; i++) pool[i].style.display = 'none';
  }

  // ---------- views
  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.maxPolarAngle = Math.PI * 0.495; controls.enableDamping = true; controls.minDistance = 12; controls.maxDistance = 30000;
  const at2 = world.data.A.roads.find(r => r[4] === 'An Thượng 2') || world.data.A.roads[0], f2 = at2[3];
  const VIEWS = {
    'An Thuong': [[ZX - 760, 520, ZZ + 900], [ZX + 60, 0, ZZ - 60]],
    'Street':    [[f2[0], heightAt(f2[0], f2[1]) + 14, f2[1]], [f2[f2.length - 2], heightAt(f2[f2.length - 2], f2[f2.length - 1]) + 4, f2[f2.length - 1]]],
    'Beach':     [[ZX + 760, 38, ZZ + 260], [ZX + 380, 6, ZZ - 420]],
    'Han River': [[-1900, 900, 2600], [-1300, 0, -900]],
    'Dragon Bridge': [[-980, 170, 260], [-1391, 10, -133]],
    'Son Tra':   [[3200, 300, -3500], [4044, 60, -4456]],
    'Whole city': [[-2500, 14000, 14000], [1500, 0, -1500]],
  };
  const vbox = document.getElementById('views'); let current;
  function go(name) {
    const v = VIEWS[name]; if (!v) return; current = name;
    camera.position.set(...v[0]); controls.target.set(...v[1]); controls.update();
    for (const b of vbox.children) b.classList.toggle('on', b.textContent === name);
  }
  for (const name of Object.keys(VIEWS)) { const b = document.createElement('button'); b.textContent = name; b.onclick = () => go(name); vbox.appendChild(b); }
  const asked = new URLSearchParams(location.search).get('view');
  go(Object.keys(VIEWS).find(k => k.toLowerCase().replace(/ /g, '') === (asked || '').toLowerCase()) || 'An Thuong');
  document.getElementById('stat').textContent = `· ${world.data.D.buildings.length.toLocaleString()} buildings · ${pois.length.toLocaleString()} places in An Thuong`;
  document.getElementById('loading').remove();

  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
  (function frame() {
    controls.update();
    const d = camera.position.distanceTo(controls.target);
    scene.fog.near = 2500 + d * 0.8; scene.fog.far = 11000 + d * 2.2;
    sky.follow(controls.target.x, controls.target.y, controls.target.z);
    world.updateLod(camera.position, Math.max(1, d / 700));
    renderer.render(scene, camera); placeLabels();
    requestAnimationFrame(frame);
  })();
  window.READY = true;
})();
