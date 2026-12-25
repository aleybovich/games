// Draws the game's models under the game's own sky and light, so their look can be checked without a browser.
//   One picture:   xvfb-run -a node tests/harness/models-shot.mjs out.png --kind mi24 --az 150 --el 12 --dist 30 --hour 18.5
//   Contact sheet: xvfb-run -a node tests/harness/models-shot.mjs sheet.png --sheet [--kinds tor,pantsir,...] [--hour 15]
//                  (four kinds a sheet: sheet-1.png, sheet-2.png, ...; front three-quarter, side, rear three-quarter;
//                  --angles 35:14,180:60 picks other views as az:el pairs, --cols and --rows lay the tiles out)
//   Numbers:       ... --stats   prints triangles and draw calls for every kind
// Angles: --az is where the camera stands, clockwise from the nose (0 in front, 90 starboard, 180 behind);
// --el is its height angle. Options: --dist m, --fov deg, --hour, --heading deg (which way the model points),
// --alt m (model above the ground; aircraft fly at 60 m unless told), --rotor 0..1, --prop 0..1, --tyaw deg,
// --tpitch deg, --time s, --kills n, --wreck, --terrain (the real map instead of the flat field), --low, --w, --h.
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { createOffscreen, loadPictures } from './offscreen.mjs';

const args = process.argv.slice(2);
const out = args[0] && !args[0].startsWith('--') ? args[0] : 'model.png';
const has = name => args.includes('--' + name);
const text = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1]; };
const number = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : Number(args[i + 1]); };
const sheet = has('sheet');
const WIDTH = number('w', sheet ? 512 : 1280), HEIGHT = number('h', sheet ? 320 : 720);
const screen = createOffscreen(WIDTH, HEIGHT);
const { THREE } = screen;

const { gfx, initGfx, applyQuality, syncLights, renderFrame } = await import('../../js/engine/gfx.js');
const { env, setHour, writeEnv } = await import('../../js/engine/env.js');
const { initTextures } = await import('../../js/engine/textures.js');
const { initSky, updateSky } = await import('../../js/engine/sky.js');
const { AIR } = await import('../../js/model/config.js');
const models = await import('../../js/engine/models.js');

initGfx(screen.canvas, { context: screen.gl });
applyQuality(has('low') ? 'low' : 'high');
initTextures();
initSky();

let groundY = 0, updateGround = () => {};
const origin = new THREE.Vector3();
if (has('terrain')) {
  const { createMapData } = await import('../../js/model/mapdata.js');
  const { place } = await import('../../js/model/geo.js');
  const terrain = await import('../../js/engine/terrain.js');
  const map = createMapData(loadPictures());
  terrain.initTerrain(map, gfx.quality);
  const at = place(number('lat', 46.62), number('lon', 31.9));
  origin.set(at.x, 0, at.z);
  groundY = map.heightAt(at.x, at.z);
  updateGround = terrain.updateTerrain;
} else {
  // a flat field of a middling grass colour: neutral enough to judge paint against
  const field = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.16, 0.2, 0.1), roughness: 1 }));
  gfx.scene.add(field);
}

const started = Date.now();
models.buildModels();
const buildMs = Date.now() - started;

const FLYING = new Set(['mi24', ...Object.keys(AIR), 'r60', 's8', 'shturm', 'samRadar', 'samIr', 'r60ru']);
const holder = new THREE.Group();
gfx.scene.add(holder);

function stage(kind, view) {
  while (holder.children.length) holder.remove(holder.children[0]);
  let model = models.makeModel(kind);
  const flying = FLYING.has(kind) && !view.landed;
  const pose = { rotor: view.rotor == null ? (flying ? 1 : 0) : view.rotor, prop: view.prop == null ? (flying ? 1 : 0.4) : view.prop, turretYaw: view.tyaw || 0, turretPitch: view.tpitch || 0, time: view.time || 0 };
  if (view.kills != null) models.setKillMarks(model, view.kills);
  // two steps, so that a turning rotor is caught part way round and not at its starting angle
  models.animateModel(model, 0.011, pose);
  models.animateModel(model, 0.011, pose);
  if (view.wreck) model = models.wreckOf(model);
  const info = models.modelInfo(kind);
  const alt = view.alt != null ? view.alt : flying ? 60 : kind === 'mi24' ? 2.1 : 0;
  model.position.set(origin.x, groundY + alt, origin.z);
  model.rotation.set(0, -(view.heading || 0), 0, 'YXZ');
  holder.add(model);
  const size = Math.max(info.lengthM, info.spanM, info.heightM * 1.4);
  const dist = view.dist || size * 2.3 + 1;
  const az = (view.az + (view.heading || 0) * 180 / Math.PI) * Math.PI / 180, el = view.el * Math.PI / 180;
  const centre = new THREE.Vector3(origin.x, groundY + alt + (flying || kind === 'mi24' ? 0.4 : info.heightM * 0.45), origin.z);
  gfx.camera.position.set(centre.x + Math.sin(az) * Math.cos(el) * dist, centre.y + Math.sin(el) * dist, centre.z - Math.cos(az) * Math.cos(el) * dist);
  gfx.camera.lookAt(centre);
  gfx.camera.fov = view.fov || 30;
  gfx.camera.near = 0.3;
  gfx.camera.updateProjectionMatrix();
  gfx.camera.updateMatrixWorld();
  return model;
}

