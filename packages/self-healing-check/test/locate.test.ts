import test from 'node:test';
import assert from 'node:assert/strict';
import { flatten } from '../src/dom.ts';
import type { Node } from '../src/dom.ts';
import { GUARD, locate, RECORDED, score } from '../src/locate.ts';

const btn = (id: string, text: string, extra: Record<string, string> = {}, cls = 'btn primary'): Node => ({ tag: 'button', attrs: { id, class: cls, type: 'submit', ...extra }, text });
const page = (...kids: Node[]): Node => ({ tag: 'body', children: [{ tag: 'div', children: kids }] });

test('the recorded id is found first, by every strategy', () => {
  for (const s of ['strict', 'naive', 'guarded'] as const) {
    const f = locate(page(btn('pay', 'Pay')), s);
    assert.deepEqual([f.how, f.node!.text], ['id', 'Pay'], s);
  }
});

test('strict never heals: a changed id is not found', () => {
  assert.deepEqual(locate(page(btn('pay2', 'Pay')), 'strict'), { node: null, how: 'not found' });
});

test('the score rewards tag, classes, label, type and parent, and the label counts most', () => {
  const same = flatten(page(btn('x', 'Pay')))[2]!;
  assert.equal(score(same, RECORDED), 1 + 2 + 4 + 1 + 0.5);
  const otherLabel = flatten(page(btn('x', 'Cancel')))[2]!;
  assert.equal(score(otherLabel, RECORDED), 1 + 2 + 0 + 1 + 0.5);
  const part = flatten(page(btn('x', 'Pay now')))[2]!;
  assert.equal(score(part, RECORDED), 1 + 2 + 2 + 1 + 0.5);
  const upper = flatten(page(btn('x', '  PAY ')))[2]!;
  assert.equal(score(upper, RECORDED), score(same, RECORDED));
});

test('classes are compared as a share of all the classes either element has', () => {
  const half = flatten(page(btn('x', 'Pay', {}, 'btn')))[2]!; // one of two shared: 2 * 1 / 2 = 1
  assert.equal(score(half, RECORDED), 1 + 1 + 4 + 1 + 0.5);
  const none = flatten(page(btn('x', 'Pay', {}, '')))[2]!;
  assert.equal(score(none, RECORDED), 1 + 0 + 4 + 1 + 0.5);
});

test('naive healing takes the best match whatever it is, and gives up only when nothing matches at all', () => {
  const f = locate(page(btn('a', 'Delete order'), btn('b', 'Pay now')), 'naive');
  assert.equal(f.node!.text, 'Pay now');
  assert.equal(locate({ tag: 'body', children: [{ tag: 'span', text: 'hello' }] }, 'naive').how, 'not found');
});

test('guarded healing heals a clear, usable match whose label agrees', () => {
  const f = locate(page(btn('pay-now', 'Pay now'), btn('save', 'Save for later', {}, 'btn secondary')), 'guarded');
  assert.equal(f.how, 'healed');
  assert.equal(f.node!.text, 'Pay now');
});

test('guarded healing refuses a different label even when everything else matches, and names its guess', () => {
  const f = locate(page(btn('x', 'Delete order')), 'guarded');
  assert.equal(f.node, null);
  assert.equal(f.how, 'not found');
  assert.equal(f.suggestion!.text, 'Delete order');
});

test('guarded healing refuses a different label even when the score is high (a recorded name matches)', () => {
  const named = { ...RECORDED, name: 'pay' };
  const wrongLabel: Node = { tag: 'button', attrs: { name: 'pay', class: 'btn primary', type: 'submit' }, text: 'Delete order' };
  assert.ok(score(flatten(page(wrongLabel))[2]!, named) >= GUARD.minScore);
  assert.equal(locate(page(wrongLabel), 'guarded', named).node, null);
  assert.equal(locate(page(wrongLabel), 'naive', named).how, 'healed');
  const noLabel: Node = { tag: 'button', attrs: { name: 'pay', class: 'btn primary', type: 'submit' } };
  assert.equal(locate(page(noLabel), 'guarded', named).node, null); // an empty label never agrees
});

test('guarded healing refuses a hidden or a disabled button', () => {
  assert.equal(locate(page(btn('x', 'Pay', { hidden: '' })), 'guarded').node, null);
  assert.equal(locate(page(btn('x', 'Pay', { disabled: '' })), 'guarded').node, null);
});

test('guarded healing refuses when two elements are almost as good', () => {
  const f = locate(page(btn('a', 'Pay'), btn('b', 'Pay')), 'guarded');
  assert.equal(f.node, null);
  assert.ok(f.suggestion);
});

test('the score limit and the margin limit are inclusive: exactly at them heals, a little under refuses', () => {
  const weak: Node = { tag: 'a', attrs: { class: '' }, text: 'Pay' }; // tag 0, classes 0, label 4, type 0, parent 0.5 = 4.5
  assert.equal(score(flatten(page(weak))[2]!, RECORDED), 4.5);
  assert.equal(locate(page(weak), 'guarded').node, null); // 4.5 is under the limit of 5
  const edge: Node = { tag: 'a', attrs: { class: '', type: 'submit' }, text: 'Pay' }; // 5.5
  assert.equal(locate(page(edge), 'guarded').how, 'healed');
  assert.equal(GUARD.minScore, 5);
  assert.equal(GUARD.minMargin, 1.5);
  const rival: Node = { tag: 'button', attrs: { class: 'btn primary', type: 'submit' }, text: 'Pay' }; // 8.5
  const nearly: Node = { tag: 'button', attrs: { class: 'btn primary', type: 'submit' }, text: 'Pay now' }; // 6.5: 2.0 under
  assert.equal(locate(page(rival, nearly), 'guarded').how, 'healed');
  const close: Node = { tag: 'button', attrs: { class: 'btn', type: 'submit' }, text: 'Pay' }; // 7.5: 1.0 under
  assert.equal(locate(page(rival, close), 'guarded').node, null);
});

test('a tie goes to the element that comes first on the page', () => {
  const f = locate(page(btn('a', 'Pay now'), btn('b', 'Pay later')), 'naive');
  assert.equal(f.node!.attrs!.id, 'a');
});
