// The game's model helpers (js/core/scene-kit.js) in the test process, on the packed Babylon.js the page loads and
// Babylon's own engine without a GPU (its npm package, tools/build-babylon.mjs).
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import { ensureBabylonPackage, VENDOR_FILE } from '../../../tools/build-babylon.mjs';
import { loadClassicScripts } from './load-classic.js';

/** Loads the kit and the given files after it; -> (expression) => its value among the scripts' globals. */
export async function loadSceneKit(...files) {
  const { NullEngine } = await import(pathToFileURL(path.join(ensureBabylonPackage(), 'Engines', 'nullEngine.js')).href);
  if (!globalThis.window) globalThis.window = globalThis;
  vm.runInThisContext(`${fs.readFileSync(VENDOR_FILE, 'utf8')}\nglobalThis.BABYLON = BABYLON;`, { filename: VENDOR_FILE });
  const engine = new NullEngine();
  const scene = new globalThis.BABYLON.Scene(engine);
  scene.useRightHandedSystem = true;
  Object.assign(globalThis, { engine, scene, setWorldEffects() {} }); // js/core/renderer.js and world-effects.js have them on the page
  loadClassicScripts('js/core/vec.js', 'js/core/scene-kit.js', ...files);
  return expression => vm.runInThisContext(expression);
}
