// Offline play with the multi-file layout: the game's own service worker, and the games hub's
// worker serving a game that was never opened while online.
import test from 'node:test';
import assert from 'node:assert/strict';
import { launchGame } from '../harness/game.mjs';
import { ORIGIN } from '../harness/routes.mjs';

/** Page-side: waits until a service worker controls the page; returns its script URL. */
async function waitForController() {
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) {
    await new Promise(resolve => navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  }
  return navigator.serviceWorker.controller.scriptURL;
}

/** Page-side: the names of the caches and the URLs saved in the one whose name starts with `prefix`. */
async function savedUrls(prefix) {
  const names = (await caches.keys()).filter(name => name.startsWith(prefix));
  const urls = [];
  for (const name of names) {
    for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
  }
  return { names, urls };
}

test('after one visit the game starts and flies with no network at all', async () => {
  const game = await launchGame({ serviceWorkers: 'allow' });
  try {
    const controller = await game.evaluate(waitForController);
    assert.equal(controller, `${ORIGIN}/seaplane/sw.js`);

    // the whole version is saved by the install step, before anything is requested again
    const saved = await game.evaluate(savedUrls, 'fjord-');
    assert.equal(saved.names.length, 1, 'one saved version');
    for (const needed of ['', 'index.html', 'css/base.css', 'js/core/main.js', 'js/api/sim.js', 'js/features/index.js',
      'js/features/wind/index.js', 'manifest.webmanifest']) {
      assert.ok(saved.urls.includes(`${ORIGIN}/seaplane/${needed}`), `saved: ${needed || '(the page address)'}`);
    }
    assert.ok(saved.urls.some(url => url.endsWith('/three.min.js')), 'the 3D library is saved');
    assert.ok(saved.urls.some(url => url.endsWith('/csm/CSM.js')), 'the add-on libraries are saved');
    assert.ok(saved.urls.some(url => url.endsWith('/utils/BufferGeometryUtils.js')), 'the geometry merge add-on is saved');

    // a second visit, as on a phone that opens the app again; the web font is kept from here on
    await game.reload();
    game.assertNoErrors();

    game.net.offline = true;
    await game.reload();
    const state = await game.evaluate(() => ({
      mode: window.SeaplaneSim.mode(),
      features: window.SeaplaneSim.features,
      tasks: window.SeaplaneSim.tasks.map(task => task.id),
      controlled: !!navigator.serviceWorker.controller,
    }));
    assert.equal(state.mode, 'menu');
    assert.equal(state.controlled, true);
    assert.equal(state.features.ready, true);
    assert.deepEqual(state.features.failed, []);
    assert.equal(state.features.loaded.length, 10, 'every feature module loaded from the saved copy');
    assert.deepEqual(state.tasks, ['free', 'school', 'school-fly', 'rings', 'career'], 'the work game, the lessons and the test flight');

    await game.startTask('career'); // the game itself: Start flying
    await game.advance(5);
    assert.equal((await game.snapshot()).mode, 'fly');
    game.assertNoErrors();
  } finally {
    await game.close();
  }
});

test('the games hub saves the game: it starts offline even if it was never opened before', async () => {
  const game = await launchGame({ serviceWorkers: 'allow', boot: false });
  try {
    await game.page.goto(`${ORIGIN}/`, { waitUntil: 'load' });
    const controller = await game.evaluate(waitForController);
    assert.equal(controller, `${ORIGIN}/sw.js`);
    const saved = await game.evaluate(savedUrls, 'games-hub-');
    assert.equal(saved.names.length, 1);
    for (const needed of ['seaplane/', 'seaplane/index.html', 'seaplane/js/core/main.js', 'seaplane/js/features/index.js',
      'seaplane/cover.jpg']) {
      assert.ok(saved.urls.includes(`${ORIGIN}/${needed}`), `the hub saved ${needed}`);
    }

    game.net.offline = true;
    game.clearErrors();
    await game.boot();
    const state = await game.evaluate(() => ({
      mode: window.SeaplaneSim.mode(),
      loaded: window.SeaplaneSim.features.loaded.length,
      failed: window.SeaplaneSim.features.failed,
    }));
    assert.equal(state.mode, 'menu');
    assert.equal(state.loaded, 10);
    assert.deepEqual(state.failed, []);
    await game.startTask('career'); // the game itself: Start flying
    await game.advance(2);
    assert.equal((await game.snapshot()).mode, 'fly');
    // expected without a network: the web font (never fetched through the hub) and the game's own
    // service worker script, which the page tries to register
    const expectedOffline = /ERR_INTERNET_DISCONNECTED|ERR_FAILED|error occurred when fetching the script/;
    const errors = game.clearErrors().filter(text => !expectedOffline.test(text));
    assert.deepEqual(errors, []);
  } finally {
    await game.close();
  }
});
