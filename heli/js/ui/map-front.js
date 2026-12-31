// What the launch sites of the endless world hang on, on the tactical map: the radars with lines to what they warn, the ammunition
// dumps with the roads to their sites, the convoys Control knows of; and what the panel says about each when it is
// tapped. map-ui.js calls it and lends it its tools (`kit`); the rules and the words are the model's.
import { GROUND, GUARD, HELI, WORLD } from '../model/config.js';
import { BASES, BATTERIES, DUMPS, LAUNCH_SITES, RADARS } from '../model/places.js';
import { canFire, leftWords } from '../model/guard.js';
import { GUARDS } from '../model/guard-posts.js';
import { gunsUp, isPlotted } from '../model/front-strikes.js';
import { areaOf, convoyAt, dumpOf, isOnRoad, meetConvoy, wayTo } from '../model/front-supply.js';
import { batteryFacts, cargoWords, convoyFacts, dumpFacts, playTime, radarFacts } from '../model/front-words.js';
import { attacksOf } from '../model/front-war.js';
import { worldToScreen } from '../model/map-model.js';

const TAU = Math.PI * 2, AREA_DASH = [2, 7], WAY_DASH = [7, 5], NO_DASH = [];
const P = { x: 0, y: 0 }, spot = { x: 0, z: 0 };
const BOTH_MARKS_ZOOM = 45;              // closer than this the lorries in the field are marks of their own

/** The roads from the dumps to the sites, as the map's own lines are kept: one row a site. */
const ways = LAUNCH_SITES.map((place, i) => {
  const points = wayTo(i), xs = points.map(p => p[0]), zs = points.map(p => p[1]);
  return [{ pts: Float32Array.from(points.flatMap(p => [p[0], p[1]])), minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) }];
});
const areas = RADARS.map(areaOf);
const kept = { front: null, t: -1, radars: [], dumps: [], attacks: [] };
/** What stands of the radars and dumps, worked out twice a second. */
function factsNow(state) {
  if (kept.front !== state.front || Math.abs(state.t - kept.t) > 0.5) {
    kept.front = state.front;
    kept.t = state.t;
    kept.radars = RADARS.map((place, i) => radarFacts(state.front, i));
    kept.dumps = DUMPS.map((place, i) => dumpFacts(state.front, i));
    kept.attacks = attacksOf(state.front);
  }
  return kept;
}

