// The places built by hand, as layouts: what stands where on a base, in a port, at a power plant, a switchyard and
// on every bridge, with its size. A layout is a list of items in the site's own frame; the engine draws each item
// (scenery-sites.js) and the simulation hits each item's solids, both from this one list, so nothing is drawn that
// cannot be hit and nothing can be hit that is not drawn. Also here: the circles of ground a site keeps clear of
// trees and houses, and what is left of a place the war has destroyed. Pure: no drawing.
import { current } from './region.js';
import { damSite } from './dam-site.js';
import { industrialSite } from './industrial-site.js';
import { works } from './works-sites.js';
import { place } from './geo.js';
import { findCrossings } from './roads.js';
import { boxSolid, roundSolid } from './solids.js';
import { KIT_HULL, KIT_WHAT, farpItems, crewPlaces } from './farps.js';

export const PAD_CLEAR_M = 25;        // nothing stands this close to where the helicopter parks
export const DECK_ABOVE_WATER_M = 15;
export const DECK_WIDTH_M = 13;
export const SPAN_M = 42;
const DECK_SOLID_STEP_M = 0.75;         // a sloping span is cut into solids that each rise no more than this
const { ruin } = current();
const RUIN_AT = ruin?.length ? place(...ruin) : null;
const RUIN_REACH_M = 6000, ASSET_REACH_M = 2500;
const RUIN_CHIMNEY_SHARE = 0.42;      // a destroyed plant's chimneys stand to this share of their height

// ---- what each kind of item is as solids, in its own frame: x to its right, y up from the ground it stands on,
// z toward its back (its front, or nose, looks along -z). ['box', x0, y0, z0, x1, y1, z1] or ['round', x, z, r, y0, y1].

const ARCH_STEPS = [0, 0.3, 0.55, 0.75, 0.9, 1];
function hangarHull(item) {
  const w = item.halfWidth, h = item.height, z0 = -item.length / 2, z1 = item.length / 2, door = w * 0.62;
  // the arch as steps, each as wide as the arch is half way up it; then the door that stands slid aside
  const hull = [];
  for (let k = 0; k + 1 < ARCH_STEPS.length; k++) {
    const mid = (ARCH_STEPS[k] + ARCH_STEPS[k + 1]) / 2, half = w * Math.sqrt(1 - mid * mid);
    hull.push(['box', -half, h * ARCH_STEPS[k], z0, half, h * ARCH_STEPS[k + 1], z1]);
  }
  hull.push(['box', -door - 5, 0, z0 - 0.9, door, h * 0.66, z0]);
  return hull;
}
function revetmentHull(item) {
  // three banks, each as two steps: wide at the foot, narrow at the crest
  const w = item.halfWidth, d = item.depth, top = item.height, hull = [];
  for (const [t, y0, y1] of [[3.3, 0, top / 2], [1.7, top / 2, top]]) {
    hull.push(['box', -w, y0, d - t, w, y1, d + t], ['box', -w - t, y0, -d * 0.6, -w + t, y1, d], ['box', w - t, y0, -d * 0.6, w + t, y1, d]);
  }
  return hull;
}
/**
 * A lean bar from a to b as a row of boxes: each `stepM` long in plan, as tall as the bar's rise over it plus its
 * radius (a steep bar is cut finer: no box rises more than BAR_RISE_M). above: the bar carries rigging that stands this high over its foot and comes down to nothing at its tip;
 * the boxes then take that in, and are marked as framework (OPEN).
 */
