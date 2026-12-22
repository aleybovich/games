// Moving the progress to another device (ARCHITECTURE 4.27): what an export carries and how it is packed
// (payload-model.js), and the receiving side from QR texts to the payload (receiver-model.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  APP_LEVEL, DEVICE_SETTING_KEYS, FRAME, LIMITS, LOGBOOK, PACKING, PAYLOAD_FORMAT, PROGRESS_KEYS, RULE_SETTING_KEYS,
} from '../../js/features/devicemove/config.js';
import { createEncoder } from '../../js/features/devicemove/fountain-model.js';
import { frameText } from '../../js/features/devicemove/frame-text-model.js';
import {
  collectKeys, hasProgress, movedKeys, packExport, packPayload, payloadObject, readPayload, unpackPayload, validValue,
} from '../../js/features/devicemove/payload-model.js';
import { createReceiver } from '../../js/features/devicemove/receiver-model.js';
import { trimSavedLog } from '../../js/features/flightlog/logbook-model.js';
import { heavySave, lightSave } from './helpers/heavy-save.js';

/** What the browser's CompressionStream('deflate-raw') does. */
const deflate = async bytes => new Uint8Array(zlib.deflateRawSync(bytes));
const inflate = async (bytes, maxBytes) => new Uint8Array(zlib.inflateRawSync(bytes, { maxOutputLength: maxBytes }));
const noDeflate = async () => null;
const AT = Date.UTC(2026, 11, 21, 9);

test('the keys that move: the progress and the rules of play, never a setting of the device', () => {
  const moved = movedKeys();
  assert.deepEqual(moved, PROGRESS_KEYS.concat(RULE_SETTING_KEYS));
  assert.equal(new Set(moved).size, moved.length);
  for (const key of DEVICE_SETTING_KEYS.concat(['session', 'map', 'mapr', 'mappos', 'mapsize', 'traffic', 'task', 'perf', 'backup'])) {
    assert.ok(!moved.includes(key), `${key} stays on the device`);
  }
  for (const key of RULE_SETTING_KEYS) assert.match(key, /^set\./);
});

test('a value moves only when it is of the kind its key holds', () => {
  assert.ok(validValue('career', { v: 1 }));
  assert.ok(!validValue('career', [1]));
  assert.ok(!validValue('career', null));
  assert.ok(!validValue('career', 'text'));
  assert.ok(validValue('best.rings', 71.4));
  assert.ok(!validValue('best.rings', -1));
  assert.ok(!validValue('best.rings', { v: 1 }));
  assert.ok(validValue('set.wind', 'real'));
  assert.ok(validValue('set.wind', false));
  assert.ok(!validValue('set.wind', { a: 1 }));
  assert.ok(!validValue('set.wind', NaN));
  assert.ok(!validValue('q', 'low'), 'a key that does not move');
  assert.ok(!validValue('set.textSize', 'medium'));
});

test('collecting takes the moved keys the store holds and nothing else', () => {
  const stored = Object.assign({}, heavySave(), { q: 'low', ctl: 'tilt', 'set.textSize': 'medium', session: { v: 1 }, traffic: { v: 1 }, 'set.waves': null });
  const keys = collectKeys(key => stored[key]);
  assert.deepEqual(Object.keys(keys).sort(), Object.keys(heavySave()).filter(key => key !== 'set.waves').sort());
  assert.deepEqual(collectKeys(() => undefined), {}, 'a device with nothing saved');
  assert.equal(hasProgress(keys), true);
  assert.equal(hasProgress({ 'set.wind': 'real' }), false, 'settings alone are no progress');
  assert.equal(hasProgress({}), false);
});

test('a payload goes there and back, packed with deflate or plain', async () => {
  const keys = lightSave();
  const object = payloadObject(keys, AT);
  assert.deepEqual(object, { f: PAYLOAD_FORMAT, app: APP_LEVEL, at: AT, keys });
  const packed = await packPayload(object, deflate);
  assert.equal(packed[0], PACKING.DEFLATE_RAW);
  assert.deepEqual(await unpackPayload(packed, inflate), object);
  const plain = await packPayload(object, noDeflate);
  assert.equal(plain[0], PACKING.PLAIN);
  assert.ok(plain.length > packed.length);
  assert.deepEqual(await unpackPayload(plain, inflate), object);
  assert.deepEqual(readPayload(await unpackPayload(packed, inflate)), { keys, at: AT });
});

