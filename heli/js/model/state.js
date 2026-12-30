// The whole simulation as one plain object: numbers, strings, arrays, nothing else. It can be copied with
// JSON, which is how the 30-second rewind keeps its history (model/rewind.js). Pure.
import { HELI, LOAD } from './config.js';

/**
 * The player's helicopter.
 *   x y z        position, metres (y up). yaw: heading in radians, 0 = north (-z), growing clockwise (east = +PI/2).
 *   speed        along the nose, m/s (negative: backing). vs: vertical speed, m/s. pitch, roll: what the eye sees, rad.
 *   agl          height of the wheels over the ground or water, m.
 *   rotor        0 (stopped) .. 1 (flight speed). landed: standing on the ground. baseId: the base it stands on, or null.
 *   targetHidden the ground or a wall stands between the helicopter and its target; hiddenT: for how many seconds; sightT: the clock of that look.
 *   targetId     the entity the weapons look at, or 0. lock: 0..1 how far the missile lock has got; lockKind 'aam' | 'atgm' | ''.
 *   gunHeat      0..1; the gun stops at 1 until it cools below 0.6.
 *   flareCover   seconds of flare protection left.
 *   warn         what the warning receiver says now: { radar: 0 none | 1 searched | 2 tracked, missiles: n in the air at us, bearing: rad of the nearest }
 */
export function newHeli() {
  return {
    x: 0, y: 0, z: 0, yaw: 0, speed: 0, vs: 0, pitch: 0, roll: 0, yawRate: 0, agl: 0,
    rotor: 0, landed: true, baseId: null, landing: false,
    auto: null,          // flying somewhere by itself (model/autopilot.js): { x, z, id, name, ... }
    alive: true, hp: HELI.HP, fuelL: HELI.FUEL_L, crashT: 0, hitT: 99, cause: '',
    gun: LOAD.GUN_ROUNDS, aam: LOAD.AAM, atgm: LOAD.ATGM, rockets: LOAD.ROCKETS, flares: LOAD.FLARES,
    gunHeat: 0, gunJam: false, firing: false,
    gunCd: 0, missileCd: 0, rocketCd: 0, flareCd: 0, flareCover: 0,
    targetId: 0, lock: 0, lockKind: '', autoTarget: true, targetHidden: false, hiddenT: 0, sightT: 0,
    turretYaw: 0, turretPitch: 0,
    warn: { radar: 0, missiles: 0, bearing: 0 },
    service: 0,
    // added with the simulation:
    //   engineOut      the tanks are dry and the rotor windmills. landBaseId: the base the auto-land is flying to, or ''.
    //   stillT         seconds standing on a pad. serviceOn: a base is working on the helicopter. rearmT: seconds of that.
    //   autoTargetT    seconds until the automatic target choice comes back after the player picked one. targetT: its clock.
    //   flareSalvo     counts flare salvoes, so a heat seeker rolls once against each.
    //   pullUp         the ground assist is climbing for the pilot. the *Warned flags make a radio call or warning sound once.
    engineOut: false, landBaseId: '', stillT: 0, serviceOn: false, rearmT: 0, dryT: 0,
    autoTargetT: 0, targetT: 0, flareSalvo: 0, pullUp: false,
    // held: what keeps a refuelled helicopter down (model/tanker.js): 'hose' (it is in: the engines stay off), 'crew' (somebody under the blades), or ''.
    held: '',
    fuelWarned: false, ammoWarned: false, edgeWarned: false, blastWarned: false,
    // solid things (model/obstacles.js):
    //   causeWhat      what the helicopter flew into, when cause is 'solid' ('a nine-storey block').
    //   causeAsset     the landmark that was, by its id, or ''.
    //   treeFloor      the height the ground assist holds the helicopter above for the trees on its way (flight.js
    //                  floorHeight), from the last look ahead; far below the ground when there are none.
    //   strikeT        seconds since the blades were last in leaves. strikeDmg: the hull that strike has yet to cost.
    //   strikeFor      seconds the blades have been in the leaves since that strike was last charged and called.
    //   bumpT          seconds since the wheels last met a roof. roofHold: it is being held a metre over that roof.
    //   obstacle       what the flight path meets within three seconds, or ''. lookT, calledT: the clocks of that look and its call.
    //   said, saidT    what the crew last called in words, and when (the tone sounds every time).
    causeWhat: '', causeAsset: '', strikeT: 99, strikeDmg: 0, strikeFor: 0, bumpT: 99, roofHold: false, obstacle: '', lookT: 0, calledT: 99, said: '', saidT: -99, treeFloor: -1e6,
  };
}

