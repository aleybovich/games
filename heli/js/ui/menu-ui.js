// Every screen that is not the flight view or the map: title, mission list, briefing, pause, settings, how to fly,
// debrief, the replay bar, loading and "cannot run here". A screen never changes the game: it emits a `cmd:...` on
// the bus and game/flow.js does it. Which screen is up is worked out from the game's own state (`game.mode`,
// `game.paused`, whether the map is open), so no order of events can leave two of them up, or none.
import { IS_TOUCH } from '../engine/gfx.js';
import { AIR, GROUND, HELI, LOAD, REWIND } from '../model/config.js';
import { totalKills, DEFAULT_SETTINGS } from '../model/career.js';
import { MISSIONS, missionById } from '../model/missions.js';
import { BASES } from '../model/places.js';
import { span } from '../model/rewind.js';
import { levelWords } from '../model/quality-levels.js';
import { game } from '../game/state.js';
import { on, emit } from '../game/bus.js';
import { $, el, fill, fmt, fmtClock } from './dom.js';
import { isMapOpen } from './map-ui.js';

const CONFIRM_MS = 3500;             // how long "press again" waits
const MIN_REWIND_S = 1;              // less history than this is not worth a replay
const AT_END_S = 0.05;

let mode = 'title';
let listOpen = false;                // the mission list is up (over the title or the debrief)
let sheet = '';                      // 'settings' | 'howto' | 'install': opened over the title or the pause menu
let shownPage = '';                  // what #menu holds now
let briefId = null;
let installHelp = null;
let lastEnd = null;                  // the last `end` event
let quitAt = -1e9;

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
  if ((game.mode !== 'flight' && game.mode !== 'debrief') || !game.history) return false;
  const kept = span(game.history);
  return !!kept && kept.to - kept.from >= MIN_REWIND_S;
}

