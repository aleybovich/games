// A Coast Air captain far away is picked on the map and flown to (PLAN row 67): is its aircraft really there in the
// world where the map shows it? A measured flight with pictures, no test.
//
// The player waits in a circle far from the captain, picks it by its tick on the map's rim (a real click), and flies
// to it. Each quarter second: where the map's list puts the captain (the chase's record), whether an aircraft of the
// traffic flies it (live), and how far the player is. At the moment the aircraft comes into the world: the range, and
// how far it stands from where the map showed the captain a moment before.
//
//   node tests/harness/chase-captain.mjs --out <dir> [--cases cruise,moored] [--wind 0,6]
import fs from 'node:fs';
import path from 'node:path';
import { launchGame } from './game.mjs';

const DESKTOP = { width: 1280, height: 720 };
const FOSSLI = '1,-1';
const SITES = ['-3,-1', FOSSLI, '2,0', '0,-4', '-2,-5', '3,2', '3,-2', '2,-4'];

function parseArgs(argv) {
  const args = { cases: 'cruise,moored', wind: '0,6' };
  for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1];
  return args;
}

function sitesSave(ids) {
  const sites = {};
  ids.forEach((id, i) => {
    sites[id] = { discovered: true, discoveredAt: 1000 + i };
  });
  return JSON.stringify({ v: 1, sites });
}

/* ---------------- page side ---------------- */

