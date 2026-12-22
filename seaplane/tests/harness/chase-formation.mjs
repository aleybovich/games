// What the traffic does when the player flies close formation with it (PLAN row 67): a trace for reading, no test.
// The player's aircraft is flown by a small station-keeping pilot to a place beside a traffic aircraft, in its
// cruise, on its final down to the water, and behind it to the end of its route.
//
//   node tests/harness/chase-formation.mjs [--scenes cruise,final,follow] [--beside 75]
import { launchGame } from './game.mjs';

function parseArgs(argv) {
  const args = { scenes: 'cruise,final,follow', beside: '75' };
  for (let i = 0; i < argv.length; i += 2) args[argv[i].replace(/^--/, '')] = argv[i + 1];
  return args;
}

/* ---------------- page side ---------------- */

/**
 * The player keeps station on aircraft `id`: besideM to its right, behindM behind it, aboveM over it. Logs once a
 * second into window.trace: the distance, what the traffic's pilot does.
 */
function keepStation([id, besideM, behindM, aboveM]) {
  const sim = window.SeaplaneSim;
  const svc = sim.service('traffic');
  const D2R = Math.PI / 180;
  const place = {};
  window.trace = [];
  let sinceS = 1;
  sim.debug.setPilot((dt, plane) => {
    const a = svc.place(id, place);
    if (!a) return { pitch: 0.05, roll: 0, yaw: 0, throttle: 0.7, flaps: 0 };
    const h = a.headingDeg * D2R;
    const fx = Math.sin(h);
    const fz = -Math.cos(h);
    const tx = a.x + fz * -besideM - fx * behindM; // right of the heading: (-fz, fx)
    const tz = a.z + fx * besideM - fz * behindM;
    const dx = tx - plane.pos.x;
    const dz = tz - plane.pos.z;
    const along = dx * fx + dz * fz;
    const cross = dx * -fz + dz * fx; // the station is this far to the player's right
    const wantDeg = a.headingDeg + Math.max(-30, Math.min(30, cross * 0.25));
    const err = ((((wantDeg - plane.heading) % 360) + 540) % 360) - 180;
    const bank = Math.max(-35, Math.min(35, err * 2)) * D2R;
    const roll = Math.max(-0.7, Math.min(0.7, (bank - plane.bank) * 2));
    const speed = Math.hypot(plane.vel.x, plane.vel.z);
    const targetSpeed = a.speedKt / 1.944;
    const throttle = Math.max(0.05, Math.min(1, 0.6 + along * 0.01 + (targetSpeed - speed) * 0.08));
    const vsWant = Math.max(-6, Math.min(6, (a.y + aboveM - plane.pos.y) * 0.25));
    const pitch = Math.max(-0.5, Math.min(0.5, (vsWant - plane.vs) * 0.12 + 0.05));
    sinceS += dt;
    if (sinceS >= 1) {
      sinceS = 0;
      const t = svc.list().find(x => x.id === id);
      window.trace.push({
        s: Math.round(plane.time), d: Math.round(Math.hypot(a.x - plane.pos.x, a.y - plane.pos.y, a.z - plane.pos.z)),
        along: Math.round(along), cross: Math.round(cross), phase: t.kind + ':' + t.phase, avoiding: t.avoiding, encounter: t.encounter,
        hdg: Math.round(t.headingDeg), ht: Math.round(t.heightM), kt: Math.round(t.speedKt), bank: Math.round(t.bankDeg),
        wentAround: t.wentAround, holding: t.holding, crashed: t.crashed, onWater: t.onWater,
      });
    }
    const flaps = a.speedKt < 72 ? 1 : 0;
    return { pitch, roll, yaw: 0, throttle, flaps };
  });
}

/** Advances until the aircraft is gone, the flight ends or maxS; gives the trace. */
function run([id, maxS]) {
  const sim = window.SeaplaneSim;
  const svc = sim.service('traffic');
  let s = 0;
  for (; s < maxS; s += 1) {
    const out = sim.debug.advance(1);
    if (out.mode !== 'fly' || !svc.place(id)) break;
  }
  return { s, mode: sim.mode(), gone: !svc.place(id), crashReason: sim.plane.crashReason || null, trace: window.trace };
}

/** The heading from home with the lowest ground along lengthM: the open fjord. */
function openHeading(lengthM) {
  const sim = window.SeaplaneSim;
  const home = sim.world.home;
  let best = { top: Infinity, headingDeg: 0 };
  for (let headingDeg = 0; headingDeg < 360; headingDeg += 5) {
    let top = -Infinity;
    for (let d = 0; d <= lengthM; d += 150) {
      for (const side of [-300, 0, 300]) {
        const a = headingDeg * Math.PI / 180;
        top = Math.max(top, sim.world.heightAt(home.x + Math.sin(a) * d + Math.cos(a) * side, home.z - Math.cos(a) * d + Math.sin(a) * side));
      }
    }
    if (top < best.top) best = { top, headingDeg };
  }
  return best;
}

/**
 * The player at `place` ({ x, y, z, headingDeg, speedMs }) moved besideM right, behindM back, aboveM up; then the
 * aircraft of `plan` put into the world (after the reset: a reset clears the traffic near the player). Its id.
 */
function joinUp([plan, besideM, behindM, aboveM]) {
  const sim = window.SeaplaneSim;
  const a = plan.place;
  const h = a.headingDeg * Math.PI / 180;
  const fx = Math.sin(h);
  const fz = -Math.cos(h);
  sim.debug.reset({
    x: a.x - fz * besideM - fx * behindM, z: a.z + fx * besideM - fz * behindM, y: a.y + aboveM, headingDeg: a.headingDeg,
    speed: Math.max(36, a.speedMs || 0),
  });
  return sim.service('traffic').spawn(plan, { type: 'beaver', livery: 'harbour' });
}

