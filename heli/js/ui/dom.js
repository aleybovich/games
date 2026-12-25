// Small DOM helpers and the formatters every screen uses.
export const $ = selector => document.querySelector(selector);
export const fmt = n => Math.round(n).toLocaleString('en-US');
export const fmtDistance = d => (d >= 1000 ? (d / 1000).toFixed(d >= 10000 ? 0 : 1) + ' km' : Math.max(0, Math.round(d / 10) * 10) + ' m');
/** Seconds as m:ss. */
export function fmtClock(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const s = whole % 60;
  return Math.floor(whole / 60) + ':' + (s < 10 ? '0' : '') + s;
}
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const esc = text => String(text).replace(/[&<>"]/g, ch => ESCAPES[ch]);

/**
 * Builds an element: el('button', 'btn primary', 'Take off', { id: 'go', 'data-act': 'start' }).
 * `content` is text, or an element, or an array of either. Text is set as text, never as markup, so a mission's
 * words cannot break the page. An attribute given as `false` or `null` is left off.
 */
export function el(tag, className, content, attrs) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (attrs) {
    for (const name of Object.keys(attrs)) {
      const value = attrs[name];
      if (value !== false && value != null) node.setAttribute(name, value === true ? '' : value);
    }
  }
  add(node, content);
  return node;
}
/** Appends text, an element, or a list of either. */
export function add(node, content) {
  if (content == null || content === false) return node;
  if (Array.isArray(content)) {
    for (const item of content) add(node, item);
    return node;
  }
  node.appendChild(typeof content === 'object' ? content : document.createTextNode(String(content)));
  return node;
}
/** Empties an element and fills it again. */
export function fill(node, content) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return add(node, content);
}
