// The game itself: a deterministic simulation with no three.js and no DOM, so it runs in Node tests.
//
// The view reads `game.state` every frame and listens to events; the input layer calls hold /
// moveHeld / release. Time only moves through step(dt), in fixed 1/60 s ticks.
import { createRng } from './rng.js';
import { molecule, enzyme } from './catalog.js';
import { checkFit, sitePosition, enzymeSpeed } from './fit.js';
import { LEVELS, LAYOUTS, placeEnzyme } from './levels.js';
import { rejectText, convertText, cofactorText, expireText, slowText, TEXT } from './copy.js';

export const TICK = 1 / 60;
const MAX_TICKS_PER_STEP = 12;

/** Seconds per enzyme phase (catalysis comes from the catalog and the environment). */
export const PHASE_TIME = Object.freeze({ binding: 0.3, closing: 0.5, releasing: 0.55 });
/** Release a molecule within CAPTURE of a site and it tries to bind; drag within SNAP of a matching site and it snaps in. */
export const RADIUS = Object.freeze({ capture: 1.7, snap: 0.75, preview: 3.4, enzymeBody: 1.9, molecule: 0.55 });
const MAX_SPEED = 2.2;
const BOUNCE_SPEED = 5.5;
const HOLD_LIFT = 0.9;
const EXPORT_TIME = 2.4;
const STREAK_STEP = 0.5;
const STREAK_CAP = 6;
const STABILITY_MAX = 100;

