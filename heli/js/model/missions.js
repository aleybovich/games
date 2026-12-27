// The missions: who comes from where and when, what has to be done, and when a sortie is won or lost. Pure.
// Places are real (model/places.js); where exactly the enemy's air defence stands is game design.
//
// `MISSIONS` is what the menus show. `setupMission` fills state.mission and places what is there at the start;
// `stepMission` runs the script (waves by the clock or by what the player did) and keeps the objectives.
//   state.mission = { id, t, phase 'fly' | 'home' | 'over', objectives: [{ text, done, failed }], result '' | 'won' | 'lost',
//                     reason, spawnIndex, defended: [asset ids], flags: {}, pace (every wave's time is multiplied by it) }
// A sortie is won when every objective is done, and the last of them is always "land at an open base".
import { AIR, GROUND, SPAWN, VARY, FLIGHT, KA52, SOLID, HURRY } from './config.js';
import { worldOf } from './world.js';
import { newEntity } from './state.js';
import { outOfReach } from './tanker.js';
import { place } from './geo.js';
import { ASSETS, BASES, ENTRIES } from './places.js';
import { clamp, nextRandom } from './rng.js';

const KM = 1000;
const DEG = Math.PI / 180;
const at = (lat, lon) => place(lat, lon);
const headingTo = (fromX, fromZ, toX, toZ) => Math.atan2(toX - fromX, -(toZ - fromZ));

/**
 * What the mission list and the briefing show. hour: the time of day the sortie starts at. sky: the weather it is
 * flown in, a name from the engine's table (engine/moods.js); the hour still moves the sun.
 */
export const MISSIONS = [
  {
    id: 'first-watch', title: 'First watch', hour: 19.2, sky: 'golden', baseId: 'kulbakino', threatsNeeded: false,
    summary: 'A small evening wave comes up the estuary for Mykolaiv. Stop it.',
    briefing: [
      'Evening over Mykolaiv. Radar has six slow contacts coming up the Southern Buh from the sea, in two groups: Geran-2 strike drones with Gerbera decoys among them. They are going for the port and the Varvarivskyi bridge.',
      'Take off from Kulbakino and follow Control\'s bearings. Get behind a drone, let the gun turret track it and fire from 300 to 800 metres. Rockets work from behind too, from 200 metres to 1.2 km: with full aim help an amber ring comes up on the drone when a pair would fly to meet it. Do not shoot from closer than 150 metres: its 50 kg warhead goes off when it dies.',
      'When the sky is clear, land at any base to end the sortie. A base also rearms, refuels and repairs you in half a minute.',
    ],
  },
  {
    id: 'spotter', title: 'The spotter', hour: 15.5, sky: 'fair', baseId: 'kulbakino', threatsNeeded: false,
    summary: 'An Orlan-10 is circling the base at 1,800 m. Kill it before it calls a missile strike.',
    briefing: [
      'An Orlan-10 reconnaissance drone has found Kulbakino and is circling it at 1,800 metres. Once it has watched us for four minutes it will bring an Iskander down on the pad.',
      'Climb to it. It is small and slow: an R-60 will lock from about 2.5 km, or use the gun from below and behind.',
      'Two Lancet loitering munitions are following it in. They look for helicopters on the ground or in the hover, so do not sit still while they are about.',
    ],
  },
  {
    id: 'odesa-night', title: 'Odesa night', hour: 23.0, sky: 'moonlit', baseId: 'shkilnyi', threatsNeeded: false,
    summary: 'Three waves come in low over the sea for Odesa, Chornomorsk and Pivdennyi.',
    briefing: [
      'Night. Nineteen drones are coming across the sea from Crimea in three waves, a few metres above the water, for Odesa port, Chornomorsk and Pivdennyi. The last wave will split.',
      'Low over the sea they drop off the radar until they are near the coast: expect contacts to appear late. Two of the Gerans carry a rear-facing R-60. If one holds you in its tail camera for five seconds it fires, so do not sit behind them, and keep a thumb on the flares.',
      'You carry enough for one wave. Shkilnyi and FARP Koblevo will rearm you between them.',
    ],
  },
  {
    id: 'jets', title: 'Jets at dawn', hour: 5.9, sky: 'mist', baseId: 'mykolaiv-airport', threatsNeeded: false,
    summary: 'Jet-powered Geran-3s at 3,000 m, faster than you. Get in front of them.',
    briefing: [
      'Dawn. Four Geran-3 jet drones are inbound in two pairs at 2,500 to 3,500 metres for the Varvarivskyi bridge and the heat and power plant, with three ordinary Gerans coming up the river underneath them.',
      'A Geran-3 flies at 450 km/h: you cannot catch one. You are on patrol at 2,500 metres when they are seen: climb, get between it and the city and take it head-on or as it passes. Their jet engines are bright: the R-60 locks from 7 km.',
      'You have four missiles and there are four jets. Land and rearm between the pairs if you have spent any on the slow ones.',
    ],
  },
  {
    id: 'delta-boats', title: 'Boats in the delta', hour: 17.0, sky: 'overcast', baseId: 'farp-stanislav', threatsNeeded: true,
    summary: 'Six assault boats are crossing the Dnipro delta toward Kherson. Sink them.',
    briefing: [
      'Six assault boats have left Hola Prystan in two groups and are threading the channels of the Dnipro delta toward the islands below Kherson. If three of them land their troops on our bank, the islands are lost.',
      'Boats are gun and rocket targets: point the nose at one and the amber ring shows where a salvo will fall. A Shturm works too.',
      'The left bank is defended: a Strela-10, Igla teams and a ZU-23 near Hola Prystan. Heat seekers need to see you for two or three seconds: stay low, keep moving, and throw flares the moment the launch warning sounds.',
    ],
  },
  {
    id: 'kinburn', title: 'Kinburn Spit', hour: 20.3, sky: 'afterglow', baseId: 'farp-ochakiv', threatsNeeded: true,
    summary: 'Destroy the drone launchers, the radar and the depot on the spit, under a Tor.',
    briefing: [
      'The drones that hit Ochakiv are launched from Kinburn Spit, just across the water from the town. Destroy the three launchers, the surveillance radar and the ammunition dump.',
      'A Tor-M2 guards them. Its radar cannot see you below about 28 metres: cross the estuary on the deck, and if the warning receiver says RADAR LOCK, get lower or turn away. A Shturm reaches 5 km; the target must stay in front of you until it hits.',
      'Expect a pair of Ka-52s from the east about four minutes after your first shot. Be done by then, or meet them with R-60s.',
    ],
  },
  {
    id: 'convoy', title: 'The convoy', hour: 12.5, sky: 'cold', baseId: 'farp-snihurivka', threatsNeeded: true,
    summary: 'A supply convoy is driving from Nova Kakhovka to Oleshky. Destroy five of its six trucks.',
    briefing: [
      'A supply convoy is on the river road from Nova Kakhovka to Oleshky: six trucks, two BTR-82s and a Pantsir-S1, about forty minutes from its destination. Destroy at least five of the trucks.',
      'The Pantsir is the danger: it reaches 15 km and its radar sees anything above about 22 metres. Come in low from the high right bank, kill it first with a Shturm, then work along the column with rockets and the gun.',
      'There is a ZU-23 and Igla teams along the road, and a Ka-52 patrols over it.',
    ],
  },
  {
    id: 'long-night', title: 'The long night', hour: 22.0, sky: 'broken', baseId: 'kulbakino', threatsNeeded: false,
    summary: 'Wave after wave from every direction, each bigger than the last. How long can you hold?',
    briefing: [
      'Everything they have is coming, from the sea and from the east, at every town on the coast, and it will not stop.',
      'There is no winning this one: the night ends when three of the places you are guarding have been destroyed, or when you are. Your score is what you shot down.',
      'Every base on the map will rearm you. Choose which waves to meet and which you cannot reach.',
    ],
  },
];
/** The campaign's nights (model/campaign.js) are flown by one script of their own; the sortie's `night` says the rest. */
export const CAMPAIGN_MISSION = {
  id: 'campaign', title: 'Campaign', hour: 23, sky: 'moonlit', baseId: 'kulbakino', threatsNeeded: false,
  summary: 'Ten nights, and what is lost stays lost.', briefing: [],
};
export const missionById = id => (id === 'campaign' ? CAMPAIGN_MISSION : MISSIONS.find(mission => mission.id === id) || null);

