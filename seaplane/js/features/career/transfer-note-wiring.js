// The Complete note wired to the game: each frame it asks whoever may have something under way at a dock (the
// passengers, the survivors of a rescue, the dock hands, the mechanic) and shows the one note there is to show
// (transfer-note-model.js) in the HUD's bottom slot. Complete (the button, or X on a keyboard) finishes that one at
// once; what follows from it (the load, the pay, the toast, the engine and the line given back, the next thing
// starting) is what follows when it ends by itself, on the next frame. Wiring only.
import { COMPLETE_KEY, COMPLETE_KEY_CAP, COMPLETE_LABEL, pickTransfer, transferProgress, transferWords } from './transfer-note-model.js';
import { createTransferNote } from './transfer-note-view.js';

const NOTE_SLOT = 'bottom';
const NOTE_ID = 'career-transfer';

/**
 * sources: [{ transfer() -> { kind, moved, count } | null, complete() -> boolean }] (passengers-wiring.js,
 * rescue-wiring.js, cargo-wiring.js, mechanic-wiring.js); working(): the work task runs. -> { update(), hide(),
 * complete() -> true when something was finished }.
 */
export function createTransferNotes(sim, sources, working) {
  const underWay = sources.map(() => null);
  const note = createTransferNote({ label: COMPLETE_LABEL, keyCap: COMPLETE_KEY_CAP, onComplete: complete });
  let widget = null;

  /** The transfer the note is about now and whose it is: { transfer, source }, or null. */
  function current() {
    for (let i = 0; i < sources.length; i++) underWay[i] = sources[i].transfer();
    const transfer = pickTransfer(underWay);
    return transfer ? { transfer, source: sources[underWay.indexOf(transfer)] } : null;
  }

  function hide() {
    if (widget) widget.remove();
    widget = null;
  }

  function update() {
    const now = sim.plane.crashed ? null : current();
    if (!now) {
      hide();
      return;
    }
    note.set(transferWords(now.transfer), transferProgress(now.transfer));
    if (!widget) widget = sim.ui.addHudWidget({ id: NOTE_ID, slot: NOTE_SLOT, element: note.element });
  }

  /** The rest of what the note is about, at once. */
  function complete() {
    if (!widget || sim.mode() !== 'fly' || !working()) return false;
    const now = current();
    return Boolean(now) && now.source.complete();
  }

  function onKey(event) {
    if (event.code !== COMPLETE_KEY || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    complete();
  }

  window.addEventListener('keydown', onKey);

  return { update, hide, complete };
}