/* ---------- title ---------- */
function refreshTitle() {
  const career = game.career;
  const kills = career ? totalKills(career) : 0;
  const line = $('#tKills');
  line.hidden = !kills;
  if (kills) line.textContent = `${fmt(kills)} ${kills === 1 ? 'kill' : 'kills'} painted on the nose · ${fmt(career.sorties)} ${career.sorties === 1 ? 'sortie' : 'sorties'}`;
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
  fill($('#msList'), MISSIONS.map(missionRow));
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
  { key: 'sound', name: 'Sound', choices: [[true, 'On'], [false, 'Off']] },
  { key: 'threats', name: 'Air defence and armed drones', note: 'Off: nothing shoots back. Easy: shorter reach and more time to react. Real: full ranges.', choices: [['off', 'Off'], ['easy', 'Easy'], ['real', 'Real']] },
  { key: 'fuel', name: 'Fuel', note: 'Off: the tank stays full. Game: burns three times as fast as in life. Real: as in life.', choices: [['off', 'Off'], ['game', 'Game'], ['real', 'Real']] },
  { key: 'aim', name: 'Aim help', note: 'Full: the nearest threat is picked for you and rockets are led onto it. Light: you pick targets yourself and rockets fly straight along the nose.', choices: [['full', 'Full'], ['light', 'Light']] },
  { key: 'invert', name: 'Stick', note: 'Normal: push up to speed up. Inverted: pull down to speed up.', choices: [[false, 'Normal'], [true, 'Inverted']] },
  { key: 'leftHand', name: 'Buttons', note: 'Which thumb has the weapons. The other one climbs and descends.', touchOnly: true, choices: [[false, 'Right-handed'], [true, 'Left-handed']] },
  { key: 'perf', name: 'Frame rate read-out', note: 'Shows frames a second and what the picture is set to, small, on the flight screen. For telling us how the game runs on your device.', choices: [[false, 'Off'], [true, 'On']] },
];
/** What the Graphics setting does, and the level of the picture in use right now (game/quality.js). */
function graphicsNote() {
  const words = 'Auto finds the sharpest picture this device draws smoothly, and keeps checking as you fly. High and Low hold it to the top or the bottom of the range.';
  const picture = game.picture;
  if (!picture) return words;
  const step = picture.governor.level;
  return `${words} Now: level ${step + 1} of ${picture.ladder.length} (${levelWords(picture.ladder[step])}).`;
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

/* ---------- how to fly ---------- */
// a word between square brackets is drawn as a key or a button
function withKeys(text) {
  return text.split(/\[([^\]]+)\]/).map((part, i) => (i % 2 ? el('kbd', '', part) : part));
}
const HOW_TOUCH = [
  ['The stick', 'Put a thumb down anywhere on the view and drag: the stick appears under it. Left and right turn, up speeds up, down slows down. Let go and it holds the speed you had. It turns tighter the slower it flies: slow down to come round fast.'],
  ['Climb and descend', 'Hold [▲] or [▼]. Let go and it holds the height. To take off, hold [▲] once the rotor is up to speed.'],
  ['The gun', 'Hold [Gun]. The turret follows your target and aims ahead of it. Good inside 1.6 km; it overheats after about four seconds, so fire in bursts.'],
  ['Missiles', 'Point the nose near the target, wait for LOCK, tap [Msl]. The right one is chosen for you: an R-60 for anything that flies, a Shturm for ground and sea targets. Keep a Shturm\'s target in front of you until it hits.'],
  ['Rockets', '[Rkt] fires a pair, unguided. They have two uses. On the ground and the water they fall where the amber ring is: boats, trucks, launchers. Against a drone, mark it, get behind it (or meet it head-on), about level with it, 200 m to 1.2 km away, nose on it: the amber ring comes up on the drone and [Rkt] lights, and a pair fired then will probably bring it down. No ring on the drone, no hit. A jet drone has to be inside about 500 m and can take several pairs; leave a cruise missile to the R-60. With Light aim help no ring comes up on a drone and rockets fly straight along the nose.'],
  ['Targets', 'The nearest threat is picked for you. [Tgt] takes the next one.'],
  ['Flares', 'A red MISSILE warning: tap [Flr] and turn. Flares fool heat seekers, not radar missiles.'],
  ['Radar', 'RADAR means you are being looked at, RADAR LOCK that a missile is coming. Get down below about 25 metres, or put a hill or a bank between you.'],
  ['Landing and rearming', 'Within 2.5 km of a base a [Land] button appears: tap it and the helicopter lands itself. Half a minute on the pad puts back weapons, fuel and hull.'],
  ['The map', 'Tap the round radar scope, or [Map] under it, for the map: contacts, bases and air defence. Tap one to steer to it. The small button beside [Map] changes the scope\'s range.'],
  ['Long legs', 'With no enemy near, [Time ×4] runs the clock four times as fast. It stops by itself when something comes up.'],
  ['Hit or crashed?', 'Tap [Rewind 30 s] to watch what happened, then take over at any moment and fly on from there.'],
];
const HOW_KEYS = [
  ['The stick', 'Arrow keys or [W] [A] [S] [D]: left and right turn, up speeds up, down slows down. Or press the mouse on the view and drag. Let go and it holds the speed you had. It turns tighter the slower it flies: slow down to come round fast.'],
  ['Climb and descend', '[R] or [PgUp] climbs, [F] or [PgDn] descends. Let go and it holds the height. To take off, hold [R] once the rotor is up to speed.'],
  ['The gun', 'Hold [Space]. The turret follows your target and aims ahead of it. Good inside 1.6 km; it overheats after about four seconds, so fire in bursts.'],
  ['Missiles', 'Point the nose near the target, wait for LOCK, press [M] or [Enter]. The right one is chosen for you: an R-60 for anything that flies, a Shturm for ground and sea targets. Keep a Shturm\'s target in front of you until it hits.'],
  ['Rockets', '[G] fires a pair, unguided. They have two uses. On the ground and the water they fall where the amber ring is: boats, trucks, launchers. Against a drone, mark it, get behind it (or meet it head-on), about level with it, 200 m to 1.2 km away, nose on it: the amber ring comes up on the drone, and a pair fired then will probably bring it down. No ring on the drone, no hit. A jet drone has to be inside about 500 m and can take several pairs; leave a cruise missile to the R-60. With Light aim help no ring comes up on a drone and rockets fly straight along the nose.'],
  ['Targets', 'The nearest threat is picked for you. [T] or [Tab] takes the next one.'],
  ['Flares', 'A red MISSILE warning: press [X] and turn. Flares fool heat seekers, not radar missiles.'],
  ['Radar', 'RADAR means you are being looked at, RADAR LOCK that a missile is coming. Get down below about 25 metres, or put a hill or a bank between you.'],
  ['Landing and rearming', 'Within 2.5 km of a base press [L] and the helicopter lands itself. Half a minute on the pad puts back weapons, fuel and hull.'],
  ['The map', '[N], or a click on the radar scope, shows contacts, bases and air defence. Click one to steer to it. [Z] changes the range of the radar scope, [V] the view.'],
  ['Long legs', 'With no enemy near, [C] runs the clock four times as fast. It stops by itself when something comes up.'],
  ['Hit or crashed?', '[Backspace] shows the last 30 seconds. Take over at any moment and fly on from there.'],
  ['Pause', '[Esc] or [P].'],
];
// the licences of the map data ask for these words
const CREDITS = 'Real map: elevation from Mapzen / Tilezen terrain tiles (SRTM, GMTED2010, ETOPO1). Land cover © ESA WorldCover project 2021, '
  + 'contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium, CC BY 4.0. Front line of 24 December 2026 '
  + 'from DeepStateMap. Roads and railways from Natural Earth. Where air defence stands is invented for the game.';
