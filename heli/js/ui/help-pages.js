// What the help says: its pages, the pictures on them (each a scene of ui/help-scenes.js with numbered callouts) and
// every sentence. Pure data and words, no DOM.
//
// NO NUMBER IS TYPED INTO A SENTENCE. A figure is written as {name} and filled from `helpFacts()`, which works every
// one out from the game's constants and rules (model/config.js, model/weapon-facts.js), so the help stays true when
// a constant changes; tests/unit/help.test.js fails on a digit in the words. A word between square brackets is
// drawn as a key or a button.
//
// Where a callout points is said by what the thing is, never in pixels:
//   { box: [names] }            boxes of the flight layout (model/hud-layout.js), together
//   { thing: id, pick, colour } the mark the HUD drew on a thing of the scene; pick 'inner' | 'outer' and colour choose
//                               among marks drawn round the same point (the bracket inside the lock's diamond)
//   { mark: name }              'nose' 'path' 'lead' (the gun's circle) 'ring' (the rockets') 'threat' (the ring of bearings)
//   { rung: degrees }           a line of the pitch ladder
//   { words: text, near: id }   words the HUD wrote, by how they start
//   { arrow: id }               the arrow to a thing that is out of view
//   { press: true }             the button (or key) the picture says to press
//   { stick: true }             the stick under the thumb
// A callout with `only: 'touch'` or `only: 'keys'` is for those players alone.
import { WORDS } from '../model/words.js';
import { AAM, AIR, ATGM, AUTOLAND, BASE, DRONE as DRONES, FLARE, FLARES, GUN, HELI, FPV, HUNT, JAM, LOAD, MISSILE, REWIND, ROCKET, SAM, SOLID, TANKER, WORLD } from '../model/config.js';
import {
  gunKillSeconds, gunBurstSeconds, gunCoolSeconds, gunRangeForKill, weaveRangeM, rocketWindow, rocketSpan, blastReachM, radarDuckM,
} from '../model/weapon-facts.js';
import { stagesOf } from '../model/tanker-act.js';
import { missionById } from '../model/missions.js';
import { playTime } from '../model/front-words.js';
import { ASSETS } from '../model/places.js';
import { TREE_MOST_H, TREE_TOP } from '../model/plants.js';

const DEG = Math.PI / 180;
const DRONE = 'geran2', ARMED = 'geran2armed', JET = 'geran3', CRUISE = 'kh101';
const ARMED_MISSIONS = ['odesa-night', 'long-night'];       // where the armed drone flies (model/missions.js)
const QUICK_KILL_S = 2;              // "worth holding the button": the gun brings a drone down within this
const has = kind => ASSETS.some(asset => asset.kind === kind);      // (the help does not speak of what a region has not got)
const KINDS = [['port', 'a port'], ['works', 'a rail yard or a factory'], ['bridge', 'a bridge'], ['power', 'a power plant']].filter(([kind]) => has(kind)).map(([, name]) => name);
const TO_GUARD = KINDS.length > 1 ? KINDS.slice(0, -1).join(', ') + ' or ' + KINDS[KINDS.length - 1] : KINDS[0];      // what Two can be sent to
const GUN_TABLE_SHARES = [0.25, 0.5, 0.75, 1];      // of the gun's reach: the distances its table shows

/* ---------- figures, as words ---------- */
const trim = text => text.replace(/\.0$/, '');
const metres = m => (m >= 1000 ? trim((m / 1000).toFixed(1)) + ' km' : Math.round(m) + ' m');
const degrees = rad => Math.round(rad / DEG) + '°';
const seconds = s => (s < 10 ? trim(s.toFixed(1)) : String(Math.round(s))) + ' s';
const downTo = (value, step) => Math.floor(value / step) * step;
const upTo = (value, step) => Math.ceil(value / step) * step;
const nearest = (value, step) => Math.round(value / step) * step;
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const count = n => NUMBERS[n] || String(n);

