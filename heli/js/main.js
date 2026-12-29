// Shahed Hunter: boot. Loads the map, builds the engine and the models behind a progress line, wires the screens
// to the game, starts the loop.
import { gfx, initGfx, setPicture, withEveryPass, IS_TOUCH } from './engine/gfx.js';
import { initTextures } from './engine/textures.js';
import { initShadows, setShadows } from './engine/shadow.js';
import { setCloudDetail } from './engine/clouds.js';
import * as terrain from './engine/terrain.js';
import { setWaterDetail } from './engine/water.js';
import { initSky } from './engine/sky.js';
import { initScenery, setBases, setAssets, updateScenery, setBuildingDetail, setDetailDistance, readyTowns } from './engine/scenery.js';
import { buildModels, MODEL_KINDS } from './engine/models.js';
import { initFx } from './engine/fx.js';
import { initTanker, warmTanker } from './engine/tanker.js';
import { createMapData } from './model/mapdata.js';
import { GRID_W, GRID_H } from './model/geo.js';
import { TOWNS } from './model/places.js';
import { loadCareer, loadSettings } from './model/career.js';
import { loadCampaign } from './model/campaign.js';
import { readWorld } from './model/front-save.js';
import { readyWorld } from './model/sim.js';
import { game } from './game/state.js';
import { on, emit, msg } from './game/bus.js';
import { storage } from './game/storage.js';
import { audio } from './game/audio.js';
import { initViews, warmViews, paintKillMarks } from './game/views.js';
import { initFlow, updateFlow } from './game/flow.js';
import { setFrameHooks, startLoop, stopLoop, stepGame, frameOnce } from './game/loop.js';
import { titlePose } from './game/title.js';
import { resetCamera } from './game/camera.js';
import { initQuality, warmLevels, forceStep } from './game/quality.js';
import { $ } from './ui/dom.js';
import { initMessages, messageShowing } from './ui/messages.js';
import { initHud, drawHud, setScopePainter, setMessageProbe, hudLayout } from './ui/hud.js';
import { initMap, paintScope, scopeRangeLabel, mapView } from './ui/map-ui.js';
import { initInput, updateContext } from './ui/input.js';
import { initMenu, setLoading, hideLoading, showFatal, showInstall } from './ui/menu-ui.js';
import { paintingHelp, paintStagedScope } from './ui/help-picture.js';
import { updatePerf } from './ui/perf-ui.js';
import { initPwa } from './pwa.js';

const PICTURES = ['height', 'cover1', 'cover2', 'aux'];
const PICTURES_SHARE = 0.6;           // of the progress line; the rest is building
const WARM_KINDS_LATER = new Set(['mi24']);

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not load ' + url));
    image.src = url;
  });
}
/** The pixels exactly as the file has them: no colour management, no premultiplied alpha. */
async function loadPixels(url) {
  let source = null;
  try {
    const blob = await (await fetch(url)).blob();
    source = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  } catch (error) { source = await loadImage(url); }      // an older browser without the options
  const canvas = document.createElement('canvas');
  canvas.width = GRID_W;
  canvas.height = GRID_H;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(source, 0, 0);
  return new Uint8Array(context.getImageData(0, 0, GRID_W, GRID_H).data.buffer);
}
async function loadMap() {
  const pictures = {};
  let done = 0;
  // the roads and railways come down beside the pictures, not after them; a map without them still flies
  const linesComing = fetch('data/lines.json').then(reply => reply.json()).catch(() => {
    console.warn('No roads: data/lines.json could not be loaded.');
    return null;
  });
  // (the towns and their streets: six megabytes, read in place; without them the land is still there)
  const townsComing = fetch('data/towns.bin').then(reply => { if (!reply.ok) throw new Error(String(reply.status)); return reply.arrayBuffer(); }).catch(() => {
    console.warn('No towns: data/towns.bin could not be loaded.');
    return null;
  });
  await Promise.all(PICTURES.map(async name => {
    pictures[name] = await loadPixels('data/' + name + '.png');
    done++;
    setLoading(PICTURES_SHARE * done / PICTURES.length, 'Unfolding the map');
  }));
  const lines = await linesComing;
  return createMapData(pictures, lines, await townsComing);
}

/** Lets the page paint the progress line between two pieces of building. */
const breathe = () => new Promise(resolve => setTimeout(resolve, 0));
/** Runs the steps of the loading screen. A step that returns a function has more to do: it is called, a breath apart, until it returns false. */
async function build(steps) {
  for (let i = 0; i < steps.length; i++) {
    const [text, run] = steps[i];
    setLoading(PICTURES_SHARE + (1 - PICTURES_SHARE) * i / steps.length, text);
    await breathe();
    const more = run();
    while (typeof more === 'function' && more()) await breathe();
  }
}

/** Stands every tree and house round a place at once. In flight they come a few a frame; before the first frame nobody waits. */
function fillScenery(x, y, z) {
  while (updateScenery(x, y, z) > 0);
}

