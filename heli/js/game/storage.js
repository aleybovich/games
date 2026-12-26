// Where saves and settings live. The browser's own storage when it is allowed, memory when it is not
// (private windows and embedded frames can refuse it), so the game plays either way.

function browserStorage() {
  try {
    const store = globalThis.localStorage;
    const probe = 'shahedhunter.probe';
    store.setItem(probe, '1'); store.removeItem(probe);
    return store;
  } catch (error) { return null; }
}

function memoryStorage() {
  const kept = new Map();
  return {
    getItem: key => (kept.has(key) ? kept.get(key) : null),
    setItem: (key, value) => { kept.set(key, String(value)); },
    removeItem: key => { kept.delete(key); },
  };
}

const browsers = browserStorage();
export const storage = browsers || memoryStorage();
/** False where nothing outlives the page: what is "saved" is gone when it starts again. */
export const lasting = !!browsers;