function tools() {
  /* global camera, CHASE, setMap, setMapRadius, drawMap, MAP, recentreMapCamera */
  const sim = window.SeaplaneSim;
  const D2R = Math.PI / 180;
  const T = window.captainTools = {};
  T.idle = async () => {
    const service = sim.service('traffic');
    for (let i = 0; i < 800 && service.ferryStats().pending > 0; i++) await new Promise(resolve => setTimeout(resolve, 25));
  };
  T.captain = () => sim.service('career').company().captains[0];
  T.entry = () => sim.map.readAircraft().find(a => a.id === 'captain:c1') || null;
  T.world = () => sim.service('traffic').list().find(a => a.keep) || null;
  /** A wind of windMs from the west everywhere (0: still air). */
  T.wind = windMs => {
    sim.env.wind = (x, y, z, t, out) => {
      out.x = windMs;
      out.y = 0;
      out.z = 0;
      return out;
    };
  };
  /** The player in a circle at (x, z), heightM over the sea. */
  T.circle = (x, z, heightM) => {
    sim.debug.reset({ x, z, y: heightM, headingDeg: 0, speed: 48 });
    sim.debug.setPilot((dt, plane) => {
      const vsWant = Math.max(-3, Math.min(3, (heightM - plane.pos.y) * 0.1));
      return { pitch: Math.max(-0.4, Math.min(0.4, (vsWant - plane.vs) * 0.12 + 0.05)), roll: Math.max(-0.5, Math.min(0.5, (25 * D2R - plane.bank) * 1.5)), yaw: 0, throttle: 0.7, flaps: 0 };
    });
  };
  /** The player flies at the aircraft chased, aboveM over it (but never under minM), slower when close. */
  T.pursue = (aboveM, minM) => {
    sim.debug.setPilot((dt, plane) => {
      const a = sim.map.chased();
      if (!a) return { pitch: 0.05, roll: 0, yaw: 0, throttle: 0.7, flaps: 0 };
      const wantDeg = Math.atan2(a.x - plane.pos.x, -(a.z - plane.pos.z)) / D2R;
      const err = ((((wantDeg - plane.heading) % 360) + 540) % 360) - 180;
      const bank = Math.max(-30, Math.min(30, err * 1.5)) * D2R;
      // over the ground ahead (2.5 km, 15 degrees either side) by 180 m
      let ground = 0;
      for (const side of [-15, 0, 15]) {
        const h = (plane.heading + side) * D2R;
        for (let d = 0; d <= 2500; d += 125) ground = Math.max(ground, sim.world.heightAt(plane.pos.x + Math.sin(h) * d, plane.pos.z - Math.cos(h) * d));
      }
      const heightM = Math.max(minM, a.y + aboveM, ground + 180);
      const vsWant = Math.max(-5, Math.min(6, (heightM - plane.pos.y) * 0.15));
      return { pitch: Math.max(-0.4, Math.min(0.4, (vsWant - plane.vs) * 0.12 + 0.05)), roll: Math.max(-0.6, Math.min(0.6, (bank - plane.bank) * 1.5)), yaw: 0, throttle: 1, flaps: 0 };
    });
  };
  /** The map shown, wide, drawn; the marks' places on the page. */
  T.map = radiusM => {
    setMap(true);
    MAP.cam.follow = false;
    recentreMapCamera(MAP.cam, 0, false);
    setMapRadius(radiusM);
    drawMap();
    const canvas = document.getElementById('nav-c').getBoundingClientRect();
    const marks = {};
    for (let i = 0; i < CHASE.n; i++) {
      if (CHASE.ids[i] != null) marks[CHASE.ids[i]] = { x: canvas.left + CHASE.spots[4 * i], y: canvas.top + CHASE.spots[4 * i + 1], rim: !!CHASE.spots[4 * i + 2] };
    }
    return marks;
  };
  /** The camera behind the player, looking at the aircraft chased. */
  T.lookAtChased = async (backM, radiusM) => {
    const a = sim.map.chased();
    const p = sim.plane.pos;
    const d = Math.hypot(a.x - p.x, a.z - p.z) || 1;
    const fx = (a.x - p.x) / d;
    const fz = (a.z - p.z) / d;
    window.__camHold = true;
    camera.up.set(0, 1, 0);
    camera.position.set(p.x - fx * backM - fz * 18, p.y + 9, p.z - fz * backM + fx * 18); // behind and to the left
    camera.lookAt(a.x, a.y || 2, a.z);
    camera.updateMatrixWorld(true);
    await sim.debug.renderFrames(3);
    if (radiusM) setMapRadius(radiusM);
    drawMap();
    const mk = document.getElementById('mk3');
    const r = mk.getBoundingClientRect();
    const w = T.world();
    const v = w ? new window.THREE.Vector3(w.x, w.y, w.z).project(camera) : null;
    return {
      marker: mk.hidden ? null : { footX: (r.left + r.right) / 2, footY: r.bottom, edge: mk.classList.contains('edge'), text: mk.textContent.trim() },
      aircraftOnScreen: v ? { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight } : null,
      row: ['nav-ch-n', 'nav-ch-w', 'nav-ch-f'].map(id => document.getElementById(id).textContent),
    };
  };
  /**
   * Flies on in quarter seconds until the player is within stopM of the aircraft chased (or maxS): the samples, and
   * the first sight of the aircraft in the world.
   */
  T.fly = async (stopM, maxS, toFirstSight) => {
    // a second call flies on from the first (to the first sight, a picture, then on)
    const out = T.flown || (T.flown = { samples: [], first: null, jumps: [], ended: null, s: 0, last: null });
    let last = out.last;
    for (let s = out.s; s < maxS; s += 0.25) {
      const before = sim.map.chased();
      const nowBefore = T.captain().now;
      sim.debug.advance(0.25);
      await T.idle();
      out.s = s;
      if (sim.mode() !== 'fly') {
        out.ended = 'the flight ended: ' + sim.mode();
        break;
      }
      const a = sim.map.followAircraft();
      if (!a) {
        if (sim.map.chasedId() == null) {
          out.ended = 'the chase ended';
          break;
        }
        continue;
      }
      const p = sim.plane.pos;
      const d = Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z);
      const captain = T.captain();
      const sample = { s, live: a.live, d: Math.round(d), x: a.x, y: a.y, z: a.z, phase: captain.now.phase, step: captain.now.step };
      if (last) {
        // how far the place the chase shows moved in this quarter second, over what its speed explains
        const moved = Math.hypot(a.x - last.x, a.z - last.z);
        const jump = moved - Math.max(a.speedKt, last.speedKt || 0) / 1.944 * 0.25;
        if (jump > 15 || a.live !== last.live) out.jumps.push({ s, toLive: a.live, movedM: Math.round(moved), jumpM: Math.round(Math.max(0, jump)), d: Math.round(d) });
      }
      if (a.live && !out.first) {
        const w = T.world();
        out.first = {
          s, rangeM: Math.round(d), rangeGroundM: Math.round(Math.hypot(a.x - p.x, a.z - p.z)),
          // the map's place a quarter second before (the track's), moved on by that quarter second of flight
          fromMapM: before ? Math.round(Math.hypot(a.x - before.x, a.z - before.z)) : null,
          fromTrackNowM: Math.round(Math.hypot(a.x - captain.now.x, a.z - captain.now.z)),
          heightDiffM: captain.now.heightM == null ? null : Math.round(a.y - captain.now.heightM),
          phaseBefore: nowBefore.phase, world: w ? w.kind + ':' + w.phase : null, onWater: a.onWater, speedKt: Math.round(a.speedKt),
        };
      }
      last = out.last = { x: a.x, z: a.z, live: a.live, speedKt: a.speedKt };
      if (Math.round(s * 4) % 20 === 0) out.samples.push(sample);
      if (a.live && (toFirstSight || d < stopM)) {
        out.s = s + 0.25;
        break;
      }
    }
    return out;
  };
}

