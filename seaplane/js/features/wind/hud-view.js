// The wind read-out on the HUD: a chip with an arrow and a line of text. DOM only.
// The text is written only when it changes; the caller turns the arrow only when it moved (index.js).

const SVG_NS = 'http://www.w3.org/2000/svg';
const ARROW_PATH = 'M8 1 L13 8 H10 V15 H6 V8 H3 Z'; // points up: the air is going where the nose points (a tailwind)

function buildArrow(doc) {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'wind-arrow');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ARROW_PATH);
  svg.appendChild(path);
  return svg;
}

function buildSpan(doc, className, text) {
  const span = doc.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

/**
 * createWindChip(document) -> { element, setText(string), setArrow(deg | null) }
 * setArrow(null) hides the arrow (calm air has no direction).
 */
export function createWindChip(doc) {
  const element = doc.createElement('div');
  element.className = 'chip wind-chip';
  const arrow = buildArrow(doc);
  const text = buildSpan(doc, 'wind-text', '');
  element.appendChild(buildSpan(doc, 'lbl', 'Wind'));
  element.appendChild(arrow);
  element.appendChild(text);
  const shown = { text: '' };

  function setText(value) {
    if (value === shown.text) return;
    shown.text = value;
    text.textContent = value;
  }

  /** deg: the rotation (0 points up, clockwise), or null to hide the arrow. */
  function setArrow(deg) {
    arrow.style.visibility = deg === null ? 'hidden' : 'visible';
    if (deg !== null) arrow.style.transform = `rotate(${Math.round(deg)}deg)`;
  }

  arrow.style.visibility = 'hidden';
  return { element, setText, setArrow };
}
