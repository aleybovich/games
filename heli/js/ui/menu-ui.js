// Every screen that is not the flight view or the map: title, mission list, briefing, pause, settings, how to fly,
// debrief, the replay bar, loading and "cannot run here" (the pages of "how to fly" are ui/help-ui.js). A screen never changes the game: it emits a `cmd:...` on
// the bus and game/flow.js does it. Which screen is up is worked out from the game's own state (`game.mode`,
// `game.paused`, whether the map is open), so no order of events can leave two of them up, or none.
import { FRONTS } from '../regions/list.js';
import { keepFronts, openFront } from '../game/fronts.js';
import { current } from '../model/region.js';
import { WORDS } from '../model/words.js';
import { IS_TOUCH } from '../engine/gfx.js';
import { AIR, GROUND, HELI, LOAD, REWIND } from '../model/config.js';
import { totalKills, DEFAULT_SETTINGS } from '../model/career.js';
import { MISSIONS, missionById } from '../model/missions.js';
import { BASES } from '../model/places.js';
import { hoursToSpare } from '../model/front.js';
import { standLines, whenLine } from '../model/front-words.js';
import { dayLines } from '../model/front-day.js';
import { endHere, isOver } from '../model/front-war.js';
import { balanceLines, frontName, standWords, warDay, warLine } from '../model/front-war-words.js';
import { span } from '../model/rewind.js';
import { levelWords } from '../model/quality-levels.js';
import { solidLine } from '../model/obstacles.js';
import { BUILD } from '../build.js';
import { game } from '../game/state.js';
import { on, emit } from '../game/bus.js';
import { $, el, fill, fmt, fmtClock } from './dom.js';
import { isMapOpen } from './map-ui.js';
import { renderCampaign, campaignFacts, initCampaign } from './campaign-ui.js';
import { helpBody, helpShown, helpHidden } from './help-ui.js';

const CONFIRM_MS = 3500;             // how long "press again" waits
const MIN_REWIND_S = 1;              // less history than this is not worth a replay
const AT_END_S = 0.05;

const capital = text => text.replace(/^./, letter => letter.toUpperCase());
let mode = 'title';
const sorties = MISSIONS.filter(mission => mission.id !== 'world');
let listOpen = false;                // the mission list is up (over the title or the debrief)
let sheet = '';                      // 'settings' | 'howto' | 'install': opened over the title or the pause menu
let shownPage = '';                  // what #menu holds now
let briefId = null;
let installHelp = null;
let lastEnd = null;                  // the last `end` event
let quitAt = -1e9;
let newAt = -1e9;

/* ---------- small pieces ---------- */
function button(text, look, action, attrs) {
  const node = el('button', 'btn' + (look ? ' ' + look : ''), text, attrs);
  node.addEventListener('click', action);
  return node;
}
const fact = (name, value, big) => el('div', 'fact' + (big ? ' big' : ''), [el('span', '', name), el('b', '', value)]);
const DAWN_H = 4.5, DAY_H = 7, DUSK_H = 18.5, NIGHT_H = 21;
export function timeOfDay(hour) {
  if (hour >= DAWN_H && hour < DAY_H) return 'dawn';
  if (hour >= DAY_H && hour < DUSK_H) return 'day';
  if (hour >= DUSK_H && hour < NIGHT_H) return 'dusk';
  return 'night';
}
function clockOf(hour) {
  const minutes = Math.round(hour * 60);
  const m = minutes % 60;
  return Math.floor(minutes / 60) + ':' + (m < 10 ? '0' : '') + m;
}
const baseName = id => (BASES.find(base => base.id === id) || { name: '' }).name;
const kindName = kind => (AIR[kind] || GROUND[kind] || { name: kind }).name;
const settingsNow = () => game.settings || DEFAULT_SETTINGS;

/** True when there is something to rewind: in flight, paused, or at the debrief. */
export function rewindOnOffer() {
  if ((game.mode !== 'flight' && game.mode !== 'debrief') || !game.history || isOver(game.sim && game.sim.front)) return false;
  const kept = span(game.history);
  return !!kept && kept.to - kept.from >= MIN_REWIND_S;
}

/* ---------- title ---------- */
function refreshTitle() {
  const career = game.career;
  const kills = career ? totalKills(career) : 0;
  const line = $('#tKills');
  line.hidden = !kills;
  const { war } = game, here = war && war.fronts.find(front => front.id === current().id);
  // (a front that is over cannot be flown on: another one, or everything anew)
  $('#tWorld').textContent = war && war.over ? 'New war' : game.world ? 'Continue' : 'The front';
  $('#tWorld').hidden = Boolean(here && here.over && !war.over);
  $('#tWorldNew').hidden = Boolean(war && war.over) || !(game.world || (here && here.over));
  newAt = -1e9;
  $('#tWorldNew').textContent = 'Start over';
  $('#tWorldNew').classList.remove('danger');
  paintWar();
  if (kills) line.textContent = `${fmt(kills)} ${kills === 1 ? 'kill' : 'kills'} painted on the nose · ${fmt(career.sorties)} ${career.sorties === 1 ? 'sortie' : 'sorties'}`;
}

