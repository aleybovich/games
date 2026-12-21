// The two QR libraries, loaded when the export or the import is first opened, never at the start of the game
// (ARCHITECTURE 4.27). Classic scripts from the CDN that set a global; the service workers keep them for offline play.
import { LIBS } from './config.js';

const loading = new Map();

function addScript(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    // a plain tag, as index.html loads three.js: the service worker's saved copy answers it offline
    script.src = url;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error('could not load ' + url));
    };
    document.head.appendChild(script);
  });
}

/** Loads the script once and gives the global it sets. A failed load is tried again at the next call. */
function library(url, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (!loading.has(url)) {
    loading.set(url, addScript(url).catch(err => {
      loading.delete(url);
      throw err;
    }));
  }
  return loading.get(url).then(() => {
    if (!window[globalName]) throw new Error(globalName + ' is missing after ' + url);
    return window[globalName];
  });
}

/** Promise of the QR maker: qrcode(typeNumber, level) of qrcode-generator. */
export function loadQrMaker() {
  return library(LIBS.QR_MAKER, 'qrcode');
}

/** Promise of the QR reader: jsQR(rgba, width, height, options). */
export function loadQrReader() {
  return library(LIBS.QR_READER, 'jsQR');
}
