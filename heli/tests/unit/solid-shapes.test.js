// Every shape the scenery draws against the solid the simulation has for it: each kind of town building, each kind
// of tree, and every base, landmark (whole and destroyed) and bridge of the real map. See solid-check.mjs for what
// "agrees" means; the tolerance is HULL_TOLERANCE_M.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';
import { realMap } from './real-map.mjs';
import { cornersOf, cornersOutside, topsInAir, brief, OPEN_TOLERANCE_M } from './solid-check.mjs';
import { KIND, KIND_COUNT, SPEC } from '../../js/model/town.js';
import { HULL, hullSolids, HULL_TOLERANCE_M, NOT_SOLID_BELOW_M, RUIN_SHARE } from '../../js/model/town-hull.js';
import { boxSolid, roundSolid } from '../../js/model/solids.js';
import { TREE_REACH, TREE_TOP, TREE_CROWN_FOOT, TREE_STEM } from '../../js/model/plants.js';
import { BASES, ASSETS } from '../../js/model/places.js';
import { layoutBase, layoutAsset, layoutRuins, layoutCrossings } from '../../js/model/sites.js';

useThreeInNode();
const { buildingGeometries } = await import('../../js/engine/scenery-town.js');
const { treeGeometry } = await import('../../js/engine/scenery-geo.js');
const { siteShape } = await import('../../js/engine/scenery-sites.js');
const TOL = HULL_TOLERANCE_M;
const kindName = kind => Object.keys(KIND).find(name => KIND[name] === kind);

/** One building of a kind as a block record holds it. */
function oneBuilding(kind, { sink = 0, long = 1, yaw = 0, x = 0, y = 0, z = 0 } = {}) {
  return { kind: [kind], sink: [sink], long: [long], yaw: [yaw], x_: [x], y: [y], z_: [z] };
}

test('every kind of town building has a hull, and its drawn shape and its hull agree', () => {
  const shapes = buildingGeometries();
  for (let kind = 0; kind < KIND_COUNT; kind++) {
    assert.ok(HULL[kind] && HULL[kind].length, `${kindName(kind)} has a hull`);
    const { p, index } = cornersOf(shapes[kind]);
    const solids = hullSolids(oneBuilding(kind), 0, []);
    const out = cornersOutside(p, solids, TOL, () => NOT_SOLID_BELOW_M);
    assert.equal(out.length, 0, `${kindName(kind)}: drawn corners outside the hull: ${brief(out)}`);
    const air = topsInAir(p, index, solids, TOL, () => NOT_SOLID_BELOW_M);
    assert.equal(air.length, 0, `${kindName(kind)}: hull tops in the air: ${brief(air)}`);
  }
});

test('a building stood lower, built longer, turned or burnt out is the same hull moved as the picture moves it', () => {
  const shapes = buildingGeometries();
  for (const [kind, sink, long] of [[KIND.khrush, 1, 1.25], [KIND.tower, 4, 1], [KIND.slab, 0, 0.8], [KIND.gable, 0, 1]]) {
    for (const ruined of [false, true]) {
      const rec = oneBuilding(kind, { sink, long, yaw: 0.7, x: 500, y: 30, z: -200 });
      const solids = hullSolids(rec, 0, [], ruined);
      const tall = ruined ? RUIN_SHARE : 1, cos = Math.cos(0.7), sin = Math.sin(0.7);
      // scenery.js: an instance is its shape scaled (long, tall, 1), turned by yaw and stood at (x, y - sunk storeys, z)
      const y0 = 30 - sink * SPEC[kind].storeyM * tall;
      const place = (x, y, z) => [500 + x * long * cos + z * sin, y0 + y * tall, -200 - x * long * sin + z * cos];
      const { p, index } = cornersOf(shapes[kind]);
      const floor = () => 30 + NOT_SOLID_BELOW_M;
      assert.equal(cornersOutside(p, solids, TOL, floor, place).length, 0, `${kindName(kind)} sunk ${sink}, long ${long}, ruined ${ruined}: drawn corners outside`);
      assert.equal(topsInAir(p, index, solids, TOL, floor, place).length, 0, `${kindName(kind)}: hull tops in the air`);
    }
  }
});

test('a single tree is a stem and a crown that hold the drawn tree', () => {
  for (let kind = 0; kind < 4; kind++) {
    for (const fine of [false, true]) {
      const h = 14, wide = 1.1;
      const { p } = cornersOf(treeGeometry(kind, fine));
      const solids = [
        roundSolid(0, 0, Math.max(0.3, TREE_STEM[kind] * h), -1, TREE_CROWN_FOOT[kind] * h, 'a tree'),
        roundSolid(0, 0, TREE_REACH[kind] * wide * h, TREE_CROWN_FOOT[kind] * h, TREE_TOP * h, 'a tree'),
      ];
      // scenery.js: a tree's shape is one unit tall, scaled (wide * h, h, wide * h)
      const out = cornersOutside(p, solids, TOL, () => NOT_SOLID_BELOW_M, (x, y, z) => [x * wide * h, y * h, z * wide * h]);
      assert.equal(out.length, 0, `tree ${kind}: drawn corners outside its stem and crown: ${brief(out)}`);
    }
  }
});

test('every base, landmark and bridge of the real map: the drawn site and its solids agree', async () => {
  const map = await realMap();
  const layouts = [
    ...BASES.map(base => layoutBase(map, base)),
    ...ASSETS.map(asset => layoutAsset(map, asset, false)), ...ASSETS.map(asset => layoutAsset(map, asset, true)),
    ...layoutRuins(map), ...layoutCrossings(map, ASSETS),
    // (no landmark of the map is a switchyard today; the rule that lays one out is still held to its picture)
    ...[false, true].map(ruined => layoutAsset(map, { id: 'a-substation', kind: 'power', x: ASSETS[5].x + 3000, z: ASSETS[5].z }, ruined)),
  ].filter(Boolean);
  assert.ok(layouts.length > 60, 'the map has its bases, landmarks and bridges');
  const kinds = new Set();
  for (const layout of layouts) {
    kinds.add(layout.kind);
    // (the stays of a mast are wires: drawn, and not solid)
    const { p, index } = cornersOf(siteShape(layout, [], false).build());
    const place = (x, y, z) => [x + layout.x, y + layout.y, z + layout.z];
    const floor = layout.kind === 'bridge' ? () => layout.y + NOT_SOLID_BELOW_M : (x, z) => map.heightAt(x, z) + NOT_SOLID_BELOW_M;
    const name = `${layout.kind} at ${Math.round(layout.x)}, ${Math.round(layout.z)}${layout.ruined ? ' (ruined)' : ''}`;
    const out = cornersOutside(p, layout.solids, TOL, floor, place);
    assert.equal(out.length, 0, `${name}: drawn corners outside its solids: ${brief(out)}`);
    const air = topsInAir(p, index, layout.solids, s => (s.open ? OPEN_TOLERANCE_M : TOL), floor, place);
    assert.equal(air.length, 0, `${name}: solid tops in the air: ${brief(air)}`);
  }
  for (const kind of ['airbase', 'farp', 'port', 'power', 'substation', 'bridge']) assert.ok(kinds.has(kind), `a ${kind} was looked at`);
});
