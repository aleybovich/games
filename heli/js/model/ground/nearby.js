// What stands along the line for real: a lane's numbers turned into trenches, guns, vehicles and men, to be drawn and shot at. The
// same state gives the same things in the same places under the same names, so they stand where they were when the player comes back. Pure.
//
//   { id, kind, piece, side: 'us' 'them', x, z, headingDeg, state: 'dug in' 'waiting' 'moving' 'firing' 'burnt' }
//
// kind is the name of a model of js/model/actors, and piece the option it is built with. What is built stands by the line as it was when
// drawn last, to the nearest quarter of a kilometre: it is built anew only when the line has gone that far. An id says all there is
// to know of a thing: <lane><u or t>-<what><number>-<where or when>.
import { STEPS } from './lanes.js';
import { forward, landOf, stepMAt } from './land.js';
import { drawnLine, heldAt, shownAt } from './line.js';
import { hurtLane } from './help.js';
import { ARMOUR, DUG, GUNS, MEN, SIDES, SUPPLIES, THEM, US, WAR } from './numbers.js';

const MOST = 60, KM = 1000;
/** What there can be: its model, what it stands before it is destroyed (as config.js: GROUND counts), and what a lane loses with it. */
const KINDS = {
  tr: { kind: 'trench-kit', hp: 420, costs: [DUG, 0.04] },
  du: { kind: 'trench-kit', hp: 260, costs: [DUG, 0.08] },
  ne: { kind: 'field-works', hp: 70, costs: [MEN, 0.7] },
  te: { kind: 'field-works', hp: 0 },
  cr: { kind: 'field-works', hp: 40, costs: [SUPPLIES, 0.06] },
  sq: { kind: 'squad', hp: 22, costs: [MEN, 1] },
  mo: { kind: 'mortar-pit', hp: 45, costs: [GUNS, 0.5] },
  gu: { kind: 'gun-pit', hp: 80, costs: [GUNS, 1] },
  ta: { kind: ['tank-leopard', 'tank-t72'], hp: 240, costs: [ARMOUR, 1] },
  if: { kind: ['apc-m113', 'ifv-bmp'], hp: 110, costs: [ARMOUR, 0.7] },
};
const TRENCHES = ['straight', 'bend', 'straight', 'T', 'straight', 'firing', 'bend', 'end'], POSES = ['kneeling', 'lying', 'kneeling', 'lying'];

