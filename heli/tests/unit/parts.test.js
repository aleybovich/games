// The parts-list importer (model/parts.js): what a model's build() writes becomes corners and faces with nothing
// lost but what can never be seen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeAdd, partsOf, meshOf, trianglesAsMade, boundsOf, bar, ball, roomOf, cutParts, OPEN, GROUP, NARROW_METRES } from '../../js/model/parts.js';

test('a box, a sheet and a bar become the triangles their maker counts', () => {
  const list = partsOf(add => {
    add.box(0, 5, 0, 2, 2, 2, 0xff0000, 'body');
    add.face(0x00ff00, 'fine', [0, 8, 0], [1, 8, 0], [1, 9, 1], [0, 9, 1]);
    add.cyl(5, 1, 0, 5, 4, 0, 0.5, 0x0000ff, 'fine');
  });
  assert.deepEqual(trianglesAsMade(list), { body: 12, open: 0, glass: 0, fine: 30, all: 42 });
  const mesh = meshOf(list);
  assert.equal(mesh.triangles, 42);
  assert.equal(mesh.index.length, 42 * 3);
  assert.deepEqual(boundsOf(list).map(v => Math.round(v * 10) / 10), [-1, 1, -1, 5.5, 9, 1]);
  for (let i = 0; i < mesh.normal.length; i += 4) assert.ok(Math.hypot(mesh.normal[i], mesh.normal[i + 1], mesh.normal[i + 2]) > 120, 'every corner has a normal');
});

test('faces that can never be seen are left out, and no others', () => {
  // a frame flush in a wall: its back is inside the wall; a slab on the ground: its underside is on the ground
  const flush = meshOf(partsOf(add => {
    add.box(0, 2, 0, 10, 4, 1, 0x808080, 'body');
    add.box(0, 2, 0.5, 1, 1, 0.2, 0xffffff, 'open');
  }));
  assert.equal(flush.triangles, (5 + 5) * 2, 'the wall keeps five faces (not its underside), the frame five (not its back)');
  // two boxes side by side cover a third's face between them
  const covered = meshOf(partsOf(add => {
    add.box(-1, 5, 0, 2, 2, 2, 1, 'body');
    add.box(1, 5, 0, 2, 2, 2, 2, 'body');
    add.box(0, 5, 1.5, 3, 1, 1, 3, 'fine');
  }));
  assert.equal(covered.triangles, (5 + 5 + 5) * 2, 'the two halves hide each other\'s inner face and the third box\'s back');
  // a box that only half covers a face hides nothing
  const half = meshOf(partsOf(add => {
    add.box(0, 5, 0, 2, 2, 2, 1, 'body');
    add.box(0.5, 5, 1.5, 1, 1, 1, 3, 'fine');
  }));
  assert.equal(half.triangles, (6 + 5) * 2);
});

test('a turned box keeps its size and stands where its yaw puts it', () => {
  const list = partsOf(add => add.box(10, 1, 0, 4, 2, 1, 0, 'body', Math.PI / 2));
  const b = boundsOf(list).map(v => Math.round(v * 100) / 100);
  assert.deepEqual(b, [9.5, 0, -2, 10.5, 2, 2]);
  assert.equal(meshOf(list).triangles, 10, 'its underside lies on the ground');
});

test('panes and painted parts get their room; washes get their number; a model turns to face the game\'s way', () => {
  const rooms = { halfX: 9, halfZ: 5, bayM: 3.6, storeyM: 2.8, plinthM: 0.6 };
  // front wall (+z), left end seen from outside is -x; back wall, it is +x
  assert.deepEqual(roomOf(-8, 2, 5.2, rooms), [0, 0]);
  assert.deepEqual(roomOf(8, 6, 5.2, rooms), [4, 1]);
  assert.deepEqual(roomOf(8, 2, -5.2, rooms), [0, 0]);
  const list = partsOf(add => {
    add.box(8, 6, 5.2, 1, 1, 0.1, 0x334455, 'glass');
    add.box(0, 6, 5.2, 1, 1, 0.1, 0xaa0000, 'open');
    add.box(0, 9, 5.2, 1, 1, 0.1, 0x00bb00, 'fine');
  });
  const mesh = meshOf(list, { rooms, washes: [[0x00bb00]], paints: [0xaa0000], turned: true, at: [0, -13] });
  assert.equal(mesh.colour[3], GROUP.glass);
  assert.deepEqual([mesh.room[0], mesh.room[1]], [4, 1]);
  assert.equal(mesh.colour[24 * 4 + 3], GROUP.paint);
  assert.equal(mesh.colour[48 * 4 + 3], GROUP.wash);
  // turned half round and moved: the pane that was at (8, 5.2) is near (-8, -18.2)
  assert.ok(Math.abs(mesh.position[0] + 8) < 0.6 && Math.abs(mesh.position[2] + 18.2) < 0.2);
  assert.equal(meshOf(list, { only: ['glass'] }).triangles, 12);
});