/** The plan of a pass from home along headingDeg at heightM, routeM long. */
function passPlan([headingDeg, heightM, routeM]) {
  const home = window.SeaplaneSim.world.home;
  const a = headingDeg * Math.PI / 180;
  return {
    kind: 'pass', place: { x: home.x, y: heightM + 2.2, z: home.z, headingDeg, speedMs: 48, onWater: false },
    route: [{ x: home.x + Math.sin(a) * routeM, z: home.z - Math.cos(a) * routeM }], cruiseHeightM: heightM,
  };
}

/* ---------------- node side ---------------- */

function summary(name, out) {
  const t = out.trace;
  const phases = [...new Set(t.map(p => p.phase))];
  const avoidS = t.filter(p => p.avoiding).length;
  const headings = t.map(p => p.hdg);
  const heights = t.map(p => p.ht);
  console.log(`\n== ${name}: ${out.s} s, mode ${out.mode}${out.crashReason ? ' (' + out.crashReason + ')' : ''}, aircraft ${out.gone ? 'gone' : 'there'}`);
  console.log(`   phases: ${phases.join(' > ')}`);
  console.log(`   avoiding ${avoidS} of ${t.length} s; encounters: ${[...new Set(t.map(p => p.encounter).filter(Boolean))].join(', ') || 'none'}`);
  console.log(`   distance min ${Math.min(...t.map(p => p.d))} m, median ${t.map(p => p.d).sort((a, b) => a - b)[t.length >> 1]} m`);
  console.log(`   its heading ${Math.min(...headings)}..${Math.max(...headings)} deg, its height ${Math.min(...heights)}..${Math.max(...heights)} m`);
  console.log(`   went round: ${t.some(p => p.wentAround)}, held on the water: ${t.some(p => p.holding)}, wrecked: ${t.some(p => p.crashed)}`);
  for (let i = 0; i < t.length; i += Math.max(1, Math.round(t.length / 24))) {
    const p = t[i];
    console.log(`   ${String(p.s).padStart(4)} s  d ${String(p.d).padStart(4)} m (along ${p.along}, cross ${p.cross})  ${p.phase.padEnd(15)} hdg ${p.hdg} ht ${p.ht} ${p.kt} kt bank ${p.bank}${p.avoiding ? '  AVOIDING ' + p.encounter : ''}${p.wentAround ? '  WENT ROUND' : ''}${p.holding ? '  HOLDING' : ''}`);
  }
}

async function cruise(game, besideM) {
  for (const [label, behindM] of [['beside', 0], ['joining from 600 m behind', 600]]) {
    await game.startTask('free', { seed: 7 });
    const open = await game.evaluate(openHeading, 9000);
    console.log(`\nopen water from home toward ${open.headingDeg} deg (ground up to ${Math.round(open.top)} m in 9 km)`);
    const plan = await game.evaluate(passPlan, [open.headingDeg, 450, 40000]);
    const id = await game.evaluate(joinUp, [plan, besideM, behindM, 0]);
    await game.evaluate(keepStation, [id, besideM, 0, 0]);
    summary(`cruise, ${besideM} m ${label}`, await game.evaluate(run, [id, 150]));
  }
}

async function final(game, besideM) {
  await game.startTask('free', { seed: 7 });
  const plan = await game.evaluate(() => {
    const svc = window.SeaplaneSim.service('traffic');
    for (let i = 0; i < 40; i++) {
      const p = svc.plan('arrive');
      if (p && p.kind === 'arrive') return p;
    }
    return null;
  });
  if (!plan) {
    console.log('\n== final: no arrival could be planned here');
    return;
  }
  for (const [label, b, behindM, aboveM] of [['beside', besideM, 0, 0], ['beside and 60 m behind', besideM, 60, 0], ['beside (outside the 90 m of a final)', 150, 0, 0], ['behind and 130 m above', 0, 200, 130]]) {
    await game.startTask('free', { seed: 7 });
    const id = await game.evaluate(joinUp, [plan, b, behindM, aboveM]);
    await game.evaluate(keepStation, [id, b, behindM, aboveM]);
    summary(`arrival${plan.cabinId ? ' at ' + plan.cabinId : ''}, ${b} m ${label}`, await game.evaluate(run, [id, 300]));
  }
}

async function follow(game) {
  // 500 m behind and 150 m over it (outside what its pilot counts as a threat), to the end of its route and on
  await game.startTask('free', { seed: 7 });
  const open = await game.evaluate(openHeading, 6000);
  const plan = await game.evaluate(passPlan, [open.headingDeg, 450, 6000]);
  const id = await game.evaluate(joinUp, [plan, 0, 500, 150]);
  await game.evaluate(keepStation, [id, 0, 500, 150]);
  summary('following 500 m behind, 150 m above, past the end of its 6 km route', await game.evaluate(run, [id, 420]));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const besideM = Number(args.beside);
  const game = await launchGame({ size: { width: 1280, height: 720 } });
  try {
    for (const scene of args.scenes.split(',')) {
      if (scene === 'cruise') await cruise(game, besideM);
      if (scene === 'final') await final(game, besideM);
      if (scene === 'follow') await follow(game);
    }
    if (game.errors.length) console.log('page errors:', game.errors);
  } finally {
    await game.close();
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
