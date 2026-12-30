import { RAIL_GAUGE_HALF_M } from './roads.js';

function railHeading(roads, x, z) {
  if (!roads) return null;
  let best = 400, yaw = null;
  for (const i of roads.piecesIn(x - best, z - best, x + best, z + best, [])) {
    if (!roads.rail[i]) continue;
    const dx = roads.x1[i] - roads.x0[i], dz = roads.z1[i] - roads.z0[i];
    const ax = x - roads.x0[i], az = z - roads.z0[i];
    const t = Math.max(0, Math.min(1, (ax * dx + az * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(ax - dx * t, az - dz * t);
    if (d <= best) { best = d; yaw = Math.atan2(dz, dx); }
  }
  return yaw;
}

const MOST_FALL_M = 7;                // steeper ground is no place for either
// Keep the whole bed dry and clear of the running line. Try the nearest ground first.
function ground(map, asset, yard, makeSite) {
  const rail = yard ? railHeading(map.roads, asset.x, asset.z) : null;
  const w = yard ? 130 : 110, d = yard ? 45 : 70;
  let best = Infinity, chosen = null;
  for (let r = 0; r <= 400 && !chosen; r += 20) {
    for (let k = 0; k < (r ? 12 : 1); k++) {
      const a = (rail ?? 0) + k * Math.PI / 6;
      const x = asset.x + r * Math.cos(a), z = asset.z + r * Math.sin(a);
      for (let j = 0; j < (rail === null ? 12 : 1); j++) {
        const site = makeSite(map, 'works', x, z, rail ?? j * Math.PI / 12);
        let low = Infinity, high = -Infinity, rise = 0;
        for (let b = -d; b <= d && rise < best; b += 10) {
          let min = Infinity, max = -Infinity;
          for (let u = -w; u <= w; u += 10) {
            const px = site.worldX(u, b), pz = site.worldZ(u, b);
            if (map.isWater(px, pz) || (yard && map.roads && !map.roads.clear(px, pz, 0, 12))) {
              rise = Infinity;
              break;
            }
            const h = map.heightAt(px, pz);
            min = Math.min(min, h); max = Math.max(max, h);
          }
          low = Math.min(low, min); high = Math.max(high, max);
          rise = Math.max(rise, max - min);
        }
        if (rise >= best) continue;
        if (high - low > MOST_FALL_M) continue;
        const score = rise + (high - low) / 4;
        if (score >= best) continue;
        best = score;
        chosen = { site, low, high };
      }
    }
  }
  if (!chosen) return null;
  const { site, low, high } = chosen;
  site.keepOut.push({ x: site.x, z: site.z, r: yard ? 165 : 158 });
  layBed(site, yard ? 'railYard' : 'factory', w, d, low, high);
  return site;
}

export function layBed(site, type, w, d, low, high) {
  const yard = type === 'railYard';
  const bed = site.add(type, 0, 0, 0, { y: high + 0.25, parts: [], hull: [] });
  const bounds = [-w, low - bed.y - 1, -d, w, 0, d];
  bed.parts.push(['bed', yard ? 'gravel' : 'yard', ...bounds]);
  bed.hull.push(['box', ...bounds]);
  // the banks, twice as wide as they are high, in steps that stay under them
  const [, foot] = bounds;
  for (const part of [0.25, 0.5, 0.75]) bed.hull.push(['box', -w + 2 * foot * part, foot, -d + 2 * foot * part, w - 2 * foot * part, foot * part, d - 2 * foot * part]);
  return bed;
}

export function works(map, asset, ruined, makeSite) {
  const yard = asset.id.endsWith('-yard'), site = ground(map, asset, yard, makeSite);
  if (!site) return null;
  const { parts, hull } = site.items[0];
  function box(c, x, y, z, w, h, d, solid = true) {
    const bounds = [x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2];
    parts.push(['box', c, ...bounds]);
    if (solid) hull.push(['box', ...bounds]);
  }
  function tube(c, x, z, y, top, r, end = r) {
    parts.push(['tube', c, x, z, y, top, r, end]);
    hull.push(['round', x, z, (r + end) / 2, y, top]);
  }
  function building(x, z, w, d, h, teeth = 0) {
    const eave = ruined ? h * 0.32 : h;
    box('brick', x, 0, z, w, eave, d);
    for (const side of [-1, 1]) {
      const edge = z + side * d / 2;
      if (!ruined) box('glass', x, h - 3, edge, w - 2, 2, 0.2, false);
      for (let u = -w / 2 + 1; u < w / 2; u += 10) {
        box('concrete', x + u, 0, edge, 0.65, eave, 0.6, false);
      }
    }
    if (!teeth && !ruined) {
      box('sheet', x, h, z, w + 1, 0.5, d + 1);
      return;
    }
    const n = teeth || 4, span = w / n;
    for (let i = 0; i < n; i++) {
      if (ruined && i % 3 === 1) continue;
      const left = x - w / 2 + i * span, height = ruined ? 0.7 + i % 3 : 4;
      parts.push(['roof', 'sheet', left, eave, z - d / 2, left + span, eave + height, z + d / 2]);
      for (let j = 0; j < 3; j++) {
        hull.push(['box', left + j * span / 3, eave, z - d / 2, left + (j + 1) * span / 3, eave + height * (j + 1) / 3, z + d / 2]);
      }
    }
  }
  if (yard) railYard(box, tube, building, parts, hull, ruined);
  else factory(box, tube, building, ruined);
  return site;
}

function railYard(box, tube, building, parts, hull, ruined) {
  if (ruined) for (const [x, z, w, d] of [[-50, 1, 46, 32], [40, -14, 34, 13], [70, 20, 40, 9]]) box('soot', x, 0, z, w, 0.12, d, false);
  for (const z of [-28, -20, -5, 5, 15, 25]) {
    box('ballast', 0, 0, z, 260, 0.25, 5);
    for (const sign of [-1, 1]) box('steel', 0, 0.25, z + sign * RAIL_GAUGE_HALF_M, 260, 0.2, 0.18, false);
  }
  building(-80, -24, 86, 20, 10);
  for (const z of [-28, -20]) box('dark', -37, 0, z, 0.3, ruined ? 3 : 7, 6, false);
  if (!ruined) for (const z of [-28, -20]) {
    for (let y = 1; y < 7; y += 1.5) box('steel', -36.8, y, z, 0.2, 0.12, 6, false);
  }
  box('steel', 48, 0, 34, 94, 1.5, 11);
  for (let x = 6; x <= 90; x += 14) box('dark', x, 1.5, 34, 0.5, 5, 0.5);
  if (!ruined) box('sheet', 48, 6.5, 34, 94, 0.5, 12);
  for (const x of [-88, 99]) {
    const h = ruined ? 9 : 29;
    tube('steel', x, -10, 0, h, 0.45, 0.25);
    box('dark', x, h, -10, 5, 1.6, 1);
    box('cream', x, h + 0.2, -9.5, 4.6, 1.2, 0.2, false);
  }
  for (const x of [108, 118]) for (const z of [-38, -32]) box('dark', x, 0, z, 0.7, 6, 0.7);
  box('brick', 113, 6, -35, 13, 2, 8);
  box('glass', 113, 8, -35, 13, 2, 8);
  if (!ruined) box('sheet', 113, 10, -35, 14, 0.5, 9);
  tube('brick', -113, 34, 0, 13, 3);
  if (!ruined) {
    tube('green', -113, 34, 13, 19, 5);
    tube('sheet', -113, 34, 19, 21, 5.3, 0.2);
  }
  for (const [start, track, count, tanks] of [[-108, -5, 11, false], [-50, 5, 10, true], [-111, 15, 7, false], [2, -28, 7, true]]) {
    for (let i = 0; i < count; i++) {
      const x = start + 14 * i, tipped = ruined && i % 3 !== 0, z = track + (tipped ? 2 : 0);
      const y = tipped ? 0.3 : 1.4;
      for (const u of [-4, 4]) box('dark', x + u, 0.4, tipped ? track : z, 3, tipped ? 2.7 : 1, tipped ? 1 : 2.5);
      if (tanks) {
        parts.push(['tank', i % 3 ? 'cream' : 'green', x, y + 1.5, z]);
        hull.push(['box', x - 6, y, z - 1.5, x + 6, y + 3, z + 1.5]);
        box('dark', x, y + (tipped ? 1 : 2.9), z + (tipped ? 1.5 : 0), 1, 0.5, 1, false);
      } else {
        box(i % 2 ? 'rust' : 'green', x, y, z, 13, 3, 3);
        box('sheet', x, y + (tipped ? 0 : 3), z + (tipped ? 1.5 : 0), 13, tipped ? 3 : 0.2, tipped ? 0.2 : 3.2, false);
        if (!tipped) box('dark', x, y, z, 3, 2.8, 3.1, false);
      }
    }
  }
  for (const [x, z] of [[48, -5], [-67, 5]]) {
    box('dark', x, 0.4, z, 17, 1, 2.8);
    box('green', x, 1.4, z, 18, 2.7, 3.2);
    box('cream', x, 2, z, 18.1, 0.4, 3.3, false);
    for (const end of [-7, 7]) {
      box('glass', x + end, 3.2, z, 4.1, 1.2, 3.3);
      box('sheet', x + end, 4.4, z, 4.3, 0.3, 3.5, false);
    }
    for (let u = -4; u <= 4; u++) box('dark', x + u, 2.7, z, 0.55, 1.1, 3.3, false);
    box('dark', x, 4.1, z, 7, 0.2, 2.4, false);
  }
}

function factory(box, tube, building, ruined) {
  // the ways between the halls, and what a fire has left of the ground
  for (const [x, z, w, d] of [[15, 0, 10, 132], [-46, 27, 122, 7], [60, 40, 90, 8]]) box('road', x, 0, z, w, 0.06, d, false);
  if (ruined) for (const [x, z, w, d] of [[-30, -20, 60, 8], [-90, 28, 30, 11], [92, 20, 20, 30]]) box('soot', x, 0, z, w, 0.09, d, false);
  for (const z of [-43, 4]) {
    building(-48, z, 112, 38, 12, 8);
    for (const offset of [-10, 10]) box('green', 8, 0, z + offset, 0.4, ruined ? 3 : 7, 8, false);
  }
  building(54, -32, 62, 62, 19);
  box('dark', 54, 0, -1, 23, ruined ? 5 : 14, 0.4, false);
  for (const x of [41, 67]) {
    for (const z of [1, 15, 29]) box('steel', x, 0, z, 1, 15, 1);
    box('steel', x, 15, 15, 1.4, 1, 31);
  }
  if (!ruined) {
    box('ochre', 54, 16, 21, 31, 2, 3);
    box('dark', 50, 18, 21, 5, 2, 4);
    tube('dark', 50, 21, 9, 16, 0.24);
    box('ochre', 50, 8, 21, 2, 1, 1);
  }
  building(-80, 49, 44, 28, 10);
  const h = ruined ? 27 : 76;
  for (let i = 0; i < 6; i++) {
    tube(i === 4 ? 'cream' : 'rust', -45, 49, h * i / 6, h * (i + 1) / 6, 5 - i * 0.4, 4.6 - i * 0.4);
  }
  tube('dark', -45, 49, h, h + 0.3, 2.7);
  building(70, 54, 64, 19, 15);
  if (!ruined) {
    for (const y of [2, 6]) for (let x = 42; x < 101; x += 4) box('glass', x, y, 54, 2.8, 2, 19.3, false);
    box('dark', 70, 0, 63.5, 6, 3, 0.5, false);
    box('concrete', 70, 3, 65, 8, 0.4, 3);
  }
  for (const x of [6, 28]) box('brick', x, 0, 65, 2, 6, 2);
  box('green', 17, 0, 65, 20, 3, 0.5);
  for (let i = 0; i < 12; i++) box(i % 3 ? 'rust' : 'ochre', -27 + i % 4 * 7, 0, 37 + Math.floor(i / 4) * 6, 6, 2.6, 3);
}
