// Moving the progress to another device (ARCHITECTURE 4.27): the fountain code of the animated QR transfer
// (fountain-model.js) and a frame as QR text (frame-text-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { FRAME, LIMITS } from '../../js/features/devicemove/config.js';
import {
  FRAME_HEADER_BYTES, blockPlan, crc32, createDecoder, createEncoder, frameBlocks, parseFrame,
} from '../../js/features/devicemove/fountain-model.js';
import { BASE45, frameText, fromBase45, readFrameText, toBase45 } from '../../js/features/devicemove/frame-text-model.js';

const DECODER_LIMITS = { maxBytes: LIMITS.MAX_PACKED_BYTES, maxBlocks: LIMITS.MAX_BLOCKS, switchAfter: LIMITS.SWITCH_AFTER };
const MEDIUM = FRAME.SIZES.find(size => size.id === FRAME.SIZE_DEFAULT).blockBytes;

/** A repeatable source of numbers in [0, 1). */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function bytesOf(length, seed) {
  const next = random(seed);
  return Uint8Array.from({ length }, () => Math.floor(next() * 256));
}

function shuffled(list, next) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Feeds frames until the decoder is done. -> { payload, frames (fed), result } */
function decode(frames, decoder = createDecoder(DECODER_LIMITS)) {
  let fed = 0;
  for (const frame of frames) {
    fed++;
    const result = decoder.add(frame);
    if (result.status === 'done') return { payload: result.payload, frames: fed };
  }
  return { payload: null, frames: fed };
}