function leaningBar(ax, ay, az, bx, by, bz, radius, stepM, above = 0) {
  const flat = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(flat / stepM), above ? 0 : Math.ceil(Math.abs(by - ay) / BAR_RISE_M)), out = [];
  // the bar's thickness is across it: sideways in plan, and up and down by as much more as it is steep
  const alongZ = Math.abs(bz - az) >= Math.abs(bx - ax), padX = alongZ ? radius : 0, padZ = alongZ ? 0 : radius;
  const padY = radius * Math.hypot(1, (by - ay) / Math.max(flat, 0.01));
  for (let k = 0; k < n; k++) {
    const t0 = k / n, t1 = (k + 1) / n;
    const x0 = ax + (bx - ax) * t0, x1 = ax + (bx - ax) * t1, z0 = az + (bz - az) * t0, z1 = az + (bz - az) * t1;
    const y0 = ay + (by - ay) * t0, y1 = ay + (by - ay) * t1;
    out.push(['box', Math.min(x0, x1) - padX, Math.min(y0, y1) - padY, Math.min(z0, z1) - padZ,
      Math.max(x0, x1) + padX, Math.max(y0, y1) + padY + above * (1 - t1), Math.max(z0, z1) + padZ, above ? OPEN : '']);
  }
  return out;
}
function craneHull(item) {
  // the legs draw in as they rise
  const hull = [['box', -5.4, 0, -5.4, 5.4, 5, 5.4], ['box', -4.7, 5, -4.7, 4.7, 10, 4.7], ['box', -4.0, 10, -4.0, 4.0, 16.4, 4.0]];
  if (item.down) return hull;
  hull.push(['box', -3.2, 16.4, -2.5, 3.2, 21.5, 6.5]);
  hull.push(['box', -2.6, 21.5, 0.2, 2.6, 27.5, 6, OPEN], ['box', -1.4, 27.5, -0.2, 1.4, 33.3, 3.6, OPEN]);       // the A-frame
  // the jib with its stays over it: the stays leave the A-frame well above the jib's foot and meet it at the tip
  hull.push(...leaningBar(0, 20, -2.5, 0, 46, -30, 1.9, 5.5, 11.5));
  hull.push(['round', 0, -30, 0.9, 28.5, 46, OPEN]);
  return hull;
}
function silosHull(item) {
  const R = item.radius, H = item.height, hull = [];
  for (let i = 0; i < item.count; i++) {
    const x = (i - (item.count - 1) / 2) * (R * 2 + 0.3);
    hull.push(['round', x, -R - 0.1, R, -2, H], ['round', x, R + 0.1, R, -2, H]);
  }
  const half = item.count * (R + 0.15);
  hull.push(['box', -half, H, -2.5, half, H + 3.6, 2.5], ['box', half, -2, -6, half + 9, H + 14, 6]);
  hull.push(...leaningBar(half + 4.5, H + 8, -6, half + 4.5, 6, -34, 1.1, 4));
  return hull;
}
function shedHull(item) {
  const w = item.halfWidth, l = item.halfLength, eave = item.eave, ridge = item.ridge;
  if (ridge <= eave) return [['box', -w, -2, -l, w, eave, l]];
  return [['box', -w, -2, -l, w, eave, l], ['box', -w * 0.67, eave, -l, w * 0.67, eave + (ridge - eave) * 0.4, l], ['box', -w * 0.34, eave, -l, w * 0.34, ridge, l]];
}
/** A tapering round thing as stacked cylinders: profile [[share of height, radius], ...] from the foot up. */
function stacked(x, z, y0, height, profile) {
  const out = [];
  for (let k = 0; k + 1 < profile.length; k++) {
    // as many steps as keep each within a metre or so of the taper
    const a = profile[k], b = profile[k + 1], steps = Math.max(1, Math.ceil(Math.abs(b[1] - a[1]) / STACK_STEP_M));
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps, t1 = (i + 1) / steps;
      const foot = k === 0 && i === 0 ? y0 : height * (a[0] + (b[0] - a[0]) * t0);
      out.push(['round', x, z, a[1] + (b[1] - a[1]) * (t0 + t1) / 2, foot, height * (a[0] + (b[0] - a[0]) * t1)]);
    }
  }
  return out;
}
const STACK_STEP_M = 1.2;
const BAR_RISE_M = 0.6;
function chimneyHull(item) {
  return stacked(0, 0, 0, item.height, [[0, item.footR], [1, item.topR]]);
}
export const COOLING_PROFILE = [[0, 1.0], [0.3, 0.78], [0.62, 0.64], [0.82, 0.62], [1.0, 0.68]];
function pylonHull(item) {
  const h = item.height, hull = [];
  for (let k = 0; k < 3; k++) {
    const half = 3.15 - 2.4 * k / 3;
    hull.push(['box', -half, k === 0 ? 0 : h * k / 3, -half, half, k === 2 ? h + 0.5 : h * (k + 1) / 3, half, OPEN]);
  }
  for (const y of PYLON_ARMS) hull.push(['box', -8 + y * 3, h * y - 0.2, -0.4, 8 - y * 3, h * y + 0.6, 0.4]);
  return hull;
}
export const PYLON_ARMS = [0.62, 0.78, 0.94];     // where a pylon's cross-arms sit, as shares of its height
export const GANTRY_POSTS = [-40, -20, 0, 20, 40];

