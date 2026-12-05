// The Work tab's hangar: the aircraft flown in a line, then the upgrades and the aircraft types, each a
// row with its name, what it does, its price and a Buy or Fly button. DOM only; what to show comes
// from menu-model.js hangarModel().
import { button, el } from './board-view.js';

const STATE_TEXT = { fitted: 'Fitted', flying: 'Flying' };

function row(item, actions) {
  const node = el('div', 'wk-card wk-hangar-' + item.state);
  node.dataset.item = item.id;
  const main = el('div', 'wk-main');
  const top = el('div', 'wk-l1');
  top.append(el('b', null, item.name));
  if (STATE_TEXT[item.state]) top.append(el('span', 'wk-tag wk-tag-have', STATE_TEXT[item.state]));
  else top.append(el('em', 'wk-pay wk-price', item.price));
  main.append(top, el('div', 'wk-l2', item.effect));
  node.append(main);
  if (item.button) node.append(button('go wk-accept wk-buy', item.button, () => actions[item.state](item.id)));
  return node;
}

function list(title, rows, actions) {
  const box = el('div', 'wk-cards');
  box.append(el('div', 'wk-label wk-list-title', title));
  for (const item of rows) box.append(row(item, actions));
  return box;
}

/** Fills `pane` (under the heading). model: menu-model.js hangarModel(); actions: { buy(id), fly(id) }. */
export function renderHangar(pane, model, actions) {
  pane.append(el('p', 'wk-note wk-aircraft', model.aircraft));
  if (model.note) pane.append(el('p', 'wk-note wk-hangar-note', model.note));
  pane.append(list('Upgrades', model.upgrades, actions), list('Aircraft', model.planes, actions));
}