function sameBytes(a, b) {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

test('crc32 is the zip one', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('the payload is cut into even blocks no larger than asked', () => {
  assert.deepEqual(blockPlan(1000, 382), { k: 3, blockBytes: 334 });
  assert.deepEqual(blockPlan(382, 382), { k: 1, blockBytes: 382 });
  assert.deepEqual(blockPlan(383, 382), { k: 2, blockBytes: 192 });
  assert.deepEqual(blockPlan(5, 382), { k: 1, blockBytes: 5 });
});

test('the first K frames are the plain blocks; later ones mix about half of them, never none', () => {
  const k = 70;
  for (let seed = 0; seed < k; seed++) {
    const bits = frameBlocks(seed, k, 99);
    const set = [];
    for (let i = 0; i < k; i++) if (bits[i >> 5] & (1 << (i & 31))) set.push(i);
    assert.deepEqual(set, [seed]);
  }
  let total = 0;
  for (let seed = k; seed < k + 400; seed++) {
    const bits = frameBlocks(seed, k, 99);
    let count = 0;
    for (let i = 0; i < k; i++) if (bits[i >> 5] & (1 << (i & 31))) count++;
    assert.ok(count > 0);
    assert.equal(bits[2] >>> (k - 64), 0, 'no block past K');
    total += count;
  }
  assert.ok(Math.abs(total / 400 - k / 2) < 2, `about half the blocks a frame: ${total / 400}`);
  for (let seed = 1; seed < 200; seed++) assert.notEqual(frameBlocks(seed, 1, 5)[0], 0, 'one block: always it');
});

test('a frame carries its transfer, the cut and its number, and reads back', () => {
  const payload = bytesOf(1000, 1);
  const encoder = createEncoder(payload, 382);
  assert.deepEqual([encoder.k, encoder.blockBytes, encoder.length, encoder.id], [3, 334, 1000, crc32(payload)]);
  const frame = encoder.frame(1);
  assert.equal(frame.length, FRAME_HEADER_BYTES + 334);
  const parsed = parseFrame(frame, DECODER_LIMITS);
  assert.deepEqual([parsed.id, parsed.length, parsed.k, parsed.blockBytes, parsed.seed], [encoder.id, 1000, 3, 334, 1]);
  assert.ok(sameBytes(parsed.block, payload.subarray(334, 668)), 'frame 1 is block 1');
});

test('every K frames in order decode; so do the plain blocks alone, and the mixed frames alone', () => {
  for (const length of [1, 2, 381, 382, 383, 5000, 13000]) {
    const payload = bytesOf(length, length);
    const encoder = createEncoder(payload, MEDIUM);
    const plain = decode(Array.from({ length: encoder.k }, (unused, i) => encoder.frame(i)));
    assert.ok(sameBytes(plain.payload, payload), `plain blocks, ${length} bytes`);
    assert.equal(plain.frames, encoder.k);
    const mixed = decode(Array.from({ length: encoder.k + 40 }, (unused, i) => encoder.frame(encoder.k + 1000 + i)));
    assert.ok(mixed.payload && sameBytes(mixed.payload, payload), `mixed frames only, ${length} bytes`);
  }
});

test('more than 32 blocks decode from mixed frames alone (the mixes are not all of one small family)', () => {
  const payload = bytesOf(400 * 100, 7);
  const encoder = createEncoder(payload, 100);
  assert.equal(encoder.k, 400);
  const result = decode(Array.from({ length: 440 }, (unused, i) => encoder.frame(5000 + i)));
  assert.ok(result.payload && sameBytes(result.payload, payload));
  assert.ok(result.frames <= 420, `frames used: ${result.frames}`);
});

test('30 % of the frames lost, in any order: it still decodes', () => {
  const next = random(2024);
  for (let run = 0; run < 60; run++) {
    const payload = bytesOf(200 + Math.floor(next() * 14000), run + 1);
    const encoder = createEncoder(payload, MEDIUM);
    const shown = Array.from({ length: encoder.k * 3 + 30 }, (unused, i) => encoder.frame(i));
    const received = shuffled(shown.filter(() => next() >= 0.3), next);
    const result = decode(received);
    assert.ok(result.payload && sameBytes(result.payload, payload), `run ${run}`);
  }
});

test('measured overhead: frames needed over K, with 30 % loss and the frames in their order, and from mixed frames only', () => {
  const next = random(77);
  const report = [];
  for (const length of [2400, 5000, 13000]) {
    const payload = bytesOf(length, length);
    const encoder = createEncoder(payload, MEDIUM);
    const runs = 300;
    let received = 0;
    let shown = 0;
    let mixedOnly = 0;
    let worst = 0;
    for (let run = 0; run < runs; run++) {
      // a receiver that sees the export from its first frame and misses 30 % of the frames
      const decoder = createDecoder(DECODER_LIMITS);
      let got = 0;
      let seed = 0;
      for (;; seed++) {
        if (next() < 0.3) continue;
        got++;
        if (decoder.add(encoder.frame(seed)).status === 'done') break;
      }
      received += got;
      shown += seed + 1;
      // a receiver that joins late: only mixed frames
      const late = decode(Array.from({ length: encoder.k + 60 }, (unused, i) => encoder.frame(encoder.k + run * 100 + i)));
      assert.ok(late.payload);
      mixedOnly += late.frames;
      worst = Math.max(worst, late.frames - encoder.k);
    }
    const k = encoder.k;
    report.push(`${length} bytes: K ${k}; 30 % loss: ${(received / runs).toFixed(2)} frames read (x${(received / runs / k).toFixed(3)} of K), `
      + `${(shown / runs).toFixed(1)} shown; mixed only: ${(mixedOnly / runs).toFixed(2)} (x${(mixedOnly / runs / k).toFixed(3)}), worst +${worst}`);
    assert.ok(received / runs <= k + 2.2, `mean frames read with loss: ${received / runs} for K ${k}`);
    assert.ok(mixedOnly / runs <= k + 2.2, `mean mixed frames: ${mixedOnly / runs} for K ${k}`);
  }
  console.log('fountain overhead (code size Medium, ' + MEDIUM + ' bytes a block):\n  ' + report.join('\n  '));
});

test('frames of two exports never mix: the one seen first is read, the other ignored', () => {
  const first = createEncoder(bytesOf(3000, 1), MEDIUM);
  const second = createEncoder(bytesOf(3000, 2), MEDIUM);
  assert.equal(first.k, second.k);
  const decoder = createDecoder(DECODER_LIMITS);
  const statuses = [];
  let payload = null;
  for (let seed = 0; seed < first.k && !payload; seed++) {
    const result = decoder.add(first.frame(seed));
    if (result.status === 'done') payload = result.payload;
    else statuses.push(decoder.add(second.frame(seed + 50)).status);
  }
  assert.ok(payload && sameBytes(payload, bytesOf(3000, 1)), 'the first export, whole');
  assert.ok(statuses.length >= first.k - 1 && statuses.every(status => status === 'other'), 'every frame of the other export was left out');
});

test('an export that is replaced by another is followed after a few of its frames in a row', () => {
  const first = createEncoder(bytesOf(3000, 1), MEDIUM);
  const second = createEncoder(bytesOf(4000, 2), MEDIUM);
  const decoder = createDecoder(DECODER_LIMITS);
  for (let seed = 0; seed < 3; seed++) decoder.add(first.frame(seed));
  assert.equal(decoder.progress().have, 3);
  const statuses = [];
  let payload = null;
  for (let seed = 0; !payload && seed < 40; seed++) {
    const result = decoder.add(second.frame(seed));
    statuses.push(result.status);
    if (result.status === 'done') payload = result.payload;
  }
  assert.deepEqual(statuses.slice(0, LIMITS.SWITCH_AFTER), Array(LIMITS.SWITCH_AFTER - 1).fill('other').concat('useful'));
  assert.ok(sameBytes(payload, bytesOf(4000, 2)));
});

test('the same payload sent with another code size starts again at once and never mixes with the earlier frames', () => {
  const payload = bytesOf(5000, 9);
  const small = createEncoder(payload, FRAME.SIZES[0].blockBytes);
  const large = createEncoder(payload, FRAME.SIZES[2].blockBytes);
  assert.equal(small.id, large.id, 'the same transfer id: the payload is the same');
  assert.notEqual(small.k, large.k);
  const decoder = createDecoder(DECODER_LIMITS);
  for (let seed = 0; seed < 10; seed++) assert.equal(decoder.add(small.frame(seed)).status, 'useful');
  assert.deepEqual(decoder.progress(), { id: small.id, have: 10, need: small.k });
  assert.equal(decoder.add(large.frame(0)).status, 'useful', 'the first frame of the new cut is read');
  assert.deepEqual(decoder.progress(), { id: large.id, have: 1, need: large.k }, 'the earlier frames are gone');
  const result = decode(Array.from({ length: large.k + 20 }, (unused, i) => large.frame(i + 1)), decoder);
  assert.ok(sameBytes(result.payload, payload));
  // and back: a frame of the first cut starts that one again
  assert.equal(decoder.add(small.frame(3)).status, 'useful');
  assert.equal(decoder.progress().need, small.k);
});

test('damaged and cut frames are refused', () => {
  const encoder = createEncoder(bytesOf(2000, 3), MEDIUM);
  const frame = encoder.frame(2);
  const decoder = createDecoder(DECODER_LIMITS);
  assert.equal(decoder.add(frame.subarray(0, frame.length - 1)).status, 'bad', 'one byte short');
  assert.equal(decoder.add(frame.subarray(0, FRAME_HEADER_BYTES)).status, 'bad', 'a header only');
  assert.equal(decoder.add(new Uint8Array(0)).status, 'bad');
  assert.equal(decoder.add('text').status, 'bad');
  const longer = new Uint8Array(frame.length + 1);
  longer.set(frame);
  assert.equal(decoder.add(longer).status, 'bad', 'one byte long');
  for (let at = 0; at < frame.length; at += 7) {
    const damaged = frame.slice();
    damaged[at] ^= 0x10;
    assert.equal(decoder.add(damaged).status, 'bad', `a bit changed at byte ${at}`);
  }
  assert.equal(decoder.progress().have, 0, 'nothing was taken in');
  assert.equal(decoder.add(frame).status, 'useful');
  assert.equal(decoder.add(frame).status, 'repeat');
});

test('numbers out of what a receiver accepts are refused', () => {
  const encoder = createEncoder(bytesOf(3000, 4), 100);
  assert.equal(parseFrame(encoder.frame(0), { maxBytes: 2999, maxBlocks: 400 }), null, 'too many bytes');
  assert.equal(parseFrame(encoder.frame(0), { maxBytes: 65536, maxBlocks: 29 }), null, 'too many blocks');
  assert.ok(parseFrame(encoder.frame(0), { maxBytes: 3000, maxBlocks: 30 }));
});

test('a payload whose check does not match is not handed over: the reading starts again', () => {
  // frames that are sound one by one but belong to no real payload: the id in the header is wrong
  const payload = bytesOf(900, 5);
  const honest = createEncoder(payload, 300);
  const forged = seed => {
    const frame = honest.frame(seed);
    frame[0] ^= 0xff; // another transfer id, with the frame check made right for it
    return reseal(frame);
  };
  const decoder = createDecoder(DECODER_LIMITS);
  assert.equal(decoder.add(forged(0)).status, 'useful');
  assert.equal(decoder.add(forged(1)).status, 'useful');
  assert.equal(decoder.add(forged(2)).status, 'corrupt');
  assert.deepEqual(decoder.progress(), { id: null, have: 0, need: 0 }, 'nothing is kept');
  assert.equal(decode([honest.frame(0), honest.frame(1), honest.frame(2)], decoder).frames, 3, 'and a sound export reads after it');
});

/** Puts the right frame check on a frame whose header was changed (the model's own rule, done again here). */
function reseal(frame) {
  const head = crc32(frame, 0, 13);
  const body = crc32(frame.subarray(15));
  const check = (head ^ body) & 0xffff;
  frame[13] = check >> 8;
  frame[14] = check & 0xff;
  return frame;
}

test('base45 is that of RFC 9285 and goes there and back', () => {
  assert.equal(BASE45.length, 45);
  assert.equal(toBase45(new TextEncoder().encode('AB')), 'BB8');
  assert.equal(toBase45(new TextEncoder().encode('Hello!!')), '%69 VD92EX0');
  assert.equal(toBase45(new TextEncoder().encode('base-45')), 'UJCLQE7W581');
  assert.equal(new TextDecoder().decode(fromBase45('QED8WEX0')), 'ietf!');
  for (const length of [0, 1, 2, 3, 200, 201]) {
    const bytes = bytesOf(length, length + 1);
    assert.ok(sameBytes(fromBase45(toBase45(bytes)), bytes), `${length} bytes`);
  }
  assert.equal(fromBase45('A'), null, 'a length no bytes give');
  assert.equal(fromBase45('ab8'), null, 'a character outside the 45');
  assert.equal(fromBase45(':::'), null, 'a value past two bytes');
  assert.equal(fromBase45('::'), null, 'a value past one byte');
  assert.equal(fromBase45(null), null);
});

test('a frame as QR text reads back; other codes and later formats are told apart', () => {
  const frame = createEncoder(bytesOf(700, 6), MEDIUM).frame(1);
  const text = frameText(frame, FRAME.FORMAT);
  assert.match(text, /^FF1:[0-9A-Z $%*+\-./:]+$/, 'only characters of the QR alphanumeric mode');
  const back = readFrameText(text, FRAME.FORMAT);
  assert.equal(back.kind, 'frame');
  assert.ok(sameBytes(back.frame, frame));
  assert.deepEqual(readFrameText('FF2:' + text.slice(4), FRAME.FORMAT), { kind: 'newer', format: 2 });
  for (const other of ['https://example.com/', 'FF1:', 'FF1', '', 'FFX:ABC', 'FF0:ABC', 'GG1:' + text.slice(4), null, 42]) {
    assert.deepEqual(readFrameText(other, FRAME.FORMAT), { kind: 'foreign' }, String(other));
  }
  assert.deepEqual(readFrameText('FF1:abc', FRAME.FORMAT), { kind: 'damaged' }, 'this game\'s text, not whole');
  assert.deepEqual(readFrameText(text.slice(0, -1), FRAME.FORMAT), { kind: 'damaged' }, 'a length no bytes give');
});

test('the largest frame of each code size is the QR text length its version holds at level M', () => {
  // alphanumeric characters a QR code holds at error level M (ISO 18004, table 7)
  const capacity = { 10: 311, 15: 600, 20: 970 };
  for (const size of FRAME.SIZES) {
    const textLength = frame => frameText(new Uint8Array(frame), FRAME.FORMAT).length;
    const frameBytes = FRAME_HEADER_BYTES + size.blockBytes;
    assert.ok(textLength(frameBytes) <= capacity[size.qrVersion], `${size.id} fits version ${size.qrVersion}`);
    assert.ok(textLength(frameBytes + 1) > capacity[size.qrVersion], `${size.id} is the largest that fits`);
  }
  assert.ok(FRAME.SIZES.some(size => size.id === FRAME.SIZE_DEFAULT));
  assert.ok(FRAME.SPEEDS.includes(FRAME.SPEED_DEFAULT));
});