const OPEN = 'open';                  // a part that is the outline of open framework (a jib and its stays, a pylon): see solids.js
const HULL = {
  railYard: item => item.hull, factory: item => item.hull, industry: item => item.hull,
  hangar: hangarHull,
  hut: () => [['box', -6, -1, -5, 6, 6.8, 5], ['box', -3, 6.8, -3, 3, 9.9, 3]],
  revetment: revetmentHull,
  lorry: () => [['box', -1.25, 0, -3.9, 1.25, 3.4, 3.9]],
  windsock: () => [['round', 0, 0, 0.3, 0, 6.5], ['box', -0.5, 5.6, -3.1, 0.5, 6.8, 0]],
  mast: item => [['round', 0, 0, 0.5, 0, item.height + 0.5]],
  crane: craneHull,
  silos: silosHull,
  shed: shedHull,
  hall: item => item.boxes.map(b => ['box', b[0], b[1], b[2], b[3], b[4], b[5]]),
  duct: () => leaningBar(0, 20, -16, 0, 14, -44, 1.2, 4),
  chimney: chimneyHull,
  cooling: item => stacked(0, 0, -1, item.height - 0.2, COOLING_PROFILE.map(p => [p[0], p[1] * item.radius])),
  tank: item => [['round', 0, 0, item.radius, -2, item.height]],
  gantry: () => [['box', -41, 0, -0.6, 41, 11.9, 0.6], ['box', -35, 0, 3.2, 35, 5.4, 4.8]],
  transformer: () => [['box', -5.5, 0, -3, 4, 4.6, 3], ['box', -2.7, 4.6, -0.5, 2.7, 7, 0.5]],
  house: () => [['box', -9, -1, -6, 9, 4.2, 6]],
  pylon: pylonHull,
  // small things that are drawn and cannot be hit: nothing of them stands higher than a wheel
  crates: () => [],
  ...KIT_HULL,                        // (a forward base's: farps.js)
};
const WHAT = {
  railYard: 'a rail yard', factory: 'a factory', industry: 'the plant',
  hangar: 'a hangar', hut: 'the control hut', revetment: 'a revetment', lorry: 'a lorry', windsock: 'a windsock', mast: 'a radio mast',
  crane: 'a harbour crane', silos: 'the grain silos', shed: 'a quayside shed', hall: 'the power plant',
  duct: 'the power plant', chimney: 'a chimney', cooling: 'a cooling tower', tank: 'a fuel tank', gantry: 'the switchyard',
  transformer: 'a transformer', house: 'the switchyard', pylon: 'a pylon', ...KIT_WHAT,
};

// ---- a site's frame and its items

/**
 * A site being laid out: its own frame (`right` and `ahead` in metres from its middle, turned by its heading) and
 * the list of items. add(type, right, ahead, turn, more) stands one item on the ground there.
 */
