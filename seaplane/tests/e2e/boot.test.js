// The game boots from the split files with nothing on the console, and exposes the API.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { THREE_VERSION } from '../harness/three-cache.mjs';

let game;
before(async () => {
  game = await launchGame();
});
after(() => game && game.close());

test('the menu comes up and nothing was logged as an error', async () => {
  const state = await game.evaluate(() => ({
    mode: window.SeaplaneSim.mode(),
    menuShown: !document.getElementById('menu').hidden,
    hudHidden: document.getElementById('hud').hidden,
    three: window.THREE.REVISION,
  }));
  assert.deepEqual(state, { mode: 'menu', menuShown: true, hudHidden: true, three: THREE_VERSION.split('.')[1] });
  game.assertNoErrors();
});

test('window.SeaplaneSim exposes the documented API', async () => {
  const shape = await game.evaluate(() => {
    const sim = window.SeaplaneSim;
    const kinds = {};
    for (const key of Object.keys(sim)) kinds[key] = typeof sim[key];
    return {
      kinds,
      ui: Object.keys(sim.ui).sort(),
      debug: Object.keys(sim.debug).sort(),
      world: Object.keys(sim.world).sort(),
      env: Object.keys(sim.env).sort(),
      hudSlots: sim.ui.hudSlots,
    };
  });
  for (const fn of ['on', 'off', 'emit', 'provide', 'service', 'registerTask', 'startTask', 'mode', 'activeTaskId']) {
    assert.equal(shape.kinds[fn], 'function', `sim.${fn}`);
  }
  for (const obj of ['store', 'env', 'aircraft', 'ui', 'map', 'world', 'plane', 'tasks', 'debug', 'features', 'turbo']) {
    assert.equal(shape.kinds[obj], 'object', `sim.${obj}`);
  }
  assert.deepEqual(shape.env, ['fog', 'sea', 'shelterRule', 'sky', 'wind']);
  assert.deepEqual(shape.ui, [
    'action', 'activeMenuTab', 'addHudWidget', 'addMenuSection', 'addSavedDataButton', 'addSetting', 'closeMenu', 'flash',
    'getSetting', 'hudSlots', 'mainMenuStart', 'menuStart', 'motorSound', 'openDialog', 'openMenu', 'pressAction', 'resultNote',
    'selectMenuTab', 'setTextSize', 'tapToClose', 'textPx', 'textSize', 'textSizeStoreKey', 'toast',
  ]);
  assert.deepEqual(shape.hudSlots, ['left', 'top-center', 'bottom-left', 'throttle', 'card', 'bottom']);
  for (const fn of ['advance', 'reset', 'snapshot', 'setPilot', 'setControls', 'setThrottle', 'setFlaps',
    'setTaskSeed', 'setRealtime', 'setRendering', 'renderFrames', 'frame']) {
    assert.ok(shape.debug.includes(fn), `sim.debug.${fn}`);
  }
  for (const member of ['heightAt', 'waveAt', 'findWater', 'findShoreWater', 'findLand', 'addBuoy', 'addDock',
    'addRing', 'addFire', 'addGate', 'track', 'add', 'prepObj', 'scene', 'cabins', 'cabinInChunk', 'chunkSize', 'home',
    'boatFoam', 'boatSpray']) {
    assert.ok(shape.world.includes(member), `sim.world.${member}`);
  }
});

test('the Lessons list: the landing school and the ridge run; the work game and the test flight are not cards', async () => {
  const listed = await game.evaluate(() => ({
    api: window.SeaplaneSim.tasks.map(task => task.id),
    hidden: window.SeaplaneSim.tasks.filter(task => task.hidden).map(task => task.id),
    cards: [...document.querySelectorAll('#missions .mis .h span')].map(el => el.textContent),
  }));
  assert.deepEqual(listed.api, ['free', 'school', 'school-fly', 'rings', 'career']);
  assert.deepEqual(listed.hidden, ['free', 'career'], 'the test flight and the work game');
  assert.deepEqual(listed.cards, ['Landing school: watch', 'Landing school: fly it', 'Ridge run']);
});

test('every feature stub was loaded and installed', async () => {
  const features = await game.evaluate(() => window.SeaplaneSim.features);
  assert.equal(features.ready, true);
  assert.deepEqual(features.loaded, ['wind', 'atmosphere', 'aircraft', 'flightlog', 'landmarks', 'career', 'missions', 'wildlife', 'traffic', 'debrief', 'school', 'devicemove']);
  assert.deepEqual(features.failed, []);
});

test('registering a task after the menu has rendered adds its card; a hidden one adds none', async () => {
  const { cards, tasks, hidden } = await game.evaluate(() => {
    window.SeaplaneSim.registerTask({ id: 'late-task', title: 'Late task', tag: 'Test', brief: 'Registered after boot.' });
    window.SeaplaneSim.registerTask({ id: 'late-hidden', title: 'Not shown', tag: 'Test', brief: 'Hidden.', hidden: true });
    return {
      cards: [...document.querySelectorAll('#missions .mis .h span')].map(el => el.textContent),
      tasks: window.SeaplaneSim.tasks.length,
      hidden: window.SeaplaneSim.tasks.filter(task => task.hidden).length,
    };
  });
  assert.equal(cards[cards.length - 1], 'Late task');
  assert.equal(cards.length, tasks - hidden);
});

test('no errors were logged', () => game.assertNoErrors());
