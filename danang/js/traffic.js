// Traffic: scooters (most of it, this is Da Nang) and a few cars and taxis riding the real road network around the
// player, on the right, slowing behind whoever is in front and honking when you block them.
// Every kind of part is one InstancedMesh, so fifty vehicles cost a handful of draw calls.
// DN.createTraffic(world, scene, opts) -> { update(dt, player, camera), collide(x, z, r), vehicles }
(function (root) {
  'use strict';
  const DN = root.DN = root.DN || {};
  const G = 9.81;

  /** Merge simple indexed geometries (position + normal), giving each its own vertex colour. */
  function merge(parts) {
    let nv = 0, ni = 0;
    for (const [g] of parts) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
    let v = 0, i = 0; const c = new THREE.Color();
    for (const [g, colour, m] of parts) {
      if (m) g.applyMatrix4(m);
      const p = g.attributes.position, n = g.attributes.normal; c.set(colour);
      for (let k = 0; k < p.count; k++) { pos.set([p.getX(k), p.getY(k), p.getZ(k)], (v + k) * 3); nor.set([n.getX(k), n.getY(k), n.getZ(k)], (v + k) * 3); col.set([c.r, c.g, c.b], (v + k) * 3); }
      if (g.index) for (let k = 0; k < g.index.count; k++) idx[i++] = g.index.getX(k) + v; else for (let k = 0; k < p.count; k++) idx[i++] = k + v;
      v += p.count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3)); out.setIndex(new THREE.BufferAttribute(idx, 1));
    out.computeBoundingSphere(); return out;
  }
  const at = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
  const cyl = (r, h, seg = 12) => { const g = new THREE.CylinderGeometry(r, r, h, seg); g.rotateZ(Math.PI / 2); return g; };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const ball = (sx, sy, sz) => { const g = new THREE.SphereGeometry(1, 12, 8); g.scale(sx, sy, sz); return g; };

  function scooterParts() {
    const W = '#ffffff', D = '#1a1a1a', S = '#3a3330';
    return {
      body: merge([[cyl(0.27, 0.11), D, at(0, 0.27, 0.64)], [cyl(0.27, 0.11), D, at(0, 0.27, -0.64)], [cyl(0.17, 0.12), '#9a9ea3', at(0, 0.27, 0.64)],
        [box(0.4, 0.62, 0.22), W, at(0, 0.68, 0.4, -0.25)], [box(0.3, 0.18, 0.28), W, at(0, 1.0, 0.45, -0.2)], [box(0.34, 0.07, 0.5), D, at(0, 0.33, 0.06)],
        [box(0.36, 0.34, 0.75), W, at(0, 0.58, -0.55)], [box(0.3, 0.09, 0.62), S, at(0, 0.8, -0.5)], [cyl(0.02, 0.7), D, at(0, 1.06, 0.33)],
        [box(0.18, 0.06, 0.03), '#c41a10', at(0, 0.7, -0.94)], [cyl(0.06, 0.4), '#c9ccd0', at(-0.17, 0.35, -0.72, 0, Math.PI / 2, 0)]]),
      clothes: merge([[ball(0.18, 0.28, 0.13), W, at(0, 1.16, -0.33, 0.25)], [ball(0.08, 0.08, 0.24), W, at(0.1, 0.92, -0.17, 0.15)], [ball(0.08, 0.08, 0.24), W, at(-0.1, 0.92, -0.17, 0.15)],
        [ball(0.06, 0.13, 0.06), W, at(0.2, 1.3, -0.27, 0.6)], [ball(0.06, 0.13, 0.06), W, at(-0.2, 1.3, -0.27, 0.6)]]),
      skin: merge([[ball(0.09, 0.11, 0.1), '#d9a982', at(0, 1.52, -0.25)], [cyl(0.04, 0.42), '#d9a982', at(0.25, 1.18, -0.02, 0, Math.PI / 2, 0.9)],
        [cyl(0.04, 0.42), '#d9a982', at(-0.25, 1.18, -0.02, 0, Math.PI / 2, -0.9)], [cyl(0.045, 0.42), '#d9a982', at(0.12, 0.62, 0.02, 0, 0, Math.PI / 2)],
        [cyl(0.045, 0.42), '#d9a982', at(-0.12, 0.62, 0.02, 0, 0, Math.PI / 2)]]),
      helmet: merge([[new THREE.SphereGeometry(0.125, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), W, at(0, 1.56, -0.25)], [new THREE.CylinderGeometry(0.15, 0.14, 0.01, 14, 1, false, -1, 2), W, at(0, 1.565, -0.24, 0.15)]]),
    };
  }
  function carParts() {
    const W = '#ffffff', D = '#18191b', G2 = '#20303a';
    const wheels = [[0.8, 1.35], [-0.8, 1.35], [0.8, -1.35], [-0.8, -1.35]].map(([x, z]) => [cyl(0.32, 0.22, 14), D, at(x, 0.32, z)]);
    return {
      body: merge([[box(1.76, 0.62, 4.3), W, at(0, 0.66, 0)], [box(1.6, 0.12, 1.2), W, at(0, 1.02, 1.45, 0.08)], [box(1.5, 0.1, 2.0), W, at(0, 1.5, -0.25)]]),
      dark: merge(wheels.concat([[box(1.58, 0.48, 2.2), G2, at(0, 1.22, -0.2)], [box(1.4, 0.06, 0.1), '#e8e8e0', at(0, 0.72, 2.16)], [box(1.4, 0.08, 0.05), '#b0140c', at(0, 0.8, -2.16)]])),
    };
  }

  DN.createTraffic = function (world, scene, opts = {}) {
    const N = opts.count || 46;
    const lam = c => new THREE.MeshLambertMaterial({ vertexColors: true, color: c || 0xffffff });
    const S = scooterParts(), CP = carParts();
    const mk = (geo, mat, n, colors) => { const im = new THREE.InstancedMesh(geo, mat, n); im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      if (colors) im.setColorAt(0, new THREE.Color()); scene.add(im); return im; };
    const IM = { body: mk(S.body, lam(), N, true), clothes: mk(S.clothes, lam(), N, true), skin: mk(S.skin, lam(), N), helmet: mk(S.helmet, lam(), N, true),
                 car: mk(CP.body, lam(), N, true), carDark: mk(CP.dark, lam(), N) };
    const PAINT = ['#f3f1ec', '#1d1f22', '#b8202a', '#2d5fa8', '#9aa3ab', '#e3d6b8', '#8fd1c4', '#6b2a3a', '#f0c419', '#ffffff', '#c9cdd1', '#203040'];
    const SHIRT = ['#ffffff', '#1d1f22', '#2f6fb5', '#d94b3d', '#f2c230', '#3e8e5e', '#ff8fb1', '#7a5cc2', '#f28c28', '#9fb9d0', '#c3ad8a'];
    const HELMET = ['#ffffff', '#d33b32', '#1b1b1b', '#f2c230', '#2f6fb5', '#ff7fae', '#5d6b3a', '#e9e2d0'];
    const CAR = ['#ffffff', '#f4f4f0', '#26a65b', '#1e1f22', '#c0c5ca', '#b02a24', '#2b4c7e', '#ffffff', '#00a14b'];
    const vehicles = [];
    const rnd = Math.random, pick = a => a[(rnd() * a.length) | 0];

    function pointAt(w, s) {
      s = Math.max(0, Math.min(w.L, s)); let lo = 0, hi = w.n - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (w.cum[m] <= s) lo = m; else hi = m; }
      const seg = (w.cum[lo + 1] - w.cum[lo]) || 1, t = (s - w.cum[lo]) / seg;
      const ax = w.p[2 * lo], az = w.p[2 * lo + 1], bx = w.p[2 * lo + 2], bz = w.p[2 * lo + 3];
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, tx: (bx - ax) / seg, tz: (bz - az) / seg, i: lo };
    }
    const SPEED = [13, 11, 9.5, 8, 6.5, 4.5];
    function spawn(v, px, pz, camFx, camFz, first) {
      for (let tries = 0; tries < 12; tries++) {
        const a = rnd() * Math.PI * 2, d = first ? 25 + rnd() * 230 : 140 + rnd() * 150;
        const x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
        if (!first && tries < 8 && (Math.cos(a) * camFx + Math.sin(a) * camFz) > 0.3) continue;   // appear out of sight
        const segs = world.segsNear(x, z, 45).filter(s => s.way.cls <= 5 && s.way.L > 20);
        if (!segs.length) continue;
        const sg = pick(segs), w = sg.way;
        v.way = w; v.s = w.cum[sg.i] + rnd() * (w.cum[sg.i + 1] - w.cum[sg.i]); v.dir = rnd() < 0.5 ? 1 : -1;
        v.car = rnd() < 0.14 && w.cls <= 3;
        v.cruise = SPEED[Math.min(5, w.cls)] * (0.75 + rnd() * 0.4) * (v.car ? 0.9 : 1);
        v.speed = v.cruise * 0.8; v.lane = v.car ? 0.25 : 0.3 + rnd() * 0.35; v.lean = 0; v.blocked = 0; v.honked = 0;
        v.paint = new THREE.Color(v.car ? pick(CAR) : pick(PAINT)); v.shirt = new THREE.Color(pick(SHIRT)); v.helmet = new THREE.Color(pick(HELMET));
        const p = place(v); v.x = p.x; v.z = p.z; v.yaw = p.yaw; v.y = world.surfaceAt(v.x, v.z, 0).y;
        return true;
      }
      v.way = null; return false;
    }
    function place(v) {
      const p = pointAt(v.way, v.s), fx = p.tx * v.dir, fz = p.tz * v.dir, half = Math.max(2.5, v.way.w / 2);
      const off = half * v.lane;                                     // keep right: right of forward is (-fz, fx)
      return { x: p.x - fz * off, z: p.z + fx * off, yaw: Math.atan2(fx, fz), fx, fz, i: p.i };
    }
    function nextWay(v, endNode, fromMid) {
      const key = world.nodeKey(v.way.p[2 * endNode], v.way.p[2 * endNode + 1]);
      const opts = (world.nodes.get(key) || []).filter(c => c.way !== v.way && c.way.cls <= 5 && c.way.L > 8);
      if (!opts.length) { if (!fromMid) v.dir = -v.dir; return; }
      const c = pick(opts); v.way = c.way;
      if (c.end === 0) { v.s = 0; v.dir = 1; } else if (c.end === 1) { v.s = c.way.L; v.dir = -1; } else { v.s = c.way.cum[c.i]; v.dir = rnd() < 0.5 ? 1 : -1; }
      v.cruise = SPEED[Math.min(5, c.way.cls)] * (0.75 + rnd() * 0.4) * (v.car ? 0.9 : 1);
    }

    for (let i = 0; i < N; i++) vehicles.push({ id: i });
    let started = false;
    const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, 'YXZ'), P = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1), ZERO = new THREE.Vector3(0, 0, 0);
    const hidden = new THREE.Matrix4().compose(new THREE.Vector3(0, -999, 0), Q, ZERO);

    function update(dt, player, cam) {
      const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
      if (!started) { started = true; for (const v of vehicles) spawn(v, player.x, player.z, fx, fz, true); }
      dt = Math.min(dt, 0.05);
      for (const v of vehicles) {
        if (!v.way || Math.hypot(v.x - player.x, v.z - player.z) > 330) { spawn(v, player.x, player.z, fx, fz, false); if (!v.way) continue; }
        // who is ahead of me?
        const hx = Math.sin(v.yaw), hz = Math.cos(v.yaw); let limit = v.cruise;
        const ahead = (ox, oz, ospeed, len) => {
          const dx = ox - v.x, dz = oz - v.z, along = dx * hx + dz * hz, lat = Math.abs(dx * hz - dz * hx);
          if (along > 0 && along < 11 + len && lat < (v.car ? 1.8 : 1.2) + (len > 2 ? 0.6 : 0)) limit = Math.min(limit, Math.max(0, ospeed) * 0.9 + Math.max(0, along - 3 - len) * 0.8);
          return along > 0 && along < 7 && lat < 1.4;
        };
        const blockedByPlayer = ahead(player.x, player.z, player.speed * (Math.sin(player.yaw) * hx + Math.cos(player.yaw) * hz), 0.6);
        for (const o of vehicles) if (o !== v && o.way && Math.abs(o.x - v.x) < 16 && Math.abs(o.z - v.z) < 16) ahead(o.x, o.z, o.speed * (Math.sin(o.yaw) * hx + Math.cos(o.yaw) * hz), o.car ? 2.2 : 0.7);
        v.speed += Math.max(-7, Math.min(2.2, (limit - v.speed) * 2)) * dt;
        if (blockedByPlayer && v.speed < 1) { v.blocked += dt; if (v.blocked > 1.2 && v.honked <= 0) { v.honked = 2 + rnd() * 3; opts.onHonk && opts.onHonk(v.x, v.z, v.car); } } else v.blocked = 0;
        v.honked -= dt;
        // ride along the way; at its ends (and sometimes at junctions in its middle) take another one
        const before = pointAt(v.way, v.s).i; v.s += v.dir * v.speed * dt;
        if (v.s >= v.way.L) { v.s = v.way.L; nextWay(v, v.way.n - 1); }
        else if (v.s <= 0) { v.s = 0; nextWay(v, 0); }
        else if (v.way.mid) {
          const now = pointAt(v.way, v.s).i, k = v.dir > 0 ? now : before;
          if (now !== before && v.way.mid.has(k) && rnd() < 0.35) nextWay(v, k, true);
        }
        const p = place(v);
        const k = 1 - Math.exp(-7 * dt), oldYaw = v.yaw;
        v.x += (p.x - v.x) * k; v.z += (p.z - v.z) * k;
        let dy = p.yaw - v.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); v.yaw += dy * (1 - Math.exp(-6 * dt));
        const yawRate = Math.atan2(Math.sin(v.yaw - oldYaw), Math.cos(v.yaw - oldYaw)) / Math.max(dt, 1e-3);
        v.lean += (Math.max(-0.5, Math.min(0.5, Math.atan(-v.speed * yawRate / G))) - v.lean) * (1 - Math.exp(-5 * dt));
        v.y = world.surfaceAt(v.x, v.z, v.y).y;
      }
      // draw
      vehicles.forEach((v, i) => {
        if (!v.way) { for (const k in IM) IM[k].setMatrixAt(i, hidden); return; }
        P.set(v.x, v.y, v.z); E.set(0, v.yaw, v.car ? 0 : v.lean); Q.setFromEuler(E); M4.compose(P, Q, ONE);
        const show = (im, on) => im.setMatrixAt(i, on ? M4 : hidden);
        show(IM.body, !v.car); show(IM.clothes, !v.car); show(IM.skin, !v.car); show(IM.helmet, !v.car); show(IM.car, v.car); show(IM.carDark, v.car);
        IM.body.setColorAt(i, v.paint); IM.car.setColorAt(i, v.paint); IM.clothes.setColorAt(i, v.shirt); IM.helmet.setColorAt(i, v.helmet);
      });
      for (const k in IM) { IM[k].instanceMatrix.needsUpdate = true; if (IM[k].instanceColor) IM[k].instanceColor.needsUpdate = true; }
    }

    /** Push a circle out of the traffic. Returns {x, z, nx, nz, hit, other}. */
    function collide(x, z, r) {
      let hit = false, nx = 0, nz = 0, other = null;
      for (const v of vehicles) {
        if (!v.way || Math.abs(v.x - x) > 4 || Math.abs(v.z - z) > 4) continue;
        const hx = Math.sin(v.yaw), hz = Math.cos(v.yaw), pts = v.car ? [-1.4, 0, 1.4] : [0], rr = v.car ? 0.95 : 0.5;
        for (const o of pts) {
          const cx = v.x + hx * o, cz = v.z + hz * o, dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
          if (d < r + rr && d > 1e-6) { x = cx + dx / d * (r + rr); z = cz + dz / d * (r + rr); nx += dx / d; nz += dz / d; hit = true; other = v; v.speed *= 0.3; }
        }
      }
      const l = Math.hypot(nx, nz) || 1;
      return { x, z, nx: nx / l, nz: nz / l, hit, other };
    }
    return { update, collide, vehicles };
  };
})(typeof window !== 'undefined' ? window : globalThis);
