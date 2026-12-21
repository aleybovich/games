// The import (ARCHITECTURE 4.27): the camera reads the other device's code until the export is whole, then the
// question with the two saves side by side; only on Replace is the progress of this device replaced (with a backup),
// and the game loaded again. Undo puts the backup back.
import { NOTE_MS, WORDS } from './config.js';
import { importKeys, presentKeys, storedBackup, undoImport } from './backup-model.js';
import { createCamera, createScanner } from './camera-view.js';
import { inflateRaw } from './compress.js';
import { createConfirmView, createImportView, createTextView } from './import-view.js';
import { loadQrReader } from './libs.js';
import { movedKeys, readPayload, unpackPayload } from './payload-model.js';
import { createReceiver } from './receiver-model.js';
import { aheadWarning, compareSaves, lostWarning, saveSummary, summaryRows, whenText } from './summary-model.js';

const CAMERA_WORDS = {
  denied: WORDS.cameraDenied, missing: WORDS.cameraMissing, busy: WORDS.cameraBusy, unsupported: WORDS.cameraUnsupported,
};

/** Nothing is saved from here on, and the game loads again with what the store now holds (as a reset does, 4.22). */
function loadAgain(sim) {
  sim.store.lock();
  location.reload();
}

/** summarize(service, raw): a saved record at a glance, from the feature that owns it. -> { open() }. */
export function createImport(sim, summarize) {
  function open() {
    const view = createImportView();
    const camera = createCamera(view.video);
    const scanner = createScanner(view.video, loadQrReader, onText);
    let receiver = createReceiver();
    let noteTimer = 0;
    const dialog = sim.ui.openDialog({ id: 'devicemove-import', title: WORDS.importTitle, content: view.element, onClose: shutDown });
    const cancel = { id: 'cancel', label: WORDS.cancel, onClick: () => dialog.close() };

    function stopReading() {
      clearTimeout(noteTimer);
      scanner.stop();
      camera.stop();
      view.hideCamera();
    }

    function shutDown() {
      stopReading();
      removeEventListener('resize', view.fit);
    }

    /** An error with what can be done about it; the reading has stopped. */
    function fail(text, actions) {
      stopReading();
      view.setStatus(text, 'error');
      dialog.setActions(actions.concat(cancel));
    }

    function refuseNewer() {
      fail(WORDS.newer, [{ id: 'reload', label: WORDS.reload, focus: true, onClick: () => location.reload() }]);
    }

    const tryAgain = { id: 'start', label: WORDS.tryAgain, focus: true, onClick: start };

    function showProgress() {
      const progress = receiver.progress();
      view.setProgress(progress.fraction);
      view.setStatus(progress.need ? WORDS.reading(progress.have, progress.need) : WORDS.noCode, '');
    }

    /** A remark that stays a moment, then the progress again. */
    function note(text) {
      clearTimeout(noteTimer);
      view.setStatus(text, 'note');
      noteTimer = setTimeout(showProgress, NOTE_MS);
    }

    function onText(text) {
      const result = receiver.read(text);
      if (result.kind === 'newer') return refuseNewer();
      if (result.kind === 'foreign') return note(WORDS.foreign);
      if (result.kind === 'corrupt') return note(WORDS.corrupt);
      clearTimeout(noteTimer);
      showProgress();
      if (result.kind === 'done') finish(result.payload);
      return null;
    }

    function scanActions(cameras) {
      const switchCamera = { id: 'switch', label: WORDS.switchCamera, onClick: () => useCamera(camera.switchCamera()) };
      return cameras > 1 ? [switchCamera, cancel] : [cancel];
    }

    /** Waits for the camera asked for, then shows its picture and reads from it. */
    async function useCamera(asked) {
      view.setStatus(WORDS.cameraStarting, '');
      dialog.setActions([cancel]);
      const result = await asked;
      if (!dialog.isOpen()) return camera.stop();
      if (!result.ok) return fail(CAMERA_WORDS[result.error], [tryAgain]);
      try {
        await scanner.start();
      } catch (err) {
        return fail(WORDS.libraryFailed, [tryAgain]);
      }
      if (!dialog.isOpen()) return stopReading();
      view.showCamera(result.mirrored);
      showProgress();
      dialog.setActions(scanActions(result.cameras));
      return null;
    }

    function start() {
      receiver = createReceiver();
      return useCamera(camera.start());
    }

    /** Everything is read: the camera stops, the payload is opened and checked, and the question is put. */
    async function finish(payload) {
      stopReading();
      const read = readPayload(await unpackPayload(payload, inflateRaw));
      if (!dialog.isOpen()) return null;
      if (read.error === 'newer') return refuseNewer();
      if (read.error) return fail(typeof DecompressionStream === 'function' ? WORDS.badSave : WORDS.unpackFailed, [tryAgain]);
      const there = saveSummary(read.keys, summarize);
      if (there.newer) return refuseNewer();
      return ask(read.keys, there);
    }

    function ask(keys, there) {
      const here = saveSummary(presentKeys(sim.store, movedKeys()), summarize);
      const confirm = createConfirmView(summaryRows(here, there), { ahead: aheadWarning(compareSaves(here, there)), lost: lostWarning(there) });
      const replace = () => {
        const result = importKeys(sim.store, movedKeys(), keys, Date.now());
        if (result.ok) loadAgain(sim);
        else confirm.setError(result.reason === 'backup' ? WORDS.backupFailed : WORDS.writeFailed);
      };
      dialog.setTitle(WORDS.confirmTitle);
      dialog.setContent(confirm.element);
      dialog.setActions([Object.assign({ focus: true }, cancel), { id: 'replace', label: WORDS.replace, kind: 'warn', onClick: replace }]);
      return null;
    }

    addEventListener('resize', view.fit);
    dialog.setActions([{ id: 'start', label: WORDS.startCamera, focus: true, onClick: start }, cancel]);
  }

  return { open };
}

/**
 * Undo of the last import: a button in the Saved data row while a backup is kept, with its question.
 * -> { button } (the sim.ui.addSavedDataButton handle).
 */
export function createUndo(sim) {
  const backup = storedBackup(sim.store);
  const when = backup ? whenText(backup.at) : '';

  function ask() {
    const view = createTextView(WORDS.undoText(when));
    const undo = () => {
      if (undoImport(sim.store, movedKeys()).ok) loadAgain(sim);
      else view.setError(WORDS.writeFailed);
    };
    const dialog = sim.ui.openDialog({
      id: 'devicemove-undo', title: WORDS.undoTitle, content: view.element,
      actions: [
        { id: 'cancel', label: WORDS.cancel, focus: true, onClick: () => dialog.close() },
        { id: 'undo', label: WORDS.undoYes, kind: 'warn', onClick: undo },
      ],
    });
  }

  const button = sim.ui.addSavedDataButton({ id: 'devicemove-undo', label: WORDS.undoButton(when), onClick: ask });
  button.setHidden(!backup);
  return { button };
}
