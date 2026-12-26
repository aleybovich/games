// The help as the player sees it: four pages (the screen, the marks, the weapons, flying) in the sheet that the
// title's and the pause menu's "How to fly" open. The words and what each picture shows are ui/help-pages.js; a
// picture is painted by ui/help-picture.js with the flight screen's own painter. This file builds the DOM and paints
// the pictures of the page that is up: when the page is shown, and again when the window changes. Nothing here
// runs while the help is closed, so a flight pays nothing for it.
import { IS_TOUCH } from '../engine/gfx.js';
import { game } from '../game/state.js';
import { $, el, fill } from './dom.js';
import { helpPages, helpFacts, withFacts, shownCallouts } from './help-pages.js';
import { helpScreen, wholeScale } from './help-scenes.js';
import { hudLayout } from './hud.js';
import { paintHelpPicture } from './help-picture.js';

const FONTS = ['600 12px "Chakra Petch"', '700 12px "Chakra Petch"', '500 11px "IBM Plex Mono"', '600 13px "IBM Plex Mono"'];
const AXIS_STEP_M = 500;
const FONT_WAIT_MS = 1200;
const MIN_CLOSE_UP_PX = 180;
const VIEW_MARGIN_PX = 10;           // a whole-screen picture is this much shorter than the help's window, so its edges show

let pages = null, facts = null;
let pageIndex = 0;
let figures = [];                    // the pictures of the page that is up: { node, canvas, picture }
let open = false, frame = 0;
let fontsIn = false;                 // the HUD measures its words as it paints: no picture before the page's fonts are there
let closeSheet = () => {};
let smallPrint = '';

/* ---------- words ---------- */
const metres = m => (m >= 1000 ? (m / 1000).toFixed(1).replace(/\.0$/, '') + ' km' : Math.round(m) + ' m');
/** A sentence with its figures filled in; a word between square brackets becomes a key or a button. */
function rich(text) {
  return withFacts(text, facts).split(/\[([^\]]+)\]/).map((part, i) => (i % 2 ? el('kbd', '', part) : part));
}

/* ---------- the blocks of a page ---------- */
function pictureBlock(picture) {
  const canvas = el('canvas', '', null, { role: 'img', 'aria-label': withFacts(picture.label, facts) });
  const notes = shownCallouts(picture, IS_TOUCH).map((callout, i) => el('li', '', [
    el('span', 'help-n', String(i + 1)),
    el('span', '', [el('b', '', callout.name), ' ', ...rich(callout.text)]),
  ]));
  const node = el('figure', 'help-fig ' + (picture.frame === 'screen' ? 'whole' : 'close'), [canvas, el('ol', 'help-notes', notes)]);
  figures.push({ node, canvas, picture });
  return node;
}
function coloursBlock(items) {
  return el('div', 'help-colours', items.map(item => el('div', 'help-colour ' + item.colour, [
    el('i'), el('span', '', [el('b', '', item.name), ' ', ...rich(item.text)]),
  ])));
}
const share = (m, whole) => Math.round(Math.min(1, Math.max(0, m / whole)) * 1000) / 10 + '%';
/** Which weapon reaches how far, as bars on one scale of distance. */
function rangesBlock(ranges) {
  const whole = ranges.upTo * 1.06;
  const rows = ranges.rows.map(row => {
    const { from, to } = row;
    const track = [el('i', 'range-bar ' + row.look, null, { style: `left:${share(from, whole)};width:${share(to - from, whole)}` })];
    if (row.strong) track.push(el('i', 'range-bar strong ' + row.look, null, { style: `left:${share(from, whole)};width:${share(row.strong - from, whole)}` }));
    track.push(el('i', 'range-danger', null, { style: `width:${share(ranges.danger.to, whole)}` }));
    return el('div', 'range-row', [el('b', row.look, row.name), el('div', 'range-track', track), el('span', 'range-note', rich(row.note))]);
  });
  const ticks = [];
  for (let m = 0; m <= ranges.upTo; m += AXIS_STEP_M) ticks.push(el('span', '', m ? metres(m) : 'you', { style: `left:${share(m, whole)}` }));
  return el('div', 'help-ranges', [
    el('div', 'help-caption', rich(ranges.caption)),
    ...rows,
    el('div', 'range-axis', ticks),
    el('p', 'range-warn', rich(ranges.danger.note)),
  ]);
}
function tableBlock(table) {
  const rows = table.rows.map(row => el('tr', row[2] ? 'slow' : '', row.map(cell => el('td', '', rich(cell)))));
  return el('table', 'help-table', [el('caption', '', rich(table.caption)), el('tbody', '', rows)]);
}
const warningsBlock = items => el('div', 'help-warns', items.map(item => el('div', 'help-warn', [
  el('span', 'help-pill ' + item.look, item.word), el('span', '', rich(item.text)),
])));
// a small drawing of each kind of gauge (css/menu.css draws them) beside what it means
const GAUGE_SAMPLE = { lock: 'LOCKING 60%', busy: 'REARMING 40%' };
const gaugesBlock = items => el('div', 'help-gauges', items.map(item => el('div', 'help-gauge', [
  el('i', 'gauge ' + item.look, GAUGE_SAMPLE[item.look] || (item.look === 'bars' ? [el('b'), el('b'), el('b')] : null)),
  el('span', '', [el('b', '', item.name), ' ', ...rich(item.text)]),
])));
const sectionsBlock = items => el('div', 'howto', items.map(([title, text]) => el('section', '', [el('h3', '', title), el('p', '', rich(text))])));
const keysBlock = items => el('div', 'help-keys', items.map(([keys, what]) => el('div', '', [el('span', '', rich(keys)), el('span', '', what)])));

