// An offscreen stand-in for the browser, so the engine can draw real frames in Node and save them as pictures.
// Needs the npm packages `gl` (headless WebGL; version 10 or later, the first with the WebGL 2 that three.js needs)
// and `pngjs` installed in the folder named by HELI_SHOT_MODULES, and a display (on a server: xvfb-run -a node ...).
// three.js itself is the local copy of three-cache.mjs. Development only; nothing here ships.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { useThreeInNode } from './three-cache.mjs';

const modules = process.env.HELI_SHOT_MODULES;
if (!modules) throw new Error('Set HELI_SHOT_MODULES to a folder with node_modules/gl (10 or later) and pngjs');
const require = createRequire(path.join(modules, 'noop.js'));
const createGl = require('gl');
const { PNG } = require('pngjs');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

useThreeInNode();
const { THREE } = await import(pathToFileURL(path.join(root, 'js', 'engine', 'three.js')).href);

/** Sets up the globals the engine expects and returns { gl, canvas, THREE, save(file) }. */
export function createOffscreen(width, height) {
  const gl = createGl(width, height, { preserveDrawingBuffer: true, antialias: false }, { contextType: 'webgl2' });
  if (!gl) throw new Error('No WebGL context: is a display available? Try xvfb-run -a');
  if (!createGl.WebGL2RenderingContext || !(gl instanceof createGl.WebGL2RenderingContext)) throw new Error('This `gl` package has no WebGL 2: install gl 10 or later');
  globalThis.WebGL2RenderingContext = createGl.WebGL2RenderingContext;
  const listeners = () => {};
  const canvas = { width, height, style: {}, addEventListener: listeners, removeEventListener: listeners, getContext: () => gl, clientWidth: width, clientHeight: height };
  try { gl.canvas = canvas; } catch (error) { Object.defineProperty(gl, 'canvas', { configurable: true, writable: true, value: canvas }); }
  Object.assign(globalThis, {
    window: globalThis, self: globalThis, innerWidth: width, innerHeight: height, devicePixelRatio: 1,
    addEventListener: listeners, removeEventListener: listeners, requestAnimationFrame: () => 0,
  });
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
