// The rendering tests of sim.env, shared by tests/e2e/render-env-fast.test.js and
// render-env-high.test.js (two files so that the two graphics settings run side by side:
// High graphics is slow in software GL).
//
// The renderer follows sim.env: sky and light, fog, cloud cover and the sea surface each change
// the picture, without console or shader errors. Also: the shared uniform block reaches every
// material, and the environment map is rebuilt sparingly.
import test, { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from './game.mjs';
import { LOOK_PRESETS, prepareLook, placeView, applyPreset, samplePicture } from './look-presets.mjs';

const VIEW = { x: 0, z: 0, headingDeg: 300, y: 120, speed: 45 }; // sky, water and the western shore in one picture
const CLOUD_CLOCK_S = 100;
// Mean differences between two sampled pictures, 0..255. Two renders of one environment differ by about 0.02.
const SAME_PICTURE_MAX = 0.5;
const CHANGED_PICTURE_MIN = 2.5; // a change of the environment must move the picture at least this far
const SUBTLE_CHANGE_MIN = 0.6; // for changes that touch a small part of this view
// Wind against the default sea: part of this view's water lies in the far shore's hill shadow, where the water has no
// sun glitter and its foam is in shade (ARCHITECTURE 4.4.6), so wind moves the picture a little less there.
const WIND_CHANGE_MIN = 2.0;

/** Mean absolute difference per colour channel, 0..255. */
function pictureDifference(a, b) {
  let sum = 0;
  for (let i = 0; i < a.rgb.length; i++) sum += Math.abs(a.rgb[i] - b.rgb[i]);
  return sum / a.rgb.length;
}

function meanBrightness(picture) {
  return picture.rgb.reduce((sum, v) => sum + v, 0) / picture.rgb.length;
}

/** @param {'low'|'high'} quality the graphics setting ('low' is Fast) */
export function renderingSuite(quality) {
  describe(`sim.env drives the picture, ${quality} graphics`, () => {
    let game;
    let baseline;

    /** Renders the scene under a preset (a partial sim.env) and returns the sampled picture. */
    async function picture(preset) {
      await game.evaluate(applyPreset, preset);
      await game.evaluate(() => window.SeaplaneSim.debug.renderFrames(1));
      return game.evaluate(samplePicture, CLOUD_CLOCK_S);
    }

    async function assertChangesPicture(preset, label, atLeast = CHANGED_PICTURE_MIN) {
      const changed = await picture(preset);
      const difference = pictureDifference(baseline, changed);
      assert.ok(difference > atLeast, `${label} changes the picture (difference ${difference.toFixed(2)})`);
      return changed;
    }

    before(async () => {
      game = await launchGame({ storage: { 'ff.q': JSON.stringify(quality) } });
      await game.startTask('free', { seed: 1 });
      await game.evaluate(prepareLook);
      await game.evaluate(placeView, VIEW);
      baseline = await picture({});
    });
    after(() => game && game.close());

    test('the default environment renders a daylight picture, the same every time', async () => {
      const again = await picture({});
      assert.ok(meanBrightness(baseline) > 60, `not a dark screen (${meanBrightness(baseline).toFixed(0)})`);
      assert.ok(pictureDifference(baseline, again) < SAME_PICTURE_MAX, 'two renders of the default agree');
      game.assertNoErrors();
    });

    test('moving the sun changes the picture', async () => {
      await assertChangesPicture({ sky: { sunDir: { x: 0.7, y: 0.2, z: 0.3 } } }, 'sun direction');
      game.assertNoErrors();
    });

    test('sun, sky and light colours change the picture; dusk and twilight are darker but not black', async () => {
      const golden = await assertChangesPicture(LOOK_PRESETS.golden, 'golden hour');
      const dusk = await assertChangesPicture(LOOK_PRESETS.dusk, 'dusk');
      const twilight = await assertChangesPicture(LOOK_PRESETS.twilight, 'twilight');
      const levels = [baseline, golden, dusk, twilight].map(meanBrightness);
      assert.ok(levels[2] < levels[0] && levels[3] < levels[2], `brightness falls toward night: ${levels.map(v => v.toFixed(0))}`);
      assert.ok(levels[3] > 12, `twilight is not a black screen (${levels[3].toFixed(0)})`);
      assert.ok(Math.max(...twilight.rgb) < 250, 'nothing is blown out at twilight');
      game.assertNoErrors();
    });

    test('fog density changes the picture', async () => {
      await assertChangesPicture(LOOK_PRESETS.fogbank, 'a fog bank');
      game.assertNoErrors();
    });

    test('cloud cover changes the picture', async () => {
      const clear = await assertChangesPicture({ sky: { cloudCover: 0 } }, 'a clear sky', SUBTLE_CHANGE_MIN);
      const overcast = await assertChangesPicture(LOOK_PRESETS.overcast, 'an overcast sky');
      assert.ok(pictureDifference(clear, overcast) > CHANGED_PICTURE_MIN);
      game.assertNoErrors();
    });

    test('chop, whitecaps and wind direction change the water', async () => {
      const glassy = await assertChangesPicture(LOOK_PRESETS.glassy, 'glassy water');
      const windy = await assertChangesPicture(LOOK_PRESETS.windy, 'wind on the water', WIND_CHANGE_MIN);
      assert.ok(pictureDifference(glassy, windy) > CHANGED_PICTURE_MIN);
      const fromTheEast = await picture({ sea: { ...LOOK_PRESETS.windy.sea, windDirX: -1, windDirZ: 0 } });
      const turned = pictureDifference(windy, fromTheEast);
      assert.ok(turned > SUBTLE_CHANGE_MIN, `turning the wind moves the lee and the foam lanes (difference ${turned.toFixed(2)})`);
      game.assertNoErrors();
    });

    test('a material created later, with its own shader hook, reads the same uniform block', async () => {
      const shared = await game.evaluate(async () => {
        /* global THREE, renderer, ENV_BLOCK, st */
        const sim = window.SeaplaneSim;
        const material = new THREE.MeshStandardMaterial({ color: 0xff0000 });
        let hookRan = false;
        material.onBeforeCompile = () => {
          hookRan = true;
        };
        const plain = new THREE.MeshLambertMaterial({ color: 0x00ff00 });
        const a = sim.world.add(new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), material));
        const b = sim.world.add(new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), plain));
        a.position.copy(st.pos).add(new THREE.Vector3(0, 6, 0));
        b.position.copy(st.pos).add(new THREE.Vector3(0, 12, 0));
        await sim.debug.renderFrames(1);
        const blockOf = m => renderer.properties.get(m).uniforms.uEnv.value;
        const result = { hookRan, standard: blockOf(material) === ENV_BLOCK, lambert: blockOf(plain) === ENV_BLOCK };
        sim.world.scene.remove(a);
        sim.world.scene.remove(b);
        return result;
      });
      assert.deepEqual(shared, { hookRan: true, standard: true, lambert: true });
      game.assertNoErrors();
    });

    test('the environment map is rebuilt only for a real change of sky and not before its interval is over', async () => {
      const counts = await game.evaluate(async () => {
        /* global ENV_MAP */
        const sim = window.SeaplaneSim;
        const sky = sim.env.sky;
        const rebuilds = [];
        const frames = async () => {
          await sim.debug.renderFrames(1); // a drawn frame decides whether to bake (updateEnvMap)
          rebuilds.push(ENV_MAP.rebuilds);
        };
        ENV_MAP.minIntervalS = 0;
        await frames(); // 0: settled
        await frames(); // 1: nothing changed
        sky.sunDir.y += 0.002;
        await frames(); // 2: too small a change
        ENV_MAP.minIntervalS = 3600;
        sky.zenithColor.b += 0.3;
        await frames(); // 3: a real change, but the interval is not over
        ENV_MAP.minIntervalS = 0;
        await frames(); // 4: now it is baked, once
        await frames(); // 5: and not again
        sky.zenithColor.b -= 0.3;
        sky.sunDir.y -= 0.002;
        await frames(); // 6: changed back
        return rebuilds;
      });
      const [settled, idle, tiny, tooSoon, baked, bakedOnce, back] = counts;
      assert.equal(idle, settled, 'no rebuild without a change');
      assert.equal(tiny, settled, 'no rebuild for a change too small to see');
      assert.equal(tooSoon, settled, 'no rebuild before the interval is over');
      assert.equal(baked, settled + 1, 'one rebuild once it is allowed');
      assert.equal(bakedOnce, baked, 'and no more after that');
      assert.equal(back, baked + 1);
      game.assertNoErrors();
    });
  });
}