// ---- placing things ---------------------------------------------------------------------------------------------

/**
 * The nearest point to (x, z) that is water or land as asked, and (when `occupied` is not null) on the asked side
 * of the front. Searched in rings; the same every time. If nothing fits nearby the asked point is used.
 */
const walls = [];
function standsClear(map, x, z) {
  worldOf(map).near(null, x, z, SOLID.SPAWN_CLEAR_M, walls);
  return walls.length === 0;
}
export function settle(map, x, z, water, occupied) {
  for (let ring = 0; ring * SPAWN.SETTLE_STEP_M <= SPAWN.SETTLE_MAX_M; ring++) {
    const count = Math.max(1, ring * 8);
    for (let k = 0; k < count; k++) {
      const angle = k / count * Math.PI * 2;
      const px = x + Math.sin(angle) * ring * SPAWN.SETTLE_STEP_M, pz = z - Math.cos(angle) * ring * SPAWN.SETTLE_STEP_M;
      if (map.isWater(px, pz) !== water) continue;
      if (occupied !== null && map.isOccupied(px, pz) !== occupied) continue;
      if (!water && !standsClear(map, px, pz)) continue;       // not in a house, nor hard against its wall
      return { x: px, z: pz };
    }
  }
  return { x, z };
}
function addEntity(state, kind, cls, x, y, z, yaw) {
  const spec = AIR[kind] || GROUND[kind];
  const ent = newEntity(state.nextId++, kind, cls, 'ru');
  ent.x = x;
  ent.y = y;
  ent.z = z;
  ent.yaw = (yaw % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  ent.hp = spec.hp;
  ent.maxHp = spec.hp;
  state.ents.push(ent);
  return ent;
}
function addGroup(state, goalName, size, quiet) {
  const group = { id: state.groups.length + 1, goal: goalName, size, alive: size, leaked: 0, called: false, cleared: false, quiet: Boolean(quiet) };
  state.groups.push(group);
  return group;
}
/** Where a goal is: an asset by its id, or a base as 'base:<id>'. */
function goalPoint(state, goal) {
  const list = goal.startsWith('base:') ? state.bases : state.assets;
  const id = goal.startsWith('base:') ? goal.slice(5) : goal;
  return list.find(item => item.id === id);
}
const threatsOff = state => state.options.threats === 'off';

/** An aircraft at `altM` over the ground, already flying. */
function spawnAir(state, map, kind, x, z, altM, yaw, goal) {
  const spec = AIR[kind];
  const ground = map.heightAt(x, z);
  const ent = addEntity(state, kind, 'air', x, ground + altM, z, yaw);
  ent.speed = spec.speedMs;
  ent.vx = Math.sin(yaw) * ent.speed;
  ent.vz = -Math.cos(yaw) * ent.speed;
  ent.ai.alt = altM;
  ent.ai.gnd = ground;
  ent.missiles = spec.rearMissile ? 1 : 0;
  if (!goal) return ent;
  const point = goalPoint(state, goal);
  ent.goalAsset = goal;
  ent.ai.gx = point.x;
  ent.ai.gz = point.z;
  return ent;
}
/** The point `distM` back along the line from its end, and the index of the line's point that follows it. */
function pointBefore(line, distM) {
  let left = distM;
  for (let i = line.length - 1; i > 0; i--) {
    const a = line[i - 1], b = line[i];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (left <= length) return { x: b.x + (a.x - b.x) * left / length, z: b.z + (a.z - b.z) * left / length, next: i };
    left -= length;
  }
  return { x: line[0].x, z: line[0].z, next: 1 };
}
// ---- no two flights alike ---------------------------------------------------------------------------------------
// The script says what a mission is: how many come, for which places, from which side. The rest is drawn from the
// sortie's own random numbers: the track, the shape of the group, who flies where in it, height, distance and gaps.

const between = (state, low, high) => low + (high - low) * nextRandom(state);
const oneOf = (state, list) => list[Math.floor(nextRandom(state) * list.length)];
/** The same things in another order. */
function shuffled(state, list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const k = Math.floor(nextRandom(state) * (i + 1));
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
}
/** Shapes of a group: the place of number i of n, as [to the right, back], in spacings of SPAWN.FORMATION_M. */
const SHAPES = {
  arrow: i => [(i % 2 ? 1 : -1) * Math.ceil(i / 2), Math.ceil(i / 2) * 0.7],
  line: (i, n) => [i - (n - 1) / 2, 0],
  trail: i => [(i % 2) * 0.4, i * 1.3],
  slant: (i, n) => [i - (n - 1) / 2, i * 0.9],
  halves: (i, n) => [(i < n / 2 ? -2 : 2) + (i % 2) * 0.8, (i % Math.ceil(n / 2)) * 0.9],
};
const SHAPE_NAMES = Object.keys(SHAPES);

/**
 * A wave of drones: { kinds, from, via: [{x, z}], goal, alt, altM, startKm, quiet }; altM: the least and the most its
 * height may come out as, where the briefing names it. They come from `from` (a point of
 * ENTRIES) by way of `via` to the goal; the wave is met `startKm` before the goal along that line, as if it had
 * flown the rest already. Each drone gets its own slot in a loose formation. The whole track is pushed to one side by
 * up to VARY.SIDE_M where it starts, less and less toward the goal.
 */
function spawnWave(state, map, wave) {
  const goal = goalPoint(state, wave.goal);
  const line = [wave.from, ...(wave.via || []), goal];
  const start = pointBefore(line, wave.startKm * between(state, 1, VARY.FARTHER) * KM);
  const ahead = line[start.next];
  const yaw = headingTo(start.x, start.z, ahead.x, ahead.z);
  const rightX = Math.cos(yaw), rightZ = Math.sin(yaw);
  const group = addGroup(state, wave.goal.startsWith('base:') ? '' : goal.name, wave.kinds.length, wave.quiet);
  const kinds = shuffled(state, wave.kinds), shape = SHAPES[oneOf(state, SHAPE_NAMES)];
  const drawn = wave.alt * between(state, VARY.LOWER, VARY.HIGHER), height = wave.altM ? clamp(drawn, ...wave.altM) : drawn;
  const push = between(state, -VARY.SIDE_M, VARY.SIDE_M);
  const whole = Math.hypot(goal.x - start.x, goal.z - start.z);
  const pushAt = point => push * Math.min(1, Math.hypot(goal.x - point.x, goal.z - point.z) / whole);
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i] === 'geran2armed' && threatsOff(state) ? 'geran2' : kinds[i];
    const [right, behind] = shape(i, kinds.length);
    const side = (right + between(state, -VARY.LOOSE, VARY.LOOSE)) * SPAWN.FORMATION_M;
    const back = (behind + between(state, 0, VARY.LOOSE)) * SPAWN.FORMATION_M;
    const alt = height + (i % 3) * 15;
    const off = side + pushAt(start);
    const x = start.x + rightX * off - Math.sin(yaw) * back, z = start.z + rightZ * off + Math.cos(yaw) * back;
    const ent = spawnAir(state, map, kind, x, z, alt, yaw, wave.goal);
    ent.group = group.id;
    for (let k = start.next; k < line.length - 1; k++) {
      const aside = side * 0.6 + pushAt(line[k]);
      ent.route.push({ x: line[k].x + rightX * aside, z: line[k].z + rightZ * aside, alt });
    }
  }
  return group;
}
/**
 * A ground or sea unit: { kind, x, z, headingDeg, route: [{x, z}], loop, known }. It is moved onto the nearest
 * land held by Russia (a boat: onto water). With threats off, air defence is not placed at all.
 */
