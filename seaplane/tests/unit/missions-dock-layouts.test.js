// The people of the work game on every kind of cabin dock (js/core/cabin-sites.js `dock`, `dockWalk`): the passengers
// coming down, waiting, boarding and getting out in single file (a step apart on the float, nobody passing anybody),
// and walking off (missions/passengers/), the dock hands with the load in their chain (missions/cargo/), on a
// straight jetty, an L-shaped pier, a stone quay, a floating pontoon with its ramp, and at a lighthouse station, on
// real sites of the world. Every step of everybody is checked against the dock as the core lays it out
// (js/core/dock-model.js layoutCabinDock): feet on its deck or its ramp at the height of its boards, never over the
// water, clear of what stands on it (posts, rails, props, crates, the lamp, the windsock), of the pallet and of each
// other.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { RESCUE } from '../../js/features/missions/config.js';
import { craftConfig } from '../../js/features/missions/shared/craft-config.js';
import { DOING } from '../../js/features/missions/rescue/journey-model.js';
import { LANE_OFF_M, PONTOON, cabinDeck, onHead } from '../../js/features/missions/rescue/deck-model.js';
import { deckWalk, pierLocal } from '../../js/features/missions/rescue/pier-model.js';
import { shoreFrames, waitSpot, wayAshore, wayDown } from '../../js/features/missions/passengers/route-model.js';
import {
  allGone, arriveOnDeck, askAboard, createPassengers, isAboard, putAshore, seatPassengers, stepPassengers,
} from '../../js/features/missions/passengers/passengers-model.js';
import { apartM } from '../../js/features/missions/passengers/file-model.js';
import { MODE, PIECE, createCrew, crewClear, piecesToGo, startCrew, stepCrew } from '../../js/features/missions/cargo/crew-model.js';
import { PIECES_MAX, palletSize, palletSpot, palletToDeck, restSpot } from '../../js/features/missions/cargo/stack-model.js';
import { loadTerrain } from './helpers/load-terrain.js';
import { loadClassicScripts } from './helpers/load-classic.js';
import { seededRand } from './helpers/fake-terrain.js';

const { terrainHeight, createCabinSiteSearch } = loadTerrain();
const AIRFRAMES = loadClassicScripts('js/api/airframes.js', 'js/core/dock-model.js').AIRFRAMES;
const CFG = globalThis.defaultDockConfig();
const DOCK_LOOKS = vm.runInThisContext('DOCK_LOOKS');
const search = createCabinSiteSearch(terrainHeight);
const RULE = search.rule;

const DT = 1 / 30;
/** Half the width of a person's feet and legs as they stand and walk (m): nothing tall stands within it. */
const BODY_M = 0.16;
/** Things lower than this stand under foot (a cleat, a fender's top): stepped beside, not counted (m). */
const LOW_M = 0.15;
/** The windsock's post stands at its spot (career dock-sock, on the head's free corner). */
const SOCK_M = 0.12;

/* ---------- real sites of every kind of dock ---------- */

function survey(radius) {
  const sites = [];
  for (let cz = -radius; cz <= radius; cz++) {
    for (let cx = -radius; cx <= radius; cx++) {
      const site = search.findSite(cx, cz, 1000);
      if (site && site.kind !== 'boat') sites.push(site);
    }
  }
  return sites;
}
const SITES = survey(14);
const STYLES = ['jetty', 'lpier', 'quay', 'pontoon'];
/** Up to three sites of each kind of dock, and lighthouse stations. */
const CASES = [];
for (const style of STYLES) {
  for (const site of SITES.filter(s => s.dock === style && s.kind !== 'lighthouse').slice(0, 3)) CASES.push({ name: `${style} ${site.cx},${site.cz}`, site });
}
for (const site of SITES.filter(s => s.kind === 'lighthouse').slice(0, 3)) CASES.push({ name: `lighthouse (${site.dock}) ${site.cx},${site.cz}`, site });

/* ---------- the dock as the core lays it out, in the cabin's model space ---------- */

function toModel(site, p) {
  const dirX = Math.cos(site.waterAngle);
  const dirZ = Math.sin(site.waterAngle);
  const dx = p.x - site.x;
  const dz = p.z - site.z;
  return { x: dx * dirZ - dz * dirX, y: p.y, z: dx * dirX + dz * dirZ };
}

