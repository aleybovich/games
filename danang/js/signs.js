// Shop signs with the real names of the cafés, bars, restaurants and hotels around the player, hung on the front of
// their building facing the street. A small pool of signs follows the player (their textures are redrawn as you ride).
// DN.createSigns(world, scene) -> { update(x, z) }
(function (root) {
  'use strict';
  const DN = root.DN = root.DN || {};
  DN.createSigns = function (world, scene, opts = {}) {
    const N = opts.count || 40;
    const STYLE = { cafe: ['#5b3a24', '#f6e7cf'], food: ['#c8321e', '#fff6e0'], bar: ['#1d1b2e', '#ff7ac0'], stay: ['#1f4f8f', '#ffffff'],
                    shop: ['#f2c230', '#1d1d1d'], gym: ['#147a5c', '#ffffff'], service: ['#2a6f8a', '#ffffff'] };
    const placed = new Map();   // poi -> {x, y, z, yaw} or null when it has no sensible spot
    function spot(p) {
      if (placed.has(p)) return placed.get(p);
      let res = null;
      const road = world.nearestRoad(p.x, p.z, 45);
      if (road && road.d > 0.5) {
        const dx = (road.x - p.x) / road.d, dz = (road.z - p.z) / road.d;
        let x = p.x, z = p.z, inside = world.inBuilding(x, z), steps = 0;
        if (inside) { while (world.inBuilding(x, z) && steps < 80) { x += dx * 0.5; z += dz * 0.5; steps++; } x -= dx * 0.25; z -= dz * 0.25; }
        else { x = p.x + dx * Math.min(1, road.d); z = p.z + dz * Math.min(1, road.d); }
        if (steps < 80) res = { x, z, y: world.heightAt(x, z) + (inside ? 3.95 : 2.9), yaw: Math.atan2(dx, dz), wall: inside };
      }
      placed.set(p, res); return res;
    }
    const pool = [];
    const boardGeo = new THREE.PlaneGeometry(1, 1), backGeo = new THREE.BoxGeometry(1, 1, 1);
    const backMat = new THREE.MeshLambertMaterial({ color: 0x2a2a2a });
    for (let i = 0; i < N; i++) {
      const c = document.createElement('canvas'); c.width = 512; c.height = 112;
      const tex = new THREE.CanvasTexture(c); tex.encoding = THREE.sRGBEncoding; tex.anisotropy = 4;
      const g = new THREE.Group();
      const board = new THREE.Mesh(boardGeo, new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.18 }));
      board.position.z = 0.09; g.add(board);
      const back = new THREE.Mesh(backGeo, backMat); back.position.z = 0.04; g.add(back);
      g.visible = false; scene.add(g);
      pool.push({ g, board, back, c, tex, poi: null });
    }
    function draw(s, p) {
      const x = s.c.getContext('2d'), [bg, fg] = STYLE[p.kind] || STYLE.shop;
      x.fillStyle = bg; x.fillRect(0, 0, 512, 112);
      x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 4; x.strokeRect(6, 6, 500, 100);
      let size = 64; x.font = `bold ${size}px system-ui, "Segoe UI", sans-serif`;
      while (x.measureText(p.name).width > 470 && size > 26) { size -= 3; x.font = `bold ${size}px system-ui, "Segoe UI", sans-serif`; }
      x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(p.name, 256, 58);
      s.tex.needsUpdate = true;
      const w = Math.min(3.6, 1.6 + p.name.length * 0.09), h = w * 112 / 512;
      s.board.scale.set(w, h, 1); s.back.scale.set(w + 0.08, h + 0.08, 0.08);
    }
    let lx = 1e9, lz = 1e9;
    const named = world.pois.filter(p => p.name && p.kind !== 'service');
    function update(x, z) {
      if (Math.hypot(x - lx, z - lz) < 12) return; lx = x; lz = z;
      const want = named.filter(p => Math.abs(p.x - x) < 140 && Math.abs(p.z - z) < 140)
        .sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).filter(p => spot(p)).slice(0, N);
      const keep = new Set(want), free = pool.filter(s => !s.poi || !keep.has(s.poi));
      const shown = new Set(pool.filter(s => s.poi && keep.has(s.poi)).map(s => s.poi));
      for (const s of free) { s.poi = null; s.g.visible = false; }
      for (const p of want) {
        if (shown.has(p)) continue; const s = free.pop(); if (!s) break;
        const sp = spot(p); s.poi = p; draw(s, p); s.g.position.set(sp.x, sp.y, sp.z); s.g.rotation.y = sp.yaw; s.g.visible = true;
      }
    }
    return { update };
  };
})(typeof window !== 'undefined' ? window : globalThis);