test('bytes that are no export unpack to nothing', async () => {
  const packed = await packPayload(payloadObject(lightSave(), AT), deflate);
  assert.equal(await unpackPayload(packed.subarray(0, packed.length - 9), inflate), null, 'cut short');
  assert.equal(await unpackPayload(Uint8Array.of(7, 1, 2, 3), inflate), null, 'an unknown packing');
  assert.equal(await unpackPayload(Uint8Array.of(PACKING.PLAIN, 0x7b, 0x7b), inflate), null, 'not JSON');
  assert.equal(await unpackPayload(Uint8Array.of(PACKING.PLAIN, 0x5b, 0x5d), inflate), null, 'JSON, but a list');
  assert.equal(await unpackPayload(Uint8Array.of(PACKING.PLAIN, 0xff, 0xfe), inflate), null, 'not UTF-8');
  assert.equal(await unpackPayload(Uint8Array.of(PACKING.PLAIN), inflate), null);
  assert.equal(await unpackPayload('text', inflate), null);
  // more than a receiver unpacks: 2 MB of zeros deflate to 2 KB
  const bomb = new Uint8Array(zlib.deflateRawSync(Buffer.alloc(2 * LIMITS.MAX_UNPACKED_BYTES, 0x20)));
  assert.ok(bomb.length < 4096);
  const packedBomb = new Uint8Array(bomb.length + 1);
  packedBomb[0] = PACKING.DEFLATE_RAW;
  packedBomb.set(bomb, 1);
  assert.equal(await unpackPayload(packedBomb, inflate), null, 'refused past the limit');
});

test('an export of a newer game is refused; what is no export is told apart', () => {
  const keys = lightSave();
  assert.deepEqual(readPayload({ f: PAYLOAD_FORMAT + 1, app: APP_LEVEL, at: AT, keys }), { error: 'newer' }, 'a later payload format');
  assert.deepEqual(readPayload({ f: PAYLOAD_FORMAT, app: APP_LEVEL + 1, at: AT, keys }), { error: 'newer' }, 'a later save level');
  assert.deepEqual(readPayload({ f: PAYLOAD_FORMAT, app: APP_LEVEL - 1, at: AT, keys }), { keys, at: AT }, 'an older game is welcome');
  assert.deepEqual(readPayload({ f: PAYLOAD_FORMAT, at: AT, keys }), { keys, at: AT }, 'no level given');
  for (const other of [null, [], 'x', {}, { f: 1 }, { f: 1, keys: [] }, { f: 0, keys }, { f: 'a', keys }, { f: 1, keys: {} }, { f: 1, keys: { q: 'low' } }, { f: 1, keys: { 'set.wind': 'real' } }]) {
    assert.deepEqual(readPayload(other), { error: 'format' }, JSON.stringify(other));
  }
});

test('reading keeps only the keys this game moves, each of the right kind', () => {
  const keys = Object.assign({}, lightSave(), { 'set.wind': 'real' });
  const sent = Object.assign({}, keys, {
    q: 'high', ctl: 'tilt', 'set.textSize': 'medium', session: { v: 1 }, backup: { v: 1, keys: {} }, landmarks: 'text', 'best.rings': 'fast',
    'set.waves': { deep: true }, somethingNew: { v: 9 },
  });
  assert.deepEqual(readPayload({ f: 1, app: APP_LEVEL, at: AT, keys: sent }), { keys, at: AT });
  assert.equal(readPayload({ f: 1, keys: lightSave(), at: 'soon' }).at, 0);
});

