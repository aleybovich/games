// What stands along the line for real: a lane's numbers turned into trenches, guns, vehicles and men, to be drawn and shot at. The
// same state gives the same things in the same places under the same names, so they stand where they were when the player comes back. Pure.
//
//   { id, kind, piece, side: 'us' 'them', x, z, headingDeg, state: 'dug in' 'waiting' 'moving' 'firing' 'burnt', hurt (the damage it has, if any) }
//
// kind is the name of a model of js/model/actors, and piece the option it is built with (a trench, a row of teeth and a wire are many
// pieces: rows.js says which, and is to be asked for everything that is drawn). Most of a lane's men sit in three strong points, not
// strung out evenly: six kilometres of front with a trench here and there look empty from the air, and three places worth a visit do not. What is built stands by the line as it was when
// drawn last, to the nearest quarter of a kilometre: it is built anew only when the line has gone that far. An id says all there is
// to know of a thing: <lane><u or t>-<what><number>-<where or when>.
import { STEPS } from './lanes.js';
import { forward, landOf, stepMAt } from './land.js';
import { drawnLine, heldAt, shownAt } from './line.js';
import { COLUMN, hurtLane, shotAt, vehiclesOf } from './help.js';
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
const POSES = ['kneeling', 'lying', 'kneeling', 'lying'];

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
  // what stands together round one middle: a strong point, a battery. [metres to the right, metres back] from there
  const point = i => ({ key: 10 + i, column: across([0.5, 0.2, 0.8][i], i, 1), backM: 270 + 90 * mark(own.index, i, 2) }), points = [point(0), point(1), point(2)];
  const trenches = 2 + Math.round(6 * row[DUG]), rows = [[0, 0], [88, 28], [-52, 72]];
  for (let i = 0; i < trenches; i++) each({ code: 'tr', slot: i, group: points[i % 3], off: rows[Math.floor(i / 3)], state: 'dug in', piece: 'firing', turn: (mark(own.index, i, 3) - 0.5) * 16 });
  for (let i = 0; i < 2; i++) each({ code: 'du', slot: i, group: points[i], off: [-20, 34], state: 'dug in', piece: 'dugout', turn: 0 });
  for (let i = 0; i < 2; i++) each({ code: 'ne', slot: i, group: points[i], off: [-54, -6], state: struck ? 'firing' : 'dug in', piece: 'nest', turn: 0 });
  each({ code: 'te', slot: 0, group: points[0], off: [30, -95], state: 'dug in', piece: 'teeth', turn: 0 });
  each({ code: 'te', slot: 1, group: points[0], off: [-6, -48], state: 'dug in', piece: 'wire', turn: 0 });
  each({ code: 'te', slot: 2, group: points[1], off: [4, -46], state: 'dug in', piece: 'wire', turn: 0 });
  if (row[SUPPLIES] > 0.25) each({ code: 'cr', slot: 0, column: across(0.45, 0, 7), backM: 1900, state: 'waiting', piece: 'crates', turn: 40 });
  // (the more there are, the more are seen; a destroyed one keeps its place, and the next one stands beside it)
  const squads = Math.min(5, Math.round(row[MEN] / 3.4)), burnt = (code, slot) => { const hurt = front.hits[`${own.index}${side ? 't' : 'u'}-${code}${slot}-`]; return Boolean(hurt) && hurt[0] >= KINDS[code].hp; };
  const live = (code, count, make) => { for (let slot = 0, alive = 0; slot < count + 8; slot++) { if (burnt(code, slot)) make(slot); else if (alive < count) { alive += 1; make(slot); } } }, spots = [[14, 13], [-34, 15], [60, 45], [-70, 30]];
  live('sq', squads, i => each({ code: 'sq', slot: i, stamp: '', group: points[i % 3], off: spots[Math.floor(i / 3)], state: struck || (mine && mine.phase) ? 'firing' : 'dug in', piece: POSES[i % 4], turn: (mark(own.index, i, 9) - 0.5) * 20 }));
  const mortars = { key: 20, column: across(0.35, 0, 10), backM: 2600 }, battery = { key: 21, column: across(0.45, 0, 11), backM: 8000 };
  live('mo', Math.min(2, Math.round(row[GUNS] / 2)), i => each({ code: 'mo', slot: i, stamp: '', group: mortars, off: [38 * i, 12 * i], state: op && op.phase ? 'firing' : 'waiting', turn: 0 }));
  live('gu', Math.min(4, Math.round(row[GUNS] * 0.7)), i => each({ code: 'gu', slot: i, stamp: '', group: battery, off: [48 * i, 14 * (i % 2)], state: op && op.phase ? 'firing' : 'waiting', turn: 0 }));
  if (!mine || mine.crossing) {
    live('ta', Math.min(3, Math.round(row[ARMOUR] * 0.5)), i => each({ code: 'ta', slot: i, stamp: '', column: across(0.25 + 0.27 * i, i, 12), backM: 2300 + 900 * mark(own.index, i, 13), state: 'waiting', turn: 0 }));
    live('if', Math.min(2, Math.round(row[ARMOUR] * 0.35)), i => each({ code: 'if', slot: i, stamp: '', column: across(0.38 + 0.3 * i, i, 14), backM: 1500 + 700 * mark(own.index, i, 15), state: 'waiting', turn: 0 }));
    return;
  }
  // an attack: they come up from far behind, stand together out of reach of mortars, and go forward one after another
  const codeOf = i => (i % 3 === 2 ? 'ta' : 'if'), stampOf = Math.round(mine.begun * 4);
  // (what the player destroyed has left the lane's numbers already, and burns where it was hit: it is neither missing nor lost twice)
  const { had: vehicles, shot, lost: burntDown } = vehiclesOf(lane);
  const hours = mine.whole - mine.left + (war.hours - war.ticks * WAR.TICK_H), stamp = stampOf, middle = first + perLane * 0.5;
  for (let i = 0; i < vehicles + 3; i++) {
    const onFoot = i >= vehicles, code = onFoot ? 'sq' : codeOf(i), slot = COLUMN + (onFoot ? i - vehicles : i);
    const camp = 4300 + 130 * (i % 4), side1 = (Math.floor(i / 4) - 0.5) * 0.22 + (mark(own.index, i, 16) - 0.5) * 0.08, goal = 130 + 260 * mark(own.index, i, 17) ** 2, wide = ((i * 0.31) % 1 - 0.5) * perLane * 0.09;
    if (!mine.phase) {
      const way = (hours - i * 0.3) / 1.1;
      if (way < 0) continue;
      const t = Math.min(1, way);
      if (onFoot && t < 1) continue;               // (they ride in the carriers)
      each({ code, slot, stamp, column: middle + side1, backM: 9500 + (camp - 9500) * t, state: !onFoot && shot.has(i) ? 'burnt' : t < 1 ? 'moving' : 'waiting', piece: onFoot ? (t < 1 ? 'walking' : 'kneeling') : undefined, turn: t < 1 ? 0 : (mark(own.index, i, 18) - 0.5) * 70, drives: true });
      continue;
    }
    const way = Math.min(1, Math.max(0, (hours - i * 0.4) / (onFoot ? 1.6 : 0.8))), lost = !onFoot && burntDown.has(i), hitHere = !onFoot && shot.has(i);
    // (what is lost burns where it got to, so that nothing jumps)
    const t = way, stopped = lost && t >= 1;
    each({ code, slot, stamp, column: middle + side1 + (wide - side1) * t, backM: camp + (goal - camp) * t, state: stopped || hitHere ? 'burnt' : t <= 0 ? 'waiting' : t < 1 ? 'moving' : 'firing', piece: onFoot ? (t > 0 && t < 1 ? 'walking' : 'kneeling') : undefined, turn: stopped ? (mark(own.index, i, 20) - 0.5) * 160 : 0, drives: true });
  }
}
/** Tries a few places round one until one fits. first and more: how far off, in metres. */
function settleAt(at, fits, a, b, first = 40, more = 32) {
  // (without the map the lanes themselves know where it is mostly water)
  if (!fits) return at.wet ? null : at;
  if (fits(at.x, at.z)) return at;
  for (let n = 0; n < 14; n++) {
    const turn = mark(a, b, n) * 2 * Math.PI, far = first + more * n, x = at.x + Math.cos(turn) * far, z = at.z + Math.sin(turn) * far;
    if (fits(x, z)) return { ...at, x, z };
  }
  return null;
}
/** So many metres to the right of a place and behind it, as one sees it who looks toward the enemy. */
function beside(at, [right, back]) {
  const turn = at.headingDeg * Math.PI / 180, c = Math.cos(turn), s = Math.sin(turn);
  return { ...at, x: at.x + right * c - back * s, z: at.z + right * s + back * c };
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
      const middles = new Map();
      /** Where a group has its middle: a place where a trench fits, or null. */
      const middleOf = ({ key, column, backM }, anchor) => {
        if (!middles.has(key)) {
          const rough = placeOf(land, own, column, anchor / 2, backM + shore, side), far = Math.hypot(rough.x - x, rough.z - z) > reachM + 700;
          middles.set(key, far ? null : settleAt(rough, fits && ((px, pz) => [0, -34, 34].every(right => { const at = beside({ x: px, z: pz, headingDeg: rough.headingDeg }, [right, 0]); return fits(at.x, at.z); })), own.index * 97 + key, side));
        }
        return middles.get(key);
      };
      thingsOf(war, front, own, lane, side, thing => {
        const column = thing.group ? thing.group.column : thing.column, c = Math.min(steps.length - 2, Math.floor(column)), line = steps[c] + (steps[c + 1] - steps[c]) * (column - c);
        // (what is built keeps to its quarter of a kilometre; what drives follows the line itself)
        const anchor = Math.round(line * 2), code = KINDS[thing.code], a = own.index * 97 + thing.slot, b = thing.code.charCodeAt(0) * 31 + thing.code.charCodeAt(1) + side;
        const id = `${own.index}${side ? 't' : 'u'}-${thing.code}${thing.slot}-${thing.stamp ?? anchor}`;
        // (a vehicle the player destroyed on its way burns where it was; the men on foot have slots of the same numbers)
        const wreck = thing.drives && !thing.piece && lane.op.wrecks && lane.op.wrecks[thing.slot];
        let at;
        if (wreck) at = { x: wreck[0], z: wreck[1], headingDeg: wreck[2] };
        else if (thing.group) {
          const middle = middleOf(thing.group, anchor);
          at = middle && settleAt(beside(middle, thing.off), fits, a, b, 8, 5);
        } else {
          const rough = placeOf(land, own, thing.column, thing.drives ? line : anchor / 2, thing.backM + shore, side);
          if (Math.hypot(rough.x - x, rough.z - z) > reachM + 500) return;
          at = settleAt(rough, fits, a, b);
        }
        if (!at || !wreck && heldAt(front, at.x, at.z) !== (side === THEM)) return;
        const m = Math.hypot(at.x - x, at.z - z);
        if (m > reachM) return;
        const hurt = front.hits[id], destroyed = hurt && hurt[0] >= code.hp;
        const one = { id, kind: Array.isArray(code.kind) ? code.kind[side] : code.kind, side: SIDES[side], x: at.x, z: at.z, headingDeg: (at.headingDeg + (wreck ? 0 : thing.turn) + 360) % 360, state: destroyed ? 'burnt' : thing.state };
        if (thing.piece) one.piece = thing.piece;
        if (hurt && !destroyed) one.hurt = hurt[0];
        out.push([thing.drives ? m / 4 : m, one]);
      });
    }
  }
  // the nearest first, and an attack before what only stands there; what is far off is left out when there is too much
  return out.sort((a, b) => a[0] - b[0] || (a[1].id < b[1].id ? -1 : 1)).slice(0, MOST).map(([, one]) => one);
}

