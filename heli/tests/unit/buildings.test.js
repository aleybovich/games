// The building models (model/buildings/, listed in model/buildings.js) and what is worked out from their parts
// (model/parts-hull.js): every shape's picture against its solids, both ways; the ground each takes against what
// the town gives its kind; the boxes of the skyline; the choices a building's own number makes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAdd, meshOf, partsOf } from '../../js/model/parts.js';
import { hullOfParts, farBoxesOfParts, skirtsOf, HULL_TOLERANCE_M, NOT_SOLID_BELOW_M, FOOT_M } from '../../js/model/parts-hull.js';
import {
  SHAPES, KITS, WASHES, ownNumber, shapeOf, standOf, mirrored, washOf, partsOfShape, ruleOfShape, hullOfShape, boundsOfShape, farOf,
  farColourOf, wallsOf, roomsOf, groundOf, usualShapes,
} from '../../js/model/buildings.js';
import { KIND, KIND_COUNT, SPEC } from '../../js/model/town.js';
import { boxSolid, roundSolid } from '../../js/model/solids.js';
import { standOfBuilding } from '../../js/model/town-hull.js';
import { createWorld } from '../../js/model/world.js';
import { HALF_W_M, HALF_H_M } from '../../js/model/geo.js';
import { BODY } from '../../js/model/osm-town.js';
import { realMap } from './real-map.mjs';
import { cornersOutside, topsInAir, brief } from './solid-check.mjs';

const solidsOf = hull => hull.map(p => (p[0] === 1
  ? roundSolid(p[1], p[2], p[3], p[4], p[5], '')
  : boxSolid((p[1] + p[4]) / 2, (p[3] + p[6]) / 2, p[8] || 0, (p[4] - p[1]) / 2, (p[6] - p[3]) / 2, p[2], p[5], '')));
const MOST_SOLIDS = 110;              // the television tower's lattice; nothing else comes near