/** The core's layout of a site's dock (as cabin-view.js builds it from the record), with every prop it may have. */
function coreDock(site) {
  const walk = site.dockWalk.map(p => toModel(site, p));
  const headZ = Math.hypot(site.dockX - site.x, site.dockZ - site.z);
  const headZ0 = headZ - CFG.head.depthM / 2;
  const pierAt = walk.findIndex((p, i) => i >= 2 && p.y === RULE.dockDeckM);
  const corner = walk.findIndex(p => Math.abs(p.x) > 0.5);
  const dirX = Math.cos(site.waterAngle);
  const dirZ = Math.sin(site.waterAngle);
  const ground = (x, z) => terrainHeight(site.x + x * dirZ + z * dirX, site.z - x * dirX + z * dirZ);
  const spec = {
    style: site.dock, pierZ0: walk[Math.max(1, pierAt)].z, pierY: RULE.dockDeckM, headZ, deckY: site.deckY, ground, seed: 11,
    jogZ: corner > 0 ? walk[corner - 1].z : null, offsetX: corner > 0 ? walk[corner].x : null,
    rampTopZ: site.dock === 'pontoon' ? headZ0 - RULE.rampM : null, props: ['barrels', 'pots', 'rope', 'net', 'crates'],
  };
  const layout = globalThis.layoutCabinDock(spec, CFG);
  return { layout, spec, headZ, headZ0 };
}

/** A box part's extent over the ground (its yaw widens it). */
function footprint(p) {
  if (p.kind === 'post') return { x0: p.x - p.r, x1: p.x + p.r, z0: p.z - p.r, z1: p.z + p.r };
  if (!p.yaw) return p;
  const cx = (p.x0 + p.x1) / 2;
  const cz = (p.z0 + p.z1) / 2;
  const hx = (p.x1 - p.x0) / 2;
  const hz = (p.z1 - p.z0) / 2;
  const c = Math.abs(Math.cos(p.yaw));
  const s = Math.abs(Math.sin(p.yaw));
  const ex = hx * c + hz * s;
  const ez = hx * s + hz * c;
  return { x0: cx - ex, x1: cx + ex, z0: cz - ez, z1: cz + ez };
}

function gapToBox(b, x, z) {
  const dx = Math.max(b.x0 - x, 0, x - b.x1);
  const dz = Math.max(b.z0 - z, 0, z - b.z1);
  return Math.hypot(dx, dz);
}

/**
 * The checks for one site: where the deck is (decked: skirts, the head's and a floating head's; the ramp), how high
 * its boards are, and what stands on it (parts standing on a deck higher than LOW_M, the windsock).
 */
function dockOf(site) {
  const core = coreDock(site);
  const { layout } = core;
  const floating = site.dock === 'pontoon';
  const decks = layout.skirt.map(p => ({ box: p, y: p.y1, floats: false }))
    .concat(layout.float ? layout.float.skirt.map(p => ({ box: p, y: p.y1, floats: true })) : []);
  const parts = layout.timber.concat(layout.float ? layout.float.timber : []).map(p => (p.kind === 'post' ? { ...p, y0: p.y0, y1: p.y1 } : p));
  const decksY = new Set(decks.map(d => d.y));
  const standing = parts.filter(p => [...decksY].some(y => p.y0 >= y - 0.12 && p.y0 <= y + 0.05 && p.y1 > y + LOW_M)).map(footprint);
  const ramp = floating ? { top: core.spec.rampTopZ, foot: core.headZ0 + PONTOON.onHeadM, halfM: DOCK_LOOKS.ramp.widthM / 2 - 0.08 } : null;
  return { site, core, decks, standing, ramp, sock: layout.windsock, deck: cabinDeck(site) };
}