function makeSite(map, kind, x, z, yaw, more = {}) {
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = Math.sin(yaw);
  const site = { kind, x, y: map.heightAt(x, z), z, yaw, items: [], keepOut: [], solids: [], ruined: false, ...more };
  site.worldX = (right, ahead) => x + rx * right + fx * ahead;
  site.worldZ = (right, ahead) => z + rz * right + fz * ahead;
  site.add = (type, right, ahead, turn = 0, params = {}) => {
    const wx = site.worldX(right, ahead), wz = site.worldZ(right, ahead);
    const item = { type, right, ahead, turn, x: wx, y: map.heightAt(wx, wz), z: wz, heading: yaw + turn, ...params };
    site.items.push(item);
    return item;
  };
  return site;
}
/** The world solids of one item: its hull stood where the item stands. */
function itemSolids(item, own, out) {
  const cos = Math.cos(item.heading), sin = Math.sin(item.heading);
  const what = WHAT[item.type];
  for (const part of HULL[item.type](item)) {
    let solid = null;
    if (part[0] === 'round') {
      const lx = part[1], lz = part[2];
      solid = roundSolid(item.x + lx * cos - lz * sin, item.z + lx * sin + lz * cos, part[3], item.y + part[4], item.y + part[5], what);
      solid.open = part[6] === OPEN;
    } else if (part[0] === 'wall') {
      // a piece of wall that stands turned: ['wall', x, z, turn, half its length, half its thickness, y0, y1]
      const [, lx, lz, turn, hx, hz, y0, y1] = part;
      solid = boxSolid(item.x + lx * cos - lz * sin, item.z + lx * sin + lz * cos, turn - item.heading, hx, hz, item.y + y0, item.y + y1, what);
    } else {
      const lx = (part[1] + part[4]) / 2, lz = (part[3] + part[6]) / 2;
      solid = boxSolid(item.x + lx * cos - lz * sin, item.z + lx * sin + lz * cos, -item.heading, (part[4] - part[1]) / 2, (part[6] - part[3]) / 2, item.y + part[2], item.y + part[5], what);
      solid.open = part[7] === OPEN;
    }
    solid.own = own;
    out.push(solid);
  }
}
function finish(site, own) {
  for (const item of site.items) itemSolids(item, own, site.solids);
  delete site.add;
  return site;
}

// ---- bases

function airbase(map, base) {
  const site = makeSite(map, 'airbase', base.x, base.z, base.headingDeg * Math.PI / 180, { apron: { halfWidth: 60, halfLength: 40, bare: false, ringM: 11 } });
  for (const right of [-33, 33]) site.add('hangar', right, -64, 0, { halfWidth: 13, height: 10.5, length: 36 });
  site.add('hut', 0, -62);
  for (const [right, ahead, turn] of [[-50, -10, Math.PI / 2], [-50, 22, Math.PI / 2], [50, 22, -Math.PI / 2]]) {
    site.add('revetment', right, ahead, turn, { halfWidth: 11, depth: 9, height: 3.6 });
  }
  site.add('lorry', 36, -24, 1.2, { load: 'fuel' });
  site.add('lorry', 47, -30, 1.35, { load: 'ammo' });
  site.add('crates', -50, 20, 0.3, { count: 9 });
  site.add('windsock', -66, 46, 0.9);
  site.add('mast', 68, -60, 0, { height: 30 });
  site.keepOut.push({ x: base.x, z: base.z, r: 112 });
  return finish(site, { base: base.id });
}

/** A forward base: the designer's kit laid out as farps.js says; `crew`: where its people and their trolley live. */
function farp(map, base) {
  const site = makeSite(map, 'farp', base.x, base.z, base.headingDeg * Math.PI / 180, { apron: { halfWidth: 50, halfLength: 40, bare: true, ringM: 7 } });
  for (const [name, right, ahead, turn] of farpItems(base.id)) site.add(name, right, ahead, turn);
  site.crew = crewPlaces(base.id, site);
  site.keepOut.push({ x: base.x, z: base.z, r: 58 });
  return finish(site, { base: base.id });
}

/** One base: { id, name, kind: 'airbase' | 'farp', x, z, headingDeg }. The pad's middle is exactly (x, z). */
export function layoutBase(map, base) {
  return base.kind === 'airbase' ? airbase(map, base) : farp(map, base);
}

