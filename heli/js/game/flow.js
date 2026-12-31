// From screen to screen: what each command does (title, briefing, flight, replay, debrief), and what the pilot is
// told about what happens in the simulation.
import { clearFx } from '../engine/fx.js';
import { setPlants } from '../engine/scenery.js';
import { clearViews, paintKillMarks } from './views.js';
import { resetCamera, shakeCamera } from './camera.js';
import { isTurned, easeLookBack } from '../model/look.js';
import { clearTape, cutTape, easeIn, endFast } from './loop.js';
import { setPreference } from './quality.js';
import { createSim, readySortie } from '../model/sim.js';
import { createHistory, span, restore, poseAt } from '../model/rewind.js';
import { orderWing } from '../model/wingman.js';
import { flyThere } from '../model/autopilot.js';
import { current } from '../model/region.js';
import { newCampaign, nightOf, applyNight, saveCampaign } from '../model/campaign.js';
import { newHelicopter } from '../model/front.js';
import { readWorld, resumeWorld, saveWorld, forgetWar } from '../model/front-save.js';
import { endHere, frontsOver, isAtWar, isOver, isStale, keptStatus, readGround, showWar } from '../model/front-war.js';
import { forgetFronts, recordSortie, bookFront, saveCareer, saveSettings } from '../model/career.js';
import { liftWords } from '../model/tanker.js';
import { AIR, GROUND, WORLD } from '../model/config.js';
import { game } from './state.js';
import { on, emit, msg, banner, flash } from './bus.js';
import { storage } from './storage.js';
import { audio } from './audio.js';
import { hush, readyVoice } from './voice.js';
import { openMap, closeMap, isMapOpen } from '../ui/map-ui.js';

const DEBRIEF_AFTER_LOSS_S = 4;       // long enough to see it come down
const DEBRIEF_AFTER_WIN_S = 2.5;
const DEBRIEF_AFTER_FRONT_S = 9;      // a front is over: time to hear it said
const TIPS = 3;
// The ground a sortie starts over is worked out while its briefing is read, a few milliseconds of each frame (and
// over the first frames of the flight, if Fly was tapped before it was done): starting never waits for it.
const READY_BRIEFING_MS = 6, READY_FLIGHT_MS = 2;

let endTimer = -1;
let sinceKept = 0;                    // seconds of play since the endless world was saved
let careerBefore = null;              // the career as it was before this sortie was booked, for a rewind that undoes it
let replayFrom = 'flight';            // the screen the replay was opened from
let mapOverPause = false;
let readying = '';                    // the mission whose ground is still being worked out

function setMode(mode) {
  game.mode = mode;
  emit('mode', mode);
}
function setPaused(paused) {
  if (game.paused === paused) return;
  game.paused = paused;
  emit('paused', paused);
}
function cleanStage() {
  clearFx();
  clearViews();
  resetCamera();
}
function leaveMap() {
  if (isMapOpen()) closeMap();
}

/* ---------- the campaign ---------- */
/** The night to come, as it stands with what is chosen; none when the campaign is over. */
function readyNight() {
  if (!game.campaign) {
    game.campaign = newCampaign((Math.random() * 1e9) | 0);
    saveCampaign(storage, game.campaign);
  }
  game.night = game.campaign.over ? null : nightOf(game.campaign);
}