export function createGame({ levels = LEVELS, seed = 1, layout = 'landscape' } = {}) {
  const listeners = new Map();
  let rng = createRng(seed);
  let nextId = 1;
  let acc = 0;
  const tmpSite = { x: 0, y: 0, z: 0 };

  const state = {
    status: 'intro', wave: 0, level: levels[0], time: 0, waveTime: 0,
    stability: levels[0].startStability, score: 0, streak: 0, bestStreak: 0,
    made: {}, enzymes: [], molecules: [], heldId: 0,
    message: { text: TEXT.intro, tone: 'info', id: 0 },
    nextSpawn: 0, spawnIndex: 0, toxicWarned: false, speed: 1,
    layout, bounds: LAYOUTS[layout],
  };
  const B = () => state.bounds;

  /* ---------- events ---------- */

  function on(name, fn) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
    return () => off(name, fn);
  }
  function off(name, fn) { listeners.get(name)?.delete(fn); }
  function emit(name, payload) {
    const set = listeners.get(name);
    if (!set) return;
    for (const fn of set) {
      try { fn(payload); } catch (err) { console.error(`[catalyst] listener for "${name}" failed`, err); }
    }
  }

  function say(text, tone = 'info') {
    state.message = { text, tone, id: state.message.id + 1 };
    emit('message', state.message);
  }

  /* ---------- waves ---------- */

  function start(wave = 0) {
    const level = levels[wave];
    if (!level) throw new Error(`no wave ${wave}`);
    rng = createRng(seed + wave * 7919);
    acc = 0;
    Object.assign(state, {
      status: 'playing', wave, level, waveTime: 0, heldId: 0,
      stability: wave === 0 ? level.startStability : Math.max(state.stability, level.startStability),
      made: {}, molecules: [], nextSpawn: 0.4, spawnIndex: 0, toxicWarned: false,
    });
    if (wave === 0) { state.score = 0; state.streak = 0; state.bestStreak = 0; }
    state.enzymes = level.enzymes.map(e => ({
      id: nextId++, kind: e.kind, at: e.at,
      home: placeEnzyme(e.at, state.layout), pos: placeEnzyme(e.at, state.layout),
      phase: 'open', phaseT: 0, boundId: 0, closed: 0,
      needsCofactor: !!e.needsCofactor, cofactorLoaded: false, cofactorId: 0,
      speed: enzymeSpeed(e.kind, level.env), reactions: 0,
    }));
    for (const kind of Object.keys(level.goal)) state.made[kind] = 0;
    state.speed = Math.min(...state.enzymes.map(e => e.speed));
    emit('wave-start', { wave, level });
    say(state.speed < 0.9 ? `${level.brief} ${slowText(state.speed)}` : level.brief, 'info');
  }

  function restart() { start(0); }

  /** Switches between the wide and tall play areas; enzymes move to their new homes at once. */
  function setLayout(next) {
    if (!LAYOUTS[next] || next === state.layout) return;
    state.layout = next;
    state.bounds = LAYOUTS[next];
    for (const enz of state.enzymes) enz.home = placeEnzyme(enz.at, next);
    emit('layout', { layout: next, bounds: state.bounds });
  }
  function nextWave() {
    if (state.wave + 1 < levels.length) start(state.wave + 1);
  }
  function pause(paused = true) {
    if (paused && state.status === 'playing') state.status = 'paused';
    else if (!paused && state.status === 'paused') state.status = 'playing';
  }

  /* ---------- molecules ---------- */

  function spawn(kind, at, vel) {
    const def = molecule(kind);
    const m = {
      id: nextId++, kind, role: def.role,
      pos: { ...at }, vel: { ...vel }, age: 0,
      life: def.toxic || def.role === 'product' ? Infinity : state.level.spawn.life,
      state: def.role === 'product' ? 'export' : 'free',
      enzymeId: 0, from: null, phase: rng() * Math.PI * 2, fade: 1,
    };
    state.molecules.push(m);
    emit('spawn', m);
    return m;
  }

  function spawnIncoming(kind) {
    // enter from a random edge, aimed roughly at the middle
    const side = rng.int(0, 3);
    const b = B();
    const x = side === 0 ? -b.x - 1.2 : side === 1 ? b.x + 1.2 : rng.range(-b.x * 0.8, b.x * 0.8);
    const y = side === 2 ? b.y + 1.2 : side === 3 ? -b.y - 1.2 : rng.range(-b.y * 0.7, b.y * 0.7);
    const z = rng.range(-0.6, 0.9);
    const tx = rng.range(-b.x, b.x) * 0.4, ty = rng.range(-b.y, b.y) * 0.4;
    const d = Math.hypot(tx - x, ty - y) || 1;
    const speed = rng.range(1.2, 1.7);
    return spawn(kind, { x, y, z }, { x: (tx - x) / d * speed, y: (ty - y) / d * speed, z: 0 });
  }

  function remove(m) {
    const i = state.molecules.indexOf(m);
    if (i >= 0) state.molecules.splice(i, 1);
    if (state.heldId === m.id) state.heldId = 0;
    emit('remove', m);
  }

  function byId(id) { return state.molecules.find(m => m.id === id) || null; }
  function enzymeById(id) { return state.enzymes.find(e => e.id === id) || null; }
  function freeCount() { return state.molecules.filter(m => m.role !== 'product' && (m.state === 'free' || m.state === 'held' || m.state === 'bounce')).length; }

  /* ---------- input ---------- */

  function isPickable(m) {
    return m && m.role !== 'product' && (m.state === 'free' || m.state === 'bounce' || m.state === 'leaving');
  }

  function hold(id) {
    if (state.status !== 'playing') return false;
    const m = byId(id);
    if (!isPickable(m)) return false;
    if (state.heldId) release();
    m.state = 'held';
    m.vel.x = m.vel.y = m.vel.z = 0;
    m.pos.z = HOLD_LIFT;
    state.heldId = id;
    emit('hold', m);
    return true;
  }

  function moveHeld(x, y) {
    const m = byId(state.heldId);
    if (!m) return;
    const b = B();
    const nx = clamp(x, -b.x - 0.5, b.x + 0.5), ny = clamp(y, -b.y - 0.5, b.y + 0.5);
    // remember the hand's speed, so a release keeps a little momentum
    m.vel.x = (nx - m.pos.x) * 6; m.vel.y = (ny - m.pos.y) * 6;
    m.pos.x = nx; m.pos.y = ny; m.pos.z = HOLD_LIFT;
    const near = nearestSite(m.pos, RADIUS.snap);
    if (near && checkFit(near.enzyme, m.kind).ok) dock(m, near.enzyme);
  }

  function release() {
    const m = byId(state.heldId);
    state.heldId = 0;
    if (!m) return null;
    const near = nearestSite(m.pos, RADIUS.capture);
    if (!near) {
      m.state = 'free';
      limitSpeed(m.vel, 1.2);
      emit('drop', m);
      return { docked: false };
    }
    const fit = checkFit(near.enzyme, m.kind);
    if (fit.ok) { dock(m, near.enzyme); return { docked: true, as: fit.as }; }
    reject(m, near.enzyme, fit.reason);
    return { docked: false, reason: fit.reason };
  }

  /** What would happen if molecule `id` were released now: nearest site in reach and whether it fits. */
  function preview(id) {
    const m = byId(id);
    if (!m) return null;
    const near = nearestSite(m.pos, RADIUS.preview);
    if (!near) return null;
    return { enzymeId: near.enzyme.id, dist: near.dist, inReach: near.dist <= RADIUS.capture, fit: checkFit(near.enzyme, m.kind) };
  }

  function nearestSite(pos, maxDist) {
    let best = null;
    for (const enz of state.enzymes) {
      sitePosition(enz, tmpSite);
      const dist = Math.hypot(pos.x - tmpSite.x, pos.y - tmpSite.y);
      if (dist <= maxDist && (!best || dist < best.dist)) best = { enzyme: enz, dist };
    }
    return best;
  }

  /* ---------- binding and catalysis ---------- */

  function dock(m, enz) {
    if (state.heldId === m.id) state.heldId = 0;
    const fit = checkFit(enz, m.kind);
    m.state = fit.as === 'cofactor' ? 'cofactor' : 'docking';
    m.enzymeId = enz.id;
    m.from = { ...m.pos };
    m.age = 0;
    m.vel.x = m.vel.y = m.vel.z = 0;
    if (fit.as === 'cofactor') {
      enz.cofactorLoaded = true;
      enz.cofactorId = m.id;
      say(cofactorText(enz.kind), 'good');
      emit('cofactor', { enzyme: enz, molecule: m });
      return;
    }
    enz.phase = 'binding';
    enz.phaseT = 0;
    enz.boundId = m.id;
    emit('dock', { enzyme: enz, molecule: m });
  }

  function reject(m, enz, reason) {
    sitePosition(enz, tmpSite);
    let dx = m.pos.x - tmpSite.x, dy = m.pos.y - tmpSite.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-3) { dx = 0; dy = 1; } else { dx /= d; dy /= d; }
    m.state = 'bounce';
    m.age = 0;
    m.vel.x = dx * BOUNCE_SPEED; m.vel.y = dy * BOUNCE_SPEED + 0.6; m.vel.z = -0.6;
    if (reason !== 'busy' && reason !== 'cofactor-full') breakStreak();
    say(rejectText(reason, m.kind, enz), 'warn');
    emit('reject', { enzyme: enz, molecule: m, reason });
  }

  function breakStreak() {
    if (state.streak > 0) emit('streak-lost', { streak: state.streak });
    state.streak = 0;
  }

  function catalysisTime(enz) {
    return enzyme(enz.kind).catalysis / Math.max(enz.speed, 0.2);
  }

  function stepEnzyme(enz, dt) {
    const t = state.time;
    // thermal motion: a slow, small drift around home
    const k = enz.id * 1.7;
    enz.pos.x = enz.home.x + Math.sin(t * 0.37 + k) * 0.07;
    enz.pos.y = enz.home.y + Math.sin(t * 0.53 + k * 2.1) * 0.09;
    enz.pos.z = enz.home.z + Math.sin(t * 0.29 + k * 0.6) * 0.05;
    if (enz.phase === 'open') { enz.closed = approach(enz.closed, 0, dt * 3); return; }
    enz.phaseT += dt;
    const m = byId(enz.boundId);
    if (enz.phase === 'binding') {
      enz.closed = 0.15 * Math.min(1, enz.phaseT / PHASE_TIME.binding);
      if (enz.phaseT >= PHASE_TIME.binding) setPhase(enz, 'closing');
    } else if (enz.phase === 'closing') {
      enz.closed = 0.15 + 0.85 * easeInOut(Math.min(1, enz.phaseT / PHASE_TIME.closing));
      if (enz.phaseT >= PHASE_TIME.closing) setPhase(enz, 'catalyzing');
    } else if (enz.phase === 'catalyzing') {
      enz.closed = 1;
      if (enz.phaseT >= catalysisTime(enz)) convert(enz, m);
    } else if (enz.phase === 'releasing') {
      enz.closed = 1 - easeInOut(Math.min(1, enz.phaseT / PHASE_TIME.releasing));
      if (enz.phaseT >= PHASE_TIME.releasing) { setPhase(enz, 'open'); enz.closed = 0; }
    }
  }

  function setPhase(enz, phase) {
    enz.phase = phase;
    enz.phaseT = 0;
    emit('phase', { enzyme: enz, phase });
  }

  function convert(enz, m) {
    const def = enzyme(enz.kind);
    sitePosition(enz, tmpSite);
    if (m) remove(m);
    enz.boundId = 0;
    if (enz.needsCofactor) {
      const atp = byId(enz.cofactorId);
      if (atp) remove(atp);
      enz.cofactorLoaded = false;
      enz.cofactorId = 0;
    }
    const products = def.products.map((kind, i) => {
      const a = (i - (def.products.length - 1) / 2) * 0.9 + (rng() - 0.5) * 0.3;
      const dir = { x: Math.sin(a) * 0.8, y: Math.cos(a) * 1.0 + 0.4, z: 0.9 };
      return spawn(kind, { x: tmpSite.x, y: tmpSite.y, z: tmpSite.z + 0.2 }, { x: dir.x * 2.2, y: dir.y * 2.2, z: dir.z });
    });
    state.streak += 1;
    state.bestStreak = Math.max(state.bestStreak, state.streak);
    const mult = 1 + STREAK_STEP * Math.min(state.streak - 1, STREAK_CAP);
    const points = Math.round(def.points * mult);
    state.score += points;
    state.stability = Math.min(STABILITY_MAX, state.stability + def.gain);
    enz.reactions += 1;
    if (enz.kind in state.made) state.made[enz.kind] += 1;
    setPhase(enz, 'releasing');
    say(convertText(enz.kind), 'good');
    emit('convert', { enzyme: enz, products, points, streak: state.streak, multiplier: mult });
    if (goalMet()) clearWave();
  }

  function goalMet() {
    const goal = state.level.goal;
    return Object.keys(goal).every(kind => (state.made[kind] || 0) >= goal[kind]);
  }

  function clearWave() {
    const last = state.wave + 1 >= levels.length;
    state.status = last ? 'won' : 'cleared';
    if (state.heldId) release();
    say(last ? TEXT.won : TEXT.cleared, 'good');
    emit(last ? 'won' : 'wave-clear', { wave: state.wave, score: state.score });
  }

  /* ---------- motion ---------- */

  function stepMolecule(m, dt) {
    m.age += dt;
    const p = m.pos, v = m.vel;
    if (m.state === 'held') return;
    if (m.state === 'docking' || m.state === 'cofactor') {
      const enz = enzymeById(m.enzymeId);
      if (!enz) { m.state = 'free'; return; }
      sitePosition(enz, tmpSite);
      // the cofactor sits a little to the side, the substrate in the middle of the cleft
      const target = m.state === 'cofactor' ? { x: tmpSite.x + 0.55, y: tmpSite.y - 0.45, z: tmpSite.z - 0.15 } : tmpSite;
      const u = easeInOut(Math.min(1, m.age / PHASE_TIME.binding));
      p.x = lerp(m.from.x, target.x, u); p.y = lerp(m.from.y, target.y, u); p.z = lerp(m.from.z, target.z, u);
      return;
    }
    if (m.state === 'export') {
      m.fade = Math.max(0, 1 - m.age / EXPORT_TIME);
      v.x *= 1 - dt * 0.9; v.y *= 1 - dt * 0.9;
      v.y += dt * 0.6; v.z -= dt * 0.8;
      integrate(p, v, dt);
      if (m.age >= EXPORT_TIME) remove(m);
      return;
    }
    // free, bounce, leaving: gentle wandering, kept apart from each other and out of the enzymes
    if (m.state === 'bounce' && m.age > 0.6) m.state = 'free';
    if (m.state === 'free' && m.age > m.life) { m.state = 'leaving'; m.age = 0; }
    const wander = m.state === 'bounce' ? 0 : 0.9;
    v.x += Math.sin(state.time * 0.71 + m.phase) * wander * dt;
    v.y += Math.cos(state.time * 0.83 + m.phase * 1.3) * wander * dt;
    v.z += (Math.sin(state.time * 0.5 + m.phase * 0.7) * 0.4 - p.z * 0.8) * dt;
    if (m.state === 'leaving') {
      const out = p.x >= 0 ? 1 : -1;
      v.x += out * 2.5 * dt;
    } else {
      // soft walls bring strays (and newcomers) back into the play area
      const b = B();
      if (p.x > b.x) v.x -= (p.x - b.x) * 3 * dt;
      if (p.x < -b.x) v.x -= (p.x + b.x) * 3 * dt;
      if (p.y > b.y) v.y -= (p.y - b.y) * 3 * dt;
      if (p.y < -b.y) v.y -= (p.y + b.y) * 3 * dt;
    }
    for (const enz of state.enzymes) {
      const dx = p.x - enz.pos.x, dy = p.y - enz.pos.y;
      const d = Math.hypot(dx, dy);
      if (d < RADIUS.enzymeBody && d > 1e-4) {
        const push = (RADIUS.enzymeBody - d) * 6 * dt;
        v.x += dx / d * push; v.y += dy / d * push;
      }
    }
    for (const o of state.molecules) {
      if (o === m || o.state === 'export' || o.state === 'docking' || o.state === 'cofactor') continue;
      const dx = p.x - o.pos.x, dy = p.y - o.pos.y;
      const d = Math.hypot(dx, dy);
      const min = RADIUS.molecule * 2;
      if (d < min && d > 1e-4) {
        const push = (min - d) * 4 * dt;
        v.x += dx / d * push; v.y += dy / d * push;
      }
    }
    const drag = m.state === 'bounce' ? 2.2 : 0.35;
    v.x *= 1 - drag * dt; v.y *= 1 - drag * dt; v.z *= 1 - 1.5 * dt;
    if (m.state !== 'bounce') limitSpeed(v, m.state === 'leaving' ? MAX_SPEED * 1.5 : MAX_SPEED);
    integrate(p, v, dt);
    if (m.state === 'leaving' && Math.abs(p.x) > B().x + 2.5) {
      if (m.role === 'substrate') { breakStreak(); say(expireText(m.kind), 'warn'); }
      emit('expire', m);
      remove(m);
    }
  }

  /* ---------- the tick ---------- */

  function tick(dt) {
    state.time += dt;
    if (state.status === 'paused') return;
    for (const enz of state.enzymes) stepEnzyme(enz, dt);
    for (const m of [...state.molecules]) stepMolecule(m, dt);
    if (state.status !== 'playing') return;
    state.waveTime += dt;

    const level = state.level;
    state.nextSpawn -= dt;
    if (state.nextSpawn <= 0) {
      if (freeCount() < level.spawn.maxFree) {
        const script = level.spawn.script;
        const kind = state.spawnIndex < script.length ? script[state.spawnIndex] : rng.weighted(level.spawn.mix);
        state.spawnIndex += 1;
        spawnIncoming(kind);
      }
      state.nextSpawn = level.spawn.every;
    }

    let toxic = 0;
    for (const m of state.molecules) if (molecule(m.kind).toxic && m.state !== 'docking') toxic += 1;
    const drain = level.decay + toxic * level.toxicDrain;
    state.stability = Math.max(0, state.stability - drain * dt);
    if (toxic >= 2 && !state.toxicWarned) { state.toxicWarned = true; say(TEXT.toxic, 'bad'); }
    if (toxic === 0) state.toxicWarned = false;
    if (state.stability <= 0) {
      state.status = 'lost';
      if (state.heldId) release();
      say(TEXT.lost, 'bad');
      emit('lost', { wave: state.wave, score: state.score });
    }
  }

  /** Advances the game by dt seconds of real time, in fixed ticks. */
  function step(dt) {
    acc += Math.min(dt, TICK * MAX_TICKS_PER_STEP);
    while (acc >= TICK) { tick(TICK); acc -= TICK; }
  }

  return {
    state, on, off, start, restart, nextWave, pause, step, tick, setLayout,
    hold, moveHeld, release, preview, isPickable, byId, enzymeById,
    sitePosition: enz => sitePosition(enz), goalMet,
    /** Test and debug helper: put a molecule anywhere. */
    spawn: (kind, at = { x: 0, y: 0, z: 0 }, vel = { x: 0, y: 0, z: 0 }) => spawn(kind, at, vel),
  };
}

/* ---------- small maths ---------- */

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function lerp(a, b, u) { return a + (b - a) * u; }
function approach(v, target, step) { return v < target ? Math.min(target, v + step) : Math.max(target, v - step); }
function easeInOut(u) { return u * u * (3 - 2 * u); }
function integrate(p, v, dt) { p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt; }
function limitSpeed(v, max) {
  const s = Math.hypot(v.x, v.y);
  if (s > max) { v.x *= max / s; v.y *= max / s; }
}
