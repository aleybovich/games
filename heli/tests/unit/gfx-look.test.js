// The swaps of three.js's shader text that keep the game's look (gfx.js: keepLook) all find their text in the
// version of the library the game loads. A new version that drops one fails here, before any picture is drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { useThreeInNode } from '../harness/three-cache.mjs';

test('every kept-as-tuned swap finds its text in the three.js the game loads', async () => {
  useThreeInNode();
  const { THREE } = await import('../../js/engine/three.js');
  const { keepLook } = await import('../../js/engine/gfx.js');
  const before = THREE.ShaderChunk.lights_fragment_begin;
  assert.doesNotThrow(() => keepLook());
  assert.notEqual(THREE.ShaderChunk.lights_fragment_begin, before, 'the lighting swap was made');
  assert.doesNotThrow(() => keepLook(), 'a second call changes nothing');
});
