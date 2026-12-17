// The page around the playfield: title bar, tips, the finished-level card and the level list.
import { createAudio } from './audio.js';
import { createGame } from './game.js';
import { CHAPTER_LENGTH, chapter, chapterIndexOf, frameFor, levelFor } from './levels.js';
import { TINTS, framePath } from './paint.js';
import { OPEN_AHEAD, furthest, isOpen, loadStore, saveStore } from './store.js';

const $ = id => document.getElementById(id);
const TIP_ROOM = 50;
const DONE_DELAY = 1300;
const TOAST_MS = 2600;

const store = loadStore();
const audio = createAudio(store.sound);
let current = 0;
let toastTimer = 0;
let restartArmedUntil = 0;
let doneTimer = 0;

const game = createGame($('board'), {
  sound: name => audio.play(name),
  say: showToast,
  changed: () => {
    store.progress = game.won ? null : { level: current, spots: game.snapshot() };
    saveStore(store);
  },
  won: ({ level, hints }) => {
    const before = store.solved[level];
    store.solved[level] = { hints: before ? Math.min(before.hints, hints) : hints };
    store.progress = null;
    saveStore(store);
    clearTimeout(doneTimer);
    doneTimer = setTimeout(() => showDone(level, hints), DONE_DELAY);
  },
});

/* ---------- playing a level ---------- */

function open(level, resume = false) {
  current = level;
  clearTimeout(doneTimer);
  $('done').hidden = true;
  const made = levelFor(level);
  const info = chapter(chapterIndexOf(level));
  $('chapter-name').textContent = info.name;
  $('level-name').textContent = 'Level ' + level;
  document.title = `Level ${level} · Glasswright`;
  const tip = $('tip');
  tip.textContent = made.spec.tip;
  tip.hidden = !made.spec.tip;
  const saved = resume && store.progress && store.progress.level === level ? store.progress.spots : null;
  game.resize(made.spec.tip ? TIP_ROOM : 0);
  game.load(made, saved);
  store.last = level;
  if (!saved) store.progress = null;
  saveStore(store);
}

function showToast(text) {
  const toast = $('toast');
  toast.textContent = text;
  toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('on'), TOAST_MS);
}

function showDone(level, hints) {
  if (level !== current) return;
  const info = chapter(chapterIndexOf(level));
  const lastOfChapter = level % CHAPTER_LENGTH === 0;
  const next = chapter(chapterIndexOf(level + 1));
  $('done-eyebrow').textContent = `${info.name} · Level ${level}`;
  $('done-title').textContent = lastOfChapter ? `${info.name} complete` : 'Window finished';
  $('done-note').textContent = lastOfChapter
    ? `Next: ${next.name}. ${next.note}.`
    : hints === 0 ? 'All your own work, no hints.' : hints === 1 ? 'Finished with one hint.' : `Finished with ${hints} hints.`;
  $('done').hidden = false;
  $('next').focus({ preventScroll: true });
}

/* ---------- the level list ---------- */

const SVG = 'http://www.w3.org/2000/svg';

function levelTile(level) {
  const tile = document.createElement('button');
  tile.type = 'button';
  tile.className = 'tile';
  tile.dataset.level = level;
  const { path, width, height } = framePath(frameFor(level).cells);
  const picture = document.createElementNS(SVG, 'svg');
  picture.setAttribute('viewBox', `-0.2 -0.2 ${width + 0.4} ${height + 0.4}`);
  picture.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(SVG, 'path');
  shape.setAttribute('d', path);
  picture.append(shape);
  const number = document.createElement('span');
  number.textContent = level;
  tile.append(picture, number);
  return tile;
}

function paintTile(tile) {
  const level = Number(tile.dataset.level);
  const solved = Boolean(store.solved[level]);
  const open = isOpen(store, level);
  tile.classList.toggle('solved', solved);
  tile.classList.toggle('locked', !open);
  tile.classList.toggle('current', level === current);
  tile.disabled = !open;
  const [h, s, l] = TINTS[(level * 7) % TINTS.length];
  tile.style.setProperty('--glass', `hsl(${h} ${s}% ${l}%)`);
  tile.setAttribute('aria-label', `Level ${level}${solved ? ', finished' : open ? '' : ', locked'}`);
}

