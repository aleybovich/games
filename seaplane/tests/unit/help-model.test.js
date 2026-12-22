// The Help tab's words (js/core/help-model.js): the same sections for every Controls setting, the keyboard's keys
// only on the keyboard, no empty or broken lines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

loadClassicScripts('js/core/help-model.js');
const { helpSections, helpRuns, helpKeyRows } = globalThis;

const CONTROLS = ['keys', 'tilt', 'stick'];
const IDS = ['start', 'controls', 'screen', 'aids', 'work', 'calls', 'trouble', 'rewind', 'tips'];

/** Every line of a set of sections: the terms, the texts and the keys table's texts. */
function lines(sections) {
  return sections.flatMap(s => [s.title, ...s.items.flatMap(i => [i.term, i.text]), ...(s.keys || []).map(k => k.text)]);
}

test('every control mode yields every section, in the same order, with unique titles', () => {
  for (const control of CONTROLS) {
    const sections = helpSections(control);
    assert.deepEqual(sections.map(s => s.id), IDS, control);
    assert.equal(new Set(sections.map(s => s.title)).size, sections.length, control + ': titles differ');
  }
});

test('the first two sections are open, the rest closed', () => {
  for (const control of CONTROLS) {
    assert.deepEqual(helpSections(control).map(s => s.open), IDS.map((_, i) => i < 2), control);
  }
});

test('the keyboard section (a table of keys) is there only for keys', () => {
  for (const control of CONTROLS) {
    const withKeys = helpSections(control).filter(s => s.keys);
    if (control === 'keys') assert.deepEqual(withKeys.map(s => s.id), ['controls']);
    else assert.deepEqual(withKeys, [], control);
  }
  const controls = Object.fromEntries(CONTROLS.map(c => [c, helpSections(c).find(s => s.id === 'controls').title]));
  assert.match(controls.keys, /keyboard/);
  assert.match(controls.tilt, /tilt/);
  assert.match(controls.stick, /touch stick/);
});

test('no empty items, terms or key rows', () => {
  for (const control of CONTROLS) {
    for (const section of helpSections(control)) {
      assert.ok(section.items.length > 0, `${control}/${section.id} has items`);
      for (const item of section.items) {
        assert.ok(item && typeof item.term === 'string' && item.term.trim(), `${control}/${section.id}: a term`);
        assert.ok(typeof item.text === 'string' && item.text.trim().length > 10, `${control}/${section.id}/${item.term}: a text`);
      }
      for (const row of section.keys || []) {
        assert.ok(row.keys.length > 0 && row.keys.every(k => k.trim()), `${row.text}: keys`);
        assert.ok(row.text.trim(), row.keys.join(' '));
      }
    }
  }
});

test('items stay short: a term is a word or three, a line a sentence or three', () => {
  for (const control of CONTROLS) {
    for (const section of helpSections(control)) {
      for (const item of section.items) {
        assert.ok(item.term.length <= 16, `${item.term}: a short term`);
        assert.ok(item.text.length <= 190, `${item.term}: ${item.text.length} characters`);
      }
    }
  }
});

test('the marks split cleanly: `X` is a key cap, {X} a label, and nothing stray is left in the text', () => {
  assert.deepEqual(helpRuns('Press {START} (`I`).'), [
    { kind: 'text', text: 'Press ' }, { kind: 'button', text: 'START' }, { kind: 'text', text: ' (' },
    { kind: 'key', text: 'I' }, { kind: 'text', text: ').' },
  ]);
  assert.deepEqual(helpRuns('`]` up, `[` down'), [
    { kind: 'key', text: ']' }, { kind: 'text', text: ' up, ' }, { kind: 'key', text: '[' }, { kind: 'text', text: ' down' },
  ]);
  for (const control of CONTROLS) {
    for (const line of lines(helpSections(control))) {
      for (const run of helpRuns(line)) {
        assert.ok(run.text.length > 0, line);
        if (run.kind === 'text') assert.doesNotMatch(run.text, /[`{}]/, `a stray mark in "${line}"`);
      }
    }
  }
});

test('on a touch control no key is named; on the keyboard every key named is in the keys table', () => {
  const keyRuns = control => lines(helpSections(control)).flatMap(helpRuns).filter(r => r.kind === 'key').map(r => r.text);
  assert.deepEqual(keyRuns('tilt'), []);
  assert.deepEqual(keyRuns('stick'), []);
  const table = new Set(helpKeyRows().flatMap(row => row.keys));
  const named = keyRuns('keys');
  assert.ok(named.length >= 8, 'the keyboard text names its keys');
  for (const key of named) assert.ok(table.has(key), `${key} is in the table`);
});

test('the newer things a player meets each have a line: boarding at the dock, mooring, other aircraft', () => {
  const text = lines(helpSections('stick')).join('\n');
  assert.match(text, /Lay a float against it and hold still/);
  assert.match(text, /Dock hands carry it aboard/);
  assert.match(text, /held to the dock\. Open the throttle/);
  assert.match(text, /Settings, Air traffic/);
  assert.match(text, /Tap one to close it/);
  assert.match(text, /Tap another aircraft on the map: a blue marker follows it\. Tap it again to stop\./);
  assert.match(lines(helpSections('keys')).join('\n'), /Click one to close it/);
  assert.match(lines(helpSections('keys')).join('\n'), /Click another aircraft on the map/);
});