// ---- landmarks

/** The nearest stretch of shore to a point: { x, z } on land a few metres from the water and the way to the water. */
function findQuay(map, x, z) {
  const STEP = 25, REACH = 420;
  for (let r = 0; r <= REACH; r += STEP) {
    const n = Math.max(1, Math.round(Math.PI * 2 * r / STEP));
    for (let k = 0; k < n; k++) {
      const t = k / n * Math.PI * 2;
      const px = x + Math.cos(t) * r, pz = z + Math.sin(t) * r;
      if (map.isWater(px, pz)) continue;
      let wx = 0, wz = 0;
      for (let d = 0; d < 8; d++) {
        const u = d / 8 * Math.PI * 2;
        if (map.isWater(px + Math.cos(u) * 45, pz + Math.sin(u) * 45)) { wx += Math.cos(u); wz += Math.sin(u); }
      }
      const l = Math.hypot(wx, wz);
      if (l < 0.5) continue;
      wx /= l; wz /= l;
      // walk to the water's edge, then stand back from it
      let ex = px, ez = pz, steps = 0;
      while (!map.isWater(ex + wx * 4, ez + wz * 4) && steps++ < 20) { ex += wx * 4; ez += wz * 4; }
      return { x: ex - wx * 9, z: ez - wz * 9, wx, wz, shore: true };
    }
  }
  return { x, z, wx: 0, wz: 1, shore: false };
}

/** Moves a point back from the water (against wx, wz) until it stands on land with land all round it. */
function ontoLand(map, x, z, wx, wz, clearM) {
  for (let i = 0; i < 40; i++) {
    const dry = !map.isWater(x, z) && !map.isWater(x + clearM, z) && !map.isWater(x - clearM, z) && !map.isWater(x, z + clearM) && !map.isWater(x, z - clearM);
    if (dry) break;
    x -= wx * 12; z -= wz * 12;
  }
  return [x, z];
}

function port(map, asset, ruined) {
  const quay = findQuay(map, asset.x, asset.z);
  // the frame looks out over the water: "ahead" is toward it, "right" runs along the quay
  const yaw = Math.atan2(quay.wx, -quay.wz);
  const site = makeSite(map, 'port', quay.x, quay.z, yaw);
  site.keepOut.push({ x: quay.x, z: quay.z, r: 120 });
  const standOn = (right, ahead, clearM) => {
    const p = ontoLand(map, site.worldX(right, ahead), site.worldZ(right, ahead), quay.wx, quay.wz, clearM);
    const dx = p[0] - site.x, dz = p[1] - site.z;
    return [dx * Math.cos(yaw) + dz * Math.sin(yaw), dx * Math.sin(yaw) - dz * Math.cos(yaw)];
  };
  const CRANES = 4;
  for (let i = 0; i < CRANES; i++) {
    let right = (i - (CRANES - 1) / 2) * 46, ahead = 0;
    // each crane finds its own bit of quay: forward to the edge if the shore bends away, back if it bends in
    let wx = site.worldX(right, ahead), wz = site.worldZ(right, ahead), tries = 0;
    while (!map.isWater(wx + quay.wx * 14, wz + quay.wz * 14) && tries++ < 8) { ahead += 8; wx = site.worldX(right, ahead); wz = site.worldZ(right, ahead); }
    [right, ahead] = standOn(right, ahead, 7);
    site.add('crane', right, ahead, (i % 3 - 1) * 0.35, { n: i, down: ruined });
  }
  let [right, ahead] = standOn(-35, -75, 30);
  site.add('silos', right, ahead, 0, { count: 5, radius: 6.2, height: 31 });
  site.keepOut.push({ x: site.worldX(right, ahead), z: site.worldZ(right, ahead), r: 62 });
  for (const [r0, a0] of [[70, -70], [75, -125]]) {
    [right, ahead] = standOn(r0, a0, 28);
    site.add('shed', right, ahead, Math.PI / 2, { halfWidth: 12, halfLength: 32, eave: ruined ? 5 : 8, ridge: ruined ? 5 : 11.5 });
    site.keepOut.push({ x: site.worldX(right, ahead), z: site.worldZ(right, ahead), r: 46 });
  }
  return site;
}

