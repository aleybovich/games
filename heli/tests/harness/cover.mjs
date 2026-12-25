// Draws the cover picture for the games page with the game's own engine: the Mi-24 over the estuary at sundown, its
// gun on a drone that is coming apart.
//   xvfb-run -a node tests/harness/cover.mjs out.png
import { openGame } from './page.mjs';

const page = await openGame({ width: 1280, height: 720 });
const { game, gfx, settle } = page;
const { THREE } = await import('../../js/engine/three.js');
const { renderFrame, syncLights } = await import('../../js/engine/gfx.js');
const { env, setHour, writeEnv } = await import('../../js/engine/env.js');
const { updateTerrain } = await import('../../js/engine/terrain.js');
const { updateSky } = await import('../../js/engine/sky.js');
const { updateFx, simEvent, clearFx } = await import('../../js/engine/fx.js');
const { updateViews } = await import('../../js/game/views.js');
const { newHeli, newEntity } = await import('../../js/model/state.js');
const { place } = await import('../../js/model/geo.js');

const at = place(46.76, 31.925);
const pose = { heli: newHeli(), ents: [], shots: [], flares: [] };
const heli = Object.assign(pose.heli, { x: at.x, y: 62, z: at.z, yaw: -1.25, pitch: -0.12, roll: 0.24, speed: 75, rotor: 1, landed: false, agl: 60, turretYaw: 0.16, turretPitch: 0.03 });
const ahead = (m, right, up) => ({ x: heli.x + Math.sin(heli.yaw) * m + Math.cos(heli.yaw) * right, y: heli.y + up, z: heli.z - Math.cos(heli.yaw) * m + Math.sin(heli.yaw) * right });
const drones = [ahead(62, 14, 9), ahead(150, 52, 21), ahead(105, 40, 6)];
drones.forEach((p, i) => pose.ents.push(Object.assign(newEntity(i + 1, 'geran2', 'air', 'ru'), p, { yaw: heli.yaw + 0.5, roll: 0.2 - i * 0.2, speed: 50 })));
setHour(19.72);
env.cloudCover = 0.46;
clearFx();
const camera = gfx.camera;
const eye = ahead(-20.5, -10.5, 1.2);
camera.position.set(eye.x, eye.y, eye.z);
const look = ahead(60, 14, 9);
camera.up.set(0, 1, 0);
camera.lookAt(new THREE.Vector3(look.x, look.y, look.z));
camera.fov = 46;
camera.updateProjectionMatrix();
camera.updateMatrixWorld();
settle();
camera.position.set(eye.x, eye.y, eye.z);
const muzzle = ahead(8.5, 0, -1.6);
const blast = drones[1];
simEvent({ type: 'explode', x: blast.x, y: blast.y, z: blast.z, size: 13, kind: 'air' });
for (let i = 0; i < 26; i++) {
  if (i % 3 === 0) simEvent({ type: 'gun', from: -1, x: muzzle.x, y: muzzle.y, z: muzzle.z, tx: drones[0].x, ty: drones[0].y, tz: drones[0].z, hit: i > 18 });
  updateViews(pose, 1 / 60, i / 60);
  updateFx(1 / 60, i / 60);
}
env.heliPos.set(heli.x, heli.y, heli.z);
updateTerrain(); updateSky(); syncLights(); writeEnv(camera.position);
renderFrame(0.5);
page.screen.save(process.argv[2] || 'cover.png');
console.log('saved', game.mode);
process.exit(0);
