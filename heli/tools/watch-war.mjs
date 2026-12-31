#!/usr/bin/env node
// Watches the ground war: runs it for so many days and draws a region's line as it moves. A development tool:
//   node tools/watch-war.mjs <region> <days> <seed> [plan] [folder]      pictures (PNG) and a table for one war
//   node tools/watch-war.mjs all 60 1-10 all                             the table alone: every region, seeds 1 to 10, every plan
//
// plan is who plays: nobody; some (an hour of play every other evening, which burns some lorries and breaks up an attack); good (one every
// evening, and more of both). An hour of play is WORLD.CLOCK (8) hours of the war. The pictures go to the folder given, or to out/.
import { mkdirSync } from 'node:fs';
import { chooseOnce } from '../js/model/region.js';
import { lineOf, newWar, newsOf, stepWar, heldByThem, hotLanes } from '../js/model/ground/index.js';
import { FRONT_IDS, lanesOf } from '../js/model/ground/fronts.js';
import { landOf } from '../js/model/ground/land.js';
import { SUPPLIES, THEM, US } from '../js/model/ground/numbers.js';
import { writePng } from './png.mjs';

const PLAY_H = 8, EVENING = 18;
/** What a player does in an hour of play, by plan: how often, lorries burnt, shots at an attack (vehicles and men hit), dumps. */
const PLANS = {
  nobody: null,
  some: { everyDays: 2, lorries: 4, shots: 5, vehicles: 2, dumpEvery: 0 },
  good: { everyDays: 1, lorries: 7, shots: 9, vehicles: 4, dumpEvery: 4 },
};
const [regionId = 'kharkiv', daysText = '60', seedText = '1', planName = 'nobody', folder = 'out'] = process.argv.slice(2);
const days = Number(daysText);

/** What the player does in one hour of the war while playing: for the attack nearest to where they were last, else for the busiest. */
function playHour(war, id, plan, hour) {
  const hot = hotLanes(war, id).filter(one => one.side === 'them' && !one.crossing), target = hot.find(one => one.phase === 'attacking') || hot[0];
  const lanes = lanesOf(id), help = {}, share = 1 / PLAY_H;
  const dumps = lanes.sites.filter(site => site.kind === 'dump');
  const aim = target || (() => { const own = landOf(id).list[Math.floor((war.ticks * 7) % lanes.count)]; return { x: own.x, z: own.z }; })();
  const dump = dumps.reduce((best, site) => (!best || Math.hypot(site.x - aim.x, site.z - aim.z) < Math.hypot(best.x - aim.x, best.z - aim.z) ? site : best), null);
  // lorries are met on the road from the dump to the front
  help.lorries = [{ x: aim.x + (dump.x - aim.x) * 0.5, z: aim.z + (dump.z - aim.z) * 0.5, n: plan.lorries * share }];
  if (target) { help.attacks = [{ x: target.x, z: target.z, n: plan.shots * share }]; help.vehicles = [{ x: target.x, z: target.z, n: plan.vehicles * share }]; }
  if (plan.dumpEvery && hour === 0 && Math.floor(war.hours / 24) % plan.dumpEvery === 1) help.dumps = [{ x: dump.x, z: dump.z }];
  return help;
}
const areaBetween = front => {              // square kilometres gained by them, roughly: each lane's width times how far it has moved
  const land = landOf(front.id), a = [0, 0], b = [0, 0];
  let sum = 0;
  land.list.forEach((own, l) => {
    const at = front.lanes[l].at, { lanes } = land;
    lanes.pointAt(own.middle - lanes.perLane / 2, at / 2, a);
    lanes.pointAt(own.middle + lanes.perLane / 2, at / 2, b);
    const wide = Math.hypot(b[0] - a[0], b[1] - a[1]);
    lanes.pointAt(own.middle, 0, a);
    lanes.pointAt(own.middle, at, b);
    sum += wide * Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.sign(at) / 1e6;
  });
  return sum;
};
/** Runs one war with the player in one region. each(day, war): called at the end of every day. */
export function run(id, seed, planOf, wholeDays, each = () => {}) {
  const war = newWar(seed), plan = PLANS[planOf], count = { them: 0, us: 0, themWon: 0, usWon: 0, lost: 0, back: 0, broken: 0, raids: 0, heads: 0, bases: 0, sites: 0, deep: 0, most: 0, all: [] };
  let hot = 0, looks = 0, least = 99, evenings = 0, eventful = 0;
  for (let day = 0; day < wholeDays; day++) {
    let begun = false, settled = false;
    for (let h = 0; h < 24; h++) {
      const playing = plan && day % plan.everyDays === 0 && h >= EVENING - PLAY_H && h < EVENING;
      stepWar(war, 1, id, playing ? playHour(war, id, plan, h - (EVENING - PLAY_H)) : null);
      const now = hotLanes(war, id).length;
      hot += now; looks += 1; least = Math.min(least, now); count.most = Math.max(count.most, now);
      for (const one of newsOf(war)) {
        if (one.regionId !== id) continue;
        count.all.push(one);
        if (one.type === 'attack') { count[one.side] += 1; if (h >= 0) begun = true; }
        if (one.type === 'gained') count[one.side + 'Won'] += 1;
        if (['gained', 'stopped', 'raid', 'bridgehead'].includes(one.type)) settled = true;
        if (one.type === 'villageLost') count.lost += 1;
        if (one.type === 'villageTaken') count.back += 1;
        if (one.type === 'stopped' && one.byPlayer) count.broken += 1;
        if (one.type === 'raid') count.raids += 1;
        if (one.type === 'bridgehead') count.heads += 1;
        if (one.type === 'baseLost') count.bases += 1;
        if (one.type === 'siteOverrun') count.sites += 1;
        if (one.type === 'breakthrough') count.deep += 1;
      }
    }
    evenings += 1;
    if (begun && settled) eventful += 1;
    each(day + 1, war);
  }
  const front = war.fronts.find(one => one.id === id), land = landOf(id);
  const supplies = side => front.lanes.reduce((sum, lane) => sum + lane.side[side][SUPPLIES], 0) / front.lanes.length;
  const at = front.lanes.map((lane, l) => ({ km: lane.at * 0.5, l }));
  return { war, front, count, km2: areaBetween(front), net: count.lost - count.back, hot: hot / looks, least, eventful: eventful / evenings, supUs: supplies(US), supThem: supplies(THEM), deepest: Math.max(...at.map(one => one.km)), ours: Math.min(...at.map(one => one.km)), land };
}

