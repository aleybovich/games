// The HUD: speedometer, the street you are on, the nearest place, and a minimap that turns with you.
// DN.createHud(world, dom) -> { update(player, dt) }
(function (root) {
  'use strict';
  const DN = root.DN = root.DN || {};
  DN.createHud = function (world, dom) {
    const ICON = { cafe: '☕', food: '🍜', bar: '🍺', stay: '🏨', shop: '🛍', gym: '💪', service: '🏧' };
    const mc = dom.map, mg = mc.getContext('2d');
    let street = '', streetT = 0, placeT = 0, frame = 0, shownKmh = -1;
    function drawMap(pl) {
      const dpr = Math.min(2, root.devicePixelRatio || 1), S = mc.clientWidth * dpr;
      if (S < 8) return;   // hidden (HUD off or collapsed layout)
      if (mc.width !== S) { mc.width = mc.height = S; }
      const R = S / 2, range = 110 + Math.min(1, Math.abs(pl.speed) / 18) * 120, k = R / range;
      const cy = Math.cos(pl.yaw), sy = Math.sin(pl.yaw);
      // world (x, z) -> map, with the heading pointing up
      const tx = (x, z) => { const dx = x - pl.x, dz = z - pl.z; return [R - (dx * cy - dz * sy) * k, R - (dx * sy + dz * cy) * k]; };
      mg.save(); mg.clearRect(0, 0, S, S); mg.beginPath(); mg.arc(R, R, R - 1, 0, Math.PI * 2); mg.clip();
      mg.fillStyle = '#e8e1d2'; mg.fillRect(0, 0, S, S);
      // water and sand from the land classes, sampled on a coarse grid
      const step = range / 14;
      for (let i = -15; i <= 15; i++) for (let j = -15; j <= 15; j++) {
        const x = pl.x + i * step, z = pl.z + j * step, c = world.classAt(x, z);
        if (c !== world.CLS.WATER && c !== world.CLS.SAND && c !== world.CLS.PARK && c !== world.CLS.FOREST) continue;
        const [px, py] = tx(x, z); mg.fillStyle = c === world.CLS.WATER ? '#7fb6d6' : c === world.CLS.SAND ? '#efdcaa' : '#b6d39a';
        mg.beginPath(); mg.arc(px, py, step * k * 0.78, 0, Math.PI * 2); mg.fill();
      }
      mg.lineCap = 'round';
      for (const pass of [0, 1]) for (const s of world.segsNear(pl.x, pl.z, range)) {
        const w = s.way, big = w.cls <= 2;
        mg.strokeStyle = pass ? (big ? '#ffffff' : '#fbfaf6') : '#b9b0a0';
        mg.lineWidth = Math.max(1.5 * dpr, (w.w + (pass ? 0 : 3)) * k * (big ? 1 : 1.4));
        const [ax, ay] = tx(w.p[2 * s.i], w.p[2 * s.i + 1]), [bx, by] = tx(w.p[2 * s.i + 2], w.p[2 * s.i + 3]);
        mg.beginPath(); mg.moveTo(ax, ay); mg.lineTo(bx, by); mg.stroke();
      }
      for (const p of world.pois) {
        if (!p.name || Math.abs(p.x - pl.x) > range || Math.abs(p.z - pl.z) > range) continue;
        const [px, py] = tx(p.x, p.z); mg.fillStyle = world.KINDS[p.kind][0]; mg.beginPath(); mg.arc(px, py, 2.6 * dpr, 0, Math.PI * 2); mg.fill();
      }
      mg.translate(R, R); mg.fillStyle = '#e8b830'; mg.strokeStyle = '#1b1b1b'; mg.lineWidth = 1.5 * dpr;
      mg.beginPath(); mg.moveTo(0, -9 * dpr); mg.lineTo(6.5 * dpr, 7 * dpr); mg.lineTo(0, 3.5 * dpr); mg.lineTo(-6.5 * dpr, 7 * dpr); mg.closePath(); mg.fill(); mg.stroke();
      mg.restore();
      // north marker on the rim
      const nx = R + Math.sin(pl.yaw) * (R - 11 * dpr) * -1, ny = R - Math.cos(pl.yaw) * (R - 11 * dpr) * -1;
      mg.fillStyle = '#c0392b'; mg.font = `bold ${11 * dpr}px system-ui`; mg.textAlign = 'center'; mg.textBaseline = 'middle'; mg.fillText('N', nx, ny);
    }
    function update(pl, dt) {
      const kmh = Math.round(Math.abs(pl.speed) * 3.6);
      if (kmh !== shownKmh) { shownKmh = kmh; dom.speed.textContent = kmh; dom.gauge.style.setProperty('--p', Math.min(1, kmh / 90)); }
      streetT -= dt; placeT -= dt;
      if (streetT <= 0) {
        streetT = 0.35; const r = world.nearestRoad(pl.x, pl.z, 16, true), name = r ? r.name : '';
        if (name !== street) { street = name; dom.street.textContent = name; dom.street.classList.toggle('show', !!name); }
      }
      if (placeT <= 0) {
        placeT = 0.5; let best = null, bd = 30;
        for (const p of world.pois) { if (!p.name || Math.abs(p.x - pl.x) > bd || Math.abs(p.z - pl.z) > bd) continue; const d = Math.hypot(p.x - pl.x, p.z - pl.z); if (d < bd) { bd = d; best = p; } }
        dom.place.textContent = best ? `${ICON[best.kind] || '📍'} ${best.name}` : '';
        dom.place.classList.toggle('show', !!best);
      }
      if ((frame++ & 1) === 0) drawMap(pl);
    }
    return { update };
  };
})(typeof window !== 'undefined' ? window : globalThis);
