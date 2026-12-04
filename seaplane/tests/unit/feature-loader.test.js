import test from 'node:test';
import assert from 'node:assert/strict';
import { installFeatures } from '../../js/features/loader.js';

function feature(name, install) {
  return { name, load: async () => ({ install }) };
}

test('features are installed in list order with the sim object', async () => {
  const sim = { tag: 'sim' };
  const order = [];
  const result = await installFeatures(sim, [
    feature('a', s => order.push(['a', s.tag])),
    feature('b', s => order.push(['b', s.tag])),
  ]);
  assert.deepEqual(order, [['a', 'sim'], ['b', 'sim']]);
  assert.deepEqual(result, { loaded: ['a', 'b'], failed: [] });
});

test('a feature whose install throws is reported and the others still install', async () => {
  const reported = [];
  const installed = [];
  const result = await installFeatures({}, [
    feature('good-1', () => installed.push('good-1')),
    feature('broken', () => {
      throw new Error('install blew up');
    }),
    feature('good-2', () => installed.push('good-2')),
  ], (name, err) => reported.push([name, err.message]));
  assert.deepEqual(installed, ['good-1', 'good-2']);
  assert.deepEqual(result, { loaded: ['good-1', 'good-2'], failed: ['broken'] });
  assert.deepEqual(reported, [['broken', 'install blew up']]);
});

test('a feature whose module fails to load is isolated the same way', async () => {
  const reported = [];
  const result = await installFeatures({}, [
    { name: 'missing', load: () => Promise.reject(new Error('404')) },
    feature('ok', () => {}),
  ], name => reported.push(name));
  assert.deepEqual(result, { loaded: ['ok'], failed: ['missing'] });
  assert.deepEqual(reported, ['missing']);
});

test('a module without install() counts as failed', async () => {
  const result = await installFeatures({}, [{ name: 'empty', load: async () => ({}) }], () => {});
  assert.deepEqual(result, { loaded: [], failed: ['empty'] });
});

test('async install functions are awaited in order', async () => {
  const order = [];
  await installFeatures({}, [
    feature('slow', async () => {
      await new Promise(resolve => setTimeout(resolve, 20));
      order.push('slow');
    }),
    feature('fast', () => order.push('fast')),
  ]);
  assert.deepEqual(order, ['slow', 'fast']);
});