/**
 * Everything else that flies, drives, floats or stands and can be hit: an entity.
 *   id, kind (a key of config AIR or GROUND), cls 'air' | 'ground' | 'sea', side 'ru' | 'ua'
 *   x y z, yaw, pitch, roll, speed (m/s along the nose), hp, alive, deadT (seconds since it died; wrecks are kept a while)
 *   seen       true while friendly radar or the crew's eyes have it: only then is it on the map and lockable
 *   ai         its own small state: { mode, t, wp, ... }, plain data
 *   route      [{ x, z, alt }] it follows; goalAsset: the id of what it is going for, or ''
 */
export function newEntity(id, kind, cls, side) {
  return {
    id, kind, cls, side, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0,
    hp: 1, alive: true, deadT: 0, seen: false, burning: false,
    ai: { mode: 'route', t: 0, wp: 0 }, route: [], goalAsset: '',
    missiles: 0, reload: 0, track: 0,
    // added with the simulation:
    //   vx vy vz   velocity, m/s (what the gun leads and the missiles lead). maxHp: hp when new.
    //   group      the wave it came with (state.groups), or 0. known: a mission marked it, so it is always on the map.
    //   loop       its route starts again at the end (patrols); otherwise it stops there.
    //   look       which of its kind's looks it has, where there are several. load: drones on a launcher's rack, or -1: nobody counts.
    vx: 0, vy: 0, vz: 0, maxHp: 1, group: 0, known: false, loop: false, look: id % 2, load: -1,
  };
}

/** A missile or rocket in flight. kind: 'r60' | 'shturm' | 's8' | 'samRadar' | 'samIr' | 'r60ru'. target: entity id, or -1 for the helicopter, or 0. */
export function newShot(id, kind, owner) {
  return {
    id, kind, owner, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, target: 0, t: 0, alive: true, decoyed: false,
    // added with the simulation: speed along its path, m/s; guided false once it has lost its target for good;
    // lostT seconds since then; salvo: the last flare salvo it rolled against; tx ty tz: the point it flies to when
    // nothing guides it (the last place its target was).
    speed: 0, guided: true, lostT: 0, salvo: 0, tx: 0, ty: 0, tz: 0,
  };
}

export function newState(seed = 1) {
  return {
    t: 0, seed, nextId: 1, hour: 19.4,
    heli: newHeli(),
    ents: [], shots: [], flares: [],
    bases: [],          // { id, name, kind, x, y, z, headingDeg, closedUntil }
    assets: [],         // { id, name, kind, x, z, hp, maxHp, by: what last cost it ('enemy' | 'crash' | 'own'), wear and ownT: see obstacles.js ownFireOn }
    mission: null,      // model/missions.js fills it: { id, phase, t, objectives: [{ text, done, failed }], result: '' | 'won' | 'lost', spawnIndex }
    score: 0, kills: {}, shotsFired: 0, hits: 0,
    radar: { sweepT: 0, cursor: 0, vectorT: 0 },   // cursor: which contact is looked at next; vectorT: seconds since control last spoke
    events: [],         // what happened this step, for sound, effects and the HUD; the loop empties it every frame
    // added with the simulation:
    options: { threats: 'easy', fuel: 'game', aim: 'full' },   // the settings this sortie was started with
    groups: [],         // waves, for ground control: { id, goal (a name), size, alive, leaked, called, cleared, quiet }
    groupsMade: 0,      // how many there have been: the number of the last one
    firstShotT: -1,     // when the player first fired anything, or -1
    store: null,        // R-60 left in the campaign's store, or null: bases have as many as are asked for
    radarShare: 1,      // how far Control's radar sees, of its full range (the campaign's power plants)
    wing: null,         // the second helicopter (model/wingman.js), where a mission has one
    talk: null,         // who has said what on the radio (model/chatter.js)
    tanker: null,       // the fuel truck that comes to a helicopter with dry tanks (model/tanker.js), or null
    crew: null,         // what the ground crew of the forward base near the helicopter is at (model/crew.js), or null: they are at home
    front: null,        // the endless world's ledger (model/front.js), or null in a mission
    leaks: 0,           // drones that reached what they came for
    // what the fighting has changed on the ground (model/obstacles.js: wreck). Each is { mark, list }: the mark
    // changes whenever the list does, so the world's solids and the scenery's tiles know when they are stale.
    ruins: { mark: 0, list: [] },     // lots burnt out: { lot (world.js: lotKey), x, y, z, h: what is left stands this high, t: when }
    felled: { mark: 0, list: [] },    // trees brought down: { tree, x, y, z }
    fires: [],          // where a landmark was hit and burns (model/obstacles.js: lightFire): { x, y, z, size (m wide), t: when }
  };
}