function chapterBlock(index) {
  const info = chapter(index);
  const block = document.createElement('section');
  block.className = 'chapter-block';
  block.dataset.chapter = index;
  const head = document.createElement('header');
  const name = document.createElement('h3');
  name.textContent = info.name;
  const note = document.createElement('p');
  note.textContent = info.note;
  const count = document.createElement('span');
  count.className = 'tally';
  head.append(name, count, note);
  const grid = document.createElement('div');
  grid.className = 'tiles';
  block.append(head, grid);
  return block;
}

/** Draws the chapters the player has reached, one per frame so the list opens at once. */
function fillMenu() {
  const list = $('chapters');
  const reach = chapterIndexOf(furthest(store) + OPEN_AHEAD);
  for (let index = list.children.length; index <= reach; index++) list.append(chapterBlock(index));
  const blocks = [...list.children];
  const fill = position => {
    if (position >= blocks.length || $('menu').hidden) return;
    const block = blocks[position];
    const grid = block.querySelector('.tiles');
    const index = Number(block.dataset.chapter);
    if (grid.children.length === 0) {
      for (let step = 0; step < CHAPTER_LENGTH; step++) grid.append(levelTile(index * CHAPTER_LENGTH + step + 1));
    }
    let solved = 0;
    for (const tile of grid.children) {
      paintTile(tile);
      if (tile.classList.contains('solved')) solved++;
    }
    block.querySelector('.tally').textContent = `${solved} / ${CHAPTER_LENGTH}`;
    requestAnimationFrame(() => fill(position + 1));
  };
  // the chapter being played first, so it is ready when the list scrolls to it
  const here = chapterIndexOf(current);
  blocks.sort((a, b) => Math.abs(a.dataset.chapter - here) - Math.abs(b.dataset.chapter - here));
  fill(0);
  const next = chapter(reach + 1);
  $('coming').textContent = `After that: ${next.name}. ${next.note}.`;
}

function openMenu() {
  $('menu').hidden = false;
  fillMenu();
  const block = $('chapters').querySelector(`[data-chapter="${chapterIndexOf(current)}"]`);
  if (block) block.scrollIntoView({ block: 'start' });
  $('close-menu').focus({ preventScroll: true });
}

function closeMenu() {
  $('menu').hidden = true;
}

/* ---------- controls ---------- */

function showSound() {
  $('sound').setAttribute('aria-pressed', String(audio.on));
  $('sound').setAttribute('aria-label', audio.on ? 'Sound is on' : 'Sound is off');
  $('sound').classList.toggle('off', !audio.on);
}

$('open-menu').addEventListener('click', openMenu);
$('close-menu').addEventListener('click', closeMenu);
$('done-levels').addEventListener('click', openMenu);
$('hint').addEventListener('click', () => game.hint());
$('restart').addEventListener('click', () => {
  if (game.won) open(current);
  else if (!game.started || performance.now() < restartArmedUntil) {
    restartArmedUntil = 0;
    $('toast').classList.remove('on');
    game.restart();
  } else {
    // glass in the frame is work done: clearing it takes a second tap
    restartArmedUntil = performance.now() + TOAST_MS;
    showToast('Tap again to clear the frame.');
  }
});
addEventListener('pointerup', () => audio.wake(), true);
$('next').addEventListener('click', () => open(current + 1));
$('sound').addEventListener('click', () => {
  audio.on = !audio.on;
  store.sound = audio.on;
  saveStore(store);
  showSound();
  audio.play('place');
});
$('chapters').addEventListener('click', event => {
  const tile = event.target.closest('.tile');
  if (!tile || tile.disabled) return;
  closeMenu();
  open(Number(tile.dataset.level), true);
});
addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key === 'escape' && !$('menu').hidden) closeMenu();
  else if (!$('menu').hidden) return;
  else if (key === 'r') game.act('turn');
  else if (key === 'f') game.act('flip');
  else if (key === 'h') game.hint();
});

new ResizeObserver(() => game.resize()).observe($('stage'));
// leaving the page mid-level keeps the pieces where they are
addEventListener('pagehide', () => {
  if (!game.won && current) {
    store.progress = { level: current, spots: game.snapshot() };
    saveStore(store);
  }
});

showSound();
const wanted = Number(new URLSearchParams(location.search).get('level'));
const start = Number.isInteger(wanted) && wanted > 0 ? wanted : isOpen(store, store.last) ? store.last : 1;
open(start, true);

// offline play comes from the games hub's service worker, one folder up
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('../sw.js').catch(() => { /* played outside the hub: online only */ });
}

// for tests and tinkering
window.glasswright = { game, store, open, levelFor };