/* ---------------- node side ---------------- */

async function start(windMs, sites) {
  const storage = { 'ff.set.traffic': '"rare"', 'ff.set.engineStart': '"on"', 'ff.career': sitesSave(sites), 'ff.map': 'true', 'ff.mapr': '6400' };
  const game = await launchGame({ size: DESKTOP, storage });
  await game.evaluate(tools);
  await game.startTask('career', { seed: 7 });
  await game.advance(2.5);
  await game.evaluate(async windMs => {
    const sim = window.SeaplaneSim;
    const career = sim.service('career');
    await career.whenLoaded();
    for (const dock of career.companyDocks()) await career.board(dock.id);
    if (windMs != null) window.captainTools.wind(windMs);
    career.earn(30000, 'test');
    career.buy('beaver');
    return career.assign('a1');
  }, windMs);
  return game;
}

/** Shots: the whole screen and the map panel alone. */
async function shots(game, out, name) {
  if (await game.evaluate(() => window.SeaplaneSim.mode()) !== 'fly') return;
  await game.screenshot(path.join(out, name + '.png'));
  await game.page.locator('#nav').screenshot({ path: path.join(out, name + '-map.png') });
}

function report(label, flown) {
  console.log(`\n== ${label}`);
  if (flown.ended) console.log('   ' + flown.ended);
  const f = flown.first;
  if (!f) {
    console.log('   THE AIRCRAFT NEVER CAME INTO THE WORLD in ' + flown.s + ' s');
  } else {
    console.log(`   in the world at ${f.s} s: ${f.rangeM} m from the player (${f.rangeGroundM} m over the ground), as ${f.world}, ${f.onWater ? 'on the water' : 'in the air'}, ${f.speedKt} kt; the leg was in '${f.phaseBefore}'`);
    console.log(`   it stands ${f.fromMapM} m from where the map showed the captain a quarter second before; ${f.fromTrackNowM} m from the track's place now; height ${f.heightDiffM} m off the track's`);
  }
  console.log('   places the chase showed that moved more than the speed explains, or changed between track and world:');
  for (const j of flown.jumps) console.log(`     ${j.s} s  ${j.toLive ? 'world' : 'track'}  moved ${j.movedM} m (${j.jumpM} m unexplained) at ${j.d} m`);
  if (!flown.jumps.length) console.log('     none');
  for (const p of flown.samples) console.log(`     ${String(p.s).padStart(5)} s  ${p.live ? 'world' : 'track'}  ${String(p.d).padStart(6)} m  ${p.phase}/${p.step}  height ${Math.round(p.y)} m`);
}

/** Picks the captain by its mark on the map with a real click; the map at radiusM. */
async function pick(game, radiusM) {
  const marks = await game.evaluate(r => window.captainTools.map(r), radiusM);
  const mark = marks['captain:c1'];
  if (!mark) throw new Error('the captain has no mark on the map: ' + JSON.stringify(marks));
  await game.page.mouse.click(mark.x, mark.y);
  await game.advance(0.25);
  return { mark, chased: await game.evaluate(() => window.SeaplaneSim.map.chased()) };
}

