// The passenger-comfort indicator in the HUD's left slot: one small instrument box with the
// score, the passenger's mood (or a hint while they are being shaken about) and a colour.
// DOM only; it writes only what changed.

const LEVEL_CLASSES = { good: 'mis-comfort-good', caution: 'mis-comfort-caution', warn: 'mis-comfort-warn' };

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/** createComfortGauge() -> { element, show(score, mood, level, hint) } */
export function createComfortGauge() {
  const box = element('div', 'inst sm mis-comfort ' + LEVEL_CLASSES.good);
  const value = element('div', 'val', '100');
  const sub = element('div', 'sub', '');
  box.append(element('div', 'lbl', 'Passenger'), value, sub);
  const shown = { score: 100, line: '', level: 'good' };

  function showLevel(level) {
    if (level === shown.level) return;
    box.classList.remove(LEVEL_CLASSES[shown.level]);
    box.classList.add(LEVEL_CLASSES[level]);
    shown.level = level;
  }

  /** score 0..100 (rounded here); hint replaces the mood while it is not empty. */
  function show(score, mood, level, hint) {
    const rounded = Math.round(score);
    if (rounded !== shown.score) {
      shown.score = rounded;
      value.textContent = String(rounded);
    }
    const line = hint || mood;
    if (line !== shown.line) {
      shown.line = line;
      sub.textContent = line;
      box.classList.toggle('mis-comfort-hint', Boolean(hint));
    }
    showLevel(level);
  }

  return { element: box, show };
}
