// The export's dialog: the moving code, large, with what is sent and what to do on the other device (ARCHITECTURE 4.27).
import { FRAME, WORDS } from './config.js';
import { choiceRow, el, stepsList } from './dom.js';
import { codeSidePx } from './layout-model.js';
import { drawCode } from './qr-view.js';

/**
 * choices: { size (id), speed }; onSize(id), onSpeed(fps) on a change of the two small controls.
 * -> { element, showCode(code), setSummary(text), setLogbookNote(text), setStatus(text, isError), fit() }.
 */
export function createExportView(choices, onSize, onSpeed) {
  const root = el('div', 'dm dm-export');
  const frame = el('div', 'dm-code');
  const canvas = el('canvas', 'dm-code-canvas');
  const side = el('div', 'dm-side');
  const status = el('p', 'dm-status');
  const sends = el('p', 'dm-sends');
  const logbook = el('p', 'dm-note');
  const tune = el('div', 'dm-tune');
  let shown = null;

  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'The moving code for the other device');
  frame.appendChild(canvas);
  tune.append(
    choiceRow(WORDS.speedLabel, FRAME.SPEEDS.map(fps => ({ value: fps, label: WORDS.speedOption(fps) })), choices.speed, onSpeed).element,
    choiceRow(WORDS.sizeLabel, FRAME.SIZES.map(size => ({ value: size.id, label: size.label })), choices.size, onSize).element,
    el('p', 'dm-hint', WORDS.tuneHint),
  );
  logbook.hidden = true;
  side.append(stepsList(WORDS.exportSteps), sends, logbook, el('p', 'dm-note', WORDS.exportKeepOpen), tune, status);
  root.append(frame, side);

  function draw() {
    if (shown) drawCode(canvas, shown, codeSidePx(window.innerWidth, window.innerHeight), window.devicePixelRatio || 1);
  }

  function setStatus(text, isError) {
    status.textContent = text || '';
    status.hidden = !text;
    status.classList.toggle('dm-error', !!isError);
    frame.hidden = !!isError;
    tune.hidden = !!isError;
  }

  setStatus(WORDS.exportPreparing, false);
  return {
    element: root,
    /** Shows a code ({ modules, isDark }), frame number `seed` of the export; the next one replaces it. */
    showCode(code, seed) {
      shown = code;
      canvas.dataset.frame = String(seed);
      draw();
    },
    setSummary(text) {
      sends.textContent = WORDS.exportSends + ' ' + text;
    },
    setLogbookNote(text) {
      logbook.textContent = text || '';
      logbook.hidden = !text;
    },
    setStatus,
    /** The window changed: the code is drawn at its new size. */
    fit: draw,
  };
}
