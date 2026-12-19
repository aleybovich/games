// Starward: boot. Builds the renderer and the models, wires the screens to the game, starts the loop.
import { THREE } from './engine/three.js';
import { gfx, initGfx, applyQuality, IS_TOUCH } from './engine/gfx.js';
import { initParticles } from './engine/particles.js';
import { initFx, initDust, initTunnel, clearFx } from './engine/fx.js';
import { buildModels, cloneModel, enginesOf } from './engine/ships.js';
import { genGalaxy, pickStart, SYSTEMS_PER_GALAXY } from './model/galaxy.js';
import { loadCareer, saveCareer, newCareer, loadSettings, saveSettings } from './model/career.js';
import { game, galaxyNow, systemNow } from './game/state.js';
import { on, msg } from './game/bus.js';
import { audio } from './game/audio.js';
import { buildSystem, buildDeepSpace, clearEntities } from './game/world.js';
import * as npc from './game/npc.js';
import * as weapons from './game/weapons.js';
import * as travel from './game/travel.js';
import * as fx from './engine/fx.js';
import * as living from './game/living.js';
import { openStation, resumeInFlight, save } from './game/travel.js';
import { setView } from './game/player.js';
import { setFrameHooks, startLoop, stopLoop, step, renderOnce } from './game/loop.js';
import { $ } from './ui/dom.js';
import { initMessages } from './ui/messages.js';
import { initHud, drawHud, refreshLayout, hudLayout } from './ui/hud.js';
import { initStation, renderStation } from './ui/station-ui.js';
import { initMap, mapPoint } from './ui/map-ui.js';
import { initMenu, showHowTo, showInstall } from './ui/menu-ui.js';
import { initInput, updateContext } from './ui/input.js';
import { initPwa } from './pwa.js';
import { storage } from './game/storage.js';

function fatal() {
  $('#fatal').hidden = false;
  $('#title').hidden = true;
}

function showFlightUi(show) {
  $('#topbar').hidden = !show;
  $('#ctx').hidden = !show;
  $('#touch').hidden = !(show && IS_TOUCH);
  if (show) refreshLayout();      // the buttons can only be measured once they are on the page
}

/** The title screen orbits the station of the saved career's system, or the starting one. */
function toTitle() {
  const saved = loadCareer(storage);
  game.mode = 'title';
  game.paused = false;
  game.cruise = false; game.autopilot = false; game.hyper = null;
  game.S = saved || newCareer();
  clearEntities(); clearFx();
  buildSystem(galaxyNow(), systemNow());
  showFlightUi(false);
  $('#station').hidden = true; $('#dead').hidden = true; $('#menu').hidden = true;
  $('#title').hidden = false;
  $('#tContinue').hidden = !saved;
  $('#tNew').classList.toggle('primary', !saved);
  if (game.player.model) game.player.model.visible = false;
}

const NEW_CAREER_LABEL = 'New career';
const TIPS = [
  'Point at the station and press J to cruise there. C auto-docks once you are within 14 km.',
  'Open the map with G, pick a system inside the blue ring, then press H to jump.',
  'Hold Shift for the afterburner: it outruns most trouble.',
];
const TOUCH_TIPS = [
  'Point at the station and tap Cruise. Auto-dock appears once you are within 14 km.',
  'Open the Map, pick a system inside the blue ring, then tap Jump.',
  'Hold Burn for the afterburner: it outruns most trouble.',
];

function startCareer(career) {
  const { player } = game;
  game.S = career;
  game.paused = false;
  game.cruise = false; game.autopilot = false; game.hyper = null;
  game.deepRecharge = 0; game.deepDest = null; game.policeAggro = false;
  player.speed = 0; player.throttle = 0; player.heat = 0; player.over = false;
  player.target = null; player.lastHit = 9; player.shake = 0; player.boost = 1; player.heatDamage = 0;
  clearEntities(); clearFx();
  buildSystem(galaxyNow(), systemNow());
  $('#title').hidden = true; $('#dead').hidden = true; $('#menu').hidden = true;
  setView('cockpit');
  if (career.docked) {
    game.mode = 'docked';
    showFlightUi(false);
    openStation('market');
  } else {
    game.mode = 'flight';
    $('#station').hidden = true;
    showFlightUi(true);
    resumeInFlight();
  }
}

function boot() {
  if (!globalThis.THREE || !THREE.EffectComposer) { fatal(); return; }
  game.settings = loadSettings(storage);
  try { initGfx($('#gl')); } catch (error) { console.error(error); fatal(); return; }
  applyQuality(game.settings.quality);
  initParticles(); initFx(); initDust(); initTunnel();
  buildModels();
  const { player } = game;
  player.model = cloneModel('kestrel');
  player.model.visible = false;
  player.engines = enginesOf(player.model);
  player.obj.add(player.model);
  gfx.scene.add(player.obj);

  audio.setSound(game.settings.sound);
  audio.setMusic(game.settings.music);

  initMessages();
  initHud();
  initStation();
  initMap(() => renderStation());
  initMenu({ toTitle, startCareer });
  initInput($('#gl'));
  initPwa(showInstall);
  // embedded somewhere (a preview frame, an app shell): there is no games page above this one to go back to
  if (window.top !== window.self) for (const link of document.querySelectorAll('a.back')) link.hidden = true;

  on('hud', show => showFlightUi(show));
  on('launched', () => {
    const S = game.S;
    const tips = IS_TOUCH ? TOUCH_TIPS : TIPS;
    if (S.tips < tips.length) { msg(tips[S.tips], ''); S.tips++; save(); }
    const settings = game.settings;
    if (IS_TOUCH && (settings.stickTips || 0) < 3) {
      const steer = settings.fireSide === 'right' ? 'left' : 'right';
      msg(`Steer: put your ${steer} thumb anywhere on the view and drag. Fire, Msl and Burn are under the other thumb.`, '');
      settings.stickTips = (settings.stickTips || 0) + 1; saveSettings(storage, settings);
    }
  });

  $('#tFine').textContent = `${SYSTEMS_PER_GALAXY} systems per galaxy · galaxies without end`;
  $('#tContinue').onclick = () => { audio.init(); const saved = loadCareer(storage); if (saved) startCareer(saved); };
  $('#tNew').onclick = () => {
    audio.init();
    // a saved career is only replaced on a second press (no browser dialog: embedded pages cannot show one)
    const button = $('#tNew');
    if (loadCareer(storage) && !button.dataset.armed) {
      button.dataset.armed = '1';
      button.textContent = 'Replace the saved career?';
      setTimeout(() => { delete button.dataset.armed; button.textContent = NEW_CAREER_LABEL; }, 4000);
      return;
    }
    delete button.dataset.armed; button.textContent = NEW_CAREER_LABEL;
    const career = newCareer();
    saveCareer(storage, career);
    startCareer(career);
  };
  $('#tHow').onclick = () => showHowTo();

  toTitle();
  setFrameHooks(drawHud, updateContext);
  startLoop();

  // A handle for tests and for poking at the game from the console.
  globalThis.Starward = { game, gfx, step, stopLoop, startLoop, renderOnce, startCareer, toTitle, newCareer, genGalaxy, pickStart, buildSystem, buildDeepSpace, npc, weapons, travel, fx, living, setView, hudLayout, mapPoint };
  document.documentElement.dataset.ready = '1';
}

boot();
