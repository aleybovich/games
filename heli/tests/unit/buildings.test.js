// The building models (model/buildings/, listed in model/buildings.js) and what is worked out from their parts
// (model/parts-hull.js): every shape's picture against its solids, both ways; the ground each takes against what
// the town gives its kind; the boxes of the skyline; the choices a building's own number makes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAdd, meshOf, partsOf } from '../../js/model/parts.js';
import { hullOfParts, farBoxesOfParts, skirtsOf, HULL_TOLERANCE_M, NOT_SOLID_BELOW_M, FOOT_M } from '../../js/model/parts-hull.js';
import {
  SHAPES, WASHES, ownNumber, shapeOf, mirrored, modelled, washOf, partsOfShape, ruleOfShape, hullOfShape, boundsOfShape, farOf,
  farColourOf, wallsOf, roomsOf, groundOf,
} from '../../js/model/buildings.js';
import { KIND, KIND_COUNT, SPEC } from '../../js/model/town.js';
import { boxSolid, roundSolid } from '../../js/model/solids.js';
import { cornersOutside, topsInAir, brief } from './solid-check.mjs';

const solidsOf = hull => hull.map(p => (p[0] === 1
  ? roundSolid(p[1], p[2], p[3], p[4], p[5], '')
  : boxSolid((p[1] + p[4]) / 2, (p[3] + p[6]) / 2, 0, (p[4] - p[1]) / 2, (p[6] - p[3]) / 2, p[2], p[5], '')));
const MOST_SOLIDS = 110;              // the television tower's lattice; nothing else comes near

test('every shape of every model: no drawn corner outside its solids, no solid standing in the air', () => {
  assert.ok(SHAPES.length >= 40, `${SHAPES.length} shapes`);
  for (let at = 0; at < SHAPES.length; at++) {
    const name = SHAPES[at].name;
    const hull = hullOfShape(at);
    assert.ok(hull.length >= 1 && hull.length <= MOST_SOLIDS, `${name}: ${hull.length} solids`);
    const mesh = meshOf(partsOfShape(at), ruleOfShape(at));
    const solids = solidsOf(hull);
    const out = cornersOutside(mesh.position, solids, HULL_TOLERANCE_M, () => NOT_SOLID_BELOW_M);
    assert.equal(out.length, 0, `${name}: drawn corners outside the hull: ${brief(out)}`);
    const air = topsInAir(mesh.position, mesh.index, solids, HULL_TOLERANCE_M, () => NOT_SOLID_BELOW_M);
    assert.equal(air.length, 0, `${name}: hull tops in the air: ${brief(air)}`);
  }
});

test('every kind has a model, and each kind drawn as its model stands on the ground the town gives it', () => {
  const kinds = new Set(SHAPES.map(shape => shape.kind));
  for (const name of Object.keys(KIND)) assert.ok(kinds.has(name), `${name} has a model`);
  assert.equal(kinds.size, KIND_COUNT);
  let held = 0;
  for (let at = 0; at < SHAPES.length; at++) {
    const shape = SHAPES[at], spec = SPEC[KIND[shape.kind]], b = boundsOfShape(at);
    assert.ok(b[1] <= FOOT_M + 0.01, `${shape.name}: its walls go on under the ground`);
    if (!modelled(shape.kind)) continue;
    held++;
    assert.ok(Math.max(-b[0], b[3]) <= spec.halfX + 0.01, `${shape.name}: ${b[0].toFixed(1)}..${b[3].toFixed(1)} along, its kind has ${spec.halfX}`);
    assert.ok(Math.max(-b[2], b[5]) <= spec.halfZ + 0.01, `${shape.name}: ${b[2].toFixed(1)}..${b[5].toFixed(1)} across, its kind has ${spec.halfZ}`);
  }
  assert.ok(held >= 23, `${held} shapes are drawn`);
});

