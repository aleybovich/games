// The export (ARCHITECTURE 4.27): the progress of this device packed, cut into frames and shown as a code that
// changes, until the dialog is closed. Nothing on this device changes.
import { FRAME, WORDS } from './config.js';
import { deflateRaw } from './compress.js';
import { createExportView } from './export-view.js';
import { createEncoder } from './fountain-model.js';
import { frameText } from './frame-text-model.js';
import { sizeChoice, speedChoice } from './layout-model.js';
import { loadQrMaker } from './libs.js';
import { collectKeys, hasProgress, packExport } from './payload-model.js';
import { makeCode } from './qr-view.js';
import { saveSummary, summaryLine } from './summary-model.js';
import { createWakeLock } from './wake-lock.js';

const MS_PER_S = 1000;

/** summarize(service, raw): a saved record at a glance, from the feature that owns it. -> { open() }. */
export function createExport(sim, summarize) {
  const wakeLock = createWakeLock();

  /** The two small controls as this device last had them (device settings: they never move). */
  function savedChoices() {
    return { size: sizeChoice(sim.store.get(FRAME.SIZE_KEY, null)).id, speed: speedChoice(sim.store.get(FRAME.SPEED_KEY, null)) };
  }

  function trimLogbook() {
    const log = sim.service('flightlog');
    return log && log.trimSave ? log.trimSave : null;
  }

  function open() {
    const choices = savedChoices();
    const stream = { makeQr: null, bytes: null, encoder: null, seed: 0, timer: 0 };
    const view = createExportView(choices, pickSize, pickSpeed);
    const dialog = sim.ui.openDialog({
      id: 'devicemove-export', title: WORDS.exportTitle, content: view.element, wide: true, onClose: stop,
      actions: [{ id: 'close', label: WORDS.close, focus: true, onClick: () => dialog.close() }],
    });

    function showNext() {
      view.showCode(makeCode(stream.makeQr, frameText(stream.encoder.frame(stream.seed), FRAME.FORMAT)), stream.seed);
      stream.seed += 1;
    }

    /** Shows the next frame now and a new one at the chosen speed from here on. */
    function run() {
      clearInterval(stream.timer);
      showNext();
      stream.timer = setInterval(showNext, MS_PER_S / choices.speed);
    }

    /** Cuts the payload for the chosen code size: a new cut starts at its first frame. */
    function cut() {
      stream.encoder = createEncoder(stream.bytes, sizeChoice(choices.size).blockBytes);
      stream.seed = 0;
    }

    function pickSize(id) {
      choices.size = id;
      sim.store.set(FRAME.SIZE_KEY, id);
      if (!stream.encoder) return;
      cut();
      run();
    }

    function pickSpeed(fps) {
      choices.speed = fps;
      sim.store.set(FRAME.SPEED_KEY, fps);
      if (stream.encoder) run();
    }

    function stop() {
      clearInterval(stream.timer);
      stream.encoder = null;
      wakeLock.off();
      removeEventListener('resize', view.fit);
    }

    async function begin() {
      const keys = collectKeys(key => sim.store.get(key, undefined));
      if (!hasProgress(keys)) return view.setStatus(WORDS.exportNothing, true);
      view.setSummary(summaryLine(saveSummary(keys, summarize)));
      const packed = await packExport(keys, Date.now(), deflateRaw, trimLogbook());
      if (packed.error) return view.setStatus(WORDS.exportTooBig, true);
      if (packed.entriesLeft > 0) view.setLogbookNote(WORDS.exportLogbookCut(packed.entries));
      try {
        stream.makeQr = await loadQrMaker();
      } catch (err) {
        return view.setStatus(WORDS.libraryFailed, true);
      }
      if (!dialog.isOpen()) return null;
      stream.bytes = packed.bytes;
      view.setStatus('', false);
      cut();
      run();
      wakeLock.on();
      return null;
    }

    addEventListener('resize', view.fit);
    begin();
  }

  return { open };
}
