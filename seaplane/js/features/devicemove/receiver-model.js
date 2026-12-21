// The receiving side of the animated QR transfer (ARCHITECTURE 4.27): the texts the camera reads, one after another,
// turned into progress and at last into the payload. Pure: the camera and the QR reader are the view's.
import { FRAME, LIMITS } from './config.js';
import { createDecoder } from './fountain-model.js';
import { readFrameText } from './frame-text-model.js';

const DECODER_LIMITS = { maxBytes: LIMITS.MAX_PACKED_BYTES, maxBlocks: LIMITS.MAX_BLOCKS, switchAfter: LIMITS.SWITCH_AFTER };

/**
 * -> { read(text) -> result, progress() -> { have, need, fraction } }.
 * read(text) result: { kind } with kind
 *   'foreign'  a QR code that is not of this game
 *   'newer'    a frame of a later format: the other device runs a newer game (the reading should stop)
 *   'frame'    a frame of the export: also { fresh } (true when it brought the transfer nearer)
 *   'corrupt'  the frames did not add up to the export: the reading started again by itself
 *   'done'     everything is read: also { payload } (Uint8Array)
 */
export function createReceiver() {
  const decoder = createDecoder(DECODER_LIMITS);

  function read(text) {
    const seen = readFrameText(text, FRAME.FORMAT);
    // this game's text with a damaged frame in it is a bad read of the right code, not a foreign code
    if (seen.kind === 'damaged') return { kind: 'frame', fresh: false };
    if (seen.kind !== 'frame') return { kind: seen.kind };
    const result = decoder.add(seen.frame);
    if (result.status === 'done') return { kind: 'done', payload: result.payload };
    if (result.status === 'corrupt') return { kind: 'corrupt' };
    return { kind: 'frame', fresh: result.status === 'useful' };
  }

  function progress() {
    const state = decoder.progress();
    return { have: state.have, need: state.need, fraction: state.need ? state.have / state.need : 0 };
  }

  return { read, progress };
}