test('the helpers for our own modules write nothing but the format', () => {
  const add = makeAdd();
  bar(add, [0, 1, 0], [3, 2, 0], 0.2, 0x123456);
  ball(add, 0, 5, 0, 1, 0x00ff00);
  bar(add, [0, 1, 0], [0, 1, 0], 0.2, 0);
  assert.equal(add.list.length, 6 + 12, 'a bar is six sheets, a lump twelve, a bar of no length nothing');
  assert.ok(add.list.every(part => part.shape === 'face'));
  const b = boundsOf(add.list.slice(6));
  assert.ok(b[4] <= 6.001 && b[1] >= 3.999 && b[3] <= 1.001, 'the lump is no bigger than its radius');
});

test('a list cut into strips loses nothing, and the sides made by a cut are never drawn', () => {
  const list = partsOf(add => {
    add.box(0, 5, 0, 9, 4, 2, 1, 'body');
    add.box(-3, 9, 0, 1, 1, 1, 2, 'fine');
    add.face(3, 'body', [-4.5, 8, 0], [4.5, 8, 0], [4.5, 8, 3]);
    add.cyl(-4.5, 12, 0, 4.5, 12, 0, 0.1, 4, 'fine');
    add.cyl(0, 13, 0, 3, 16, 0, 0.1, 5, 'fine');
  });
  const strips = cutParts(list, 0, [-1.5, 1.5], [-3, 0, 3]);
  assert.deepEqual(strips.map(s => s.length), [4, 3, 4], 'what runs along is in every strip; the small box, and the slanting bar, whole in one');
  // each strip about its own zero, as wide as it was cut
  assert.deepEqual(strips.map(s => s[0].at[0]), [0, 0, 0]);
  assert.ok(strips.every(s => Math.abs(s[0].size[0] - 3) < 1e-9));
  assert.deepEqual(strips.map(s => s[0].open), [OPEN.high[0], OPEN.low[0] | OPEN.high[0], OPEN.low[0]]);
  const boxes = strips.map(s => meshOf([s[0]]).triangles);
  assert.deepEqual(boxes, [10, 8, 10]);
  // the sheet's area is the same in pieces
  const area = f => f.points.slice(2).reduce((sum, c, k) => {
    const a = f.points[0], b = f.points[k + 1];
    return sum + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2;
  }, 0);
  const sheets = strips.flat().filter(q => q.shape === 'face');
  assert.ok(Math.abs(sheets.reduce((sum, f) => sum + area(f), 0) - 13.5) < 1e-6);
  // upward: storeys
  const storeys = cutParts(list, 1, [5], [0, 5]);
  assert.deepEqual([storeys[0][0].open, storeys[1][0].open], [OPEN.high[1], OPEN.low[1]]);
});

test('a strip\'s windows on a long wall are told front from back, whichever bay the strip is used for', () => {
  const rooms = { halfX: 1.8, halfZ: 5, bayM: 3.6, storeyM: 2.8, plinthM: 0.6 };
  const mesh = meshOf(partsOf(add => {
    add.box(0, 5, 5.1, 1, 1, 0.1, 0, 'glass');
    add.box(0, 5, -5.1, 1, 1, 0.1, 0, 'glass');
  }), { rooms, strip: true });
  assert.deepEqual([...mesh.room.slice(0, 2)], [0, 1]);
  assert.deepEqual([...mesh.room.slice(-2)], [-1, 1]);
});