/** From the call to the lift, as the words for it: the way of a truck on open ground, and the time its fuel runs. */
function refuelWait() {
  const { flowAt } = stagesOf({ come: { run: TANKER.RUN_M }, go: { run: TANKER.GONE_M }, strides: 6 });
  const minutes = (TANKER.CALL_AFTER_S + flowAt + TANKER.FLOW_S + HELI.ROTOR_SPOOL_S) / 60;
  return minutes < 1.25 ? 'a minute' : minutes < 1.75 ? 'a minute and a half' : 'two minutes';
}
/** Every figure the help prints, by name, as the words to print. */
export function helpFacts() {
  const astern = rocketWindow(DRONE), headOn = rocketWindow(DRONE, true), jet = rocketSpan(JET);
  const weaveM = weaveRangeM(DRONE);
  const facts = {
    drone: AIR[DRONE].name, armed: AIR[ARMED].name, jet: AIR[JET].name, cruise: AIR[CRUISE].name,
    armedMissions: ARMED_MISSIONS.map(missionById).filter(Boolean).map(mission => '“' + mission.title + '”').join(' and '),
    tailReach: metres(DRONES.REAR_MISSILE_RANGE_M), tailCone: degrees(DRONES.REAR_MISSILE_CONE_RAD), tailAim: seconds(DRONES.REAR_MISSILE_AIM_S),
    weaveReach: metres(weaveM),
    gunReach: metres(GUN.RANGE_M),
    gunSide: degrees(GUN.TRAVERSE_RAD), gunUp: degrees(GUN.ELEV_UP_RAD), gunDown: degrees(GUN.ELEV_DOWN_RAD),
    gunBurst: seconds(gunBurstSeconds()), gunCool: seconds(Math.round(gunCoolSeconds())),
    gunQuick: metres(downTo(gunRangeForKill(DRONE, QUICK_KILL_S), 50)), gunQuickTime: count(QUICK_KILL_S) + ' seconds',
    gunOneBurst: metres(downTo(gunRangeForKill(DRONE, gunBurstSeconds()), 50)),
    blast: metres(upTo(blastReachM(DRONE), 10)),
    r60Min: metres(AAM.MIN_RANGE_M), r60Far: metres(AAM.LOCK_RANGE_M[AIR[DRONE].heat]), r60Jet: metres(AAM.LOCK_RANGE_M[AIR[JET].heat]),
    r60Cone: degrees(AAM.LOCK_CONE_RAD), r60Count: count(LOAD.AAM),
    shturmMin: metres(ATGM.MIN_RANGE_M), shturmMax: metres(ATGM.MAX_RANGE_M), shturmCone: degrees(ATGM.TRACK_CONE_RAD), shturmCount: count(LOAD.ATGM),
    rocketSalvo: count(ROCKET.SALVO), rocketLoad: String(LOAD.ROCKETS),
    rocketCone: degrees(MISSILE.ROCKET_ASSIST_CONE_RAD), rocketLevel: degrees(MISSILE.ROCKET_AIR_ELEV_RAD),
    rocketGroundMin: metres(MISSILE.ROCKET_ASSIST_MIN_M), rocketGroundMax: metres(MISSILE.ROCKET_ASSIST_MAX_M),
    // from behind the ring is steady only outside the distance at which the drone starts to weave
    rocketSteady: astern ? metres(Math.max(weaveM, nearest(astern.minM, 50))) : '', rocketAsternFar: astern ? metres(downTo(astern.maxM, 100)) : '',
    rocketHeadOnNear: headOn ? metres(nearest(headOn.minM, 50)) : '', rocketHeadOnFar: headOn ? metres(downTo(headOn.maxM, 100)) : '',
    rocketJet: jet ? metres(downTo(jet.maxM, 100)) : '',
    flareSalvo: count(FLARE.SALVO), flareOdds: count(Math.round(SAM.ir.FLARE_DECOY * 10)) + ' times in ten', flareReach: metres(FLARES.DECOY_RANGE_M),
    radarDuck: metres(downTo(radarDuckM(), 5)),
    lowFuel: Math.round(HELI.LOW_FUEL_L) + ' L',
    floor: metres(HELI.SAFE_FLOOR_M),
    truckWait: refuelWait(),
    landReach: metres(AUTOLAND.RANGE_M), rearm: nearest(BASE.REARM_S, 5) + ' seconds',
    newLauncher: playTime(WORLD.LAUNCHER_H), newDump: playTime(WORLD.DUMP_H), newHelicopter: playTime(WORLD.SPARE_H), repair: playTime(WORLD.REPAIR_H), slowRepair: playTime(WORLD.REPAIR_NO_BRIDGE_H),
    baseShut: playTime(WORLD.SHUT_H), baseShutLong: playTime(WORLD.SHUT_H * WORLD.SHUT_NO_BRIDGE), newBattery: playTime(WORLD.BATTERY_H), newPost: playTime(HUNT.NEW_H), fpvHit: `${FPV.DAMAGE} percent`, jamReach: `${JAM.REACH_M / 1000} km`,
    spares: count(WORLD.SPARES), worldDay: count(Math.round(24 / WORLD.CLOCK)) + ' hours', supply: playTime(WORLD.SUPPLY_H),
    rewind: REWIND.SECONDS + ' seconds', rewindS: REWIND.SECONDS + ' s',
    crownCrash: nearest(SOLID.CROWN_CRASH_MS * 3.6, 5) + ' km/h',
    treeTop: metres(Math.ceil(TREE_MOST_H * Math.max(...TREE_TOP))), rotorWide: metres(Math.round(HELI.ROTOR_RADIUS_M * 2)),
  };
  GUN_TABLE_SHARES.forEach((share, i) => {
    facts['gunAt' + i] = metres(GUN.RANGE_M * share);
    facts['gunTime' + i] = seconds(gunKillSeconds(DRONE, GUN.RANGE_M * share));
    facts['gunWeaveTime' + i] = seconds(gunKillSeconds(DRONE, GUN.RANGE_M * share, true));
  });
  return facts;
}

/** Puts the figures into a sentence. A name that is not a fact is a mistake in the words: it throws. */
export function withFacts(text, facts) {
  return text.replace(/\{(\w+)\}/g, (whole, name) => {
    if (facts[name] === undefined) throw new Error('The help names a figure nobody worked out: ' + name);
    return facts[name];
  });
}

/* ---------- the pages ---------- */
const onDrone = (extra = {}) => ({ thing: 'drone', colour: 'red', pick: 'inner', ...extra });
const lockOn = { thing: 'drone', colour: ['amber', 'red'], pick: 'outer' };