/* ---------- the endless world ---------- */
const inWorld = () => Boolean(game.sim && game.sim.front);
/** Saves the world as it is this moment, and books what was shot down since the last time. */
let keptSim = null, keptAt = '';
let overs = 0;                        // how many fronts were over a moment ago
let unkept = null;                    // an end that could not be written down: it holds all the same while the page is open
const moment = () => game.sim.t + game.sim.front.down + game.sim.front.lost;
function keepWorld() {
  if (!inWorld() || game.mode === 'title') return;
  // nothing new since the last time: another tab may have flown on in the meantime, and is not to be undone
  if (keptSim === game.sim && keptAt === moment()) return;
  keptSim = game.sim;
  keptAt = moment();
  sinceKept = 0;
  // (a new war was begun in another window: this one is no more)
  if (isStale(storage, game.sim)) return;
  bookFront(game.career, game.sim.kills);
  saveCareer(storage, game.career);
  const kept = saveWorld(storage, game.sim);
  game.world = kept || game.world;
  unkept = !kept && isOver(game.sim.front) ? endHere(game.sim.front).war : null;
}
/** How the war stands, for the title: the menu shows it. */
export function lookAtWar() { game.war = unkept || keptStatus(storage); }
/** On to a front for the first time; or, where there is a world already or the war is over here, everything anew: the war is one. */
function newWorld() {
  // (as it is now: another window may have begun a new war while this title stood open)
  const known = game.world, shown = game.war && game.war.seed, stored = keptStatus(storage), another = Boolean(stored && stored.seed !== shown);
  if (another) unkept = null;
  lookAtWar();
  game.world = Boolean(readWorld(storage));
  // nobody was asked about that one: back to the title, where it can be gone on with
  if (another || (game.world && !known)) { toTitle(); return; }
  const anew = game.world || Boolean(game.war && (game.war.over || game.war.fronts.some(front => front.over && front.id === current().id)));
  // (a storage that keeps what it has: a new war is flown, and not saved)
  const clean = !anew || forgetWar(storage);
  if (clean) forgetFronts(game.career, anew && isAtWar);
  unkept = null;
  game.world = false;
  start('world', clean);
  keepWorld();
}
/** Takes up the world that was kept, standing still until the player says so: the pause menu shows where things stand. */
function goOn() {
  const saved = readWorld(storage);
  if (!saved) { emit('cmd:brief', 'world'); return; }
  const { threats, raids, fuel, aim } = game.settings;
  takeOff('world', resumeWorld(game.map, saved, { seed: (Math.random() * 1e9) | 0, threats, raids, fuel, aim, ready: false }));
  keptSim = game.sim;
  keptAt = moment();
  setPaused(true);
}
/** After a loss: another helicopter at the nearest base, in the same world. */
function nextHelicopter() {
  if (!inWorld() || !game.sim.front.down) return;
  newHelicopter(game.sim, game.map);
  takeOff('world', game.sim);
  keepWorld();
}

/* ---------- a sortie ---------- */
function start(missionId, goesOn = true) {
  const { threats, raids, fuel, aim } = game.settings;
  readying = missionId;
  takeOff(missionId, createSim(game.map, missionId, { seed: (Math.random() * 1e9) | 0, threats, raids, fuel, aim, ready: false, night: missionId === 'campaign' ? game.night : null, ground: missionId === 'world' && goesOn ? readGround(storage) : null }));
}
/** To the flight screen with this simulation; nothing of what was flown before is left. */
function takeOff(missionId, sim) {
  leaveMap();
  game.missionId = missionId;
  game.sim = sim;
  game.history = createHistory();
  overs = frontsOver(sim.front);
  game.nav = null;
  game.fast = 0;
  careerBefore = null;
  endTimer = -1;
  clearTape();
  cleanStage();
  paintKillMarks();
  setPaused(false);
  setMode('flight');
  if (game.career.tips < TIPS) {
    game.career.tips += 1;
    saveCareer(storage, game.career);
    emit('firstflight');
  }
}
function toTitle() {
  keepWorld();
  settleNight();
  leaveMap();
  readying = '';
  game.sim = null;
  game.history = null;
  game.nav = null;
  game.fast = 0;
  endTimer = -1;
  setPaused(false);
  cleanStage();
  paintKillMarks();
  lookAtWar();
  setMode('title');
}
function bookSortie(result) {
  if (careerBefore) return;
  careerBefore = JSON.stringify(game.career);
  recordSortie(game.career, game.missionId, result === 'won' || game.missionId === 'long-night', game.sim.score, game.sim.kills);
  saveCareer(storage, game.career);
}
/**
 * The night just flown goes into the save at once, so that a page closed at the debrief does not lose it; the campaign
 * in hand waits for Continue, and is written back when a rewind takes the night up again.
 */
