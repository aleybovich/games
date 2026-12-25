// Plays one scripted effect with the real engine (terrain, sky, light, particles, fx) and saves pictures of it at
// chosen moments: how tracers, trails, blasts and flares are judged where there is no browser.
//   HELI_SHOT_MODULES=<dir> xvfb-run -a node tests/harness/fx-shot.mjs --effect explode-air --hour 21 --frames 30
//   --effect  explode-air | explode-ground | explode-water | big | tracers | enemy-fire | missile | rockets | flares |
//             wash | wreck | damage
//   --frames  how many frames (1/60 s) to play before the picture; or --times 0.1,0.5,2 for several pictures
//   --view    side | behind (missile, flares, tracers)     --size metres (explosions)     --water (wash)
//   --out     path and start of the file names (default /tmp/fx)     --low  the low quality chain (no bloom)
import { createOffscreen, loadPictures } from './offscreen.mjs';

const args = process.argv.slice(2);
const text = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1]; };
const number = (name, fallback) => Number(text(name, fallback));
const WIDTH = number('w', 1280), HEIGHT = number('h', 720);
const FRAME_S = 1 / 60;
const effect = text('effect', 'explode-air');
const hour = number('hour', 20.2);
const view = text('view', 'behind');
const size = number('size', 12);
const out = text('out', '/tmp/fx');
const times = args.includes('--times') ? text('times', '').split(',').map(Number) : [number('frames', 30) * FRAME_S];

const screen = createOffscreen(WIDTH, HEIGHT);
const { gfx, initGfx, applyQuality, syncLights, renderFrame } = await import('../../js/engine/gfx.js');
const { env, setHour, writeEnv, stepEnv } = await import('../../js/engine/env.js');
const { initTextures } = await import('../../js/engine/textures.js');
const { initTerrain, updateTerrain } = await import('../../js/engine/terrain.js');
const { initSky, updateSky } = await import('../../js/engine/sky.js');
const { initParticles } = await import('../../js/engine/particles.js');
const fx = await import('../../js/engine/fx.js');
const { createMapData } = await import('../../js/model/mapdata.js');
const { place } = await import('../../js/model/geo.js');

const map = createMapData(loadPictures());
initGfx(screen.canvas, { context: screen.gl });
applyQuality(args.includes('--low') ? 'low' : 'high');
if (args.includes('--bloomfloat') && gfx.bloom) {
  // an experiment for gfx.js: the bloom pass's own targets are 8-bit in r128, which bands under the night exposure
  const type = gfx.webgl2 ? screen.THREE.HalfFloatType : screen.THREE.FloatType;
  for (const target of [gfx.bloom.renderTargetBright, ...gfx.bloom.renderTargetsHorizontal, ...gfx.bloom.renderTargetsVertical]) target.texture.type = type;
}
initTextures();
initTerrain(map, gfx.quality);
initSky();
initParticles();
fx.initFx(map);
setHour(hour);
env.time = 12;

const LAND = place(number('lat', 46.72), number('lon', 31.45));
// the default spot is near the coast: walk north until there is dry land all round
while (!args.includes('--lat') && [0, 300, -300].some((d) => map.isWater(LAND.x + d, LAND.z) || map.isWater(LAND.x + 900, LAND.z + d))) LAND.z -= 500;
const SEA = place(46.36, 31.25);

/** Puts the camera at a point and turns it to look at another. */
function look(ex, ey, ez, tx, ty, tz, fov = 62) {
  gfx.camera.position.set(ex, ey, ez);
  gfx.camera.up.set(0, 1, 0);
  gfx.camera.lookAt(tx, ty, tz);
  gfx.camera.fov = fov;
  gfx.camera.updateProjectionMatrix();
}

/**
 * Each scene: start() places the camera and returns nothing; frame(t, dt) is called before every step and fires
 * the events or drives the per-frame effects.
 */
