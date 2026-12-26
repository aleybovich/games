// What is left on the water (engine/wake.js): rings and foam where something went in, the wakes of boats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { useThreeInNode } from '../harness/three-cache.mjs';

useThreeInNode();
const { THREE } = await import('../../js/engine/three.js');
const { gfx } = await import('../../js/engine/gfx.js');
const wake = await import('../../js/engine/wake.js');
gfx.scene = new THREE.Scene();
wake.initWake();
const mesh = gfx.scene.children[0];

test('nothing is drawn until something is on the water', () => {
  assert.equal(gfx.scene.children.length, 1);
  wake.initWake();
  assert.equal(gfx.scene.children.length, 1, 'made once');
  wake.updateWake(0.016);
  assert.equal(mesh.visible, false);
  assert.equal(wake.wakeCount(), 0);
});

test('a bullet leaves rings that are soon gone; a blast leaves rings, then more rings, and foam that outlasts them', () => {
  wake.clearWake();
  wake.splashMark(100, 0, 200, 0.7);
  wake.updateWake(0.016);
  assert.equal(wake.wakeCount(), 1);
  assert.equal(mesh.visible, true);
  wake.updateWake(3);
  assert.equal(wake.wakeCount(), 0);
  assert.equal(mesh.visible, false);
  wake.splashMark(100, 0, 200, 9);
  wake.updateWake(0.016);
  assert.equal(wake.wakeCount(), 2, 'the first rings and the foam');
  wake.updateWake(2.5);
  assert.equal(wake.wakeCount(), 3, 'the second rings have started');
  wake.updateWake(8);
  assert.equal(wake.wakeCount(), 1, 'the foam is still there');
  assert.equal(mesh.visible, true);
  wake.updateWake(15);
  assert.equal(wake.wakeCount(), 0);
  assert.equal(mesh.visible, false);
});

test('a boat has a wake while it is under way and is asked for, as long as it is fast', () => {
  wake.clearWake();
  wake.boatWake(0, 0, 0, 0, 0.5);
  wake.updateWake(0.016);
  assert.equal(wake.wakeCount(), 0, 'a drifting boat leaves none');
  const data = mesh.geometry.attributes.m0.data.array;
  wake.boatWake(1000, 0.5, -2000, Math.PI / 2, 13);
  wake.boatWake(1200, 0.5, -2000, 0, 6);
  wake.updateWake(0.016);
  assert.equal(wake.wakeCount(), 2);
  assert.equal(mesh.visible, true);
  // heading east: the wake starts astern (west of the middle) and points east; it is 13 m/s long for some seconds
  assert.ok(data[0] < 1000 && data[0] > 990 && Math.abs(data[2] + 2000) < 1e-3);
  assert.ok(Math.abs(data[8] - 1) < 1e-6 && Math.abs(data[9]) < 1e-6);
  assert.ok(data[11] > 60 && data[11] < 120, `${data[11]} m long`);
  assert.ok(data[12 + 11] < data[11] && data[12 + 10] < data[10], 'the slower boat\'s is shorter and fainter');
  // the next frame only one boat is drawn: the other's wake is gone at once
  wake.boatWake(1001, 0.5, -2000, Math.PI / 2, 13);
  wake.updateWake(0.016);
  assert.equal(wake.wakeCount(), 1);
  wake.updateWake(0.016);
  assert.equal(wake.wakeCount(), 0);
  assert.equal(mesh.visible, false);
  // more boats than there are wakes: the rest go without, and nothing else is written over
  wake.splashMark(5, 0, 5, 0.7);
  for (let i = 0; i < 40; i++) wake.boatWake(i * 50, 0, 0, 0, 13);
  wake.updateWake(0.016);
  assert.equal(wake.wakeCount(), 13);
});

test('the oldest mark gives way when there are too many, and a new mission starts with smooth water', () => {
  wake.clearWake();
  for (let i = 0; i < 400; i++) wake.splashMark(i, 0, 0, 0.7);
  wake.updateWake(0.016);
  assert.equal(wake.wakeCount(), 116);
  wake.clearWake();
  assert.equal(wake.wakeCount(), 0);
  assert.equal(mesh.visible, false);
});

test('its shaders keep to what a phone\'s chip takes', () => {
  const source = readFileSync(new URL('../../js/engine/wake.js', import.meta.url), 'utf8');
  const glsl = source.slice(source.indexOf('const VERTEX'), source.indexOf('let pool')).replace(/\/\/[^\n]*/g, '');
  assert.ok(!/\bpow\s*\(/.test(glsl) && !/fract\s*\(\s*sin/.test(glsl));
  // words GLSL keeps for itself, which a desktop driver lets pass and a phone's does not
  for (const word of ['half', 'input', 'output', 'sample', 'filter', 'active', 'common', 'fixed', 'packed', 'smooth', 'flat', 'patch', 'cast', 'inline', 'union', 'using', 'long', 'short', 'double', 'public', 'static', 'extern', 'external', 'interface', 'this', 'class', 'template', 'partition', 'resource', 'goto', 'enum', 'typedef', 'namespace', 'sizeof', 'superp', 'unsigned', 'volatile', 'asm', 'noinline']) {
    assert.ok(!new RegExp(`(float|vec[234]|int|bool|,)\\s*${word}\\b`).test(glsl), word);
  }
  assert.ok(mesh.material.polygonOffset && !mesh.material.depthWrite && mesh.material.transparent);
});
