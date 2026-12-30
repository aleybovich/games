// The dam faces downstream along its own +z.
import { build } from './buildings/dnipro-dam.js';
import { boxSolid } from './solids.js';

export function damSite(makeSite, map, asset, ruined, own) {
  const yaw = asset.dam.headingDeg * Math.PI / 180;
  const site = makeSite(map, asset.kind, asset.x, asset.z, yaw, { y: asset.dam.lowM });
  const item = site.add('dam', 0, 0, -Math.PI, { y: site.y, ruined });
  delete site.add;
  function solid(x, z, turn, hx, hz, bottom, top) {
    const box = boxSolid(site.worldX(-x, z), site.worldZ(-x, z), turn - item.heading, hx, hz, site.y + bottom, site.y + top, 'the dam');
    box.own = own;
    site.solids.push(box);
  }
  build({
    face() {},
    box(x, y, z, w, h, d, colour, tag, turn) {
      solid(x, z, turn, w / 2, d / 2, y - h / 2, y + h / 2);
    },
  }, { ruined, solid });
  for (const box of site.solids) {
    if (!site.keepOut.some(k => Math.hypot(k.x - box.x, k.z - box.z) + box.r <= k.r)) {
      site.keepOut.push({ x: box.x, z: box.z, r: box.r + 60 });
    }
  }
  return site;
}