function screenPage(touch) {
  return {
    id: 'screen', tab: 'Screen', title: 'The flight screen',
    blocks: [
      { lead: 'The view is the main thing. What you must read stands round the edges, and nothing ever covers the helicopter.' },
      {
        picture: {
          scene: 'screen', frame: 'screen', label: 'The flight screen with every part numbered',
          callouts: [
            { at: { box: ['status'] }, name: 'Fuel and hull', text: 'Fuel, with the minutes it will last, and how much more damage the helicopter can take. A bar turns amber, then red, as it runs down. Under them: the clock and your score.' },
            { at: { box: ['heading'] }, name: 'Heading', text: 'The compass, with the way you face in the window. A red mark on the strip is where your target is, a blue one the nav point: turn until the mark is in the middle.' },
            { at: { box: ['bView', 'bMenu'] }, name: 'View and menu', text: touch ? '[View] changes between the outside view and the front seat. The three bars pause the game and open the menu.' : '[View] or [V] changes between the outside view and the front seat. [Menu] or [Esc] pauses.' },
            { at: { box: ['log'] }, name: 'The line of words', text: 'What you are here to do. A radio call or a hint takes its place for a few seconds when there is something to say.' },
            { at: { box: ['scope'] }, name: 'Radar scope', text: (touch ? 'You are in the middle, nose up. Red is the enemy, a blue H is a base. Tap it to open the map.' : 'You are in the middle, nose up. Red is the enemy, a blue H is a base. Click it to open the map.') },
            { at: { box: ['range', 'mapTag'] }, name: 'Range and map', text: touch ? 'The left button changes how far the scope sees. [Map] opens the map: tap a base or a contact there and [Fly there] takes you.' : 'The left button, or [Z], changes how far the scope sees. [Map], or [N], opens the map: click a base or a contact there and [Fly there] takes you.' },
            { at: { box: ['wing'] }, name: 'Your wingman', text: (touch ? 'Tap it' : 'Click it, or press [H],') + ' to tell Two to hunt alone or to stay by you. To send Two to guard a place, pick the place on the map and press [Send Two].' },
            { at: { box: ['warn'] }, name: 'Warnings', text: 'Empty when all is well. Amber: take care. Red and blinking: act now. Each one is explained under Weapons.' },
            { at: { box: ['speed'] }, name: 'Speed', text: 'Kilometres an hour. It holds this speed when you let go of the stick.' },
            { at: { box: ['alt'] }, name: 'Height', text: 'Metres above the ground under you. It turns amber when you are very low; a small arrow beside it shows that you are climbing or sinking.' },
            { at: { thing: 'drone', pick: 'outer' }, name: 'Marks in the view', text: 'Brackets, circles and arrows are drawn on the things themselves. The next two pages explain them.' },
            { at: { box: ['ctx'] }, name: 'What you can do now', text: 'This button comes and goes: [Land] on the way in to a base, otherwise [Time ×4], [Rewind {rewindS}] when you have been shot down.' },
            { at: { box: ['liftUp', 'liftDown'] }, only: 'touch', name: 'Climb and descend', text: 'Hold [▲] or [▼]. Let go and it holds the height.' },
            { at: { stick: true }, only: 'touch', name: 'The stick', text: 'It appears under your thumb wherever you put it down on the view.' },
            { at: { box: ['gun', 'msl', 'rkt', 'flr', 'tgt'] }, only: 'touch', name: 'Weapons', text: '[Gun], [Msl] missile, [Rkt] rockets and [Flr] flares, each with what is left of it. [Tgt] marks the next target. A button lights up when its moment has come.' },
            { at: { box: ['ammo'] }, only: 'keys', name: 'Weapons', text: 'What is left: gun rounds, R-60 missiles, Shturm missiles, rockets, flares. The gun is [Space], a missile [M], rockets [G], flares [X], the next target [T].' },
          ],
        },
      },
      { head: 'Bars that empty and bars that fill' },
      { text: 'They do not all run the same way.' },
      {
        gauges: [
          { look: 'bars', name: 'Fuel and hull run down', text: 'They start full. Green is plenty, amber is low, red is nearly gone.' },
          touch
            ? { look: 'heat', name: 'The gun button fills up', text: 'It fills from the bottom as the gun heats. Full means overheated: the gun stops until it has cooled. This one is best empty.' }
            : { look: 'line', name: 'The line under the gun’s count grows', text: 'It grows as the gun heats and turns amber when it is close. Red and blinking means overheated: the gun stops until it has cooled.' },
          { look: 'lock', name: 'LOCKING counts up', text: 'From nothing to a hundred, then it becomes a red LOCK: the missile is ready. NO LINE OF SIGHT in its place: a hill or a wall stands between you and the target, and nothing will reach it from here.' },
          { look: 'busy', name: 'Rearming counts up', text: 'On the pad of a base the button shows how far rearming, refuelling and repair have come.' },
        ],
      },
    ],
  };
}

function marksPage(touch) {
  return {
    id: 'marks', tab: 'Marks', title: 'Marks in the view',
    blocks: [
      { lead: 'A mark is drawn on the thing it belongs to. Its colour says whose it is.' },
      {
        colours: [
          { colour: 'green', name: 'Green is yours', text: 'Where your nose points, where your gun aims, your speed and height. Bright green: ready.' },
          { colour: 'red', name: 'Red is the enemy, and danger', text: 'Enemy aircraft and vehicles, a missile coming at you, a warning that cannot wait. One red is good news: LOCK on your target means your missile is ready.' },
          { colour: 'amber', name: 'Amber is “not yet” or “take care”', text: 'A lock that is still closing, a warning that can wait a moment. The rockets’ ring is amber too.' },
          { colour: 'blue', name: 'Blue is friendly', text: 'Bases, and the point you are steering to.' },
        ],
      },
      ...(touch ? [{ text: 'The weapon buttons are the exception: each keeps a colour of its own so that your thumb finds it. [Gun] is ringed red, [Msl] and [Rkt] amber, [Flr] blue, and that says which button it is, not that something is wrong. What changes on a button is the signal: [Msl] gets a red ring when the lock has closed, [Rkt] lights up when a pair would be led onto your drone, [Flr] gets a red ring while a missile is coming, and [Gun] fills up as it heats and turns amber when it has overheated.' }] : []),
      { head: 'Your own marks' },
      { text: 'Seen from outside, one mark is yours: the nose mark, a small green circle with wings, just over the helicopter. The front seat (' + (touch ? '[View]' : '[V]') + ') adds two more.' },
      {
        picture: {
          scene: 'own', zoom: 1.7, tall: 0.72, label: 'From the front seat: the nose mark, the path marker and the pitch lines',
          focus: [{ mark: 'nose' }, { mark: 'path' }, { rung: 0 }, { rung: 5 }, { rung: -5 }],
          callouts: [
            { at: { mark: 'nose' }, name: 'Nose mark', text: 'Where the nose points. A missile locks only while your target is near it, and rockets fly along it unless they are being led onto a drone. So point it at what you mean to hit.' },
            { at: { mark: 'path' }, name: 'Path marker', text: 'Front seat only. Where the helicopter is really going. Above the horizon you are climbing, below it you are sinking: never let it rest on the ground ahead.' },
            { at: { rung: 0 }, name: 'Horizon and pitch lines', text: 'Front seat only. The long line is the horizon; the numbers are degrees above it, and dashed lines are below. From outside you see the helicopter itself lean instead.' },
          ],
        },
      },
      { text: 'One more mark is yours, but only now and then: the amber rocket ring. It comes up when the rockets have something to hit. The Weapons page shows it.' },
      { head: 'Places' },
      {
        picture: {
          scene: 'places', zoom: 1.8, tall: 0.6, label: 'A nav point and a base',
          focus: [{ thing: 'pad', words: true }, { thing: 'field', words: true }],
          callouts: [
            { at: { thing: 'pad' }, name: 'Nav point', text: 'A blue triangle with its name and distance, and under it the time to get there: where you are flying to. ' + (touch ? 'Tap' : 'Click') + ' a base or a contact on the map to set it.' },
            { at: { thing: 'field' }, name: 'Base', text: 'A blue house with its name and distance. Land there to rearm, refuel and repair; a rearm point does all but the repair. Amber and CLOSED: it has been hit, go to another.' },
          ],
        },
      },
      { head: 'Enemies you have not marked' },
      {
        picture: {
          scene: 'contacts', zoom: 2.4, tall: 0.5, label: 'An enemy aircraft and an enemy vehicle, not marked',
          focus: [{ thing: 'flyer' }, { thing: 'truck' }],
          callouts: [
            { at: { thing: 'flyer' }, name: 'Aircraft', text: 'A small red roof: an enemy aircraft that has been seen but is not your target. ' + (touch ? '[Tgt]' : '[T]') + ' moves the bracket to the next one.' },
            { at: { thing: 'truck' }, name: 'On the ground or the water', text: 'A small red square: a vehicle, a boat or air defence.' },
          ],
        },
      },
      { head: 'Out of view' },
      {
        picture: {
          scene: 'arrows', zoom: 1.6, tall: 0.78, label: 'Arrows beside the helicopter: a red one pointing down and left at a target behind, a blue one pointing right at a nav point',
          focus: [{ box: ['heli'] }, { arrow: 'drone', words: true }, { arrow: 'base', words: true }],
          callouts: [
            { at: { arrow: 'drone' }, name: 'Your target', text: 'A red arrow with its name and distance, beside the helicopter: it points the way to turn. An arrow that points down means the target is behind you: turn to the side it leans to, which is the shorter way round, until the bracket comes into view.' },
            { at: { arrow: 'base' }, name: 'Nav point', text: 'A blue arrow with the distance: the point you are steering to, by the same rule.' },
          ],
        },
      },
      { text: 'A small red arrow with no words, blinking, is a missile coming from that side.' },
      { text: 'The marks on your target itself (bracket, diamond, circle, ring) say which weapon is ready: the next page.' },
    ],
  };
}