/** What is wrong with somebody standing at a world point with their feet at y (wave: the sea's height there), or ''. */
function problemAt(dock, x, z, y, wave) {
  const p = toModel(dock.site, { x, y, z });
  const bob = wave * PONTOON.bobScale;
  const ramp = dock.ramp;
  if (ramp && p.z > ramp.top - 0.05 && p.z < ramp.foot) {
    // on the ramp: between its rails, at its height (the view turns it about its hinge onto the floating head)
    if (Math.abs(p.x) > ramp.halfM - BODY_M + 0.02) return `off the middle of the ramp (x ${p.x.toFixed(2)})`;
    const share = Math.max(0, (p.z - ramp.top) / (ramp.foot - ramp.top));
    const want = RULE.dockDeckM + (dock.site.deckY + bob - RULE.dockDeckM) * share;
    if (Math.abs(y - want) > 0.03) return `feet at ${y.toFixed(2)} on the ramp at ${want.toFixed(2)}`;
    return '';
  }
  const under = dock.decks.filter(d => gapToBox(d.box, p.x, p.z) < 1e-6 && Math.abs(d.y + (d.floats ? bob : 0) - y) < 0.03);
  if (!under.length) return `not on the boards at ${p.x.toFixed(2)}, ${p.z.toFixed(2)} (feet at ${y.toFixed(2)})`;
  for (const b of dock.standing) {
    if (gapToBox(b, p.x, p.z) < BODY_M) return `into something standing on the dock at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`;
  }
  if (dock.sock && Math.hypot(p.x - dock.sock.x, p.z - dock.sock.z) < SOCK_M + BODY_M) return 'into the windsock';
  return '';
}

/** A world point of the deck's own axes. */
function deckPoint(deck, x, z) {
  const cos = Math.cos(deck.facing);
  const sin = Math.sin(deck.facing);
  return { x: deck.x + x * cos + z * sin, z: deck.z - x * sin + z * cos };
}

/**
 * The aircraft types of the work game (js/api/airframes.js): the missions' numbers for each (shared/craft-config.js)
 * and how much further out than the Beaver its middle line lies when its float is against a dock (m).
 */
const CRAFTS = ['beaver', 'seaeagle'].map(id => ({
  id, cfg: craftConfig(AIRFRAMES[id]), outM: AIRFRAMES[id].floatOuterM - AIRFRAMES.beaver.floatOuterM,
}));

/** The aircraft lying with its right float against the head's berth face, the Beaver's door opposite the middle of the head. */
function alongside(deck, craft = CRAFTS[0]) {
  const at = deckPoint(deck, 0.4, -3.45 - craft.outM);
  return { x: at.x, y: 2.2, z: at.z, yaw: deck.facing + Math.PI + Math.PI / 2, pitch: 0.03, speed: 0, onWater: true };
}

/** Every visible person on the dock (not on the aircraft, not in a step between) checked; returns the first problem. */
function watch(dock, party, wave, problems) {
  for (const member of party.members) {
    if (!member.visible || member.frame === party.craft || member.doing === DOING.MOVE || member.opacity === 0) continue;
    const problem = problemAt(dock, member.x, member.z, member.baseY, wave);
    if (problem && problems.length < 5) problems.push(`${member.index} (${member.doing}): ${problem}`);
  }
}

/**
 * Nobody walks into anybody: the feet of any two people in the picture (on the dock or on a float, not in the cabin)
 * at least `minM` apart (file-model.js apartM, the height between them counted: one up in the door is clear), and
 * `floatM` on the float. Keeps the closest seen in spacing.min and spacing.float.
 */
function watchSpacing(party, minM, spacing, problems, floatM = minM) {
  const shown = party.members.filter(m => m.visible && !m.aboard && m.opacity > 0.5);
  for (let i = 0; i < shown.length; i++) {
    for (let j = i + 1; j < shown.length; j++) {
      const gap = apartM(shown[i], shown[j]);
      const onFloat = shown[i].frame === party.craft && shown[j].frame === party.craft;
      spacing.min = Math.min(spacing.min, gap);
      if (onFloat) spacing.float = Math.min(spacing.float, gap);
      if (gap < (onFloat ? floatM : minM) && problems.length < 5) {
        problems.push(`${shown[i].index} and ${shown[j].index} ${gap.toFixed(2)} m apart${onFloat ? ' on the float' : ''}`);
      }
    }
  }
}

/** The order people came aboard in (`seen`: index -> true), as each goes in through the door. */
function watchAboard(party, seen, order) {
  for (const member of party.members) {
    if (member.aboard && !seen[member.index]) {
      seen[member.index] = true;
      order.push(member.order);
    }
  }
}

