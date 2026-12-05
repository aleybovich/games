import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClassicScripts } from './helpers/load-classic.js';

const { createTextSize } = loadClassicScripts('js/api/text-size.js');

function fakeRoot() {
  const props = new Map();
  return { props, dataset: {}, style: { setProperty: (name, value) => props.set(name, value) } };
}

test('Small is the default and adds nothing; Medium adds 2 px to every size', () => {
  const textSize = createTextSize(null);
  assert.deepEqual(textSize.sizes, ['small', 'medium']);
  assert.equal(textSize.get(), 'small');
  assert.equal(textSize.px(11), 11);
  assert.equal(textSize.extraPx(), 0);
  assert.equal(textSize.set('medium'), 'medium');
  assert.equal(textSize.px(11), 13);
  assert.equal(textSize.px(30), 32);
  assert.equal(textSize.extraPx(), 2);
});

test('an unknown size falls back to Small', () => {
  const textSize = createTextSize(null);
  textSize.set('medium');
  assert.equal(textSize.set('huge'), 'small');
  assert.equal(textSize.set(undefined), 'small');
  assert.equal(textSize.set('toString'), 'small', 'no inherited names');
  assert.equal(textSize.px(10), 10);
});

test('the size is put on the root element: the --tx step and data-text-size', () => {
  const root = fakeRoot();
  const textSize = createTextSize(root);
  textSize.set('medium');
  assert.equal(root.props.get('--tx'), '2px');
  assert.equal(root.dataset.textSize, 'medium');
  textSize.set('small');
  assert.equal(root.props.get('--tx'), '0px');
  assert.equal(root.dataset.textSize, 'small');
});
