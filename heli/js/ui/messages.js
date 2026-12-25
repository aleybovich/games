// The message log, the big banner, and the full-screen flash. All driven by bus news (`msg`, `banner`, `flash`).
// Where the log sits and how tall it may grow comes from the flight layout (ui/hud.js: refreshLayout sets its
// left, top, width and max-height), so messages never run down into the middle of the view.
import { $ } from './dom.js';
import { on } from '../game/bus.js';

const MAX_LINES = 4;
const LINE_SECONDS = 4.5;
const RADIO_SECONDS = 7;            // someone speaking takes longer to read
const FADE_MS = 600;
const BANNER_MS = 3200;
let bannerTimer = 0;

/** Drops the oldest lines until the log fits its box (a long radio call wraps onto several rows). */
function trim(log) {
  while (log.children.length > MAX_LINES) log.removeChild(log.firstChild);
  const room = parseFloat(log.style.maxHeight) || 0;
  while (room > 0 && log.children.length > 1 && log.scrollHeight > room + 1) log.removeChild(log.firstChild);
}

export function initMessages() {
  const log = $('#log');
  on('msg', (text, kind) => {
    const line = document.createElement('div');
    line.className = 'm ' + (kind || '');
    line.textContent = text;
    log.appendChild(line);
    trim(log);
    const stay = (kind === 'radio' ? RADIO_SECONDS : LINE_SECONDS) * 1000;
    setTimeout(() => line.classList.add('out'), stay);
    setTimeout(() => line.remove(), stay + FADE_MS);
  });
  on('banner', (title, sub) => {
    $('#bnT').textContent = title;
    $('#bnS').textContent = sub || '';
    const banner = $('#banner');
    banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => banner.classList.remove('show'), BANNER_MS);
  });
  on('flash', (css, opacity) => {
    const flash = $('#flash');
    flash.style.transition = 'none';
    flash.style.background = css;
    flash.style.opacity = opacity;
    requestAnimationFrame(() => {
      flash.style.transition = 'opacity .45s';
      flash.style.opacity = 0;
    });
  });
  // leaving the flight screen clears what was said there
  on('mode', mode => {
    if (mode === 'flight' || mode === 'replay') return;
    while (log.firstChild) log.removeChild(log.firstChild);
    $('#banner').classList.remove('show');
  });
}
