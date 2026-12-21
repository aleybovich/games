// Keeps the screen on while the export shows its code (the Screen Wake Lock API, where the browser has it).

/** -> { on(), off() }. The lock is taken again when the page comes back to the front (the browser drops it when hidden). */
export function createWakeLock() {
  let wanted = false;
  let lock = null;

  async function take() {
    if (!wanted || lock || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    try {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
      if (!wanted) release();
    } catch (err) {
      lock = null; // not allowed (battery saver): the screen follows the device's own setting
    }
  }

  function release() {
    if (lock) lock.release().catch(() => {});
    lock = null;
  }

  document.addEventListener('visibilitychange', take);
  return {
    on() {
      wanted = true;
      take();
    },
    off() {
      wanted = false;
      release();
    },
  };
}
