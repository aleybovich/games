// The plain bodies that stand for the towns' models farther off: a building must not change its colours or its
// height where one takes over from the other, or the change is seen from the cockpit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';
import { realMap } from './real-map.mjs';
import { place } from '../../js/model/geo.js';
import { createWorld } from '../../js/model/world.js';
import { standOfBuilding } from '../../js/model/town-hull.js';
import { SHAPES, KITS, washOf, ownNumber } from '../../js/model/buildings.js';
import { SPEC } from '../../js/model/town.js';
import { BODY } from '../../js/model/osm-town.js';

useThreeInNode();
const { bodyColour, roofColour, profileOf } = await import('../../js/engine/scenery-bodies.js');
const world = createWorld(await realMap());
const eye = c => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
const apart = (light, shown) => Math.hypot(...light.map((v, k) => Math.sqrt(v) - shown[k]));

test('a body has its model\'s walls, its roof and its height: Odesa\'s centre and Stanislav', () => {
  const wall = [0, 0, 0], shape = { eave: 0, rise: 0 };
  let rows = 0, houses = 0;
  for (const [lat, lon] of [[46.478, 30.733], [46.5735, 32.146]]) {
    const at = place(lat, lon);
    world.town.buildingsIn(at.x - 900, at.z - 900, at.x + 900, at.z + 900, (rec, i) => {
      if (rec.kind[i] === BODY) return;
      const name = SPEC[rec.kind[i]].name, stand = standOfBuilding(rec, i), own = ownNumber(rec.x_[i], rec.z_[i]);
      const { washTo } = SHAPES[stand.shape[0]], roof = roofColour(bodyColour(rec, i, own, true, wall));
      if (washTo[0] && washTo[0].length) assert.ok(apart(wall, eye(washTo[0][washOf(own, 0) % washTo[0].length])) < 0.01, `${name}: its walls`);
      if (washTo[1] && washTo[1].length) {
        const off = apart(roof, eye(washTo[1][washOf(own, 1) % washTo[1].length]));
        assert.ok(off < (KITS[name] ? 0.001 : 0.09), `${name}: its roof is ${off.toFixed(3)} from the model's`);
        if (KITS[name]) rows++; else houses++;
      }
      profileOf(rec, i, shape);
      const top = Math.max(...stand.hull.map(p => (p[0] === 0 ? p[5] : 0)));
      if (KITS[name] || SPEC[rec.kind[i]].lot) assert.ok(shape.eave > 1.5 && shape.eave + shape.rise < top + 1.2, `${name}: ${shape.eave.toFixed(1)} + ${shape.rise.toFixed(1)} m under a model of ${top.toFixed(1)} m`);
    });
  }
  assert.ok(rows > 1000 && houses > 200, `there were buildings to look at (${rows}, ${houses})`);
});
