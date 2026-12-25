// An offscreen stand-in for the browser, so the engine can draw real frames in Node and save them as pictures.
// Needs the npm packages `gl` (headless WebGL 1), `pngjs` and `three@0.128.0` installed in the folder named by
// HELI_SHOT_MODULES, and a display (on a server: xvfb-run -a node ...). Development only; nothing here ships.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const modules = process.env.HELI_SHOT_MODULES;
if (!modules) throw new Error('Set HELI_SHOT_MODULES to a folder with node_modules/gl, pngjs and three@0.128.0');
const require = createRequire(path.join(modules, 'noop.js'));
const createGl = require('gl');
const { PNG } = require('pngjs');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const PASSES = ['shaders/CopyShader.js', 'shaders/LuminosityHighPassShader.js', 'shaders/FXAAShader.js', 'postprocessing/EffectComposer.js',
  'postprocessing/RenderPass.js', 'postprocessing/ShaderPass.js', 'postprocessing/UnrealBloomPass.js'];

/** Sets up the globals the engine expects and returns { gl, canvas, THREE, save(file) }. */
export function createOffscreen(width, height) {
  // `gl` 10 can also be the WebGL 2 that browsers run: HELI_WEBGL2=1 asks for it
  const wantsTwo = process.env.HELI_WEBGL2 === '1';
  const gl = createGl(width, height, { preserveDrawingBuffer: true, stencil: true, antialias: false }, { contextType: wantsTwo ? 'webgl2' : 'webgl' });
  if (wantsTwo) globalThis.WebGL2RenderingContext = createGl.WebGL2RenderingContext;
  if (!gl) throw new Error('No WebGL context: is a display available? Try xvfb-run -a');
  const listeners = () => {};
  const canvas = { width, height, style: {}, addEventListener: listeners, removeEventListener: listeners, getContext: () => gl, clientWidth: width, clientHeight: height };
  try { gl.canvas = canvas; } catch (error) { Object.defineProperty(gl, 'canvas', { configurable: true, writable: true, value: canvas }); }
  const THREE = require('three');
  Object.assign(globalThis, {
    THREE, window: globalThis, self: globalThis, innerWidth: width, innerHeight: height, devicePixelRatio: 1,
    addEventListener: listeners, removeEventListener: listeners, requestAnimationFrame: () => 0,
  });
  const examples = path.join(path.dirname(require.resolve('three/package.json')), 'examples', 'js');
  for (const file of PASSES) vm.runInThisContext(readFileSync(path.join(examples, file), 'utf8'), { filename: file });
  function save(file) {
    const pixels = new Uint8Array(width * height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const png = new PNG({ width, height });
    for (let y = 0; y < height; y++) {
      const from = (height - 1 - y) * width * 4;
      png.data.set(pixels.subarray(from, from + width * 4), y * width * 4);
    }
    for (let i = 3; i < png.data.length; i += 4) png.data[i] = 255;
    writeFileSync(file, PNG.sync.write(png));
  }
  return { gl, canvas, THREE, save };
}

/** The four map pictures as RGBA byte arrays, read from data/ with pngjs (the browser uses a canvas instead). */
export function loadPictures() {
  const out = {};
  for (const name of ['height', 'cover1', 'cover2', 'aux']) {
    out[name] = new Uint8Array(PNG.sync.read(readFileSync(path.join(root, 'data', name + '.png'))).data);
  }
  return out;
}
export { root };