function spawnUnit(state, map, unit) {
  const spec = GROUND[unit.kind];
  if (threatsOff(state) && (spec.sam || unit.kind === 'zu23')) return null;
  const sea = Boolean(spec.sea);
  const spot = settle(map, unit.x, unit.z, sea, sea ? null : true);
  const yaw = unit.route && unit.route.length ? headingTo(spot.x, spot.z, unit.route[0].x, unit.route[0].z) : (unit.headingDeg || 0) * DEG;
  const ent = addEntity(state, unit.kind, sea ? 'sea' : 'ground', spot.x, map.heightAt(spot.x, spot.z), spot.z, yaw);
  ent.missiles = spec.missiles || 0;
  ent.known = Boolean(unit.known);
  ent.loop = Boolean(unit.loop);
  for (const point of unit.route || []) ent.route.push({ x: point.x, z: point.z, alt: 0 });
  return ent;
}
/** A Ka-52 on a patrol loop. With threats off there are none. */
function spawnGunship(state, map, x, z, route, group) {
  if (threatsOff(state)) return null;
  const yaw = headingTo(x, z, route[0].x, route[0].z);
  const ent = spawnAir(state, map, 'ka52', x, z, AIR.ka52.altM[0] + 40, yaw, '');
  ent.missiles = KA52.MISSILES;
  ent.loop = true;
  ent.ai.mode = 'patrol';
  ent.group = group ? group.id : 0;
  for (const point of route) ent.route.push({ x: point.x, z: point.z, alt: AIR.ka52.altM[0] + 40 });
  return ent;
}

