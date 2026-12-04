// The Work tab (a menu section): heading with clock and money and, at a dock, the Board | Plan switch and
// the pump and wind; the job in the slot, the dock's board with a Plan button per card, the jobs just taken
// by another operator, the last pay slip; or the plan screen (plan-view.js, put in by the caller).
// DOM only; what to show comes from menu-model.js.

/** Small line icons for the card kinds (static markup, no user text). */
const ICONS = {
  supply: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8l9-4 9 4v9l-9 4-9-4z M3 8l9 4 9-4 M12 12v9" '
    + 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  passengers: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="7" r="3" fill="none" stroke="currentColor" '
    + 'stroke-width="1.8"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6" fill="none" stroke="currentColor" stroke-width="1.8"/>'
    + '<path d="M16 4.5a3 3 0 010 5.5 M18 14c2 .7 3 2.6 3 6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
};
const KIND_NAMES = { supply: 'Supply run', passengers: 'Passengers' };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function icon(kind) {
  const node = el('span', 'wk-icon wk-' + kind);
  node.innerHTML = ICONS[kind] || ICONS.supply;
  node.title = KIND_NAMES[kind] || '';
  return node;
}

const VIEWS = [['board', 'Board'], ['plan', 'Plan']];

/** The Board | Plan switch (a .seg control). */
function viewSwitch(current, onView) {
  const seg = el('div', 'seg wk-switch');
  for (const [id, label] of VIEWS) {
    const button = el('button', null, label);
    button.type = 'button';
    button.dataset.view = id;
    button.setAttribute('aria-pressed', String(id === current));
    button.addEventListener('click', () => onView(id));
    seg.append(button);
  }
  return seg;
}

function heading(model, onView) {
  const head = el('div', 'wk-head');
  head.append(el('div', 'wk-title', model.title));
  if (model.canSwitch) head.append(viewSwitch(model.view, onView));
  head.append(el('div', 'wk-meta', model.meta));
  return head;
}

function jobBox(job, onDrop) {
  const box = el('div', 'wk-job');
  const main = el('div', 'wk-main');
  const top = el('div', 'wk-l1');
  top.append(el('span', 'wk-label', 'Your job'), el('b', null, job.title), el('em', 'wk-pay', job.pay));
  main.append(top, el('div', 'wk-l2', job.detail));
  box.append(main);
  if (job.canDrop) {
    const drop = el('button', 'btn wk-drop', 'Hand back');
    drop.type = 'button';
    drop.addEventListener('click', onDrop);
    box.append(drop);
  }
  return box;
}

function card(item, onAccept) {
  const node = el('div', 'wk-card');
  node.dataset.job = item.id;
  const main = el('div', 'wk-main');
  const top = el('div', 'wk-l1');
  top.append(el('b', null, item.title), el('em', 'wk-pay', item.pay));
  const bottom = el('div', 'wk-l2');
  bottom.append(document.createTextNode(item.detail + ' · '), el('span', 'wk-open', item.open));
  main.append(top, bottom);
  node.append(icon(item.kind), main);
  if (item.canAccept) {
    const accept = el('button', 'go wk-accept', 'Plan');
    accept.type = 'button';
    accept.addEventListener('click', () => onAccept(item.id));
    node.append(accept);
  }
  return node;
}

function goneCard(item) {
  const node = el('div', 'wk-card wk-gone');
  const main = el('div', 'wk-main');
  main.append(el('div', 'wk-l1', item.title), el('div', 'wk-l2', item.detail));
  node.append(icon(item.kind), main);
  return node;
}

function lastSlipLine(slip) {
  return el('p', 'wk-note wk-last', 'Last job: ' + slip.title + ', paid ' + slip.total + ' · ' + slip.jobsDone + ' done');
}

/**
 * Fills the (emptied) pane. model: menu-model.js paneModel(); actions: { accept(jobId) (the card's Plan
 * button), drop(), view(id), renderPlan(container) -> false when there is no plan to show }.
 */
export function renderWorkPane(container, model, actions) {
  const pane = el('div', 'work');
  pane.append(heading(model, actions.view));
  if (model.info) pane.append(el('p', 'wk-info', model.info));
  container.append(pane);
  if (model.view === 'plan' && actions.renderPlan(pane)) return;
  if (model.status) pane.append(el('p', 'wk-note', model.status));
  if (model.job) pane.append(jobBox(model.job, actions.drop));
  if (model.note) pane.append(el('p', 'wk-note wk-board-note', model.note));
  if (model.cards.length || model.gone.length) {
    const list = el('div', 'wk-cards');
    for (const item of model.cards) list.append(card(item, actions.accept));
    for (const item of model.gone) list.append(goneCard(item));
    pane.append(list);
  }
  if (model.lastSlip) pane.append(lastSlipLine(model.lastSlip));
}
