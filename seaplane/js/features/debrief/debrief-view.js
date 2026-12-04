// The debrief box on the crash screen: a heading ("Why: too fast and steep on final") and one compact
// line per finding: the measured value in bold, what is safe, and the tip. DOM only.

function element(doc, tag, className) {
  const node = doc.createElement(tag);
  node.className = className;
  return node;
}

function lineElement(doc, line) {
  const item = element(doc, 'li', 'db-line');
  item.dataset.finding = line.id;
  const value = element(doc, 'b', 'db-val');
  value.textContent = line.text;
  item.append(value);
  if (line.safe) {
    const safe = element(doc, 'span', 'db-safe');
    safe.textContent = ' — ' + line.safe;
    item.append(safe);
  }
  if (line.tip) {
    const tip = element(doc, 'span', 'db-tip');
    tip.textContent = line.tip;
    item.append(tip);
  }
  return item;
}

/** A debrief box: { element, render(debrief) }. render rewrites it for another crash. */
export function createDebriefView(doc) {
  const root = element(doc, 'div', 'debrief');
  root.setAttribute('role', 'note');
  const heading = element(doc, 'div', 'db-h');
  const list = element(doc, 'ul', 'db-lines');
  root.append(heading, list);

  function render(debrief) {
    root.classList.toggle('db-unknown', !debrief.known);
    root.dataset.cause = debrief.cause || 'unknown';
    heading.textContent = debrief.heading;
    list.textContent = '';
    for (const line of debrief.lines) list.append(lineElement(doc, line));
  }

  return { element: root, render };
}