test('a building picks its shape, its side and its washes from its own number', () => {
  const picked = { gable: new Set(), hip: new Set(), wing: new Set(), cottage: new Set() };
  let turned = 0;
  const washes = [new Set(), new Set(), new Set()];
  for (let k = 0; k < 400; k++) {
    const own = ownNumber(k * 23.5, k * 7.25);
    assert.ok(Number.isInteger(own) && own >= 0 && own < 1024);
    for (const kind of Object.keys(picked)) {
      const at = shapeOf(kind, own, 1, 0);
      assert.equal(SHAPES[at].kind, kind);
      picked[kind].add(at);
      if (mirrored(at, own)) turned++;
    }
    for (let group = 0; group < 3; group++) washes[group].add(washOf(own, group));
  }
  assert.deepEqual(Object.values(picked).map(set => set.size), [3, 2, 1, 1], 'seven house models over four kinds');
  assert.ok(turned > 400 && turned < 1200, `${turned} of 1600 houses are mirror images`);
  for (const set of washes) assert.equal(set.size, WASHES);
  assert.equal(mirrored(shapeOf('church', 5, 1, 0), 5), false, 'only houses are mirrored');
});

test('the skyline: tall kinds have boxes that stand inside their walls, low ones none, each in the colour of its walls', () => {
  for (const [name, most] of [['gable', 0], ['hip', 0], ['shop', 0], ['market', 0], ['garages', 0], ['school', 1], ['boiler', 2], ['works', 2], ['mast', 4], ['cathedral', 4], ['newbuild', 1]]) {
    const far = farOf(name), spec = SPEC[KIND[name]];
    assert.ok(most === 0 ? far.length === 0 : far.length >= 1 && far.length <= most, `${name}: ${far.length} far boxes`);
    for (const [x, z, halfX, halfZ, top] of far) {
      assert.ok(Math.abs(x) + halfX <= spec.halfX + 0.01 && Math.abs(z) + halfZ <= spec.halfZ + 0.01, `${name}: a far box inside its ground`);
      assert.ok(top > 5 && top <= boundsOfShape(shapeOf(name, 0, 1, 0))[4] + 0.01, `${name}: far top ${top}`);
    }
    if (most) assert.deepEqual(spec.far.map(box => box.slice(0, 5)), far, `${name}: the town's far boxes are its model's`);
    else assert.equal(spec.far, undefined, `${name} is not on the skyline`);
  }
  // a stack stands as high as it is drawn, a hall as high as its walls
  assert.ok(farOf('boiler')[1][4] > 40 && farOf('works')[1][4] > 30);
  assert.ok(Math.abs(farOf('school')[0][4] - 11) < 1);
  // a far box is in the colour of the walls it stands for: a wash of them where the model has washes
  assert.deepEqual(wallsOf('school').length, 1);
  assert.equal(farColourOf('school', 0, 7).join(), wallsOf('school')[0].join());
  const walls = wallsOf('khrush').map(c => c.join());
  assert.equal(walls.length, WASHES);
  const got = new Set();
  for (let own = 0; own < 60; own++) {
    const c = farColourOf('khrush', 0, own).join();
    assert.ok(walls.includes(c), `a far colour ${c} that no wall has`);
    got.add(c);
  }
  assert.ok(got.size >= 3);
  // the rooms a far box is to count its windows by are its model's
  assert.deepEqual([roomsOf('khrush').bayM, roomsOf('khrush').storeyM, roomsOf('khrush').plinthM], [3.6, 2.8, 0.6]);
});

test('a house kind keeps trees off the ground any of its models stands on', () => {
  for (const name of ['gable', 'hip', 'wing', 'cottage']) {
    const [halfX, halfZ, zMid] = groundOf(name);
    assert.deepEqual(SPEC[KIND[name]].solid, [halfX, halfZ, zMid]);
    assert.ok(halfX >= 4 && halfX <= 7 && halfZ >= 3.5 && halfZ <= 7.5 && zMid < -11 && zMid > -15, `${name}: ${halfX} x ${halfZ} at ${zMid}`);
    SHAPES.forEach((shape, at) => {
      if (shape.kind !== name) return;
      for (const s of hullOfShape(at)) {
        // (walls: the boxes that stand on the ground and are higher than a fence)
        if (s[0] === 1 || s[5] < 2.5 || s[2] > 0) continue;
        assert.ok(Math.max(-s[1], s[4]) <= halfX + 0.01 && s[3] >= zMid - halfZ - 0.06 && s[6] <= zMid + halfZ + 0.06, `${shape.name}: a wall outside its kind's ground`);
      }
    });
  }
});