/** The order people got out in: as each steps up onto the dock off the float. */
function watchAshore(party, seen, order) {
  for (const member of party.members) {
    if (!seen[member.index] && member.visible && member.frame === party.dock) {
      seen[member.index] = true;
      order.push(member.order);
    }
  }
}

const DOCKS = CASES.map(({ name, site }) => ({ name, dock: dockOf(site) }));
/** Every dock with every aircraft type lying at it. */
const DOCK_CRAFTS = DOCKS.flatMap(({ name, dock }) => CRAFTS.map(craft => ({ name: `${name}, ${craft.id}`, dock, craft })));

test('the survey has every kind of dock and lighthouse stations', () => {
  for (const style of STYLES) assert.ok(CASES.some(c => c.site.dock === style), style);
  assert.ok(CASES.some(c => c.site.kind === 'lighthouse'), 'a lighthouse');
});

test('the lane up every dock\'s walk is on its boards and clear of its props, round the L\'s corners and down the ramp', () => {
  for (const { name, dock } of DOCKS) {
    const deck = dock.deck;
    assert.ok(deck.lane && deck.lane.length >= 2, `${name}: a lane`);
    assert.ok(onHead(deck, deck.lane[0]) === !deck.floats, `${name}: the lane meets the head (a floating head's: its ramp)`);
    for (let i = 1; i < deck.lane.length; i++) {
      const a = deck.lane[i - 1];
      const b = deck.lane[i];
      for (let share = 0; share <= 1.0001; share += 0.05) {
        const p = deckPoint(deck, a.x + (b.x - a.x) * share, a.z + (b.z - a.z) * share);
        const problem = problemAt(dock, p.x, p.z, deck.laneY, 0);
        assert.equal(problem, '', `${name}: lane leg ${i} at ${share.toFixed(2)}`);
      }
    }
    if (dock.site.dock === 'lpier') assert.ok(Math.abs(deck.lane[0].x + RULE.lOffsetM - LANE_OFF_M) < 1e-6, `${name}: onto the head at its end, the windsock's side kept clear`);
    if (deck.floats) {
      assert.ok(Math.abs(deck.ramp.topZ - deck.ramp.footZ - RULE.rampM - PONTOON.onHeadM) < 1e-6, `${name}: the ramp from the pier onto the head`);
      assert.equal(PONTOON.rampM, RULE.rampM);
      assert.equal(PONTOON.landingM, DOCK_LOOKS.pontoon.landingM);
      assert.equal(PONTOON.onHeadM, DOCK_LOOKS.ramp.landingM / 2);
      assert.equal(PONTOON.bobScale, CFG.home.bobScale);
      assert.deepEqual(shoreFrames(deck).map(f => f.id), ['ramp', 'pier']);
    }
  }
});

