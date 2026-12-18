// The message log, the big banner, and the full-screen flash. All driven by bus events.
import { $ } from './dom.js';
import { on } from '../game/bus.js';

const MAX_LINES = 4;
const LINE_SECONDS = 3.8;
let bannerTimer = 0;

export function initMessages() {
  const log = $('#log');
  on('msg', (text, kind) => {
    const line = document.createElement('div');
    line.className = 'm ' + (kind || '');
    line.textContent = text;
    log.appendChild(line);
    while (log.children.length > MAX_LINES) log.removeChild(log.firstChild);
    setTimeout(() => line.classList.add('out'), LINE_SECONDS * 1000);
    setTimeout(() => line.remove(), LINE_SECONDS * 1000 + 600);
  });
  on('banner', (title, sub) => {
    $('#bnT').textContent = title;
    $('#bnS').textContent = sub || '';
    const el = $('#banner');
    el.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => el.classList.remove('show'), 3200);
  });
  on('flash', (css, opacity) => {
    const el = $('#flash');
    el.style.transition = 'none';
    el.style.background = css;
    el.style.opacity = opacity;
    requestAnimationFrame(() => { el.style.transition = 'opacity .45s'; el.style.opacity = 0; });
  });
}
