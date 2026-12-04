import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, TICK, RADIUS } from '../../js/model/game.js';
import { checkFit, sitePosition, enzymeSpeed } from '../../js/model/fit.js';
import { createRng } from '../../js/model/rng.js';
import { LEVELS } from '../../js/model/levels.js';
import { MOLECULES, ENZYMES } from '../../js/model/catalog.js';

const quiet = () => { const g = createGame({ seed: 3 }); return g; };

function run(game, seconds) {
  for (let t = 0; t < seconds; t += TICK) game.tick(TICK);
}

/** Puts a fresh molecule next to an enzyme's site and drops it there by hand. */
function dropInto(game, enz, kind) {
  const site = sitePosition(enz);
  const m = game.spawn(kind, { x: site.x + 4, y: site.y, z: 0 });
  assert.ok(game.hold(m.id), 'molecule can be picked up');
  game.moveHeld(site.x + 1.2, site.y);      // inside capture, outside snap
  return { m, result: game.release() };
}

test('rng: same seed, same sequence; weighted picks stay in the set', () => {
  const a = createRng(42), b = createRng(42);
  for (let i = 0; i < 20; i++) assert.equal(a(), b());
  const r = createRng(1);
  for (let i = 0; i < 200; i++) assert.ok(['x', 'y'].includes(r.weighted([['x', 1], ['y', 3]])));
});

test('catalog: every level names known enzymes and molecules, and every goal has its enzyme', () => {
  for (const level of LEVELS) {
    for (const e of level.enzymes) assert.ok(ENZYMES[e.kind], `${level.id}: ${e.kind}`);
    for (const k of [...level.spawn.script, ...level.spawn.mix.map(p => p[0])]) assert.ok(MOLECULES[k], `${level.id}: ${k}`);
    for (const k of Object.keys(level.goal)) assert.ok(level.enzymes.some(e => e.kind === k), `${level.id}: goal ${k}`);
  }
  for (const def of Object.values(ENZYMES)) for (const p of def.products) assert.equal(MOLECULES[p].role, 'product');
});

test('fit: shape first, then charge, then cofactor', () => {
  const hk = { kind: 'hexokinase', phase: 'open', needsCofactor: false, cofactorLoaded: false };
  assert.deepEqual(checkFit(hk, 'glucose'), { ok: true, as: 'substrate' });
  assert.equal(checkFit(hk, 'ribose').reason, 'shape');
  const pdh = { kind: 'pdh', phase: 'open' };
  assert.equal(checkFit(pdh, 'pyruvate').ok, true);
  assert.equal(checkFit(pdh, 'lactate').reason, 'charge');
  assert.equal(checkFit({ ...hk, needsCofactor: true }, 'glucose').reason, 'needs-cofactor');
  assert.deepEqual(checkFit({ ...hk, needsCofactor: true }, 'atp'), { ok: true, as: 'cofactor' });
  assert.equal(checkFit({ ...hk, needsCofactor: true, cofactorLoaded: true }, 'atp').reason, 'cofactor-full');
  assert.equal(checkFit({ ...hk, phase: 'closing' }, 'glucose').reason, 'busy');
  assert.equal(checkFit(hk, 'atp').reason, 'shape', 'an enzyme that needs no ATP refuses it');
});

test('fit: enzymes are fastest at their optimum and slow down in a fever', () => {
  assert.ok(Math.abs(enzymeSpeed('hexokinase', { temp: 37, pH: 7.4 }) - 1) < 1e-9);
  const fever = enzymeSpeed('hexokinase', { temp: 41, pH: 7.4 });
  const cold = enzymeSpeed('hexokinase', { temp: 33, pH: 7.4 });
  assert.ok(fever < 0.8 && fever > 0.5, `fever speed ${fever}`);
  assert.ok(cold > fever, 'heat hurts more than the same amount of cold');
});

test('a matching substrate binds, the enzyme closes around it, and it turns into products', () => {
  const game = quiet();
  game.start(0);
  const enz = game.state.enzymes[0];
  const events = [];
  for (const name of ['dock', 'convert', 'phase']) game.on(name, p => events.push(name + (p.phase ? ':' + p.phase : '')));
  const { m, result } = dropInto(game, enz, 'glucose');
  assert.deepEqual(result, { docked: true, as: 'substrate' });
  assert.equal(enz.phase, 'binding');
  run(game, 0.6);
  assert.equal(enz.phase, 'closing');
  assert.ok(enz.closed > 0.15);
  const score0 = game.state.score, stab0 = game.state.stability;
  run(game, 2);
  assert.equal(game.byId(m.id), null, 'the substrate is used up');
  assert.ok(game.state.molecules.some(x => x.kind === 'g6p'), 'a product appeared');
  assert.equal(game.state.made.hexokinase, 1);
  assert.equal(game.state.score, score0 + 100);
  assert.ok(game.state.stability > stab0, 'stability went up');
  run(game, 1);
  assert.equal(enz.phase, 'open');
  assert.equal(enz.closed, 0);
  assert.deepEqual(events.slice(0, 2), ['dock', 'phase:closing']);
  assert.ok(events.includes('convert'));
});

