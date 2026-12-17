// What is remembered between visits, kept in this browser only.
const KEY = 'glasswright.v1';
/** Levels past the furthest finished one that may be played, so one hard level never blocks the way. */
export const OPEN_AHEAD = 3;

const fresh = () => ({ solved: {}, last: 1, sound: true, progress: null });

export function loadStore() {
  const data = fresh();
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (kept && typeof kept === 'object') {
      if (kept.solved && typeof kept.solved === 'object') data.solved = kept.solved;
      if (Number.isInteger(kept.last) && kept.last > 0) data.last = kept.last;
      if (typeof kept.sound === 'boolean') data.sound = kept.sound;
      if (kept.progress && Number.isInteger(kept.progress.level) && Array.isArray(kept.progress.spots)) data.progress = kept.progress;
    }
  } catch (error) {
    // private mode or damaged data: start fresh
  }
  return data;
}

export function saveStore(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (error) {
    // nowhere to save: the game still plays
  }
}

/** The highest level finished so far, 0 when none. */
export function furthest(data) {
  let best = 0;
  for (const key of Object.keys(data.solved)) best = Math.max(best, Number(key) || 0);
  return best;
}

export const isOpen = (data, level) => level >= 1 && level <= furthest(data) + OPEN_AHEAD;
