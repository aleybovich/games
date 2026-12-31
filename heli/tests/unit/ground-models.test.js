// The models of the ground war: built by the game's own reader, the same each time, within their limits, standing on the ground, and never showing
// the back of a face (which the game does not draw: there would be a hole).
import test from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';
import { frame, view } from '../../tools/raster.mjs';
import { LAYS, trenchOf } from '../../js/model/ground/rows.js';
import { BEND, HALF } from '../../js/model/actors/trench-kit.js';

useThreeInNode();
const { actorGeometry, facesOf } = await import('../../js/engine/actor.js');
const triangles = faces => faces.reduce((sum, face) => sum + face.points.length - 2, 0);

// file: [near, far, the options it comes in, the joints it must have]
const both = list => list.flatMap(options => [options, { ...options, theirs: true }]), pieces = (...names) => both(names.map(piece => ({ piece })));
const MODELS = {
  'tank-t72': [1800, 250, [{}, { cage: true }, { burnt: true }, { cage: true, burnt: true }], ['turret', 'gun']],
  'tank-leopard': [1800, 250, [{}, { burnt: true }], ['turret', 'gun']],
  'ifv-bmp': [1400, 200, [{}, { burnt: true }], ['turret', 'gun']],
  'apc-m113': [1000, 150, [{}, { burnt: true }], ['gun']],
  'trench-kit': [500, 80, pieces('straight', 'bend', 'bend in', 'T', 'end', 'firing', 'dugout', 'shelter'), []],
  'mortar-pit': [900, 120, [...both([{}]), { burnt: true }], ['tube']],
  'gun-pit': [1500, 200, [...both([{}]), { burnt: true }], ['carriage', 'gun']],
  'field-works': [400, 60, pieces('teeth', 'wire', 'nest', 'crates'), []],
  squad: [1600, 200, [...pieces('kneeling', 'lying', 'walking'), { piece: 'walking', step: 1 }], []],
};
const modules = Object.fromEntries(await Promise.all(Object.keys(MODELS).map(async id => [id, await import(`../../js/model/actors/${id}.js`)])));
const all = Object.entries(MODELS).flatMap(([id, [near, far, list, joints]]) => list.map(options => ({ id, near, far, options, joints, name: `${id} ${JSON.stringify(options)}` })));

test('every model builds in the game\'s reader, the same each time, near and far within its limit of triangles', () => {
  for (const { id, near, far, options, name } of all) for (const detail of [true, false]) {
    const faces = facesOf(modules[id], { ...options, detail }), count = triangles(faces);
    assert.deepEqual(facesOf(modules[id], { ...options, detail }), faces, `${name}: the same parts`);
    assert.ok(count > 5 && count <= (detail ? near : far), `${name}: ${count} triangles ${detail ? 'near' : 'far'}`);
    assert.ok(faces.every(face => face.points.every(p => p.every(Number.isFinite))), `${name}: every point a place`);
    assert.ok(actorGeometry(modules[id], { ...options, detail }), name);
  }
});

test('every model stands on the ground and its far shape is as big as the near one', () => {
  for (const { id, options, name } of all) {
    const [, , near] = frame(facesOf(modules[id], options)), [, , far] = frame(facesOf(modules[id], { ...options, detail: false }));
    for (const ends of [near, far]) assert.ok(ends[1][0] > -0.02 && ends[1][0] < 0.06, `${name}: its foot at ${ends[1][0]}`);
    for (const k of [0, 2]) for (const end of [0, 1]) assert.ok(Math.abs(near[k][end] - far[k][end]) < 1.3, `${name}: ${'xyz'[k]} from ${near[k]} near, ${far[k]} far`);
  }
});

test('no face shows its back, from eight sides and three heights', () => {
  const size = 150;
  for (const { id, options, name } of all) for (const detail of [true, false]) {
    const faces = facesOf(modules[id], { ...options, detail }), [middle, reach] = frame(faces);
    for (const up of [0.06, 0.5, 1.1]) for (let i = 0; i < 8; i++) {
      const { face, front } = view(faces, { size, angle: 0.3 + i * Math.PI / 4, up, middle, scale: size * 0.36 / reach }), seen = new Map();
      face.forEach((index, at) => { if (index && !front[at]) seen.set(index - 1, (seen.get(index - 1) || 0) + 1); });
      const worst = [...seen].sort((a, b) => b[1] - a[1])[0];
      assert.ok(!worst || worst[1] <= 1, `${name}${detail ? '' : ' far'}, side ${i} from ${up}: ${worst?.[1]} pixels of the back of ${JSON.stringify(worst && faces[worst[0]])}`);
    }
  }
});