test('the ways down to every waiting place and back up keep to the boards and clear of what stands there', () => {
  for (const { name, dock } of DOCKS) {
    const deck = dock.deck;
    const frames = { dock: { x: 0, z: 0, y: () => deck.deckY } };
    for (const f of shoreFrames(deck)) frames[f.id] = { x: f.x, z: f.z, y: z => (f.y === null ? deck.deckY + (f.topY - deck.deckY) * z / f.runM : f.y) };
    const walkLeg = (frame, from, corners, at) => {
      let x = from.x;
      let z = from.z;
      for (let k = 0; k + 1 < corners.length; k += 2) {
        const tx = corners[k];
        const tz = corners[k + 1];
        const n = Math.max(1, Math.ceil(Math.hypot(tx - x, tz - z) / 0.1));
        for (let s = 0; s <= n; s++) {
          const lx = x + (tx - x) * s / n;
          const lz = z + (tz - z) * s / n;
          const w = deckPoint(deck, frame.x + lx, frame.z + lz);
          const problem = problemAt(dock, w.x, w.z, frame.y(lz), 0);
          assert.equal(problem, '', `${name}: ${at} at ${lx.toFixed(2)}, ${lz.toFixed(2)}`);
        }
        x = tx;
        z = tz;
      }
      return { x, z };
    };
    for (let i = 0; i < 8; i++) {
      const spot = waitSpot(deck, i);
      assert.equal(problemAt(dock, ...Object.values(deckPoint(deck, spot.x, spot.z)), deck.deckY, 0), '', `${name}: waiting place ${i}`);
      const down = wayDown(deck, spot);
      let at = { x: down.start.x, z: down.start.z };
      let frameId = down.start.frame;
      for (const leg of down.legs) {
        const frame = frames[leg.frame];
        if (leg.frame !== frameId) {
          // the next frame takes over where the last left off
          const w = deckPoint(deck, frames[frameId].x + at.x, frames[frameId].z + at.z);
          const back = pierLocal(deck, w.x, w.z, {});
          at = { x: back.x - frame.x, z: back.z - frame.z };
          frameId = leg.frame;
        }
        at = walkLeg(frame, at, leg.corners, `down to place ${i}`);
      }
      assert.ok(Math.hypot(at.x - spot.x, at.z - spot.z) < 1e-9, `${name}: down at place ${i}`);
    }
    // up from the edge of the head where a float lies, and from anywhere along it
    for (const x of [-4.2, -2, 0, 2, 3.4]) {
      const from = { x, z: -1.1 };
      let at = from;
      let frameId = 'dock';
      for (const leg of wayAshore(deck, from)) {
        const frame = frames[leg.frame];
        if (leg.frame !== frameId) {
          const w = deckPoint(deck, frames[frameId].x + at.x, frames[frameId].z + at.z);
          const back = pierLocal(deck, w.x, w.z, {});
          at = { x: back.x - frame.x, z: back.z - frame.z };
          frameId = leg.frame;
        }
        at = walkLeg(frame, at, leg.corners, `up from ${x}`);
      }
      // up the pier (a floating head's: up its ramp, and on along the pier where it is long enough to fade out on)
      assert.ok(deck.floats ? frameId === 'pier' || frameId === 'ramp' : frameId === 'dock', `${name}: up the pier`);
    }
  }
});

test('between the head and anywhere on the walk the way follows the lane (no corner cut over the water)', () => {
  for (const { name, dock } of DOCKS.filter(d => !d.dock.deck.floats)) {
    const deck = dock.deck;
    const far = deck.lane[deck.lane.length - 1];
    for (const [from, to] of [[{ x: 3, z: -1.1 }, { x: far.x + 0.3, z: far.z - 1 }], [{ x: far.x, z: far.z - 0.5 }, { x: -3.5, z: -1.1 }]]) {
      const corners = deckWalk(from, to, [from.x, from.z], deck);
      for (let k = 0; k + 3 < corners.length; k += 2) {
        for (let share = 0; share <= 1; share += 0.05) {
          const p = deckPoint(deck, corners[k] + (corners[k + 2] - corners[k]) * share, corners[k + 1] + (corners[k + 3] - corners[k + 1]) * share);
          assert.equal(problemAt(dock, p.x, p.z, deck.deckY, 0), '', `${name}: ${k / 2} at ${share.toFixed(2)}`);
        }
      }
    }
  }
});

/** Steps the passengers, each step checking everybody on the dock. */
/**
 * The passengers in single file on the float a step apart at least (feet, m); on the dock one may walk past another
 * who waits in the line a little closer.
 */
const FILE_GAP_M = 0.7;
const PAST_GAP_M = 0.6;

/** Lives the passengers until done(); each(): what else to watch at every step (their spacing, their order). */
function livePassengers(party, env, seconds, done, dock, wave, problems, each) {
  for (let t = 0; t < seconds && !done(); t += DT) {
    env.timeS += DT;
    stepPassengers(party, env, DT);
    watch(dock, party, wave, problems);
    if (each) each();
  }
}