/** Under everything: the radars' lines and the roads. What is selected stands out, what is dead is grey. */
export function paintSupply(ctx, v, state, kit) {
  const { C, isSelected, strokeChunks } = kit, facts = factsNow(state);
  // a radar's lines run to everything it warns, when it or one of those is picked
  ctx.setLineDash(AREA_DASH);
  RADARS.forEach((place, i) => {
    const chosen = isSelected('radar', place.id);
    for (const other of areas[i]) {
      if (!chosen && !isSelected('site', other.id) && !isSelected('dump', other.id)) continue;
      ctx.beginPath();
      worldToScreen(v, place.x, place.z, P);
      ctx.moveTo(P.x, P.y);
      worldToScreen(v, other.x, other.z, P);
      ctx.lineTo(P.x, P.y);
      ctx.lineWidth = 2;
      ctx.strokeStyle = facts.radars[i].up ? C.amber : C.muted;
      ctx.globalAlpha = 0.95;
      ctx.stroke();
    }
  });
  // a battery's line runs to the base it shells
  BATTERIES.forEach((place, b) => {
    if (!isPlotted(state.front, b) || (!isSelected('guns', place.id) && !isSelected('base', place.shells))) return;
    const base = BASES.find(one => one.id === place.shells);
    ctx.beginPath();
    worldToScreen(v, place.x, place.z, P);
    ctx.moveTo(P.x, P.y);
    worldToScreen(v, base.x, base.z, P);
    ctx.lineTo(P.x, P.y);
    ctx.lineWidth = 2;
    ctx.strokeStyle = gunsUp(state.front, b) ? C.red : C.muted;
    ctx.globalAlpha = 0.95;
    ctx.stroke();
  });
  ctx.setLineDash(WAY_DASH);
  for (let i = 0; i < ways.length; i++) {
    const d = dumpOf(i), chosen = isSelected('dump', DUMPS[d].id) || isSelected('site', LAUNCH_SITES[i].id), { out } = facts.dumps[d];
    ctx.strokeStyle = out ? C.muted : C.redText;
    ctx.lineWidth = chosen ? 2.4 : 1.4;
    ctx.globalAlpha = chosen ? 0.95 : 0.5;
    strokeChunks(ctx, v, ways[i]);
  }
  ctx.setLineDash(NO_DASH);
  ctx.globalAlpha = 1;
}
const GUARD_NAMES_ZOOM = 90, GUARD_REACH_ZOOM = 130, GUARD_MARK = { truck: 3, gepard: 4, team: 3, battery: 4.5, jammer: 3.5 };
/** Our own air defence: small blue diamonds, a battery's a square; closer up how far each reaches, and its name with what it has left. Grey while it has nothing to fire, red while it is out. A jamming station's is round. */
export function paintGuards(ctx, v, state, kit) {
  const { C, onScreen, addLabel } = kit;
  GUARDS.forEach((post, n) => {
    const unit = state.front.guard.units[n], ready = canFire(unit, post), reach = GUARD[post.kind].REACH_M / v.mPerPx, r = GUARD_MARK[post.kind];
    worldToScreen(v, post.x, post.z, P);
    if (!onScreen(v, P, post.kind === 'battery' ? 10 : reach)) return;
    ctx.strokeStyle = ready ? C.blue : unit.outH ? C.red : C.muted;
    ctx.lineWidth = 1.2;
    if (post.kind !== 'battery' && v.mPerPx < GUARD_REACH_ZOOM) {
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.arc(P.x, P.y, reach, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.beginPath();
    if (post.kind === 'battery') ctx.rect(P.x - r, P.y - r, r * 2, r * 2);
    else if (post.kind === 'jammer') ctx.arc(P.x, P.y, r, 0, TAU);
    else { ctx.moveTo(P.x, P.y - r); ctx.lineTo(P.x + r, P.y); ctx.lineTo(P.x, P.y + r); ctx.lineTo(P.x - r, P.y); ctx.closePath(); }
    ctx.fillStyle = ready ? C.blue : C.blueFill;
    ctx.fill();
    ctx.stroke();
    if (v.mPerPx < GUARD_NAMES_ZOOM) addLabel(`${post.name} · ${leftWords(unit, post)}`, post.x, post.z, 5, 10, r + 3, ready ? '#a9d6ff' : unit.outH ? C.redText : C.muted, 500);
  });
}
function cross(ctx, r) {
  ctx.moveTo(P.x - r, P.y - r);
  ctx.lineTo(P.x + r, P.y + r);
  ctx.moveTo(P.x + r, P.y - r);
  ctx.lineTo(P.x - r, P.y + r);
}
const ARROW_M = 5200, ARROW_LEAST_PX = 17, ARROW_MOST_PX = 60;
/** The attacks: an arrow over the line the way they go, theirs red, ours blue; hollow while they gather, grey when hardly a vehicle is left. */
export function paintAttacks(ctx, v, state, map, time, kit) {
  const { C, isSelected, onScreen, brackets, addTaken, addLabel } = kit;
  for (const attack of factsNow(state).attacks) {
    worldToScreen(v, attack.x, attack.z, P);
    if (!onScreen(v, P, 40)) continue;
    const theirs = attack.side === 'them', colour = attack.broken ? C.muted : theirs ? C.red : C.blue, long = Math.max(ARROW_LEAST_PX, Math.min(ARROW_MOST_PX, ARROW_M / v.mPerPx));
    const turn = wayOver(map, attack), s = Math.sin(turn), c = -Math.cos(turn), chosen = isSelected('attack', attack.id);
    const point = (along, across, to) => ctx[to](P.x + s * along * long - c * across * long, P.y + c * along * long + s * across * long);
    ctx.beginPath();
    point(-0.6, 0.16, 'moveTo'); point(0, 0.13, 'lineTo'); point(0, 0.34, 'lineTo'); point(0.55, 0, 'lineTo'); point(0, -0.34, 'lineTo'); point(0, -0.13, 'lineTo'); point(-0.6, -0.16, 'lineTo');
    ctx.closePath();
    ctx.fillStyle = attack.phase === 'attacking' && !attack.broken ? colour : theirs ? C.redFill : C.blueFill;
    ctx.globalAlpha = 0.85;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    addTaken(P.x, P.y, long * 0.5);
    if (chosen) brackets(ctx, P.x, P.y, long * 0.6 + 4, time);
    addLabel(attack.name, attack.x, attack.z, chosen ? 20 : theirs ? 9 : 4, 10.5, long * 0.5 + 3, attack.broken ? C.muted : theirs ? C.redText : '#a9d6ff', 600);
  }
}
const ways8 = Array.from({ length: 16 }, (unused, i) => i * Math.PI / 8);
/** The way an attack goes, as a heading: from the ground of the side that attacks to the other's. */
function wayOver(map, { x, z, side }) {
  let sx = 0, sz = 0;
  for (const a of ways8) for (const far of [1500, 3500]) {
    const dx = Math.sin(a), dz = -Math.cos(a), way = map.isOccupied(x + dx * far, z + dz * far) === (side === 'them') ? -1 : 1;
    sx += dx * way; sz += dz * way;
  }
  return Math.atan2(sx, -sz);
}
/** The radars (a dish), the dumps (stacked boxes), the convoys (a lorry). */
export function paintPosts(ctx, v, state, time, kit) {
  const { C, isSelected, onScreen, brackets, addTaken, addLabel } = kit, facts = factsNow(state), r = v.mPerPx > 220 ? 6.5 : 8;
  const box = (place, type, dead, draw) => {
    worldToScreen(v, place.x, place.z, P);
    if (!onScreen(v, P, 30)) return;
    ctx.beginPath();
    ctx.rect(P.x - r, P.y - r, r * 2, r * 2);
    ctx.fillStyle = C.redFill;
    ctx.fill();
    ctx.strokeStyle = dead ? C.muted : C.red;
    ctx.lineWidth = 1.7;
    ctx.stroke();
    ctx.beginPath();
    if (dead) cross(ctx, r - 2.5);
    else draw();
    ctx.stroke();
    addTaken(P.x, P.y, r + 3);
    const chosen = isSelected(type, place.id);
    if (chosen) brackets(ctx, P.x, P.y, r + 4, time);
    addLabel(place.name, place.x, place.z, chosen ? 20 : 8, 10.5, r + 2, dead ? C.muted : C.redText, 600);
  };
  RADARS.forEach((place, i) => box(place, 'radar', !facts.radars[i].up, () => {
    ctx.arc(P.x + r * 0.3, P.y - r * 0.3, r * 0.75, Math.PI * 0.42, Math.PI * 1.08);
    ctx.moveTo(P.x - r * 0.25, P.y + r * 0.25);
    ctx.lineTo(P.x + r * 0.35, P.y - r * 0.35);
    ctx.moveTo(P.x - r * 0.2, P.y + r * 0.3);
    ctx.lineTo(P.x - r * 0.2, P.y + r * 0.7);
  }));
  DUMPS.forEach((place, i) => box(place, 'dump', facts.dumps[i].out, () => {
    const s = r * 0.52;
    if (facts.dumps[i].stacks > 1) ctx.rect(P.x - s / 2, P.y - s * 1.15, s, s);
    ctx.rect(P.x - s * 1.1, P.y, s, s);
    ctx.rect(P.x + s * 0.1, P.y, s, s);
  }));
  BATTERIES.forEach((place, b) => {
    if (isPlotted(state.front, b)) box(place, 'guns', !gunsUp(state.front, b), () => {
      ctx.moveTo(P.x - r * 0.65, P.y + r * 0.35);
      ctx.lineTo(P.x + r * 0.7, P.y - r * 0.6);
      ctx.moveTo(P.x + r * 0.1, P.y + r * 0.35);
      ctx.arc(P.x - r * 0.2, P.y + r * 0.35, r * 0.3, 0, TAU);
    });
  });
  for (const convoy of state.front.convoys) {
    if (!isOnRoad(convoy) || (v.mPerPx < BOTH_MARKS_ZOOM && convoy.units.some(unit => unit.ent))) continue;
    convoyAt(convoy, spot);
    worldToScreen(v, spot.x, spot.z, P);
    if (!onScreen(v, P, 20)) continue;
    ctx.beginPath();
    ctx.rect(P.x - 6.5, P.y - 4.5, 8.5, 7);
    ctx.rect(P.x + 2, P.y - 1.5, 4.5, 4);
    ctx.fillStyle = C.redFill;
    ctx.fill();
    ctx.strokeStyle = C.red;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = C.red;
    ctx.fillRect(P.x - 5, P.y + 3.5, 2.6, 2.6);
    ctx.fillRect(P.x + 2.6, P.y + 3.5, 2.6, 2.6);
    addTaken(P.x, P.y, 8);
    const chosen = isSelected('convoy', convoy.id);
    if (chosen) brackets(ctx, P.x, P.y, 10, time);
  }
}

/** What of it a tap can land on, added to `items` as map-ui.js: pick has them. */
export function postItems(state, items) {
  for (const { id, x, z, name } of attacksOf(state.front)) items.push({ type: 'attack', id, x, z, name, bias: 8 });
  for (const place of RADARS) items.push({ type: 'radar', id: place.id, x: place.x, z: place.z, name: place.name, bias: 5 });
  for (const place of DUMPS) items.push({ type: 'dump', id: place.id, x: place.x, z: place.z, name: place.name, bias: 5 });
  BATTERIES.forEach((place, b) => { if (isPlotted(state.front, b)) items.push({ type: 'guns', id: place.id, x: place.x, z: place.z, name: place.name, bias: 5 }); });
  for (const convoy of state.front.convoys) {
    if (!isOnRoad(convoy)) continue;
    convoyAt(convoy, spot);
    items.push({ type: 'convoy', id: convoy.id, x: spot.x, z: spot.z, name: 'Convoy to ' + LAUNCH_SITES[convoy.to].name, bias: 7 });
  }
}
/** The thing a selection of these types points at as it is now: { x, z, ... }, or null when it is gone. */
export function postOf(state, sel) {
  if (sel.type === 'radar') return RADARS.find(place => place.id === sel.id) || null;
  if (sel.type === 'dump') return DUMPS.find(place => place.id === sel.id) || null;
  if (sel.type === 'guns') return BATTERIES.find(place => place.id === sel.id) || null;
  if (sel.type === 'attack') return (state && state.front && attacksOf(state.front).find(one => one.id === sel.id)) || null;
  const convoy = state && state.front ? state.front.convoys.find(one => one.id === sel.id) : null;
  return convoy && isOnRoad(convoy) ? { ...convoyAt(convoy, spot), convoy } : null;
}
/** Where to fly for a convoy: to where it will be when the helicopter gets there. */
export function convoyPoint(state, thing) {
  return meetConvoy(thing.convoy, state.heli, Math.max(HELI.CRUISE_SPEED_MS, state.heli.speed), { x: 0, z: 0, deck: 0 });
}
export const POST_ROWS = {
  attack: [['stands', 'Vehicles'], ['arrives', 'Goes on for'], ['dist', 'Distance'], ['eta', 'Flight time']],
  radar: [['guards', 'Guards'], ['behind', 'Behind the front'], ['dist', 'Distance'], ['eta', 'Flight time']],
  dump: [['stacks', 'Stacks'], ['feeds', 'Feeds'], ['guards', 'Guards'], ['behind', 'Behind the front'], ['dist', 'Distance'], ['eta', 'Flight time']],
  guns: [['stands', 'Howitzers'], ['shells', 'In its reach'], ['guards', 'Guards'], ['behind', 'Behind the front'], ['dist', 'Distance'], ['eta', 'Flight time']],
  convoy: [['load', 'On board'], ['lorries', 'Lorries'], ['arrives', 'Arrives in'], ['dist', 'Distance']],
};
const guardWords = guards => (guards.length ? guards.map(kind => GROUND[kind].name).join(', ') : 'None seen yet');
/** Fills the panel's rows for one of them; put(key, text) and flag(bad) are map-ui.js's. Returns the note under them. */
export function describePost(state, sel, thing, put, flag) {
  const { front } = state;
  if (sel.type === 'attack') {
    const theirs = thing.side === 'them', going = thing.phase === 'attacking';
    put('eyebrow', `${theirs ? 'Their' : 'Our'} attack · ${going ? 'under way' : 'gathering'}`);
    flag(theirs);
    put('stands', `about ${thing.vehicles}`);
    put('arrives', playTime(thing.hours));
    return !theirs ? 'Destroy the guns and posts in its way, and it gets further.' : thing.broken ? 'It is broken: hardly a vehicle is left.'
      : going ? 'If it gets through, the line moves toward us here. Destroy the tanks and carriers.' : 'Their tanks and carriers stand together behind the line. Destroyed there, they do not attack.';
  }
  if (sel.type === 'convoy') {
    const facts = convoyFacts(front, thing.convoy);
    put('eyebrow', 'Convoy');
    flag(true);
    put('load', cargoWords(facts.cargo));
    put('lorries', String(facts.cargo.lorries));
    put('arrives', playTime(facts.time * WORLD.CLOCK / 3600));
    return facts.note;
  }
  if (sel.type === 'guns') {
    const facts = batteryFacts(front, BATTERIES.indexOf(thing));
    put('eyebrow', 'Howitzers' + (facts.guns ? '' : ' · destroyed'));
    flag(facts.guns > 0);
    put('stands', `${facts.guns} of ${facts.gunsAll}`);
    put('shells', facts.base);
    put('guards', guardWords(facts.guards));
    put('behind', `${thing.km} km`);
    return facts.note;
  }
  const isRadar = sel.type === 'radar', facts = isRadar ? radarFacts(front, RADARS.indexOf(thing)) : dumpFacts(front, DUMPS.indexOf(thing)), dead = isRadar ? !facts.up : facts.out;
  put('eyebrow', (isRadar ? 'Radar' : 'Ammunition dump') + (dead ? ' · destroyed' : ''));
  flag(!dead);
  put('guards', guardWords(facts.guards));
  put('behind', `${thing.km} km`);
  if (!isRadar) {
    put('stacks', `${facts.stacks} of ${facts.stacksAll}`);
    put('feeds', facts.feeds);
  }
  return facts.note;
}
