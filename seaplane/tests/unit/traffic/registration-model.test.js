// The traffic's registrations: Norwegian mostly, some Canadian, from each aircraft's own seed, never the player's;
// the letters' colour stands out from the livery's body.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contrastRatio, drawRegistration, pickRegistration, registrationInk, registrationSeed,
} from '../../../js/features/traffic/registration-model.js';
import { seededRandom } from '../../../js/features/traffic/rand-model.js';
import { LIVERIES } from '../../../js/features/traffic/livery-model.js';
import { REGISTRATION } from '../../../js/features/traffic/config.js';

const PLAYER = 'C-GFLT';
const FORMAT = /^(LN-[A-Z]{3}|C-[FG][A-Z]{3})$/;

test('a registration is LN-XXX or C-FXXX / C-GXXX, Norwegian about three in four', () => {
  const rand = seededRandom(3);
  let norway = 0;
  const N = 4000;
  for (let i = 0; i < N; i++) {
    const text = drawRegistration(rand);
    assert.match(text, FORMAT);
    if (text.startsWith('LN-')) norway++;
  }
  assert.ok(Math.abs(norway / N - REGISTRATION.NORWAY_SHARE) < 0.03, `${norway} of ${N} Norwegian`);
});

test('the same aircraft seed gives the same registration; aircraft of a series differ', () => {
  const seen = new Set();
  for (let index = 1; index <= 40; index++) {
    const seed = registrationSeed(12345, index);
    assert.equal(seed, registrationSeed(12345, index));
    const text = pickRegistration(seed, [PLAYER]);
    assert.equal(text, pickRegistration(seed, [PLAYER]));
    seen.add(text);
  }
  assert.ok(seen.size >= 39, `${seen.size} different of 40`);
  assert.notEqual(registrationSeed(1, 1), registrationSeed(2, 1));
  assert.notEqual(registrationSeed(1, 1), registrationSeed(1, 2));
});

test('never the player\'s registration nor one flying now', () => {
  // a seed whose first draw is the player's: walk seeds until one is found, then it must be skipped
  let seed = 0;
  while (drawRegistration(seededRandom(seed)) !== PLAYER) seed++;
  const text = pickRegistration(seed, [PLAYER]);
  assert.notEqual(text, PLAYER);
  assert.match(text, FORMAT);
  for (let s = 0; s < 3000; s++) assert.notEqual(pickRegistration(s, [PLAYER]), PLAYER);
  const taken = pickRegistration(seed, []);
  assert.notEqual(pickRegistration(seed, [taken, PLAYER]), taken);
});

test('with every draw taken it still finds a free one', () => {
  const rand = seededRandom(9);
  const avoid = [];
  for (let i = 0; i < REGISTRATION.TRIES + 1; i++) avoid.push(drawRegistration(rand));
  const text = pickRegistration(9, avoid.concat(['LN-AAA']));
  assert.equal(text, 'LN-AAB');
});

test('the ink stands out from the body of every livery; dark on light bodies, light on dark ones', () => {
  for (const livery of LIVERIES) {
    const ink = registrationInk(livery.paint);
    assert.ok(contrastRatio(ink, livery.paint.body) >= REGISTRATION.MIN_CONTRAST, `${livery.id}: ${ink.toString(16)}`);
  }
  const byId = id => LIVERIES.find(l => l.id === id).paint;
  assert.equal(registrationInk(byId('harbour')), 0x1f3f78, 'navy on cream');
  assert.equal(registrationInk(byId('spruce')), 0xe6e0cc, 'cream on dark green');
  // the player's own paint: its navy nose
  assert.equal(registrationInk({ body: 0xdcdeda, accent: 0x9e1b1d, trim: 0xd29a32, nose: 0x1a283a }), 0x1a283a);
  // nothing stands out: near black on a light body, near white on a dark one
  assert.equal(registrationInk({ body: 0xeeeeee, accent: 0xdddddd, trim: 0xe0e0e0, nose: 0xd8d8d8 }), REGISTRATION.DARK_INK);
  assert.equal(registrationInk({ body: 0x202020, accent: 0x303030, trim: 0x2a2a2a, nose: 0x262626 }), REGISTRATION.LIGHT_INK);
});

test('the contrast ratio: 21 for black on white, 1 for a colour on itself', () => {
  assert.ok(Math.abs(contrastRatio(0x000000, 0xffffff) - 21) < 1e-9);
  assert.equal(contrastRatio(0x336699, 0x336699), 1);
});