function keepNight() {
  if (game.missionId !== 'campaign' || !game.campaign || game.booked) return;
  game.booked = applyNight(JSON.parse(JSON.stringify(game.campaign)), game.sim);
  saveCampaign(storage, game.booked);
}
/** Takes over what the finished night left. Whoever leaves a finished night comes past here, by whatever button. */
function settleNight() {
  if (!game.booked) return false;
  game.campaign = game.booked;
  game.booked = null;
  return true;
}
/** Works on the ground of the mission that is being briefed or has just started, for a few milliseconds. */
function readyGround() {
  if (!readying || !game.map || (game.mode !== 'briefing' && game.mode !== 'flight')) return;
  const until = performance.now() + (game.mode === 'briefing' ? READY_BRIEFING_MS : READY_FLIGHT_MS);
  do {
    if (readySortie(game.map, readying, 1, readying === 'campaign' ? game.night : null) === 0) { readying = ''; return; }
  } while (performance.now() < until);
}
/**
 * Every frame: readies the ground of the mission in hand; in a flight, waits a moment after the end of the
 * mission, then shows the debrief.
 */
export function updateFlow(dt) {
  readyGround();
  if (game.mode !== 'flight' || game.paused) return;
  sinceKept += dt;
  if (sinceKept > WORLD.SAVE_EVERY_S && inWorld()) keepWorld();
  // (what has fallen has fallen, on another front too: the rewind goes back no further than that)
  if (frontsOver(game.sim && game.sim.front) !== overs) { overs = frontsOver(game.sim.front); game.history = createHistory(); keepWorld(); }
  if (endTimer < 0 && inWorld() && isOver(game.sim.front)) {
    endTimer = DEBRIEF_AFTER_FRONT_S;
    endFast();
    keepWorld();
  }
  if (endTimer < 0) return;
  endTimer -= dt;
  if (endTimer > 0) return;
  endTimer = -1;
  leaveMap();
  setMode('debrief');
}

/* ---------- the replay ---------- */
function openReplay() {
  if (!game.history || !game.sim || isOver(game.sim.front)) return;       // (what has fallen has fallen)
  const { from, to } = span(game.history);
  if (to - from < 1) return;
  leaveMap();
  replayFrom = game.mode === 'debrief' ? 'debrief' : 'flight';
  Object.assign(game.replay, { from, to, t: from, playing: true, pose: poseAt(game.history, from) });
  game.fast = 0;
  cleanStage();
  setPaused(false);
  setMode('replay');
}
function seek(t) {
  const replay = game.replay;
  replay.t = Math.min(replay.to, Math.max(replay.from, t));
  clearFx();                          // smoke and fire belong to the moment they were made in
}
function leaveReplay() {
  cleanStage();
  if (replayFrom === 'debrief') {
    setMode('debrief');
    return;
  }
  setMode('flight');
  setPaused(true);
}
/** Fly on from the moment the replay stands at. Whatever came after it never happened. */
function takeOver() {
  const state = restore(game.history, game.replay.t);
  if (!state) return;
  game.sim = state;
  showWar(game.map, state);
  state.heli.auto = null;             // who takes over flies
  cutTape(state.t);
  if (careerBefore) {
    game.career = JSON.parse(careerBefore);
    careerBefore = null;
    saveCareer(storage, game.career);
    if (game.booked) saveCampaign(storage, game.campaign);
    game.booked = null;
  }
  endTimer = -1;
  cleanStage();
  easeIn();
  // (taken over after the loss itself: it is lost still)
  if (inWorld() && state.front.down) endTimer = DEBRIEF_AFTER_WIN_S;
  setPaused(false);
  setMode('flight');
}

