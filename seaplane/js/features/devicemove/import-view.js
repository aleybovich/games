// The import's dialog: what to do on the other device, then the camera with its progress, and at the end the
// question with the two saves side by side (ARCHITECTURE 4.27).
import { WORDS } from './config.js';
import { el, stepsList } from './dom.js';
import { viewfinderSidePx } from './layout-model.js';

/** -> { element, video, showCamera(mirrored), hideCamera(), setProgress(fraction), setStatus(text, kind), fit() }. */
export function createImportView() {
  const root = el('div', 'dm dm-import');
  const steps = stepsList(WORDS.importSteps);
  const warn = el('p', 'dm-note', WORDS.importWarn);
  const finder = el('div', 'dm-finder');
  const video = el('video', 'dm-video');
  const bar = el('div', 'dm-bar');
  const fill = el('b');
  const status = el('p', 'dm-status');
  const hint = el('p', 'dm-hint', WORDS.scanHint);

  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('aria-label', 'The camera of this device');
  finder.append(video, el('div', 'dm-aim'));
  finder.hidden = true;
  bar.appendChild(fill);
  bar.hidden = true;
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  status.setAttribute('aria-live', 'polite');
  status.hidden = true;
  root.append(steps, warn, hint, finder, bar, status);

  function fit() {
    const side = viewfinderSidePx(window.innerWidth, window.innerHeight);
    finder.style.width = side + 'px';
    finder.style.height = side + 'px';
  }

  function setProgress(fraction) {
    const percent = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
    fill.style.width = percent + '%';
    bar.setAttribute('aria-valuenow', String(percent));
  }

  return {
    element: root,
    video,
    /** The camera picture takes the place of the long instructions; `mirrored` shows it as a mirror. */
    showCamera(mirrored) {
      fit();
      root.classList.add('dm-scanning');
      video.classList.toggle('dm-mirror', !!mirrored);
      finder.hidden = false;
      bar.hidden = false;
      setProgress(0);
    },
    hideCamera() {
      root.classList.remove('dm-scanning');
      finder.hidden = true;
      bar.hidden = true;
    },
    setProgress,
    /** kind: '' | 'note' (a passing remark) | 'error'. */
    setStatus(text, kind) {
      status.textContent = text || '';
      status.hidden = !text;
      status.dataset.kind = kind || '';
    },
    fit,
  };
}

function summaryTable(rows) {
  const table = el('table', 'dm-table');
  const head = el('tr');
  head.append(el('th', '', ''), el('th', '', WORDS.confirmHere), el('th', '', WORDS.confirmThere));
  table.appendChild(head);
  for (const row of rows) {
    const line = el('tr');
    line.append(el('th', '', row.label), el('td', 'dm-here', row.here), el('td', 'dm-there', row.there));
    table.appendChild(line);
  }
  return table;
}

/**
 * The question before anything is replaced. rows: [{ label, here, there }]; warnings: { ahead, lost } (texts, '' for
 * none). -> { element, setError(text) }.
 */
export function createConfirmView(rows, warnings) {
  const root = el('div', 'dm dm-confirm');
  const error = el('p', 'dm-status');
  error.dataset.kind = 'error';
  error.hidden = true;
  root.appendChild(summaryTable(rows));
  if (warnings.ahead) root.appendChild(el('p', 'dm-strong', warnings.ahead));
  if (warnings.lost) root.appendChild(el('p', 'dm-strong', warnings.lost));
  root.append(el('p', 'dm-warn', WORDS.confirmWarn), el('p', 'dm-note', WORDS.confirmBackup), error);
  return {
    element: root,
    setError(text) {
      error.textContent = text;
      error.hidden = !text;
    },
  };
}

/** A plain text for a dialog (the undo's question). -> { element, setError(text) }. */
export function createTextView(text) {
  const root = el('div', 'dm');
  const error = el('p', 'dm-status');
  error.dataset.kind = 'error';
  error.hidden = true;
  root.append(el('p', 'dm-warn', text), error);
  return {
    element: root,
    setError(message) {
      error.textContent = message;
      error.hidden = !message;
    },
  };
}