function powerPlant(map, asset, ruined) {
  const site = makeSite(map, 'power', asset.x, asset.z, 0.5);
  // the boiler house with its roof lantern, the lower turbine hall against it
  const boxes = [[-36, -3, -16, 36, 29, 16, 'boiler'], [-36, -3, 16, 36, 17, 40, 'turbine'], [-44, -3, -8, -36, 12, 8, 'annexe']];
  if (!ruined) boxes.push([-30, 29, -6, 30, 33, 6, 'lantern']);
  site.add('hall', 0, 0, 0, { boxes });
  if (!ruined) for (const x of [-22, 0, 22]) site.add('duct', x, 0);       // flue ducts toward the stacks
  const share = ruined ? RUIN_CHIMNEY_SHARE : 1;
  site.add('chimney', -12, 52, 0, { height: 118 * share, footR: 4.6, topR: ruined ? 3.8 : 2.7, broken: ruined });
  site.add('chimney', 26, 56, 0, { height: 92 * share, footR: 4.0, topR: ruined ? 3.3 : 2.4, broken: ruined });
  site.add('cooling', -88, 10, 0, { height: 42, radius: 19 });
  site.add('cooling', -84, -42, 0, { height: 42, radius: 19 });
  for (const [right, ahead] of [[70, 44], [92, 30], [94, 56]]) site.add('tank', right, ahead, 0, { radius: 8.5, height: 11 });
  site.keepOut.push({ x: asset.x, z: asset.z, r: 125 });
  return site;
}

/** A switchyard: rows of gantries with their gear under them, two transformers, the line leaving on pylons. */
function substation(map, asset, ruined) {
  const site = makeSite(map, 'substation', asset.x, asset.z, 0.3);
  if (!ruined) for (let row = 0; row < 4; row++) site.add('gantry', 0, -45 + row * 26);
  for (const right of [-58, 58]) site.add('transformer', right, -6);
  site.add('house', -62, 46);
  site.add('pylon', 0, 78, 0, { height: 34 });
  site.add('pylon', 8, 250, 0, { height: 34 });
  site.keepOut.push({ x: asset.x, z: asset.z, r: 98 });
  return site;
}

// ---- bridges

/**
 * The narrowest way over the water through (or near) a point: { ax, az, bx, bz } the two banks, or null. It tries
 * every ten degrees and keeps the shortest crossing, which is how a bridge is sited.
 */
function findCrossing(map, x, z, maxM) {
  const STEP = 15;
  let sx = x, sz = z;
  for (let r = 40; r <= 900 && !map.isWater(sx, sz); r += 40) {
    for (let k = 0; k < 16 && !map.isWater(sx, sz); k++) {
      const t = k / 16 * Math.PI * 2;
      if (map.isWater(x + Math.cos(t) * r, z + Math.sin(t) * r)) { sx = x + Math.cos(t) * r; sz = z + Math.sin(t) * r; }
    }
  }
  if (!map.isWater(sx, sz)) return null;
  let best = null;
  for (let deg = 0; deg < 180; deg += 10) {
    const dx = Math.cos(deg * Math.PI / 180), dz = Math.sin(deg * Math.PI / 180);
    let a = 0, b = 0;
    while (a < maxM && map.isWater(sx - dx * a, sz - dz * a)) a += STEP;
    while (b < maxM && map.isWater(sx + dx * b, sz + dz * b)) b += STEP;
    if (a >= maxM || b >= maxM) continue;
    if (!best || a + b < best.length) best = { length: a + b, ax: sx - dx * a, az: sz - dz * a, bx: sx + dx * b, bz: sz + dz * b };
  }
  return best;
}

/** A small bridge is not drawn from as far off as a great one. */
const bridgeRangeM = spanM => Math.min(22000, Math.max(5000, spanM * 25));

