// Installable app: service worker registration, updates, and the Install button on the title screen.
import { game } from './game/state.js';
import { iosInstallSteps } from './model/install.js';

/** Which version runs, for the bottom of the menu: the saved version's id, 'hub …' when the games page's worker
 * serves the game, or 'not saved' (a first visit, or a page that cannot keep an offline copy). */
let running = 'not saved';
export const runningVersion = () => running;

/** `showSteps(help)`: shows an iPhone's own way of adding the game to the Home Screen. */
export function initPwa(showSteps) {
  // an embedded frame gets no offline copy: it has no worker file to fetch, and some refuse the API outright
  let canWork = false;
  try { canWork = 'serviceWorker' in navigator && !!navigator.serviceWorker && location.protocol !== 'file:' && window.top === window.self; } catch (error) { canWork = false; }
  if (canWork) {
    const sw = navigator.serviceWorker;
    // served by the games page's worker the whole game is saved already: a second copy would only take room
    const hubWorkerUrl = new URL('../sw.js', location.href).href;
    const register = () => {
      if (sw.controller && sw.controller.scriptURL === hubWorkerUrl) return;
      try { sw.register('sw.js').catch(error => console.warn('Service worker not registered:', error.message)); } catch (error) { /* refused outright */ }
    };
    // boot.js brings the game in late: the page's own load event is mostly over by now
    if (document.readyState === 'complete') register();
    else addEventListener('load', register);
    // A new version took over while this page was open: load it, unless a flight is under way.
    // Not on a first visit, and not when the games hub's worker served the page.
    const ownWorkerUrl = new URL('sw.js', location.href).href;
    const servedByOwnWorker = !!sw.controller && sw.controller.scriptURL === ownWorkerUrl;
    let reloading = false;
    sw.addEventListener('message', event => {
      const version = event.data && event.data.version;
      if (typeof version === 'string') running = version.replace(/^shahedhunter-/, '').replace(/^games-hub-/, 'hub ');
    });
    const ask = () => { if (sw.controller) sw.controller.postMessage('version'); };
    ask(); sw.addEventListener('controllerchange', ask);
    sw.addEventListener('controllerchange', () => {
      if (!servedByOwnWorker || reloading || game.mode !== 'title') return;
      reloading = true;
      location.reload();
    });
  }
  let deferred = null;
  const button = document.getElementById('tInstall');
  addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferred = event; button.hidden = false; });
  // An iPhone never raises that prompt: the button is in the browser's Share menu, so the game says where.
  let framed = true;
  try { framed = window.top !== window.self; } catch (error) { framed = true; }
  const standalone = navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  const help = iosInstallSteps({ userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints, standalone, framed });
  if (help) { button.textContent = 'Add to Home Screen'; button.hidden = false; }
  button.addEventListener('click', async () => {
    if (!deferred) { if (help && showSteps) showSteps(help); return; }
    button.hidden = true;
    deferred.prompt();
    try { await deferred.userChoice; } catch (error) { /* dismissed */ }
    deferred = null;
  });
  addEventListener('appinstalled', () => { button.hidden = true; deferred = null; });
}