/** What the gun's table says beside a distance: that a drone weaves there, or that one burst is not enough. */
function gunTableNote(rangeM, row) {
  if (rangeM < weaveRangeM(DRONE)) return 'from behind it weaves here: {gunWeaveTime' + row + '}';
  return gunKillSeconds(DRONE, rangeM) > gunBurstSeconds() ? 'more than one burst' : '';
}

function weaponsPage(touch, facts) {
  const fire = { gun: touch ? '[Gun]' : '[Space]', msl: touch ? '[Msl]' : '[M]', rkt: touch ? '[Rkt]' : '[G]', flr: touch ? '[Flr]' : '[X]', tgt: touch ? '[Tgt]' : '[T]' };
  const tap = touch ? 'Tap' : 'Press';
  const blocks = [
    { lead: 'The red bracket is your target. What else is drawn on it tells you which weapon is ready.' },
    { head: 'Which weapon when' },
    {
      ranges: {
        caption: 'Against a {drone}, by how far away it is',
        upTo: AAM.LOCK_RANGE_M[AIR[DRONE].heat],
        rows: [
          { look: 'msl', name: 'Missile', from: AAM.MIN_RANGE_M, to: AAM.LOCK_RANGE_M[AIR[DRONE].heat], note: '{r60Min} to {r60Far}: wait for LOCK' },
          { look: 'rkt', name: 'Rockets', from: Math.max(weaveRangeM(DRONE), rocketWindow(DRONE).minM), to: rocketWindow(DRONE).maxM, note: '{rocketSteady} to {rocketAsternFar} from behind, a little further head-on: when the ring is on it' },
          { look: 'gun', name: 'Gun', from: 0, to: GUN.RANGE_M, strong: gunRangeForKill(DRONE, QUICK_KILL_S), note: 'reaches {gunReach}, quick inside {gunQuick}' },
        ],
        danger: { to: blastReachM(DRONE), note: 'Nearer than {blast} its warhead hurts you when it goes off.' },
      },
    },
    { text: 'Far: the missile. In between, from behind or head-on: rockets. Close: the gun. Get behind a drone to shoot: from there it is easiest to hit.' },
    { text: 'One drone shoots back: the {armed}, which flies ' + (missionById(ARMED_MISSIONS[0]) ? 'in {armedMissions}, and ' : '') + 'now and then at the front when Air defence is set to Real, fires a missile of its own at a helicopter that stays within {tailReach} and {tailCone} of its tail for {tailAim}. Behind that one, shoot and break away, with flares ready.' },

    { head: 'The missile' },
    { text: 'Point the nose near your target, wait for LOCK, then fire.' },
    {
      picture: {
        scene: 'locking', zoom: 2.3, tall: 0.62, label: 'A marked drone with the missile lock closing on it',
        focus: [lockOn, { words: 'LOCKING' }, { words: 'GUN', near: 'drone' }, { words: facts.drone.toUpperCase(), near: 'drone', lines: 4 }],
        callouts: [
          { at: onDrone(), name: 'Bracket', text: 'Red corners: this is your target, the one all your weapons look at. With Full aim help (Settings) the nearest threat is picked for you and ' + fire.tgt + ' takes the next; with Light nothing is marked until you press ' + fire.tgt + '.' },
          { at: { words: facts.drone.toUpperCase(), near: 'drone', lines: 4 }, name: 'Name, distance, height', text: 'What it is, how far away, and how high it flies above the ground (up). A wide screen adds how fast you are closing on it.' },
          { at: lockOn, name: 'Lock closing', text: 'Amber corners closing in, and LOCKING with a percentage: the missile is finding it. Keep your nose near it and wait.' },
          { at: { mark: 'lead' }, name: 'Gun circle', text: 'The small green circle, named GUN where there is room for the word, is where your gun is aiming. Straight behind a drone it sits on the drone. Dim: too far for the gun.' },
        ],
      },
    },
    {
      picture: {
        scene: 'locked', zoom: 2.3, tall: 0.62, press: 'msl', label: 'The same drone with the lock closed: a red diamond and the word LOCK',
        focus: [lockOn, { words: 'LOCK' }, { words: 'GUN', near: 'drone' }, { words: facts.drone.toUpperCase(), near: 'drone', lines: 4 }],
        callouts: [
          { at: lockOn, name: 'LOCK', text: 'A red diamond and LOCK: the missile will follow it now.' },
          { at: { press: true }, name: 'Fire', text: tap + ' ' + fire.msl + '.' + (touch ? ' It has a red ring while the lock holds.' : '') },
        ],
      },
    },
    { text: 'The right missile is chosen by what you have marked. You carry {r60Count} R-60 and {shturmCount} Shturm.' },
    {
      sections: [
        ['R-60: anything that flies', 'It locks a {drone} from {r60Min} out to {r60Far}, and a jet like the {jet}, which is hotter, out to {r60Jet}. The target has to be within {r60Cone} of your nose while it locks. Once fired it finds its own way.'],
        ['Shturm: the ground and the water', 'From {shturmMin} to {shturmMax}. It goes where you look: keep the target within {shturmCone} of your nose until it hits, or the missile loses its way.'],
      ],
    },

    { head: 'The gun' },
    { text: 'You do not aim the gun. Mark a target (' + fire.tgt + '), get it in front of you and inside {gunReach}, and hold ' + fire.gun + ': the gun aims itself.' },
    {
      picture: {
        scene: 'gun', zoom: 2.4, tall: 0.62, press: 'gun', label: 'A drone crossing close in front: its bracket, and ahead of it the gun’s circle',
        focus: [onDrone(), { mark: 'lead' }, { words: 'GUN', near: 'drone' }, { words: 'IN RANGE' }, { words: facts.drone.toUpperCase(), near: 'drone', lines: 4 }],
        callouts: [
          { at: onDrone(), name: 'The drone', text: 'The red bracket is the drone itself.' },
          { at: { mark: 'lead' }, name: 'Where the gun points', text: 'The green circle named GUN is ahead of the drone, where it will be when the rounds arrive. The gun aims there by itself. You do not steer to the circle.' },
          { at: { words: 'IN RANGE' }, name: 'IN RANGE', text: 'The gun reaches it (inside {gunReach}), and the circle is bright.' },
          { at: { press: true }, name: 'Fire', text: 'Hold ' + fire.gun + '.' + (touch ? ' The button fills from the bottom as the gun heats.' : '') },
        ],
      },
    },
    { text: 'So of the two marks on a red enemy you aim at neither. Keep the drone somewhere in front of you and hold the button: the turret swings {gunSide} to each side, {gunUp} up and {gunDown} down. With nothing marked there is no circle and nothing for the gun to aim at: it fires straight ahead, just under the nose, and hits only what happens to be on that line. So mark a target first.' },
    {
      table: {
        caption: 'How long the gun needs for a {drone} flying straight',
        rows: GUN_TABLE_SHARES.map((share, i) => ['at {gunAt' + i + '}', '{gunTime' + i + '}', gunTableNote(GUN.RANGE_M * share, i)]),
      },
    },
    { text: 'A {drone} that sees you closer than {weaveReach} behind it starts to weave, and the gun then needs longer, as the table says. The rounds spread, so twice as far takes four times as long. The gun overheats after {gunBurst} of fire and then stays silent for about {gunCool}. Worth holding the button: inside {gunQuick}, where a drone is down in {gunQuickTime}. Beyond {gunOneBurst} one burst is not enough. Stay more than {blast} away.' },

    { head: 'Rockets' },
    { text: fire.rkt + ' fires {rocketSalvo} rockets. Nothing guides them. They have two uses, and the amber ring shows which one is on. The ring is there only when you have marked something the rockets can reach: a target on the ground or the water ahead of you, or a drone a pair would be led onto. No ring, nothing to fire at.' },
    {
      picture: {
        scene: 'rocketsGround', zoom: 1.6, tall: 0.6, press: 'rkt', label: 'The amber ring on a marked truck on the ground ahead',
        focus: [{ mark: 'ring' }, { mark: 'nose' }, { words: 'RKT' }, { words: 'SUPPLY TRUCK', near: 'truck', lines: 2 }, { thing: 'truck' }],
        callouts: [
          { at: { mark: 'ring' }, name: 'The ring on the ground', text: 'The ring on the target: rockets fired now fall here.' },
          { at: { thing: 'truck' }, name: 'Something to hit', text: 'A truck, a boat or a launcher, marked.' },
          { at: { press: true }, name: 'Fire', text: tap + ' ' + fire.rkt + '.' },
        ],
      },
    },
    { text: 'With Full aim help (Settings), a marked target on the ground that is nearly ahead (within {rocketCone} of the nose, {rocketGroundMin} to {rocketGroundMax} away) gets help: the rockets are thrown right at it, and the ring comes up on it: fire. No ring means they would miss: get nearer, or turn the nose onto it. Two or three taps finish a launcher. With Light aim help you aim yourself: the ring shows where the nose throws them, faint until it is on the target.' },
    {
      picture: {
        scene: 'rocketsDrone', zoom: 2.6, tall: 0.66, press: 'rkt', label: 'A drone dead ahead with every mark on it: bracket, diamond, the gun’s circle and the amber rocket ring',
        focus: [lockOn, { mark: 'ring' }, { words: 'RKT' }, { words: 'LOCK' }, { words: 'IN RANGE' }, { words: 'GUN', near: 'drone' }, { words: facts.drone.toUpperCase(), near: 'drone', lines: 4 }],
        callouts: [
          { at: { mark: 'ring' }, name: 'The ring on a drone', text: 'The amber ring has come up on the drone (RKT is written by it where there is room): a pair fired now is led onto it and will probably bring it down.' },
          { at: { press: true }, name: 'Fire', text: tap + ' ' + fire.rkt + '.' + (touch ? ' It is lit amber while the ring is on.' : '') },
          { at: lockOn, name: 'Missile', text: 'The red diamond: the missile is locked too.' },
          { at: { mark: 'lead' }, name: 'Gun', text: 'The green circle: so is the gun. Here any of the three will do.' },
        ],
      },
    },
  ];
  const rules = ['The ring comes up on a marked drone only when you are behind it or meet it head-on (not when it flies across you), about level with it, your nose on it. From behind it is steady between about {rocketSteady} and {rocketAsternFar}; closer than that the drone weaves and the ring comes and goes, so fire the moment it shows. Head-on it is there from about {rocketHeadOnNear} to {rocketHeadOnFar}. No ring on the drone: the rockets fly along the nose and meet nothing.'];
  if (facts.rocketJet) rules.push('A jet drone ({jet}) must be inside about {rocketJet}.');
  if (!rocketSpan(CRUISE)) rules.push('A cruise missile ({cruise}) never gets the ring: use an R-60.');
  rules.push('With Light aim help (Settings) no ring comes up on a drone at all.');
  blocks.push({ text: rules.join(' ') });

  blocks.push(
    { head: 'Flares and warnings' },
    {
      picture: {
        scene: 'missile', zoom: 1.7, tall: 0.72, press: 'flr', label: 'A missile coming in: the MISSILE warning, the red diamond on the missile and the ring that shows where it comes from',
        focus: [{ words: 'MISSILE' }, { thing: 'missile', words: true }, { mark: 'threat' }],
        callouts: [
          { at: { words: 'MISSILE' }, name: 'MISSILE', text: 'Red and blinking: a missile is in the air and coming at you.' },
          { at: { thing: 'missile' }, name: 'The missile', text: 'A red diamond with its distance.' },
          { at: { mark: 'threat' }, name: 'Where from', text: 'The dotted ring round your nose mark: the red piece shows the side it comes from. The top of the ring is straight ahead.' },
          { at: { press: true }, name: 'Flares', text: tap + ' ' + fire.flr + ' and turn away. ' + (touch ? 'The button has a red ring while a missile is coming.' : '') },
        ],
      },
    },
    { text: 'Each press throws {flareSalvo} flares. They fool a heat seeker within {flareReach} about {flareOdds}: press again if it keeps coming. Flares do nothing against a missile guided by radar.' },
    {
      picture: {
        scene: 'radar', zoom: 3.4, tall: 0.6, label: 'An amber piece of the dotted ring round the nose mark: a radar is looking from there',
        focus: [{ mark: 'threat' }, { mark: 'nose' }],
        callouts: [
          { at: { mark: 'threat' }, name: 'The amber arc', text: 'The same ring, with RADAR written at the top of the screen: a radar sees you, and the arc and its arrow show from which side. Up is straight ahead, right is to your right, down is behind you. Nothing has been fired yet. Get low, or go round. Red and blinking, a radar has locked on to you or a missile is on its way. With a missile in the air the arc points at the missile first.' },
        ],
      },
    },
    {
      warnings: [
        { look: 'amber', word: 'RADAR', text: 'A radar is looking at you. Nothing is coming yet: get low, or go round.' },
        { look: 'red', word: 'RADAR LOCK', text: 'It is tracking you and will fire in a few seconds. Get down below {radarDuck}, or put a hill, a block of flats or a belt of trees between you: its missile loses you there too.' },
        { look: 'red', word: 'MISSILE', text: 'One is coming. Flares and a turn for a heat seeker; down low for a radar missile.' },
        { look: 'red', word: 'PULL UP', text: 'The ground, or something that stands on it, is seconds away. Climb.' },
        { look: 'amber', word: 'FUEL', text: 'Less than {lowFuel} left: go and land at a base. It turns red when the tank is nearly dry.' },
        { look: 'amber', word: 'GUN HOT', text: 'The gun is close to overheating; red, it has. Let go for a few seconds.' },
      ],
    },
  );
  return { id: 'weapons', tab: 'Weapons', title: 'Target and weapons', blocks };
}

