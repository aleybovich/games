// Every shape the scenery draws against the solid the simulation has for it: each kind of town building (as its
// model, or as its plain shape where that is what is drawn; every shape of every model is held to its hull in
// buildings.test.js), each kind of tree, and every base, landmark (whole and destroyed) and bridge of the real map. See solid-check.mjs for what
// "agrees" means; the tolerance is HULL_TOLERANCE_M.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';
import { realMap } from './real-map.mjs';
import { cornersOf, cornersOutside, topsInAir, brief, OPEN_TOLERANCE_M } from './solid-check.mjs';
import { KIND, KIND_COUNT, SPEC } from '../../js/model/town.js';
import { NAME, hullSolids, isModel, HULL_TOLERANCE_M, NOT_SOLID_BELOW_M, RUIN_SHARE } from '../../js/model/town-hull.js';
import { drawnModel } from './drawn-building.mjs';
import { boxSolid, roundSolid } from '../../js/model/solids.js';
import { TREE_REACH, TREE_TOP, TREE_CROWN_FOOT, TREE_STEM } from '../../js/model/plants.js';
import { BASES, ASSETS } from '../../js/model/places.js';
import { layoutBase, layoutAsset, layoutRuins, layoutCrossings } from '../../js/model/sites.js';

useThreeInNode();
const { shapeGeometry } = await import('../../js/engine/scenery-parts.js');
const { buildingGeometries } = await import('../../js/engine/scenery-town.js');
const { treeGeometry } = await import('../../js/engine/scenery-geo.js');
const { siteShape } = await import('../../js/engine/scenery-sites.js');
const TOL = HULL_TOLERANCE_M;
const kindName = kind => Object.keys(KIND).find(name => KIND[name] === kind);
const plainShapes = buildingGeometries();

/** One building of a kind as a block record holds it. */
function oneBuilding(kind, { sink = 0, long = 1, deep = 1, yaw = 0, x = 0, y = 0, z = 0 } = {}) {
  return { kind: [kind], sink: [sink], long: [long], deep: [deep], yaw: [yaw], x_: [x], y: [y], z_: [z] };
}
/**
 * A building as scenery.js draws it: { p, index } of its geometry and where a corner of that stands. A model: its
 * shapes (drawn-building.mjs), stretched, mirrored if it is built so, squashed if burnt out, turned and stood in
 * its place. A plain shape: scaled (long, tall, 1), turned and stood lower by the storeys it is built without.
 */
function drawn(rec, ruined) {
  const kind = rec.kind[0], tall = ruined ? RUIN_SHARE : 1;
  if (isModel(kind)) return drawnModel(rec, 0, shapeGeometry, tall);
  const cos = Math.cos(rec.yaw[0]), sin = Math.sin(rec.yaw[0]);
  const wide = rec.long[0], y0 = rec.y[0] - rec.sink[0] * SPEC[kind].storeyM * tall;
  return { ...cornersOf(plainShapes[kind]), place: (x, y, z) => [rec.x_[0] + x * wide * cos + z * sin, y0 + y * tall, rec.z_[0] - x * wide * sin + z * cos] };
}
/** The tolerance a building's picture and its hull are held to: HULL_TOLERANCE_M, stretched as the building is. */
const tolOf = rec => TOL * Math.max(1, rec.long[0], rec.deep[0]);

test('every kind of town building has a hull, and its drawn shape and its hull agree', () => {
  let models = 0;
  for (let kind = 0; kind < KIND_COUNT; kind++) {
    // (a new block of flats stands nowhere yet where the plain shapes are drawn; as a model it is held like the rest)
    const rec = oneBuilding(kind);
    if (isModel(kind)) models++;
    const solids = hullSolids(rec, 0, []);
    assert.ok(solids.length, `${kindName(kind)} has a hull`);
    const called = kind === KIND.tower ? 'a 16-storey tower block' : NAME[kind];
    assert.ok(solids.every(s => s.what === called), `${kindName(kind)}: every solid of it is called "${called}"`);
    const { p, index, place } = drawn(rec, false);
    const out = cornersOutside(p, solids, TOL, () => NOT_SOLID_BELOW_M, place);
    assert.equal(out.length, 0, `${kindName(kind)}: drawn corners outside the hull: ${brief(out)}`);
    const air = topsInAir(p, index, solids, TOL, () => NOT_SOLID_BELOW_M, place);
    assert.equal(air.length, 0, `${kindName(kind)}: hull tops in the air: ${brief(air)}`);
  }
  assert.ok(models >= 20, `${models} kinds are drawn as their models`);
});

