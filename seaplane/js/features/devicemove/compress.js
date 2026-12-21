// Packing bytes with the browser's own deflate (CompressionStream 'deflate-raw'): no library (ARCHITECTURE 4.27).
const FORMAT = 'deflate-raw';

function join(chunks, total) {
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** Sends bytes through a stream and collects what comes out; rejects when that is more than maxBytes. */
async function through(stream, bytes, maxBytes) {
  const writer = stream.writable.getWriter();
  // a failure of the write shows as a failure of the read below
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      reader.cancel().catch(() => {});
      throw new RangeError('more than ' + maxBytes + ' bytes');
    }
    chunks.push(value);
  }
  return join(chunks, total);
}

/** Promise of the deflate-raw bytes, or of null when this browser cannot compress. */
export async function deflateRaw(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  try {
    return await through(new CompressionStream(FORMAT), bytes, Infinity);
  } catch (err) {
    return null;
  }
}

/** Promise of the bytes unpacked; rejected for bad data, more than maxBytes, or a browser that cannot unpack. */
export async function inflateRaw(bytes, maxBytes) {
  if (typeof DecompressionStream !== 'function') throw new Error('this browser cannot unpack');
  return through(new DecompressionStream(FORMAT), bytes, maxBytes);
}