const SCENES = {
  'explode-air'() {
    const y = map.heightAt(LAND.x, LAND.z) + 140;
    look(LAND.x, y, LAND.z, LAND.x + 60, y + 2, LAND.z - 6);
    let fired = false;
    return () => {
      if (fired) return;
      fired = true;
      fx.simEvent({ type: 'explode', x: LAND.x + 60, y: y + 2, z: LAND.z - 6, size, kind: 'air' });
    };
  },
  'explode-ground'() {
    const tx = LAND.x + 80, tz = LAND.z - 10;
    const ground = map.heightAt(tx, tz);
    look(LAND.x, map.heightAt(LAND.x, LAND.z) + 16, LAND.z, tx, ground + 12, tz);
    let fired = false;
    return () => {
      if (fired) return;
      fired = true;
      fx.simEvent({ type: 'explode', x: tx, y: ground, z: tz, size, kind: 'ground' });
    };
  },
  'explode-water'() {
    const tx = SEA.x + 80, tz = SEA.z - 10;
    const level = map.heightAt(tx, tz);
    console.log('water there:', map.isWater(tx, tz));
    look(SEA.x, level + 14, SEA.z, tx, level + 14, tz);
    let fired = false;
    return () => {
      if (fired) return;
      fired = true;
      fx.simEvent({ type: 'explode', x: tx, y: level, z: tz, size, kind: 'water' });
    };
  },
  big() {
    const tx = LAND.x + 230, tz = LAND.z - 20;
    const ground = map.heightAt(tx, tz);
    look(LAND.x, map.heightAt(LAND.x, LAND.z) + 30, LAND.z, tx, ground + 45, tz);
    let fired = false;
    return () => {
      if (fired) return;
      fired = true;
      fx.simEvent({ type: 'explode', x: tx, y: ground, z: tz, size: number('size', 22), kind: 'big' });
    };
  },
  // the helicopter flies east at 60 m/s and holds the trigger on a drone 900 m ahead; the camera chases it
  tracers() {
    const y = map.heightAt(LAND.x, LAND.z) + 180;
    let next = 0;
    return (t) => {
      const hx = LAND.x + 60 * t;
      if (view === 'side') look(hx + 120, y + 10, LAND.z + 160, hx + 260, y, LAND.z);
      else look(hx - 24, y + 6.5, LAND.z + 1, hx + 300, y - 4, LAND.z);
      if (t < next) return;
      next = t + 0.1;
      const hit = Math.random() < 0.5;
      fx.simEvent({ type: 'gun', from: -1, x: hx + 6, y: y - 1.6, z: LAND.z, tx: hx + 900 + 60 * 1.1, ty: y + 30, tz: LAND.z - 40, hit });
    };
  },
  // two anti-aircraft guns on the ground fire up past the camera
  'enemy-fire'() {
    const ground = map.heightAt(LAND.x + 900, LAND.z);
    const y = map.heightAt(LAND.x, LAND.z) + 220;
    look(LAND.x, y, LAND.z, LAND.x + 900, ground + 60, LAND.z);
    let next = 0;
    return (t) => {
      if (t < next) return;
      next = t + 0.16;
      fx.simEvent({ type: 'gun', from: 7, x: LAND.x + 900, y: ground + 2, z: LAND.z - 60, tx: LAND.x - 200 + Math.random() * 60, ty: y + 40 + Math.random() * 30, tz: LAND.z + 25, hit: false });
      fx.simEvent({ type: 'gun', from: 8, x: LAND.x + 1300, y: ground + 2, z: LAND.z + 220, tx: LAND.x - 100, ty: y - 30 + Math.random() * 40, tz: LAND.z - 40 + Math.random() * 40, hit: false });
    };
  },
  missile() {
    const y = map.heightAt(LAND.x, LAND.z) + 160;
    const shot = { id: 5, kind: text('kind', 'r60'), x: LAND.x, y, z: LAND.z, vx: 0, vy: 0, vz: 0, t: 0 };
    const speed = number('speed', 700);
    let launched = false;
    if (view === 'side') look(LAND.x + number('at', 380), y + 12, LAND.z + 300, LAND.x + number('at', 380), y + 6, LAND.z, 50);
    else look(LAND.x - 22, y + 5, LAND.z + 2.5, LAND.x + 400, y + 12, LAND.z);
    return (t, dt) => {
      if (!launched) {
        launched = true;
        fx.simEvent({ type: 'launch', shot: 5, kind: shot.kind, owner: -1, x: shot.x, y: shot.y, z: shot.z });
      }
      // it leaves the rail at 60 m/s and the motor pushes it to speed; it climbs a little and curves away
      const v = Math.min(speed, 60 + 420 * t);
      shot.vx = v * 0.995; shot.vy = v * 0.04; shot.vz = -v * 0.09 * Math.min(1, t);
      shot.x += shot.vx * dt; shot.y += shot.vy * dt; shot.z += shot.vz * dt;
      shot.t = t;
      fx.trailShots([shot], dt);
    };
  },
  rockets() {
    const y = map.heightAt(LAND.x, LAND.z) + 120;
    const shots = [];
    let next = 0, id = 1;
    look(LAND.x - 22, y + 5, LAND.z + 2.5, LAND.x + 400, y - 12, LAND.z);
    return (t, dt) => {
      if (t >= next && id < 12) {
        next = t + 0.28;
        for (const side of [-3, 3]) {
          shots.push({ id: id++, kind: 's8', x: LAND.x, y: y - 1, z: LAND.z + side, vx: 520, vy: -30 + Math.random() * 8, vz: Math.random() * 8 - 4, t: 0 });
          fx.simEvent({ type: 'launch', shot: id, kind: 's8', owner: -1, x: LAND.x, y: y - 1, z: LAND.z + side });
        }
      }
      for (const shot of shots) {
        shot.vy -= 9.81 * dt;
        shot.x += shot.vx * dt; shot.y += shot.vy * dt; shot.z += shot.vz * dt;
        shot.t += dt;
      }
      fx.trailShots(shots, dt);
    };
  },
  // the helicopter flies east at 60 m/s and throws two salvos of four, left and right
  flares() {
    const y = map.heightAt(LAND.x, LAND.z) + 200;
    let salvo = 0;
    return (t) => {
      const hx = LAND.x + 60 * t;
      if (view === 'side') look(LAND.x + 60, y - 4, LAND.z + 150, LAND.x + 80, y - 12, LAND.z);
      else look(hx - 55, y + 12, LAND.z + 3, hx + 100, y - 14, LAND.z);
      if (t < salvo * 0.9 || salvo >= number('salvos', 2)) return;
      salvo++;
      for (let i = 0; i < 4; i++) {
        const side = i % 2 ? 1 : -1;
        fx.simEvent({ type: 'flare', x: hx - 3, y: y - 1, z: LAND.z + side * 1.5, vx: 60 - 8 - i * 3, vy: -6 - (i >> 1) * 7, vz: side * (22 + (i >> 1) * 9) });
      }
    };
  },
  wash() {
    const at = args.includes('--water') ? SEA : LAND;
    const surface = map.heightAt(at.x, at.z);
    const agl = number('agl', 7);
    look(at.x - 50, surface + 9, at.z + 30, at.x, surface + 5, at.z);
    return (t, dt) => fx.rotorWash(at.x, surface + agl, at.z, agl, args.includes('--water'), 1, dt);
  },
  // a drone hit at 300 m falls burning, strikes the ground and burns there
  wreck() {
    const ground = map.heightAt(LAND.x + 260, LAND.z);
    const wreck = { x: LAND.x + 60, y: ground + 190, z: LAND.z - 30, vx: 44, vy: -8, vz: 0, down: false };
    look(LAND.x, ground + 40, LAND.z + 170, LAND.x + 150, ground + 70, LAND.z, 55);
    fx.simEvent({ type: 'explode', x: wreck.x, y: wreck.y, z: wreck.z, size: 7, kind: 'air' });
    return (t, dt) => {
      if (wreck.down) { fx.burnAt(wreck.x, wreck.y, wreck.z, 5, dt); return; }
      wreck.vy -= 9.81 * dt;
      wreck.x += wreck.vx * dt; wreck.y += wreck.vy * dt;
      fx.trailWreck(wreck.x, wreck.y, wreck.z, wreck.vx, wreck.vy, wreck.vz, dt);
      const floor = map.heightAt(wreck.x, wreck.z);
      if (wreck.y > floor) return;
      wreck.y = floor;
      wreck.down = true;
      fx.simEvent({ type: 'explode', x: wreck.x, y: floor, z: wreck.z, size: 9, kind: 'ground' });
    };
  },
  damage() {
    const y = map.heightAt(LAND.x, LAND.z) + 120;
    const amount = number('amount', 0.9);
    return (t, dt) => {
      const hx = LAND.x + 50 * t;
      look(hx - 10, y + 8, LAND.z + 55, hx - 30, y + 2, LAND.z, 55);
      fx.damageSmoke(hx, y, LAND.z, 50, 0, 0, amount, dt);
    };
  },
};

if (!SCENES[effect]) throw new Error('Unknown --effect ' + effect + '. One of: ' + Object.keys(SCENES).join(' '));
const frame = SCENES[effect]();

function picture(t) {
  gfx.camera.updateMatrixWorld();
  updateTerrain();
  updateSky();
  syncLights();
  writeEnv(gfx.camera.position);
  renderFrame(t);
  const file = `${out}-${effect}-h${hour}-t${t.toFixed(2)}.png`;
  screen.save(file);
  console.log('saved', file);
}

let t = 0;
for (const until of times.slice().sort((a, b) => a - b)) {
  while (t < until - 1e-6) {
    frame(t, FRAME_S);
    fx.updateFx(FRAME_S, t);
    stepEnv(FRAME_S);
    t += FRAME_S;
  }
  frame(t, 0);       // lets a chasing camera catch up with the last step before the picture
  picture(t);
}