const KEYS = [
  ['[W] [A] [S] [D] or arrows', 'the stick'], ['[R] / [F]', 'climb / descend'], ['[Space]', 'gun (hold)'], ['[M] or [Enter]', 'missile'],
  ['[G]', 'rockets'], ['[X]', 'flares'], ['[T] or [Tab]', 'next target'], ['[L]', 'land, or cancel landing'], ['[N]', 'map'],
  ['[Z]', 'range of the radar scope'], ['[V]', 'view'], ['[C]', 'time ×4, ×8, normal'], ['[Backspace]', 'rewind'], ['[Esc] or [P]', 'pause'],
];

function flyingPage(touch) {
  const stickText = touch
    ? 'Put a thumb down anywhere on the view and drag: the stick appears under it. Up speeds up, down slows down, left and right turn. The knob stops on the square: that is full push.'
    : 'Arrow keys or [W] [A] [S] [D]: up speeds up, down slows down, left and right turn. Or press the mouse on the view and drag: the stick appears under it.';
  const blocks = [
    { lead: 'It flies itself as far as it can: let go of everything and it keeps its speed and its height.' },
    {
      picture: {
        scene: 'stick', zoom: 1.5, tall: touch ? 0.74 : 0.6, label: touch ? 'The stick under a thumb, the two lift buttons and the Land button' : 'The stick under the mouse',
        focus: touch ? [{ stick: true }, { box: ['liftUp', 'liftDown', 'ctx'] }] : [{ stick: true }],
        callouts: [
          { at: { stick: true }, name: 'The stick', text: stickText },
          { at: { box: ['liftUp', 'liftDown'] }, only: 'touch', name: 'Climb and descend', text: 'Hold [▲] or [▼]. Let go and it holds the height.' },
          { at: { box: ['ctx'] }, only: 'touch', name: 'Land', text: 'Coming in to a base, from {landReach} out, this button says so: tap it and the helicopter lands itself. Tap again, or move the stick, to take it back.' },
        ],
      },
    },
    {
      sections: [
        ['Speed and turning', 'Let go of the stick and it holds the speed you had. It turns tighter the slower it flies: slow down to come round fast.'],
        ['Looking around', touch
          ? 'Put two fingers on the view and drag: the view turns and the stick is off until both are lifted, so nothing is steered. It stays where you leave it; [View], which now shows a round arrow, brings it back.'
          : 'Hold the right mouse button on the view and drag. The view stays where you leave it; [View] or [V] brings it back.'],
        ['Climb and descend', touch ? 'Hold [▲] or [▼]. It will not sink below {floor}, nor into the trees in its way, unless it is slow enough to land.' : '[R] or [PgUp] climbs, [F] or [PgDn] descends. Let go and it holds the height. It will not sink below {floor}, nor into the trees in its way, unless it is slow enough to land.'],
        ['What is solid', 'Buildings, chimneys, masts, bridges, trees and pylons (no wires hang between them) are solid: fly into one and the helicopter is lost. A landmark you fly into is badly hurt as well, and your own rockets, missiles and gun hurt one as an enemy warhead would.'],
        ['How low is safe', 'Over open country the trees stand up to {treeTop} high. The helicopter lifts itself over the ones in its way and comes back down; when it cannot be over one in time the crew calls it. Nothing lifts it over a building, a mast or a bridge: those are called while there is time to climb over, and the climbing is yours. Over a town stay above the roofs. The rotor is {rotorWide} across and a street is not: there is no flying along one below the roofs, and coming down into one the crew says there is no room.'],
        ['Trees and roofs', 'A tree brushed slower than {crownCrash} is a rotor strike: it costs hull and speed, the crew says so for as long as it lasts, and the leaves push the helicopter up, so let go of the lift and it climbs out. Faster than that, deep in a crown or against the trunk it is a crash. A flat roof will not hold the helicopter: wheels on one are a bump that costs hull, after which it hovers just over that roof.'],
        ['Taking off', 'Wait for the rotor to come up to speed: the words by the helicopter change from ROTOR STARTING to READY. Then hold ' + (touch ? '[▲].' : '[R].')],
        ['Landing and rearming', touch ? 'Tap [Land] within {landReach} of a base and the helicopter lands itself. About {rearm} on the pad puts back weapons, fuel and hull.' : 'Press [L] within {landReach} of a base and the helicopter lands itself. About {rearm} on the pad puts back weapons, fuel and hull.'],
        ['Out of fuel', 'With dry tanks the rotor still carries you down: pick a flat field on our side of the front. A fuel truck drives out to you, and its driver brings the hose. The drones do not wait; ' + (touch ? '[Time ×4]' : '[C]') + ' shortens it. In about {truckWait} you have fuel for the nearest open base; climb while it runs and the driver unplugs at once. Over water or behind the enemy’s front nobody can come.'],
        ['The map', touch ? 'Tap the radar scope, or [Map] under it: contacts, bases and air defence. Tap one and [Fly there] or [Fly to intercept]: the helicopter flies there by itself, over whatever stands in the way, and marks the drone when it is near. Move the stick at any moment to take over. The game waits while the map is open.' : '[N], or a click on the radar scope: contacts, bases and air defence. Click one and [Fly there] or [Fly to intercept]: the helicopter flies there by itself, over whatever stands in the way, and marks the drone when it is near. Move the stick at any moment to take over. The game waits while the map is open.'],
        ['Your wingman', 'At the front ' + (missionById(ARMED_MISSIONS[0]) ? 'and in the missions against drones ' : '') + 'another gunship like yours, called Two, flies with you, marked in blue. It waits for you to take off: once you are up it takes slow drones you are not busy with, lands to rearm, and comes back. It keeps to its share, so most of them are yours to stop. The button [Two] switches between hunting and staying by your side; on the map, pick ' + TO_GUARD + ' (at the front, a forward base) and [Send Two] puts it on guard there, where it stops most of the slow drones that come for that place. To have one drone shot down, pick it there and [Send Two after it]: when it is done, Two goes back to what it did. The jets it leaves to your missiles. Its kills are its own: they help the mission, not your score.'],
        ['Long legs', (touch ? '[Time ×4] runs the clock four times as fast. A second tap makes it ×8, a third one normal again.' : '[C] runs the clock four times as fast, pressed again ×8, and once more normal again.') + ' Three miles from a target it goes back to normal by itself, so that you have time to aim, and so it does for a missile on its way, a hit, engines without fuel or ground right ahead. A tap makes it fast again.'],
        ['Hit or crashed?', touch ? 'Tap [Rewind {rewindS}] to watch the last {rewind}, then take over at any moment and fly on from there.' : '[Backspace] shows the last {rewind}. Take over at any moment and fly on from there.'],
      ],
    },
  ];
  if (!touch) blocks.push({ head: 'Every key' }, { keys: KEYS });
  return { id: 'flying', tab: 'Flying', title: 'Flying and landing', blocks };
}

