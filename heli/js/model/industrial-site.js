// Large works on a level bed, with the stacks and galleries measured as they are built.
import { build as steel } from './buildings/steelworks.js';
import { build as power } from './buildings/power-cooling.js';
import { layBed } from './works-sites.js';

const models = {
  steelworks: { build: steel, w: 200, d: 190 },
  'power-cooling': { build: power, w: 170, d: 90 },
};

function ground(map, asset, makeSite, w, d) {
  const yaw = (asset.headingDeg ?? 0) * Math.PI / 180;
  // Allow 20 m for the banks, and half a grid diagonal on either side of a line.
  for (let r = 0; r <= 400; r += 20) {
    for (let k = 0; k < (r ? 12 : 1); k++) {
      const a = k * Math.PI / 6;
      const site = makeSite(map, asset.kind, asset.x + r * Math.cos(a), asset.z + r * Math.sin(a), yaw);
      if (map.streets && !map.streets.boxClear(site.x, site.z, Math.cos(yaw), -Math.sin(yaw), w + 20, d + 20)) continue;
      let low = Infinity, high = -Infinity;
      for (let u = -w - 20; u <= w + 20 && high - low <= 7; u += 10) {
        for (let v = -d - 20; v <= d + 20; v += 10) {
          const x = site.worldX(u, v), z = site.worldZ(u, v);
          if (map.isWater(x, z) || (map.roads && !map.roads.clear(x, z, 16, 14))) {
            high = Infinity;
            break;
          }
          const h = map.heightAt(x, z);
          low = Math.min(low, h);
          high = Math.max(high, h);
          if (high - low > 7) break;
        }
      }
      if (high - low > 7) continue;
      site.keepOut.push({ x: site.x, z: site.z, r: Math.hypot(w + 20, d + 20) + 20 });
      const bed = layBed(site, 'industry', w, d, low, high);
      const foot = low - bed.y - 1, bank = -2 * foot;
      bed.hull.push(['box', -w - bank, foot, -d - bank, w + bank, foot + 0.1, d + bank]);
      return site;
    }
  }
  return null;
}

function burntHall(add, x, z, w, d) {
  const ash = 0x322c29;
  add.box(x, 0.1, z, w, 0.2, d, ash);
  for (const s of [-1, 1]) {
    add.box(x + s * (w / 2 - 1), 5, z, 2, 10, d, ash);
    for (let i = 0; i < 10; i++) {
      const h = 3 + (i * 7 + s) % 6;
      add.box(x + (i - 4.5) * w / 10, h / 2, z + s * (d / 2 - 1), w / 10, h, 2, 0x52433c);
    }
  }
  add.fire?.(x, z);
}

function measure(site, bed) {
  const { hull, lamps } = bed;
  function box(x, y, z, w, h, d) {
    hull.push(['box', x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2]);
  }
  function bar(a, b, r, rise = 0) {
    const delta = b.map((v, i) => v - a[i]);
    const [dx, dy, dz] = delta.map(Math.abs);
    const n = Math.max(1, Math.ceil(Math.min(Math.max(dx, dz), Math.max(dy, Math.min(dx, dz))) / 4));
    for (let i = 0; i < n; i++) {
      const [x, y, z] = a.map((v, j) => v + delta[j] * (i + 0.5) / n);
      const [w, h, d] = delta.map(v => Math.abs(v) / n);
      box(x, y + rise / 2, z, w + 2 * r, h + (rise || 2 * r), d + 2 * r);
    }
  }
  const solid = {
    bar,
    rings(x, z, rings) {
      for (let i = 1; i < rings.length; i++) {
        const [a, r] = rings[i - 1], [b, s] = rings[i];
        if (a !== b) hull.push(['round', x, z, Math.max(r, s), Math.min(a, b), Math.max(a, b)]);
      }
    },
    // a round wall with air inside it, as straight pieces
    shell(x, z, rings) {
      const PIECES = 16, half = Math.PI / PIECES;
      for (let i = 1; i < rings.length; i++) {
        const [a, r] = rings[i - 1], [b, s] = rings[i], steps = Math.max(1, Math.ceil(Math.abs(s - r) / 0.8));       // no step as large as a metre
        for (let n = 0; n < steps; n++) {
          const r0 = r + (s - r) * n / steps, r1 = r + (s - r) * (n + 1) / steps, out = Math.max(r0, r1), into = Math.min(r0, r1) * Math.cos(half) - 0.7, m = (out + into) / 2;
          for (let k = 0; k < PIECES; k++) {
            const turn = 2 * half * k;
            hull.push(['wall', x + Math.sin(turn) * m, z + Math.cos(turn) * m, turn, out * Math.tan(half), (out - into) / 2, a + (b - a) * n / steps, a + (b - a) * (n + 1) / steps]);
          }
        }
      }
    },
    stack(x, z, h, r) {
      lamps.push([x, h + 1, z], [x - r, h * 0.55, z], [x + r, h * 0.55, z]);
    },
  };
  bed.build({
    box,
    cyl(x, y, z, u, v, w, r) { bar([x, y, z], [u, v, w], r); },
    face(colour, tag, ...points) {
      const axis = i => points.map(p => p[i]);
      const lo = [0, 1, 2].map(i => Math.min(...axis(i)));
      const hi = [0, 1, 2].map(i => Math.max(...axis(i)));
      hull.push(['box', ...lo, ...hi]);
    },
    fire(x, z) {
      site.fires.push({ x: site.worldX(x, -z), y: bed.y + 0.2, z: site.worldZ(x, -z) });
    },
  }, { ...bed, solid });
}

export function industrialSite(map, asset, ruined, makeSite) {
  const { build, w, d } = models[asset.model];
  const site = ground(map, asset, makeSite, w, d);
  if (!site) return null;
  site.fires = [];
  const bed = site.items[0];
  Object.assign(bed, { build, ruined, burntHall, lamps: [] });
  measure(site, bed);
  return site;
}