test('a narrow face knows how narrow it is and what it lies on; a broad one, a pane and one in the air never fade', () => {
  const back = list => {
    const mesh = meshOf(list);
    const faces = [];
    for (let v = 0; v < mesh.vertices; v += 4) faces.push({ n: [...mesh.normal.slice(v * 4, v * 4 + 3)].map(k => Math.round(k / 127) + 0), narrow: mesh.back[v * 4 + 3] * NARROW_METRES, to: [...mesh.back.slice(v * 4, v * 4 + 3)].map(k => Math.round(k / 127) + 0), c: mesh.colour[v * 4], bc: mesh.backColour[v * 4], group: mesh.backColour[v * 4 + 3] });
    return faces;
  };
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.006, `${a} is not ${b}`);
  const wall = add => add.box(0, 3, 0, 8, 6, 4, 0x100000, 'body');
  // a moulding on a wall: its front and its edges fade to the wall and are lit as the wall is
  const moulding = back(partsOf(add => { wall(add); add.box(0, 3, 2.05, 3, 0.12, 0.1, 0x900000, 'fine'); }));
  const front = moulding.find(f => f.c === 0x90 && f.n[2] === 1), top = moulding.find(f => f.c === 0x90 && f.n[1] === 1);
  near(front.narrow, 0.12); near(top.narrow, 0.1);
  for (const f of [front, top]) assert.deepEqual([f.bc, f.to], [0x10, [0, 0, 1]]);
  assert.ok(moulding.filter(f => f.c === 0x10).every(f => f.narrow === 0), 'the wall never fades');
  // a glazing bar on a pane in a frame: the bar fades to the pane, the ring of frame that shows to the wall
  const window = back(partsOf(add => {
    wall(add);
    add.box(0, 3, 2.05, 1.4, 1.6, 0.1, 0x900000, 'open');
    add.box(0, 3, 2.11, 1.2, 1.4, 0.04, 0x500000, 'glass');
    add.box(0, 3, 2.14, 0.06, 1.4, 0.04, 0x900000, 'fine');
  }));
  const [ring, stick] = window.filter(f => f.c === 0x90 && f.n[2] === 1);
  assert.ok(ring.narrow > 0.07 && ring.narrow < 0.11, `a ring ${ring.narrow} m wide`);
  assert.equal(ring.bc, 0x10);
  near(stick.narrow, 0.06);
  assert.deepEqual([stick.bc, stick.group], [0x50, GROUP.glass]);
  assert.ok(window.filter(f => f.c === 0x50).every(f => f.narrow === 0), 'a pane never fades');
  // a rail in the air, and a slab: the rail stays, the slab's edge is seen as the slab
  const loose = back(partsOf(add => { wall(add); add.box(0, 3, 4, 3, 0.1, 0.1, 0x900000, 'fine'); add.box(0, 9, 0, 3, 0.1, 3, 0x700000, 'fine'); }));
  assert.ok(loose.filter(f => f.c === 0x90).every(f => f.narrow === 0));
  const edge = loose.find(f => f.c === 0x70 && f.n[0] === 1);
  assert.deepEqual([edge.bc, edge.to], [0x70, [0, 1, 0]]);
  near(edge.narrow, 0.1);
  // a rib of a pitched roof's own colour lies on the roof, and fades sooner: only the light tells it from the roof
  const roof = back(partsOf(add => {
    add.face(0x300000, 'body', [-4, 4, 3], [4, 4, 3], [4, 7, 0], [-4, 7, 0]);
    bar(add, [0, 4, 3], [0, 7, 0], 0.1, 0x300000);
  }));
  const ribs = roof.filter(f => f.narrow > 0 && Math.abs(f.n[0]) === 1);
  assert.equal(ribs.length, 2);
  for (const f of ribs) { assert.deepEqual(f.to, [0, 1, 1]); near(f.narrow, 0.06); }
});

test('a face in the very plane of a bigger one of another colour is drawn a little before it', () => {
  const mesh = meshOf(partsOf(add => {
    add.box(0, 3, 0, 8, 6, 4, 0x100000, 'body');
    add.box(1, 3, 1.5, 2, 1, 1, 0x900000, 'open');
    add.box(-2, 3, 1.5, 2, 1, 1, 0x100000, 'open');
  }));
  const front = red => {
    let z = 0;
    for (let v = 0; v < mesh.vertices; v++) if (mesh.normal[v * 4 + 2] > 100 && mesh.colour[v * 4] === red) z = Math.max(z, mesh.position[v * 3 + 2]);
    return z;
  };
  assert.ok(front(0x90) > 2.01 && front(0x90) < 2.02, `${front(0x90)}`);
  assert.equal(front(0x10), 2, 'the wall, and a patch of its own colour, stay where they are');
});