const PARTS = /^(\d+)([ut])-([a-z]{2})(\d+)-(-?\d*)$/;
/** Notes a hit in the state. The lane loses what was destroyed, and an attack it belonged to feels it. */
export function hitThing(war, front, id, damage, place = null) {
  const found = PARTS.exec(id), lane = found && front.lanes[Number(found[1])], code = found && KINDS[found[3]];
  if (!lane || !code || !(damage > 0) || front.over || war.over) return null;
  const side = found[2] === 't' ? THEM : US, kind = Array.isArray(code.kind) ? code.kind[side] : code.kind, was = front.hits[id] || [0, 0];
  const slot = Number(found[4]), gone = code.costs && code.costs[0] === ARMOUR && slot >= COLUMN && lane.op && lane.op.side === side && lane.op.shot && lane.op.shot.includes(slot);
  if (!code.hp || was[0] >= code.hp || gone) return { kind, side: SIDES[side], destroyed: false };
  const now = Math.round((was[0] + damage) * 10) / 10, destroyed = now >= code.hp;
  delete front.hits[id];                      // (the latest go last: when there are too many the first are forgotten)
  front.hits[id] = [now, Math.round(war.hours * 100) / 100];
  const ids = Object.keys(front.hits);
  if (ids.length > WAR.HITS) delete front.hits[ids[0]];
  if (destroyed) hurtLane(lane, side, code.costs[0], code.costs[1], side === THEM ? (found[3] === 'ta' || found[3] === 'if' ? 1.2 : 0.6) : 0);
  if (destroyed && code.costs[0] === ARMOUR) shotAt(lane, side, slot, code.costs[1], place);
  return { kind, side: SIDES[side], destroyed };
}
/** Wrecks are cleared away and holes filled after some hours, and with them the hits are forgotten. */
export function forgetHits(front, hours) {
  for (const [id, [, at]] of Object.entries(front.hits)) if (hours - at > WAR.BURNT_H) delete front.hits[id];
}