/** How the war stands: under each front's name a bar that grows from the middle, to the right in green where we are ahead, to the left in red. */
function paintWar() {
  const { war } = game;
  $('#tWar').textContent = war ? warLine(war, current().id) : 'Three fronts, one war: who wins two of them has won it';
  for (const seg of $('#tFronts').children) {
    const one = war && war.fronts.find(front => front.id === seg.dataset.front), bar = seg.querySelector('i');
    bar.hidden = !one;
    if (!one) continue;
    const words = standWords(one), much = one.over ? 50 : Math.abs(one.balance) / 2;
    bar.className = (one.over ? one.over.side === 'us' : one.balance > 0) ? 'ours' : 'theirs';
    bar.style.setProperty('--much', much + '%');
    seg.querySelector('small').textContent = one.over ? words : '';
    seg.setAttribute('aria-label', `${capital(frontName(one.id))}: ${words}`);
  }
}
/** The fronts to choose from, and what of them is on the device (states: game/fronts.js; null: not known yet). */
function renderFronts(states) {
  const here = current().id;
  fill($('#tFronts'), FRONTS.map(front => {
    const seg = el('button', 'seg' + (front.id === here ? ' on' : ''), '', { 'aria-pressed': String(front.id === here), 'data-front': front.id });
    seg.append(front.label, el('small'), el('i'));
    if (front.id !== here) seg.addEventListener('click', async () => {
      $('#tKept').textContent = states?.[front.id] === 'here' ? `Opening ${front.label}…` : `Downloading ${front.label} (${front.megabytes} MB)…`;
      const came = await openFront(front.id);
      $('#tKept').textContent = came ? `${front.label} is on this device now: tap it to go there` : `${front.label} is not on this device yet, and there is no connection to download it.`;
    });
    return seg;
  }));
  paintWar();
  if (!states) return;
  const saving = FRONTS.find(front => states[front.id] === 'saving'), away = FRONTS.filter(front => states[front.id] === 'away');
  $('#tKept').textContent = saving ? `Saving ${saving.label} for offline play (${saving.megabytes} MB)…`
    : away.length ? away.filter(front => front.id !== here).map(front => `${front.label}: ${front.megabytes} MB, downloaded when you open it`).join(' · ') : 'Every front is on this device';
}

/* ---------- mission list ---------- */
function missionRow(mission) {
  const best = game.career ? game.career.done[mission.id] : undefined;
  const side = [el('span', 'tag', timeOfDay(mission.hour))];
  if (mission.threatsNeeded) side.push(el('span', 'tag amb', 'Air defence'));
  if (best !== undefined) side.push(el('span', 'ms-best', `✓ ${fmt(best)}`));
  const row = el('button', 'mission', [
    el('span', 'ms-main', [el('span', 'ms-title', mission.title), el('span', 'ms-sum', mission.summary)]),
    el('span', 'ms-side', side),
  ]);
  row.addEventListener('click', () => emit('cmd:brief', mission.id));
  return row;
}
function renderMissions() {
  fill($('#msList'), sorties.map(missionRow));
}

/* ---------- briefing ---------- */
const LOAD_LINE = `${fmt(LOAD.GUN_ROUNDS)} rounds 12.7 mm · ${LOAD.AAM} R-60M · ${LOAD.ATGM} Shturm · ${LOAD.ROCKETS} S-8 rockets · ${LOAD.FLARES} flares · ${fmt(HELI.FUEL_L)} L fuel`;
function renderBriefing(id) {
  const mission = missionById(id);
  if (!mission) return;
  $('#brEyebrow').textContent = 'Briefing · ' + baseName(mission.baseId);
  $('#brTitle').textContent = mission.title;
  const best = game.career ? game.career.done[mission.id] : undefined;
  const tags = [el('span', 'tag', `${timeOfDay(mission.hour)} · ${clockOf(mission.hour)}`)];
  if (mission.threatsNeeded) tags.push(el('span', 'tag amb', 'Air defence'));
  if (best !== undefined) tags.push(el('span', 'tag', `Best ${fmt(best)}`));
  const body = [el('div', 'brief-meta', tags)];
  for (const paragraph of mission.briefing) body.push(el('p', 'lead', paragraph));
  if (mission.threatsNeeded && settingsNow().threats === 'off') {
    body.push(el('p', 'note', 'Air defence is off in Settings, so nothing on the ground will shoot back on this one.'));
  }
  body.push(el('div', 'brief-load', 'Loaded: ' + LOAD_LINE));
  fill($('#brBody'), body);
  $('#brBody').scrollTop = 0;
}

