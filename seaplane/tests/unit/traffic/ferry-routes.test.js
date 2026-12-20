// The routes Coast Air can fly as the game knows them (ferry-routes-model.js), the ferries' jobs for the planner's
// worker (ferry-jobs-model.js), and the page's side of that worker (ferry-client.js) with a stand-in worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KM_DECIMALS, readRouteTable, restoreRoutes, routeKey, routeKm, serializeRoutes, tableRoute,
} from '../../../js/features/traffic/ferry-routes-model.js';
import { JOB_ORDER, addJob, createJobQueue, finishJob, runJob, takeJob } from '../../../js/features/traffic/ferry-jobs-model.js';
import { createFerryClient } from '../../../js/features/traffic/ferry-client.js';

const TABLE = {
  v: 1, version: 'abc123', radiusM: 25000, minM: 1000, maxM: 25000,
  docks: ['home', '1,-1', '4,9'],
  routes: { home: '1:2.31 2:11.5', '1,-1': '0:2.4', '4,9': '' },
};

/* ---------- the table ---------- */

test('a route\'s km is rounded to the table\'s decimals; keys name the way flown', () => {
  assert.equal(KM_DECIMALS, 2);
  assert.equal(routeKm(2.31456), 2.31);
  assert.equal(routeKm(11.005001), 11.01);
  assert.equal(routeKey('home', '1,-1'), 'home>1,-1');
  assert.notEqual(routeKey('a', 'b'), routeKey('b', 'a'));
});

test('the table says km, none (both docks in it, the pair not listed) or nothing (a dock beyond it)', () => {
  const table = readRouteTable(TABLE);
  assert.equal(table.version, 'abc123');
  assert.equal(tableRoute(table, 'home', '1,-1'), 2.31);
  assert.equal(tableRoute(table, 'home', '4,9'), 11.5);
  assert.equal(tableRoute(table, '1,-1', 'home'), 2.4);
  assert.equal(tableRoute(table, '1,-1', '4,9'), null, 'not listed: no ferry flies it');
  assert.equal(tableRoute(table, '4,9', 'home'), null, 'an empty line: none from there');
  assert.equal(tableRoute(table, 'home', '30,30'), undefined, 'a dock beyond the table');
  assert.equal(tableRoute(table, '30,30', 'home'), undefined);
  assert.equal(tableRoute(null, 'home', '1,-1'), undefined, 'no table');
});

test('a missing or damaged table is none', () => {
  for (const bad of [null, undefined, 'x', {}, { docks: [], routes: {} }, { version: 'v', docks: 'x', routes: {} }]) {
    assert.equal(readRouteTable(bad), null, JSON.stringify(bad));
  }
  const odd = readRouteTable(Object.assign({}, TABLE, { routes: { home: '9:1 1:x 2:3' } }));
  assert.equal(tableRoute(odd, 'home', '1,-1'), null, 'an entry that cannot be read is no route');
  assert.equal(tableRoute(odd, 'home', '4,9'), 3);
});

test('the routes worked out in the background are kept for the table\'s version only', () => {
  const known = new Map([['30,30>home', 21.5], ['home>30,30', null]]);
  const saved = JSON.parse(JSON.stringify(serializeRoutes(known, 'abc123')));
  assert.deepEqual(saved, { v: 1, version: 'abc123', routes: { '30,30>home': 21.5, 'home>30,30': null } });
  assert.deepEqual([...restoreRoutes(saved, 'abc123')], [...known]);
  assert.equal(restoreRoutes(saved, 'def456').size, 0, 'another planner: worked out again');
  assert.equal(restoreRoutes(null, 'abc123').size, 0);
  assert.equal(restoreRoutes({ v: 2, version: 'abc123', routes: {} }, 'abc123').size, 0);
  const damaged = restoreRoutes({ v: 1, version: 'abc123', routes: { a: 'x', b: 3, c: null } }, 'abc123');
  assert.deepEqual([...damaged], [['b', 3], ['c', null]]);
});

/* ---------- the jobs ---------- */

test('a job asked again is the same job; a flight goes before a route; one at a time', () => {
  const q = createJobQueue();
  const r1 = addJob(q, 'route:a>b', 'route', { n: 1 });
  const r2 = addJob(q, 'route:b>a', 'route', { n: 2 });
  assert.equal(addJob(q, 'route:a>b', 'route', { n: 9 }), r1, 'asked twice: once');
  const p = addJob(q, 'plan:x', 'plan', { n: 3 });
  assert.ok(JOB_ORDER.plan < JOB_ORDER.route);
  assert.equal(takeJob(q), p, 'the flight first');
  assert.equal(takeJob(q), null, 'busy');
  assert.equal(finishJob(q, r1.id), null, 'not the one under way');
  assert.equal(finishJob(q, p.id), p);
  assert.equal(takeJob(q), r1, 'then the routes in the order asked');
  finishJob(q, r1.id);
  assert.notEqual(addJob(q, 'route:a>b', 'route', {}), r1, 'done: asked again is a new job');
  assert.equal(takeJob(q), r2);
});