const FIRST_FLIGHT = IS_TOUCH
  ? ['Hold ▲ to lift off. Then put a thumb anywhere on the view: push up to go faster, sideways to turn.',
    'The gun aims itself at the marked target. No red bracket? Tap Tgt first. Then close in and hold Gun.']
  : ['Hold R to lift off. W speeds up, S slows down, A and D turn. Or drag anywhere on the view with the mouse.',
    'The gun aims itself at the marked target. No red bracket? Press T first. Then close in and hold Space.'];
/** The hint about rockets says what the aim help in use makes true: the ring on a drone is part of the full help. */
function rocketHint() {
  if (game.settings.aim !== 'full') return 'Rockets fly straight along the nose with Light aim help: keep them for ground targets.';
  return 'Rockets: get behind the marked drone, about 500 m to 1.1 km back. When the amber ring holds steady on it, ' + (IS_TOUCH ? 'tap Rkt.' : 'press G.');
}

async function boot() {
  game.settings = loadSettings(storage, IS_TOUCH);
  game.career = loadCareer(storage);
  game.campaign = loadCampaign(storage);
  game.world = Boolean(readWorld(storage));
  try {
    initGfx($('#gl'));
    // how the picture starts, and with which scenery: decided (and written down) before anything is built
    initQuality({
      device: { ratio: gfx.deviceRatio, hdr: gfx.hdr, software: gfx.software, touch: IS_TOUCH, cores: navigator.hardwareConcurrency || 0, width: innerWidth, height: innerHeight },
      // the levers of the picture, each by its name in model/quality-levels.js: LEVELS
      levers: { picture: setPicture, shadows: setShadows, ground: terrain.setGroundDetail, water: setWaterDetail, clouds: setCloudDetail },
      everyPass: withEveryPass,
    });
    gfx.quality = game.picture.build;
  } catch (error) { console.error(error); showFatal(); return; }
  setLoading(0.02, 'Unfolding the map');
  try { game.map = await loadMap(); } catch (error) { console.error(error); showFatal('The map could not be loaded. Check the connection and reload the page.'); return; }
  await build([
    ['Growing the fields', () => {
      initShadows(game.map);
      initTextures(); terrain.initTerrain(game.map, gfx.quality, game.map.streets); initSky();
    }],
    ['Building the towns', () => {
      initScenery(game.map, gfx.quality, game.settings.buildings !== 'plain', game.settings.plants, game.settings.detail);
      setBases();
      setAssets();
      // (and the simulation's own towns: its world is made here, not when the first sortie starts)
      readyWorld(game.map);
    }],
    ['Raising the houses', () => readyTowns],
    ['Rolling out the helicopter', () => { buildModels(); initViews(); }],
    ['Loading the weapons', () => { initFx(game.map); warmViews(MODEL_KINDS.filter(kind => !WARM_KINDS_LATER.has(kind))); }],
    ['Filling the fuel truck', () => initTanker()],
    ['Drawing the chart', () => initMap()],
  ]);
  audio.setSound(game.settings.sound);
  initMessages();
  initHud();
  // the help paints pictures of made-up moments with the same HUD: those get a scope that keeps no tracks of the
  // flight, and the objective's line whatever is being said in the flight behind them
  setScopePainter((ctx, box, host, time, bare) => (paintingHelp() ? paintStagedScope : paintScope)(ctx, box, host, time, bare), scopeRangeLabel);
  setMessageProbe(() => !paintingHelp() && messageShowing());
  initFlow();
  initMenu();
  initInput($('#gl'));
  initPwa(showInstall);
  paintKillMarks();
  on('firstflight', () => [...FIRST_FLIGHT, rocketHint()].forEach(text => msg(text)));
  // Settings > Buildings changes what the towns are drawn with at once (the other settings have their own listeners)
  on('settings', () => { setBuildingDetail(game.settings.buildings !== 'plain'); setDetailDistance(game.settings.detail); });
  // embedded somewhere (a preview frame, an app shell): there is no games page above this one to go back to
  let framed = true;
  try { framed = window.top !== window.self; } catch (error) { framed = true; }
  if (framed) for (const link of document.querySelectorAll('a.back')) link.hidden = true;

  setFrameHooks(drawHud, dt => { updateFlow(dt); updateContext(); updatePerf(dt); });
  const over = titlePose(0).heli;
  fillScenery(over.x, over.y, over.z);
  warmTanker(true);
  warmLevels(() => frameOnce(1 / 60));
  warmTanker(false);
  hideLoading();
  startLoop();
  const settle = () => {
    const heli = (game.sim || titlePose(0)).heli;
    resetCamera();
    fillScenery(heli.x, heli.y, heli.z);
  };
  // A handle for tests and for poking at the game from the console.
  globalThis.ShahedHunter = { game, emit, gfx, stepGame, frameOnce, startLoop, stopLoop, hudLayout, mapView, settle, forceStep };
  document.documentElement.dataset.ready = '1';
}

boot();