for (const wave of [0, 0.3]) {
  test(`passengers come down every kind of dock, board and get out in single file and in their order, and walk off it${wave ? ' (a swell lifting the pontoon)' : ''}`, () => {
    for (const { name, dock, craft } of DOCK_CRAFTS) {
      const deck = dock.deck;
      const env = { waveAt: () => wave, timeS: 0, plane: alongside(deck, craft), wind: null };
      const party = createPassengers({ count: 6, rand: seededRand(4), scale: RESCUE.PEOPLE_SCALE, cfg: craft.cfg });
      arriveOnDeck(party, deck, env.waveAt);
      const problems = [];
      livePassengers(party, env, 60, () => party.members.every(m => m.ready), dock, wave, problems);
      assert.deepEqual(problems, [], `${name}: coming down`);
      assert.ok(party.members.every(m => m.ready), `${name}: all down`);
      askAboard(party);
      const boarded = [];
      const seenAboard = {};
      const spacing = { min: Infinity, float: Infinity };
      livePassengers(party, env, 150, () => isAboard(party), dock, wave, problems, () => {
        watchAboard(party, seenAboard, boarded);
        watchSpacing(party, PAST_GAP_M, spacing, problems, FILE_GAP_M);
      });
      assert.deepEqual(problems, [], `${name}: boarding`);
      assert.ok(isAboard(party), `${name}: all aboard`);
      // single file: nobody passes anybody on the way in
      assert.deepEqual(boarded, [...boarded].sort((a, b) => a - b), `${name}: aboard in their order`);

      const off = createPassengers({ count: 6, rand: seededRand(5), scale: RESCUE.PEOPLE_SCALE, cfg: craft.cfg });
      seatPassengers(off);
      stepPassengers(off, env, 0);
      putAshore(off, deck, env.waveAt);
      const landed = [];
      const seenAshore = {};
      // in single file until the last is on the dock (the walk off it is the walk down it backward)
      livePassengers(off, env, 150, () => allGone(off), dock, wave, problems, () => {
        watchAshore(off, seenAshore, landed);
        if (landed.length < off.members.length) watchSpacing(off, PAST_GAP_M, spacing, problems, FILE_GAP_M);
      });
      assert.deepEqual(problems, [], `${name}: getting out and walking off`);
      assert.ok(allGone(off), `${name}: all gone up the dock`);
      assert.deepEqual(landed, [0, 1, 2, 3, 4, 5], `${name}: out in their order`);
    }
  });
}

test('the pallet and the dock hands\' idle places on every kind of dock: on the head, clear of its things and of the walk onto it', () => {
  for (const { name, dock } of DOCKS) {
    const deck = dock.deck;
    const spot = palletSpot(deck);
    const size = palletSize(PIECES_MAX, ['bundle']);
    const corner = {};
    for (const [sx, sz] of [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, 1], [0, -1]]) {
      palletToDeck(spot, sx * size.widthM / 2, sz * size.depthM / 2, corner);
      const w = deckPoint(deck, corner.x, corner.z);
      assert.equal(problemAt(dock, w.x, w.z, deck.deckY, 0), '', `${name}: a pallet corner (${corner.x.toFixed(2)}, ${corner.z.toFixed(2)})`);
      // the way onto the head stays open: the lane's first metre is clear of the pallet by a person's width
      const onto = deck.floats ? { x: deck.ramp.x, z: deck.ramp.footZ } : deck.lane[0];
      assert.ok(Math.hypot(corner.x - onto.x, corner.z - onto.z) > 0.9, `${name}: the pallet leaves the way onto the head open`);
    }
    for (const index of [0, 1, 2, 3]) {
      const rest = restSpot(deck, index);
      const w = deckPoint(deck, rest.x, rest.z);
      assert.equal(problemAt(dock, w.x, w.z, deck.deckY, 0), '', `${name}: hand ${index} idles on the boards`);
    }
  }
});

/** Dock hands in their chain hand a piece across about a pass apart, and walk round each other (feet, m). */
const HANDS_GAP_M = 0.55;

