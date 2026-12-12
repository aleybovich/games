// The radio: a small card in the HUD for a distress call. While a call is offered it shows what was heard, two
// small buttons (TAKE, PASS) and the seconds left; once taken, one line about the survivors and a small button to
// hand the call on. DOM only; it writes only what changed (PLAN rule 8).

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function button(className, text, key, onClick) {
  const node = el('button', 'wk-radio-btn ' + className, text);
  node.type = 'button';
  if (key) node.append(el('kbd', null, key));
  node.addEventListener('click', onClick);
  return node;
}

/**
 * actions: { take(), pass(), drop() }; keys: { take, pass } the letters shown on the buttons.
 * -> { element, show({ text, offer, leftS, canDrop }), hide(), shown() }.
 */
export function createRadioCard(actions, keys) {
  const element = el('div', 'wk-radio');
  element.setAttribute('role', 'status');
  const head = el('div', 'wk-radio-k', 'Radio');
  const left = el('span', 'wk-radio-s', '');
  head.append(left);
  const text = el('div', 'wk-radio-t', '');
  const row = el('div', 'wk-radio-b');
  const take = button('wk-radio-take', 'Take', keys.take, actions.take);
  const pass = button('wk-radio-pass', 'Pass', keys.pass, actions.pass);
  const drop = button('wk-radio-drop', 'Hand on', null, actions.drop);
  row.append(take, pass, drop);
  element.append(head, text, row);
  const shown = { on: false, text: null, offer: null, left: null, canDrop: null, row: null };

  function show(state) {
    shown.on = true;
    if (state.text !== shown.text) {
      shown.text = state.text;
      text.textContent = state.text;
    }
    if (state.offer !== shown.offer) {
      shown.offer = state.offer;
      element.classList.toggle('wk-radio-offer', state.offer);
      take.hidden = !state.offer;
      pass.hidden = !state.offer;
    }
    const canDrop = !state.offer && state.canDrop === true;
    if (canDrop !== shown.canDrop) {
      shown.canDrop = canDrop;
      drop.hidden = !canDrop;
    }
    // the row of buttons takes no room while it has none to show (a call taken, the survivors coming aboard)
    const rowShown = state.offer || canDrop;
    if (rowShown !== shown.row) {
      shown.row = rowShown;
      row.hidden = !rowShown;
    }
    const seconds = state.offer ? Math.ceil(state.leftS) + ' s' : '';
    if (seconds !== shown.left) {
      shown.left = seconds;
      left.textContent = seconds;
    }
  }

  function hide() {
    shown.on = false;
  }

  return { element, show, hide, shown: () => shown.on };
}