// ---- telling the pilot ------------------------------------------------------------------------------------------

/** A call on the radio. An urgent one (the pilot must hear it now) goes in front of everything else that is being said. */
function radio(state, text, from = 'control', urgent = false) {
  if (urgent) state.events.push({ type: 'radio', from, urgent: true, text });
  else state.events.push({ type: 'radio', from, text });
}
function setObjective(state, index, done, failed) {
  const objective = state.mission.objectives[index];
  if (objective.done === done && objective.failed === failed) return;
  objective.done = done;
  objective.failed = failed;
  state.events.push({ type: 'objective', index, done, failed });
}
function endMission(state, result, reason) {
  const mission = state.mission;
  if (mission.result) return;
  mission.result = result;
  mission.reason = reason;
  mission.phase = 'over';
  state.events.push({ type: 'end', result, reason });
}
function countAlive(state, test) {
  let count = 0;
  for (let i = 0; i < state.ents.length; i++) if (state.ents[i].alive && test(state.ents[i])) count += 1;
  return count;
}
const isRaider = ent => ent.cls === 'air' && ent.kind !== 'ka52';
const isLancet = ent => ent.kind === 'lancet';
const isBoat = ent => ent.kind === 'boat';
const isArrivedTruck = ent => ent.kind === 'truck' && Boolean(ent.ai.arrived);
function baseWasStruck(state) {
  for (let i = 0; i < state.bases.length; i++) if (state.bases[i].closedUntil > 0) return true;
  return false;
}
function assetsLost(state) {
  let lost = 0;
  for (let i = 0; i < state.assets.length; i++) if (state.assets[i].hp <= 0) lost += 1;
  return lost;
}
/** How many waves there are and when each comes: the script's, or a campaign night's own groups. */
const waveCount = (state, script) => (state.mission.night ? state.mission.night.groups.length : script.waves.length);
function waveTime(state, script, index) {
  const { night, pace } = state.mission;
  if (!night) return script.waves[index].at * pace;
  let at = 0;
  for (let i = 0; i <= index; i++) at += night.groups[i].gapS;
  return at * pace;
}
const wavesSpent = (state, script) => state.mission.spawnIndex >= waveCount(state, script);

/** Objective 0 of a mission against drones: done when the last is gone, failed when more got through than were shot down. */
function stopRaiders(state, script) {
  if (!wavesSpent(state, script) || countAlive(state, isRaider) > 0) return;
  let shot = state.wing ? state.wing.kills : 0;
  for (const kind of Object.keys(state.kills)) if (AIR[kind] && kind !== 'ka52') shot += state.kills[kind];
  const failed = !state.mission.objectives[0].done && state.leaks > shot;
  setObjective(state, 0, !failed, failed);
  if (failed) endMission(state, 'lost', 'through');
}

// ---- the scripts ------------------------------------------------------------------------------------------------

// the way up the Southern Buh from the estuary to Mykolaiv
const ESTUARY = at(46.5800, 32.0677);
const BUH = [at(46.6790, 31.9435), at(46.7599, 31.9173), at(46.8229, 31.9304), at(46.8544, 31.9565), at(46.8859, 31.9958), at(46.9129, 32.0049)];

/** Which of the two places the first group goes for; the second group takes the other. */
const firstGoal = state => firstWatch.defended[state.mission.pace < 1 ? 0 : 1];
const firstWatch = {
  wing: true,
  defended: ['mykolaiv-port', 'varvarivskyi-bridge'],
  objectives: ['Shoot down the drones before they reach Mykolaiv'],
  waves: [
    { at: 2, run: state => radio(state, 'Control: drones are over the estuary, coming north for Mykolaiv. Take off and steer south.') },
    { at: 0, run: (state, map) => spawnWave(state, map, { kinds: ['geran2', 'gerbera', 'geran2'], from: ENTRIES.seaSouthEast, via: [ESTUARY, ...BUH], goal: firstGoal(state), alt: 160, startKm: 17 }) },
    { at: 150, run: (state, map) => spawnWave(state, map, { kinds: ['geran2', 'geran2', 'gerbera'], from: ENTRIES.seaSouthEast, via: [ESTUARY, ...BUH], goal: firstWatch.defended.find(id => id !== firstGoal(state)), alt: 240, startKm: 30 }) },
  ],
  step(state) {
    stopRaiders(state, firstWatch);
  },
};

const ORLAN_OUT_M = 6500;              // from the base, on any side of it
const spotter = {
  defended: [],
  objectives: ['Shoot down the Orlan before it calls a strike', 'Deal with the Lancets'],
  setup(state, map) {
    const base = goalPoint(state, 'base:kulbakino');
    const bearing = between(state, 0, 2 * Math.PI);
    const x = base.x + Math.sin(bearing) * ORLAN_OUT_M, z = base.z - Math.cos(bearing) * ORLAN_OUT_M;
    const orlan = spawnAir(state, map, 'orlan', x, z, 1800, headingTo(x, z, base.x, base.z), 'base:kulbakino');
    orlan.group = addGroup(state, '', 1, false).id;
  },
  waves: [
    { at: 2, run: state => radio(state, 'Control: an Orlan is coming overhead at 1,800 metres. Climb and kill it before it calls a strike on the base.') },
    { at: 100, run: (state, map) => spawnWave(state, map, { kinds: ['lancet', 'lancet'], from: ENTRIES.east, goal: 'base:kulbakino', alt: 420, startKm: 9 }) },
    { at: 104, run: state => radio(state, 'Control: two Lancets inbound from the east. They hunt helicopters that sit still.') },
  ],
  step(state) {
    if (baseWasStruck(state) && !state.mission.objectives[0].done) {
      setObjective(state, 0, false, true);
      endMission(state, 'lost', 'strike');
      return;
    }
    setObjective(state, 0, (state.kills.orlan || 0) > 0, false);
    setObjective(state, 1, wavesSpent(state, spotter) && countAlive(state, isLancet) === 0, false);
  },
};