// ---- pictures ---------------------------------------------------------------------------------------------------
async function watch() {
  const region = (await import(`../js/regions/${regionId}/index.js`))[regionId];
  chooseOnce(region);
  const { realMap } = await import('../tests/unit/real-map.mjs'), { COVER } = await import('../js/model/mapdata.js');
  const map = await realMap(), { gridW: W, gridH: H, worldWM, worldHM, villages } = lanesOf(regionId);
  const at = (x, z) => [(x + worldWM / 2) / worldWM * W, (z + worldHM / 2) / worldHM * H];
  const ground = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const layer = name => map.layers[COVER[name]][i] / 255, t = layer('trees'), b = layer('built');
    const colour = layer('water') > 0.5 ? [150, 185, 225] : [232 - 50 * t - 90 * b, 232 - 22 * t - 100 * b, 226 - 60 * t - 80 * b].map(v => v - (layer('road') > 0.5 ? 34 : 0));
    ground.set(colour, i * 3);
  }
  const mix = (rgb, c, r, colour, share) => { if (c < 0 || c >= W || r < 0 || r >= H) return; const i = (r * W + c) * 3; for (let k = 0; k < 3; k++) rgb[i + k] = rgb[i + k] * (1 - share) + colour[k] * share; };
  const stroke = (rgb, line, colour, wide = 0) => {
    for (let i = 1; i < line.length; i++) {
      const [x0, z0] = at(...line[i - 1]), [x1, z1] = at(...line[i]), n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 2) + 1;
      for (let k = 0; k <= n; k++) for (let dr = -wide; dr <= wide; dr++) for (let dc = -wide; dc <= wide; dc++) mix(rgb, Math.floor(x0 + (x1 - x0) * k / n) + dc, Math.floor(z0 + (z1 - z0) * k / n) + dr, colour, 1);
    }
  };
  const disc = (rgb, x, z, radius, colour, ring = false) => { const [c, r] = at(x, z); for (let dr = -radius; dr <= radius; dr++) for (let dc = -radius; dc <= radius; dc++) { const d = Math.hypot(dc, dr); if (d <= radius && (!ring || d > radius - 2)) mix(rgb, Math.floor(c) + dc, Math.floor(r) + dr, colour, 1); } };
  const shade = (rgb, war) => { for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) if (heldByThem(war, regionId, (c + 0.5) / W * worldWM - worldWM / 2, (r + 0.5) / H * worldHM - worldHM / 2)) mix(rgb, c, r, [225, 120, 100], 0.28); };
  mkdirSync(folder, { recursive: true });
  const over = ground.slice(), first = lineOf(newWar(Number(seedText)), regionId), name = `${folder}/${regionId}-${planName}-${seedText}`, every = Math.max(1, Math.round(days / 6)), days6 = [];
  const result = run(regionId, Number(seedText), planName, days, (day, war) => {
    if (day % every) return;
    days6.push([day, lineOf(war, regionId)]);
    const rgb = ground.slice();
    shade(rgb, war);
    stroke(rgb, first, [150, 60, 50]);
    stroke(rgb, lineOf(war, regionId), [200, 0, 0], 1);
    for (const one of hotLanes(war, regionId)) disc(rgb, one.x, one.z, one.phase === 'attacking' ? 12 : 8, one.side === 'them' ? [230, 60, 0] : [0, 90, 220], true);
    const front = war.fronts.find(one => one.id === regionId);
    for (const index of front.taken) { const [, x, z,, , step] = villages[index]; disc(rgb, x, z, 4, step > 0 ? [160, 0, 0] : [0, 70, 200]); }
    writePng(`${name}-day${String(day).padStart(3, '0')}.png`, W, H, rgb);
  });
  stroke(over, first, [90, 90, 90], 1);
  days6.forEach(([, line], i) => { const t = (i + 1) / days6.length; stroke(over, line, [255 - 40 * t, 190 * (1 - t), 40 * (1 - t)], i === days6.length - 1 ? 1 : 0); });
  writePng(`${name}-lines.png`, W, H, over);
  print([[regionId, planName, seedText, result]]);
  console.log(`pictures: ${name}-*.png`);
}

