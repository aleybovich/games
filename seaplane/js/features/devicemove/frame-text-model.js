// A frame of the animated QR transfer as the text in its QR code (ARCHITECTURE 4.27). Pure.
//
// The text is 'FF' + the frame format digit + ':' + the frame's bytes in base45 (RFC 9285). Every character of base45
// is one of the 45 of the QR code's alphanumeric mode, which packs two characters in 11 bits: 2 bytes become 3
// characters, 16.5 bits, so the text costs 3 % more than raw bytes in byte mode. Unlike raw bytes, it reads back the
// same through every decoder: the browser's BarcodeDetector gives text only (and may change bytes it takes for a
// character set), jsQR gives text and bytes.

export const BASE45 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const PREFIX = 'FF';
const PREFIX_END = ':';
const PREFIX_LENGTH = PREFIX.length + 2;

const VALUE_OF = (() => {
  const map = new Map();
  for (let i = 0; i < BASE45.length; i++) map.set(BASE45[i], i);
  return map;
})();

/** Bytes (Uint8Array) as base45 text. */
export function toBase45(bytes) {
  let out = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    let n = bytes[i] * 256 + bytes[i + 1];
    const c = n % 45;
    n = (n - c) / 45;
    const d = n % 45;
    out += BASE45[c] + BASE45[d] + BASE45[(n - d) / 45];
  }
  if (bytes.length % 2) {
    const n = bytes[bytes.length - 1];
    out += BASE45[n % 45] + BASE45[Math.floor(n / 45)];
  }
  return out;
}

/** Base45 text as bytes, or null when it is not base45 (a bad character, a bad length, a value out of range). */
export function fromBase45(text) {
  if (typeof text !== 'string' || text.length % 3 === 1) return null;
  const out = new Uint8Array(Math.floor(text.length / 3) * 2 + (text.length % 3 === 2 ? 1 : 0));
  let o = 0;
  for (let i = 0; i < text.length; i += 3) {
    const group = text.slice(i, i + 3);
    let n = 0;
    for (let j = group.length - 1; j >= 0; j--) {
      const v = VALUE_OF.get(group[j]);
      if (v === undefined) return null;
      n = n * 45 + v;
    }
    if (group.length === 3) {
      if (n > 0xffff) return null;
      out[o++] = n >> 8;
      out[o++] = n & 0xff;
    } else {
      if (n > 0xff) return null;
      out[o++] = n;
    }
  }
  return out;
}

/** The QR text of a frame of format `format`. */
export function frameText(frame, format) {
  return PREFIX + format + PREFIX_END + toBase45(frame);
}

/**
 * What a QR text read by the camera is: { kind: 'frame', frame } (a frame of `format`), { kind: 'damaged' } (this
 * game's text, but not whole), { kind: 'newer', format } (a frame of a later format: the other device runs a newer
 * game), or { kind: 'foreign' } (any other QR code).
 */
export function readFrameText(text, format) {
  if (typeof text !== 'string' || text.length <= PREFIX_LENGTH || text.slice(0, PREFIX.length) !== PREFIX) return { kind: 'foreign' };
  const digit = Number(text[PREFIX.length]);
  if (!Number.isInteger(digit) || text[PREFIX.length + 1] !== PREFIX_END) return { kind: 'foreign' };
  if (digit > format) return { kind: 'newer', format: digit };
  if (digit !== format) return { kind: 'foreign' };
  const frame = fromBase45(text.slice(PREFIX_LENGTH));
  return frame ? { kind: 'frame', frame } : { kind: 'damaged' };
}
