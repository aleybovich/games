// The Complete note (js/features/career/transfer-note-model.js): what it says for each thing under way at a dock, and
// which one it is about when two are under way at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMPLETE_KEY, COMPLETE_KEY_CAP, COMPLETE_LABEL, TRANSFER, TRANSFER_ORDER, pickTransfer, transferProgress, transferText, transferWords,
} from '../../js/features/career/transfer-note-model.js';
import { loadClassicScripts } from './helpers/load-classic.js';

test('each thing under way has its own short line, with how far it is', () => {
  assert.equal(transferText({ kind: TRANSFER.BOARDING, moved: 2, count: 4 }), 'Passengers boarding · 2 of 4');
  assert.equal(transferText({ kind: TRANSFER.GETTING_OUT, moved: 1, count: 3 }), 'Passengers getting out · 1 of 3');
  assert.equal(transferText({ kind: TRANSFER.LOADING, moved: 0, count: 6 }), 'Loading freight · 0 of 6');
  assert.equal(transferText({ kind: TRANSFER.UNLOADING, moved: 3, count: 8 }), 'Unloading freight · 3 of 8');
  assert.equal(transferText({ kind: TRANSFER.SURVIVORS_IN, moved: 1, count: 2 }), 'Survivors boarding · 1 of 2');
  assert.equal(transferText({ kind: TRANSFER.SURVIVORS_OUT, moved: 2, count: 2 }), 'Survivors getting out · 2 of 2');
  assert.equal(transferText({ kind: TRANSFER.MECHANIC }), 'Mechanic at work');
  for (const kind of Object.values(TRANSFER)) {
    const text = transferText({ kind, moved: 10, count: 10 });
    assert.ok(text.length > 0 && text.length <= 34, `${kind}: short (${text.length}): ${text}`);
  }
});

test('the words and the count are given apart too, so the line can break between them', () => {
  const transfer = { kind: TRANSFER.UNLOADING, moved: 3, count: 8 };
  assert.equal(transferWords(transfer), 'Unloading freight');
  assert.equal(transferProgress(transfer), '3 of 8');
  assert.equal(transferProgress({ kind: TRANSFER.MECHANIC }), '', 'nothing to count');
});

test('the count never says more than there are, fewer than none, or half a piece', () => {
  assert.equal(transferProgress({ kind: TRANSFER.LOADING, moved: 9, count: 6 }), '6 of 6');
  assert.equal(transferProgress({ kind: TRANSFER.LOADING, moved: -1, count: 6 }), '0 of 6');
  assert.equal(transferProgress({ kind: TRANSFER.LOADING, moved: undefined, count: 6 }), '0 of 6');
  assert.equal(transferProgress({ kind: TRANSFER.LOADING, moved: 2.4, count: 6 }), '2 of 6');
  assert.equal(transferProgress({ kind: TRANSFER.LOADING, moved: 2, count: 0 }), '');
});

test('nothing under way, or something unknown: no words', () => {
  assert.equal(transferText(null), '');
  assert.equal(transferText({ kind: 'dancing', moved: 1, count: 2 }), '');
  assert.equal(transferWords(undefined), '');
  assert.equal(transferProgress(null), '');
});

test('one note at a time: what leaves the aircraft before what comes to it, people before freight', () => {
  const out = { kind: TRANSFER.GETTING_OUT, moved: 1, count: 4 };
  const boarding = { kind: TRANSFER.BOARDING, moved: 0, count: 3 };
  const loading = { kind: TRANSFER.LOADING, moved: 0, count: 5 };
  const mechanic = { kind: TRANSFER.MECHANIC };
  assert.equal(pickTransfer([null, null, null, null]), null);
  assert.equal(pickTransfer([]), null);
  assert.equal(pickTransfer([null, loading]), loading);
  assert.equal(pickTransfer([loading, out]), out, 'the people of the last job get out before the next load goes on');
  assert.equal(pickTransfer([boarding, null, loading, mechanic]), mechanic);
  assert.equal(pickTransfer([loading, boarding]), boarding);
  assert.equal(pickTransfer([{ kind: 'dancing' }, loading]), loading, 'an unknown kind is never shown');
  // back to back: when the first is over, the second is the one
  assert.equal(pickTransfer([null, loading]), loading);
  assert.deepEqual([...TRANSFER_ORDER].sort(), Object.values(TRANSFER).sort(), 'every kind has its place in the order');
});

test('the button says Complete, and its key is one no other part of the game uses (the Help tab lists it)', () => {
  assert.equal(COMPLETE_LABEL, 'Complete');
  assert.equal(COMPLETE_KEY, 'Key' + COMPLETE_KEY_CAP);
  loadClassicScripts('js/core/help-model.js');
  const help = globalThis;
  const rows = help.helpKeyRows();
  const mine = rows.filter(row => row.keys.includes(COMPLETE_KEY_CAP));
  assert.equal(mine.length, 1, 'listed once among the keys');
  assert.match(mine[0].text, /Complete/);
  const work = help.helpSections('keys').find(section => section.id === 'work');
  assert.ok(work.items.some(item => item.text.includes('{' + COMPLETE_LABEL + '}') && item.text.includes('`' + COMPLETE_KEY_CAP + '`')), 'Work and jobs names the button and its key');
  const touch = help.helpSections('stick').find(section => section.id === 'work');
  assert.ok(touch.items.some(item => item.text.includes('{' + COMPLETE_LABEL + '}') && !item.text.includes('`')), 'on a phone the button, no key');
});
