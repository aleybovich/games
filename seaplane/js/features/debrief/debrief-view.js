// The debrief box on the crash screen, in four sections:
//   Why       the heading ("Why: too fast and steep on final") and one line per finding: the measured value in
//             bold with its figures, what is safe, and the correction
//   At impact each figure next to its target, marked ok / marginal / bad by a symbol and a colour
//   What happened  the key moments of the last seconds
//   Next time      the recipe for this situation, the step that fixes the main cause stressed
// Two columns (Why + At impact | What happened + Next time) where there is room (css/debrief.css). DOM only.

/** The symbol of each status: the colour is never the only sign. */
const MARKS = { ok: '✓', marginal: '!', bad: '✗', info: '·' };
const MARK_WORDS = { ok: 'on target', marginal: 'marginal', bad: 'off target', info: 'for reference' };

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function sectionTitle(doc, text) {
  return element(doc, 'div', 'db-sh', text);
}

/* ---- why ---- */

function lineElement(doc, line) {
  const item = element(doc, 'li', 'db-line');
  item.dataset.finding = line.id;
  item.append(element(doc, 'b', 'db-val', line.text));
  if (line.also) item.append(element(doc, 'span', 'db-also', ' ' + line.also));
  if (line.safe) item.append(element(doc, 'span', 'db-safe', ' — ' + line.safe));
  if (line.tip) item.append(element(doc, 'span', 'db-tip', line.tip));
  return item;
}

function renderWhy(doc, section, debrief) {
  section.textContent = '';
  section.append(element(doc, 'div', 'db-h', debrief.heading));
  if (!debrief.lines.length) return;
  const list = element(doc, 'ul', 'db-lines');
  for (const line of debrief.lines) list.append(lineElement(doc, line));
  section.append(list);
}

/* ---- at impact ---- */

function factElement(doc, fact) {
  const item = element(doc, 'tr', 'db-fact');
  item.dataset.fact = fact.id;
  item.dataset.status = fact.status;
  const mark = element(doc, 'td', 'db-mark', MARKS[fact.status] || MARKS.info);
  mark.setAttribute('aria-label', MARK_WORDS[fact.status] || MARK_WORDS.info);
  item.append(mark, element(doc, 'th', 'db-fl', fact.label), element(doc, 'td', 'db-fv', fact.value),
    element(doc, 'td', 'db-ft', fact.target));
  return item;
}

function renderImpact(doc, section, rows) {
  section.textContent = '';
  section.append(sectionTitle(doc, 'At impact · target'));
  const table = element(doc, 'table', 'db-facts');
  const body = element(doc, 'tbody');
  for (const fact of rows) body.append(factElement(doc, fact));
  table.append(body);
  section.append(table);
}

/* ---- what happened ---- */

function momentElement(doc, moment) {
  const item = element(doc, 'li', 'db-moment');
  item.dataset.moment = moment.id;
  item.append(element(doc, 'span', 'db-when', moment.when), element(doc, 'span', 'db-mtext', moment.text));
  return item;
}

function renderTimeline(doc, section, moments) {
  section.textContent = '';
  section.hidden = !moments.length;
  if (!moments.length) return;
  section.append(sectionTitle(doc, 'What happened'));
  const list = element(doc, 'ol', 'db-timeline');
  for (const moment of moments) list.append(momentElement(doc, moment));
  section.append(list);
}

/* ---- next time ---- */

function renderRecipe(doc, section, recipe) {
  section.textContent = '';
  section.append(sectionTitle(doc, 'Next time: ' + recipe.title));
  section.append(element(doc, 'div', 'db-intro', recipe.intro));
  const list = element(doc, 'ol', 'db-steps');
  for (const item of recipe.steps) {
    const entry = element(doc, 'li', item.focus ? 'db-step db-focus' : 'db-step', item.text);
    entry.dataset.step = item.id;
    list.append(entry);
  }
  section.append(list);
}

/** A debrief box: { element, render(debrief) }. render rewrites it for another crash. */
export function createDebriefView(doc) {
  const root = element(doc, 'div', 'debrief');
  root.setAttribute('role', 'note');
  const columnA = element(doc, 'div', 'db-col');
  const columnB = element(doc, 'div', 'db-col');
  const why = element(doc, 'section', 'db-sec db-why');
  const impact = element(doc, 'section', 'db-sec db-impact');
  const timeline = element(doc, 'section', 'db-sec db-what');
  const recipe = element(doc, 'section', 'db-sec db-next');
  columnA.append(why, impact);
  columnB.append(timeline, recipe);
  root.append(columnA, columnB);

  function render(debrief) {
    root.classList.toggle('db-unknown', !debrief.known);
    root.dataset.cause = debrief.cause || 'unknown';
    root.dataset.situation = debrief.situation || 'flight';
    renderWhy(doc, why, debrief);
    renderImpact(doc, impact, debrief.atImpact || []);
    renderTimeline(doc, timeline, debrief.timeline || []);
    renderRecipe(doc, recipe, debrief.recipe);
  }

  return { element: root, render };
}
