// A town building as the scenery draws its model, for the tests that hold the picture to the solids: the corners
// and faces of every shape it is made of (model/buildings.js standOf: one, or a strip for each bay or storey), each
// stood in the building where scenery-shader.js PARTS_PLACE stands it, and where a corner then stands in the world
// (scenery.js: stretched along and across, squashed if burnt out, turned, stood in its place).
import { standOfBuilding } from '../../js/model/town-hull.js';

/**
 * rec, i: the building in a block record; shapeGeometry: engine/scenery-parts.js's; tall: 1, or the share of its
 * height a burnt-out one is squashed to. Returns { p, index, place, stand }.
 */
export function drawnModel(rec, i, shapeGeometry, tall = 1) {
  const stand = standOfBuilding(rec, i, {});
  const parts = [];
  let corners = 0, faces = 0;
  for (let k = 0; k < stand.n; k++) {
    const geometry = shapeGeometry(stand.shape[k]);
    const p = geometry.getAttribute('position').array, index = geometry.index.array;
    parts.push([p, index, stand.ox[k], stand.oy[k]]);
    corners += p.length;
    faces += index.length;
  }
  const p = new Float32Array(corners), index = new Uint32Array(faces);
  let at = 0, to = 0;
  for (const [q, list, ox, oy] of parts) {
    for (let j = 0; j < list.length; j++) index[to++] = list[j] + at / 3;
    for (let j = 0; j < q.length; j += 3) { p[at++] = q[j] + ox; p[at++] = q[j + 1] + oy; p[at++] = q[j + 2]; }
  }
  const cos = Math.cos(rec.yaw[i]), sin = Math.sin(rec.yaw[i]), { sx, sz } = stand;
  const place = (x, y, z) => [rec.x_[i] + x * sx * cos + z * sz * sin, rec.y[i] + y * tall, rec.z_[i] - x * sx * sin + z * sz * cos];
  return { p, index, place, stand };
}