/* ---------- settings ---------- */
const SETTINGS = [
  { key: 'quality', name: 'Graphics', note: graphicsNote, choices: [['auto', 'Auto'], ['high', 'High'], ['low', 'Low']] },
  { key: 'buildings', name: 'Buildings', note: 'Detailed: every house and block is a full model. Plain: simple shapes with painted-on windows, lighter to draw. Changes at once; what you can fly into is the same either way.', choices: [['detailed', 'Detailed'], ['plain', 'Plain']] },
  { key: 'detail', name: 'Detail distance', note: 'How far off buildings are drawn as full models. Far: 700 m, or 1,200 m with full scenery. Near: 250 m, lighter to draw; past that they are plain walls and roofs in the same colours. Changes at once.', choices: [['far', 'Far'], ['near', 'Near']] },
  { key: 'plants', name: 'Plants', note: 'Detailed: modelled trees, flowers and crops in the fields. Plain: the simple trees and painted fields the game had before, which are lighter to draw. The trees stand in the same places either way. Changes at once: try both with the frame rate read-out on.', choices: [['detailed', 'Detailed'], ['plain', 'Plain']] },
  { key: 'sound', name: 'Sound', choices: [[true, 'On'], [false, 'Off']] },
  { key: 'voice', name: 'Radio voices', note: 'Control, your wingman and your gunner are read aloud by the voices your device has. Off: their words are only on the screen.', choices: [[true, 'On'], [false, 'Off']] },
  { key: 'threats', name: 'Air defence and armed drones', note: 'Off: nothing shoots back. Easy: shorter reach, more time to react, weaker missiles, and at the front no armed drones and a later warning from the small ones. Real: full ranges.', choices: [['off', 'Off'], ['easy', 'Easy'], ['real', 'Real']] },
  { key: 'raids', name: 'Drones at the front', note: 'How many come in the endless game. Few: two or three at a time, with long breaks. Many: more than one helicopter can stop. Changes at once.', choices: [['few', 'Few'], ['normal', 'Normal'], ['many', 'Many']] },
  { key: 'fuel', name: 'Fuel', note: 'Off: the tank stays full. Game: burns three times as fast as in life. Real: as in life.', choices: [['off', 'Off'], ['game', 'Game'], ['real', 'Real']] },
  { key: 'aim', name: 'Aim help', note: 'Full: the nearest threat is picked for you and rockets are led onto it. Light: you pick targets yourself and rockets fly straight along the nose.', choices: [['full', 'Full'], ['light', 'Light']] },
  { key: 'invert', name: 'Stick', note: 'Normal: push up to speed up. Inverted: pull down to speed up.', choices: [[false, 'Normal'], [true, 'Inverted']] },
  { key: 'leftHand', name: 'Buttons', note: 'Which thumb has the weapons. The other one climbs and descends.', touchOnly: true, choices: [[false, 'Right-handed'], [true, 'Left-handed']] },
  { key: 'perf', name: 'Frame rate read-out', note: 'Shows frames a second and what the picture is set to, small, on the flight screen. For telling us how the game runs on your device.', choices: [[false, 'Off'], [true, 'On']] },
];
const SCENERY_WORDS = { low: 'light scenery', high: 'full scenery' };
/**
 * What the Graphics setting does, the level of the picture and the scenery in use right now, and what a change just
 * made will only do at the next start (game/quality.js keeps game.picture).
 */
function graphicsNote() {
  const words = 'Auto finds the sharpest picture this device draws smoothly, and keeps checking as you fly. '
    + 'Low holds the light picture this game always had on a phone. '
    + 'High holds the sharpest ones and builds the full scenery: three times the trees and houses, and they are drawn farther.';
  const picture = game.picture;
  if (!picture) return words;
  const step = picture.governor.level;
  const said = [words, `Now: level ${step + 1} of ${picture.ladder.length} (${levelWords(picture.ladder[step])}), ${SCENERY_WORDS[picture.build]}.`];
  if (picture.next !== picture.build) {
    said.push(picture.lasting
      ? `The scenery changes at the next start: the ${SCENERY_WORDS[picture.next]} is built then.`
      : 'The scenery stays as it is: this browser keeps nothing between starts here, so only the picture\'s level changes.');
  }
  if (picture.died) said.push('The full scenery did not finish loading last time, so Graphics is back on Auto.');
  else if (picture.preference === 'auto' && picture.heavy === 'failed') said.push('The full scenery was too much for this device before, so Auto leaves it out. High brings it back.');
  return said.join(' ');
}
const noteOf = setting => (typeof setting.note === 'function' ? setting.note() : setting.note);
function settingRow(setting) {
  const current = settingsNow()[setting.key];
  const segs = setting.choices.map(([value, text]) => {
    const seg = el('button', 'seg' + (current === value ? ' on' : ''), text, { 'aria-pressed': String(current === value) });
    seg.addEventListener('click', () => {
      for (const other of seg.parentNode.children) {
        other.classList.toggle('on', other === seg);
        other.setAttribute('aria-pressed', String(other === seg));
      }
      emit('cmd:setting', setting.key, value);
      if (note) note.textContent = noteOf(setting);       // a note may say what the setting has just done
    });
    return seg;
  });
  const words = [setting.name];
  const note = setting.note ? el('small', '', noteOf(setting)) : null;
  if (note) words.push(note);
  return el('div', 'tog', [el('span', '', words), el('div', 'segs', segs, { role: 'group', 'aria-label': setting.name })]);
}