function howToBody() {
  const blocks = (IS_TOUCH ? HOW_TOUCH : HOW_KEYS).map(([title, text]) => el('section', '', [el('h3', '', title), el('p', '', withKeys(text))]));
  return [
    el('p', 'lead', 'Get behind a drone, fire from 300 to 800 metres, and stay more than 150 metres off: its warhead goes off when it dies.'),
    el('div', 'howto', blocks),
    el('p', 'note', CREDITS),
  ];
}

/* ---------- the #menu panel: pause, and the sheets over it ---------- */
function setMenu(eyebrow, title, body, foot, wide) {
  $('#menuPanel').classList.toggle('wide', !!wide);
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
function renderPause() {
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
  else if (page === 'settings') setMenu('Shahed Hunter', 'Settings', SETTINGS.filter(item => IS_TOUCH || !item.touchOnly).map(settingRow), back('Done'));
  else if (page === 'howto') setMenu('Flight school', 'How to fly', howToBody(), back('Got it'), true);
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
  strike: 'A missile strike caught you on the ground.',
  samRadar: 'A radar-guided missile hit you. Flares do nothing against those: get low.',
  samIr: 'A heat-seeking missile hit you. Throw flares as soon as the warning sounds.',
  r60ru: 'An R-60 fired from a drone or a helicopter hit you. Flares work against those.',
};
function endLine(result, reason) {
  const sim = game.sim;
  if (result === 'won') return ['Mission complete', 'Everything done, and home on the pad.'];
  if (reason === 'heli') return ['Helicopter lost', (sim && LOST_HELI[sim.heli.cause]) || 'You were shot down.'];
  if (reason === 'fuel') return ['Out of fuel', 'The tanks ran dry away from a base.'];
  if (reason === 'asset') {
    const gone = sim && sim.assets.find(asset => asset.hp <= 0);
    return ['Mission failed', (gone ? gone.name : 'A place you were defending') + ' was destroyed.'];
  }
  if (reason === 'assets') return ['The night is over', 'Three of the places you were guarding are gone.'];
  if (reason === 'strike') return ['Mission failed', 'The spotter called in a missile strike on the base.'];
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
function renderDebrief() {
  const sim = game.sim;
  if (!sim) return;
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
  const kinds = Object.keys(sim.kills).filter(kind => sim.kills[kind] > 0).sort((a, b) => sim.kills[b] - sim.kills[a]);
  if (!kinds.length) facts.push(fact('Kills', 'none'));
  for (const kind of kinds) facts.push(fact(kindName(kind), '× ' + sim.kills[kind]));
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
  if (mode === 'briefing' && !listOpen) renderBriefing(briefId || game.missionId);
  if (mode === 'debrief' && !listOpen) renderDebrief();
  show('#title', mode === 'title' && !listOpen);
  show('#missions', onGround && listOpen);
  show('#briefing', mode === 'briefing' && !listOpen);
  show('#debrief', mode === 'debrief' && !listOpen);
  show('#replaybar', mode === 'replay');
  syncMenu();
}
/** Every frame (ui/input.js calls it): opens and closes the pause menu and its sheets, and moves the replay bar. */
export function syncMenu() {
  const page = pageWanted();
  if (page !== shownPage) {
    shownPage = page;
    if (page) renderPage(page);
    $('#menu').hidden = !page;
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
  else if (mode === 'briefing') emit('cmd:missions');
  else return mode !== 'flight';
  return true;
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
export function showFatal(text) {
  if (text) $('#fatalText').textContent = text;
  $('#loading').hidden = true;
  $('#fatal').hidden = false;
}

export function initMenu() {
  mode = game.mode;
  $('#tFly').addEventListener('click', () => emit('cmd:missions'));
  $('#tHow').addEventListener('click', () => openSheet('howto'));
  $('#tSettings').addEventListener('click', () => openSheet('settings'));
  $('#msBack').addEventListener('click', closeList);
  $('#brGo').addEventListener('click', () => emit('cmd:start', briefId || game.missionId));
  $('#brBack').addEventListener('click', () => emit('cmd:missions'));
  $('#dbRewind').textContent = `Rewind ${REWIND.SECONDS} s`;
  $('#dbRewind').addEventListener('click', () => emit('cmd:rewind'));
  $('#dbAgain').addEventListener('click', () => emit('cmd:restart'));
  $('#dbMissions').addEventListener('click', () => emit('cmd:missions'));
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
    else if (event.type === 'launch' && event.owner === -1) fired.push([game.sim ? game.sim.t : 0, event.kind]);
  });
  // these three say which list or briefing is meant, whatever order the listeners run in
  on('cmd:missions', () => {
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
