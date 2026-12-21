// The Work tab's hangar: the aircraft flown in a line, then the fleet (a row per aircraft owned: its type and
// registration, Flying or a Fly button), the aircraft types to buy and the upgrades (each a row with its name, what it
// does, its price and a Buy button), and the paints as a row of chips. The aircraft come first: the next one is what
// the pilot saves for. DOM only; what to show comes from menu-model.js hangarModel().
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

/** A paint: a chip with its two colours, its name and its price; pressed, it is bought or put on. */
function paintChip(item, actions) {
  const act = actions[item.state];
  const node = button('wk-paint wk-paint-' + item.state, null, () => act && act(item.id));
  node.dataset.item = item.id;
  node.disabled = !act;
  const swatch = el('span', 'wk-swatch');
  // the body colour with a band of the accent, as on the fuselage
  swatch.style.background = 'linear-gradient(' + item.swatch[0] + ' 55%,' + item.swatch[1] + ' 55%)';
  node.append(swatch, el('b', null, item.name), el('em', 'wk-paint-price', item.price));
  return node;
}

/** An aircraft of the fleet: its type and registration, Flying or a Fly button. */
function fleetRow(item, actions) {
  const node = el('div', 'wk-card wk-fleet wk-hangar-' + item.state);
  node.dataset.item = item.id;
  node.dataset.type = item.type;
  const main = el('div', 'wk-main');
  const top = el('div', 'wk-l1');
  top.append(el('b', null, item.name), el('span', 'wk-reg', item.registration));
  if (STATE_TEXT[item.state]) top.append(el('span', 'wk-tag wk-tag-have', STATE_TEXT[item.state]));
  main.append(top, el('div', 'wk-l2', item.effect));
  node.append(main);
  if (item.button) node.append(button('go wk-accept wk-buy', item.button, () => actions[item.state](item.id)));
  return node;
}

function paintList(title, chips, actions) {
  const box = el('div', 'wk-paints');
  box.append(el('div', 'wk-label wk-list-title', title));
  const row = el('div', 'wk-paint-row');
  for (const item of chips) row.append(paintChip(item, actions));
  box.append(row);
  return box;
}

function list(title, rows, actions, draw) {
  const box = el('div', 'wk-cards wk-hangar-list');
  box.append(el('div', 'wk-label wk-list-title', title));
  for (const item of rows) box.append((draw || row)(item, actions));
  return box;
}

/** The aircraft types to buy, or the line that says the hangar is full. */
function buyList(model, actions) {
  const box = list(model.buyTitle, model.planes, actions);
  if (model.full) box.append(el('p', 'wk-note wk-hangar-full', model.full));
  return box;
}

/**
 * Fills `pane` (under the heading). model: menu-model.js hangarModel(); actions: { buy(id): a type, an upgrade or a
 * paint, fly(id): an aircraft of the fleet, use(id): put on a paint }.
 */
export function renderHangar(pane, model, actions) {
  pane.append(el('p', 'wk-note wk-aircraft', model.aircraft));
  if (model.note) pane.append(el('p', 'wk-note wk-hangar-note', model.note));
  pane.append(list(model.fleetTitle, model.fleet, actions, fleetRow), buyList(model, actions), list('Upgrades', model.upgrades, actions),
    paintList('Paint', model.paints, actions));
}