/** Which version this is, first in Settings, so a player can tell an update arrived. The time is the device's own. */
function versionRow() {
  const made = new Date(BUILD.made).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return el('p', 'note', `Version of ${made} (${BUILD.id})`, { id: 'setVersion' });
}

/* ---------- how to fly: ui/help-ui.js builds it ---------- */
// the licences of the map data ask for these words
const CREDITS = 'Real map: elevation from Mapzen / Tilezen terrain tiles (SRTM, GMTED2010, ETOPO1). Land cover © ESA WorldCover project 2021, '
  + 'contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium, CC BY 4.0. '
  + (WORDS.frontLine ? WORDS.frontLine + ' ' : '') + 'Buildings, streets, roads and railways © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright); more building outlines from Microsoft Global ML Building Footprints, ODbL. Where air defence stands is invented for the game.';

/* ---------- the #menu panel: pause, and the sheets over it ---------- */
function setMenu(eyebrow, title, body, foot, wide, help) {
  $('#menuPanel').classList.toggle('wide', !!wide);
  $('#menu').classList.toggle('helping', !!help);           // the help has the whole of a phone's screen for its pictures
  $('#mnEyebrow').textContent = eyebrow;
  $('#mnTitle').textContent = title;
  fill($('#mnBody'), body);
  fill($('#mnFoot'), foot);
  $('#mnBody').scrollTop = 0;
}
function openSheet(name) {
  sheet = name;
  syncMenu();
}
function closeSheet() {
  sheet = '';
  syncMenu();
}
/** Quit asks by changing its own words and needing a second press. */
function quitPressed(event) {
  const now = performance.now();
  if (now - quitAt < CONFIRM_MS) {
    quitAt = -1e9;
    emit('cmd:title');
    return;
  }
  quitAt = now;
  const quit = event.currentTarget;
  quit.textContent = 'Press again to quit';
  quit.classList.add('danger');
  setTimeout(() => {
    quit.textContent = 'Quit to title';
    quit.classList.remove('danger');
  }, CONFIRM_MS);
}
/** Start over asks the same way: the world that is kept goes with it. */
function newWorldPressed(event) {
  const now = performance.now(), node = event.currentTarget;
  if (now - newAt < CONFIRM_MS) {
    newAt = -1e9;
    emit('cmd:brief', 'world');
    return;
  }
  newAt = now;
  node.textContent = 'Press again: all three fronts begin anew';
  node.classList.add('danger');
  setTimeout(() => {
    node.textContent = 'Start over';
    node.classList.remove('danger');
  }, CONFIRM_MS);
}
/** How this front stands and the others, for the pause menu and after a loss. */
function warRows(sim) {
  const end = endHere(sim.front);
  if (!end) return [];
  return [...balanceLines(end.here), ...end.war.fronts.filter(front => front !== end.here).map(front => [capital(frontName(front.id)), capital(standWords(front)), front.balance <= -50])];
}
/** The pause menu of the endless world, which is also what Continue opens on: where things stand. */
function renderStand() {
  const { sim } = game;
  setMenu('Paused · ' + whenLine(sim.front, sim.hour), 'The front', [
    el('div', 'menu-actions', [
      button('Resume', 'primary', () => emit('cmd:resume')),
      button('Map', '', () => emit('cmd:map')),
      button(`Rewind ${REWIND.SECONDS} s`, '', () => emit('cmd:rewind'), { disabled: !rewindOnOffer() }),
    ]),
    el('p', 'lead', sim.mission.objectives[0].text + '.'),
    el('div', 'facts', [...warRows(sim), ...standLines(sim), ...dayLines(sim)].map(([name, value]) => fact(name, value))),
  ], [
    button('Settings', '', () => openSheet('settings')),
    button('How to fly', '', () => openSheet('howto')),
    button('Quit to title', '', quitPressed),
  ]);
}
function renderPause() {
  if (game.sim && game.sim.front) { renderStand(); return; }
  const mission = missionById(game.missionId);
  const objectives = game.sim && game.sim.mission ? game.sim.mission.objectives : [];
  const lines = objectives.map(item => fact(item.text, item.done ? '✓' : item.failed ? '✗' : '·'));
  setMenu('Paused', mission ? mission.title : 'Flight menu', [
    el('div', 'menu-actions', [
      button('Resume', 'primary', () => emit('cmd:resume')),
      button('Map', '', () => emit('cmd:map')),
      button(`Rewind ${REWIND.SECONDS} s`, '', () => emit('cmd:rewind'), { disabled: !rewindOnOffer() }),
    ]),
    el('div', 'facts', lines),
  ], [
    button('Settings', '', () => openSheet('settings')),
    button('How to fly', '', () => openSheet('howto')),
    button('Restart', '', () => emit('cmd:restart')),
    button('Quit to title', '', quitPressed),
  ]);
}
const back = text => [button(text, 'primary', closeSheet)];
function installBody(help) {
  const steps = el('ol', 'steps');
  for (const step of help.steps) {
    const item = el('li');
    item.innerHTML = step;                                  // our own words (model/install.js), with <b> in them
    steps.appendChild(item);
  }
  const body = [el('p', 'lead', `An iPhone keeps this in ${help.browser}'s own menu, not on the page:`), steps];
  if (help.note) {
    const note = el('p', 'lead');
    note.innerHTML = help.note;
    body.push(note);
  }
  return body;
}
function renderPage(page) {
  if (page === 'pause') renderPause();
  else if (page === 'settings') setMenu('Shahed Hunter', 'Settings', [versionRow(), ...SETTINGS.filter(item => IS_TOUCH || !item.touchOnly).map(settingRow)], back('Done'));
  else if (page === 'howto') setMenu('How to fly', '', helpBody(closeSheet, CREDITS), [], true, true);
  else if (page === 'install' && installHelp) setMenu('Full screen, and with no internet', 'Add to Home Screen', installBody(installHelp), back('Got it'));
}
/** The page #menu should show now: a sheet, or the pause menu while the flight stands still and the map is not up. */
function pageWanted() {
  if (sheet) return sheet;
  return game.mode === 'flight' && game.paused && !isMapOpen() ? 'pause' : '';
}

