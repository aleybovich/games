// Small DOM helpers and the formatters every screen uses.
export const $ = selector => document.querySelector(selector);
export const fmt = n => Math.round(n).toLocaleString('en-US');
export const fmtDistance = d => (d >= 1000 ? (d / 1000).toFixed(d >= 10000 ? 0 : 1) + ' km' : Math.max(0, Math.round(d)) + ' m');
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const esc = text => String(text).replace(/[&<>"]/g, ch => ESCAPES[ch]);
