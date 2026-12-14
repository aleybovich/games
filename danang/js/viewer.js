// Da Nang 3D: the whole city from OpenStreetMap + SRTM, with An Thuong built at street level.
// Data comes from tools/bake.py (data/danang.json, data/anthuong.json, data/classes.png). Units are metres,
// x east, z south (three.js), y up; the origin is the centre of the city box.
(async function () {
  'use strict';
  const [D, A, clsImg] = await Promise.all([
    fetch('data/danang.json').then(r => r.json()),
    fetch('data/anthuong.json').then(r => r.json()),
    new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data/classes.png'; }),
  ]);
  const [W, H] = D.size, [HW, HH] = D.heightSize, HS = D.heightStep, RES = D.classRes;
  const [ZX, ZZ] = A.center, ZH = A.half;
  const inZone = (x, z, pad = 0) => Math.abs(x - ZX) <= ZH + pad && Math.abs(z - ZZ) <= ZH + pad;
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

  // ---------- heights and land classes
  const hb = Uint8Array.from(atob(D.heights), c => c.charCodeAt(0)), hv = new Uint16Array(hb.buffer);
  const HT = new Float32Array(hv.length); for (let i = 0; i < hv.length; i++) HT[i] = hv[i] / 10 - 10;
  function heightAt(x, z) {
    const fx = Math.min(HW - 1.001, Math.max(0, (x + W / 2) / HS)), fz = Math.min(HH - 1.001, Math.max(0, (z + H / 2) / HS));
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    return HT[j * HW + i] * (1 - u) * (1 - v) + HT[j * HW + i + 1] * u * (1 - v) + HT[(j + 1) * HW + i] * (1 - u) * v + HT[(j + 1) * HW + i + 1] * u * v;
  }
  const CLS = { LAND: 0, WATER: 1, PARK: 2, FOREST: 3, SAND: 4, AERO: 5, CEMETERY: 6 };
  const cc = document.createElement('canvas'); cc.width = clsImg.width; cc.height = clsImg.height;
  const ccg = cc.getContext('2d'); ccg.drawImage(clsImg, 0, 0);
  const clsData = ccg.getImageData(0, 0, cc.width, cc.height);
  const classAt = (x, z) => {
    const i = Math.floor((x + W / 2) / RES), j = Math.floor((z + H / 2) / RES);
    return i < 0 || j < 0 || i >= cc.width || j >= cc.height ? CLS.WATER : clsData.data[(j * cc.width + i) * 4];
  };

  // ---------- renderer, scene, light
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(innerWidth, innerHeight);
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const SKY = new THREE.Color(0xa9cde6); scene.background = SKY; scene.fog = new THREE.Fog(SKY, 6000, 26000);
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1.5, 60000);
  scene.add(new THREE.HemisphereLight(0xe2f0ff, 0x6f6852, 0.72));
  const sun = new THREE.DirectionalLight(0xfff0d8, 0.9);
  const SUN_DIR = new THREE.Vector3(-0.55, 0.75, 0.38).normalize();     // mid-afternoon, from the west-southwest
  sun.position.set(ZX, 0, ZZ).addScaledVector(SUN_DIR, 3000); sun.target.position.set(ZX, 0, ZZ);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -ZH - 200, right: ZH + 200, top: ZH + 200, bottom: -ZH - 200, near: 1000, far: 5000 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);

  // ---------- city ground texture: land classes, hills green, roads
  const PAL = [[198, 188, 166], [38, 96, 132], [116, 160, 88], [58, 100, 52], [232, 216, 172], [128, 128, 124], [150, 158, 130]];
  const rc = document.createElement('canvas'); rc.width = cc.width; rc.height = cc.height;   // recoloured class map
  { const rg = rc.getContext('2d'), id = rg.createImageData(rc.width, rc.height);
    for (let y = 0, p = 0; y < rc.height; y++) for (let x = 0; x < rc.width; x++, p += 4) {
      const c = clsData.data[p], col = PAL[c] || PAL[0]; let r = col[0], g = col[1], b = col[2];
      if (c !== CLS.WATER && c !== CLS.SAND) {          // OSM has no land cover on the hills: green them by height
        const k = Math.min(1, Math.max(0, (heightAt(-W / 2 + (x + .5) * RES, -H / 2 + (y + .5) * RES) - 22) / 25));
        const n = 0.85 + 0.3 * hash(x, y); r += (52 * n - r) * k; g += (98 * n - g) * k; b += (50 * n - b) * k;
      }
      id.data[p] = r; id.data[p + 1] = g; id.data[p + 2] = b; id.data[p + 3] = 255;
    }
    rg.putImageData(id, 0, 0); }
  const TW = 4096, TH = Math.round(4096 * H / W), cv = document.createElement('canvas'); cv.width = TW; cv.height = TH;
  const g = cv.getContext('2d'); g.drawImage(rc, 0, 0, TW, TH);
  const ROADW = [22, 18, 14, 11, 7, 5], ROADC = ['#f2d27a', '#eeeeee', '#e4e4e0', '#dcdcd6', '#d0cdc6', '#c8c4bc'];
  { const sx = TW / W, sz = TH / H; g.lineCap = 'round'; g.lineJoin = 'round';
    for (let cls = 5; cls >= 0; cls--) for (const r of D.roads) {
      if (r[0] !== cls) continue; const p = r[2];
      g.strokeStyle = ROADC[cls]; g.lineWidth = Math.max(1, ROADW[cls] * sx); g.beginPath();
      for (let i = 0; i < p.length; i += 2) { const X = (p[i] + W / 2) * sx, Z = (p[i + 1] + H / 2) * sz; i ? g.lineTo(X, Z) : g.moveTo(X, Z); }
      g.stroke();
    } }
  const tex = new THREE.CanvasTexture(cv); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const tg = new THREE.PlaneGeometry(W, H, HW - 1, HH - 1); tg.rotateX(-Math.PI / 2);
  { const pos = tg.attributes.position; for (let i = 0; i < pos.count; i++) pos.setY(i, HT[i]); tg.computeVertexNormals(); }
  const terrain = new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ map: tex })); terrain.receiveShadow = true; scene.add(terrain);

  const water = new THREE.Mesh(new THREE.PlaneGeometry(200000, 200000), new THREE.MeshPhongMaterial({ color: 0x2a6f96, shininess: 60, specular: 0x557799 }));
  water.rotation.x = -Math.PI / 2; water.receiveShadow = true; scene.add(water);

  // ---------- An Thuong: a high-resolution ground patch (real road widths, pavements, markings, pools, pitches)
  { const PX = 4096, s = PX / (2 * ZH), x0 = ZX - ZH, z0 = ZZ - ZH;
    const pc = document.createElement('canvas'); pc.width = pc.height = PX; const p = pc.getContext('2d');
    const sx0 = (x0 + W / 2) / RES, sz0 = (z0 + H / 2) / RES, sw = 2 * ZH / RES;
    p.imageSmoothingEnabled = true; p.drawImage(rc, sx0, sz0, sw, sw, 0, 0, PX, PX);
    const path = f => { p.beginPath(); for (let i = 0; i < f.length; i += 2) { const X = (f[i] - x0) * s, Z = (f[i + 1] - z0) * s; i ? p.lineTo(X, Z) : p.moveTo(X, Z); } };
    const AREA = { grass: '#82ad62', pitch: '#5e9b4c', pool: '#4fb8d8', paved: '#aaa69e', sand: '#e9d9ae' };
    for (const k of ['sand', 'grass', 'paved', 'pitch', 'pool']) for (const a of A.areas) if (a[0] === k) { path(a[1]); p.closePath(); p.fillStyle = AREA[k]; p.fill(); }
    p.lineCap = 'round'; p.lineJoin = 'round';
    const stroke = (f, w, col, dash) => { path(f); p.setLineDash(dash || []); p.strokeStyle = col; p.lineWidth = Math.max(1, w * s); p.stroke(); };
    const R = A.roads.slice().sort((a, b) => b[0] - a[0]);
    for (const r of R) if (r[0] === 4) stroke(r[3], r[1], '#d8d0c2');                    // footways, paths
    for (const r of R) if (r[0] <= 2) stroke(r[3], r[1] + 4, '#c9c1b3');                // pavements
    for (const r of R) if (r[0] <= 2) stroke(r[3], r[1] + 0.8, '#9b968d');              // kerbs
    for (const r of R) if (r[0] === 3) stroke(r[3], r[1], '#8f8b84');                   // alleys (kiệt), concrete
    for (const r of R) if (r[0] <= 2) stroke(r[3], r[1], r[0] === 0 ? '#4d5055' : '#585b60'); // asphalt
    for (const r of R) if (r[0] <= 1) stroke(r[3], 0.25, '#f2f2ee', [3 * s, 3 * s]);   // centre line
    for (const r of R) if (r[0] === 0 && r[1] >= 18) stroke(r[3], 2.2, '#7da35e');      // planted median
    p.setLineDash([]);
    // the sea and the river stay see-through so the water plane shows
    const wm = document.createElement('canvas'); wm.width = wm.height = Math.ceil(sw); const wg = wm.getContext('2d'), wd = wg.createImageData(wm.width, wm.height);
    for (let j = 0; j < wm.height; j++) for (let i = 0; i < wm.width; i++) {
      const sx = Math.floor(sx0) + i, sy = Math.floor(sz0) + j, k = (j * wm.width + i) * 4;
      wd.data[k + 3] = (sx < 0 || sy < 0 || sx >= cc.width || sy >= cc.height || clsData.data[(sy * cc.width + sx) * 4] === CLS.WATER) ? 255 : 0;
    }
    wg.putImageData(wd, 0, 0); p.globalCompositeOperation = 'destination-out';
    p.drawImage(wm, (Math.floor(sx0) - sx0) * RES * s, (Math.floor(sz0) - sz0) * RES * s, wm.width * RES * s, wm.height * RES * s);
    p.globalCompositeOperation = 'source-over';
    const ptex = new THREE.CanvasTexture(pc); ptex.encoding = THREE.sRGBEncoding; ptex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const pg = new THREE.PlaneGeometry(2 * ZH, 2 * ZH, 160, 160); pg.rotateX(-Math.PI / 2); pg.translate(ZX, 0, ZZ);
    const pos = pg.attributes.position; for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)) + 0.05);
    pg.computeVertexNormals();
    const patch = new THREE.Mesh(pg, new THREE.MeshLambertMaterial({ map: ptex, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }));
    patch.receiveShadow = true; scene.add(patch); }

  // ---------- building facades: one floor of one bay (4 m × 3.4 m), tinted per building by vertex colour
  function facade(shop) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 128);
    if (shop) {
      x.fillStyle = '#e9e4dc'; x.fillRect(0, 6, 128, 26);                   // sign band
      x.fillStyle = '#3b3f44'; x.fillRect(8, 36, 112, 92);                   // open shopfront
      x.fillStyle = '#6c6f73'; for (let y = 38; y < 60; y += 4) x.fillRect(8, y, 112, 1.5);  // rolled-up shutter
      x.fillStyle = '#f4e3b0'; x.globalAlpha = 0.35; x.fillRect(14, 64, 100, 64); x.globalAlpha = 1;  // lit interior
    } else {
      x.fillStyle = '#2f4557'; x.fillRect(26, 22, 76, 70);                   // window
      x.fillStyle = '#e8edf0'; x.fillRect(26, 22, 76, 4); x.fillRect(62, 22, 4, 70);
      x.fillStyle = '#d7d2ca'; x.fillRect(16, 96, 96, 6);                    // balcony ledge
      x.fillStyle = '#9aa0a6'; for (let i = 18; i < 112; i += 8) x.fillRect(i, 102, 2, 18);   // railing
      x.fillStyle = '#c9c4bb'; x.fillRect(0, 124, 128, 4);
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
  }
  const WALLS = ['#f2e3a9', '#f6f1e7', '#cfe6d4', '#f1cfc6', '#cfe0ef', '#efe0c8', '#e9d3e6', '#ffffff', '#d9e7b9', '#f3c98f'];
  const TOWER = ['#dfe6ea', '#c9d6de', '#eceae4', '#b8c8d2'];
  const tanks = [], buildings = [];   // rooftop water tanks; footprints kept for tree placement
  { const pos = [], nor = [], col = [], uv = [], idx = [[], [], []]; let v = 0; const c = new THREE.Color(), cr = new THREE.Color();
    const push = (x, y, z, nx, ny, nz, u, vv, cl) => { pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(u, vv); col.push(cl.r, cl.g, cl.b); return v++; };
    for (const b of D.buildings) {
      const h = b[0], f = b[1], n = f.length / 2; let cx = 0, cz = 0;
      for (let i = 0; i < n; i++) { cx += f[2 * i]; cz += f[2 * i + 1]; } cx /= n; cz /= n;
      const zone = inZone(cx, cz), r = hash(cx, cz), base = heightAt(cx, cz) - 1, top = base + 1 + h;
      c.set(h > 24 ? TOWER[(r * TOWER.length) | 0] : WALLS[(r * WALLS.length) | 0]);
      cr.set(h > 24 ? '#b9bcbd' : (r > 0.72 ? '#b5654c' : '#bdb8ae')).multiplyScalar(0.92 + 0.12 * hash(cz, cx));
      let area = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += f[2 * i] * f[2 * j + 1] - f[2 * j] * f[2 * i + 1]; }
      const ccw = area > 0, shopfront = zone && h < 40;
      let u = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, x0 = f[2 * i], z0 = f[2 * i + 1], x1 = f[2 * j], z1 = f[2 * j + 1], L = Math.hypot(x1 - x0, z1 - z0);
        let nx = z1 - z0, nz = -(x1 - x0); if (ccw) { nx = -nx; nz = -nz; } nx /= L || 1; nz /= L || 1;
        const u0 = u / 4, u1 = (u + L) / 4; u += L;
        const quad = (ya, yb, va, vb, grp) => {
          const a = push(x0, ya, z0, nx, 0, nz, u0, va, c), bq = push(x1, ya, z1, nx, 0, nz, u1, va, c),
                cq = push(x1, yb, z1, nx, 0, nz, u1, vb, c), d = push(x0, yb, z0, nx, 0, nz, u0, vb, c);
          if (ccw) idx[grp].push(a, cq, bq, a, d, cq); else idx[grp].push(a, bq, cq, a, cq, d);
        };
        const g1 = base + 1 + 3.4;
        if (shopfront && h > 5) { quad(base, g1, -1 / 3.4, 1, 0); quad(g1, top, 0, (top - g1) / 3.4, 1); }
        else quad(base, top, -1 / 3.4, (top - base - 1) / 3.4, 1);
      }
      const contour = []; for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(f[2 * i], f[2 * i + 1]));
      const v0 = v; for (let i = 0; i < n; i++) push(f[2 * i], top, f[2 * i + 1], 0, 1, 0, 0, 0, cr);
      for (const t of THREE.ShapeUtils.triangulateShape(contour, [])) idx[2].push(v0 + t[0], v0 + t[2], v0 + t[1]);
      if (zone) {
        buildings.push(f);
        if (h < 22 && r < 0.65) tanks.push([cx + (hash(cx, 1) - .5) * 2, top, cz + (hash(cz, 2) - .5) * 2, hash(cx, cz + 9)]);
      }
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); bg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    bg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    bg.setIndex([...idx[0], ...idx[1], ...idx[2]]);
    bg.addGroup(0, idx[0].length, 0); bg.addGroup(idx[0].length, idx[1].length, 1); bg.addGroup(idx[0].length + idx[1].length, idx[2].length, 2);
    const mats = [new THREE.MeshLambertMaterial({ vertexColors: true, map: facade(true) }),
                  new THREE.MeshLambertMaterial({ vertexColors: true, map: facade(false) }),
                  new THREE.MeshLambertMaterial({ vertexColors: true })];
    const mesh = new THREE.Mesh(bg, mats); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh); }

  // ---------- instancing helper
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), E = new THREE.Euler(), C = new THREE.Color();
  function instanced(geo, mat, items, place, shadow = true) {
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
    items.forEach((it, i) => { place(it, i); M.compose(P, Q, S); im.setMatrixAt(i, M); });
    im.count = items.length; im.castShadow = shadow; im.receiveShadow = true; scene.add(im); return im;
  }

  // rooftop stainless water tanks, the Vietnamese roofline
  { const geo = new THREE.CylinderGeometry(0.65, 0.65, 1.6, 10); geo.rotateZ(Math.PI / 2); geo.translate(0, 0.85, 0);
    instanced(geo, new THREE.MeshPhongMaterial({ color: 0xd7dadd, shininess: 80, specular: 0x999999 }), tanks,
      t => { P.set(t[0], t[1], t[2]); Q.setFromEuler(E.set(0, t[3] * Math.PI, 0)); S.set(1, 1, 1); }); }

  // ---------- trees: OSM trees and tree rows, street trees on the bigger streets, palms on the beach road
  const occ = new Uint8Array(1200 * 1200);   // 2 m grid of building footprints in the zone, so trees stay out of houses
  { const oc = document.createElement('canvas'); oc.width = oc.height = 1200; const o = oc.getContext('2d'); o.fillStyle = '#fff';
    for (const f of buildings) { o.beginPath(); for (let i = 0; i < f.length; i += 2) o.lineTo((f[i] - ZX + ZH) / 2, (f[i + 1] - ZZ + ZH) / 2); o.closePath(); o.fill(); }
    const d = o.getImageData(0, 0, 1200, 1200).data; for (let i = 0; i < occ.length; i++) occ[i] = d[i * 4 + 3] > 0; }
  const free = (x, z) => { const i = Math.floor((x - ZX + ZH) / 2), j = Math.floor((z - ZZ + ZH) / 2);
    return i >= 0 && j >= 0 && i < 1200 && j < 1200 && !occ[j * 1200 + i] && classAt(x, z) !== CLS.WATER; };
  const trees = [], palms = [];
  for (let i = 0; i < A.trees.length; i += 2) if (free(A.trees[i], A.trees[i + 1])) trees.push([A.trees[i], A.trees[i + 1]]);
  for (const r of A.roads) {
    if (r[0] > 2) continue; const f = r[3], beach = /Võ Nguyên Giáp/.test(r[4]), off = r[1] / 2 + 1.6, step = beach ? 11 : 13;
    for (let i = 0; i + 3 < f.length; i += 2) {
      const x0 = f[i], z0 = f[i + 1], x1 = f[i + 2], z1 = f[i + 3], L = Math.hypot(x1 - x0, z1 - z0); if (L < 4) continue;
      const nx = -(z1 - z0) / L, nz = (x1 - x0) / L;
      for (let d = step / 2; d < L; d += step) for (const side of [-1, 1]) {
        const x = x0 + (x1 - x0) * d / L + nx * off * side, z = z0 + (z1 - z0) * d / L + nz * off * side;
        if (!inZone(x, z) || hash(x, z) < (beach ? 0.1 : 0.45) || !free(x, z)) continue;
        (beach ? palms : trees).push([x, z]);
      }
    }
  }
  { const trunk = new THREE.CylinderGeometry(0.18, 0.3, 1, 6); trunk.translate(0, 0.5, 0);
    const tm = new THREE.MeshLambertMaterial({ color: 0x6b5843 });
    const crown = new THREE.IcosahedronGeometry(1, 1);
    const cm = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const sz = t => 0.75 + hash(t[0], t[1]) * 0.6;
    instanced(trunk, tm, trees, t => { const k = sz(t); P.set(t[0], heightAt(t[0], t[1]), t[1]); Q.identity(); S.set(k, 3.2 * k, k); });
    const ci = instanced(crown, cm, trees, t => { const k = sz(t); P.set(t[0], heightAt(t[0], t[1]) + 4.4 * k, t[1]); Q.setFromEuler(E.set(0, k * 9, 0)); S.set(2.6 * k, 2.1 * k, 2.6 * k); });
    trees.forEach((t, i) => ci.setColorAt(i, C.setHSL(0.24 + hash(t[1], t[0]) * 0.08, 0.42, 0.26 + hash(t[0], 7) * 0.08)));
    if (ci.instanceColor) ci.instanceColor.needsUpdate = true;
    // palms: tall slim trunk, a spray of drooping fronds
    const ptr = new THREE.CylinderGeometry(0.16, 0.24, 1, 6); ptr.translate(0, 0.5, 0);
    const fr = new THREE.ConeGeometry(3.4, 1.6, 7, 1, true); fr.translate(0, -0.6, 0);
    const pl = t => 7 + hash(t[0], t[1]) * 4;
    instanced(ptr, new THREE.MeshLambertMaterial({ color: 0x8a7a62 }), palms, t => { P.set(t[0], heightAt(t[0], t[1]), t[1]); Q.setFromEuler(E.set((hash(t[1], 3) - .5) * 0.12, 0, (hash(t[0], 3) - .5) * 0.12)); S.set(1, pl(t), 1); });
    instanced(fr, new THREE.MeshLambertMaterial({ color: 0x4f7d34, side: THREE.DoubleSide }), palms, t => { P.set(t[0], heightAt(t[0], t[1]) + pl(t), t[1]); Q.setFromEuler(E.set(0, hash(t[0], t[1]) * 6, 0)); S.set(1, 1, 1); }); }

  // ---------- My Khe beach: umbrellas on the sand in front of An Thuong
  { const um = [];
    for (let z = ZZ - ZH; z < ZZ + ZH; z += 9) for (let x = ZX; x < ZX + ZH; x += 9) {
      const jx = x + (hash(x, z) - .5) * 6, jz = z + (hash(z, x) - .5) * 6;
      if (classAt(jx, jz) !== CLS.SAND || classAt(jx + 25, jz) === CLS.LAND || hash(jx, jz) < 0.55) continue;
      um.push([jx, jz, hash(jz, 5)]);
    }
    const pole = new THREE.CylinderGeometry(0.05, 0.05, 2.4, 4); pole.translate(0, 1.2, 0);
    const top = new THREE.ConeGeometry(1.5, 0.55, 8); top.translate(0, 2.45, 0);
    instanced(pole, new THREE.MeshLambertMaterial({ color: 0xeeeeee }), um, t => { P.set(t[0], heightAt(t[0], t[1]) - 0.2, t[1]); Q.identity(); S.set(1, 1, 1); }, false);
    const UC = [0xd6463c, 0x2f7fc0, 0xf2c230, 0xffffff, 0x3aa37a, 0xec7f2a];
    const ui = instanced(top, new THREE.MeshLambertMaterial({ color: 0xffffff }), um, t => { P.set(t[0], heightAt(t[0], t[1]) - 0.2, t[1]); Q.identity(); S.set(1, 1, 1); });
    um.forEach((t, i) => ui.setColorAt(i, C.set(UC[(t[2] * UC.length) | 0]))); if (ui.instanceColor) ui.instanceColor.needsUpdate = true; }

  // ---------- bridges, the Dragon Bridge, Lady Buddha
  { const deck = new THREE.MeshLambertMaterial({ color: 0xd9d6cf }), gold = new THREE.MeshLambertMaterial({ color: 0xe8b830, emissive: 0x3a2800 });
    const ball = new THREE.SphereGeometry(2.2, 8, 6), dragon = [];
    for (const r of D.roads) {
      if (!r[1]) continue; const p = r[2], w = ROADW[r[0]] * 1.2, isDragon = r[3] && /Rồng/.test(r[3]);
      for (let i = 0; i + 3 < p.length; i += 2) {
        const x0 = p[i], z0 = p[i + 1], x1 = p[i + 2], z1 = p[i + 3], L = Math.hypot(x1 - x0, z1 - z0); if (L < 1) continue;
        const y = Math.max(heightAt((x0 + x1) / 2, (z0 + z1) / 2), 0) + 9;
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.6, L + 1), deck);
        m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.rotation.y = Math.atan2(x1 - x0, z1 - z0); scene.add(m);
        if (isDragon) for (let s = 0, n = Math.ceil(L / 6); s < n; s++) {
          const t = (s + .5) / n, wx = x0 + (x1 - x0) * t, wz = z0 + (z1 - z0) * t;
          dragon.push([wx, y + 4 + 16 * Math.abs(Math.sin((wx * .6 + wz * .6) / 40)), wz]);
        }
      }
    }
    instanced(ball, gold, dragon, d => { P.set(d[0], d[1], d[2]); Q.identity(); S.set(1, 1, 1); });
    const lm = D.landmarks.find(l => /Lady Buddha/.test(l[0])), x = lm[1], z = lm[2], y = heightAt(x, z);
    const white = new THREE.MeshLambertMaterial({ color: 0xf4f2ec }), grp = new THREE.Group();
    [[new THREE.CylinderGeometry(14, 18, 10, 16), 5], [new THREE.CylinderGeometry(5, 9, 48, 16), 34], [new THREE.SphereGeometry(5, 16, 12), 62]]
      .forEach(([geo, yy]) => { const m = new THREE.Mesh(geo, white); m.position.y = yy; grp.add(m); });
    grp.position.set(x, y, z); scene.add(grp); }

  // ---------- places in An Thuong: little coloured pins, and labels for the nearest ones
  const KINDS = { bar: ['#e0559a', 'Bars & pubs'], cafe: ['#b07a4f', 'Cafés'], food: ['#e8742c', 'Food'], stay: ['#4c8fd6', 'Stay'],
                  shop: ['#8e7cc3', 'Shops'], gym: ['#2fb38a', 'Gyms'], service: ['#9aa4ad', 'Services'] };
  document.getElementById('legend').innerHTML = Object.values(KINDS).map(([c, n]) => `<span><i style="background:${c}"></i>${n}</span>`).join('');
  const pois = A.pois.map(p => ({ kind: p[0], name: p[1], x: p[2], z: p[3], y: heightAt(p[2], p[3]) }));
  { const geo = new THREE.SphereGeometry(0.9, 10, 8), pin = new THREE.CylinderGeometry(0.08, 0.08, 4, 4); pin.translate(0, 2, 0);
    instanced(pin, new THREE.MeshLambertMaterial({ color: 0x555555 }), pois, p => { P.set(p.x, p.y, p.z); Q.identity(); S.set(1, 1, 1); }, false);
    const im = instanced(geo, new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x222222 }), pois, p => { P.set(p.x, p.y + 4.6, p.z); Q.identity(); S.set(1, 1, 1); }, false);
    pois.forEach((p, i) => im.setColorAt(i, C.set(KINDS[p.kind][0]))); if (im.instanceColor) im.instanceColor.needsUpdate = true; }
  const streets = [];   // one label per named street, at the middle of its longest piece
  { const best = new Map();
    for (const r of A.roads) {
      if (!r[4] || r[0] > 3) continue; const f = r[3]; let L = 0; for (let i = 0; i + 3 < f.length; i += 2) L += Math.hypot(f[i + 2] - f[i], f[i + 3] - f[i + 1]);
      if (!best.has(r[4]) || best.get(r[4]).L < L) best.set(r[4], { L, f });
    }
    for (const [name, { f }] of best) { const m = (f.length / 4 | 0) * 2, x = f[m], z = f[m + 1]; if (inZone(x, z)) streets.push({ name: name.replace(/^Đường /, ''), x, z, y: heightAt(x, z) + 2 }); } }

  const lblBox = document.getElementById('labels'), pool = [];
  const lbl = i => { while (pool.length <= i) { const e = document.createElement('div'); lblBox.appendChild(e); pool.push(e); } return pool[i]; };
  const landmarks = D.landmarks.map(l => ({ name: l[0], x: l[1], z: l[2], y: heightAt(l[1], l[2]) + (/Peninsula/.test(l[0]) ? 80 : 40) }));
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
  const at2 = A.roads.find(r => r[4] === 'Đường An Thượng 2') || A.roads[0], f2 = at2[3];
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
  document.getElementById('stat').textContent = `· ${D.buildings.length.toLocaleString()} buildings · ${pois.length.toLocaleString()} places in An Thuong`;
  document.getElementById('loading').remove();

  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
  (function frame() {
    controls.update();
    const d = camera.position.distanceTo(controls.target);
    scene.fog.near = 2500 + d * 0.8; scene.fog.far = 11000 + d * 2.2;
    renderer.render(scene, camera); placeLabels();
    requestAnimationFrame(frame);
  })();
  window.READY = true;
})();