test('a building stood lower, built longer or deeper, turned, mirrored or burnt out is the same hull moved as the picture moves it', () => {
  // (houses at several places: a house kind is several models, and half of them are built as their mirror image)
  const cases = [
    [KIND.khrush, 1, 1.25, 0], [KIND.khrush, 0, 0.72, 0], [KIND.khrush, 0, 0.3, 0, 1.2], [KIND.tower, 4, 1, 0], [KIND.tower, 0, 1.3, 0, 1.2], [KIND.tower, 7, 0.75, 0, 0.8],
    [KIND.slab, 0, 0.8, 0], [KIND.slab, 2, 1.36, 0, 0.9], [KIND.church, 0, 1, 0], [KIND.church, 0, 1.2, 0, 0.8], [KIND.works, 0, 1, 0], [KIND.works, 0, 0.75, 0, 1.25],
  ];
  for (let k = 0; k < 12; k++) cases.push([[KIND.gable, KIND.hip, KIND.wing, KIND.cottage][k % 4], 0, 1, k * 37]);
  const seen = new Set();
  let mirrors = 0;
  for (const [kind, sink, long, shift, deep = 1] of cases) {
    for (const ruined of [false, true]) {
      const rec = oneBuilding(kind, { sink, long, deep, yaw: 0.7, x: 500 + shift, y: 30, z: -200 });
      const solids = hullSolids(rec, 0, [], ruined);
      const { p, index, place, stand } = drawn(rec, ruined);
      if (stand) {
        for (let k = 0; k < stand.n; k++) seen.add(stand.shape[k]);
        if (stand.sx < 0) mirrors++;
      }
      const floor = () => 30 + NOT_SOLID_BELOW_M;
      const said = `${kindName(kind)} sunk ${sink}, long ${long}, deep ${deep}, at ${shift}, ruined ${ruined}`;
      const out = cornersOutside(p, solids, tolOf(rec), floor, place);
      assert.equal(out.length, 0, `${said}: drawn corners outside: ${brief(out)}`);
      const air = topsInAir(p, index, solids, tolOf(rec), floor, place);
      assert.equal(air.length, 0, `${said}: hull tops in the air: ${brief(air)}`);
    }
  }
  assert.ok(seen.size >= 6, `the cases reached ${seen.size} different shapes`);
  assert.ok(mirrors > 0, 'and a house built as its mirror image');
  assert.equal(hullSolids(oneBuilding(KIND.khrush, { sink: 1 }), 0, [])[0].what, 'a four-storey block');
  assert.equal(hullSolids(oneBuilding(KIND.khrush), 0, [])[0].what, NAME[KIND.khrush]);
  assert.equal(hullSolids(oneBuilding(KIND.tower, { sink: 3 }), 0, [])[0].what, 'a 13-storey tower block');
  assert.equal(hullSolids(oneBuilding(KIND.slab, { sink: 2 }), 0, [])[0].what, 'a seven-storey block');
});

test('a block of flats is as long as its record says, whatever number of bays that makes it', () => {
  for (const [kind, least, most] of [[KIND.khrush, 0.25, 2.6], [KIND.slab, 0.3, 2.4]]) {
    const bays = new Set();
    for (let long = least; long <= most; long += 0.07) {
      const rec = oneBuilding(kind, { long });
      const { stand } = drawn(rec, false);
      bays.add(stand.bays);
      assert.ok(Math.abs(stand.sx - 1) < 0.2, `${kindName(kind)} long ${long.toFixed(2)}: ${stand.bays} bays stretched ${stand.sx.toFixed(3)}`);
      const walls = hullSolids(rec, 0, [])[0];
      assert.ok(Math.abs(walls.hx - SPEC[kind].halfX * long) < 0.01, `${kindName(kind)} long ${long.toFixed(2)}: its walls are ${walls.hx.toFixed(2)} m half`);
      assert.ok(walls.hz <= SPEC[kind].halfZ + 0.01, `${kindName(kind)}: its walls and balconies are ${walls.hz.toFixed(2)} m half deep`);
    }
    assert.ok(bays.size >= 12, `${kindName(kind)}: ${bays.size} different numbers of bays`);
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