/* ---------- the map, the views, the settings ---------- */
function toggleMap() {
  if (isMapOpen()) {
    closeMap();
    if (game.mode === 'flight' && !mapOverPause) setPaused(false);
    else emit('paused', game.paused);
    mapOverPause = false;
    return;
  }
  if (game.mode !== 'flight') return;
  mapOverPause = game.paused;
  openMap();
  setPaused(true);
}
function changeSetting(key, value) {
  const settings = game.settings;
  if (settings[key] === value) return;
  settings[key] = value;
  saveSettings(storage, settings);
  if (key === 'sound') audio.setSound(value);
  if (key === 'sound' || key === 'voice') { if (value) readyVoice(); else hush(); }
  if (key === 'quality') {
    // the scenery is built once, at the start: on the title the page starts again where the setting means another
    // one; in flight every lever that can move does (game/quality.js), and the scenery follows at the next start
    const canRestart = game.mode === 'title' && typeof location !== 'undefined' && !!location.reload;
    if (setPreference(value, canRestart) === 'restart') location.reload();
  }
  if (key === 'plants') setPlants(value);
  if (game.sim && key in game.sim.options) game.sim.options[key] = value;
  emit('settings');
}
/** Four times as fast, then eight, then as it was: whenever the player likes. What ends it by itself: loop.js, needsPilot. */
function toggleFast() {
  if (!game.fast && Math.abs(game.time - game.slowedAt) < SLOWED_S) return;        // the tap that meant to slow it down, a moment too late
  const next = SPEEDS[SPEEDS.indexOf(game.fast) + 1] || 0;
  game.fast = game.mode === 'flight' && game.sim && game.sim.heli.alive ? next : 0;
}

/* ---------- what the pilot is told ---------- */
const nameOf = kind => (AIR[kind] || GROUND[kind] || { name: kind }).name;
const SPEEDS = [0, 4, 8], SLOWED_S = 1;
const AUTO_TEXT = {
  taken: 'You have control',
  contact: 'Drone ahead, marked for you. You have control',
  there: 'We are there. You have control',
  waits: 'We meet it on our side of the front: flying there to wait',
  front: 'The front is ahead. You have control',
  defence: 'Air defence ahead. You have control',
  gone: 'That one is gone. You have control',
  lost: 'Lost that one on radar. You have control',
};
const WARN_TEXT = {
  range: 'No shot yet: hold the target near the nose until LOCK',
  noammo: 'Empty. Land at a base to rearm',
  gunhot: 'Gun too hot: let it cool',
  fuel: 'Fuel low. Head for a base',
};
let lastWarn = '', lastWarnAt = -9;
function tellWarning(kind) {
  const text = WARN_TEXT[kind];
  if (!text) return;
  if (kind === lastWarn && game.time - lastWarnAt < 4) return;
  lastWarn = kind;
  lastWarnAt = game.time;
  msg(text, 'warn');
}
function onEvent(event) {
  switch (event.type) {
    case 'radio': msg(event.text, 'radio', !!event.urgent); break;
    case 'kill': if (event.by !== 'wing') msg(`${nameOf(event.kind)} destroyed  +${event.score}`, 'good'); break;
    case 'warn': tellWarning(event.kind); break;
    case 'hit':
      endFast();
      flash('radial-gradient(ellipse at center,rgba(255,60,50,.05) 30%,rgba(255,40,30,.55) 100%)', Math.min(1, 0.45 + event.dmg / 60));
      shakeCamera(0.4 + event.dmg / 60);
      break;
    case 'explode': {
      const heli = game.sim.heli;
      const distance = Math.hypot(event.x - heli.x, event.y - heli.y, event.z - heli.z);
      shakeCamera(Math.min(1, event.size * 6 / Math.max(20, distance)));
      break;
    }
    case 'auto': if (event.what !== 'waits') endFast();             // whoever gets the controls gets them at normal speed
      if (AUTO_TEXT[event.what]) msg(AUTO_TEXT[event.what], event.what === 'contact' ? 'good' : 'warn');
      break;
    case 'tanker':
      if (event.what === 'here') msg('The fuel truck is here', 'good');      // (the rest the HUD's own line says: ui/hud.js)
      if (event.what !== 'ready') break;
      endFast();                            // it may lift: the clock runs as it should again
      msg(liftWords(game.sim), 'good');
      break;
    case 'service': if (event.done) msg('Rearmed and refuelled. Good to go', 'good'); break;
    case 'objective': if (event.done) banner('Objective complete', game.sim.mission.objectives[event.index].text); break;
    case 'landed': keepWorld(); break;
    case 'alarm': if (event.here) endFast(); break;            // the base the player stands on is about to be hit
    case 'site': banner(event.name + ' is out', 'Nothing takes off there for a while'); break;
    case 'down':                            // the endless world goes on: rewind, or take another helicopter
      endTimer = DEBRIEF_AFTER_LOSS_S;
      keepWorld();
      break;
    case 'end':
      endTimer = event.result === 'won' ? DEBRIEF_AFTER_WIN_S : DEBRIEF_AFTER_LOSS_S;
      bookSortie(event.result);
      keepNight();
      break;
    default: break;
  }
}

