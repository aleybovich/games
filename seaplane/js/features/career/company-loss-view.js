// The card in the HUD that says a Coast Air captain's aircraft is lost (PLAN row 66): a small heading, the note, and a
// hint that a tap closes it. It stays until then. DOM only; the caller mounts it in the HUD's card slot and makes it
// close on a tap (sim.ui.tapToClose). The text is written only when it changes (PLAN rule 8).

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** createLossCard({ title, hint }) -> { element, set(text) }. */
export function createLossCard(spec) {
  const element = el('div', 'wk-loss');
  element.setAttribute('role', 'alert');
  const body = el('div', 'wk-loss-t', '');
  element.append(el('div', 'wk-loss-k', spec.title), body, el('div', 'wk-loss-h', spec.hint));
  let shown = null;

  function set(text) {
    if (text === shown) return;
    shown = text;
    body.textContent = text;
  }

  return { element, set };
}