/** The endless world, in words: it has no picture of its own. */
function frontPage(touch) {
  const tap = touch ? 'Tap' : 'Click';
  return {
    id: 'front', tab: 'Front', title: 'The front',
    blocks: [
      { lead: 'One war on three fronts, and it can be won and lost. Drones take off at launch sites behind the front and fly to our side. Stop them on the way, or go and destroy the places they come from.' },
      {
        sections: [
          ['What to do now', 'The line of words at the top always says it: who is on the way to what, or, when it is quiet, what Control suggests.'],
          ['Staying safe', 'Nearly everything that shoots at you stands on the ground behind the front, the red line on the map. Stay a few kilometres on our side and hardly anything reaches you. The drones come over by themselves, more of them at night: [Fly to intercept] waits for them there. Most come low. Now and then a raid flies high, where the gun trucks do not reach; Control says how high, so start climbing at once. When you do go behind the line, stay under the treetops, throw flares at the first warning, and leave again after a minute or two. You need not stop every drone. Settings has [Drones at the front] for fewer of them, and [Air defence] can be off.'],
          ['Control suggests', `One thing at a time that is worth going for now, the easier ones first. On the map it wears two green rings, and the bar at the bottom says why. ${tap} the bar to see it, then [Fly there]. You need not take it: go wherever you like. When it is done or no longer so, another comes.`],
          ['The war on the ground', 'The red line moves. Both sides hold it with trenches, guns, tanks and men, and what they fire and lose has to be brought up. Now and then one side gathers tanks and carriers and attacks, and the line shifts by a few hundred metres, sometimes by kilometres. Villages change hands, and a base of ours that the line goes over is lost until it is driven back. It all goes on while you hunt drones, on the other fronts too.'],
          ['Winning and losing', 'Armies wear out. The bars on the title show each front: green, theirs is wearing out; red, ours is. What moves them is the ground each side has lost, how many places of either are out of work, and attacks that win ground or are broken up. So hit their launch sites, dumps and radars, stop their attacks, and do not let the drones through to our power stations and yards. When a bar is full the front is won or has fallen, for good. Two fronts of three decide the war. A front you are not on wears down more slowly, but it does: look at the title now and then, and go where it is worst. Control warns you well before one falls. In the pause menu [This front] says how it stands and why.'],
          ['Attacks', `Red arrows on the map are their attacks: hollow while they gather, filled while they come. Blue ones are ours. ${tap} one to see how many vehicles it has. Destroy more than half of their tanks and carriers while they still stand together behind the line, and the attack is called off. Once it is under way, each one you destroy makes it weaker. Machine-gun posts and carriers shoot back at up to a kilometre and a half: stay on our side of the line and use rockets and missiles.`],
          ['Starving them', 'Lorries, ammunition dumps, radars and howitzers you destroy are missing at the line too, some hours later. That wears an attack down as surely as shooting at it.'],
          ['Launch sites', `They are the red squares on the map. ${tap} one to see what is left of it. Each has launchers and a drone store, and a few guards who shoot back. With its launchers gone nothing takes off there until a lorry brings a new one, in {newLauncher} of play or more. The fewer sites work, the fewer drones come.`],
          ['Convoys', `Drones and new launchers come to the sites by road. Control marks the convoys it knows of with a small red lorry on the map. ${tap} one to see what is on board and where it goes. Stop it, and that site stays short.`],
          ['Ammunition dumps', 'The lorries drive from ' + WORDS.dumps + '. The dashed roads on the map show which sites a dump feeds. Destroy both of its stacks and those sites run dry, one after the other. It takes {newDump} of play until a dump is filled again. Dumps lie deeper and are guarded well.'],
          ['Radars', WORDS.radars + ' the places around it: pick one on the map, and dotted lines run to them. While it stands, the big air defence there knows where you are from far away. Destroy it, and the rings on the map shrink: they see you late. It changes nothing for the drones: they fly a way they were given before they started.'],
          ['A good order', 'First the radar, which has only small guards. Then the dump behind it, or its big air defence. Then the launch sites, which get nothing new.'],
          ['Going there', `On the map pick the site and [Fly there]. The autopilot gives you the controls before the front, and before the reach of air defence it knows of. From there stay low: down at the treetops the big radars do not see you. Not every guard is on the map: a small one shows only when it is seen.`],
          ['Bases', WORDS.basesHelp],
          ['Quick stops', `Do not stay on the ground near the front, ${WORDS.quick}. Small drones on a glass fibre hunt there for what stands still, and no jammer stops them. Loading takes about {rearm}; a while later Control warns you, and then one comes. Up and away you are faster than it. A hit costs up to {fpvHit} of the hull. With [Threats] off there are none.`],
          ['Our air defence', `You are not alone. Gun trucks and teams with small ramming drones wait on the ways the drones come in, a Gepard stands by each place they come for, and ${WORDS.batteries} take what is fast. Each has only the ammunition a real one carries. It takes time to load, and more comes by lorry hours later, so in a big raid they run dry and drones get past. On the map they are small blue marks, grey while they have nothing to fire; closer up you see what each has left.`],
          ['Jets', 'Some raids are {jet} jet drones, two at a time and faster than you. Few of our posts can stop them: the missile batteries, sometimes a Gepard, now and then a ramming drone that meets one head-on. When Control sees jets, one of our F-16s may come for them; it is on the map as a blue arrowhead. You cannot catch one from behind. Get in front of it, high up, and use a missile. With [Drones at the front] set to few there are hardly any.'],
          ['Jamming', WORDS.jammers + ' the satellites or the radio from drones within {jamReach}: small blue circles on the map. A jammed drone loses its way and comes down beside its target. Decoys often go astray, a Geran now and then, and spotters and Lancets when their radio link breaks. Jamming does nothing to jets and cruise missiles.'],
          ['They hunt our air defence', 'Once in a while a spotter drone, an Orlan, comes over and circles until it has found one of our posts. Then a Lancet or two follow, or one ballistic missile for a battery far from the front. On the map and the radar scope a spotter is amber with a ring round it. Shoot it down before it has found the post, yourself or by picking it and [Send Two after it], and nothing comes. Most of them miss or are stopped; a post that is hit is out for hours, red on the map, and one that is destroyed for {newPost} of play.'],
          ['They hit back', 'The more you destroy, the harder they answer. Howitzers behind the front, or drones, go for ' + WORDS.struck + '. Control warns you: if you stand there, lift off. A base that is hit is closed for {baseShut} of play' + (has('bridge') ? ', or {baseShutLong} when the bridge is gone' : '') + '. Only one is closed at a time, and the map names the nearest open one.'],
          ['Howitzers', `Once a battery has fired it is on the map, and a line runs to the base it shells. Destroy all its howitzers, and no shells fall there for {newBattery} of play.`],
          ['Gunships', 'After you have done damage, a pair of enemy gunships may come looking for you over their side. Control tells you before they can shoot. Fight them with missiles, or fly home: they turn back soon after the front.'],
          ['Our side', 'What is hit is repaired: one hit in {repair}' + (has('bridge') ? ', or {slowRepair} when the bridge is gone' : '') + '.' + (has('port') ? ' Ports bring missiles for the store.' : has('works') ? ' Rail yards and factories bring missiles for the store.' : '') + (has('power') ? ' Power plants keep the radar seeing far.' : '') + ' Nothing that is lost there ends the game.'],
          ['Two', `While [Two] is set to hunt it defends ${WORDS.home} by itself, also while you are away. It cannot stop everything. Set to stay, it comes along and attacks with you: first the guards, then the launchers. It keeps out of the reach of the big radar missiles. When it is hurt or empty it flies home, and comes back mended. On the map ${touch ? 'tap' : 'click'} Two, or a target, to tell it either.`],
          ['Every day', 'At midnight Control says how many drones were stopped, what was hit on both sides and what comes back next. The pause menu shows it too.'],
          ['When you are shot down', 'Go back with [Rewind {rewindS}], or take a new helicopter at the nearest base. There are {spares} in reserve, and another comes in {newHelicopter} of play. With none left the clock moves on until it is there.'],
          ['Stopping and going on', 'The game saves itself as you fly, and stands still while it is closed. [Continue] on the title brings you back to the same moment, in the air too. A day there takes {worldDay} of play.'],
        ],
      },
    ],
  };
}

