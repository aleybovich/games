// A stand-in for the page, so that the whole game (js/main.js and everything it wires) runs in Node: enough of the
// DOM to parse index.html, find elements, fire events at them and hold 2D canvases (node-canvas). It lays nothing
// out: CSS is not checked here. Development only.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createOffscreen, root } from './offscreen.mjs';

const require = createRequire(path.join(process.env.HELI_SHOT_MODULES, 'noop.js'));
const { createCanvas, loadImage } = require('canvas');
const VOID = new Set(['meta', 'link', 'br', 'img', 'input']);

class PageEvent {
  constructor(type, fields = {}) {
    Object.assign(this, { type, cancelable: true, touches: [] }, fields);
  }
  preventDefault() {}
  stopPropagation() {}
}
class Target {
  constructor() { this.listeners = {}; }
  addEventListener(type, handler) { (this.listeners[type] ||= []).push(handler); }
  removeEventListener() {}
  fire(type, fields) {
    const event = new PageEvent(type, { target: this, currentTarget: this, ...fields });
    for (const handler of this.listeners[type] || []) handler(event);
    if (this['on' + type]) this['on' + type](event);
  }
}
const number = value => parseFloat(value) || 0;
class Element extends Target {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.childNodes = [];
    this.attrs = {};
    this.parentNode = null;
    this.classes = new Set();
    this.dataset = {};
    this.disabled = false;
    this.style = { setProperty(name, value) { this[name] = value; } };
    const classes = this.classes;
    this.classList = {
      add: (...names) => names.forEach(name => classes.add(name)),
      remove: (...names) => names.forEach(name => classes.delete(name)),
      contains: name => classes.has(name),
      toggle: (name, on) => {
        const want = on === undefined ? !classes.has(name) : !!on;
        if (want) classes.add(name); else classes.delete(name);
        return want;
      },
    };
  }
  get className() { return [...this.classes].join(' '); }
  set className(text) { this.classes.clear(); text.split(/\s+/).filter(Boolean).forEach(name => this.classes.add(name)); }
  get hidden() { return 'hidden' in this.attrs; }
  set hidden(value) { if (value) this.attrs.hidden = ''; else delete this.attrs.hidden; }
  setAttribute(name, value) {
    this.attrs[name] = value;
    if (name === 'class') this.className = value;
    if (name === 'disabled') this.disabled = true;
  }
  getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; }
  get children() { return this.childNodes.filter(child => child instanceof Element); }
  get firstChild() { return this.childNodes[0] || null; }
  appendChild(child) { this.childNodes.push(child); child.parentNode = this; return child; }
  append(...children) { children.forEach(child => this.appendChild(typeof child === 'string' ? { textContent: child } : child)); }
  removeChild(child) { this.childNodes.splice(this.childNodes.indexOf(child), 1); return child; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  get textContent() { return this.childNodes.map(child => child.textContent).join(''); }
  set textContent(value) { this.childNodes = [{ textContent: String(value) }]; }
  set innerHTML(html) { this.childNodes = []; parse(html, this); }
  all() { return this.children.flatMap(child => [child, ...child.all()]); }
  querySelectorAll(selector) {
    const parts = selector.split(',').map(part => part.trim());
    return this.all().filter(element => parts.some(part => matches(element, part)));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  focus() {}
  blur() {}
  setPointerCapture() {}
  closest() { return null; }
  getBoundingClientRect() {
    const left = number(this.style.left), top = number(this.style.top);
    const width = number(this.style.width) || 100, height = number(this.style.height) || 34;
    return { left, top, width, height, right: left + width, bottom: top + height };
  }
  getContext() { return (this.context ||= createCanvas(innerWidth, innerHeight).getContext('2d')); }
}
function matches(element, part) {
  const last = part.split(' ').pop();
  const found = last.match(/^([a-z0-9]*)((?:[.#][\w-]+)*)$/i);
  if (!found) return false;
  if (found[1] && element.tagName !== found[1].toUpperCase()) return false;
  return (found[2].match(/[.#][\w-]+/g) || []).every(name => (name[0] === '#' ? element.attrs.id === name.slice(1) : element.classes.has(name.slice(1))));
}
const TOKEN = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([\w]+)>|<([\w]+)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/gi;
function parse(html, into) {
  const open = [into];
  for (const token of html.matchAll(TOKEN)) {
    const top = open[open.length - 1];
    if (token[1]) {
      assert.equal(top.tagName, token[1].toUpperCase(), `the markup closes ${top.tagName} with ${token[1]}`);
      open.pop();
    } else if (token[2]) {
      const element = new Element(token[2]);
      for (const attr of token[3].matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) element.setAttribute(attr[1], attr[2] ?? '');
      top.appendChild(element);
      if (!VOID.has(token[2].toLowerCase()) && !token[4]) open.push(element);
    } else if (token[5]) {
      top.childNodes.push({ textContent: token[5] });
    }
  }
  assert.equal(open.length, 1, 'all tags closed');
}

/** Sets up the page at a size, then runs js/main.js as the browser would. Resolves when the game is ready. */
export async function openGame({ width = 1280, height = 720, touch = false, settings = {} } = {}) {
  const screen = createOffscreen(width, height);
  const win = new Target();
  const doc = new Element('document');
  parse(readFileSync(path.join(root, 'index.html'), 'utf8'), doc);
  const ids = doc.all().map(element => element.attrs.id).filter(Boolean);
  assert.equal(new Set(ids).size, ids.length, 'every id is used once');
  doc.createElement = tag => (tag === 'canvas' ? createCanvas(1, 1) : new Element(tag));
  doc.createTextNode = text => ({ textContent: text });
  doc.getElementById = id => doc.querySelector('#' + id);
  doc.body = doc.querySelector('body');
  doc.documentElement = doc.querySelector('html');
  doc.querySelector('#gl').getContext = () => screen.gl;
  Object.defineProperty(screen.gl, 'canvas', { configurable: true, writable: true, value: doc.querySelector('#gl') });
  const kept = new Map([['shahedhunter.settings.v1', JSON.stringify({ v: 2, quality: 'high', sound: false, ...settings })]]);
  Object.assign(globalThis, {
    document: doc, innerWidth: width, innerHeight: height, devicePixelRatio: 1,
    matchMedia: query => ({ matches: touch && /coarse/.test(query) }),
    addEventListener: (type, handler) => win.addEventListener(type, handler),
    getComputedStyle: () => ({ getPropertyValue: () => '', paddingTop: '0px', paddingLeft: '0px', paddingRight: '0px', paddingBottom: '0px' }),
    requestAnimationFrame: () => 0,
    fetch: async url => {
      const bytes = readFileSync(path.join(root, url));
      return { ok: true, blob: async () => bytes, json: async () => JSON.parse(bytes) };
    },
    createImageBitmap: async bytes => loadImage(bytes),
    location: { protocol: 'https:', href: 'https://game.test/heli/' },
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: key => kept.delete(key) } });
  globalThis.top = globalThis;
  await import('../../js/main.js');
  for (let i = 0; i < 600 && !globalThis.ShahedHunter; i++) await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(globalThis.ShahedHunter, 'the game started: ' + doc.querySelector('#fatal').textContent);
  const $ = selector => doc.querySelector(selector);
  /** The 3D picture with the HUD canvas laid over it, and on a phone the outlines of the thumb buttons. */
  async function save(file, over = '#hud') {
    screen.save(file);
    const canvas = createCanvas(width, height);
    const g = canvas.getContext('2d');
    g.drawImage(await loadImage(readFileSync(file)), 0, 0);
    if (over) g.drawImage($(over).getContext('2d').canvas, 0, 0);
    if (touch && !$('#touch').hidden) drawButtons(g, $('#touch').querySelectorAll('button'));
    if (!$('#flightui').hidden) drawButtons(g, $('#flightui').querySelectorAll('button'));
    const { writeFileSync } = await import('node:fs');
    writeFileSync(file, canvas.toBuffer('image/png'));
  }
  return { ...globalThis.ShahedHunter, $, win, screen, save, key: (code, type = 'keydown') => win.fire(type, { code, repeat: false }) };
}
function drawButtons(g, buttons) {
  g.font = '600 12px sans-serif';
  g.textAlign = 'center';
  for (const button of buttons) {
    if (button.hidden) continue;
    const box = button.getBoundingClientRect();
    g.strokeStyle = 'rgba(190,255,200,.65)';
    g.strokeRect(box.left, box.top, box.width, box.height);
    g.fillStyle = 'rgba(220,255,225,.9)';
    const label = button.classes.has('lift') ? (button.attrs.id === 'liftUp' ? '▲' : '▼') : button.textContent;
    g.fillText(label, box.left + box.width / 2, box.top + box.height / 2 + 4);
  }
}
