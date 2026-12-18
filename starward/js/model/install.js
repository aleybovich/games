// How to put the game on an iPhone's Home Screen. iOS has no install prompt a page can raise, so the game can only
// say where the button is. Pure.

/**
 * The steps for this browser, or null when there is nothing to say: not an iPhone or iPad, already running from the
 * Home Screen, or shown inside another page (an embedded frame cannot be installed).
 * `env`: { userAgent, platform, maxTouchPoints, standalone, framed }.
 */
export function iosInstallSteps(env) {
  const agent = env.userAgent || '';
  // an iPad says it is a Mac, but a Mac has no touch screen
  const ios = /iPhone|iPad|iPod/.test(agent) || (env.platform === 'MacIntel' && env.maxTouchPoints > 1);
  if (!ios || env.standalone || env.framed) return null;
  const done = 'Tap <b>Add</b>. Starward is now an icon on your Home Screen: it opens full screen, and plays with no internet once it has been opened there one time while online.';
  const viaSafari = 'If <b>Add to Home Screen</b> is not in the list, open this page in Safari and do the same there.';
  if (/CriOS/.test(agent)) return {
    browser: 'Chrome',
    steps: ['Tap the <b>Share</b> button at the right end of the address bar: a square with an arrow pointing up.', 'Scroll down the list and tap <b>Add to Home Screen</b>.', done],
    note: viaSafari,
  };
  if (/FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(agent)) return {
    browser: 'this browser',
    steps: ['Open the browser\'s menu and tap <b>Share</b>.', 'Scroll down the list and tap <b>Add to Home Screen</b>.', done],
    note: viaSafari,
  };
  return {
    browser: 'Safari',
    steps: ['Tap the <b>Share</b> button: a square with an arrow pointing up, in the toolbar or under the <b>•••</b> button.', 'Scroll down the list and tap <b>Add to Home Screen</b>.', done],
    note: '',
  };
}
