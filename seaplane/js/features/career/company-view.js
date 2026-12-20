// The Work tab's Company view (Coast Air, ARCHITECTURE 4.18.4): a line about the company, one row per pilot (name and
// registration, route, what they are doing, what they have earned, a Route button that opens the route picker in the
// row), and the card to hire the next pilot with its route picker (From, To, what the route earns) and a Hire button.
// DOM only; what to show comes from company-menu-model.js companyModel().
import { button, el } from './board-view.js';

/** A labelled choice (a native select: on a phone it opens the system's own list). */
function choice(label, field, options, value, onPick) {
  const box = el('label', 'co-pick');
  box.append(el('span', 'wk-label co-pick-l', label));
  const select = el('select', 'co-select');
  select.dataset.field = field;
  for (const option of options) {
    const node = el('option', null, option.label);
    node.value = option.id;
    if (option.id === value) node.selected = true;
    select.append(node);
  }
  select.disabled = !options.length;
  select.addEventListener('change', () => onPick(field, select.value));
  box.append(select);
  return box;
}

/** From and To, what the route would earn, and the docks still being checked. onPick(field: 'a' | 'b', dockId). */
function routePicker(pick, onPick) {
  const box = el('div', 'co-picker');
  const row = el('div', 'co-pick-row');
  row.append(choice('From', 'a', pick.from, pick.fromId, onPick), choice('To', 'b', pick.to, pick.toId, onPick));
  box.append(row, el('div', 'wk-l2 co-estimate', pick.estimate));
  if (pick.checking) box.append(el('div', 'wk-l2 co-checking', pick.checking));
  return box;
}

function pilotRow(item, actions) {
  const node = el('div', 'wk-card co-pilot' + (item.editing ? ' co-editing' : ''));
  node.dataset.pilot = item.id;
  const main = el('div', 'wk-main');
  const top = el('div', 'wk-l1');
  top.append(el('b', null, item.title), el('em', 'wk-pay co-earned', item.earned));
  main.append(top, el('div', 'wk-l2 co-route', item.route), el('div', 'wk-l2 co-status', item.status));
  if (item.editing) {
    main.append(routePicker(item.picker, (field, id) => actions.pickRoute(item.id, field, id)));
    const buttons = el('div', 'co-buttons');
    const save = button('go wk-accept co-save', 'Fly this route', () => actions.saveRoute(item.id));
    save.disabled = !item.picker.route;
    buttons.append(save, button('btn co-cancel', 'Cancel', actions.cancel));
    main.append(buttons);
  }
  node.append(main);
  if (!item.editing && item.canEdit) node.append(button('btn co-edit', 'Route', () => actions.edit(item.id)));
  return node;
}

function hireCard(card, actions) {
  const node = el('div', 'wk-card co-hire');
  const main = el('div', 'wk-main');
  const top = el('div', 'wk-l1');
  top.append(el('b', null, card.title), el('em', 'wk-pay wk-price', card.price));
  main.append(top, routePicker(card.picker, actions.pickHire));
  if (card.note) main.append(el('div', 'wk-l2 co-hire-note', card.note));
  node.append(main);
  const hire = button('go wk-accept co-hire-go', 'Hire', actions.hire);
  hire.disabled = !card.canHire;
  node.append(hire);
  return node;
}

/**
 * Fills `pane` (under the heading). model: companyModel(); actions: { hire(), pickHire(field, id), edit(pilotId),
 * pickRoute(pilotId, field, id), saveRoute(pilotId), cancel() }.
 */
export function renderCompany(pane, model, actions) {
  pane.append(el('p', 'wk-note co-heading', model.heading));
  if (model.intro) pane.append(el('p', 'wk-note co-intro', model.intro));
  if (model.note) pane.append(el('p', 'wk-note co-note', model.note));
  const list = el('div', 'wk-cards co-list');
  for (const item of model.pilots) list.append(pilotRow(item, actions));
  if (model.hire) list.append(hireCard(model.hire, actions));
  pane.append(list);
  if (model.full) pane.append(el('p', 'wk-note co-full', model.full));
}