/**
 * A bridge on piers from bank to bank, with ramps down to the ground at both ends. look: { deckM: how high it
 * stands over the water, rampM: how long each ramp is, widthM, broken: spans down mid-river, rail: a railway's,
 * plate girders and track instead of a roadway, open: no ground is kept clear round it (the road's own keep-out
 * does that) }. The layout: spans [{ s0, y0, s1, y1 }] along the bridge's own x (metres from its middle, heights
 * over the water), piers [{ s, foot, top }], halfWidth, thick (the deck's depth), rail, and the frame: x, y (the
 * water), z and yaw, the turn that lays the bridge's x along the crossing.
 */
export function layoutBridge(map, crossing, look) {
  const deckM = look.deckM, broken = !!look.broken, rail = !!look.rail;
  const RAMP_M = look.rampM || 120;
  const dx = crossing.bx - crossing.ax, dz = crossing.bz - crossing.az;
  const span = Math.hypot(dx, dz);
  const ux = dx / span, uz = dz / span;
  const mx = (crossing.ax + crossing.bx) / 2, mz = (crossing.az + crossing.bz) / 2;
  const water = map.heightAt(mx, mz);
  const half = span / 2 + RAMP_M;
  const count = Math.max(2, Math.round(half * 2 / SPAN_M));
  const hw = (look.widthM || DECK_WIDTH_M) / 2;
  const stations = [];
  for (let i = 0; i <= count; i++) {
    const s = -half + i * half * 2 / count;
    const ground = map.heightAt(mx + ux * s, mz + uz * s) - water;
    const wet = map.isWater(mx + ux * s, mz + uz * s);
    // level over the water, then down a ramp to meet the ground at each end
    const out = Math.max(0, Math.abs(s) - span / 2) / RAMP_M;
    const level = Math.max(deckM, ground + 2);
    const y = level + (ground + 0.4 - level) * out * out * (3 - 2 * out);
    stations.push({ s, y, ground, wet });
  }
  const yaw = Math.atan2(-uz, ux);
  const thick = rail ? 2.4 : 1.5;
  const site = {
    kind: 'bridge', x: mx, y: water, z: mz, yaw, items: [], keepOut: [], solids: [], ruined: broken,
    spans: [], piers: [], halfWidth: hw, thick, rail, rangeM: bridgeRangeM(span),
  };
  const own = look.own || null;
  const along = (s, hx, hz, y0, y1) => {
    const solid = boxSolid(mx + ux * s, mz + uz * s, yaw, hx, hz, water + y0, water + y1, 'a bridge');
    solid.own = own;
    site.solids.push(solid);
  };
  const gapFrom = Math.round(count * 0.46), gapTo = gapFrom + 3;
  for (let i = 0; i < count; i++) {
    const a = stations[i], b = stations[i + 1];
    let by = b.y;
    if (broken && i >= gapFrom && i < gapTo) {
      if (i !== gapFrom) continue;
      by = -3;                                   // one span hangs from its pier into the river
    }
    site.spans.push({ s0: a.s, y0: a.y, s1: b.s, y1: by });
    const pieces = Math.max(1, Math.ceil(Math.abs(by - a.y) / DECK_SOLID_STEP_M));
    for (let k = 0; k < pieces; k++) {
      const s0 = a.s + (b.s - a.s) * k / pieces, s1 = a.s + (b.s - a.s) * (k + 1) / pieces;
      const y0 = a.y + (by - a.y) * k / pieces, y1 = a.y + (by - a.y) * (k + 1) / pieces;
      along((s0 + s1) / 2, (s1 - s0) / 2, hw, Math.min(y0, y1) - thick, Math.max(y0, y1) + (rail ? 0.2 : 0.5));
    }
  }
  for (let i = 1; i < count; i++) {
    const st = stations[i];
    const foot = st.wet ? -6 : st.ground - 1;
    if (st.y - 1.5 - foot < 2.5) continue;
    site.piers.push({ s: st.s, foot, top: st.y - 1.5 });
    along(st.s, 2.2, hw - 0.4, foot, Math.min(st.y - 3, 1.2));
    along(st.s, 1.4, hw - 1.2, foot, st.y - 1.5);
  }
  if (!look.open) for (let s = -half; s <= half; s += 30) site.keepOut.push({ x: mx + ux * s, z: mz + uz * s, r: 26 });
  return site;
}

