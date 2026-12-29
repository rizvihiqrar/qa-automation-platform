import test from 'node:test';
import assert from 'node:assert/strict';
import { attr, classesOf, clone, find, flatten, usable } from '../src/dom.ts';
import type { Node } from '../src/dom.ts';

const tree: Node = { tag: 'body', children: [{ tag: 'div', attrs: { class: 'a  b' }, children: [{ tag: 'button', attrs: { id: 'x' }, text: 'Go' }] }, { tag: 'p' }] };

test('flatten lists elements in page order with their parent', () => {
  const els = flatten(tree);
  assert.deepEqual(els.map((e) => e.node.tag), ['body', 'div', 'button', 'p']);
  assert.equal(els[0]!.parent, null);
  assert.equal(els[2]!.parent!.tag, 'div');
  assert.deepEqual(els.map((e) => e.index), [0, 1, 2, 3]);
});

test('attr gives an empty string for a missing attribute, and classes ignore extra spaces', () => {
  assert.equal(attr(tree, 'id'), '');
  assert.deepEqual(classesOf(tree.children![0]!), ['a', 'b']);
  assert.deepEqual(classesOf(tree), []);
});

test('find returns the first match or nothing', () => {
  assert.equal(find(tree, (n) => n.attrs?.id === 'x')!.text, 'Go');
  assert.equal(find(tree, (n) => n.tag === 'table'), undefined);
});

test('a clone can be changed without changing the original', () => {
  const c = clone(tree);
  c.children![0]!.attrs!.class = 'changed';
  assert.equal(tree.children![0]!.attrs!.class, 'a  b');
});

test('an element is usable unless it is hidden or disabled, even when the attribute is empty', () => {
  assert.equal(usable({ tag: 'button' }), true);
  assert.equal(usable({ tag: 'button', attrs: { hidden: '' } }), false);
  assert.equal(usable({ tag: 'button', attrs: { disabled: '' } }), false);
  assert.equal(usable({ tag: 'button', attrs: { disabled: 'disabled' } }), false);
});
