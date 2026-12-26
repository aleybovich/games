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
import { NAME, hullSolids, isModel, shapeOfBuilding, mirroredBuilding, HULL_TOLERANCE_M, NOT_SOLID_BELOW_M, RUIN_SHARE } from '../../js/model/town-hull.js';
import { boxSolid, roundSolid } from '../../js/model/solids.js';
import { TREE_REACH, TREE_TOP, TREE_CROWN_FOOT, TREE_STEM } from '../../js/model/plants.js';
import { TREE_KINDS, TREE_NAMES, TREE_VARIANTS, TREE_BUILD, TREE_DESIGN_H, TREE_SIZE, TREE_MOST_H, TREE_HALF_WIDTH } from '../../js/model/trees.js';
import { floraMesh } from '../../js/model/flora-kit.js';
import { BASES, ASSETS } from '../../js/model/places.js';
import { layoutBase, layoutAsset, layoutRuins, layoutCrossings } from '../../js/model/sites.js';

useThreeInNode();
const { shapeGeometry } = await import('../../js/engine/scenery-parts.js');
const { buildingGeometries } = await import('../../js/engine/scenery-town.js');
const { treeGeometry, PLAIN_TREE_REACH, PLAIN_TREE_TOP, PLAIN_TREE_CROWN_FOOT } = await import('../../js/engine/scenery-geo.js');
const { treeGeometries, treeSlot } = await import('../../js/engine/scenery-flora.js');
const { siteShape } = await import('../../js/engine/scenery-sites.js');
const TOL = HULL_TOLERANCE_M;
const kindName = kind => Object.keys(KIND).find(name => KIND[name] === kind);
const plainShapes = buildingGeometries();

/** One building of a kind as a block record holds it. */
function oneBuilding(kind, { sink = 0, long = 1, yaw = 0, x = 0, y = 0, z = 0 } = {}) {
  return { kind: [kind], sink: [sink], long: [long], yaw: [yaw], x_: [x], y: [y], z_: [z] };
}
/**
 * A building as scenery.js draws it: { p, index } of its geometry and where a corner of that stands. A model: its
 * shape, mirrored if it is built so, squashed if burnt out, turned and stood in its place. A plain shape: scaled
 * (long, tall, 1), turned and stood lower by the storeys it is built without.
 */
function drawn(rec, ruined) {
  const kind = rec.kind[0], tall = ruined ? RUIN_SHARE : 1;
  const cos = Math.cos(rec.yaw[0]), sin = Math.sin(rec.yaw[0]);
  let geometry = plainShapes[kind], wide = rec.long[0], y0 = rec.y[0] - rec.sink[0] * SPEC[kind].storeyM * tall;
  if (isModel(kind)) {
    const shapeAt = shapeOfBuilding(rec, 0);
    geometry = shapeGeometry(shapeAt);
    wide = mirroredBuilding(rec, 0, shapeAt) ? -1 : 1;
    y0 = rec.y[0];
  }
  return { ...cornersOf(geometry), place: (x, y, z) => [rec.x_[0] + x * wide * cos + z * sin, y0 + y * tall, rec.z_[0] - x * wide * sin + z * cos] };
}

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

test('a building stood lower, built longer, turned, mirrored or burnt out is the same hull moved as the picture moves it', () => {
  // (houses at several places: a house kind is several models, and half of them are built as their mirror image)
  const cases = [[KIND.khrush, 1, 1.25, 0], [KIND.tower, 4, 1, 0], [KIND.slab, 0, 0.8, 0], [KIND.church, 0, 1, 0], [KIND.works, 0, 1, 0]];
  for (let k = 0; k < 12; k++) cases.push([[KIND.gable, KIND.hip, KIND.wing, KIND.cottage][k % 4], 0, 1, k * 37]);
  const seen = new Set();
  let mirrors = 0;
  for (const [kind, sink, long, shift] of cases) {
    for (const ruined of [false, true]) {
      const rec = oneBuilding(kind, { sink, long, yaw: 0.7, x: 500 + shift, y: 30, z: -200 });
      if (isModel(kind)) {
        seen.add(shapeOfBuilding(rec, 0));
        if (mirroredBuilding(rec, 0, shapeOfBuilding(rec, 0))) mirrors++;
      }
      const solids = hullSolids(rec, 0, [], ruined);
      const { p, index, place } = drawn(rec, ruined);
      const floor = () => 30 + NOT_SOLID_BELOW_M;
      const said = `${kindName(kind)} sunk ${sink}, long ${long}, at ${shift}, ruined ${ruined}`;
      assert.equal(cornersOutside(p, solids, TOL, floor, place).length, 0, `${said}: drawn corners outside`);
      assert.equal(topsInAir(p, index, solids, TOL, floor, place).length, 0, `${said}: hull tops in the air`);
    }
  }
  assert.ok(seen.size >= 6, `the cases reached ${seen.size} different models`);
  assert.ok(mirrors > 0, 'and a house built as its mirror image');
  assert.equal(hullSolids(oneBuilding(KIND.khrush, { sink: 1 }), 0, [])[0].what, 'a four-storey block');
  assert.equal(hullSolids(oneBuilding(KIND.tower, { sink: 3 }), 0, [])[0].what, 'a 13-storey tower block');
});