// ---- the table --------------------------------------------------------------------------------------------------
const columns = ['region', 'plan', 'seed', 'villages lost', 'won', 'net a week', 'km2 lost', 'deepest', 'ours', 'attacks', 'won', 'ours ', 'won ', 'broken', 'raids', 'heads', 'bases', 'sites', 'hot', 'days*', 'supply us/them'];
const mean = list => list.reduce((sum, v) => sum + v, 0) / list.length;
function print(rows) {
  const line = cells => cells.map((cell, i) => String(cell).padStart(Math.max(columns[i].length, i === 0 ? 8 : 5))).join(' ');
  console.log(line(columns));
  for (const [region, plan, seed, r] of rows) {
    const c = r.count;
    console.log(line([region, plan, seed, c.lost, c.back, (r.net / days * 7).toFixed(1), r.km2.toFixed(0), r.deepest.toFixed(1), r.ours.toFixed(1), c.them, c.themWon, c.us, c.usWon, c.broken, c.raids, c.heads, c.bases, c.sites, r.hot.toFixed(1), Math.round(100 * r.eventful) + '%', r.supUs.toFixed(2) + '/' + r.supThem.toFixed(2)]));
  }
  console.log('(a war of ' + days + ' days. km2: ground lost on the whole; deepest, ours: km the line went into our ground and theirs; hot: lanes gathering or fighting; days*: with an attack begun and one settled)');
}
function table() {
  const [from, to = from] = seedText.split('-').map(Number), ids = regionId === 'all' ? FRONT_IDS : [regionId], plans = planName === 'all' ? Object.keys(PLANS) : [planName];
  const sums = [];
  for (const id of ids) for (const plan of plans) {
    const rows = [];
    for (let seed = from; seed <= to; seed++) rows.push([id, plan, seed, run(id, seed, plan, days)]);
    if (!process.env.SHORT) print(rows);
    const of = pick => rows.map(([, , , r]) => pick(r)), net = of(r => r.net), week = v => (v / days * 7).toFixed(1);
    sums.push(`${id.padEnd(8)} ${plan.padEnd(6)}  net villages lost a week ${week(mean(net)).padStart(5)} (${week(Math.min(...net))} to ${week(Math.max(...net))})  lost ${mean(of(r => r.count.lost)).toFixed(1)} won ${mean(of(r => r.count.back)).toFixed(1)}  km2 ${mean(of(r => r.km2)).toFixed(0)} (most ${Math.max(...of(r => r.km2)).toFixed(0)})  deepest ${Math.max(...of(r => r.deepest)).toFixed(1)} km, ours ${Math.min(...of(r => r.ours)).toFixed(1)}  attacks ${mean(of(r => r.count.them)).toFixed(0)}, won ${mean(of(r => r.count.themWon)).toFixed(0)}; ours ${mean(of(r => r.count.us)).toFixed(0)}, won ${mean(of(r => r.count.usWon)).toFixed(0)}  hot ${mean(of(r => r.hot)).toFixed(1)}  days* ${Math.round(100 * mean(of(r => r.eventful)))}%  bases ${mean(of(r => r.count.bases)).toFixed(1)} sites ${mean(of(r => r.count.sites)).toFixed(1)}`);
  }
  console.log(sums.join('\n'));
}
if (seedText.includes('-') || regionId === 'all') table(); else await watch();
