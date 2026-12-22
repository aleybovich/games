// When the water's height map goes to the GPU (js/core/height-map-sync-model.js): joined chunks are sent together now
// and then; a moved window is sent with the very next frame, because the shader reads it with the new origin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/height-map-sync-model.js');
const {
  defaultHeightMapSync, createHeightMapSyncState, heightMapJoined, heightMapMoved, heightMapSent, heightMapSendDue,
} = globalThis;

const CFG = defaultHeightMapSync();
const FRAME_S = 1 / 60;

/** Frames until the map is due (it is then sent), at most `limit`. */
function framesUntilSent(state, limit = 1000) {
  for (let frame = 1; frame <= limit; frame++) {
    if (heightMapSendDue(state, FRAME_S, CFG)) {
      heightMapSent(state);
      return frame;
    }
  }
  return null;
}

test('nothing changed: nothing is sent', () => {
  assert.equal(framesUntilSent(createHeightMapSyncState(), 600), null);
});

test('the window moved: sent with the next frame', () => {
  const state = createHeightMapSyncState();
  heightMapMoved(state);
  assert.equal(framesUntilSent(state), 1, 'the origin and the texture reach the shader in the same frame');
  assert.equal(framesUntilSent(state, 600), null, 'and once only');
});

test('chunks joined: sent together after everyS', () => {
  const state = createHeightMapSyncState();
  heightMapJoined(state);
  heightMapJoined(state);
  const frames = framesUntilSent(state);
  assert.ok(frames > 1, 'not at once');
  assert.ok(Math.abs(frames * FRAME_S - CFG.everyS) <= 2 * FRAME_S, `after about ${CFG.everyS} s, got ${frames} frames`);
});

test('a move while joined chunks wait is sent at once, and the wait starts again', () => {
  const state = createHeightMapSyncState();
  heightMapJoined(state);
  assert.equal(heightMapSendDue(state, FRAME_S, CFG), false);
  heightMapMoved(state);
  assert.equal(heightMapSendDue(state, FRAME_S, CFG), true);
  heightMapSent(state);
  heightMapJoined(state);
  assert.ok(framesUntilSent(state) > 1, 'the next joined chunk waits the full time again');
});

test('a long frame does not hold a move back', () => {
  const state = createHeightMapSyncState();
  heightMapMoved(state);
  assert.equal(heightMapSendDue(state, 0.1, CFG), true);
});
