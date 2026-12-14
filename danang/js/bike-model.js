// The player's scooter and rider, built from shapes. A 125 cc automatic in the style you see everywhere in Da Nang,
// with a rider in a half-helmet, t-shirt, shorts and flip-flops.
// Frame: forward +z, up +y, the rider's left is +x; origin on the ground halfway between the wheel contacts.
// DN.createBike(look) -> { root, update(state, dt, view), setLook(look), headPosition(v), setFirstPerson(on) }
(function (root) {
  'use strict';
  const DN = root.DN = root.DN || {};
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  DN.DEFAULT_LOOK = { paint: '#f3f1ec', seat: '#2b2522', helmet: '#d33b32', shirt: '#2f6fb5', shirtPattern: 'plain',
                      shorts: '#c8b48a', skin: '#e2b896', plate: '43B1-678.90' };

  // ---------- geometry helpers
  /** A side profile [[z, y], ...] (smoothed through a spline) extruded across the bike, centred on x. */
  function profile(pts, width, bevel = 0.03, smooth = true, taper) {
    const sh = new THREE.Shape(); sh.moveTo(pts[0][0], pts[0][1]);
    if (smooth) sh.splineThru(pts.slice(1).concat([pts[0]]).map(p => new THREE.Vector2(p[0], p[1])));
    else { pts.slice(1).forEach(p => sh.lineTo(p[0], p[1])); sh.closePath(); }
    const depth = Math.max(0.001, width - 2 * bevel);
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelSegments: 3, curveSegments: 22 });
    g.rotateY(-Math.PI / 2); g.translate(depth / 2, 0, 0);
    if (taper) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * taper(p.getZ(i), p.getY(i))); }
    g.computeVertexNormals();
    return g;
  }
  /** A capsule from y = 0 to y = len. */
  function capsule(r, len, radial = 14) {
    const pts = [], n = 6, body = Math.max(0, len - 2 * r);
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * r + 1e-4, r - Math.cos(a) * r)); }
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r + 1e-4, r + body + Math.sin(a) * r)); }
    return new THREE.LatheGeometry(pts, radial);
  }
  const UP = V(0, 1, 0), tmpQ = new THREE.Quaternion(), tv = V(0, 0, 0);
  /** Place a limb mesh (built along +y from 0) between two points in its parent's frame. */
  function aim(mesh, from, to) {
    mesh.position.copy(from); tv.subVectors(to, from).normalize(); mesh.quaternion.copy(tmpQ.setFromUnitVectors(UP, tv));
  }
  /** Two-bone IK: the middle joint for a chain from a to c with lengths l1, l2, bending toward pole. */
  function ik(a, c, l1, l2, pole, out) {
    const d = tv.subVectors(c, a), dist = Math.min(l1 + l2 - 1e-3, Math.max(Math.abs(l1 - l2) + 1e-3, d.length()));
    const dir = d.clone().normalize(), along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const perp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
    return out.copy(a).addScaledVector(dir, along).addScaledVector(perp, h);
  }

  // ---------- materials
  function mats(look) {
    const M = {
      paint: new THREE.MeshPhysicalMaterial({ color: look.paint, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06 }),
      trim: new THREE.MeshStandardMaterial({ color: 0x1d1f22, metalness: 0.1, roughness: 0.55 }),
      black: new THREE.MeshStandardMaterial({ color: 0x121314, metalness: 0.05, roughness: 0.85 }),
      seat: new THREE.MeshStandardMaterial({ color: look.seat, metalness: 0, roughness: 0.62 }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xe6e8ea, metalness: 1, roughness: 0.12 }),
      alloy: new THREE.MeshStandardMaterial({ color: 0x9fa4a9, metalness: 0.85, roughness: 0.32 }),
      engine: new THREE.MeshStandardMaterial({ color: 0x55595e, metalness: 0.7, roughness: 0.45 }),
      rubber: new THREE.MeshStandardMaterial({ color: 0x141414, metalness: 0, roughness: 0.92 }),
      disc: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 0.95, roughness: 0.25 }),
      caliper: new THREE.MeshStandardMaterial({ color: 0xc23a2a, metalness: 0.4, roughness: 0.4 }),
      head: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 1.2, metalness: 0.2, roughness: 0.1 }),
      tail: new THREE.MeshStandardMaterial({ color: 0x8a0d0d, emissive: 0xff1a10, emissiveIntensity: 0.6, roughness: 0.2 }),
      amber: new THREE.MeshStandardMaterial({ color: 0xe08a1c, emissive: 0x6a3400, roughness: 0.25 }),
      mirror: new THREE.MeshStandardMaterial({ color: 0xbfd6e6, metalness: 1, roughness: 0.03 }),
      skin: new THREE.MeshStandardMaterial({ color: look.skin, roughness: 0.62 }),
      shirt: new THREE.MeshStandardMaterial({ color: look.shirt, roughness: 0.85 }),
      shorts: new THREE.MeshStandardMaterial({ color: look.shorts, roughness: 0.9 }),
      helmet: new THREE.MeshPhysicalMaterial({ color: look.helmet, metalness: 0, roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.15, envMapIntensity: 0.5 }),
      shades: new THREE.MeshStandardMaterial({ color: 0x0b0d10, metalness: 0.6, roughness: 0.08 }),
      sole: new THREE.MeshStandardMaterial({ color: 0x2c2c2c, roughness: 0.9 }),
      hair: new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.9 }),
    };
    for (const k of ['skin', 'shirt', 'shorts', 'hair', 'sole', 'black', 'rubber', 'seat']) M[k].envMapIntensity = 0.45;
    return M;
  }

  function shirtTexture(pattern, color) {
    if (pattern === 'plain') return null;
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, 256, 256);
    if (pattern === 'stripes') { x.fillStyle = 'rgba(255,255,255,.85)'; for (let y = 0; y < 256; y += 32) x.fillRect(0, y, 256, 12); }
    if (pattern === 'hawaiian') {
      const flower = (cx, cy, r, col) => { x.fillStyle = col; for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; x.beginPath(); x.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, r * 0.9, r * 0.55, a, 0, 7); x.fill(); }
        x.fillStyle = '#ffd34d'; x.beginPath(); x.arc(cx, cy, r * 0.45, 0, 7); x.fill(); };
      const leaf = (cx, cy, a) => { x.save(); x.translate(cx, cy); x.rotate(a); x.fillStyle = '#2f7d4a'; x.beginPath(); x.ellipse(0, 0, 26, 9, 0, 0, 7); x.fill(); x.restore(); };
      for (let i = 0; i < 14; i++) leaf(DN.hash(i, 1) * 256, DN.hash(i, 2) * 256, DN.hash(i, 3) * 6);
      for (let i = 0; i < 10; i++) flower(DN.hash(i, 4) * 256, DN.hash(i, 5) * 256, 9 + DN.hash(i, 6) * 6, ['#ff6f61', '#ffffff', '#ff9bd2', '#ffb347'][i % 4]);
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.repeat.set(2, 1.5); return t;
  }

  function plateTexture(text) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 192; const x = c.getContext('2d');
    x.fillStyle = '#f4f4f0'; x.fillRect(0, 0, 256, 192); x.strokeStyle = '#111'; x.lineWidth = 8; x.strokeRect(6, 6, 244, 180);
    const [a, b] = String(text || '').toUpperCase().split('-');
    x.fillStyle = '#111'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = 'bold 70px "Arial Narrow", Arial, sans-serif';
    x.fillText(a || '', 128, 58); x.fillText(b || '', 128, 136);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }

  DN.createBike = function (look0) {
    let look = Object.assign({}, DN.DEFAULT_LOOK, look0 || {});
    const M = mats(look);
    const rootG = new THREE.Group(), lean = new THREE.Group(); rootG.add(lean);
    const add = (parent, geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };

    const WB = 1.28, RW = 0.29, FZ = 0.66, RZ = FZ - WB;

    // ---------- wheels
    function wheel(front) {
      const g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
      const tyre = new THREE.TorusGeometry(0.232, 0.058, 14, 48); tyre.rotateY(Math.PI / 2); add(spin, tyre, M.rubber);
      const tread = new THREE.TorusGeometry(0.288, 0.012, 6, 48); tread.rotateY(Math.PI / 2); add(spin, tread, M.rubber);
      const rim = new THREE.CylinderGeometry(0.19, 0.19, 0.075, 40, 1, true); rim.rotateZ(Math.PI / 2); add(spin, rim, M.alloy);
      const lip = new THREE.TorusGeometry(0.19, 0.01, 6, 40); lip.rotateY(Math.PI / 2);
      add(spin, lip, M.alloy, 0.037); add(spin, lip, M.alloy, -0.037);
      const spoke = new THREE.BoxGeometry(0.02, 0.15, 0.026); spoke.translate(0, 0.11, 0);
      for (let k = 0; k < 5; k++) for (const off of [-0.13, 0.13]) add(spin, spoke, M.alloy).rotation.x = k / 5 * Math.PI * 2 + off;   // five Y-spokes
      const hub = new THREE.CylinderGeometry(0.05, 0.05, 0.11, 16); hub.rotateZ(Math.PI / 2); add(spin, hub, M.alloy);
      if (front) {
        const disc = new THREE.CylinderGeometry(0.115, 0.115, 0.006, 32); disc.rotateZ(Math.PI / 2); add(spin, disc, M.disc, 0.055);
        const cal = add(g, new THREE.BoxGeometry(0.035, 0.09, 0.06), M.caliper, 0.07, 0.07, -0.09); cal.rotation.x = 0.6;
      } else {
        const drum = new THREE.CylinderGeometry(0.1, 0.1, 0.05, 24); drum.rotateZ(Math.PI / 2); add(g, drum, M.engine, -0.06);
      }
      return { g, spin };
    }
    const rear = wheel(false); rear.g.position.set(0, RW, RZ); lean.add(rear.g);

    // ---------- body
    const clamp01 = v => Math.max(0, Math.min(1, v));
    add(lean, profile([[0.24, 0.33], [0.36, 0.36], [0.44, 0.50], [0.50, 0.70], [0.52, 0.88], [0.50, 0.99], [0.43, 1.04], [0.36, 1.0], [0.31, 0.86], [0.27, 0.62], [0.245, 0.42]], 0.46, 0.05, true,
      (z, y) => (1 - 0.55 * clamp01((z - 0.3) / 0.22) ** 1.3) * (1 - 0.3 * clamp01((y - 0.75) / 0.3))), M.paint);
    add(lean, profile([[0.25, 0.4], [0.3, 0.86], [0.34, 0.99], [0.31, 0.99], [0.265, 0.84], [0.235, 0.4]], 0.4, 0.02, true), M.trim);   // inner leg shield
    add(lean, profile([[-0.19, 0.305], [0.31, 0.305], [0.33, 0.37], [-0.19, 0.37]], 0.36, 0.02, false), M.trim);            // floorboard
    add(lean, profile([[-0.2, 0.2], [0.3, 0.2], [0.3, 0.305], [-0.2, 0.305]], 0.3, 0.015, false), M.black);                // under the floor
    for (let i = 0; i < 6; i++) add(lean, new THREE.BoxGeometry(0.3, 0.006, 0.02), M.black, 0, 0.378, -0.14 + i * 0.08);   // floor mat ribs
    add(lean, profile([[-0.16, 0.31], [-0.14, 0.55], [-0.2, 0.68], [-0.4, 0.74], [-0.7, 0.78], [-0.88, 0.76], [-0.98, 0.7], [-0.96, 0.62], [-0.8, 0.55], [-0.6, 0.5], [-0.4, 0.4], [-0.25, 0.31]], 0.38, 0.05, true,
      (z, y) => (1 - 0.42 * clamp01((-z - 0.55) / 0.45) ** 1.5) * (1 - 0.25 * clamp01((0.55 - y) / 0.25))), M.paint);
    add(lean, profile([[-0.15, 0.7], [-0.17, 0.79], [-0.35, 0.83], [-0.62, 0.865], [-0.84, 0.865], [-0.9, 0.81], [-0.7, 0.775], [-0.4, 0.745], [-0.2, 0.71]], 0.31, 0.045), M.seat);
    add(lean, profile([[-0.98, 0.6], [-1.0, 0.66], [-0.985, 0.72], [-0.965, 0.66]], 0.22, 0.012), M.tail);                   // tail light
    for (const sx of [0.13, -0.13]) add(lean, new THREE.BoxGeometry(0.05, 0.03, 0.03), M.amber, sx, 0.66, -0.985);
    add(lean, profile([[-0.9, 0.56], [-1.03, 0.53], [-1.08, 0.38], [-1.02, 0.36], [-0.95, 0.47]], 0.17, 0.015), M.black);    // rear hugger, plate holder
    const plate = add(lean, new THREE.PlaneGeometry(0.19, 0.142), new THREE.MeshStandardMaterial({ map: plateTexture(look.plate), roughness: 0.5 }), 0, 0.45, -1.07);
    plate.rotation.set(-0.25, Math.PI, 0);
    const rail = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0.18, 0.8, -0.52), V(0.2, 0.83, -0.83), V(0, 0.86, -0.97), V(-0.2, 0.83, -0.83), V(-0.18, 0.8, -0.52)]), 32, 0.016, 8);
    add(lean, rail, M.trim);
    // engine and CVT case on the left, exhaust and shock on the right
    add(lean, profile([[-0.18, 0.27], [-0.22, 0.4], [-0.35, 0.45], [-0.6, 0.42], [-0.7, 0.3], [-0.64, 0.19], [-0.35, 0.17]], 0.1, 0.025), M.engine).position.x = 0.13;
    add(lean, profile([[-0.24, 0.3], [-0.27, 0.38], [-0.5, 0.4], [-0.58, 0.32], [-0.5, 0.25], [-0.3, 0.24]], 0.03, 0.01), M.chrome).position.x = 0.19;
    add(lean, new THREE.BoxGeometry(0.12, 0.14, 0.3), M.black, 0.1, 0.45, -0.42);                                         // air box
    add(lean, new THREE.BoxGeometry(0.16, 0.16, 0.22), M.engine, 0, 0.24, -0.15);                                          // cylinder
    const pipe = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, 0.18, -0.06), V(-0.08, 0.16, -0.26), V(-0.15, 0.27, -0.46)]), 20, 0.022, 8);
    add(lean, pipe, M.engine);
    const muff = new THREE.CylinderGeometry(0.07, 0.078, 0.48, 20); muff.rotateX(Math.PI / 2);
    const mf = add(lean, muff, M.trim, -0.17, 0.35, -0.72); mf.rotation.x = -0.18;
    const shield = new THREE.CylinderGeometry(0.083, 0.083, 0.3, 20, 1, true, -Math.PI * 0.95, Math.PI * 1.0); shield.rotateX(Math.PI / 2);
    const sh = add(lean, shield, M.chrome, -0.17, 0.35, -0.7); sh.rotation.x = -0.18;
    const cap = new THREE.CylinderGeometry(0.03, 0.03, 0.05, 12); cap.rotateX(Math.PI / 2); add(lean, cap, M.chrome, -0.17, 0.39, -0.98);
    const shock = new THREE.CylinderGeometry(0.028, 0.028, 0.32, 10); shock.translate(0, 0.16, 0);
    add(lean, shock, M.caliper, -0.13, 0.33, -0.62).rotation.x = 0.5;
    const coil = new THREE.TorusGeometry(0.035, 0.007, 6, 14); coil.rotateX(Math.PI / 2);
    for (let i = 0; i < 7; i++) add(lean, coil, M.chrome, -0.13, 0.36 + i * 0.038, -0.6 + i * 0.021);

    // ---------- steering: fork, front wheel, mudguard, handlebar cover with the headlight, bars, mirrors, the speedo
    const head = new THREE.Group(); head.position.set(0, 0.98, 0.44); head.rotation.x = -0.309; lean.add(head);
    const bars = new THREE.Group(); head.add(bars);
    const AX = -0.724;   // front axle on the steering axis
    const front = wheel(true); front.g.position.set(0, AX, 0); front.g.rotation.x = 0.309; bars.add(front.g);
    for (const sx of [0.078, -0.078]) {
      const lo = new THREE.CylinderGeometry(0.03, 0.03, 0.3, 12); lo.translate(0, 0.15, 0); add(bars, lo, M.alloy, sx, AX, 0);
      const up = new THREE.CylinderGeometry(0.023, 0.023, 0.42, 12); up.translate(0, 0.21, 0); add(bars, up, M.chrome, sx, AX + 0.28, 0);
    }
    { const s = new THREE.Shape(); const r0 = 0.315, r1 = 0.345, a0 = 0.45, a1 = 2.55;
      s.moveTo(Math.cos(a0) * r1, Math.sin(a0) * r1); s.absarc(0, 0, r1, a0, a1, false); s.lineTo(Math.cos(a1) * r0, Math.sin(a1) * r0); s.absarc(0, 0, r0, a1, a0, true);
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 3, curveSegments: 32 });
      g.rotateY(-Math.PI / 2); g.translate(0.06, 0, 0); const m = add(bars, g, M.paint, 0, AX, 0); m.rotation.x = 0.309; }
    add(bars, profile([[-0.12, 0.02], [0.1, 0.0], [0.2, 0.06], [0.19, 0.15], [0.03, 0.19], [-0.12, 0.15]], 0.32, 0.045, true, z => 1 - 0.4 * clamp01((z - 0.05) / 0.17)), M.paint);
    const lamp = add(bars, profile([[0.19, 0.045], [0.225, 0.075], [0.215, 0.13], [0.185, 0.14]], 0.2, 0.02), M.head);
    void lamp;
    for (const sx of [0.155, -0.155]) add(bars, new THREE.BoxGeometry(0.05, 0.025, 0.04), M.amber, sx, 0.1, 0.18);
    // the speedometer: a little screen facing the rider
    const dash = document.createElement('canvas'); dash.width = 256; dash.height = 128; const dg = dash.getContext('2d');
    const dashTex = new THREE.CanvasTexture(dash); dashTex.encoding = THREE.sRGBEncoding;
    const dashM = add(bars, new THREE.PlaneGeometry(0.17, 0.085), new THREE.MeshStandardMaterial({ map: dashTex, emissive: 0xffffff, emissiveMap: dashTex, emissiveIntensity: 0.55, roughness: 0.25 }), 0, 0.185, -0.035);
    dashM.rotation.set(-1.0, Math.PI, 0); dashM.castShadow = false;
    let dashShown = -1;
    function drawDash(kmh, rpm) {
      const k = Math.round(kmh); if (k === dashShown) return; dashShown = k;
      dg.fillStyle = '#0d1418'; dg.fillRect(0, 0, 256, 128);
      dg.strokeStyle = '#2a3a44'; dg.lineWidth = 10; dg.beginPath(); dg.arc(128, 128, 104, Math.PI, 2 * Math.PI); dg.stroke();
      dg.strokeStyle = kmh > 60 ? '#ff6a4d' : '#59d3ff'; dg.beginPath(); dg.arc(128, 128, 104, Math.PI, Math.PI + Math.PI * Math.min(1, kmh / 120)); dg.stroke();
      dg.fillStyle = '#eaf6ff'; dg.font = 'bold 54px system-ui, sans-serif'; dg.textAlign = 'center'; dg.fillText(String(k), 128, 112);
      dg.font = '16px system-ui, sans-serif'; dg.fillStyle = '#8fb3c4'; dg.fillText('km/h', 200, 118);
      dg.fillStyle = '#7bd88f'; dg.fillRect(18, 104, 34 * 0.8, 8); dg.strokeStyle = '#8fb3c4'; dg.lineWidth = 1; dg.strokeRect(18, 104, 34, 8);
      dashTex.needsUpdate = true; void rpm;
    }
    drawDash(0, 0);
    const barPath = new THREE.CatmullRomCurve3([V(0.37, 0.135, -0.15), V(0.22, 0.125, -0.09), V(0, 0.125, -0.075), V(-0.22, 0.125, -0.09), V(-0.37, 0.135, -0.15)]);
    add(bars, new THREE.TubeGeometry(barPath, 30, 0.012, 8), M.trim);
    const GRIP = [V(0.335, 0.132, -0.13), V(-0.335, 0.132, -0.13)];
    for (const [i, g] of GRIP.entries()) {
      const gg = new THREE.CylinderGeometry(0.019, 0.019, 0.12, 12); gg.rotateZ(Math.PI / 2);
      const m = add(bars, gg, M.black, g.x, g.y, g.z); m.rotation.y = i ? -0.35 : 0.35;
      const lever = new THREE.BoxGeometry(0.15, 0.012, 0.018); const lv = add(bars, lever, M.alloy, g.x * 0.94, g.y + 0.01, g.z + 0.06); lv.rotation.y = i ? -0.3 : 0.3;
      const stalk = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(g.x * 0.66, 0.15, -0.05), V(g.x * 0.76, 0.26, -0.03), V(g.x * 0.84, 0.36, -0.02)]), 10, 0.007, 6);
      add(bars, stalk, M.trim);
      const mh = new THREE.SphereGeometry(1, 20, 12); mh.scale(0.06, 0.038, 0.016);
      const mb = add(bars, mh, M.black, g.x * 0.86, 0.385, -0.02); mb.rotation.y = i ? 0.25 : -0.25;
      const mg = new THREE.CircleGeometry(1, 20); mg.scale(0.054, 0.033, 1);
      const mm = add(bars, mg, M.mirror, g.x * 0.86, 0.385, -0.037); mm.rotation.y = Math.PI + (i ? 0.25 : -0.25); mm.castShadow = false;
    }

    // ---------- rider
    const rider = new THREE.Group(); lean.add(rider);
    const PELVIS = V(0, 0.93, -0.38);
    const torso = new THREE.Group(); torso.position.copy(PELVIS); rider.add(torso);
    const torsoGeo = new THREE.LatheGeometry([[0, 0], [0.135, 0.01], [0.165, 0.08], [0.155, 0.2], [0.17, 0.33], [0.18, 0.44], [0.16, 0.52], [0.09, 0.565], [0, 0.575]].map(p => new THREE.Vector2(p[0] + 1e-4, p[1])), 24);
    torsoGeo.scale(1.12, 1, 0.74);
    const torsoM = add(torso, torsoGeo, M.shirt);
    const hipsGeo = new THREE.SphereGeometry(1, 20, 12); hipsGeo.scale(0.16, 0.09, 0.13); add(torso, hipsGeo, M.shorts, 0, 0.03, 0);
    const neck = new THREE.CylinderGeometry(0.045, 0.05, 0.1, 12); neck.translate(0, 0.05, 0);
    const headG = new THREE.Group(); headG.position.set(0, 0.56, 0.01); torso.add(headG);
    add(headG, neck, M.skin);
    const skull = new THREE.SphereGeometry(1, 28, 20); skull.scale(0.092, 0.112, 0.102); add(headG, skull, M.skin, 0, 0.17, 0.01);
    const jaw = new THREE.SphereGeometry(1, 20, 12); jaw.scale(0.075, 0.06, 0.08); add(headG, jaw, M.skin, 0, 0.1, 0.03);
    add(headG, new THREE.SphereGeometry(0.018, 10, 8), M.skin, 0, 0.15, 0.108);                                         // nose
    for (const sx of [0.092, -0.092]) { const e = new THREE.SphereGeometry(1, 10, 8); e.scale(0.012, 0.025, 0.018); add(headG, e, M.skin, sx, 0.16, 0); }
    const hair = new THREE.SphereGeometry(0.1, 20, 12, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.3); add(headG, hair, M.hair, 0, 0.19, -0.012);
    const shades = new THREE.BoxGeometry(0.16, 0.034, 0.02); add(headG, shades, M.shades, 0, 0.185, 0.098);
    for (const sx of [0.085, -0.085]) add(headG, new THREE.BoxGeometry(0.008, 0.008, 0.1), M.shades, sx, 0.19, 0.05);
    const helmet = new THREE.SphereGeometry(0.128, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.52); helmet.scale(0.95, 0.92, 1.06);
    add(headG, helmet, M.helmet, 0, 0.2, -0.004);
    const brim = new THREE.CylinderGeometry(0.148, 0.135, 0.012, 32, 1, false, -1.0, 2.0); const br = add(headG, brim, M.helmet, 0, 0.205, 0.01); br.rotation.x = 0.16;
    const edge = new THREE.TorusGeometry(0.124, 0.007, 6, 40); edge.rotateX(Math.PI / 2); edge.scale(0.95, 1, 1.06); add(headG, edge, M.black, 0, 0.198, -0.004);
    const strap = new THREE.TorusGeometry(0.085, 0.005, 4, 24, Math.PI); strap.rotateY(Math.PI / 2); strap.rotateX(Math.PI); add(headG, strap, M.black, 0, 0.17, 0.01);

    const UA = 0.3, FA = 0.28, TH = 0.45, SH = 0.44;
    const limbs = {};
    for (const side of [1, -1]) {
      const s = side > 0 ? 'L' : 'R';
      limbs['ua' + s] = add(rider, capsule(0.048, UA), M.skin);
      limbs['sl' + s] = add(rider, capsule(0.062, 0.17), M.shirt);
      limbs['fa' + s] = add(rider, capsule(0.04, FA), M.skin);
      const hand = new THREE.SphereGeometry(1, 12, 10); hand.scale(0.042, 0.03, 0.055); limbs['hd' + s] = add(rider, hand, M.skin);
      limbs['th' + s] = add(rider, capsule(0.078, TH), M.shorts);
      limbs['sn' + s] = add(rider, capsule(0.05, SH), M.skin);
      const footG = new THREE.Group(); rider.add(footG); limbs['ft' + s] = footG;
      const foot = new THREE.SphereGeometry(1, 14, 10); foot.scale(0.045, 0.03, 0.12); add(footG, foot, M.skin, 0, 0.03, 0.05);
      add(footG, new THREE.BoxGeometry(0.1, 0.015, 0.26), M.sole, 0, 0.008, 0.05);
      add(footG, new THREE.BoxGeometry(0.008, 0.03, 0.05), M.sole, 0, 0.03, 0.1);
    }

    // ---------- per frame
    const m4 = new THREE.Matrix4(), v1 = V(0, 0, 0), v2 = V(0, 0, 0), v3 = V(0, 0, 0), elbow = V(0, 0, 0);
    const shoulder = s => torso.localToWorld(v1.set(0.2 * s, 0.49, 0.0)).applyMatrix4(m4);
    function update(st, dt) {
      rootG.position.set(st.x, st.y, st.z); rootG.rotation.y = st.yaw;
      lean.rotation.set(st.pitch || 0, 0, st.lean);
      bars.rotation.y = st.steer;
      rear.spin.rotation.x = st.wheel; front.spin.rotation.x = st.wheel;
      const v = Math.abs(st.speed);
      torso.rotation.x = 0.2 + 0.14 * Math.min(1, v / 18) - (st.accel || 0) * 0.015;
      torso.rotation.z = -st.lean * 0.12;
      headG.rotation.set(-0.1 - 0.12 * Math.min(1, v / 18), -st.steer * 0.6 + (st.look || 0), -st.lean * 0.55);
      rootG.updateMatrixWorld(true);
      m4.copy(rider.matrixWorld).invert();
      // arms reach for the grips, elbows out and down
      for (const side of [1, -1]) {
        const s = side > 0 ? 'L' : 'R';
        const S = shoulder(side).clone();
        const Hd = bars.localToWorld(v2.copy(GRIP[side > 0 ? 0 : 1])).applyMatrix4(m4);
        ik(S, Hd, UA, FA, V(side * 0.9, -0.5, -0.2), elbow);
        aim(limbs['ua' + s], S, elbow); aim(limbs['sl' + s], S, elbow); aim(limbs['fa' + s], elbow, Hd);
        limbs['hd' + s].position.copy(Hd); limbs['hd' + s].quaternion.copy(limbs['fa' + s].quaternion);
        // legs: feet on the floorboard; the left one goes down to the road when stopped
        const hip = torso.localToWorld(v3.set(side * 0.1, 0.02, 0.03)).applyMatrix4(m4).clone();
        const board = V(side * 0.12, 0.38, 0.08), ground = V(side * 0.36, 0.035 - side * 0.36 * Math.tan(st.lean), -0.08);
        const k = side > 0 ? st.footDown : st.footDown * 0.25;
        const F = board.clone().lerp(ground.setX(side * (0.12 + 0.24 * (side > 0 ? 1 : 0.4))), k);
        const knee = ik(hip, F.clone().add(V(0, 0.06, -0.02)), TH, SH, V(side * 0.35, 0.6, 1).normalize(), V(0, 0, 0));
        aim(limbs['th' + s], hip, knee); aim(limbs['sn' + s], knee, F.clone().add(V(0, 0.06, -0.02)));
        limbs['ft' + s].position.copy(F); limbs['ft' + s].rotation.set(0, side * 0.12 * k, 0);
      }
      drawDash(v * 3.6, st.rpm);
    }

    function setLook(l) {
      look = Object.assign({}, look, l);
      M.paint.color.set(look.paint); M.seat.color.set(look.seat); M.helmet.color.set(look.helmet);
      M.shorts.color.set(look.shorts); M.skin.color.set(look.skin);
      const tex = shirtTexture(look.shirtPattern, look.shirt);
      if (M.shirt.map) M.shirt.map.dispose();
      M.shirt.map = tex; M.shirt.color.set(tex ? '#ffffff' : look.shirt); M.shirt.needsUpdate = true;
      plate.material.map.dispose(); plate.material.map = plateTexture(look.plate); plate.material.needsUpdate = true;
    }
    setLook(look);

    return {
      root: rootG, update, setLook, get look() { return look; },
      headPosition: out => headG.localToWorld(out.set(0, 0.26, 0.0)),
      setFirstPerson(on) { headG.visible = !on; torsoM.visible = !on; },
      setEnv(env) { for (const k in M) { M[k].envMap = env; M[k].needsUpdate = true; } },
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