const SEA_TO_ODESA = [at(46.3551, 31.1652)];
const SEA_TO_CHORNOMORSK = [at(46.2472, 31.1652)];
const SEA_TO_PIVDENNYI = [at(46.4451, 31.2960)];
const odesaNight = {
  wing: true,
  defended: ['odesa-port', 'chornomorsk-port', 'pivdennyi-port'],
  objectives: ['Shoot down the drones before they reach the ports'],
  waves: [
    { at: 2, run: state => radio(state, 'Control: the first wave is over the sea south-east of Odesa, very low. We will lose them on radar until they are close.') },
    { at: 0, run: (state, map) => spawnWave(state, map, { kinds: ['geran2', 'geran2', 'gerbera', 'geran2', 'gerbera', 'geran2'], from: ENTRIES.seaSouth, via: SEA_TO_ODESA, goal: 'odesa-port', alt: 45, startKm: 18 }) },
    { at: 200, run: (state, map) => spawnWave(state, map, { kinds: ['geran2', 'geran2armed', 'geran2', 'gerbera', 'geran2', 'geran2'], from: ENTRIES.seaSouth, via: SEA_TO_CHORNOMORSK, goal: 'chornomorsk-port', alt: 70, startKm: 27 }) },
    { at: 420, run: (state, map) => spawnWave(state, map, { kinds: ['geran2', 'geran2armed', 'gerbera', 'geran2'], from: ENTRIES.seaSouth, via: SEA_TO_PIVDENNYI, goal: 'pivdennyi-port', alt: 45, startKm: 28 }) },
    { at: 421, run: (state, map) => spawnWave(state, map, { kinds: ['geran2', 'gerbera', 'geran2'], from: ENTRIES.seaSouth, via: SEA_TO_ODESA, goal: 'odesa-port', alt: 60, startKm: 27 }) },
    { at: 424, run: state => radio(state, 'Control: the last wave has split: one part for Pivdennyi, one for Odesa.') },
  ],
  step(state) {
    stopRaiders(state, odesaNight);
  },
};

const JETS_ALT_M = [2500, 3480];       // the briefing's 2,500 to 3,500 m, with room for the slots of the group
const jets = {
  wing: true,
  startsUp: 2500,                      // on patrol already: from the pad it is four minutes of climbing to meet them
  defended: ['varvarivskyi-bridge', 'mykolaiv-power', 'mykolaiv-port'],
  objectives: ['Shoot down the Geran-3 jets and the drones under them'],
  waves: [
    { at: 2, run: state => radio(state, 'Control: two fast contacts from the south-east at 3,000 metres, and slow ones on the river. Get up to them now.') },
    { at: 0, run: (state, map) => spawnWave(state, map, { kinds: ['geran3', 'geran3'], from: ENTRIES.seaSouthEast, goal: 'varvarivskyi-bridge', alt: 3000, altM: JETS_ALT_M, startKm: 25 }) },
    { at: 30, run: (state, map) => spawnWave(state, map, { kinds: ['geran2', 'geran2', 'geran2'], from: ENTRIES.seaSouth, via: [ESTUARY, ...BUH], goal: 'mykolaiv-port', alt: 130, startKm: 27 }) },
    { at: 150, run: (state, map) => spawnWave(state, map, { kinds: ['geran3', 'geran3'], from: ENTRIES.east, goal: 'mykolaiv-power', alt: 2600, altM: JETS_ALT_M, startKm: 40 }) },
    { at: 154, run: state => radio(state, 'Control: second pair of jets, from the east this time, for the power plant.') },
  ],
  step(state) {
    stopRaiders(state, jets);
  },
};

// two ways through the channels of the delta, found on the map so that they stay on water
const BOATS_WEST = [[46.5373, 32.5321], [46.5485, 32.5484], [46.5542, 32.5501], [46.5530, 32.5141], [46.5744, 32.4830], [46.5789, 32.4781], [46.6036, 32.4765], [46.6081, 32.4716], [46.6160, 32.4732]].map(([lat, lon]) => at(lat, lon));
const BOATS_EAST = [[46.5440, 32.6106], [46.5474, 32.6007], [46.5474, 32.5909], [46.5542, 32.5811], [46.5429, 32.5599], [46.5463, 32.5484], [46.5598, 32.5550], [46.5722, 32.5713], [46.5901, 32.5828], [46.5935, 32.5811], [46.5969, 32.5484], [46.6003, 32.5435], [46.6070, 32.5435], [46.6194, 32.5550], [46.6228, 32.5599], [46.6205, 32.5648]].map(([lat, lon]) => at(lat, lon));
const BOATS_MAY_LAND = 2;
function spawnBoats(state, map, channel, count) {
  for (let i = 0; i < count; i++) {
    const back = i * SPAWN.COLUMN_M;
    const yaw = headingTo(channel[0].x, channel[0].z, channel[1].x, channel[1].z);
    spawnUnit(state, map, { kind: 'boat', x: channel[0].x - Math.sin(yaw) * back, z: channel[0].z + Math.cos(yaw) * back, route: channel.slice(1), known: true });
  }
}
const deltaBoats = {
  defended: [],
  objectives: ['Sink the assault boats (no more than ' + BOATS_MAY_LAND + ' may land)'],
  setup(state, map) {
    // (both stand in the open beside Hola Prystan, with a view north over the channels: among its houses they
    // could neither see nor be seen)
    spawnUnit(state, map, { kind: 'strela', ...at(46.5098, 32.5317), headingDeg: 330 });
    spawnUnit(state, map, { kind: 'manpads', ...at(46.5314, 32.5713), headingDeg: 0 });
    spawnUnit(state, map, { kind: 'manpads', ...at(46.5320, 32.6286), headingDeg: 0 });
    spawnUnit(state, map, { kind: 'zu23', ...at(46.5327, 32.5557), headingDeg: 340 });
    spawnBoats(state, map, BOATS_WEST, 3);
  },
  waves: [
    { at: 2, run: state => radio(state, 'Control: three boats have left Hola Prystan, heading north through the delta. Steer east, 30 km.') },
    { at: 120, run: (state, map) => spawnBoats(state, map, BOATS_EAST, 3) },
    { at: 122, run: state => radio(state, 'Control: a second group of three boats is out, further east.') },
  ],
  step(state) {
    const flags = state.mission.flags;
    for (let i = 0; i < state.ents.length; i++) {
      const ent = state.ents[i];
      if (ent.kind !== 'boat' || !ent.alive || !ent.ai.arrived) continue;
      ent.alive = false;
      ent.ai.mode = 'gone';
      flags.landed = (flags.landed || 0) + 1;
      radio(state, 'Control: a boat has reached our bank and landed its troops.');
    }
    if ((flags.landed || 0) > BOATS_MAY_LAND) {
      setObjective(state, 0, false, true);
      endMission(state, 'lost', 'boats');
      return;
    }
    setObjective(state, 0, wavesSpent(state, deltaBoats) && countAlive(state, isBoat) === 0, false);
  },
};

