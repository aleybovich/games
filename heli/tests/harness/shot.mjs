// Draws one frame of the world from a given spot and saves it: how the look is checked where there is no browser.
//   xvfb-run -a node tests/harness/shot.mjs out.png --lat 46.6 --lon 31.5 --alt 300 --heading 90 --pitch -8 --hour 19.4
import { createOffscreen, loadPictures } from './offscreen.mjs';

const args = process.argv.slice(2);
const out = args[0] || 'shot.png';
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

const map = createMapData(loadPictures());
initGfx(screen.canvas, { context: screen.gl });
applyQuality(args.includes('--low') ? 'low' : 'high');
initTextures();
initTerrain(map, gfx.quality);
initSky();
let extra = null;
if (args.includes('--scene')) {
  extra = await import('./scene.mjs');
  await extra.build(map, args);
}

const at = place(option('lat', 46.62), option('lon', 31.55));
const ground = map.heightAt(at.x, at.z);
const alt = option('alt', 300);
const heading = option('heading', 90) * Math.PI / 180, pitch = option('pitch', -8) * Math.PI / 180;
gfx.camera.position.set(at.x, ground + alt, at.z);
gfx.camera.rotation.set(pitch, -heading, 0, 'YXZ');
gfx.camera.fov = option('fov', 62);
gfx.camera.updateProjectionMatrix();
setHour(option('hour', 19.4));
env.cloudCover = option('clouds', env.cloudCover);
env.time = option('time', 12);
if (extra) extra.place(gfx.camera, map, env);
gfx.camera.updateMatrixWorld();
updateTerrain(); updateSky(); syncLights(); writeEnv(gfx.camera.position);
renderFrame(0.5);
screen.save(out);
console.log('saved', out, 'hdr', gfx.hdr, 'ground', ground.toFixed(1));
