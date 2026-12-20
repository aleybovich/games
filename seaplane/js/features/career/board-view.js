// The Work tab's board (a menu section): heading with the Board | Hangar | Company switch and the money, the job
// in the slot, the dock's job cards with a Take button each, a tow for a pilot who is stuck, the last
// pay slip in a line. The hangar's list is hangar-view.js.
// DOM only; what to show comes from menu-model.js.

/** Small line icons for the card kinds (static markup, no user text). */
const ICONS = {
  supply: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8l9-4 9 4v9l-9 4-9-4z M3 8l9 4 9-4 M12 12v9" '
    + 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  passengers: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="7" r="3" fill="none" stroke="currentColor" '
    + 'stroke-width="1.8"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6" fill="none" stroke="currentColor" stroke-width="1.8"/>'
    + '<path d="M16 4.5a3 3 0 010 5.5 M18 14c2 .7 3 2.6 3 6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
};
/** Special jobs (PLAN 1.2): a mountain under the sun, a lifebuoy, a crate on a pier, a flame. */
const SKILL_ICONS = {
  scenic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 20l6.5-10 4 6 3-4.5L22 20z" fill="none" stroke="currentColor" '
    + 'stroke-width="1.8" stroke-linejoin="round"/><circle cx="17.5" cy="5.5" r="2.3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  rescue: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8"/>'
    + '<circle cx="12" cy="12" r="3.8" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M6 6l3.3 3.3 M18 6l-3.3 3.3 '
    + 'M6 18l3.3-3.3 M18 18l-3.3-3.3" stroke="currentColor" stroke-width="2.6"/></svg>',
  supplyrun: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 16.5h20 M5 16.5v4 M12 16.5v4 M19 16.5v4" fill="none" '
    + 'stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M8 16.5V8.5h8v8 M8 12.5h8 M12 8.5v4" fill="none" '
    + 'stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  bomber: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5c.6 3.6 5.5 6 5.5 11.2a5.5 5.5 0 01-11 0c0-2.2 1-3.6 2.2-4.8.3 1.6 1 2.4 '
    + '1.9 2.9-.4-3.4.3-6.6 1.4-9.3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>'
    + '<path d="M4 21.5h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};
const KIND_NAMES = { supply: 'Supply run', passengers: 'Passengers' };

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function button(className, text, onClick) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function icon(kind) {
  const node = el('span', 'wk-icon wk-' + kind);
  node.innerHTML = ICONS[kind] || ICONS.supply;
  node.title = KIND_NAMES[kind] || '';
  return node;
}

/**
 * A card's second line: the weather and wind bonus first when there is one ("fog: +20 %", so an ellipsis never
 * cuts it), then where and what.
 */
function detailLine(item) {
  const line = el('div', 'wk-l2');
  if (item.bonus) line.append(el('span', 'wk-bonus', item.bonus), ' · ');
  line.append(item.detail);
  return line;
}

function jobBox(job, onDrop) {
  const box = el('div', 'wk-job');
  const main = el('div', 'wk-main');
  const top = el('div', 'wk-l1');
  top.append(el('span', 'wk-label', 'Your job'), el('b', null, job.title), el('em', 'wk-pay', job.pay));
  main.append(top, detailLine(job));
  box.append(main);
  if (job.canDrop) box.append(button('btn wk-drop', 'Hand back', onDrop));
  return box;
}

/** A special job's icon: what it asks for, in the navigation yellow (a rescue: red). */
function skillIcon(skill) {
  const node = el('span', 'wk-icon wk-skill-icon wk-skill-' + skill.kind);
  node.innerHTML = SKILL_ICONS[skill.kind] || SKILL_ICONS.scenic;
  node.title = skill.label;
  return node;
}

function card(item, onAccept) {
  const node = el('div', 'wk-card' + (item.special ? ' wk-special' : '') + (item.skill ? ' wk-skill' : ''));
  node.dataset.job = item.id;
  if (item.skill) node.dataset.skill = item.skill.kind;
  const main = el('div', 'wk-main');
  const top = el('div', 'wk-l1');
  top.append(el('b', null, item.title));
  if (item.skill) top.append(el('span', 'wk-tag wk-tag-skill', item.skill.label));
  for (const tag of item.tags) top.append(el('span', 'wk-tag', tag));
  top.append(el('em', 'wk-pay', item.pay));
  main.append(top, detailLine(item));
  node.append(item.skill ? skillIcon(item.skill) : icon(item.kind), main);
  if (item.canAccept) node.append(button('go wk-accept', 'Take', () => onAccept(item.id)));
  return node;
}

/**
 * Fills `pane` (under the heading). model: menu-model.js paneModel(); actions: { accept(jobId), drop(), tow() }.
 */
export function renderBoard(pane, model, actions) {
  if (model.status) pane.append(el('p', 'wk-note wk-status', model.status));
  if (model.job) pane.append(jobBox(model.job, actions.drop));
  if (model.note) pane.append(el('p', 'wk-note wk-board-note', model.note));
  if (model.cards.length) {
    const list = el('div', 'wk-cards');
    for (const item of model.cards) list.append(card(item, actions.accept));
    pane.append(list);
  }
  if (model.tow) pane.append(button('btn wk-tow', model.tow.label, actions.tow));
  if (model.lastSlip) pane.append(el('p', 'wk-note wk-last', model.lastSlip));
}

const VIEWS = [['board', 'Board'], ['hangar', 'Hangar'], ['company', 'Company']];

/** The Board | Hangar | Company switch (a .seg control). */
function viewSwitch(current, onView) {
  const seg = el('div', 'seg wk-switch');
  for (const [id, label] of VIEWS) {
    const node = button(null, label, () => onView(id));
    node.dataset.view = id;
    node.setAttribute('aria-pressed', String(id === current));
    seg.append(node);
  }
  return seg;
}

/**
 * The pane with its heading: title, the Board | Hangar | Company switch once the journey has begun (view: the one
 * showing, onView(id)), the money, and under it the goal line. Returns the pane to fill.
 */
export function renderWorkPane(container, model, view, onView) {
  const pane = el('div', 'work');
  const head = el('div', 'wk-head');
  head.append(el('div', 'wk-title', model.title));
  if (model.meta) head.append(viewSwitch(view, onView));
  head.append(el('div', 'wk-meta', model.meta));
  pane.append(head);
  if (model.goal) pane.append(el('p', 'wk-note wk-goal', model.goal));
  container.append(pane);
  return pane;
}