/* ---------- debrief ---------- */
const LOST_HELI = {
  crashed: 'You flew into the ground.',
  ditched: 'You came down in the water.',
  ground: 'You hit the ground too hard.',
  gun: 'Shot down by gunfire.',
  blast: 'You were too close when a warhead went off.',
  fpv: 'A small drone caught you standing. Near the front, rearm and leave at once.',
  strike: 'A missile strike caught you on the ground.',
  shell: 'Howitzer shells caught you on the ground.',
  samRadar: 'A radar-guided missile hit you. Flares do nothing against those: get low.',
  samIr: 'A heat-seeking missile hit you. Throw flares as soon as the warning sounds.',
  r60ru: 'An R-60 fired from a drone or a helicopter hit you. Flares work against those.',
  ka52: 'Their Ka-52 attack helicopter shot you down. Throw flares at its missiles, and fire yours before it is close.',
  tree: 'The rotor blades broke up in the trees.',
  roof: 'You came down on a roof once too often.',
};
const FROM_GROUND = {
  samRadar: 'A radar missile from the ground hit you, not a drone. Flares do nothing against those: fly low.',
  samIr: 'A missile team on the ground hit you, not a drone. Throw flares as soon as the warning sounds.',
  gun: 'Guns on the ground shot you down, not a drone.',
};
function endLine(result, reason) {
  const sim = game.sim;
  if (result === 'won' && sim && sim.mission.night) return ['Home again', sim.leaks ? 'The sky is empty, but not everything was stopped.' : 'Nothing got through tonight.'];
  if (result === 'won') return ['Mission complete', 'Everything done, and home on the pad.'];
  if (reason === 'heli' && sim && sim.heli.cause === 'ditched' && sim.heli.fuelL <= 0) return ['Helicopter lost', 'The tanks ran dry over water, where no fuel truck can come.'];
  if (reason === 'heli' && sim && sim.front && FROM_GROUND[sim.heli.cause]) {
    const behind = game.map.isOccupied(sim.heli.x, sim.heli.z);
    return ['Helicopter lost', `${FROM_GROUND[sim.heli.cause]} ${behind ? 'You were behind the front: the drones come over to our side by themselves, meet them there.' : 'The front was near: stay a few kilometres back.'}`];
  }
  if (reason === 'heli') return ['Helicopter lost', (sim && (solidLine(sim.heli, sim.assets) || LOST_HELI[sim.heli.cause])) || 'You were shot down.'];
  if (reason === 'front') return ['Out of fuel', 'The tanks ran dry behind the enemy’s front, where no fuel truck can come.'];
  if (reason === 'asset') {
    const gone = sim && sim.assets.find(asset => asset.hp <= 0);
    if (gone && gone.by === 'own') return ['Mission failed', 'Your own fire destroyed ' + gone.name + '.'];
    return ['Mission failed', (gone ? gone.name : 'A place you were defending') + ' was destroyed.'];
  }
  if (reason === 'assets') return ['The night is over', 'Three of the places you were guarding are gone.'];
  if (reason === 'strike') return ['Mission failed', 'The spotter called in a missile strike on the base.'];
  if (reason === 'through') return ['Mission failed', 'More drones got past you than you shot down.'];
  if (reason === 'boats') return ['Mission failed', 'Too many boats landed their troops.'];
  if (reason === 'convoy') return ['Mission failed', 'The convoy got through.'];
  return ['Mission failed', ''];
}
// what was fired, as [sim time, kind], kept here because the simulation counts only the total. After a rewind the
// entries later than the moment flown on from are dropped, and a new sortie, which starts at zero, drops them all
let fired = [];
function forgetLater() {
  const now = game.sim ? game.sim.t : 0;
  fired = fired.filter(([t]) => t <= now);
}
const firedOf = kind => fired.reduce((sum, item) => sum + (item[1] === kind ? 1 : 0), 0);
/** The endless world after a loss: nothing is over. Go back half a minute, or take the next helicopter. */
function renderLoss(sim) {
  const { front } = sim, [title, line] = endLine('lost', front.down), hours = hoursToSpare(front);
  const next = front.spares > 1 ? `There are ${front.spares} helicopters in reserve. The next one waits at the nearest base.`
    : front.spares === 1 ? 'There is one helicopter in reserve. It waits at the nearest base.'
    : `None is in reserve. Take a new one and the clock moves on to when it comes, about ${Math.ceil(hours) === 1 ? 'an hour' : Math.ceil(hours) + ' hours'} later.`;
  $('#dbEyebrow').textContent = 'The front · ' + whenLine(front, sim.hour);
  $('#dbEyebrow').className = 'eyebrow bad';
  $('#dbTitle').textContent = title;
  fill($('#dbBody'), [line ? el('p', 'lead', line) : null, el('p', 'lead', next), el('div', 'facts', [...warRows(sim), ...standLines(sim), ...dayLines(sim)].map(([name, value]) => fact(name, value)))]);
  $('#dbBody').scrollTop = 0;
  $('#dbRewind').hidden = !rewindOnOffer();
  $('#dbRewind').classList.remove('primary');
  $('#dbHeli').classList.add('primary');
  $('#dbMissions').classList.remove('primary');
  $('#dbMissions').textContent = 'Quit to title';
}
/** A front is won or has fallen, and maybe the war with it: there is no going back. */
function renderEnd(sim) {
  const { here, war, over } = endHere(sim.front), won = over.side === 'us', all = Boolean(war.over), name = capital(frontName(here.id));
  const left = war.fronts.filter(front => !front.over).map(front => frontName(front.id)).join(' and ');
  $('#dbEyebrow').textContent = `The front · day ${warDay(over.at)}`;
  $('#dbEyebrow').className = 'eyebrow ' + (won ? 'good' : 'bad');
  $('#dbTitle').textContent = all ? (won ? 'The war is won' : 'The war is lost') : won ? `${name} is won` : `${name} has fallen`;
  const line = all ? (won ? 'Two fronts of three are won, and they have nothing left to send. The line stays where it is, and the nights are quiet.' : 'Two fronts of three have fallen, and there is nobody left to hold the last one.')
    : won ? `They have nothing left here. Our men go where they are needed now: ${left}.` : `Our side could hold no longer. What is left of it goes to ${left}, and so do their men. If one more front falls, the war is lost.`;
  const kills = Object.values(sim.kills).reduce((sum, n) => sum + n, 0);
  fill($('#dbBody'), [el('p', 'lead', line), el('div', 'facts', [
    ...war.fronts.map(front => fact(capital(frontName(front.id)), capital(standWords(front)) + (front.over ? `, day ${warDay(front.over.at)}` : ''))),
    ...balanceLines({ ...here, over }).map(([label, value]) => fact(label, value)),
    fact('Your kills on this front', fmt(kills)), fact('Helicopters lost', String(sim.front.lost)),
  ])]);
  $('#dbBody').scrollTop = 0;
  $('#dbRewind').hidden = $('#dbHeli').hidden = true;
  $('#dbAgain').hidden = !all;
  $('#dbAgain').textContent = 'New war';
  $('#dbAgain').classList.toggle('primary', all);
  $('#dbMissions').classList.toggle('primary', !all);
  $('#dbMissions').textContent = all ? 'Quit to title' : 'To the other fronts';
}
function renderDebrief() {
  const sim = game.sim;
  if (!sim) return;
  if (isOver(sim.front)) { renderEnd(sim); return; }
  $('#dbAgain').textContent = 'Fly again';
  $('#dbHeli').hidden = !sim.front;
  $('#dbAgain').hidden = Boolean(sim.front);
  if (sim.front) { renderLoss(sim); return; }
  const mission = sim.mission || {};
  const result = mission.result || (lastEnd && lastEnd.result) || 'lost';
  const reason = mission.reason || (lastEnd && lastEnd.reason) || (sim.heli.alive ? '' : 'heli');
  const won = result === 'won';
  const [title, line] = endLine(result, reason);
  const spec = missionById(mission.id || game.missionId);
  const eyebrow = $('#dbEyebrow');
  eyebrow.textContent = (spec ? spec.title + ' · ' : '') + (won ? 'won' : 'lost');
  eyebrow.className = 'eyebrow ' + (won ? 'good' : 'bad');
  $('#dbTitle').textContent = title;

  const facts = [fact('Score', fmt(sim.score), true)];
  if (mission.night) facts.push(...campaignFacts(sim));
  const kinds = Object.keys(sim.kills).filter(kind => sim.kills[kind] > 0).sort((a, b) => sim.kills[b] - sim.kills[a]);
  if (!kinds.length) facts.push(fact('Kills', 'none'));
  for (const kind of kinds) facts.push(fact(kindName(kind), '× ' + sim.kills[kind]));
  if (sim.wing && sim.wing.kills > 0) facts.push(fact('Your wingman', '× ' + sim.wing.kills));
  facts.push(fact('Drones that got through', String(sim.leaks || 0)));
  const missiles = firedOf('r60') + firedOf('shturm'), rockets = firedOf('s8');
  facts.push(fact('Gun rounds fired', fmt(Math.max(0, sim.shotsFired - missiles - rockets))));
  facts.push(fact('Missiles fired', missiles ? `${firedOf('r60')} R-60 · ${firedOf('shturm')} Shturm` : 'none'));
  facts.push(fact('Rockets fired', rockets ? String(rockets) : 'none'));
  facts.push(fact('Time in the air', fmtClock(mission.t || sim.t)));
  fill($('#dbBody'), [line ? el('p', 'lead', line) : null, el('div', 'facts', facts)]);
  $('#dbBody').scrollTop = 0;

  const canRewind = rewindOnOffer();
  $('#dbRewind').hidden = !canRewind;
  $('#dbRewind').classList.toggle('primary', !won && canRewind);
  $('#dbAgain').classList.toggle('primary', !won && !canRewind);
  $('#dbMissions').classList.toggle('primary', won);
  $('#dbAgain').hidden = !!mission.night;
  $('#dbMissions').textContent = mission.night ? 'Continue' : 'Missions';
}

