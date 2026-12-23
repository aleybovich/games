// js/core/static-merge.js: the parts fixed to a model drawn as one mesh per material, the moving ones left alone.
// Runs the real three.js (the copy the e2e harness keeps, tests/harness/three-cache.mjs) without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ensureThree } from '../harness/three-cache.mjs';

const SEAPLANE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function runScript(file) {
  vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
}
if (!globalThis.window) globalThis.window = globalThis;
// three.js and its add-on as modules, put together as js/core/three-global.js does on the page
const threeDir = ensureThree();
const threeModule = file => import(pathToFileURL(path.join(threeDir, file)).href);
globalThis.THREE = { ...await threeModule('build/three.core.js'), BufferGeometryUtils: await threeModule('examples/jsm/utils/BufferGeometryUtils.js') };
runScript(path.join(SEAPLANE_DIR, 'js', 'core', 'static-merge.js'));
const { THREE, mergeStaticMeshes } = globalThis;

function box(material, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
function meshes(root) {
  const list = [];
  root.traverse(o => { if (o.isMesh) list.push(o); });
  return list;
}
function worldPositions(root) {
  root.updateMatrixWorld(true);
  const out = [];
  for (const mesh of meshes(root)) {
    const p = mesh.geometry.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) out.push(v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).toArray().map(n => n.toFixed(4)).join(','));
  }
  return out.sort();
}

test('meshes that share a material become one, in the same place', () => {
  const steel = new THREE.MeshStandardMaterial(), wood = new THREE.MeshStandardMaterial();
  const model = new THREE.Group();
  model.position.set(10, 2, -4);
  model.rotation.y = 0.7;
  const sub = new THREE.Group();
  sub.position.set(1, 0, 3);
  sub.rotation.z = 0.4;
  sub.scale.setScalar(0.85);
  model.add(sub);
  for (let i = 0; i < 5; i++) sub.add(box(steel, i, 0, 0));
  model.add(box(steel, 0, 4, 0), box(wood, 2, 2, 2), box(wood, -2, 2, 2));
  const before = worldPositions(model);
  const result = mergeStaticMeshes(model, []);
  assert.deepEqual(result, { before: 8, after: 2 });
  assert.equal(meshes(model).length, 2, 'one mesh per material');
  assert.equal(sub.parent, null, 'the emptied group is gone');
  assert.deepEqual(worldPositions(model), before, 'every vertex where it was');
  for (const mesh of meshes(model)) assert.equal(mesh.castShadow && mesh.receiveShadow, true, 'shadows as before');
});

test('kept parts, transparent and lone meshes stay as they are', () => {
  const steel = new THREE.MeshStandardMaterial(), glass = new THREE.MeshStandardMaterial({ transparent: true });
  const model = new THREE.Group(), prop = new THREE.Group();
  const blade = box(steel, 0, 0, -3), shadowless = box(steel, 5, 0, 0);
  prop.add(blade, box(steel, 0, 1, -3));
  shadowless.castShadow = false;
  model.add(prop, box(steel, 1, 0, 0), box(steel, 2, 0, 0), box(glass, 3, 0, 0), box(glass, 4, 0, 0), shadowless);
  const result = mergeStaticMeshes(model, [prop]);
  assert.deepEqual(result, { before: 2, after: 1 });
  assert.equal(blade.parent, prop, 'the kept group is untouched');
  assert.equal(prop.children.length, 2);
  assert.equal(meshes(model).filter(m => m.material === glass).length, 2, 'transparent meshes are sorted one by one');
  assert.equal(shadowless.parent, model, 'a mesh with other shadow settings is not merged with the rest');
});

test('normals turn with their part', () => {
  const steel = new THREE.MeshStandardMaterial();
  const model = new THREE.Group();
  const a = box(steel, 0, 0, 0), b = box(steel, 3, 0, 0);
  b.rotation.y = Math.PI / 2;
  model.add(a, b);
  mergeStaticMeshes(model, []);
  const n = meshes(model)[0].geometry.attributes.normal;
  // the first face of a BoxGeometry points along +x; turned a quarter about y it points along -z
  const firstOfB = 24; // a box has 24 vertices
  assert.ok(Math.abs(n.getZ(firstOfB) + 1) < 1e-6 && Math.abs(n.getX(firstOfB)) < 1e-6);
});