function blockNode(block) {
  if (block.lead) return el('p', 'lead help-lead', rich(block.lead));
  if (block.head) return el('h3', 'help-head', block.head);
  if (block.text) return el('p', 'help-text', rich(block.text));
  if (block.picture) return pictureBlock(block.picture);
  if (block.colours) return coloursBlock(block.colours);
  if (block.ranges) return rangesBlock(block.ranges);
  if (block.table) return tableBlock(block.table);
  if (block.warnings) return warningsBlock(block.warnings);
  if (block.gauges) return gaugesBlock(block.gauges);
  if (block.sections) return sectionsBlock(block.sections);
  if (block.keys) return keysBlock(block.keys);
  return null;
}

/* ---------- the pictures ---------- */
/** Paints every picture of the page that is up, for the window as it is now. */
function paintPictures() {
  frame = 0;
  if (!open || !fontsIn) return;
  const viewH = $('#mnBody').clientHeight - VIEW_MARGIN_PX;
  const leftHand = !!(game.settings && game.settings.leftHand);
  const safe = hudLayout().safe;                           // the insets the flight screen is laid out with: a notch, the home bar
  for (const figure of figures) {
    const whole = figure.picture.frame === 'screen';
    const room = whole ? figure.node.clientWidth : figure.canvas.clientWidth;
    if (!room) continue;
    const screen = whole ? helpScreen(room, viewH, innerWidth, innerHeight) : { W: innerWidth, H: innerHeight };
    const wide = whole ? Math.round(room * wholeScale(screen, viewH)) : room;
    figure.canvas.style.width = wide === room ? '' : wide + 'px';
    const result = paintHelpPicture(figure.canvas, figure.picture, { wide, screen, touch: IS_TOUCH, leftHand, safe, most: Math.max(MIN_CLOSE_UP_PX, viewH) });
    figure.node.dataset.missing = result.missing.join(' ');
  }
}
/** Gives back the memory of the pictures that are up: a canvas keeps its pixels (megabytes each) for as long as it has a size. */
function dropPictures() {
  for (const figure of figures) {
    figure.canvas.width = 0;
    figure.canvas.height = 0;
  }
  figures = [];
}
function paintSoon() {
  if (open && !frame) frame = requestAnimationFrame(paintPictures);
}

/* ---------- the pages ---------- */
function showPage(index) {
  pageIndex = Math.min(pages.length - 1, Math.max(0, index));
  const page = pages[pageIndex];
  dropPictures();
  $('#mnTitle').textContent = page.title;
  const last = pageIndex === pages.length - 1 && smallPrint;
  fill($('#helpPage'), [...page.blocks.map(blockNode), last ? el('p', 'note', smallPrint) : null]);
  for (const tab of $('#helpTabs').children) {
    const on = tab.dataset.page === page.id;
    tab.classList.toggle('on', on);
    tab.setAttribute('aria-selected', String(on));
  }
  fill($('#mnFoot'), footButtons());
  $('#mnBody').scrollTop = 0;
  paintPictures();
}
function footButtons() {
  const next = pages[pageIndex + 1];
  const done = el('button', 'btn' + (next ? '' : ' primary'), 'Got it');
  done.addEventListener('click', closeSheet);
  if (!next) return [done];
  const onward = el('button', 'btn primary', 'Next: ' + next.tab);
  onward.addEventListener('click', () => showPage(pageIndex + 1));
  return [onward, done];
}

/**
 * What the sheet holds: the row of pages and the place for the page that is up. `close` shuts the sheet; `credits`
 * are the words the map data's licences ask for, shown under the last page.
 */
export function helpBody(close, credits) {
  closeSheet = close;
  smallPrint = credits || '';
  pages = helpPages(IS_TOUCH);
  facts = helpFacts();
  figures = [];
  const tabs = pages.map(page => {
    const tab = el('button', 'seg', page.tab, { role: 'tab', 'data-page': page.id });
    tab.addEventListener('click', () => showPage(pages.indexOf(page)));
    return tab;
  });
  const bar = el('div', 'help-bar', [el('div', 'segs help-tabs', tabs, { id: 'helpTabs', role: 'tablist' })]);
  return [bar, el('div', 'help-page', null, { id: 'helpPage' })];
}

/** The sheet is on the page now: shows the first page, paints its pictures and keeps them right when the window changes. */
export function helpShown() {
  open = true;
  showPage(0);
  addEventListener('resize', paintSoon);
  addEventListener('orientationchange', paintSoon);
  if (fontsIn) return;
  const ready = () => {
    fontsIn = true;
    paintSoon();
  };
  setTimeout(ready, FONT_WAIT_MS);                          // a font that never comes must not keep the pictures away
  if (document.fonts && document.fonts.load) Promise.all(FONTS.map(font => document.fonts.load(font))).then(ready, ready);
  else ready();
}
/** The sheet has gone: nothing is painted or listened for any more, and no picture is kept through the flight. */
export function helpHidden() {
  open = false;
  dropPictures();
  const page = $('#helpPage');
  if (page) fill(page, []);
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  removeEventListener('resize', paintSoon);
  removeEventListener('orientationchange', paintSoon);
}
