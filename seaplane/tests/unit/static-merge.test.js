// js/core/static-merge.js: the parts fixed to a model drawn as one mesh per material, the moving ones left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSceneKit } from './helpers/load-scene-kit.js';

const get = await loadSceneKit('js/core/static-merge.js');
const { mergeStaticMeshes, group, addMesh, castShadow, castsShadow, meshesUnder, surface, scaleNode } = globalThis;
const Shape = get('Shape');

function box(parent, material, x, y, z) {
  const mesh = addMesh(Shape.box(1, 1, 1), material, parent, { cast: true, receive: true });
  mesh.position.set(x, y, z);
  return mesh;
}
function worldPositions(root) {
  const { Vector3 } = globalThis.BABYLON;
  const out = [];
  for (const mesh of meshesUnder(root)) {
    const p = mesh.getVerticesData('position');
    const matrix = mesh.computeWorldMatrix(true);
    for (let i = 0; i < p.length; i += 3) {
      const at = Vector3.TransformCoordinates(new Vector3(p[i], p[i + 1], p[i + 2]), matrix);
      out.push([at.x, at.y, at.z].map(n => (Math.round(n * 1e3) / 1e3 || 0).toFixed(3)).join(','));
    }
  }
  return out.sort();
}

test('meshes that share a material become one, in the same place', () => {
  const steel = surface(), wood = surface();
  const model = group();
  model.position.set(10, 2, -4);
  model.rotation.y = 0.7;
  const sub = scaleNode(group(model), 0.85);
  sub.position.set(1, 0, 3);
  sub.rotation.z = 0.4;
  for (let i = 0; i < 5; i++) box(sub, steel, i, 0, 0);
  box(model, steel, 0, 4, 0);
  box(model, wood, 2, 2, 2);
  box(model, wood, -2, 2, 2);
  const before = worldPositions(model);
  assert.deepEqual(mergeStaticMeshes(model, []), { before: 8, after: 2 });
  assert.equal(meshesUnder(model).length, 2, 'one mesh per material');
  assert.equal(sub.isDisposed(), true, 'the emptied group is gone');
  assert.deepEqual(worldPositions(model), before, 'every vertex where it was');
  for (const mesh of meshesUnder(model)) assert.equal(castsShadow(mesh) && mesh.receiveShadows, true, 'shadows as before');
});

test('kept parts, see-through and lone meshes stay as they are', () => {
  const steel = surface(), glass = surface({ seeThrough: true, opacity: 0.5 });
  const model = group(), prop = group(model);
  const blade = box(prop, steel, 0, 0, -3);
  box(prop, steel, 0, 1, -3);
  box(model, steel, 1, 0, 0);
  box(model, steel, 2, 0, 0);
  box(model, glass, 3, 0, 0);
  box(model, glass, 4, 0, 0);
  const shadowless = castShadow(box(model, steel, 5, 0, 0), false);
  assert.deepEqual(mergeStaticMeshes(model, [prop]), { before: 2, after: 1 });
  assert.equal(blade.parent, prop, 'the kept group is untouched');
  assert.equal(prop.getChildren().length, 2);
  assert.equal(meshesUnder(model).filter(m => m.material === glass).length, 2, 'see-through meshes are sorted one by one');
  assert.equal(shadowless.isDisposed(), false, 'a mesh with other shadow settings is not merged with the rest');
});

test('normals turn with their part', () => {
  const steel = surface();
  const model = group();
  box(model, steel, 0, 0, 0);
  const plain = Array.from(meshesUnder(model)[0].getVerticesData('normal'));
  box(model, steel, 3, 0, 0).rotation.y = Math.PI / 2;
  mergeStaticMeshes(model, []);
  const turned = Array.from(meshesUnder(model)[0].getVerticesData('normal')).slice(plain.length);
  for (let i = 0; i < plain.length; i += 3) {
    // a quarter turn about y takes +x to -z and +z to +x
    assert.ok(Math.abs(turned[i] - plain[i + 2]) < 1e-6 && Math.abs(turned[i + 2] + plain[i]) < 1e-6, `normal ${i / 3}`);
  }
});