/** The help, for thumbs or for keys: [{ id, tab, title, blocks }]. Sentences still carry their {figures}: `withFacts` fills them. */
export function helpPages(touch) {
  const facts = helpFacts();
  return [screenPage(touch), marksPage(touch), weaponsPage(touch, facts), flyingPage(touch), frontPage(touch)];
}

/** The callouts of a picture that are for this player (thumbs or keys), in the order they are numbered. */
export function shownCallouts(picture, touch) {
  return picture.callouts.filter(callout => !callout.only || callout.only === (touch ? 'touch' : 'keys'));
}

/** Every sentence of a page list, as written (figures not yet filled in): for the test that reads them. */
export function helpWords(pages) {
  const words = [];
  const take = text => { if (typeof text === 'string' && text) words.push(text); };
  for (const page of pages) {
    take(page.title);
    for (const block of page.blocks) {
      take(block.lead);
      take(block.head);
      take(block.text);
      for (const item of block.colours || []) { take(item.name); take(item.text); }
      for (const item of block.warnings || []) take(item.text);
      for (const item of block.gauges || []) { take(item.name); take(item.text); }
      for (const item of block.sections || []) item.forEach(take);
      for (const item of block.keys || []) item.forEach(take);
      if (block.table) { take(block.table.caption); block.table.rows.forEach(row => row.forEach(take)); }
      if (block.ranges) { take(block.ranges.caption); take(block.ranges.danger.note); block.ranges.rows.forEach(row => { take(row.name); take(row.note); }); }
      if (block.picture) { take(block.picture.label); block.picture.callouts.forEach(item => { take(item.name); take(item.text); }); }
    }
  }
  return words;
}