/* ---------- the replay bar ---------- */
const bar = { share: -1, tenths: NaN, playing: null, pointer: null };
export function seekReplay(t) {
  const replay = game.replay;
  emit('cmd:replay-seek', Math.min(replay.to, Math.max(replay.from, t)));
}
/** Play or pause. Played to its end, it starts again from the beginning. */
export function toggleReplay() {
  const replay = game.replay;
  if (!replay.playing && replay.t >= replay.to - AT_END_S) seekReplay(replay.from);
  replay.playing = !replay.playing;
}
function leaveReplay() { emit('cmd:replay-back'); }
function scrubTo(clientX) {
  const box = $('#rpTrack').getBoundingClientRect();
  const share = Math.min(1, Math.max(0, (clientX - box.left) / Math.max(1, box.width)));
  seekReplay(game.replay.from + share * (game.replay.to - game.replay.from));
}
function wireReplayBar() {
  const track = $('#rpTrack');
  track.addEventListener('pointerdown', event => {
    bar.pointer = event.pointerId;
    game.replay.playing = false;
    try { track.setPointerCapture(event.pointerId); } catch (error) { /* already gone */ }
    scrubTo(event.clientX);
  });
  track.addEventListener('pointermove', event => { if (event.pointerId === bar.pointer) scrubTo(event.clientX); });
  const end = event => { if (event.pointerId === bar.pointer) bar.pointer = null; };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);
  // the keyboard's play, seek and take-over keys are ui/input.js's: a button left in focus must not double them
  const act = (selector, action) => $(selector).addEventListener('click', event => {
    event.currentTarget.blur();
    action();
  });
  act('#rpPlay', toggleReplay);
  act('#rpTake', () => emit('cmd:takeover'));
  act('#rpBack', leaveReplay);
}
function syncReplayBar() {
  const replay = game.replay;
  const length = replay.to - replay.from;
  const share = length > 0 ? Math.round((replay.t - replay.from) / length * 1000) / 10 : 100;
  if (share !== bar.share) {
    bar.share = share;
    $('#rpFill').style.width = share + '%';
    $('#rpKnob').style.left = share + '%';
  }
  const tenths = Math.round((replay.to - replay.t) * 10);
  if (tenths !== bar.tenths) {
    bar.tenths = tenths;
    const words = '−' + (tenths / 10).toFixed(1) + ' s';
    $('#rpTime').textContent = words;
    $('#rpTrack').setAttribute('aria-valuetext', words);
  }
  if (replay.playing !== bar.playing) {
    bar.playing = replay.playing;
    $('#rpPlay').textContent = replay.playing ? 'Pause' : 'Play';
  }
}

