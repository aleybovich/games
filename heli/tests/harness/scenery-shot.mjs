// Draws one frame of the world with the scenery standing on it and saves it: the real engine (terrain, sky, light)
// plus trees, towns, bases and landmarks. The same options as shot.mjs, and:
//   --low            the low quality setting
//   --no-sites       leave out the bases and landmarks
//   --stats          print what stands and what the frame drew
//   xvfb-run -a node tests/harness/scenery-shot.mjs out.png --lat 46.80 --lon 31.60 --alt 40 --heading 300 --pitch -4 --hour 19.4
import fs from 'node:fs';
import { createOffscreen, loadPictures } from './offscreen.mjs';

const args = process.argv.slice(2);
const out = args[0] || 'scenery.png';
const option = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : Number(args[i + 1]); };
const WIDTH = option('w', 1280), HEIGHT = option('h', 720);
const screen = createOffscreen(WIDTH, HEIGHT);

const { gfx, initGfx, applyQuality, syncLights, renderFrame } = await import('../../js/engine/gfx.js');
const { env, setHour, writeEnv } = await import('../../js/engine/env.js');
const { initTextures } = await import('../../js/engine/textures.js');
const { initTerrain, updateTerrain } = await import('../../js/engine/terrain.js');
const { initSky, updateSky } = await import('../../js/engine/sky.js');
const { createMapData } = await import('../../js/model/mapdata.js');
const { place } = await import('../../js/model/geo.js');
const { BASES, ASSETS, TOWNS } = await import('../../js/model/places.js');
const { createStreets } = await import('../../js/model/streets.js');
const { initScenery, updateScenery, setBases, setAssets, sceneryStats } = await import('../../js/engine/scenery.js');

const lines = JSON.parse(fs.readFileSync(new URL('../../data/lines.json', import.meta.url), 'utf8'));
const map = createMapData(loadPictures(), lines);
const streets = createStreets(lines, TOWNS);
initGfx(screen.canvas, { context: screen.gl });
applyQuality(args.includes('--low') ? 'low' : 'high');
initTextures();
initTerrain(map, gfx.quality, streets);
initSky();
initScenery(map, gfx.quality, streets);
if (!args.includes('--no-sites')) {
  setBases(BASES.map(base => ({ ...base, y: map.heightAt(base.x, base.z) })));
  setAssets(ASSETS);
}

const at = place(option('lat', 46.80), option('lon', 31.60));
const ground = map.heightAt(at.x, at.z);
const alt = option('alt', 300);
const heading = option('heading', 90) * Math.PI / 180, pitch = option('pitch', -8) * Math.PI / 180;
gfx.camera.position.set(at.x + option('east', 0), ground + alt, at.z - option('north', 0));
gfx.camera.rotation.set(pitch, -heading, 0, 'YXZ');
gfx.camera.fov = option('fov', 62);
gfx.camera.updateProjectionMatrix();
setHour(option('hour', 19.4));
env.cloudCover = option('clouds', env.cloudCover);
env.time = option('time', 12);
gfx.camera.updateMatrixWorld();

// fill every tile in range: the game does this over a second or so of frames
const eye = gfx.camera.position;
let frames = 0, slowest = 0;
const started = performance.now();
for (;;) {
  const t0 = performance.now();
  const left = updateScenery(eye.x, eye.y, eye.z);
  slowest = Math.max(slowest, performance.now() - t0);
  frames++;
  if (left === 0) break;
}
const fillMs = performance.now() - started;

updateTerrain(); updateSky(); syncLights(); writeEnv(eye);
gfx.renderer.info.autoReset = false;      // count the whole frame, not only its last pass
gfx.renderer.info.reset();
renderFrame(0.5);
screen.save(out);
console.log('saved', out, 'ground', ground.toFixed(1));
if (args.includes('--stats')) {
  const s = sceneryStats();
  const info = gfx.renderer.info.render;
  console.log(JSON.stringify({
    quality: gfx.quality, trees: s.trees, buildings: s.buildings, sceneryMeshes: s.drawCalls, sceneryTriangles: s.triangles,
    tiles: s.tiles, pooledMeshes: s.pooledMeshes, fillFrames: frames, fillMs: Math.round(fillMs), slowestFrameMs: +slowest.toFixed(2),
    frameCalls: info.calls, frameTriangles: info.triangles,
  }));
}