test('sizes of a realistic heavy save: the whole logbook is over the budget, so its newest entries go', async () => {
  const keys = heavySave();
  const rawBytes = JSON.stringify(keys).length;
  const whole = await packPayload(payloadObject(keys, AT), deflate);
  assert.ok(whole.length > LOGBOOK.BUDGET_BYTES, `the whole save packs to ${whole.length} bytes`);
  const sent = await packExport(keys, AT, deflate, trimSavedLog);
  assert.equal(sent.entries, LOGBOOK.KEEP_ENTRIES);
  assert.equal(sent.entriesLeft, keys.flightlog.entries.length - LOGBOOK.KEEP_ENTRIES);
  assert.ok(sent.bytes.length < whole.length && sent.bytes.length <= LIMITS.MAX_PACKED_BYTES);
  const back = readPayload(await unpackPayload(sent.bytes, inflate));
  assert.deepEqual(back.keys.flightlog.totals, keys.flightlog.totals, 'the totals are exact');
  assert.deepEqual(back.keys.flightlog.entries, keys.flightlog.entries.slice(-LOGBOOK.KEEP_ENTRIES), 'the newest entries');
  assert.deepEqual(back.keys.career, keys.career, 'the career is whole');
  assert.deepEqual(back.keys.landmarks, keys.landmarks);
  const report = FRAME.SIZES.map(size => `${size.label} ${createEncoder(sent.bytes, size.blockBytes).k}`).join(', ');
  const noLog = await packPayload(payloadObject(Object.assign({}, keys, { flightlog: trimSavedLog(keys.flightlog, 0) }), AT), deflate);
  console.log(`heavy save: ${rawBytes} bytes of JSON; packed whole ${whole.length}; sent (newest ${sent.entries} logbook entries) ${sent.bytes.length}; `
    + `with no entries ${noLog.length}; frames K by code size: ${report}`);
});

test('a save within the budget goes whole; without the flight log feature nothing is cut', async () => {
  const light = await packExport(lightSave(), AT, deflate, trimSavedLog);
  assert.deepEqual([light.entries, light.entriesLeft], [3, 0]);
  assert.ok(light.bytes.length < LOGBOOK.BUDGET_BYTES);
  const medium = heavySave({ logEntries: 40 });
  const sent = await packExport(medium, AT, deflate, trimSavedLog);
  assert.deepEqual([sent.entries, sent.entriesLeft], [40, 0], 'fewer entries than the cut keeps: nothing to cut');
  const whole = await packExport(heavySave(), AT, deflate, null);
  assert.deepEqual([whole.entries, whole.entriesLeft], [200, 0]);
  console.log(`light save: ${light.bytes.length} bytes packed; heavy save with 40 entries: ${sent.bytes.length}`);
});

test('a save larger than a receiver accepts is not sent', async () => {
  const keys = heavySave();
  keys.career.junk = Array.from({ length: 30000 }, (unused, i) => (i * 2654435761) % 4294967296);
  assert.deepEqual(await packExport(keys, AT, deflate, trimSavedLog), { error: 'size' });
});

test('the receiver: QR texts in, progress out, then the payload', async () => {
  const sent = await packExport(heavySave(), AT, deflate, trimSavedLog);
  const encoder = createEncoder(sent.bytes, FRAME.SIZES[1].blockBytes);
  const receiver = createReceiver();
  assert.deepEqual(receiver.progress(), { have: 0, need: 0, fraction: 0 });
  assert.deepEqual(receiver.read('https://example.com/menu'), { kind: 'foreign' });
  assert.deepEqual(receiver.read('FF9:ABC'), { kind: 'newer' });
  const text = seed => frameText(encoder.frame(seed), FRAME.FORMAT);
  assert.deepEqual(receiver.read(text(4)), { kind: 'frame', fresh: true });
  assert.deepEqual(receiver.read(text(4)), { kind: 'frame', fresh: false }, 'the same frame again');
  assert.deepEqual(receiver.read(text(4).slice(0, -3)), { kind: 'frame', fresh: false }, 'a frame cut short is a bad read, not a foreign code');
  assert.deepEqual(receiver.progress(), { have: 1, need: encoder.k, fraction: 1 / encoder.k });
  let done = null;
  for (let seed = encoder.k + 3; !done; seed += 2) {
    const result = receiver.read(text(seed));
    if (result.kind === 'done') done = result;
  }
  assert.equal(receiver.progress().fraction, 1);
  const back = readPayload(await unpackPayload(done.payload, inflate));
  assert.deepEqual(back.keys.career, heavySave().career);
});
