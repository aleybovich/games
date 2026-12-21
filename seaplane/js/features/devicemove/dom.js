// Small helpers for the feature's views (ARCHITECTURE 4.27).

/** An element with a class and, when given, a text. */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** A numbered list of steps. */
export function stepsList(steps) {
  const list = el('ol', 'dm-steps');
  for (const step of steps) list.appendChild(el('li', '', step));
  return list;
}

/**
 * A small labelled row of choices, one of them pressed: options [{ value, label }]. onPick(value) on a press of
 * another one. -> { element, set(value) }.
 */
export function choiceRow(label, options, value, onPick) {
  const row = el('div', 'dm-choice');
  const group = el('div', 'seg');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const buttons = options.map(option => {
    const button = el('button', '', option.label);
    button.type = 'button';
    button.dataset.value = String(option.value);
    button.addEventListener('click', () => {
      if (button.getAttribute('aria-pressed') === 'true') return;
      set(option.value);
      onPick(option.value);
    });
    group.appendChild(button);
    return button;
  });
  function set(next) {
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(options[i].value === next)));
  }
  set(value);
  row.append(el('span', 'lab', label), group);
  return { element: row, set };
}