const KA52_AFTER_FIRST_SHOT_S = 60;         // they lift then, and reach the targets about three minutes later
const KINBURN_PATROL = [at(46.5171, 31.7930), at(46.5260, 31.6361), at(46.5036, 31.6884), at(46.5081, 31.8454)];
const kinburn = {
  defended: [],
  objectives: ['Destroy the three drone launchers', 'Destroy the radar', 'Destroy the ammunition dump'],
  setup(state, map) {
    spawnUnit(state, map, { kind: 'launcher', ...at(46.5215, 31.6753), headingDeg: 20, known: true });
    spawnUnit(state, map, { kind: 'launcher', ...at(46.5171, 31.6949), headingDeg: 10, known: true });
    spawnUnit(state, map, { kind: 'launcher', ...at(46.5233, 31.7146), headingDeg: 350, known: true });
    spawnUnit(state, map, { kind: 'radar', ...at(46.5153, 31.7407), known: true });
    spawnUnit(state, map, { kind: 'depot', ...at(46.5126, 31.7669), known: true });
    spawnUnit(state, map, { kind: 'tor', ...at(46.5108, 31.7211), headingDeg: 0, known: true });
    spawnUnit(state, map, { kind: 'manpads', ...at(46.5260, 31.6557) });
    spawnUnit(state, map, { kind: 'manpads', ...at(46.5171, 31.7865) });
  },
  waves: [
    { at: 2, run: state => radio(state, 'Control: the targets are on the spit, south-east across the water, 19 km. Stay under 25 metres: the Tor is awake.') },
  ],
  step(state, map) {
    const flags = state.mission.flags;
    if (!flags.gunships && state.firstShotT >= 0 && state.t - state.firstShotT >= KA52_AFTER_FIRST_SHOT_S && !threatsOff(state)) {
      flags.gunships = true;
      const from = at(46.5036, 31.9762);
      const group = addGroup(state, '', 2, true);
      spawnGunship(state, map, from.x, from.z, KINBURN_PATROL, group);
      spawnGunship(state, map, from.x + 400, from.z + 300, KINBURN_PATROL, group);
      radio(state, 'Control: two Ka-52s have lifted east of you and are coming along the spit. Three minutes.');
    }
    setObjective(state, 0, (state.kills.launcher || 0) >= 3, false);
    setObjective(state, 1, (state.kills.radar || 0) >= 1, false);
    setObjective(state, 2, (state.kills.depot || 0) >= 1, false);
  },
};

// (it bends round the villages: no truck drives through a house)
const ROAD = [at(46.7195, 33.1534), at(46.7078, 33.0749), at(46.7033, 32.9964), at(46.6968, 32.9799), at(46.6970, 32.9703), at(46.6745, 32.9179), at(46.6726, 32.8790), at(46.6475, 32.8722), at(46.6308, 32.8348), at(46.6250, 32.8198),
  at(46.6160, 32.8031), at(46.6052, 32.7675), at(46.6000, 32.7400)];
const CONVOY = ['btr', 'truck', 'truck', 'truck', 'pantsir', 'truck', 'truck', 'truck', 'btr'];
const CONVOY_PATROL = [at(46.6970, 33.0487), at(46.6250, 32.8656), at(46.5800, 32.8918), at(46.6520, 33.1011)];
const TRUCKS_NEEDED = 5;
const TRUCKS_MAY_ARRIVE = 1;
const convoy = {
  defended: [],
  objectives: ['Destroy at least ' + TRUCKS_NEEDED + ' of the 6 supply trucks before they reach Oleshky'],
  setup(state, map) {
    const yaw = headingTo(ROAD[0].x, ROAD[0].z, ROAD[1].x, ROAD[1].z);
    const order = [CONVOY[0], ...shuffled(state, CONVOY.slice(1, -1)), CONVOY[CONVOY.length - 1]];     // a BTR at each end
    for (let i = 0; i < order.length; i++) {
      const back = i * SPAWN.COLUMN_M;
      spawnUnit(state, map, { kind: order[i], x: ROAD[0].x - Math.sin(yaw) * back, z: ROAD[0].z + Math.cos(yaw) * back, route: ROAD.slice(1), known: order[i] === 'truck' });
    }
    spawnUnit(state, map, { kind: 'zu23', ...at(46.6565, 32.8983), headingDeg: 0 });
    spawnUnit(state, map, { kind: 'manpads', ...at(46.6835, 32.9572) });
    spawnUnit(state, map, { kind: 'manpads', ...at(46.6295, 32.8329) });
    const from = CONVOY_PATROL[3];
    spawnGunship(state, map, from.x, from.z, CONVOY_PATROL, addGroup(state, '', 1, true));
  },
  waves: [
    { at: 2, run: state => radio(state, 'Control: the convoy is on the river road, driving west for Oleshky. Steer 150, 45 km. A Pantsir rides with it: stay low.') },
  ],
  step(state) {
    const arrived = countAlive(state, isArrivedTruck);
    const flags = state.mission.flags;
    if (arrived > (flags.arrived || 0)) radio(state, 'Control: a truck has reached Oleshky.');
    flags.arrived = arrived;
    if (arrived > TRUCKS_MAY_ARRIVE && !state.mission.objectives[0].done) {
      setObjective(state, 0, false, true);
      endMission(state, 'lost', 'convoy');
      return;
    }
    setObjective(state, 0, (state.kills.truck || 0) >= TRUCKS_NEEDED, false);
  },
};

