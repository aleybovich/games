// The work mode's HUD: a chip with the money and the distance to go (bottom-left slot), and the pay
// slip card shown for a few seconds after UNLOAD (its lines, the total, and the net after the fuel burned). DOM only.
import { money, signedMoney } from './format-model.js';

/** Fuel burned below this is not worth a line on the slip (and none is burned at Fuel & weight Off). */
const FUEL_SHOWN_KG = 0.5;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** The chip: { element, set(text) }; the text is written only when it changes (PLAN rule 8). */
export function createMoneyChip() {
  const element = el('div', 'chip wk-chip');
  const label = el('span', 'lbl', 'Work');
  const value = el('span', 'wk-chip-v', '');
  element.append(label, value);
  let shown = null;
  return {
    element,
    set(text) {
      if (text === shown) return;
      shown = text;
      value.textContent = text;
    },
  };
}

function slipLine(label, amount, className) {
  const row = el('div', 'wk-slip-row' + (className ? ' ' + className : ''));
  row.append(el('span', null, label), el('span', 'wk-slip-usd', amount));
  return row;
}

/**
 * The pay slip: a card in the upper middle of the view (where banners go), never in the way of a
 * touch (pointer-events: none). { element, show(slip, balanceUsd), hide(), shown() }.
 */
export function createSlipCard() {
  const element = el('div', 'wk-slip');
  element.hidden = true;
  element.setAttribute('role', 'status');
  document.body.append(element);

  function show(slip, balanceUsd) {
    element.textContent = '';
    element.append(el('div', 'wk-slip-k', 'Pay slip'), el('div', 'wk-slip-t', slip.title));
    for (const line of slip.lines) element.append(slipLine(line.label, signedMoney(line.usd)));
    element.append(slipLine('Total', money(slip.totalUsd), 'wk-slip-total'));
    if (slip.fuel && slip.fuel.kg >= FUEL_SHOWN_KG) {
      const label = 'Net after fuel used (' + Math.round(slip.fuel.kg) + ' kg, ' + money(slip.fuel.usd) + ')';
      element.append(slipLine(label, money(slip.netUsd), 'wk-slip-net'));
    }
    element.append(el('div', 'wk-slip-bal', 'Balance ' + money(balanceUsd)));
    element.hidden = false;
  }

  function hide() {
    element.hidden = true;
  }

  return { element, show, hide, shown: () => !element.hidden };
}