// where the roads and railways cross water (model/roads.js), worked out once for a map
const crossingsOf = new WeakMap();
function crossings(map) {
  if (!crossingsOf.has(map)) crossingsOf.set(map, map.roads ? findCrossings(map.roads, map.isWater, 8) : []);
  return crossingsOf.get(map);
}
/** The road crossing whose middle is nearest a point, or null when none lies within reachM. */
function roadCrossingNear(map, x, z, reachM) {
  let best = null, bestD = reachM;
  for (const c of crossings(map)) {
    const d = Math.hypot((c.ax + c.bx) / 2 - x, (c.az + c.bz) / 2 - z);
    if (!c.rail && d < bestD) { best = c; bestD = d; }
  }
  return best;
}
/** Where the named bridge of an asset stands: on the road, where a road crosses near by; else the narrowest way over the water there. */
const assetCrossing = (map, asset) => roadCrossingNear(map, asset.x, asset.z, ASSET_REACH_M) || findCrossing(map, asset.x, asset.z, 1600);

/**
 * One landmark as it stands, or (ruined) as it is left when the drones have destroyed it:
 * { id, kind: 'port' | 'bridge' | 'power' | 'works', x, z }. Null when there is nothing to build.
 */
export function layoutAsset(map, asset, ruined = false) {
  const own = { asset: asset.id };
  let site = null;
  if (asset.kind === 'port') site = finish(port(map, asset, ruined), own);
  else if (asset.dam) site = damSite(makeSite, map, asset, ruined, own);
  else if (asset.model) {
    site = industrialSite(map, asset, ruined, makeSite);
    if (site) finish(site, own);
  } else if (asset.kind === 'power') site = finish(/substation/.test(asset.id) ? substation(map, asset, ruined) : powerPlant(map, asset, ruined), own);
  else if (asset.kind === 'works') {
    site = works(map, asset, ruined, makeSite);
    if (site) finish(site, own);
  }
  else if (asset.kind === 'bridge') {
    const crossing = assetCrossing(map, asset);
    site = crossing ? layoutBridge(map, crossing, { deckM: DECK_ABOVE_WATER_M, broken: ruined, own }) : null;
  }
  if (site) { site.ruined = ruined; site.assetId = asset.id; }
  return site;
}

/** What the war has left standing: the Antonivka road bridge at Kherson, its middle spans in the river. */
export function layoutRuins(map) {
  if (!RUIN_AT) return [];
  const crossing = roadCrossingNear(map, RUIN_AT.x, RUIN_AT.z, RUIN_REACH_M) || findCrossing(map, RUIN_AT.x, RUIN_AT.z, 2200);
  return crossing ? [layoutBridge(map, crossing, { deckM: 24, broken: true })] : [];
}

/**
 * A plain low bridge wherever a road or a railway crosses water, so that a line does not end at a bank: the
 * layout of each (some eighty). The crossings the named bridges stand on are left to them.
 */
export function layoutCrossings(map, assets) {
  const named = new Set();
  if (RUIN_AT) named.add(roadCrossingNear(map, RUIN_AT.x, RUIN_AT.z, RUIN_REACH_M));
  for (const asset of assets) if (asset.kind === 'bridge') named.add(roadCrossingNear(map, asset.x, asset.z, ASSET_REACH_M));
  const out = [];
  for (const c of crossings(map)) {
    if (named.has(c)) continue;
    const deckM = Math.min(9, 2.5 + c.lengthM / 130);
    out.push(layoutBridge(map, c, { deckM, rampM: Math.max(30, deckM * 10), widthM: c.rail ? 6.4 : 11, rail: c.rail, open: true }));
  }
  return out;
}