async function cruise(out, windMs) {
  const tag = `captain-cruise-wind${windMs}`;
  const game = await start(windMs, SITES);
  try {
    // the player waits 9 km south of home until the captain is early in a cruise, 6.5 km away or more
    const waited = await game.evaluate(async () => {
      const sim = window.SeaplaneSim;
      const T = window.captainTools;
      const home = sim.world.home;
      T.circle(home.x, home.z + 9000, 900);
      for (let s = 0; s < 3600; s += 2) {
        sim.debug.advance(2);
        await T.idle();
        const c = T.captain();
        const p = sim.plane.pos;
        const far = Math.hypot(c.now.x - p.x, c.now.z - p.z);
        if (c.leg && c.now.phase === 'cruise' && c.now.placed && c.now.fraction < 0.35 && c.now.leftS > 150 && far > 6500 && !c.aircraft) {
          return { s, far: Math.round(far), leg: [c.leg.kind, c.leg.from.id, c.leg.to.id], leftS: Math.round(c.now.leftS), entry: T.entry() };
        }
      }
      return null;
    });
    if (!waited) {
      console.log(`\n== ${tag}: no cruise far from the player within an hour`);
      return;
    }
    console.log(`\n${tag}: after ${waited.s} s the captain cruises ${waited.far} m away on a ${waited.leg.join(' ')} leg (${waited.leftS} s left); live ${waited.entry && waited.entry.live}`);
    const picked = await pick(game, 6400);
    console.log(`   picked by its ${picked.mark.rim ? 'tick on the rim' : 'mark'}: ${picked.chased && picked.chased.name}, live ${picked.chased && picked.chased.live}`);
    await game.evaluate(() => window.captainTools.pursue(150, 300));
    await game.advance(1);
    console.log('   far:', JSON.stringify(await game.evaluate(() => window.captainTools.lookAtChased(30))));
    await shots(game, out, tag + '-1-far');
    await game.evaluate(() => window.captainTools.fly(850, 600, true));
    console.log('   first sight:', JSON.stringify(await game.evaluate(() => window.captainTools.lookAtChased(30))));
    await shots(game, out, tag + '-2-first-sight');
    const flown = await game.evaluate(() => window.captainTools.fly(850, 600));
    report(tag, flown);
    console.log('   near:', JSON.stringify(await game.evaluate(() => window.captainTools.lookAtChased(30, 1600))));
    await shots(game, out, tag + '-3-near');
    if (game.errors.length) console.log('page errors:', game.errors);
  } finally {
    await game.close();
  }
}

async function moored(out, windMs) {
  const tag = `captain-moored-wind${windMs}`;
  // only Fossli found: the captain waits for work at home, moored off the home dock
  const game = await start(windMs, [FOSSLI]);
  try {
    const waited = await game.evaluate(async () => {
      const sim = window.SeaplaneSim;
      const T = window.captainTools;
      const home = sim.world.home;
      T.circle(home.x, home.z + 9000, 900);
      for (let s = 0; s < 30; s += 2) {
        sim.debug.advance(2);
        await T.idle();
      }
      const c = T.captain();
      const p = sim.plane.pos;
      return { phase: c.now.phase, far: Math.round(Math.hypot(c.now.x - p.x, c.now.z - p.z)), aircraft: c.aircraft, entry: T.entry() };
    });
    console.log(`\n${tag}: the captain is '${waited.phase}' ${waited.far} m away; in the world: ${waited.aircraft}; live ${waited.entry && waited.entry.live}, on water ${waited.entry && waited.entry.onWater}`);
    const picked = await pick(game, 6400);
    console.log(`   picked by its ${picked.mark.rim ? 'tick on the rim' : 'mark'}: ${picked.chased && picked.chased.name}, live ${picked.chased && picked.chased.live}`);
    await game.evaluate(() => window.captainTools.pursue(150, 250));
    await game.advance(1);
    console.log('   far:', JSON.stringify(await game.evaluate(() => window.captainTools.lookAtChased(30))));
    await shots(game, out, tag + '-1-far');
    await game.evaluate(() => window.captainTools.fly(700, 400, true));
    console.log('   first sight:', JSON.stringify(await game.evaluate(() => window.captainTools.lookAtChased(30))));
    await shots(game, out, tag + '-2-first-sight');
    const flown = await game.evaluate(() => window.captainTools.fly(700, 400));
    report(tag, flown);
    console.log('   near:', JSON.stringify(await game.evaluate(() => window.captainTools.lookAtChased(30, 1600))));
    await shots(game, out, tag + '-3-near');
    if (game.errors.length) console.log('page errors:', game.errors);
  } finally {
    await game.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.out) throw new Error('--out <dir> is needed');
  fs.mkdirSync(args.out, { recursive: true });
  for (const wind of args.wind.split(',').map(Number)) {
    for (const name of args.cases.split(',')) {
      if (name === 'cruise') await cruise(args.out, wind);
      if (name === 'moored') await moored(args.out, wind);
    }
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
