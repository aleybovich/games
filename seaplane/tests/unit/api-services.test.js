import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

const { createServices } = loadClassicScripts('js/api/services.js');

test('service() returns null until the service is provided', () => {
  const services = createServices();
  assert.equal(services.service('wind'), null);
  const wind = { level: () => 'off' };
  assert.equal(services.provide('wind', wind), wind);
  assert.equal(services.service('wind'), wind);
  assert.deepEqual(services.names(), ['wind']);
});

test('providing a service again replaces it', () => {
  const services = createServices();
  services.provide('career', { v: 1 });
  services.provide('career', { v: 2 });
  assert.equal(services.service('career').v, 2);
});

test('the registry reports each registration', () => {
  const added = [];
  const services = createServices(name => added.push(name));
  services.provide('flightlog', {});
  services.provide('aircraft', {});
  assert.deepEqual(added, ['flightlog', 'aircraft']);
});

test('provide() rejects a missing name or a missing object', () => {
  const services = createServices();
  assert.throws(() => services.provide('', {}), TypeError);
  assert.throws(() => services.provide('wind', null), TypeError);
});