test('turrets and guns are joints, muzzles are where the barrels end, and the enemy lies toward +z', () => {
  for (const { id, options, joints, name } of all) {
    const { JOINTS, POINTS } = modules[id], names = [null, ...Object.keys(JOINTS)], faces = facesOf(modules[id], options).map(face => ({ ...face, joint: names[face.joint] }));
    for (const joint of joints) assert.ok(JOINTS[joint] && (options.burnt || faces.some(face => face.joint === joint)), `${name}: ${joint}`);
    for (const { joint, at } of Object.values(POINTS)) assert.ok((joint === null || JOINTS[joint]) && at.length === 3, name);
    if (!options.burnt && !options.theirs && POINTS.muzzle?.joint) assert.ok(faces.some(face => face.joint === POINTS.muzzle.joint && face.points.some(p => Math.hypot(...p.map((v, k) => v - POINTS.muzzle.at[k])) < 0.35)), `${name}: its muzzle`);
  }
});

test('our side and theirs are told apart by tone, whole ones from burnt ones too', () => {
  // the mean colour of what is seen, as light from 0 to 1
  const tone = (id, options) => {
    const faces = facesOf(modules[id], options), [middle, reach] = frame(faces), size = 90, sum = [0, 0, 0];
    let n = 0;
    for (let i = 0; i < 4; i++) view(faces, { size, angle: 0.5 + i * Math.PI / 2, up: 0.35, middle, scale: size * 0.4 / reach }).face.forEach(index => { if (!index) return; const { colour } = faces[index - 1]; [16, 8, 0].forEach((shift, k) => { sum[k] += colour >> shift & 255; }); n++; });
    return (sum[0] * 0.3 + sum[1] * 0.59 + sum[2] * 0.11) / n / 255;
  };
  for (const detail of [true, false]) {
    for (const mine of ['tank-leopard', 'apc-m113']) for (const theirs of ['tank-t72', 'ifv-bmp']) assert.ok(tone(mine, { detail }) > tone(theirs, { detail }) + 0.09, `${mine} is lighter than ${theirs}: ${tone(mine, { detail })}, ${tone(theirs, { detail })}`);
    for (const piece of ['kneeling', 'lying', 'walking']) assert.ok(tone('squad', { piece, detail }) > tone('squad', { piece, detail, theirs: true }) + 0.09, `squad ${piece}`);
    for (const id of ['tank-leopard', 'apc-m113', 'tank-t72', 'ifv-bmp']) assert.ok(tone(id, { detail }) > tone(id, { detail, burnt: true }) + 0.02, `${id} burnt is darker: ${tone(id, { detail })}, ${tone(id, { detail, burnt: true })}`);
  }
});

test('the pieces of a trench join: their banks meet at the same height and place', () => {
  const cut = (options, x) => facesOf(modules['trench-kit'], options).flatMap(face => face.points).filter(p => Math.abs(p[0] - x) < 0.02 && p[2] > 0).map(p => p.slice(1).map(v => v.toFixed(2)).join());
  const wanted = new Set(cut({ piece: 'straight', detail: false }, 3));
  for (const piece of ['T', 'firing', 'shelter', 'dugout', 'bend', 'bend in']) { const ends = new Set(cut({ piece, detail: false }, -3)); for (const point of wanted) assert.ok(ends.has(point), `${piece} has ${point} at its joint: ${[...ends]}`); }
});

test('a trench is laid of pieces that go on where the last one ended, always the same for the same one', () => {
  const lays = new Set();
  for (let i = 0; i < 40; i++) {
    const id = `${i}t-tr${i % 7}-${i - 20}`, { lay, pieces } = trenchOf(id);
    assert.deepEqual(trenchOf(id), { lay, pieces }, id);
    lays.add(lay);
    const at = ({ x, z, yaw }, [px, pz]) => [x + px * Math.cos(yaw) + pz * Math.sin(yaw), z + pz * Math.cos(yaw) - px * Math.sin(yaw)];
    const far = piece => (piece === 'bend' ? [BEND.x, BEND.z] : piece === 'bend in' ? [BEND.x, -BEND.z] : [HALF, 0]);
    for (let k = 1; k < pieces.length; k++) {
      const a = pieces[k - 1], b = pieces[k], from = at(a, k === 1 ? [-HALF, 0] : far(a.piece)), to = at(b, [-HALF, 0]);
      assert.ok(Math.hypot(from[0] - to[0], from[1] - to[1]) < 0.01, `${id}: piece ${k} is off by ${from} ${to}`);
    }
    assert.ok(pieces[0].piece === 'end' && pieces[pieces.length - 1].piece === 'end');
    for (const { x, z } of pieces) assert.ok(Math.hypot(x, z) < 50, `${id}: ${x}, ${z}`);
  }
  assert.equal(lays.size, LAYS);
});