// ---- model/parts-hull.js on small lists

test('solids from parts: a body box as it is, a ring of faces as a round tower, what stands out as columns, what is held as nothing', () => {
  const add = makeAdd();
  add.box(0, 5, 0, 10, 10, 6, 0xcccccc, 'body');
  // a sill within the tolerance of the wall: no solid of its own
  add.box(0, 4, 3.4, 2, 0.2, 0.8, 0x999999, 'fine');
  // a porch that stands four metres out: a column of its own
  add.box(0, 1.5, 5, 2, 3, 4, 0x999999, 'fine');
  // a chimney on the roof: a box from the roof up, not from the ground
  add.box(3, 12, 0, 0.8, 4, 0.8, 0x884444, 'fine');
  const hull = hullOfParts(add.list);
  assert.deepEqual(hull[0].slice(0, 7), [0, -5, FOOT_M, -3, 5, 10, 3]);
  assert.equal(hull.length, 3, JSON.stringify(hull));
  const porch = hull.find(s => s[6] > 6), chimney = hull.find(s => s[5] > 13);
  assert.ok(porch && Math.abs(porch[5] - 3) < 0.01 && porch[2] === FOOT_M, JSON.stringify(porch));
  assert.ok(chimney && chimney[2] >= 9.9 && chimney[4] - chimney[1] < 1.2, JSON.stringify(chimney));

  // a silo: two rings of eight faces round one line, the second a cone
  const silo = makeAdd();
  const point = (y, r, i) => [r / Math.cos(Math.PI / 8) * Math.cos((i + 0.5) * Math.PI / 4), y, r / Math.cos(Math.PI / 8) * Math.sin((i + 0.5) * Math.PI / 4)];
  const ring = (y0, r0, y1, r1) => {
    for (let i = 0; i < 8; i++) {
      const p = [point(y0, r0, i), point(y1, r1, i)];
      if (r1) p.push(point(y1, r1, i + 1));
      silo.face(0xdddddd, 'body', ...p, point(y0, r0, i + 1));
    }
  };
  ring(0, 4, 20, 4);
  ring(20, 4, 24, 0);
  const round = hullOfParts(silo.list);
  assert.ok(round.every(s => s[0] === 1), 'round solids only');
  assert.deepEqual(round[0].slice(0, 6).map(v => Math.round(v * 100) / 100 + 0), [1, 0, 0, 4, FOOT_M, 20]);
  assert.ok(round.length >= 3 && round.length <= 5, `${round.length} solids for a silo with a cone`);
  assert.ok(round[round.length - 1][5] === 24 && round[round.length - 1][3] < 1.5);
  // its skirt: the ring carried under the ground; its far box: as wide as the silo
  assert.equal(skirtsOf(silo.list).length, 8);
  const far = farBoxesOfParts(silo.list);
  assert.equal(far.length, 1);
  assert.ok(Math.abs(far[0][2] - 4.2) < 0.5 && far[0][4] >= 20 && far[0][4] <= 24, JSON.stringify(far));
});

test('far boxes from parts: the main mass and what stands clear above it, from the body alone', () => {
  const add = makeAdd();
  add.box(0, 5, 0, 30, 10, 14, 0xcccccc, 'body');
  add.box(-10, 20, 3, 3, 40, 3, 0x884444, 'body');
  add.box(8, 11, 0, 4, 2, 4, 0x777777, 'body');           // a low thing on the roof: not a box of its own
  add.box(0, 30, 0, 40, 1, 1, 0x777777, 'fine');          // not body: not looked at
  const far = farBoxesOfParts(add.list);
  assert.equal(far.length, 2, JSON.stringify(far));
  assert.deepEqual(far[0].map(v => Math.round(v)), [0, 0, 15, 7, 10]);
  assert.deepEqual(far[1].map(v => Math.round(v)), [-10, 3, 2, 2, 40]);
  assert.deepEqual(farBoxesOfParts(partsOf(a => a.box(0, 2, 0, 8, 4, 6, 0xffffff, 'body'))), [], 'a low thing is not on the skyline');
});