const TREE_TOL = 0.5;                  // a drawn tree and its solid agree to half a metre
/** The stem and the crown the simulation has for a tree of a kind, h tall and stretched `wide` (model/world.js). */
const treeSolids = (kind, h, wide) => [
  roundSolid(0, 0, Math.max(0.3, TREE_STEM[kind] * h), -1, TREE_CROWN_FOOT[kind] * h, 'a tree'),
  roundSolid(0, 0, TREE_REACH[kind] * wide * h, TREE_CROWN_FOOT[kind] * h, TREE_TOP[kind] * h, 'a tree'),
];

test('a tree is a stem and a crown measured from its drawn shape: every kind, every variant, body and fine parts', () => {
  const bodies = treeGeometries('body'), fines = treeGeometries('fine');
  for (let kind = 0; kind < TREE_KINDS; kind++) {
    assert.ok(TREE_SIZE[kind][1] <= TREE_MOST_H, `${TREE_NAMES[kind]} is no taller than the tallest tree`);
    for (let variant = 0; variant < TREE_VARIANTS; variant++) {
      for (const [h, wide] of [[TREE_SIZE[kind][0], 0.9], [TREE_SIZE[kind][1], 1.12]]) {
        const solids = treeSolids(kind, h, wide);
        // scenery.js: a tree's shape is one unit tall, scaled (wide * h, h, wide * h)
        const place = (x, y, z) => [x * wide * h, y * h, z * wide * h];
        for (const [form, shapes] of [['body', bodies], ['fine', fines]]) {
          const { p } = cornersOf(shapes[treeSlot(kind, variant)]);
          const out = cornersOutside(p, solids, TREE_TOL, () => NOT_SOLID_BELOW_M, place);
          assert.equal(out.length, 0, `${TREE_NAMES[kind]} ${variant} ${form}, ${h} m: drawn corners outside its stem and crown: ${brief(out)}`);
        }
        // and the solid is no bigger than the tree: something is drawn at the crown's top and out at its rim
        const { p } = cornersOf(fines[treeSlot(kind, 0)]), body = cornersOf(bodies[treeSlot(kind, 0)]).p;
        let top = 0, reach = 0;
        for (const list of [p, body]) for (let i = 0; i < list.length; i += 3) { top = Math.max(top, list[i + 1] * h); reach = Math.max(reach, Math.hypot(list[i], list[i + 2]) * wide * h); }
        assert.ok(Math.abs(top - solids[1].y1) < TREE_TOL, `${TREE_NAMES[kind]}: the crown's top ${solids[1].y1.toFixed(1)} is the drawn top ${top.toFixed(1)}`);
        assert.ok(solids[1].r - reach < TREE_TOL * 2, `${TREE_NAMES[kind]}: the crown's reach ${solids[1].r.toFixed(1)} is the drawn reach ${reach.toFixed(1)}`);
      }
    }
  }
});

test('the emitter draws what the designer counted: a body is the full plant less its fine parts', () => {
  for (let kind = 0; kind < TREE_KINDS; kind++) {
    const body = floraMesh(TREE_BUILD[kind], { which: 'body' }), fine = floraMesh(TREE_BUILD[kind], { which: 'fine' }), all = floraMesh(TREE_BUILD[kind], { which: 'all' });
    assert.equal(body.triangles + fine.triangles, all.triangles, `${TREE_NAMES[kind]}: body and fine make the whole`);
    assert.ok(body.triangles >= 150 && body.triangles <= 300, `${TREE_NAMES[kind]}: a body of ${body.triangles} triangles`);
    let top = 0;
    for (let i = 1; i < all.position.length; i += 3) top = Math.max(top, all.position[i]);
    assert.ok(Math.abs(top - TREE_DESIGN_H[kind]) < 1e-3, `${TREE_NAMES[kind]} is ${TREE_DESIGN_H[kind]} m tall as designed`);
    assert.ok(TREE_HALF_WIDTH[kind] < TREE_REACH[kind], `${TREE_NAMES[kind]}: the far form is narrower than the crown's reach`);
  }
});

test('Plants set to Plain: the plain shape stood in for a tree has the tree\'s top and its crown\'s reach', () => {
  // scenery-plant.js: asPlain stands plain shape k for a tree of height h and reach r as (wide', h', wide') with
  // h' = h / PLAIN_TREE_TOP[k] and wide' = r / (h' * PLAIN_TREE_REACH[k]); the plain shape is one unit tall
  for (let plain = 0; plain < 4; plain++) {
    for (const fine of [false, true]) {
      const h = 14, reachM = 5, tall = h / PLAIN_TREE_TOP[plain], wide = reachM / (tall * PLAIN_TREE_REACH[plain]);
      const { p } = cornersOf(treeGeometry(plain, fine));
      let top = 0, reach = 0, foot = Infinity;
      for (let i = 0; i < p.length; i += 3) {
        top = Math.max(top, p[i + 1] * tall);
        reach = Math.max(reach, Math.hypot(p[i], p[i + 2]) * wide * tall);
        if (Math.hypot(p[i], p[i + 2]) > 0.06) foot = Math.min(foot, p[i + 1]);
      }
      assert.ok(Math.abs(top - h) < 2 * TREE_TOL, `plain tree ${plain}: its top ${top.toFixed(2)} is the solid's ${h} to a metre`);
      assert.ok(reach < reachM + TREE_TOL && reach > reachM - HULL_TOLERANCE_M, `plain tree ${plain}: its reach ${reach.toFixed(2)} is the solid's ${reachM} to ${HULL_TOLERANCE_M} m`);
      assert.ok(Math.abs(foot - PLAIN_TREE_CROWN_FOOT[plain]) < 0.12, `plain tree ${plain}: its crown begins at ${foot.toFixed(2)} of its height`);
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