test('a job runs the planner: a route rounded as the table, a plan as planned', () => {
  const calls = [];
  const planner = {
    route: (from, to) => (calls.push(['route', from, to]), to === 'none' ? null : { km: 3.14159, path: [{ x: 0, z: 0 }] }),
    plan: (from, to, start, wind) => (calls.push(['plan', from, to, start, wind]), { kind: 'ferry' }),
  };
  assert.deepEqual(runJob(planner, 'route', { from: 'a', to: 'b' }, routeKm), { km: 3.14, path: [{ x: 0, z: 0 }] });
  assert.equal(runJob(planner, 'route', { from: 'a', to: 'none' }, routeKm), null);
  const start = { kind: 'moored', waitS: 0 };
  assert.deepEqual(runJob(planner, 'plan', { from: 'a', to: 'b', start, wind: { x: 1, z: 0 } }, routeKm), { kind: 'ferry' });
  assert.deepEqual(calls[2], ['plan', 'a', 'b', start, { x: 1, z: 0 }]);
  assert.throws(() => runJob(planner, 'dance', {}, routeKm), /unknown ferry job/);
});

/* ---------- the client ---------- */

/** A stand-in worker: it keeps what it is sent; answer() replies to the job under way as the real one does. */
function fakeWorker(planner) {
  const w = {
    sent: [],
    terminated: false,
    postMessage(message) {
      this.sent.push(message);
    },
    terminate() {
      this.terminated = true;
    },
    answer() {
      const job = this.sent.filter(m => m.op !== 'init').pop();
      this.onmessage({ data: { id: job.id, result: runJob(planner, job.op, job.args, routeKm) } });
    },
  };
  return w;
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('the client sends the terrain first, then one job at a time; each answer settles everyone who asked', async () => {
  const planner = { route: (a, b) => ({ km: a.length + b.length + 0.123, path: [] }), plan: () => ({ kind: 'ferry' }) };
  const worker = fakeWorker(planner);
  let here = 0;
  const client = createFerryClient({
    startWorker: () => worker, terrainSource: () => 'SRC', planHere: () => (here++, planner), roundKm: routeKm,
  });
  const first = client.ask('route:ab', 'route', { from: 'a', to: 'bb' });
  const again = client.ask('route:ab', 'route', { from: 'a', to: 'bb' });
  const plan = client.ask('plan:1', 'plan', { from: 'a', to: 'b' });
  assert.deepEqual(worker.sent[0], { op: 'init', terrainSource: 'SRC' });
  assert.equal(worker.sent.length, 2, 'one job under way');
  assert.equal(client.pending(), 2);
  assert.equal(client.usingWorker(), true);
  worker.answer();
  assert.deepEqual(await first, { km: 3.12, path: [] });
  assert.deepEqual(await again, { km: 3.12, path: [] });
  assert.equal(worker.sent.length, 3, 'then the next');
  worker.answer();
  assert.deepEqual(await plan, { kind: 'ferry' });
  assert.equal(client.pending(), 0);
  assert.equal(here, 0, 'nothing planned on the page');
});

test('with no worker, or one that fails, the jobs are done on the page, later, with the same answers', async () => {
  const planner = { route: () => ({ km: 1.006, path: [] }), plan: () => ({ kind: 'ferry' }) };
  const none = createFerryClient({ startWorker: () => null, terrainSource: () => '', planHere: () => planner, roundKm: routeKm });
  const asked = none.ask('route:x', 'route', { from: 'a', to: 'b' });
  assert.equal(none.pending(), 1, 'not at once: in a task of its own');
  assert.deepEqual(await asked, { km: 1.01, path: [] });
  assert.equal(none.usingWorker(), false);

  const worker = fakeWorker(planner);
  const failing = createFerryClient({ startWorker: () => worker, terrainSource: () => '', planHere: () => planner, roundKm: routeKm });
  const a = failing.ask('plan:a', 'plan', {});
  const b = failing.ask('route:b', 'route', {});
  let prevented = false;
  worker.onerror({ preventDefault: () => (prevented = true) });
  assert.ok(worker.terminated && prevented);
  assert.equal(failing.usingWorker(), false);
  assert.deepEqual(await a, { kind: 'ferry' });
  assert.deepEqual(await b, { km: 1.01, path: [] });

  const throwing = createFerryClient({
    startWorker: () => {
      throw new Error('no module workers');
    },
    terrainSource: () => '', planHere: () => planner, roundKm: routeKm,
  });
  assert.deepEqual(await throwing.ask('route:c', 'route', {}), { km: 1.01, path: [] });
  await tick();
});

test('a job that fails in the worker rejects its promise; the next goes on', async () => {
  const worker = fakeWorker({});
  const client = createFerryClient({ startWorker: () => worker, terrainSource: () => '', planHere: () => null, roundKm: routeKm });
  const bad = client.ask('plan:bad', 'plan', {});
  const good = client.ask('plan:good', 'plan', {});
  worker.onmessage({ data: { id: worker.sent[1].id, error: 'broken' } });
  await assert.rejects(bad, /broken/);
  worker.onmessage({ data: { id: worker.sent[2].id, result: null } });
  assert.equal(await good, null);
});
