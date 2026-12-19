// The note at the bottom of the screen while people or freight go between the aircraft and a dock: one line about it
// ("Passengers boarding · 2 of 4") and a small Complete button that finishes the rest at once. DOM only; the text is
// written only when it changes (PLAN rule 8).

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/**
 * createTransferNote({ label, keyCap, onComplete }) -> { element, set(words, progress) }. The caller mounts the
 * element (the HUD's bottom slot) and takes it away; keyCap: the key shown on the button where there is a keyboard.
 * words: what goes on ("Passengers boarding"); progress: how far it is ("2 of 4", or ''): where the line is too
 * long for the screen it breaks between the two, never inside either.
 */
export function createTransferNote(spec) {
  const element = el('div', 'wk-xfer');
  element.setAttribute('role', 'status');
  const line = el('span', 'wk-xfer-t');
  const what = el('span', 'wk-xfer-w', '');
  const howFar = el('span', 'wk-xfer-n', '');
  line.append(what, howFar);
  const button = el('button', 'wk-xfer-b', spec.label);
  button.type = 'button';
  if (spec.keyCap) button.append(el('kbd', null, spec.keyCap));
  // a press that never moves on to the view under the note: neither the stick nor a look round
  button.addEventListener('click', event => {
    event.stopPropagation();
    button.blur(); // Space stays the action button's
    spec.onComplete();
  });
  element.append(line, button);
  const shown = { words: null, progress: null };

  function set(words, progress) {
    if (words !== shown.words) {
      shown.words = words;
      what.textContent = words;
    }
    if (progress === shown.progress) return;
    shown.progress = progress;
    howFar.textContent = progress;
    howFar.hidden = !progress;
  }

  return { element, set };
}
