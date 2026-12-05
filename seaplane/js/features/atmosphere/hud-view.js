// The clock on the HUD: a chip with the game time. DOM only. The text is written only when it changes.

/** createClockChip(document) -> { element, setText(string) } */
export function createClockChip(doc) {
  const element = doc.createElement('div');
  element.className = 'chip clock-chip';
  const label = doc.createElement('span');
  label.className = 'lbl';
  label.textContent = 'Time';
  const text = doc.createElement('span');
  text.className = 'clock-text';
  element.appendChild(label);
  element.appendChild(text);
  let shown = '';

  function setText(value) {
    if (value === shown) return;
    shown = value;
    text.textContent = value;
  }

  return { element, setText };
}
