// The lesson's messages: one short line at a time, each shown long enough to read, in order. Pure.
//
// Narration and the phase's instructions are queued and all get said; corrections are only offered:
// one is shown when nothing else is, after a quiet gap, and not again within its repeat time.
// Times are simulated seconds (the task clock), so a paused flight pauses the messages too.

/** How long a message stays (s): MIN_S plus PER_CHAR_S per character, at most MAX_S. */
export function readingTimeS(text, cfg) {
  return Math.min(cfg.MAX_S, Math.max(cfg.MIN_S, cfg.MIN_S + text.length * cfg.PER_CHAR_S));
}

export function createCaptions() {
  return {
    /** the message showing: { id, text, kind, startS, endS }, or null */
    current: null,
    queue: [],
    /** when each message id was last shown (s) */
    lastShownS: {},
    /** when the screen last went quiet (s) */
    quietSinceS: -Infinity,
    /** counts every message shown: the view redraws when it changes */
    serial: 0,
  };
}

/** Forgets everything (a rewind, a restart): nothing showing, nothing waiting. */
export function resetCaptions(state) {
  state.current = null;
  state.queue.length = 0;
  state.lastShownS = {};
  state.quietSinceS = -Infinity;
  return state;
}

function show(state, message, nowS, cfg) {
  state.current = { id: message.id, text: message.text, kind: message.kind || 'say', startS: nowS, endS: nowS + readingTimeS(message.text, cfg) };
  state.lastShownS[message.id] = nowS;
  state.serial++;
}

function isWaitingOrShowing(state, id) {
  if (state.current && state.current.id === id) return true;
  return state.queue.some(message => message.id === id);
}

/** Queues a message that must be said ({ id, text, kind }); the oldest waiting one goes when the queue is full. */
export function queueMessage(state, message, nowS, cfg) {
  if (isWaitingOrShowing(state, message.id)) return false;
  state.queue.push(message);
  while (state.queue.length > cfg.QUEUE_MAX) state.queue.shift();
  tickCaptions(state, nowS, cfg);
  return true;
}

/** Shows a message at once, dropping whatever was showing or waiting ("You have control"). */
export function interruptWith(state, message, nowS, cfg) {
  state.queue.length = 0;
  show(state, message, nowS, cfg);
}

/**
 * Offers a correction: shown only when the screen has been quiet for gapS, nothing is waiting, and the same
 * id was not shown within repeatS. Returns whether it was shown.
 */
export function offerMessage(state, message, nowS, gapS, repeatS, cfg) {
  if (state.current || state.queue.length) return false;
  if (nowS - state.quietSinceS < gapS) return false;
  const last = state.lastShownS[message.id];
  if (last != null && nowS - last < repeatS) return false;
  show(state, message, nowS, cfg);
  return true;
}

/**
 * Moves time on: the message showing goes when its time is up, or early (after READ_S) when another waits;
 * then the next waiting one shows. Returns the message showing, or null.
 */
export function tickCaptions(state, nowS, cfg) {
  const current = state.current;
  if (current && nowS < current.startS) resetCaptions(state); // the clock went back (a rewind)
  if (state.current) {
    const due = nowS >= state.current.endS || (state.queue.length > 0 && nowS >= state.current.startS + cfg.READ_S);
    if (due) {
      state.current = null;
      state.quietSinceS = nowS;
    }
  }
  if (!state.current && state.queue.length) show(state, state.queue.shift(), nowS, cfg);
  return state.current;
}
