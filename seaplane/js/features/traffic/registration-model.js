// The registration a traffic aircraft wears (docs/ARCHITECTURE.md 4.26), and the colour of its letters. Pure.
import { REGISTRATION } from './config.js';
import { seededRandom } from './rand-model.js';

/**
 * The seed of aircraft number `index` of a traffic series seeded `seriesSeed`: its own, so its registration does not
 * take numbers from the series (the traffic a fixed seed gives stays the same).
 */
export function registrationSeed(seriesSeed, index) {
  let h = Math.imul((seriesSeed >>> 0) ^ 0x5bd1e995, 0x9e3779b1) ^ Math.imul((index | 0) + 0x27d4eb2f, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}

function letters(rand, count) {
  let out = '';
  for (let i = 0; i < count; i++) out += REGISTRATION.LETTERS[Math.floor(rand() * REGISTRATION.LETTERS.length) % REGISTRATION.LETTERS.length];
  return out;
}

/** One registration from rand(): LN-XXX (Norway) or C-FXXX / C-GXXX (Canada). */
export function drawRegistration(rand) {
  const R = REGISTRATION;
  const prefix = rand() < R.NORWAY_SHARE ? R.NORWAY_PREFIX : R.CANADA_PREFIXES[Math.floor(rand() * R.CANADA_PREFIXES.length) % R.CANADA_PREFIXES.length];
  return prefix + letters(rand, R.SUFFIX_LENGTH);
}

/**
 * The registration of the aircraft whose seed is `seed` (registrationSeed): never one of `avoid` (the player's, those
 * flying now). The same seed and avoid list give the same one.
 */
export function pickRegistration(seed, avoid) {
  const rand = seededRandom(seed);
  const taken = new Set(avoid || []);
  for (let i = 0; i < REGISTRATION.TRIES; i++) {
    const text = drawRegistration(rand);
    if (!taken.has(text)) return text;
  }
  // practically never (17,576 a prefix): the first free one in order, LN-AAA, LN-AAB, ...
  for (let n = 0; ; n++) {
    const text = REGISTRATION.NORWAY_PREFIX + numberToLetters(n);
    if (!taken.has(text)) return text;
  }
}

function numberToLetters(n) {
  const L = REGISTRATION.LETTERS;
  let out = '';
  for (let i = 0; i < REGISTRATION.SUFFIX_LENGTH; i++) {
    out = L[n % L.length] + out;
    n = Math.floor(n / L.length);
  }
  return out;
}

/** The relative luminance of a colour 0xRRGGBB (sRGB, as WCAG counts it): 0 black .. 1 white. */
export function luminance(hex) {
  const channel = shift => {
    const c = ((hex >>> shift) & 0xff) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
}

/** How well two colours stand apart: the WCAG contrast ratio, 1 (the same) .. 21 (black on white). */
export function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * The colour of the letters on a paint scheme { body, accent, trim, nose } (0xRRGGBB): of its nose, accent and trim
 * colours the one that stands out most from the body (the first on a tie), or near black or near white, whichever
 * stands out more, when none stands out enough.
 */
export function registrationInk(paint) {
  const R = REGISTRATION;
  let best = null;
  let bestRatio = 0;
  for (const part of ['nose', 'accent', 'trim']) {
    const color = paint[part];
    if (!Number.isInteger(color)) continue;
    const ratio = contrastRatio(color, paint.body);
    if (ratio > bestRatio) {
      best = color;
      bestRatio = ratio;
    }
  }
  if (best !== null && bestRatio >= R.MIN_CONTRAST) return best;
  return contrastRatio(R.DARK_INK, paint.body) >= contrastRatio(R.LIGHT_INK, paint.body) ? R.DARK_INK : R.LIGHT_INK;
}