/** A number 0..1 that is always the same for the same three. */
function mark(a, b, c) {
  let h = Math.imul(a + 101, 374761393) ^ Math.imul(b + 57, 668265263) ^ Math.imul(c + 23, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const spot = [0, 0], ahead = [0, 0];
/** Where a side's own dry ground begins behind the line, in steps back from it: on a river bank it is over the water. */
function dryFrom(land, own, at, side) {
  const go = forward(side), ground = land.lanes.ground[own.index];
  for (let back = 0; back < 24; back++) {
    const step = Math.floor(at - go * (back + 0.5)) + STEPS;
    if (step < 0 || step >= ground.length) return back;
    if (ground[step].water < 0.3) return back;
  }
  return 0;
}
/** The step that lies so many metres behind another: the steps of a lane are not all as long. */
function stepBack(own, from, metres, go) {
  let step = from, left = metres;
  while (left > 0 && Math.abs(step) < STEPS) {
    const long = stepMAt(own, go > 0 ? Math.ceil(step) - 1 : step), toEdge = go > 0 ? step - (Math.ceil(step) - 1) : Math.floor(step) + 1 - step, whole = toEdge * long;
    if (left <= whole) return step - go * left / long;
    left -= whole;
    step = go > 0 ? Math.ceil(step) - 1 : Math.floor(step) + 1;
  }
  return step;
}
function placeOf(land, own, column, line, backM, side) {
  const go = forward(side), { lanes } = land, step = stepBack(own, line, backM, go);
  lanes.pointAt(column, Math.max(-STEPS, Math.min(STEPS, step)), spot);
  lanes.pointAt(column, Math.max(-STEPS, Math.min(STEPS, step + go * 0.6)), ahead);
  const ground = lanes.ground[own.index], { water } = ground[Math.max(0, Math.min(ground.length - 1, Math.floor(step) + STEPS))];
  return { x: spot[0], z: spot[1], wet: water > 0.5, headingDeg: (Math.atan2(ahead[0] - spot[0], -(ahead[1] - spot[1])) * 180 / Math.PI + 360) % 360 };
}

/** Every thing of one lane and side, before it is known which are near. each(thing) gets { code, slot, stamp, column, backM, state, piece, turn, moves }. */
function thingsOf(war, front, own, lane, side, each) {
  const row = lane.side[side], { perLane } = landOf(front.id).lanes, first = own.index * perLane, across = (share, slot, code) => first + perLane * Math.min(0.98, Math.max(0.02, share + (mark(own.index, slot, code) - 0.5) * 0.06));
  const { op } = lane, struck = op && op.phase === 1 && op.side !== side, mine = op && op.side === side ? op : null;
  const trenches = 2 + Math.round(6 * row[DUG]);
  for (let i = 0; i < trenches; i++) each({ code: 'tr', slot: i, column: across((i + 0.5) / trenches, i, 1), backM: 260 + 90 * mark(own.index, i, 2), state: 'dug in', piece: TRENCHES[i % TRENCHES.length], turn: (mark(own.index, i, 3) - 0.5) * 30 });
  for (let i = 0; i < 2; i++) each({ code: 'du', slot: i, column: across(0.27 + 0.46 * i, i, 4), backM: 420 + 80 * i, state: 'dug in', piece: 'dugout', turn: 180 });
  for (let i = 0; i < 2; i++) each({ code: 'ne', slot: i, column: across(0.33 + 0.4 * i, i, 5), backM: 300, state: struck ? 'firing' : 'dug in', piece: 'nest', turn: 0 });
  each({ code: 'te', slot: 0, column: across(0.55, 0, 6), backM: 900, state: 'dug in', piece: 'teeth', turn: 0 });
  each({ code: 'te', slot: 1, column: across(0.2, 1, 6), backM: 240, state: 'dug in', piece: 'wire', turn: 0 });
  if (row[SUPPLIES] > 0.25) each({ code: 'cr', slot: 0, column: across(0.45, 0, 7), backM: 1900, state: 'waiting', piece: 'crates', turn: 40 });
  // (the more there are, the more are seen; a destroyed one keeps its place, and the next one stands beside it)
  const squads = Math.min(5, Math.round(row[MEN] / 3.4)), burnt = (code, slot) => { const hurt = front.hits[`${own.index}${side ? 't' : 'u'}-${code}${slot}-`]; return Boolean(hurt) && hurt[0] >= KINDS[code].hp; };
  const live = (code, count, make) => { for (let slot = 0, alive = 0; alive < count && slot < count + 6; slot++) { if (!burnt(code, slot)) alive += 1; make(slot); } };
  live('sq', squads, i => each({ code: 'sq', slot: i, stamp: '', column: across((i * 0.37 + 0.18) % 1, i, 8), backM: 290 + 260 * mark(own.index, i, 9), state: struck || (mine && mine.phase) ? 'firing' : 'dug in', piece: POSES[i % 4], turn: 0 }));
  live('mo', Math.min(2, Math.round(row[GUNS] / 2)), i => each({ code: 'mo', slot: i, stamp: '', column: across(0.3 + 0.35 * i, i, 10), backM: 2600 + 700 * i, state: op && op.phase ? 'firing' : 'waiting', turn: 0 }));
  live('gu', Math.min(4, Math.round(row[GUNS] * 0.7)), i => each({ code: 'gu', slot: i, stamp: '', column: across(0.42 + 0.05 * i, i, 11), backM: 8000 + 160 * i, state: op && op.phase ? 'firing' : 'waiting', turn: 0 }));
  if (!mine || mine.crossing) {
    live('ta', Math.min(3, Math.round(row[ARMOUR] * 0.5)), i => each({ code: 'ta', slot: i, stamp: '', column: across(0.25 + 0.27 * i, i, 12), backM: 2300 + 900 * mark(own.index, i, 13), state: 'waiting', turn: 0 }));
    live('if', Math.min(2, Math.round(row[ARMOUR] * 0.35)), i => each({ code: 'if', slot: i, stamp: '', column: across(0.38 + 0.3 * i, i, 14), backM: 1500 + 700 * mark(own.index, i, 15), state: 'waiting', turn: 0 }));
    return;
  }
  // an attack: they come up from far behind, stand together out of reach of mortars, and go forward one after another
  const vehicles = Math.min(8, Math.max(mine.vehicles || 0, Math.round(row[ARMOUR]))), gone = Math.min(vehicles, Math.max(0, Math.round((mine.vehicles || row[ARMOUR]) - row[ARMOUR])));
  const hours = mine.whole - mine.left + (war.hours - war.ticks * WAR.TICK_H), stamp = Math.round(mine.begun * 4), middle = first + perLane * 0.5;
  for (let i = 0; i < vehicles + 3; i++) {
    const onFoot = i >= vehicles, code = onFoot ? 'sq' : i % 3 === 2 ? 'ta' : 'if', slot = onFoot ? 10 + i - vehicles : 10 + i;
    const camp = 4300 + 130 * (i % 4), side1 = (Math.floor(i / 4) - 0.5) * 0.22 + (mark(own.index, i, 16) - 0.5) * 0.08, goal = 150 + 450 * mark(own.index, i, 17) ** 2, wide = ((i * 0.31) % 1 - 0.5) * perLane * 0.4;
    if (!mine.phase) {
      const way = (hours - i * 0.3) / 1.1;
      if (way < 0) continue;
      const t = Math.min(1, way);
      each({ code, slot, stamp, column: middle + side1, backM: 9500 + (camp - 9500) * t, state: t < 1 ? 'moving' : 'waiting', piece: onFoot ? (t < 1 ? 'walking' : 'kneeling') : undefined, turn: t < 1 ? 0 : (mark(own.index, i, 18) - 0.5) * 70, drives: true });
      continue;
    }
    const way = Math.min(1, Math.max(0, (hours - i * 0.4) / (onFoot ? 1.6 : 0.8))), lost = !onFoot && vehicles - 1 - i < gone;
    // (what is lost burns where it got to, so that nothing jumps)
    const t = way, stopped = lost && t >= 1;
    each({ code, slot, stamp, column: middle + side1 + (wide - side1) * t, backM: camp + (goal - camp) * t, state: stopped ? 'burnt' : t <= 0 ? 'waiting' : t < 1 ? 'moving' : 'firing', piece: onFoot ? (t > 0 && t < 1 ? 'walking' : 'kneeling') : undefined, turn: stopped ? (mark(own.index, i, 20) - 0.5) * 160 : 0, drives: true });
  }
}
/** Tries a few places round one until one fits. */
function settleAt(at, fits, a, b) {
  // (without the map the lanes themselves know where it is mostly water)
  if (!fits) return at.wet ? null : at;
  if (fits(at.x, at.z)) return at;
  for (let n = 0; n < 14; n++) {
    const turn = mark(a, b, n) * 2 * Math.PI, far = 40 + 32 * n, x = at.x + Math.cos(turn) * far, z = at.z + Math.sin(turn) * far;
    if (fits(x, z)) return { x, z, headingDeg: at.headingDeg };
  }
  return null;
}
export function thingsNear(war, front, x, z, reachM, fits) {
  const land = landOf(front.id), { steps, points } = drawnLine(front), { perLane } = land.lanes, out = [];
  for (const own of land.list) {
    let near = Infinity;
    for (let c = own.index * perLane; c <= (own.index + 1) * perLane; c++) near = Math.min(near, Math.hypot(points[c * 2] - x, points[c * 2 + 1] - z));
    if (near > reachM + 12 * KM) continue;
    const lane = front.lanes[own.index];
    for (const side of [US, THEM]) {
      const shore = dryFrom(land, own, shownAt(lane), side) * stepMAt(own, shownAt(lane));
      thingsOf(war, front, own, lane, side, thing => {
        const c = Math.min(steps.length - 2, Math.floor(thing.column)), line = steps[c] + (steps[c + 1] - steps[c]) * (thing.column - c);
        // (what is built keeps to its quarter of a kilometre; what drives follows the line itself)
        const anchor = Math.round(line * 2), rough = placeOf(land, own, thing.column, thing.drives ? line : anchor / 2, thing.backM + shore, side);
        if (Math.hypot(rough.x - x, rough.z - z) > reachM + 500) return;
        const id = `${own.index}${side ? 't' : 'u'}-${thing.code}${thing.slot}-${thing.stamp ?? anchor}`, code = KINDS[thing.code], at = settleAt(rough, fits, own.index * 97 + thing.slot, thing.code.charCodeAt(0) * 31 + thing.code.charCodeAt(1) + side);
        if (!at || heldAt(front, at.x, at.z) !== (side === THEM)) return;
        const m = Math.hypot(at.x - x, at.z - z);
        if (m > reachM) return;
        const hurt = front.hits[id], destroyed = hurt && hurt[0] >= code.hp;
        const one = { id, kind: Array.isArray(code.kind) ? code.kind[side] : code.kind, side: SIDES[side], x: at.x, z: at.z, headingDeg: (at.headingDeg + thing.turn + 360) % 360, state: destroyed ? 'burnt' : thing.state };
        if (thing.piece) one.piece = thing.piece;
        out.push([thing.drives ? m / 4 : m, one]);
      });
    }
  }
  // the nearest first, and an attack before what only stands there; what is far off is left out when there is too much
  return out.sort((a, b) => a[0] - b[0] || (a[1].id < b[1].id ? -1 : 1)).slice(0, MOST).map(([, one]) => one);
}

const PARTS = /^(\d+)([ut])-([a-z]{2})(\d+)-(-?\d*)$/;
/** Notes a hit in the state. The lane loses what was destroyed, and an attack it belonged to feels it. */
export function hitThing(war, front, id, damage) {
  const found = PARTS.exec(id), lane = found && front.lanes[Number(found[1])], code = found && KINDS[found[3]];
  if (!lane || !code || !(damage > 0)) return null;
  const side = found[2] === 't' ? THEM : US, kind = Array.isArray(code.kind) ? code.kind[side] : code.kind, was = front.hits[id] || [0, 0];
  if (!code.hp || was[0] >= code.hp) return { kind, side: SIDES[side], destroyed: false };
  const now = Math.round((was[0] + damage) * 10) / 10, destroyed = now >= code.hp;
  delete front.hits[id];                      // (the latest go last: when there are too many the first are forgotten)
  front.hits[id] = [now, Math.round(war.hours * 100) / 100];
  const ids = Object.keys(front.hits);
  if (ids.length > WAR.HITS) delete front.hits[ids[0]];
  if (destroyed) hurtLane(lane, side, code.costs[0], code.costs[1], side === THEM ? (found[3] === 'ta' || found[3] === 'if' ? 1.2 : 0.6) : 0);
  return { kind, side: SIDES[side], destroyed };
}
/** Wrecks are cleared away and holes filled after some hours, and with them the hits are forgotten. */
export function forgetHits(front, hours) {
  for (const [id, [, at]] of Object.entries(front.hits)) if (hours - at > WAR.BURNT_H) delete front.hits[id];
}
