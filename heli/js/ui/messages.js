// The line of messages, the big banner, and the full-screen flash. All driven by bus news (`msg`, `banner`, `flash`).
// The flight screen has one line for words (the layout's `log`: ui/hud.js: refreshLayout puts #log there) and it
// shows one message at a time: a new one waits its turn, and a waiting one hurries the one that is up. While no
// message is up the HUD paints the objective in the same place (`messageShowing` tells it), so words never stack
// up over the view.
import { $ } from './dom.js';
import { on } from '../game/bus.js';

const LINE_SECONDS = 4.5;
const RADIO_SECONDS = 7;            // someone speaking takes longer to read
const HURRY_SECONDS = 1.6;          // with another message waiting, a line stays this long at least
const RADIO_HURRY_SECONDS = 3.2;
const MAX_WAITING = 5;              // more than this waiting: the oldest are dropped unread
const BANNER_MS = 3200;
let bannerTimer = 0;

const waiting = [];                 // { text, kind }, the oldest first
const up = { line: null, since: 0, radio: false, timer: 0 };

/** True while a message is on the line. */
export const messageShowing = () => up.line !== null;

/** Sets the clock for the line that is up: its full time, or less when others are waiting. */
function schedule() {
  const hurried = waiting.length > 0;
  const seconds = up.radio ? (hurried ? RADIO_HURRY_SECONDS : RADIO_SECONDS) : (hurried ? HURRY_SECONDS : LINE_SECONDS);
  clearTimeout(up.timer);
  up.timer = setTimeout(next, Math.max(0, up.since + seconds * 1000 - performance.now()));
}
/** Takes the line that is up away and puts up the one that has waited longest, if any. */
function next() {
  clearTimeout(up.timer);
  if (up.line) up.line.remove();
  up.line = null;
  const message = waiting.shift();
  if (!message) return;
  const line = document.createElement('div');
  line.className = 'm ' + message.kind;
  line.textContent = message.text;
  $('#log').appendChild(line);
  up.line = line;
  up.since = performance.now();
  up.radio = message.kind === 'radio';
  schedule();
}
function forget() {
  waiting.length = 0;
  next();
}

export function initMessages() {
  on('msg', (text, kind) => {
    if (waiting.length >= MAX_WAITING) waiting.shift();
    waiting.push({ text, kind: kind || '' });
    if (up.line) schedule();
    else next();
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
    forget();
    $('#banner').classList.remove('show');
  });
}