for (const mode of [MODE.LOAD, MODE.UNLOAD]) {
  test(`dock hands ${mode} on every kind of dock: on the boards, clear of its things, of the pallet and of each other`, () => {
    for (const { name, dock, craft } of DOCK_CRAFTS) {
      const deck = dock.deck;
      const crew = createCrew({ count: 8, kinds: ['crate', 'sack'], mode, deck, rand: seededRand(7), waveAt: () => 0, cfg: craft.cfg });
      const env = { waveAt: () => 0, timeS: 0, plane: alongside(deck, craft), wind: null };
      const spot = palletSpot(deck);
      const size = palletSize(8, ['crate', 'sack']);
      const local = {};
      const problems = [];
      const spacing = { min: Infinity, float: Infinity };
      startCrew(crew);
      for (let t = 0; t < 300 && !crew.done; t += DT) {
        env.timeS += DT;
        stepCrew(crew, env, DT);
        watch(dock, crew.party, 0, problems);
        watchSpacing(crew.party, HANDS_GAP_M, spacing, problems);
        for (const member of crew.party.members) {
          if (member.frame !== crew.party.dock) continue;
          // into the pallet: the middle of a person within its rectangle (a hand stands at its front to lift)
          pierLocal(deck, member.x, member.z, local);
          const dx = local.x - spot.x;
          const dz = local.z - spot.z;
          const px = dx * Math.cos(spot.yaw) - dz * Math.sin(spot.yaw);
          const pz = dx * Math.sin(spot.yaw) + dz * Math.cos(spot.yaw);
          if (Math.abs(px) < size.widthM / 2 && Math.abs(pz) < size.depthM / 2 && problems.length < 5) problems.push(`${member.index}: in the pallet`);
        }
      }
      assert.deepEqual(problems, [], name);
      assert.equal(crew.done, true, `${name}: done`);
      assert.equal(piecesToGo(crew), 0);
      assert.ok(crew.pieces.every(p => p.state === (mode === MODE.LOAD ? PIECE.ABOARD : PIECE.STACK)));
      for (let t = 0; t < 15 && !crewClear(crew); t += DT) {
        stepCrew(crew, env, DT);
        watchSpacing(crew.party, HANDS_GAP_M, spacing, problems);
      }
      assert.ok(crewClear(crew), `${name}: back on the dock`);
      assert.deepEqual(problems, [], `${name}: going back to their places`);
    }
  });
}

/* ---------- other aircraft at the cabins (js/features/traffic: they taxi from the approach point to the berth) ---------- */

test('an aircraft of the air traffic taxis in to the berth of every kind of dock and lies there clear of it', () => {
  for (const { name, dock, craft } of DOCK_CRAFTS) {
    // on the water: its floats' outer sides off its middle line, its length, and its wing above the water and across
    const frame = AIRFRAMES[craft.id];
    const FLOAT_OUTER_M = frame.floatOuterM;
    const HALF_LENGTH_M = Math.max(6.5, frame.floatSlices.toZ + 1);
    const WING_Y_M = 2.2 + frame.wing.rootY - 0.07;
    const HALF_SPAN_M = frame.wing.toX + 0.4;
    const site = dock.site;
    const berth = toModel(site, { x: site.berthX, z: site.berthZ, y: 0 });
    const approach = toModel(site, { x: site.approachX, z: site.approachZ, y: 0 });
    const parts = dock.core.layout.skirt.concat(dock.core.layout.float ? dock.core.layout.float.skirt : []);
    for (let share = 0; share <= 1; share += 0.02) {
      const x = approach.x + (berth.x - approach.x) * share;
      const z = approach.z + (berth.z - approach.z) * share;
      for (const p of parts) assert.ok(gapToBox(footprint(p), x, z) > FLOAT_OUTER_M + 0.3, `${name}: taxiing in, clear of the dock at ${share.toFixed(2)}`);
    }
    // moored along the head: its floats clear of the deck, and nothing of the dock as high as its wing within its span
    const heading = site.berthHeadingDeg * Math.PI / 180;
    const along = toModel(site, { x: site.berthX + Math.sin(heading), z: site.berthZ - Math.cos(heading), y: 0 });
    const ux = along.x - berth.x;
    const uz = along.z - berth.z;
    for (const p of dock.core.layout.timber.concat(dock.core.layout.float ? dock.core.layout.float.timber : [])) {
      const b = footprint(p);
      const cx = (b.x0 + b.x1) / 2 - berth.x;
      const cz = (b.z0 + b.z1) / 2 - berth.z;
      const lengthwise = Math.abs(cx * ux + cz * uz);
      const across = Math.abs(cx * uz - cz * ux);
      if (lengthwise < HALF_LENGTH_M && across < FLOAT_OUTER_M + 0.3) assert.ok(p.y1 < -0.2, `${name}: a part under the floats at the berth`);
      assert.ok(p.y1 < WING_Y_M - 0.5 || across > HALF_SPAN_M, `${name}: a part ${p.y1.toFixed(2)} m up under the wing`);
    }
  }
});
