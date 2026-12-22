// The Work tab's Company view (Coast Air, ARCHITECTURE 4.18.4): a line about the company, a note about an old save once,
// a line per aircraft lost with its Dismiss button, one card per captain (name, aircraft, what they are doing, the job's pay and the player's share, the share so far,
// a Take back button) and the card to assign a captain (a row per free aircraft with an Assign button, or why none).
// DOM only; what to show comes from company-menu-model.js companyModel().
import { button, el } from './board-view.js';

function captainCard(item, actions) {
  const node = el('div', 'wk-card co-captain');
  node.dataset.captain = item.id;
  const main = el('div', 'wk-main');
  const top = el('div', 'wk-l1');
  top.append(el('b', null, item.name), el('span', 'wk-reg co-aircraft', item.aircraft));
  main.append(top, el('div', 'wk-l2 co-status', item.status));
  if (item.pay) main.append(el('div', 'wk-l2 co-pay', item.pay));
  main.append(el('div', 'wk-l2 co-total', item.total));
  node.append(main, button('btn co-back', 'Take back', () => actions.takeBack(item.id)));
  return node;
}

function assignRow(row, actions) {
  const node = el('div', 'co-free');
  node.dataset.aircraft = row.id;
  node.append(el('span', 'co-free-l', row.label), button('go wk-accept co-assign', 'Assign', () => actions.assign(row.id)));
  return node;
}

function assignCard(card, actions) {
  const node = el('div', 'wk-card co-assign-card' + (card.canAssign ? '' : ' co-off'));
  const main = el('div', 'wk-main');
  const top = el('div', 'wk-l1');
  top.append(el('b', null, card.title));
  main.append(top);
  for (const row of card.rows) main.append(assignRow(row, actions));
  if (card.note) main.append(el('div', 'wk-l2 co-assign-note', card.note));
  node.append(main);
  return node;
}

/** "Lost: Sea Eagle C-GFLA, wrecked landing at Gannet Cove" and the button that takes the line away. */
function lossLine(item, actions) {
  const node = el('div', 'wk-note co-lost');
  node.dataset.loss = item.n;
  node.append(el('span', 'co-lost-t', item.text), button('btn co-lost-ok', 'Dismiss', () => actions.dismiss(item.n)));
  return node;
}

/**
 * Fills `pane` (under the heading). model: companyModel(); actions: { assign(aircraftId), takeBack(captainId),
 * dismiss(n) (the line of loss number n) }.
 */
export function renderCompany(pane, model, actions) {
  pane.append(el('p', 'wk-note co-heading', model.heading));
  if (model.notice) pane.append(el('p', 'wk-note co-notice', model.notice));
  for (const item of model.losses) pane.append(lossLine(item, actions));
  if (model.intro) pane.append(el('p', 'wk-note co-intro', model.intro));
  const list = el('div', 'wk-cards co-list');
  for (const item of model.captains) list.append(captainCard(item, actions));
  list.append(assignCard(model.assign, actions));
  pane.append(list);
}