/* ---------- which screen is up ---------- */
function focusFirst(root) {
  if (IS_TOUCH) return;
  const first = root.querySelector('.btn.primary, .mission, .btn');
  if (first) first.focus({ preventScroll: true });
}
function show(selector, visible) {
  const node = $(selector);
  if (node.hidden === !visible) return;
  node.hidden = !visible;
  if (visible) focusFirst(node);
}
function refreshScreens() {
  const onGround = mode !== 'flight' && mode !== 'replay';
  if (!onGround) listOpen = false;
  if (mode === 'title') refreshTitle();
  if (onGround && listOpen) renderMissions();
  const inCampaign = mode === 'briefing' && !listOpen && (briefId || game.missionId) === 'campaign';
  if (mode === 'briefing' && !listOpen && !inCampaign) renderBriefing(briefId || game.missionId);
  if (mode === 'debrief' && !listOpen) renderDebrief();
  show('#title', mode === 'title' && !listOpen);
  show('#missions', onGround && listOpen);
  show('#briefing', mode === 'briefing' && !listOpen && !inCampaign);
  show('#campaign', inCampaign);
  if (inCampaign) renderCampaign();
  show('#debrief', mode === 'debrief' && !listOpen);
  show('#replaybar', mode === 'replay');
  syncMenu();
}
/** Every frame (ui/input.js calls it): opens and closes the pause menu and its sheets, and moves the replay bar. */
export function syncMenu() {
  const page = pageWanted();
  if (page !== shownPage) {
    if (shownPage === 'howto') helpHidden();
    shownPage = page;
    if (page) renderPage(page);
    $('#menu').hidden = !page;
    if (page === 'howto') helpShown();                      // its pictures can be painted only once the sheet is on the page
    if (page) focusFirst($('#menu'));
  }
  if (game.mode === 'replay') syncReplayBar();
}
/** Esc: one step back out of whatever screen is up. Returns false when there is none (the flight itself). */
export function menuBack() {
  if (sheet) closeSheet();
  else if (shownPage === 'pause') emit('cmd:resume');
  else if (mode === 'replay') leaveReplay();
  else if (listOpen) closeList();
  else if (mode === 'briefing') leaveBriefing();
  else return mode !== 'flight';
  return true;
}
/** Back from a briefing: to the list it was chosen from, or to the title. */
function leaveBriefing() {
  emit(['campaign', 'world'].includes(briefId || game.missionId) ? 'cmd:title' : 'cmd:missions');
}
function closeList() {
  listOpen = false;
  if (mode === 'debrief') refreshScreens();                 // the list was opened over the debrief: back to it
  else {
    emit('cmd:title');
    refreshScreens();
  }
}

