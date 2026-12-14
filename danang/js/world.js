// The city of Da Nang as a three.js scene plus what a vehicle needs to drive in it.
// Data: tools/bake.py (data/danang.json, data/anthuong.json, data/classes.png). Metres; x east, z south, y up.
// Used by index.html (the game) and map.html (the map viewer). Classic script: defines window.DN.loadWorldData / buildWorld.
(function (root) {
  'use strict';
  const DN = root.DN = root.DN || {};
  const hash = DN.hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

  DN.loadWorldData = async function (base = 'data/') {
    const [D, A, clsImg] = await Promise.all([
      fetch(base + 'danang.json').then(r => r.json()),
      fetch(base + 'anthuong.json').then(r => r.json()),
      new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = base + 'classes.png'; }),
    ]);
    return { D, A, clsImg };
  };

  /** A uniform grid of buckets over the plane, for finding things near a point. */
  function Grid(cell) {
    const m = new Map(), key = (i, j) => i * 65536 + j;
    return {
      cell,
      addBox(x0, z0, x1, z1, item) {
        for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++)
          for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) {
            const k = key(i, j); let b = m.get(k); if (!b) m.set(k, b = []); b.push(item);
          }
      },
      near(x, z, r, out) {
        out.length = 0; const seen = out.seen || (out.seen = new Set()); seen.clear();
        for (let i = Math.floor((x - r) / cell); i <= Math.floor((x + r) / cell); i++)
          for (let j = Math.floor((z - r) / cell); j <= Math.floor((z + r) / cell); j++) {
            const b = m.get(key(i, j)); if (b) for (const it of b) if (!seen.has(it)) { seen.add(it); out.push(it); }
          }
        return out;
      },
    };
  }
  DN.Grid = Grid;

  DN.buildWorld = function ({ renderer, scene, data, pins = false }) {
    const { D, A, clsImg } = data;
    const [W, H] = D.size, [HW, HH] = D.heightSize, HS = D.heightStep, RES = D.classRes;
    const [ZX, ZZ] = A.center, ZH = A.half;
    const inZone = (x, z, pad = 0) => Math.abs(x - ZX) <= ZH + pad && Math.abs(z - ZZ) <= ZH + pad;
    const aniso = renderer.capabilities.getMaxAnisotropy();
    const canvasTex = (c, repeat) => {
      const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = aniso;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
    };

    const lod = [];   // {obj, c, r}: hidden when the camera is farther than r from c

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
    const clsData = ccg.getImageData(0, 0, cc.width, cc.height).data;
    const classAt = (x, z) => {
      const i = Math.floor((x + W / 2) / RES), j = Math.floor((z + H / 2) / RES);
      return i < 0 || j < 0 || i >= cc.width || j >= cc.height ? CLS.WATER : clsData[(j * cc.width + i) * 4];
    };

    // ---------- a fine grain multiplied into the ground close up (asphalt, concrete, packed earth)
    const grain = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), id = g.createImageData(256, 256);
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
        const n = (hash(x, y) - 0.5) * 34 + (hash(x >> 3, y >> 3) - 0.5) * 18 + (hash(x >> 5, (y >> 5) + 9) - 0.5) * 14;
        const v = Math.max(0, Math.min(255, 128 + n)), p = (y * 256 + x) * 4; id.data[p] = id.data[p + 1] = id.data[p + 2] = v; id.data[p + 3] = 255;
      }
      g.putImageData(id, 0, 0);
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
    })();
    function withGrain(mat, scale, amount) {
      mat.onBeforeCompile = sh => {
        sh.uniforms.grainMap = { value: grain };
        sh.vertexShader = 'varying vec2 vGrainXZ;\n' + sh.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\nvGrainXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
        sh.fragmentShader = 'uniform sampler2D grainMap;\nvarying vec2 vGrainXZ;\n' + sh.fragmentShader.replace('#include <map_fragment>',
          `#include <map_fragment>\n{ vec3 gr = texture2D(grainMap, vGrainXZ * ${scale.toFixed(3)}).rgb * 2.0;
             gr *= texture2D(grainMap, vGrainXZ * ${(scale * 0.137).toFixed(4)} + 0.31).rgb * 2.0;
             diffuseColor.rgb *= mix(vec3(1.0), gr, ${amount.toFixed(2)}); }`);
      };
      return mat;
    }

    // ---------- city ground texture: land classes, hills green, roads
    const PAL = [[198, 188, 166], [38, 96, 132], [116, 160, 88], [58, 100, 52], [232, 216, 172], [128, 128, 124], [150, 158, 130]];
    const rc = document.createElement('canvas'); rc.width = cc.width; rc.height = cc.height;
    { const rg = rc.getContext('2d'), id = rg.createImageData(rc.width, rc.height);
      for (let y = 0, p = 0; y < rc.height; y++) for (let x = 0; x < rc.width; x++, p += 4) {
        const c = clsData[p], col = PAL[c] || PAL[0]; let r = col[0], g = col[1], b = col[2];
        if (c !== CLS.WATER && c !== CLS.SAND) {      // OSM has no land cover on the hills: green them by height
          const k = Math.min(1, Math.max(0, (heightAt(-W / 2 + (x + .5) * RES, -H / 2 + (y + .5) * RES) - 22) / 25));
          const n = 0.85 + 0.3 * hash(x, y); r += (52 * n - r) * k; g += (98 * n - g) * k; b += (50 * n - b) * k;
        }
        id.data[p] = r; id.data[p + 1] = g; id.data[p + 2] = b; id.data[p + 3] = 255;
      }
      rg.putImageData(id, 0, 0); }
    const ROADW = [22, 18, 14, 11, 7, 5], ROADC = ['#6a6d71', '#6f7275', '#75777a', '#7a7c7e', '#808183', '#858584'];
    { const TW = 4096, TH = Math.round(4096 * H / W), cv = document.createElement('canvas'); cv.width = TW; cv.height = TH;
      const g = cv.getContext('2d'); g.drawImage(rc, 0, 0, TW, TH);
      const sx = TW / W, sz = TH / H; g.lineCap = 'round'; g.lineJoin = 'round';
      for (let cls = 5; cls >= 0; cls--) for (const r of D.roads) {
        if (r[0] !== cls) continue; const p = r[2];
        g.strokeStyle = ROADC[cls]; g.lineWidth = Math.max(1, ROADW[cls] * sx); g.beginPath();
        for (let i = 0; i < p.length; i += 2) { const X = (p[i] + W / 2) * sx, Z = (p[i + 1] + H / 2) * sz; i ? g.lineTo(X, Z) : g.moveTo(X, Z); }
        g.stroke();
      }
      const tmat = withGrain(new THREE.MeshLambertMaterial({ map: canvasTex(cv) }), 0.25, 0.5), T = 8;
      const hAt = (i, j) => HT[Math.max(0, Math.min(HH - 1, j)) * HW + Math.max(0, Math.min(HW - 1, i))];
      for (let ti = 0; ti < T; ti++) for (let tj = 0; tj < T; tj++) {
        const i0 = Math.floor(ti * (HW - 1) / T), i1 = Math.floor((ti + 1) * (HW - 1) / T), j0 = Math.floor(tj * (HH - 1) / T), j1 = Math.floor((tj + 1) * (HH - 1) / T);
        const nx = i1 - i0 + 1, nz = j1 - j0 + 1, pos = new Float32Array(nx * nz * 3), nor = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), idx = [];
        for (let j = j0, k = 0; j <= j1; j++) for (let i = i0; i <= i1; i++, k++) {
          const x = -W / 2 + i * HS, z = -H / 2 + j * HS;
          pos[k * 3] = x; pos[k * 3 + 1] = hAt(i, j); pos[k * 3 + 2] = z;
          const gx = (hAt(i + 1, j) - hAt(i - 1, j)) / (2 * HS), gz = (hAt(i, j + 1) - hAt(i, j - 1)) / (2 * HS), l = Math.hypot(gx, 1, gz);
          nor[k * 3] = -gx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = -gz / l;
          uv[k * 2] = (x + W / 2) / W; uv[k * 2 + 1] = 1 - (z + H / 2) / H;
        }
        for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1); }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere();
        const terrain = new THREE.Mesh(g, tmat); terrain.receiveShadow = true; scene.add(terrain);
      } }

    const water = new THREE.Mesh(new THREE.PlaneGeometry(200000, 200000), new THREE.MeshPhongMaterial({ color: 0x2a6f96, shininess: 70, specular: 0x6688aa }));
    water.rotation.x = -Math.PI / 2; water.receiveShadow = true; scene.add(water);

    // ---------- An Thuong: high-resolution ground (real road widths, pavements, markings, pools, pitches)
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
      for (const r of R) if (r[0] === 4) stroke(r[3], r[1], '#d8d0c2');
      for (const r of R) if (r[0] <= 2) stroke(r[3], r[1] + 4, '#c9c1b3');
      for (const r of R) if (r[0] <= 2) stroke(r[3], r[1] + 0.8, '#9b968d');
      for (const r of R) if (r[0] === 3) stroke(r[3], r[1], '#8f8b84');
      for (const r of R) if (r[0] <= 2) stroke(r[3], r[1], r[0] === 0 ? '#4d5055' : '#585b60');
      for (const r of R) if (r[0] <= 1) stroke(r[3], 0.25, '#f2f2ee', [3 * s, 3 * s]);
      for (const r of R) if (r[0] === 0 && r[1] >= 18) stroke(r[3], 2.2, '#7da35e');
      p.setLineDash([]);
      const wm = document.createElement('canvas'); wm.width = wm.height = Math.ceil(sw); const wg = wm.getContext('2d'), wd = wg.createImageData(wm.width, wm.height);
      for (let j = 0; j < wm.height; j++) for (let i = 0; i < wm.width; i++) {
        const sx = Math.floor(sx0) + i, sy = Math.floor(sz0) + j, k = (j * wm.width + i) * 4;
        wd.data[k + 3] = (sx < 0 || sy < 0 || sx >= cc.width || sy >= cc.height || clsData[(sy * cc.width + sx) * 4] === CLS.WATER) ? 255 : 0;
      }
      wg.putImageData(wd, 0, 0); p.globalCompositeOperation = 'destination-out';
      p.drawImage(wm, (Math.floor(sx0) - sx0) * RES * s, (Math.floor(sz0) - sz0) * RES * s, wm.width * RES * s, wm.height * RES * s);
      p.globalCompositeOperation = 'source-over';
      const pg = new THREE.PlaneGeometry(2 * ZH, 2 * ZH, 160, 160); pg.rotateX(-Math.PI / 2); pg.translate(ZX, 0, ZZ);
      const pos = pg.attributes.position; for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)) + 0.05);
      pg.computeVertexNormals();
      const mat = withGrain(new THREE.MeshLambertMaterial({ map: canvasTex(pc), alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), 0.5, 0.55);
      const patch = new THREE.Mesh(pg, mat); patch.receiveShadow = true; scene.add(patch); }

    // ---------- buildings, in tiles so the camera and the shadow skip what they cannot see
    function facade(shop) {
      const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 128);
      if (shop) {
        x.fillStyle = '#e9e4dc'; x.fillRect(0, 6, 128, 26);
        x.fillStyle = '#3b3f44'; x.fillRect(8, 36, 112, 92);
        x.fillStyle = '#6c6f73'; for (let y = 38; y < 60; y += 4) x.fillRect(8, y, 112, 1.5);
        x.fillStyle = '#f4e3b0'; x.globalAlpha = 0.35; x.fillRect(14, 64, 100, 64); x.globalAlpha = 1;
      } else {
        x.fillStyle = '#2f4557'; x.fillRect(26, 22, 76, 70);
        x.fillStyle = '#e8edf0'; x.fillRect(26, 22, 76, 4); x.fillRect(62, 22, 4, 70);
        x.fillStyle = '#d7d2ca'; x.fillRect(16, 96, 96, 6);
        x.fillStyle = '#9aa0a6'; for (let i = 18; i < 112; i += 8) x.fillRect(i, 102, 2, 18);
        x.fillStyle = '#c9c4bb'; x.fillRect(0, 124, 128, 4);
      }
      return canvasTex(c, true);
    }
    const WALLS = ['#f2e3a9', '#f6f1e7', '#cfe6d4', '#f1cfc6', '#cfe0ef', '#efe0c8', '#e9d3e6', '#ffffff', '#d9e7b9', '#f3c98f'];
    const TOWER = ['#dfe6ea', '#c9d6de', '#eceae4', '#b8c8d2'];
    const bmats = [new THREE.MeshLambertMaterial({ vertexColors: true, map: facade(true) }),
                   new THREE.MeshLambertMaterial({ vertexColors: true, map: facade(false) }),
                   new THREE.MeshLambertMaterial({ vertexColors: true })];
    const TILE = 800, tiles = new Map(), solid = Grid(40), zoneBuildings = [], tanks = [];
    const STILE = 250, stiles = new Map();   // shadow casters: the same walls and roofs in small tiles, depth only
    const c = new THREE.Color(), cr = new THREE.Color();
    for (const b of D.buildings) {
      const h = b[0], f = b[1], n = f.length / 2; let cx = 0, cz = 0, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (let i = 0; i < n; i++) { const x = f[2 * i], z = f[2 * i + 1]; cx += x; cz += z; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      cx /= n; cz /= n;
      const sk = Math.floor(cx / STILE) * 100000 + Math.floor(cz / STILE); let ST = stiles.get(sk);
      if (!ST) stiles.set(sk, ST = { pos: [], idx: [] });
      const tk = Math.floor(cx / TILE) * 1000 + Math.floor(cz / TILE); let T = tiles.get(tk);
      if (!T) tiles.set(tk, T = { pos: [], nor: [], col: [], uv: [], idx: [[], [], []], v: 0 });
      const push = (x, y, z, nx, ny, nz, u, vv, cl) => { T.pos.push(x, y, z); T.nor.push(nx, ny, nz); T.uv.push(u, vv); T.col.push(cl.r, cl.g, cl.b); return T.v++; };
      const zone = inZone(cx, cz), r = hash(cx, cz), base = heightAt(cx, cz) - 1, top = base + 1 + h;
      c.set(h > 24 ? TOWER[(r * TOWER.length) | 0] : WALLS[(r * WALLS.length) | 0]);
      cr.set(h > 24 ? '#b9bcbd' : (r > 0.72 ? '#b5654c' : '#bdb8ae')).multiplyScalar(0.92 + 0.12 * hash(cz, cx));
      let area = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += f[2 * i] * f[2 * j + 1] - f[2 * j] * f[2 * i + 1]; }
      const ccw = area > 0, shopfront = zone && h < 40;
      let u = 0;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, ax = f[2 * i], az = f[2 * i + 1], bx = f[2 * j], bz = f[2 * j + 1], L = Math.hypot(bx - ax, bz - az);
        let nx = bz - az, nz = -(bx - ax); if (ccw) { nx = -nx; nz = -nz; } nx /= L || 1; nz /= L || 1;
        const u0 = u / 4, u1 = (u + L) / 4; u += L;
        const quad = (ya, yb, va, vb, grp) => {
          const a = push(ax, ya, az, nx, 0, nz, u0, va, c), q = push(bx, ya, bz, nx, 0, nz, u1, va, c),
                e = push(bx, yb, bz, nx, 0, nz, u1, vb, c), d = push(ax, yb, az, nx, 0, nz, u0, vb, c);
          if (ccw) T.idx[grp].push(a, e, q, a, d, e); else T.idx[grp].push(a, q, e, a, e, d);
        };
        const g1 = base + 1 + 3.4;
        if (shopfront && h > 5) { quad(base, g1, -1 / 3.4, 1, 0); quad(g1, top, 0, (top - g1) / 3.4, 1); }
        else quad(base, top, -1 / 3.4, (top - base - 1) / 3.4, 1);
      }
      const contour = []; for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(f[2 * i], f[2 * i + 1]));
      const v0 = T.v; for (let i = 0; i < n; i++) push(f[2 * i], top, f[2 * i + 1], 0, 1, 0, 0, 0, cr);
      const tris = THREE.ShapeUtils.triangulateShape(contour, []);
      for (const t of tris) T.idx[2].push(v0 + t[0], v0 + t[2], v0 + t[1]);
      { const s0 = ST.pos.length / 3;
        for (let i = 0; i < n; i++) ST.pos.push(f[2 * i], base, f[2 * i + 1], f[2 * i], top, f[2 * i + 1]);
        for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = s0 + 2 * i, b = s0 + 2 * j; ST.idx.push(a, b, b + 1, a, b + 1, a + 1); }
        for (const t of tris) ST.idx.push(s0 + 2 * t[0] + 1, s0 + 2 * t[1] + 1, s0 + 2 * t[2] + 1); }
      solid.addBox(x0, z0, x1, z1, { kind: 'poly', f, x0, z0, x1, z1, h: top });
      if (zone) {
        zoneBuildings.push(f);
        if (h < 22 && r < 0.65) tanks.push([cx + (hash(cx, 1) - .5) * 2, top, cz + (hash(cz, 2) - .5) * 2, hash(cx, cz + 9)]);
      }
    }
    for (const T of tiles.values()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(T.nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(T.col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T.uv, 2));
      g.setIndex([...T.idx[0], ...T.idx[1], ...T.idx[2]]);
      g.addGroup(0, T.idx[0].length, 0); g.addGroup(T.idx[0].length, T.idx[1].length, 1); g.addGroup(T.idx[0].length + T.idx[1].length, T.idx[2].length, 2);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, bmats); m.receiveShadow = true; scene.add(m);
      lod.push({ obj: m, c: g.boundingSphere.center, r: 4200 + g.boundingSphere.radius });
    }

    const shadowMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    for (const ST of stiles.values()) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(ST.pos, 3)); g.setIndex(ST.idx); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, shadowMat); m.castShadow = true; m.layers.set(1); scene.add(m);
    }

    // ---------- instancing in 300 m blocks: each block has its own bounding sphere, so the camera and the shadow
    // skip blocks they cannot see, and blocks far from the camera are hidden (see updateLod)
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), E = new THREE.Euler(), C = new THREE.Color();
    function instanced(geo, mat, items, place, shadow = true, colorOf, maxDist = 900) {
      const cells = new Map();
      items.forEach((it, i) => {
        place(it, i); M.compose(P, Q, S);
        const key = Math.floor(P.x / 300) * 100000 + Math.floor(P.z / 300); let c = cells.get(key);
        if (!c) cells.set(key, c = { m: [], c: [] });
        c.m.push(M.clone()); if (colorOf) c.c.push(colorOf(it, i, new THREE.Color()));
      });
      const made = [];
      for (const c of cells.values()) {
        const g = geo.clone(), im = new THREE.InstancedMesh(g, mat, c.m.length), box = new THREE.Box3();
        c.m.forEach((m, i) => { im.setMatrixAt(i, m); if (c.c.length) im.setColorAt(i, c.c[i]); box.expandByPoint(P.setFromMatrixPosition(m)); });
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += 20;
        im.castShadow = shadow; im.receiveShadow = true; im.frustumCulled = true; scene.add(im);   // r128 turns culling off for instanced meshes
        lod.push({ obj: im, c: g.boundingSphere.center, r: maxDist + g.boundingSphere.radius }); made.push(im);
      }
      return made;
    }

    { const geo = new THREE.CylinderGeometry(0.65, 0.65, 1.6, 10); geo.rotateZ(Math.PI / 2); geo.translate(0, 0.85, 0);
      instanced(geo, new THREE.MeshPhongMaterial({ color: 0xd7dadd, shininess: 80, specular: 0x999999 }), tanks,
        t => { P.set(t[0], t[1], t[2]); Q.setFromEuler(E.set(0, t[3] * Math.PI, 0)); S.set(1, 1, 1); }); }

    // ---------- trees
    const occ = new Uint8Array(1200 * 1200);   // 2 m grid of building footprints in the zone
    { const oc = document.createElement('canvas'); oc.width = oc.height = 1200; const o = oc.getContext('2d'); o.fillStyle = '#fff';
      for (const f of zoneBuildings) { o.beginPath(); for (let i = 0; i < f.length; i += 2) o.lineTo((f[i] - ZX + ZH) / 2, (f[i + 1] - ZZ + ZH) / 2); o.closePath(); o.fill(); }
      const d = o.getImageData(0, 0, 1200, 1200).data; for (let i = 0; i < occ.length; i++) occ[i] = d[i * 4 + 3] > 0; }
    const inBuilding = (x, z) => { const i = Math.floor((x - ZX + ZH) / 2), j = Math.floor((z - ZZ + ZH) / 2);
      return i >= 0 && j >= 0 && i < 1200 && j < 1200 && occ[j * 1200 + i] === 1; };
    const free = (x, z) => inZone(x, z) && !inBuilding(x, z) && classAt(x, z) !== CLS.WATER;
    const trees = [], palms = [];
    for (let i = 0; i < A.trees.length; i += 2) if (free(A.trees[i], A.trees[i + 1])) trees.push([A.trees[i], A.trees[i + 1]]);
    for (const r of A.roads) {
      if (r[0] > 2) continue; const f = r[3], beach = /Võ Nguyên Giáp/.test(r[4]), off = r[1] / 2 + 1.6, step = beach ? 11 : 13;
      for (let i = 0; i + 3 < f.length; i += 2) {
        const ax = f[i], az = f[i + 1], bx = f[i + 2], bz = f[i + 3], L = Math.hypot(bx - ax, bz - az); if (L < 4) continue;
        const nx = -(bz - az) / L, nz = (bx - ax) / L;
        for (let d = step / 2; d < L; d += step) for (const side of [-1, 1]) {
          const x = ax + (bx - ax) * d / L + nx * off * side, z = az + (bz - az) * d / L + nz * off * side;
          if (hash(x, z) < (beach ? 0.1 : 0.55) || !free(x, z)) continue;
          (beach ? palms : trees).push([x, z]);
        }
      }
    }
    for (const t of trees.concat(palms)) solid.addBox(t[0] - 0.4, t[1] - 0.4, t[0] + 0.4, t[1] + 0.4, { kind: 'post', x: t[0], z: t[1], r: 0.35 });
    { const trunk = new THREE.CylinderGeometry(0.18, 0.3, 1, 6); trunk.translate(0, 0.5, 0);
      const sz = t => 0.75 + hash(t[0], t[1]) * 0.6;
      instanced(trunk, new THREE.MeshLambertMaterial({ color: 0x6b5843 }), trees, t => { const k = sz(t); P.set(t[0], heightAt(t[0], t[1]), t[1]); Q.identity(); S.set(k * 0.9, 4.6 * k, k * 0.9); });
      const crown = new THREE.SphereGeometry(1, 9, 6), cp = crown.attributes.position;   // a lumpy, smooth-shaded canopy
      for (let i = 0; i < cp.count; i++) { const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i), n = 0.82 + 0.3 * hash(Math.round(x * 3), Math.round(y * 3) + Math.round(z * 3) * 7);
        cp.setXYZ(i, x * n, y * n * (y < 0 ? 0.6 : 1), z * n); }
      crown.computeVertexNormals();
      instanced(crown, new THREE.MeshLambertMaterial({ color: 0xffffff }), trees,
        t => { const k = sz(t); P.set(t[0], heightAt(t[0], t[1]) + 5.2 * k, t[1]); Q.setFromEuler(E.set(0, k * 9, 0)); S.set(2.0 * k, 1.7 * k, 2.0 * k); },
        true, (t, i, col) => col.setHSL(0.24 + hash(t[1], t[0]) * 0.08, 0.42, 0.26 + hash(t[0], 7) * 0.08));
      const ptr = new THREE.CylinderGeometry(0.16, 0.24, 1, 6); ptr.translate(0, 0.5, 0);
      const fr = new THREE.ConeGeometry(3.4, 1.6, 7, 1, true); fr.translate(0, -0.6, 0);
      const pl = t => 7 + hash(t[0], t[1]) * 4;
      instanced(ptr, new THREE.MeshLambertMaterial({ color: 0x8a7a62 }), palms, t => { P.set(t[0], heightAt(t[0], t[1]), t[1]); Q.setFromEuler(E.set((hash(t[1], 3) - .5) * 0.12, 0, (hash(t[0], 3) - .5) * 0.12)); S.set(1, pl(t), 1); });
      instanced(fr, new THREE.MeshLambertMaterial({ color: 0x4f7d34, side: THREE.DoubleSide }), palms, t => { P.set(t[0], heightAt(t[0], t[1]) + pl(t), t[1]); Q.setFromEuler(E.set(0, hash(t[0], t[1]) * 6, 0)); S.set(1, 1, 1); }); }

    // ---------- My Khe beach umbrellas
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
      instanced(top, new THREE.MeshLambertMaterial({ color: 0xffffff }), um, t => { P.set(t[0], heightAt(t[0], t[1]) - 0.2, t[1]); Q.identity(); S.set(1, 1, 1); }, true, (t, i, col) => col.set(UC[(t[2] * UC.length) | 0])); }

    // ---------- streets outside An Thuong: asphalt ribbons on the terrain. The city ground texture is ~5 m a pixel,
    // too coarse to ride on, so every road gets real geometry (with lane markings on the big ones), in 800 m tiles.
    { const mk = marked => { const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d');
        x.fillStyle = '#5f6266'; x.fillRect(0, 0, 64, 256);
        x.fillStyle = '#55585c'; x.fillRect(0, 0, 3, 256); x.fillRect(61, 0, 3, 256);   // darker gutters
        if (marked) { x.fillStyle = '#e8e6df'; x.fillRect(4, 0, 2, 256); x.fillRect(58, 0, 2, 256); x.fillRect(31, 0, 2, 150); }
        const t = canvasTex(c, true); t.wrapS = THREE.ClampToEdgeWrapping; return t; };
      const mats = [true, false].map(m => withGrain(new THREE.MeshLambertMaterial({ map: mk(m), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), 0.25, 0.45));
      const TS = 800, tiles = new Map(), STEP = 12;
      for (const r of D.roads) {
        if (r[1]) continue; const p = r[2], n = p.length / 2; if (n < 2) continue;
        const cls = r[0], w = ROADW[cls], hw = w / 2, lift = 0.1 + (5 - cls) * 0.02, marked = cls <= 2 ? 0 : 1;
        const pts = [];   // the polyline, cut every STEP metres so it follows the ground
        for (let i = 0; i < n - 1; i++) {
          const ax = p[2 * i], az = p[2 * i + 1], bx = p[2 * i + 2], bz = p[2 * i + 3], L = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.ceil(L / STEP));
          for (let j = 0; j < k; j++) pts.push([ax + (bx - ax) * j / k, az + (bz - az) * j / k]);
        }
        pts.push([p[2 * n - 2], p[2 * n - 1]]);
        let run = null, v = 0;
        const flush = () => { run = null; };
        for (let i = 0; i < pts.length; i++) {
          const [x, z] = pts[i], skip = inZone(x, z, -6) || classAt(x, z) === CLS.WATER;
          if (skip) { flush(); continue; }
          const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
          let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
          const nx = -dz, nz = dx, y = heightAt(x, z) + lift;
          if (i) v += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]) / 14;
          const key = Math.floor(x / TS) + ',' + Math.floor(z / TS) + ',' + marked;
          let T = tiles.get(key); if (!T) tiles.set(key, T = { pos: [], uv: [], idx: [], marked });
          if (run && run.T !== T) { // crossing into another tile: repeat the last pair there so the strip has no gap
            const q = run.last; const b0 = T.pos.length / 3; T.pos.push(...q.pos); T.uv.push(...q.uv); run = { T, base: b0 }; }
          const base = T.pos.length / 3, vp = [x + nx * hw, y, z + nz * hw, x - nx * hw, y, z - nz * hw], vu = [0, v, 1, v];
          T.pos.push(...vp); T.uv.push(...vu);
          if (run) T.idx.push(run.base, base, run.base + 1, run.base + 1, base, base + 1);
          run = { T, base, last: { pos: vp, uv: vu } };
        }
      }
      for (const T of tiles.values()) {
        if (!T.idx.length) continue;
        const g = new THREE.BufferGeometry(), np = T.pos.length / 3, nor = new Float32Array(np * 3);
        for (let i = 0; i < np; i++) nor[i * 3 + 1] = 1;
        g.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(T.uv, 2)); g.setIndex(T.idx); g.computeBoundingSphere();
        const m = new THREE.Mesh(g, mats[T.marked]); m.receiveShadow = true; m.renderOrder = 1; scene.add(m);
        lod.push({ obj: m, c: g.boundingSphere.center, r: 1700 + g.boundingSphere.radius });
      }
    }

    // ---------- bridges you can ride: a deck that rises from each bank, with parapets
    const bridges = [], bridgeGrid = Grid(40);
    { const deckMat = withGrain(new THREE.MeshLambertMaterial({ color: 0x8e8c88, side: THREE.DoubleSide }), 0.5, 0.5);
      const gold = new THREE.MeshStandardMaterial({ color: 0xe8b830, emissive: 0x4a3000, metalness: 0.6, roughness: 0.35 });
      const pos = [], nor = [], idx = [], spos = [], snor = [], sidx = [], dragon = [];
      for (const r of D.roads) {
        if (!r[1]) continue; const p = r[2], n = p.length / 2; if (n < 2) continue;
        const cum = [0]; for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]));
        const L = cum[n - 1]; if (L < 3) continue;
        const g0 = Math.max(0.6, heightAt(p[0], p[1])), g1 = Math.max(0.6, heightAt(p[2 * n - 2], p[2 * n - 1]));
        const over = Array.from({ length: 9 }, (_, k) => { const t = k / 8, i = Math.min(n - 2, Math.floor(t * (n - 1))); return classAt(p[2 * i], p[2 * i + 1]) === CLS.WATER; }).some(Boolean);
        const rise = over ? Math.min(7, L * 0.08) : Math.min(1.2, L * 0.05);
        const B = { p, cum, L, w: Math.max(7, ROADW[r[0]] * 1.1), name: r[3] || '', deckY: s => g0 + (g1 - g0) * (s / L) + rise * Math.min(1, Math.min(s, L - s) / Math.max(1, Math.min(L / 2, 60))) };
        bridges.push(B);
        for (let i = 0; i < n - 1; i++) {
          const ax = p[2 * i], az = p[2 * i + 1], bx = p[2 * i + 2], bz = p[2 * i + 3], w = B.w / 2 + 1;
          bridgeGrid.addBox(Math.min(ax, bx) - w, Math.min(az, bz) - w, Math.max(ax, bx) + w, Math.max(az, bz) + w, { B, i });
        }
        // deck ribbon, sides and parapets
        const hw = B.w / 2, steps = Math.max(2, Math.ceil(L / 6));
        const at = s => { let i = 1; while (i < n - 1 && cum[i] < s) i++; const t = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
          const x = p[2 * i - 2] + (p[2 * i] - p[2 * i - 2]) * t, z = p[2 * i - 1] + (p[2 * i + 1] - p[2 * i - 1]) * t;
          let dx = p[2 * i] - p[2 * i - 2], dz = p[2 * i + 1] - p[2 * i - 1]; const l = Math.hypot(dx, dz) || 1; return [x, z, dx / l, dz / l]; };
        const base = pos.length / 3, sbase = spos.length / 3;
        for (let k = 0; k <= steps; k++) {
          const s = L * k / steps, [x, z, dx, dz] = at(s), y = B.deckY(s), nx = -dz, nz = dx;
          pos.push(x + nx * hw, y, z + nz * hw, x - nx * hw, y, z - nz * hw); nor.push(0, 1, 0, 0, 1, 0);
          // parapet: inner top, outer top, outer bottom, each side
          for (const sd of [1, -1]) {
            const ex = x + nx * hw * sd, ez = z + nz * hw * sd;
            spos.push(ex, y + 1.1, ez, ex + nx * 0.3 * sd, y + 1.1, ez + nz * 0.3 * sd, ex + nx * 0.3 * sd, y - 1.4, ez + nz * 0.3 * sd, ex, y, ez);
            snor.push(-nx * sd, 0, -nz * sd, 0, 1, 0, nx * sd, 0, nz * sd, -nx * sd, 0, -nz * sd);
          }
          if (k < steps) {
            const a = base + k * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
            const sb = sbase + k * 8;
            for (const o of [0, 4]) for (let e = 0; e < 3; e++) { const q = sb + o + e, q2 = q + 8; sidx.push(q, q2, q + 1, q + 1, q2, q2 + 1); }
          }
          if (/Rồng/.test(B.name)) for (let m = 0; m < 3; m++) {
            const ss = s + m * 2; if (ss > L) continue; const [qx, qz] = at(ss);
            dragon.push([qx, B.deckY(ss) + 5 + 15 * Math.abs(Math.sin(ss / 38)), qz]);
          }
        }
      }
      const mk = (P_, N_, I_, mat) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P_, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(N_, 3)); g.setIndex(I_); g.computeVertexNormals();
        const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; scene.add(m); };
      mk(pos, nor, idx, deckMat); mk(spos, snor, sidx, new THREE.MeshLambertMaterial({ color: 0xd9d6cf, side: THREE.DoubleSide }));
      instanced(new THREE.SphereGeometry(2.1, 10, 8), gold, dragon, d => { P.set(d[0], d[1], d[2]); Q.identity(); S.set(1, 1, 1); }, true, null, 5000);
    }

    // ---------- Lady Buddha at Linh Ung
    { const lm = D.landmarks.find(l => /Lady Buddha/.test(l[0])), x = lm[1], z = lm[2], y = heightAt(x, z);
      const white = new THREE.MeshLambertMaterial({ color: 0xf4f2ec }), grp = new THREE.Group();
      [[new THREE.CylinderGeometry(14, 18, 10, 16), 5], [new THREE.CylinderGeometry(5, 9, 48, 16), 34], [new THREE.SphereGeometry(5, 16, 12), 62]]
        .forEach(([geo, yy]) => { const m = new THREE.Mesh(geo, white); m.position.y = yy; grp.add(m); });
      grp.position.set(x, y, z); scene.add(grp); }

    // ---------- places
    const KINDS = { bar: ['#e0559a', 'Bars & pubs'], cafe: ['#b07a4f', 'Cafés'], food: ['#e8742c', 'Food'], stay: ['#4c8fd6', 'Stay'],
                    shop: ['#8e7cc3', 'Shops'], gym: ['#2fb38a', 'Gyms'], service: ['#9aa4ad', 'Services'] };
    const pois = A.pois.map(p => ({ kind: p[0], name: p[1], x: p[2], z: p[3], y: heightAt(p[2], p[3]) }));
    if (pins) {
      const pin = new THREE.CylinderGeometry(0.08, 0.08, 4, 4); pin.translate(0, 2, 0);
      instanced(pin, new THREE.MeshLambertMaterial({ color: 0x555555 }), pois, p => { P.set(p.x, p.y, p.z); Q.identity(); S.set(1, 1, 1); }, false);
      instanced(new THREE.SphereGeometry(0.9, 10, 8), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x222222 }), pois,
        p => { P.set(p.x, p.y + 4.6, p.z); Q.identity(); S.set(1, 1, 1); }, false, (p, i, col) => col.set(KINDS[p.kind][0]));
    }

    // ---------- streets: names, nearest street, and a graph of the drivable network for traffic
    const segGrid = Grid(30), ways = [];
    const nodeKey = (x, z) => Math.round(x * 10) + ',' + Math.round(z * 10), nodes = new Map();
    D.roads.forEach(r => {
      const p = r[2], n = p.length / 2; if (n < 2) return;
      const cum = new Float32Array(n); for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]);
      const way = { id: ways.length, p, n, cum, L: cum[n - 1], cls: r[0], bridge: !!r[1], name: r[3] || '', w: ROADW[r[0]] };
      ways.push(way);
      for (const end of [0, n - 1]) { const k = nodeKey(p[2 * end], p[2 * end + 1]); let a = nodes.get(k); if (!a) nodes.set(k, a = []); a.push({ way, end: end === 0 ? 0 : 1 }); }
    });
    // interior nodes that touch another way's end also connect (OSM often splits only one of the two ways)
    for (const way of ways) for (let i = 1; i < way.n - 1; i++) {
      const a = nodes.get(nodeKey(way.p[2 * i], way.p[2 * i + 1])); if (a) { (way.mid = way.mid || new Map()).set(i, a); a.push({ way, end: -1, i }); }
    }
    const addSeg = (p, i, name, w, cls, way) => { const ax = p[2 * i], az = p[2 * i + 1], bx = p[2 * i + 2], bz = p[2 * i + 3];
      segGrid.addBox(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), { ax, az, bx, bz, name, w, cls, way, i }); };
    for (const way of ways) for (let i = 0; i < way.n - 1; i++) addSeg(way.p, i, way.name, way.w, way.cls, way);
    for (const r of A.roads) if (r[0] <= 3) for (let i = 0; i + 3 < r[3].length; i += 2) addSeg(r[3], i / 2, (r[4] || '').replace(/^Đường /, ''), r[1], r[0] + 10);
    const tmpList = [];
    function nearestRoad(x, z, maxD = 25, named = false, noBridge = false) {
      let best = null, bd = maxD * maxD;
      for (const s of segGrid.near(x, z, maxD, tmpList)) {
        if (named && !s.name) continue;
        if (noBridge && s.way && s.way.bridge) continue;
        const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / l2));
        const px = s.ax + dx * t, pz = s.az + dz * t, d2 = (x - px) ** 2 + (z - pz) ** 2;
        if (d2 < bd) { bd = d2; const l = Math.sqrt(l2); best = { x: px, z: pz, d: Math.sqrt(d2), name: s.name, w: s.w, dx: dx / l, dz: dz / l, way: s.way, i: s.i, t }; }
      }
      return best;
    }
    /** Every road segment within r of (x, z) (D.roads only: they carry their way, for traffic). */
    const segsNear = (x, z, r) => segGrid.near(x, z, r, []).filter(s => s.way);

    // ---------- what a vehicle stands on, and what stops it
    const bl = [];
    /** Height of the surface under (x, z) for something that was at height prevY: a bridge deck it is on, or the ground. */
    function surfaceAt(x, z, prevY) {
      const g = Math.max(heightAt(x, z), classAt(x, z) === CLS.WATER ? -50 : -1e9);
      let best = null, bestErr = 1e9;
      for (const it of bridgeGrid.near(x, z, 2, bl)) {
        const B = it.B, p = B.p, i = it.i, ax = p[2 * i], az = p[2 * i + 1], bx = p[2 * i + 2], bz = p[2 * i + 3];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = (( x - ax) * dx + (z - az) * dz) / l2;
        if (t < -0.02 || t > 1.02) continue;
        const lat = Math.abs((x - ax) * dz - (z - az) * dx) / Math.sqrt(l2); if (lat > B.w / 2 + 0.2) continue;
        const y = B.deckY(B.cum[i] + Math.max(0, Math.min(1, t)) * Math.sqrt(l2)), err = Math.abs(y - prevY);
        if ((err < 1.6 || y - g < 1.4) && err < bestErr) { best = { y, bridge: B }; bestErr = err; }
      }
      if (best) return { y: best.y, bridge: best.bridge, water: false };
      return { y: g, bridge: null, water: classAt(x, z) === CLS.WATER };
    }
    const sl = [];
    /** Push a circle at (x, z) of radius r out of buildings and posts. Returns {x, z, nx, nz, hit}. */
    function collide(x, z, r, y) {
      let hit = false, nx = 0, nz = 0;
      for (let iter = 0; iter < 3; iter++) {
        let moved = false;
        for (const o of solid.near(x, z, r + 1, sl)) {
          if (o.kind === 'post') {
            const dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz), m = r + o.r;
            if (d < m && d > 1e-6) { x = o.x + dx / d * m; z = o.z + dz / d * m; nx += dx / d; nz += dz / d; hit = moved = true; }
            continue;
          }
          if (x < o.x0 - r || x > o.x1 + r || z < o.z0 - r || z > o.z1 + r) continue;
          if (y !== undefined && y > o.h + 0.5) continue;   // riding on a bridge above a low roof
          const f = o.f, n = f.length / 2; let inside = false, bd = 1e9, bx = 0, bz = 0;
          for (let i = 0, j = n - 1; i < n; j = i++) {
            const xi = f[2 * i], zi = f[2 * i + 1], xj = f[2 * j], zj = f[2 * j + 1];
            if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
            const dx = xj - xi, dz = zj - zi, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / l2));
            const px = xi + dx * t, pz = zi + dz * t, d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; bx = px; bz = pz; }
          }
          if (!inside && bd >= r) continue;
          let ex = x - bx, ez = z - bz, el = Math.hypot(ex, ez) || 1; ex /= el; ez /= el;
          if (inside) { ex = -ex; ez = -ez; }
          x = bx + ex * r; z = bz + ez * r; nx += ex; nz += ez; hit = moved = true;
        }
        if (!moved) break;
      }
      const l = Math.hypot(nx, nz) || 1;
      return { x, z, nx: nx / l, nz: nz / l, hit };
    }

    let lodX = 1e9, lodZ = 1e9, lodK = 1;
    /** Hide what is far from the camera. Cheap; call every frame. `scale` stretches every distance (the map viewer zooms out). */
    function updateLod(cam, scale = 1) {
      if (Math.abs(cam.x - lodX) + Math.abs(cam.z - lodZ) < 20 && Math.abs(scale / lodK - 1) < 0.05) return; lodX = cam.x; lodZ = cam.z; lodK = scale;
      for (const l of lod) { const dx = l.c.x - cam.x, dz = l.c.z - cam.z, r = l.r * scale; l.obj.visible = dx * dx + dz * dz < r * r; }
    }

    return { W, H, heightAt, updateLod, classAt, CLS, zone: { x: ZX, z: ZZ, half: ZH }, inZone, inBuilding, free, pois, KINDS, landmarks: D.landmarks,
             ways, nodes, nodeKey, nearestRoad, segsNear, surfaceAt, collide, bridges, grain, withGrain, data };
  };
})(typeof window !== 'undefined' ? window : globalThis);