test('a wrong shape bounces off, says why, and breaks the streak', () => {
  const game = quiet();
  game.start(0);
  game.state.streak = 3;
  const enz = game.state.enzymes[0];
  const { m, result } = dropInto(game, enz, 'ribose');
  assert.equal(result.reason, 'shape');
  assert.equal(m.state, 'bounce');
  assert.match(game.state.message.text, /Shape mismatch/);
  assert.equal(game.state.streak, 0);
  assert.equal(enz.phase, 'open');
  run(game, 0.5);
  const site = sitePosition(enz);
  assert.ok(Math.hypot(m.pos.x - site.x, m.pos.y - site.y) > RADIUS.capture, 'it was pushed out of reach');
});

test('dragging a matching molecule onto the pocket snaps it in without letting go', () => {
  const game = quiet();
  game.start(0);
  const enz = game.state.enzymes[0];
  const site = sitePosition(enz);
  const m = game.spawn('glucose', { x: site.x - 3, y: site.y, z: 0 });
  game.hold(m.id);
  const p = game.preview(m.id);
  assert.equal(p.fit.ok, true);
  game.moveHeld(site.x + 0.3, site.y);
  assert.equal(game.state.heldId, 0);
  assert.equal(m.state, 'docking');
});

test('cofactor: ATP first, then the sugar; the ATP is spent', () => {
  const game = quiet();
  game.start(3);
  const hk = game.state.enzymes.find(e => e.kind === 'hexokinase');
  assert.equal(dropInto(game, hk, 'glucose').result.reason, 'needs-cofactor');
  run(game, 0.8);
  assert.equal(dropInto(game, hk, 'atp').result.as, 'cofactor');
  assert.equal(hk.cofactorLoaded, true);
  run(game, 0.5);
  assert.equal(dropInto(game, hk, 'glucose').result.as, 'substrate');
  run(game, 3);
  assert.equal(hk.cofactorLoaded, false);
  assert.equal(game.state.molecules.filter(m => m.kind === 'atp' && m.enzymeId === hk.id).length, 0);
  assert.equal(game.state.made.hexokinase, 1);
});

test('stability decays, toxic molecules drain it faster, and zero loses the game', () => {
  const a = quiet(), b = quiet();
  a.start(1); b.start(1);
  a.state.level = b.state.level = { ...a.state.level, spawn: { ...a.state.level.spawn, maxFree: 0 } };
  b.spawn('peroxide', { x: 0, y: 3, z: 0 });
  b.spawn('peroxide', { x: 2, y: 3, z: 0 });
  run(a, 5); run(b, 5);
  assert.ok(a.state.stability < 70);
  assert.ok(b.state.stability < a.state.stability - 5);
  let lost = false;
  b.on('lost', () => { lost = true; });
  run(b, 120);
  assert.equal(b.state.status, 'lost');
  assert.ok(lost);
});

test('meeting the goal clears the wave; the last wave wins the game', () => {
  const game = quiet();
  game.start(0);
  const enz = game.state.enzymes[0];
  for (let i = 0; i < LEVELS[0].goal.hexokinase; i++) {
    dropInto(game, enz, 'glucose');
    run(game, 2.5);
  }
  assert.equal(game.state.status, 'cleared');
  game.nextWave();
  assert.equal(game.state.wave, 1);
  assert.equal(game.state.status, 'playing');
  assert.equal(game.state.enzymes.length, 2);
  game.start(LEVELS.length - 1);
  game.state.level = { ...game.state.level, goal: { catalase: 1 } };
  game.state.made = { catalase: 0 };
  dropInto(game, game.state.enzymes.find(e => e.kind === 'catalase'), 'peroxide');
  run(game, 3);
  assert.equal(game.state.status, 'won');
});

test('the same seed plays out the same way', () => {
  const trace = () => {
    const g = createGame({ seed: 9 });
    g.start(2);
    run(g, 20);
    return g.state.molecules.map(m => `${m.kind}@${m.pos.x.toFixed(3)},${m.pos.y.toFixed(3)}`).join('|');
  };
  assert.equal(trace(), trace());
});

test('unused substrates eventually drift out and are removed', () => {
  const game = quiet();
  game.start(0);
  game.state.level = { ...game.state.level, spawn: { ...game.state.level.spawn, maxFree: 0, life: 2 } };
  const m = game.spawn('glucose', { x: 5, y: 2, z: 0 });
  m.life = 2;
  let expired = 0;
  game.on('expire', () => { expired += 1; });
  run(game, 20);
  assert.equal(game.byId(m.id), null);
  assert.equal(expired, 1);
});
