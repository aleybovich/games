// Flies every mission on the real map with a scripted pilot and prints what happened, after a table that checks
// where each mission's units stand (land or water, whose ground). Development only.
//   HELI_SHOT_MODULES=<dir with node_modules/pngjs> node tests/harness/sim-run.mjs [missionId] [--threats off|easy|real] [--minutes n] [--quiet]
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createMapData, COVER } from '../../js/model/mapdata.js';
import { createSim, stepSim, MISSIONS } from '../../js/model/sim.js';
import { MISSION_ROUTES } from '../../js/model/missions.js';
import { GROUND, STEP_S } from '../../js/model/config.js';
import { createPilot, pilotStep } from './pilot.mjs';

const modules = process.env.HELI_SHOT_MODULES;
if (!modules) throw new Error('Set HELI_SHOT_MODULES to a folder with node_modules/pngjs');
const { PNG } = createRequire(path.join(modules, 'noop.js'))('pngjs');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The map as the game loads it: the four pictures as RGBA byte arrays, and the roads, railways and towns. */
export function loadMap() {
  const pictures = {};
  for (const name of ['height', 'cover1', 'cover2', 'aux']) {
    pictures[name] = new Uint8Array(PNG.sync.read(readFileSync(path.join(root, 'data', name + '.png'))).data);
  }
  return createMapData(pictures, JSON.parse(readFileSync(path.join(root, 'data', 'lines.json'), 'utf8')), new Uint8Array(readFileSync(path.join(root, 'data', 'towns.bin'))).buffer);
}

const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const only = args.find(arg => MISSIONS.some(mission => mission.id === arg));
const threats = flag('--threats', 'easy');
const minutes = Number(flag('--minutes', 40));
const quiet = args.includes('--quiet');
const LOW_MISSIONS = { 'delta-boats': 10, kinburn: 10, convoy: 10 };
const pad = (text, width) => String(text).padEnd(width);

function placementTable(map) {
  console.log('\nWhere the units stand (threats real, so everything is placed):');
  console.log(pad('mission', 13) + pad('unit', 10) + pad('x', 9) + pad('z', 9) + pad('surface', 9) + pad('held by', 9) + 'ok');
  let bad = 0;
  for (const mission of MISSIONS) {
    const state = createSim(map, mission.id, { threats: 'real' });
    const input = { sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] };
    for (let i = 0; i < 130 / STEP_S; i++) stepSim(state, map, input, STEP_S);     // the delta's second group is out by then
    for (const ent of state.ents) {
      if (ent.cls === 'air') continue;
      const water = map.isWater(ent.x, ent.z), occupied = map.isOccupied(ent.x, ent.z);
      const wet = map.coverAt(COVER.water, ent.x, ent.z) > 0.2;
      const ok = GROUND[ent.kind].sea ? (water || wet) : (!water && occupied);
      if (!ok) bad += 1;
      console.log(pad(mission.id, 13) + pad(ent.kind, 10) + pad(Math.round(ent.x), 9) + pad(Math.round(ent.z), 9)
        + pad(water ? 'water' : wet ? 'shallows' : 'land', 9) + pad(occupied ? 'Russia' : 'Ukraine', 9) + (ok ? 'ok' : 'WRONG'));
    }
  }
  console.log(bad ? bad + ' unit(s) misplaced' : 'all units stand where they should');
  console.log('\nRoutes: share of each over water (map cells more than half water / more than a fifth):');
  for (const [name, route] of Object.entries(MISSION_ROUTES)) {
    let wet = 0, shallow = 0, total = 0, occupied = 0;
    for (let k = 1; k < route.length; k++) {
      const a = route[k - 1], b = route[k];
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      for (let s = 0; s < length; s += 50) {
        const x = a.x + (b.x - a.x) * s / length, z = a.z + (b.z - a.z) * s / length;
        total += 1;
        if (map.isWater(x, z)) wet += 1;
        if (map.coverAt(COVER.water, x, z) > 0.2) shallow += 1;
        if (map.isOccupied(x, z)) occupied += 1;
      }
    }
    console.log(pad(name, 16) + pad(Math.round(100 * wet / total) + '% / ' + Math.round(100 * shallow / total) + '%', 14) + 'Russian-held ' + Math.round(100 * occupied / total) + '%');
  }
}

function fly(map, mission) {
  const state = createSim(map, mission.id, { threats, seed: 7 });
  const pilot = createPilot({ lowM: LOW_MISSIONS[mission.id] || 0 });
  const input = { sx: 0, sy: 0, lift: 0, fireGun: false, cmd: [] };
  const seen = { hit: 0, impact: 0, launch: 0, landed: 0, service: 0, warn: {} };
  const started = performance.now();
  let steps = 0;
  while (state.t < minutes * 60 && !state.mission.result) {
    pilotStep(pilot, state, map, input);
    stepSim(state, map, input, STEP_S);
    steps += 1;
    for (const event of state.events) {
      if (event.type === 'hit') seen.hit += event.dmg;
      else if (event.type === 'impact') seen.impact += 1;
      else if (event.type === 'launch' && event.owner !== -1) seen.launch += 1;
      else if (event.type === 'landed') seen.landed += 1;
      else if (event.type === 'service' && event.done) seen.service += 1;
      else if (event.type === 'warn') seen.warn[event.kind] = (seen.warn[event.kind] || 0) + 1;
      if (!quiet && (event.type === 'radio' || event.type === 'kill' || event.type === 'end' || event.type === 'crash' || event.type === 'objective')) {
        const text = event.text || event.kind || event.result + ' (' + event.reason + ')' || '';
        console.log('   ' + pad(state.t.toFixed(0) + ' s', 8) + pad(event.type, 10) + (event.type === 'kill' ? event.kind + ' by ' + event.by : event.type === 'crash' ? event.cause : event.type === 'objective' ? '#' + event.index + (event.failed ? ' failed' : event.done ? ' done' : ' open') : text));
      }
    }
    state.events.length = 0;
  }
  const perStep = (performance.now() - started) / steps;
  const kills = Object.entries(state.kills).map(([kind, n]) => n + ' ' + kind).join(', ') || 'none';
  const heli = state.heli;
  console.log(pad(mission.id, 13) + pad(state.mission.result || 'still flying', 14) + pad(state.mission.reason, 8) + pad((state.t / 60).toFixed(1) + ' min', 10)
    + 'kills: ' + kills + ' | score ' + state.score + ' | leaks ' + state.leaks + ' | damage taken ' + Math.round(seen.hit) + ' | enemy launches ' + seen.launch
    + ' | landings ' + seen.landed + ' rearms ' + seen.service + ' | hp ' + Math.round(heli.hp) + ' fuel ' + Math.round(heli.fuelL) + ' | ' + perStep.toFixed(4) + ' ms/step');
  return state;
}

const map = loadMap();
if (!only) placementTable(map);
console.log('\nScripted sorties (threats ' + threats + '):');
for (const mission of MISSIONS) if (!only || only === mission.id) fly(map, mission);