const LONG_NIGHT = {
  FIRST_S: 5, GAP_S: 150, GAP_LESS_S: 6, GAP_MIN_S: 80,     // waves come closer together as the night goes on
  SIZE: 3, SIZE_MORE: 0.7, SIZE_MAX: 12,
  START_KM: 19, START_MORE_KM: 8,
  REACH_KM: 24, REACH_MORE_KM: 15,                         // early waves go for places near the helicopter, later ones anywhere
  CHANCE_SPEED_MS: 80, CHANCE_SPARE_S: 45,                 // a wave starts far enough out for the helicopter to get there first
  ASSET_HP: 3,                                             // the defences are worn down: three hits destroy a place
  LOST_ASSETS: 3,
};
const ENTRY_KEYS = Object.keys(ENTRIES);
/** The mix of a long-night wave: mostly Gerans, decoys among them, and later jets, armed drones and a cruise missile. */
function longNightKind(state, wave) {
  const roll = nextRandom(state);
  if (wave >= 5 && roll < 0.06) return 'kh101';
  if (wave >= 3 && roll < 0.18) return 'geran3';
  if (wave >= 2 && roll < 0.28) return 'geran2armed';
  return roll < 0.5 ? 'gerbera' : 'geran2';
}
function longNightWave(state, map) {
  const flags = state.mission.flags;
  const wave = flags.wave || 0;
  const size = Math.min(LONG_NIGHT.SIZE_MAX, Math.round(LONG_NIGHT.SIZE + wave * LONG_NIGHT.SIZE_MORE));
  const kinds = [];
  for (let i = 0; i < size; i++) kinds.push(longNightKind(state, wave));
  const standing = state.assets.filter(asset => asset.hp > 0);
  const flightM = asset => Math.hypot(asset.x - state.heli.x, asset.z - state.heli.z);
  const reachM = (LONG_NIGHT.REACH_KM + wave * LONG_NIGHT.REACH_MORE_KM) * KM;
  const near = standing.filter(asset => flightM(asset) < reachM);
  const choice = near.length ? near : standing;
  const asset = choice[Math.floor(nextRandom(state) * choice.length)];
  const from = ENTRIES[ENTRY_KEYS[Math.floor(nextRandom(state) * ENTRY_KEYS.length)]];
  const fast = kinds.includes('geran3') || kinds.includes('kh101');
  const warningS = flightM(asset) / LONG_NIGHT.CHANCE_SPEED_MS + LONG_NIGHT.CHANCE_SPARE_S;
  const startKm = Math.max(LONG_NIGHT.START_KM + (fast ? 20 : 0), warningS * AIR.geran2.speedMs / KM) + nextRandom(state) * LONG_NIGHT.START_MORE_KM;
  spawnWave(state, map, { kinds, from, goal: asset.id, alt: 60 + Math.floor(nextRandom(state) * 5) * 60, startKm });
  flags.wave = wave + 1;
  flags.nextT = state.mission.t + Math.max(LONG_NIGHT.GAP_MIN_S, LONG_NIGHT.GAP_S - wave * LONG_NIGHT.GAP_LESS_S);
}
const longNight = {
  wing: true,
  endless: true,
  defended: [],
  objectives: ['Hold the coast for as long as you can'],
  setup(state) {
    for (const asset of state.assets) {
      asset.hp = LONG_NIGHT.ASSET_HP;
      asset.maxHp = LONG_NIGHT.ASSET_HP;
    }
    state.mission.flags.nextT = LONG_NIGHT.FIRST_S;
  },
  waves: [],
  step(state, map) {
    if (assetsLost(state) >= LONG_NIGHT.LOST_ASSETS) {
      setObjective(state, 0, false, true);
      endMission(state, 'lost', 'assets');
      return;
    }
    if (state.mission.t >= state.mission.flags.nextT) longNightWave(state, map);
  },
};

/** A night of the campaign: nothing that is hit ends the sortie, only the helicopter lost or the sky empty and home. */
const campaign = {
  wing: true,
  defended: [],
  objectives: ['Stop the drones'],
  setup(state) {
    const { night } = state.mission;
    state.mission.sky = night.sky;
    state.mission.objectives[0].text = 'Stop tonight\'s ' + night.groups.reduce((sum, group) => sum + group.kinds.length, 0);
    state.mission.defended = [...new Set(night.groups.map(group => group.goal).filter(goal => !goal.startsWith('base:')))];
    for (const asset of state.assets) {
      asset.hp = night.places[asset.id];
      asset.maxHp = night.placeHp;
    }
    for (const base of state.bases) if (base.id === night.closed) base.closedUntil = 1e9;
    state.radarShare = night.radar;
  },
  waves: [],
  step(state) {
    setObjective(state, 0, wavesSpent(state, campaign) && countAlive(state, isRaider) === 0, false);
  },
};
/** The way in for a group: up the river to Mykolaiv from the sea, straight in for the rest. */
function nightWave(state, map, group) {
  const goal = goalPoint(state, group.goal), river = group.goal === 'mykolaiv-port' || group.goal === 'varvarivskyi-bridge';
  const jets = group.kinds.includes('geran3');
  spawnWave(state, map, {
    ...group, from: ENTRIES[group.from], via: river && group.from.startsWith('sea') && !jets ? [ESTUARY, ...BUH] : [], altM: jets ? JETS_ALT_M : null,
  });
  if (group.goal.startsWith('base:')) radio(state, 'Control: that group is coming for ' + goal.name + '.');
}

