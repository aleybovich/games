import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

const { createEvents } = loadClassicScripts('js/api/events.js');

test('on() delivers the payload to every listener in registration order', () => {
  const events = createEvents();
  const seen = [];
  events.on('ping', p => seen.push(['a', p]));
  events.on('ping', p => seen.push(['b', p]));
  events.emit('ping', 7);
  assert.deepEqual(seen, [['a', 7], ['b', 7]]);
});

test('emit() with no listeners does nothing', () => {
  const events = createEvents();
  assert.doesNotThrow(() => events.emit('nobody-home', 1));
});

test('on() returns an unsubscribe function; off() removes a listener', () => {
  const events = createEvents();
  let count = 0;
  const listener = () => count++;
  const unsubscribe = events.on('tick', listener);
  events.emit('tick');
  unsubscribe();
  events.emit('tick');
  assert.equal(count, 1);

  events.on('tick', listener);
  events.off('tick', listener);
  events.emit('tick');
  assert.equal(count, 1);
  assert.equal(events.listenerCount('tick'), 0);
});

test('the same function is only registered once per event', () => {
  const events = createEvents();
  let count = 0;
  const listener = () => count++;
  events.on('tick', listener);
  events.on('tick', listener);
  events.emit('tick');
  assert.equal(count, 1);
});

test('a throwing listener is reported and does not stop the others or the emitter', () => {
  const reported = [];
  const events = createEvents((name, err) => reported.push([name, err.message]));
  let reached = false;
  events.on('frame', () => {
    throw new Error('boom');
  });
  events.on('frame', () => {
    reached = true;
  });
  assert.doesNotThrow(() => events.emit('frame', 0.016));
  assert.equal(reached, true);
  assert.deepEqual(reported, [['frame', 'boom']]);
});

test('listeners added or removed during an emit do not disturb that emit', () => {
  const events = createEvents();
  const seen = [];
  const late = () => seen.push('late');
  const second = () => seen.push('second');
  events.on('go', () => {
    seen.push('first');
    events.off('go', second);
    events.on('go', late);
  });
  events.on('go', second);
  events.emit('go');
  assert.deepEqual(seen, ['first', 'second']);
  events.emit('go');
  assert.deepEqual(seen, ['first', 'second', 'first', 'late']);
});

test('on() rejects a non-function', () => {
  const events = createEvents();
  assert.throws(() => events.on('x', null), TypeError);
});