test('every shape of every model: no drawn corner outside its solids, no solid standing in the air', () => {
  // (the shapes that are whole buildings: the strips of a kit are held together, as buildings, below)
  const whole = SHAPES.map((shape, at) => at).filter(at => !SHAPES[at].piece);
  assert.ok(whole.length >= 27, `${whole.length} shapes`);
  for (const at of whole) {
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

/** A kit's building as it is drawn, before it is stretched: every strip's corners and faces, stood where the strip stands. */
function builtOf(stand) {
  const position = [], index = [];
  for (let k = 0; k < stand.n; k++) {
    const mesh = meshOf(partsOfShape(stand.shape[k]), ruleOfShape(stand.shape[k]));
    const from = position.length / 3;
    for (let i = 0; i < mesh.position.length; i += 3) position.push(mesh.position[i] + stand.ox[k], mesh.position[i + 1] + stand.oy[k], mesh.position[i + 2]);
    for (let i = 0; i < mesh.index.length; i++) index.push(mesh.index[i] + from);
  }
  return { position, index };
}

test('a block of flats or a house of a street\'s row, of any number of bays and storeys: its strips stand in its solids, and no solid stands in the air', () => {
  const cases = [];
  for (let bays = 3; bays <= 40; bays += bays < 12 ? 1 : 7) cases.push(['khrush', bays, 5], ['slab', bays + 2, 9]);
  for (let floors = 1; floors <= 5; floors++) for (const bays of [3, 4, 5, 7, 8, 13]) cases.push(['oldRow', bays, floors]);
  cases.push(['khrush', 18, 4], ['khrush', 18, 3], ['khrush', 10, 9], ['slab', 21, 5], ['slab', 21, 12], ['slab', 54, 16]);
  for (const bays of [3, 4, 5, 6, 8]) for (const floors of [3, 9, 12, 16, 25]) cases.push(['tower', bays, floors]);
  for (const [kind, bays, floors] of cases) {
    const kit = KITS[kind];
    // (a building as long, or as wide, as that many bays make it)
    const halfM = kit.across ? 11 : bays * kit.stripM / 2;
    const stand = standOf(kind, 7, halfM, kit.across ? bays / kit.bays : 1, kit.across ? bays / kit.bays : 1, floors, {});
    const said = `${kind} of ${bays} bays and ${floors} storeys`;
    assert.equal(stand.bays, bays, said);
    assert.equal(stand.floors, floors, said);
    assert.equal(stand.n, kit.across ? floors : bays, `${said}: a strip for each`);
    assert.ok(Math.abs(stand.sx - 1) < 0.02 && Math.abs(stand.sz - 1) < 0.02, `${said}: stretched ${stand.sx}, ${stand.sz}`);
    // (the walls, and a box for each stack of balconies, porch and lift room: some two to a bay at the most; a
    // pitched roof is three steps on either side of its chimney, with dormers)
    assert.ok(stand.hull.length >= 1 && stand.hull.length <= (kind === 'oldRow' ? 8 : 6) + 2 * bays, `${said}: ${stand.hull.length} solids`);
    assert.ok(stand.hull[0][2] <= FOOT_M + 0.01, `${said}: its walls go on under the ground`);
    const mesh = builtOf(stand), solids = solidsOf(stand.hull);
    const out = cornersOutside(mesh.position, solids, HULL_TOLERANCE_M, () => NOT_SOLID_BELOW_M);
    assert.equal(out.length, 0, `${said}: drawn corners outside the hull: ${brief(out)}`);
    const air = topsInAir(mesh.position, mesh.index, solids, HULL_TOLERANCE_M, () => NOT_SOLID_BELOW_M);
    assert.equal(air.length, 0, `${said}: hull tops in the air: ${brief(air)}`);
    // as high as its storeys make it
    let top = 0;
    for (let i = 1; i < mesh.position.length; i += 3) top = Math.max(top, mesh.position[i]);
    const walls = floors * kit.rooms.storeyM + kit.rooms.plinthM;
    assert.ok(top >= walls && top < walls + 8, `${said}: ${top.toFixed(1)} m high over ${walls.toFixed(1)} m of storeys`);
  }
  // a kit's strips are few, whatever the buildings: the picture is a draw call a strip
  const strips = new Set();
  for (let bays = 3; bays <= 48; bays++) for (const at of standOf('slab', 1, bays * KITS.slab.stripM / 2, 1, 1, 9, {}).shape) strips.add(at);
  assert.ok(strips.size <= 8, `${strips.size} strips of the nine-storey block`);
});

test('a building is the same building every time, and its number of bays follows its length', () => {
  const a = standOf('khrush', 3, 32, 1, 1, 5, {}), b = standOf('khrush', 3, 32, 1, 1, 5, {});
  assert.deepEqual([...a.shape], [...b.shape]);
  assert.equal(a.hull, b.hull, 'the solids of a kind of building are worked out once');
  assert.equal(a.bays, 18);
  assert.ok(Math.abs(a.sx * a.bays * 3.6 / 2 - 32) < 1e-9, 'stretched to the length asked');
  assert.equal(standOf('khrush', 3, 32, 0.5, 1, 5, {}).bays, 9);
  assert.equal(standOf('slab', 3, 33, 1, 1, 9, {}).bays, 21);
  assert.deepEqual([standOf('tower', 3, 11, 1, 1, 16, {}).bays, standOf('tower', 3, 11, 1.4, 1.4, 16, {}).bays], [5, 7]);
  // the bays count from the front wall's left end, a strip each; a tower's strips are its storeys
  assert.deepEqual([...a.bay], [...a.bay.keys()]);
  assert.ok(a.ox[0] > a.ox[1] && Math.abs(a.ox[0] - a.ox[1] - 3.6) < 1e-5, 'a bay on');
  const tower = standOf('tower', 3, 11, 1, 1, 12, {});
  assert.deepEqual([...tower.floor], [...tower.floor.keys()]);
  assert.ok(Math.abs(tower.oy[5] - 5 * 2.875) < 1e-5);
  // a kind that is one shape: that shape, stretched as the record says, mirrored if its number says so
  const church = standOf('church', 5, 9, 1.2, 0.9, 1, {});
  assert.deepEqual([church.n, church.shape[0], church.sx, church.sz], [1, shapeOf('church', 5), 1.2, 0.9]);
  assert.equal(church.hull, hullOfShape(shapeOf('church', 5)));
});

test('every kind has a model, and it stands on the ground the town gives it', () => {
  const kinds = new Set([...SHAPES.map(shape => shape.kind), ...Object.keys(KITS)]);
  for (const name of Object.keys(KIND)) assert.ok(kinds.has(name), `${name} has a model`);
  assert.equal(kinds.size, KIND_COUNT);
  let held = 0;
  for (let at = 0; at < SHAPES.length; at++) {
    const shape = SHAPES[at], spec = SPEC[KIND[shape.kind]];
    if (shape.piece) continue;
    const b = boundsOfShape(at);
    assert.ok(b[1] <= FOOT_M + 0.01, `${shape.name}: its walls go on under the ground`);
    held++;
    assert.ok(Math.max(-b[0], b[3]) <= spec.halfX + 0.01, `${shape.name}: ${b[0].toFixed(1)}..${b[3].toFixed(1)} along, its kind has ${spec.halfX}`);
    assert.ok(Math.max(-b[2], b[5]) <= spec.halfZ + 0.01, `${shape.name}: ${b[2].toFixed(1)}..${b[5].toFixed(1)} across, its kind has ${spec.halfZ}`);
  }
  assert.ok(held >= 20, `${held} shapes are drawn`);
  // a kit's building: its walls exactly as long as its kind's ground, its balconies and porches inside it
  for (const kind of Object.keys(KITS)) {
    const spec = SPEC[KIND[kind]], stand = standOf(kind, 0, spec.halfX, 1, 1, spec.storeys, {});
    for (const s of stand.hull) {
      if (s[0] === 1) continue;
      assert.ok(Math.max(-s[1], s[4]) * stand.sx <= spec.halfX + 0.01 && Math.max(-s[3], s[6]) * stand.sz <= spec.halfZ + 0.01, `${kind}: a solid outside its kind's ground: ${s.slice(1, 7).map(v => v.toFixed(2))}`);
    }
    if (!KITS[kind].across) assert.ok(Math.abs(stand.hull[0][4] * stand.sx - spec.halfX) < 1e-6, `${kind}: its walls are as long as its ground`);
    assert.equal(KITS[kind].rooms.storeyM, spec.storeyM, `${kind}: a storey fewer is a storey of its model lower`);
  }
});

test('a building picks its shape, its side and its washes from its own number', () => {
  const picked = { gable: new Set(), hip: new Set(), wing: new Set(), cottage: new Set() };
  let turned = 0;
  const washes = [new Set(), new Set(), new Set()];
  for (let k = 0; k < 400; k++) {
    const own = ownNumber(k * 23.5, k * 7.25);
    assert.ok(Number.isInteger(own) && own >= 0 && own < 1024);
    for (const kind of Object.keys(picked)) {
      const at = shapeOf(kind, own);
      assert.equal(SHAPES[at].kind, kind);
      picked[kind].add(at);
      if (mirrored(at, own)) turned++;
    }
    for (let group = 0; group < 3; group++) washes[group].add(washOf(own, group));
  }
  assert.deepEqual(Object.values(picked).map(set => set.size), [3, 2, 1, 1], 'seven house models over four kinds');
  assert.ok(turned > 400 && turned < 1200, `${turned} of 1600 houses are mirror images`);
  for (const set of washes) assert.equal(set.size, WASHES);
  assert.equal(mirrored(shapeOf('church', 5), 5), false, 'only houses are mirrored');
});

test('the skyline: tall kinds have boxes that stand inside their walls, low ones none, each in the colour of its walls', () => {
  for (const [name, most] of [['gable', 0], ['hip', 0], ['shop', 0], ['market', 0], ['garages', 0], ['school', 1], ['boiler', 2], ['works', 2], ['mast', 4], ['cathedral', 4], ['newbuild', 1]]) {
    const far = farOf(name), spec = SPEC[KIND[name]];
    assert.ok(most === 0 ? far.length === 0 : far.length >= 1 && far.length <= most, `${name}: ${far.length} far boxes`);
    for (const [x, z, halfX, halfZ, top] of far) {
      assert.ok(Math.abs(x) + halfX <= spec.halfX + 0.01 && Math.abs(z) + halfZ <= spec.halfZ + 0.01, `${name}: a far box inside its ground`);
      assert.ok(top > 5 && top <= boundsOfShape(shapeOf(name, 0))[4] + 0.01, `${name}: far top ${top}`);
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
  // a block of flats: one box as long as its walls and as high as its roof, which gets lower with fewer storeys;
  // a point tower: its walls, and the lift room if it stands high enough over them
  for (const kind of ['khrush', 'slab', 'tower', 'oldRow']) {
    const spec = SPEC[KIND[kind]], far = spec.far, stand = standOf(kind, 0, spec.halfX, 1, 1, spec.storeys, {});
    assert.ok(far.length >= 1 && far.length <= 2, `${kind}: ${far.length} far boxes`);
    assert.ok(far.every(box => box[5] === true), `${kind}: its far boxes get lower with fewer storeys`);
    const walls = stand.hull[0];
    assert.ok(Math.abs(far[0][2] - walls[4] * stand.sx) < 0.01, `${kind}: far box ${far[0][2]} m half, walls ${walls[4] * stand.sx}`);
    assert.ok(far[0][3] <= spec.halfZ && far[0][3] >= walls[6] - 0.3, `${kind}: far box ${far[0][3]} m half deep`);
    assert.ok(Math.abs(far[0][4] - walls[5]) < 1.5, `${kind}: far top ${far[0][4]}, walls ${walls[5]}`);
  }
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

test('the towns of the real map are built of the shapes that are made ready before the first flight', async () => {
  const usual = new Set(usualShapes());
  const { town } = createWorld(await realMap());
  const seen = new Set();
  let n = 0;
  // (one tile in nine, all over the map: some forty thousand buildings)
  for (let x = -HALF_W_M; x < HALF_W_M; x += 3 * 440) {
    for (let z = -HALF_H_M; z < HALF_H_M; z += 3 * 440) {
      town.buildingsIn(x, z, x + 440, z + 440, (rec, i) => {
        if (rec.kind[i] === BODY) return;      // (a plain body: no model fits its outline)
        n++;
        const stand = standOfBuilding(rec, i);
        for (let k = 0; k < stand.n; k++) {
          seen.add(stand.shape[k]);
          assert.ok(usual.has(stand.shape[k]), `${SHAPES[stand.shape[k]].name} would be made in flight`);
        }
      });
    }
  }
  assert.ok(n > 20000 && seen.size > 40, `${n} buildings of ${seen.size} shapes`);
});