/** An iPhone's way of putting the game on the Home Screen: `help` is { browser, steps: [html], note }. */
export function showInstall(help) {
  installHelp = help;
  shownPage = '';
  openSheet('install');
}
export function showHowTo() { openSheet('howto'); }

/* ---------- loading and fatal ---------- */
/** The progress line while the map pictures load: share 0..1, and what is being done. */
export function setLoading(share, text) {
  $('#loading').hidden = false;
  $('#ldFill').style.width = Math.round(Math.min(1, Math.max(0, share)) * 100) + '%';
  if (text) $('#ldText').textContent = text;
}
export function hideLoading() { $('#loading').hidden = true; }
/** The game cannot run here. Without `text` the page's own words stay (no WebGL). */
export function showFatal(text, away) {
  if (text) $('#fatalText').textContent = text;
  // a front whose map is not there: the first one always is
  if (away && current().id !== FRONTS[0].id) {
    const back = el('button', 'btn primary', `Open ${FRONTS[0].label}`);
    back.addEventListener('click', () => openFront(FRONTS[0].id));
    $('#fatal').append(back);
  }
  $('#loading').hidden = true;
  $('#fatal').hidden = false;
}

export function initMenu() {
  mode = game.mode;
  renderFronts(null);
  keepFronts(renderFronts);
  $('#tFly').hidden = !sorties.length;
  $('#title .eyebrow').textContent = 'Mi-24V · ' + WORDS.cities;
  $('#title .lede').textContent = WORDS.lede;
  $('#tFly').addEventListener('click', () => emit('cmd:missions'));
  $('#tHow').addEventListener('click', () => openSheet('howto'));
  $('#tSettings').addEventListener('click', () => openSheet('settings'));
  $('#msBack').addEventListener('click', closeList);
  $('#brGo').addEventListener('click', () => emit('cmd:start', briefId || game.missionId));
  $('#brBack').addEventListener('click', leaveBriefing);
  $('#dbRewind').textContent = `Rewind ${REWIND.SECONDS} s`;
  $('#dbRewind').addEventListener('click', () => emit('cmd:rewind'));
  $('#dbAgain').addEventListener('click', () => emit(game.sim && isOver(game.sim.front) ? 'cmd:new-war' : 'cmd:restart'));
  $('#dbMissions').addEventListener('click', () => emit(game.missionId === 'campaign' ? 'cmd:campaign-next' : game.missionId === 'world' ? 'cmd:title' : 'cmd:missions'));
  $('#dbHeli').addEventListener('click', () => emit('cmd:new-heli'));
  $('#tWorld').addEventListener('click', () => (game.world && !(game.war && game.war.over) ? emit('cmd:world') : emit('cmd:brief', 'world')));
  $('#tWorldNew').addEventListener('click', newWorldPressed);
  if (missionById('campaign')) initCampaign();
  wireReplayBar();

  on('mode', next => {
    mode = next;
    sheet = '';
    if (next === 'flight') forgetLater();
    refreshScreens();
  });
  on('paused', syncMenu);
  on('sim', event => {
    if (event.type === 'end') lastEnd = event;
    else if (event.type === 'launch' && event.owner === -1 && !game.sim.front) fired.push([game.sim ? game.sim.t : 0, event.kind]);
  });
  // these three say which list or briefing is meant, whatever order the listeners run in
  on('cmd:missions', () => {
    if (!sorties.length) return;
    listOpen = true;
    refreshScreens();
  });
  on('cmd:brief', id => {
    listOpen = false;
    briefId = id;
    refreshScreens();
  });
  on('cmd:start', () => {
    listOpen = false;
    lastEnd = null;
  });
  refreshScreens();
}
