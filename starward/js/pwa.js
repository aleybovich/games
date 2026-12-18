// Installable app: service worker registration, updates, and the Install button on the title screen.
import { game } from './game/state.js';

export function initPwa() {
  // an embedded frame gets no offline copy: it has no worker file to fetch, and some refuse the API outright
  let canWork = false;
  try { canWork = 'serviceWorker' in navigator && !!navigator.serviceWorker && location.protocol !== 'file:' && window.top === window.self; } catch (error) { canWork = false; }
  if (canWork) {
    addEventListener('load', () => {
      try { navigator.serviceWorker.register('sw.js').catch(error => console.warn('Service worker not registered:', error.message)); } catch (error) { /* refused outright */ }
    });
    // A new version took over while this page was open: load it, unless a flight is under way.
    // Not on a first visit, and not when the games hub's worker served the page.
    const sw = navigator.serviceWorker;
    const ownWorkerUrl = new URL('sw.js', location.href).href;
    const servedByOwnWorker = !!sw.controller && sw.controller.scriptURL === ownWorkerUrl;
    let reloading = false;
    sw.addEventListener('controllerchange', () => {
      if (!servedByOwnWorker || reloading || game.mode !== 'title') return;
      reloading = true;
      location.reload();
    });
  }
  let deferred = null;
  const button = document.getElementById('tInstall');
  addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferred = event; button.hidden = false; });
  button.addEventListener('click', async () => {
    if (!deferred) return;
    button.hidden = true;
    deferred.prompt();
    try { await deferred.userChoice; } catch (error) { /* dismissed */ }
    deferred = null;
  });
  addEventListener('appinstalled', () => { button.hidden = true; deferred = null; });
}