function draw(kind, view) {
  const model = stage(kind, view);
  setHour(view.hour);
  env.time = 12;
  updateGround();
  updateSky();
  syncLights();
  writeEnv(gfx.camera.position);
  gfx.renderer.info.reset();
  renderFrame(0.5);
  return model;
}

function grab() {
  const { gl } = screen;
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return pixels;
}

function countOf(model) {
  let triangles = 0, draws = 0;
  model.traverse(node => {
    if (!node.isMesh) return;
    draws++;
    const geometry = node.geometry;
    const all = geometry.index ? geometry.index.count : geometry.attributes.position.count;
    triangles += Math.min(all, geometry.drawRange.count === Infinity ? all : geometry.drawRange.count) / 3;
  });
  return { triangles: Math.round(triangles), draws };
}

const base = {
  az: number('az', 150), el: number('el', 12), dist: number('dist', 0), hour: number('hour', 15), fov: number('fov', 0),
  heading: number('heading', 0) * Math.PI / 180, alt: has('alt') ? number('alt', 0) : null, landed: has('landed'),
  rotor: has('rotor') ? number('rotor', 1) : null, prop: has('prop') ? number('prop', 1) : null,
  tyaw: number('tyaw', 0) * Math.PI / 180, tpitch: number('tpitch', 0) * Math.PI / 180, time: number('time', 0),
  kills: has('kills') ? number('kills', 12) : null, wreck: has('wreck'),
};

if (has('stats')) {
  console.log('built', models.MODEL_KINDS.length, 'kinds in', buildMs, 'ms');
  for (const kind of models.MODEL_KINDS) {
    const { triangles, draws } = countOf(models.makeModel(kind));
    const info = models.modelInfo(kind);
    console.log(kind.padEnd(12), String(triangles).padStart(6), 'tris', String(draws).padStart(3), 'draws ', info.lengthM.toFixed(2), 'x', info.spanM.toFixed(2), 'x', info.heightM.toFixed(2), 'm');
  }
} else if (sheet) {
  const require = createRequire(path.join(process.env.HELI_SHOT_MODULES, 'noop.js'));
  const { createCanvas, createImageData } = require('canvas');
  const kinds = text('kinds', '') ? text('kinds', '').split(',') : models.MODEL_KINDS;
  // --angles 35:14,90:4,150:16 (az:el pairs) replaces the three standard views; --cols sets how many tiles a row
  const VIEWS = text('angles', '') ? text('angles', '').split(',').map(pair => ({ az: Number(pair.split(':')[0]), el: Number(pair.split(':')[1]), label: pair }))
    : [{ az: 35, el: 14, label: 'front 3/4' }, { az: 90, el: 4, label: 'side' }, { az: 150, el: 16, label: 'rear 3/4' }];
  const COLS = number('cols', VIEWS.length), PER_SHEET = COLS * number('rows', 4);
  const tiles = [];
  for (const kind of kinds) for (const view of VIEWS) tiles.push({ kind, view });
  for (let first = 0, page = 1; first < tiles.length; first += PER_SHEET, page++) {
    const batch = tiles.slice(first, first + PER_SHEET);
    const canvas = createCanvas(WIDTH * COLS, HEIGHT * Math.ceil(batch.length / COLS));
    const ctx = canvas.getContext('2d');
    batch.forEach(({ kind, view }, index) => {
      const column = index % COLS, row = Math.floor(index / COLS);
      draw(kind, { ...base, ...view });
      const pixels = grab();
      const image = createImageData(WIDTH, HEIGHT);
      for (let y = 0; y < HEIGHT; y++) image.data.set(pixels.subarray((HEIGHT - 1 - y) * WIDTH * 4, (HEIGHT - y) * WIDTH * 4), y * WIDTH * 4);
      for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
      ctx.putImageData(image, column * WIDTH, row * HEIGHT);
      ctx.font = '15px sans-serif';
      ctx.fillStyle = '#000';
      ctx.fillText(kind + '  ' + view.label, column * WIDTH + 9, row * HEIGHT + 21);
      ctx.fillStyle = '#fff';
      ctx.fillText(kind + '  ' + view.label, column * WIDTH + 8, row * HEIGHT + 20);
    });
    const file = tiles.length > PER_SHEET ? out.replace(/\.png$/, '-' + page + '.png') : out;
    writeFileSync(file, canvas.toBuffer('image/png'));
    console.log('saved', file, [...new Set(batch.map(tile => tile.kind))].join(' '));
  }
} else {
  const kind = text('kind', 'mi24');
  const model = draw(kind, base);
  screen.save(out);
  const { triangles, draws } = countOf(model);
  console.log('saved', out, kind, triangles, 'triangles', draws, 'meshes;', gfx.renderer.info.render.calls, 'draw calls in the frame; built all in', buildMs, 'ms');
}
