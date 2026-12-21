// What an export carries (ARCHITECTURE 4.27): the progress keys and the rules-of-play settings of the store, as one
// object { f, app, at, keys }, packed to bytes. Pure: the compression functions are passed in.
//
// The bytes: one byte that says how the rest is packed (PACKING), then the JSON text in UTF-8, plain or deflate-raw.
// The receiver keeps only the keys it knows, each with a value of the right kind; the owners' restore functions clean
// the inside of each value when the game starts, as they do with every save.
import { APP_LEVEL, LIMITS, LOGBOOK, PACKING, PAYLOAD_FORMAT, PROGRESS_KEYS, RULE_SETTING_KEYS } from './config.js';

const LOGBOOK_KEY = 'flightlog';
const NUMBER_KEYS = ['best.rings'];
const SETTING_KINDS = ['string', 'boolean', 'number'];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** The store keys an export moves: the progress, then the rules of play. */
export function movedKeys() {
  return PROGRESS_KEYS.concat(RULE_SETTING_KEYS);
}

/** Is `value` of the kind `key` holds? A record for the progress, a time for a best time, a plain value for a setting. */
export function validValue(key, value) {
  if (NUMBER_KEYS.indexOf(key) >= 0) return Number.isFinite(value) && value > 0;
  if (PROGRESS_KEYS.indexOf(key) >= 0) return isPlainObject(value);
  if (RULE_SETTING_KEYS.indexOf(key) < 0) return false;
  return SETTING_KINDS.indexOf(typeof value) >= 0 && (typeof value !== 'number' || Number.isFinite(value));
}

/** The moved keys the store holds, with their values: read(key) gives the value, or undefined when there is none. */
export function collectKeys(read) {
  const keys = {};
  for (const key of movedKeys()) {
    const value = read(key);
    if (validValue(key, value)) keys[key] = value;
  }
  return keys;
}

/** Do the keys hold any progress (not only settings)? An export with none is not sent, and not taken. */
export function hasProgress(keys) {
  return PROGRESS_KEYS.some(key => Object.prototype.hasOwnProperty.call(keys, key));
}

/** The object an export sends: its format, the save level of this game, the time (ms since 1970) and the keys. */
export function payloadObject(keys, at) {
  return { f: PAYLOAD_FORMAT, app: APP_LEVEL, at, keys };
}

function withPacking(packing, body) {
  const out = new Uint8Array(body.length + 1);
  out[0] = packing;
  out.set(body, 1);
  return out;
}

/**
 * The payload object as bytes. deflate(bytes) -> Promise of the deflate-raw bytes, or of null when this browser cannot
 * compress (the JSON then goes plain).
 */
export async function packPayload(object, deflate) {
  const json = new TextEncoder().encode(JSON.stringify(object));
  const packed = await deflate(json);
  if (packed && packed.length < json.length) return withPacking(PACKING.DEFLATE_RAW, packed);
  return withPacking(PACKING.PLAIN, json);
}

function logbookEntries(keys) {
  const log = keys[LOGBOOK_KEY];
  return log && Array.isArray(log.entries) ? log.entries.length : 0;
}

/**
 * The bytes of an export of `keys`. The whole logbook goes while the bytes stay within LOGBOOK.BUDGET_BYTES; else
 * trimLogbook(saved, keep) (the flight log's own, which keeps the totals exact) cuts it to the newest
 * LOGBOOK.KEEP_ENTRIES entries. -> { bytes, entries (sent), entriesLeft (not sent) }, or { error: 'size' } when even
 * that is more than a receiver accepts.
 */
export async function packExport(keys, at, deflate, trimLogbook) {
  const all = logbookEntries(keys);
  let sent = keys;
  let bytes = await packPayload(payloadObject(sent, at), deflate);
  if (bytes.length > LOGBOOK.BUDGET_BYTES && trimLogbook && all > LOGBOOK.KEEP_ENTRIES) {
    sent = Object.assign({}, keys, { [LOGBOOK_KEY]: trimLogbook(keys[LOGBOOK_KEY], LOGBOOK.KEEP_ENTRIES) });
    bytes = await packPayload(payloadObject(sent, at), deflate);
  }
  if (bytes.length > LIMITS.MAX_PACKED_BYTES) return { error: 'size' };
  const entries = logbookEntries(sent);
  return { bytes, entries, entriesLeft: all - entries };
}

/**
 * The payload object from received bytes, or null (an unknown packing, bytes that do not unpack, text that is no
 * JSON object). inflate(bytes, maxBytes) -> Promise of the bytes, rejected for bad data or more than maxBytes.
 */
export async function unpackPayload(bytes, inflate) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 2) return null;
  const body = bytes.subarray(1);
  try {
    const json = bytes[0] === PACKING.DEFLATE_RAW ? await inflate(body, LIMITS.MAX_UNPACKED_BYTES) : bytes[0] === PACKING.PLAIN ? body : null;
    if (!json || json.length > LIMITS.MAX_UNPACKED_BYTES) return null;
    const object = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
    return isPlainObject(object) ? object : null;
  } catch (err) {
    return null;
  }
}

function knownKeys(saved) {
  const keys = {};
  for (const key of movedKeys()) {
    if (Object.prototype.hasOwnProperty.call(saved, key) && validValue(key, saved[key])) keys[key] = saved[key];
  }
  return keys;
}

/**
 * What a payload object is to this game: { keys, at } (only the keys this game moves, each of the right kind), or
 * { error }: 'format' (not an export, or one with no progress in it), 'newer' (made by a game that saves more than
 * this one knows: update this device first).
 */
export function readPayload(object) {
  if (!isPlainObject(object) || !Number.isInteger(object.f) || object.f < 1 || !isPlainObject(object.keys)) return { error: 'format' };
  if (object.f > PAYLOAD_FORMAT || (Number.isFinite(object.app) && object.app > APP_LEVEL)) return { error: 'newer' };
  const keys = knownKeys(object.keys);
  if (!hasProgress(keys)) return { error: 'format' };
  return { keys, at: Number.isFinite(object.at) ? object.at : 0 };
}