export function initFlow() {
  on('cmd:brief', id => {
    game.missionId = id;
    if (id === 'campaign') readyNight();
    readying = id === 'campaign' && !game.night ? '' : id;
    if (game.mode !== 'briefing') {
      cleanStage();
      setMode('briefing');
    }
  });
  on('cmd:start', id => (id === 'world' ? newWorld() : start(id)));
  on('cmd:world', goOn);
  on('cmd:new-heli', nextHelicopter);
  on('cmd:new-war', () => {
    toTitle();
    // (unless another window has one already: it is on the title now)
    if (!game.war || game.war.over) emit('cmd:brief', 'world');
  });
  if (current().campaign) {
    on('cmd:campaign-new', () => {
      game.campaign = newCampaign((Math.random() * 1e9) | 0);
      saveCampaign(storage, game.campaign);
      emit('cmd:brief', 'campaign');
    });
    on('cmd:campaign-choose', (key, value) => {
      game.campaign[key] = value;
      saveCampaign(storage, game.campaign);
      emit('cmd:brief', 'campaign');
    });
    on('cmd:campaign-next', () => {
      // the night counts from here on: until now it could still be rewound
      if (!game.booked) return;
      toTitle();
      emit('cmd:brief', 'campaign');
    });
  }
  // (a night that is over cannot be flown again from the pause menu: it leads to the next evening)
  on('cmd:restart', () => inWorld() || emit(game.booked ? 'cmd:campaign-next' : 'cmd:start', game.missionId));
  on('cmd:title', toTitle);
  on('cmd:pause', () => { if (game.mode === 'flight') setPaused(true); });
  on('cmd:resume', () => setPaused(false));
  on('cmd:map', toggleMap);
  on('cmd:view', () => {
    if (isTurned(game.look)) {      // looking around: first back to the normal view
      easeLookBack(game.look);
      return;
    }
    game.view = game.view === 'chase' ? 'cockpit' : 'chase';
    resetCamera();
  });
  on('cmd:fast', toggleFast);
  on('cmd:wing', (order, goal) => { if (game.mode === 'flight' && game.sim) orderWing(game.sim, order, goal); });
  on('cmd:rewind', openReplay);
  on('cmd:replay-seek', seek);
  on('cmd:replay-back', leaveReplay);
  on('cmd:takeover', takeOver);
  on('cmd:nav', point => { game.nav = point || null; });
  on('cmd:fly', point => {
    if (game.mode !== 'flight' || !game.sim) return;
    flyThere(game.sim, point);
    if (!point) return;
    leaveMap();                        // the game waits while the map is open: nothing would seem to happen
    setPaused(false);
  });
  on('cmd:setting', changeSetting);
  on('sim', onEvent);
  on('mode', hush);
  on('paused', stop => { if (stop) hush(); });
  on('paused', stop => { if (stop && game.mode === 'flight') keepWorld(); });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (document.hidden) keepWorld(); });
    addEventListener('pagehide', keepWorld);
  }
}