const SCRIPTS = {
  campaign,
  'first-watch': firstWatch, spotter, 'odesa-night': odesaNight, jets,
  'delta-boats': deltaBoats, kinburn, convoy, 'long-night': longNight,
};
const LAND_TEXT = 'Land at any open base to end the sortie';

// ---- setting up and running -------------------------------------------------------------------------------------

/** Fills state.mission and places what the mission starts with. The bases and assets must already be in the state. */
export function setupMission(state, map, id, night = null) {
  const script = SCRIPTS[id];
  if (!script) throw new Error('No such mission: ' + id);
  const texts = script.endless ? script.objectives : [...script.objectives, LAND_TEXT];
  state.mission = {
    id, t: 0, phase: 'fly', result: '', reason: '', spawnIndex: 0,
    objectives: texts.map(text => ({ text, done: false, failed: false })),
    defended: [...script.defended], flags: {}, pace: between(state, VARY.SOONER, VARY.LATER),
    sooner: 0,                         // by so many seconds the waves come before their time (hurry)
  };
  if (night) state.mission.night = night;
  if (script.setup) script.setup(state, map);
}
/** The missions flown with a second helicopter: those against drones. */
export const hasWing = id => Boolean(SCRIPTS[id].wing);
/** How high over the ground a mission finds the helicopter flying, or 0 when it stands on its pad. */
export const startsUpM = id => SCRIPTS[id].startsUp || 0;
/** Nothing left in the sky and the player up there waiting: the next wave is on its way already. (On a pad there is time to rearm.) */
function hurry(state, script) {
  const mission = state.mission, flags = mission.flags;
  if (!script.wing || mission.t < 1 || state.heli.landed || !flags.met) return;
  if (countAlive(state, isRaider) > 0) return;
  flags.met = false;
  if (script.endless) flags.nextT = Math.min(flags.nextT, mission.t + HURRY.NEXT_S);
  else if (mission.spawnIndex < waveCount(state, script)) {
    mission.sooner = Math.max(mission.sooner, waveTime(state, script, mission.spawnIndex) - mission.t - HURRY.NEXT_S);
  }
}
function runWaves(state, map, script) {
  const mission = state.mission;
  while (mission.spawnIndex < waveCount(state, script) && waveTime(state, script, mission.spawnIndex) <= mission.t + mission.sooner) {
    if (mission.night) nightWave(state, map, mission.night.groups[mission.spawnIndex]);
    else script.waves[mission.spawnIndex].run(state, map);
    mission.spawnIndex += 1;
  }
}
/** True when the sortie is over for a reason every mission shares: the helicopter, dry tanks behind the front, a defended place. */
function commonLoss(state, map) {
  const heli = state.heli, mission = state.mission;
  if (!heli.alive) {
    endMission(state, 'lost', 'heli');
    return true;
  }
  // (dry in a field on our side of the front a fuel truck comes: tanker.js)
  if (heli.landed && heli.dryT > FLIGHT.NO_FUEL_END_S && !onOpenBase(state) && outOfReach(state, map)) {
    radio(state, 'Control: you are down behind their lines. No fuel truck can get to you there.', 'control', true);
    endMission(state, 'lost', 'front');
    return true;
  }
  if (mission.night) return false;
  for (let i = 0; i < state.assets.length; i++) {
    const asset = state.assets[i];
    if (asset.hp > 0 || !mission.defended.includes(asset.id)) continue;
    radio(state, 'Control: ' + asset.name + ' is destroyed.', 'control', true);
    endMission(state, 'lost', 'asset');
    return true;
  }
  return false;
}
function onOpenBase(state) {
  const heli = state.heli;
  if (!heli.landed || !heli.baseId) return false;
  for (let i = 0; i < state.bases.length; i++) {
    if (state.bases[i].id === heli.baseId) return state.bases[i].closedUntil <= state.t;
  }
  return false;
}
/** The last objective: with everything else done the pilot is called home, and the sortie is won on the pad. */
function stepHome(state) {
  const mission = state.mission, objectives = mission.objectives;
  const last = objectives.length - 1;
  for (let i = 0; i < last; i++) if (!objectives[i].done) return;
  if (mission.phase === 'fly') {
    mission.phase = 'home';
    radio(state, 'Control: good work, that is all of it. Come home and land.');
  }
  if (!onOpenBase(state)) return;
  setObjective(state, last, true, false);
  endMission(state, 'won', 'done');
}
/** One step of the mission: its clock, its waves, its objectives, and whether the sortie has ended. */
export function stepMission(state, map, dt) {
  const mission = state.mission;
  if (!mission) return;
  mission.t += dt;
  if (mission.result) return;
  const script = SCRIPTS[mission.id];
  // waves are sorted by time when the scripts are built (see below), so the clock only has to look at the next one
  if (countAlive(state, isRaider) > 0) mission.flags.met = true;
  else hurry(state, script);
  runWaves(state, map, script);
  if (commonLoss(state, map)) return;
  script.step(state, map);
  if (mission.result || script.endless) return;
  stepHome(state);
}
for (const script of Object.values(SCRIPTS)) script.waves.sort((a, b) => a.at - b.at);

/** For the checks in tests/harness/sim-run.mjs: every mission's fixed routes, by name. */
export const MISSION_ROUTES = { BUH: [ESTUARY, ...BUH], BOATS_WEST, BOATS_EAST, ROAD, KINBURN_PATROL, CONVOY_PATROL };
