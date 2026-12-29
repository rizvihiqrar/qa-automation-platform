import { clone, find } from './dom.ts';
import type { Node } from './dom.ts';

const el = (tag: string, attrs: Record<string, string> = {}, text?: string, children?: Node[]): Node => ({ tag, attrs, ...(text !== undefined ? { text } : {}), ...(children ? { children } : {}) });

// The page the test was recorded on. `data-truth` marks the element a person means by "the Pay button".
// It is the answer key and is never used by a locator.
export const BASELINE: Node = el('body', {}, undefined, [
  el('header', {}, undefined, [el('h1', {}, 'Checkout')]),
  el('main', {}, undefined, [
    el('form', { id: 'order-form' }, undefined, [
      el('div', { class: 'summary' }, 'Order total $48.00'),
      el('div', { class: 'actions' }, undefined, [
        el('button', { id: 'save', class: 'btn secondary', type: 'button' }, 'Save for later'),
        el('button', { id: 'pay', class: 'btn primary', type: 'submit', 'data-truth': 'pay' }, 'Pay'),
        el('button', { id: 'cancel', class: 'btn link', type: 'button' }, 'Cancel'),
      ]),
    ]),
  ]),
  el('aside', {}, undefined, [el('form', { id: 'news' }, undefined, [el('input', { name: 'email', type: 'email' }), el('button', { id: 'subscribe', class: 'btn secondary', type: 'submit' }, 'Subscribe')])]),
]);

// expected: a drift should heal (return the Pay button); a defect must be refused (return nothing).
export type Variant = { id: string; kind: 'drift' | 'defect'; what: string; build: () => Node };

const pay = (t: Node): Node => find(t, (n) => n.attrs?.['data-truth'] === 'pay')!;
const actions = (t: Node): Node => find(t, (n) => n.attrs?.class === 'actions')!;
const variant = (id: string, kind: Variant['kind'], what: string, edit: (t: Node) => void): Variant => ({
  id, kind, what, build: () => { const t = clone(BASELINE); edit(t); return t; },
});

// Harmless changes: the right element is still there, so a locator should find it again.
// Real defects: the right element is gone or wrong, so a locator that still finds something has hidden a bug.
export const VARIANTS: Variant[] = [
  variant('d01', 'drift', 'the id is renamed (pay to pay-now)', (t) => { pay(t).attrs!.id = 'pay-now'; }),
  variant('d02', 'drift', 'the styling classes are renamed', (t) => { pay(t).attrs!.class = 'button button--main'; }),
  variant('d03', 'drift', 'the button is wrapped in an extra container', (t) => { const a = actions(t); const p = pay(t); a.children = a.children!.map((c) => (c === p ? { tag: 'span', attrs: { class: 'wrap' }, children: [p] } : c)); }),
  variant('d04', 'drift', 'the buttons are reordered', (t) => { const a = actions(t); a.children = [...a.children!].reverse(); }),
  variant('d05', 'drift', 'the label gains a word (Pay to Pay now)', (t) => { pay(t).text = 'Pay now'; pay(t).attrs!.id = 'pay-cta'; }),
  variant('d06', 'drift', 'the id is removed and the name stays', (t) => { delete pay(t).attrs!.id; pay(t).attrs!.name = 'pay'; }),
  variant('d07', 'drift', 'the button becomes a link with role=button', (t) => { const p = pay(t); p.tag = 'a'; p.attrs = { ...p.attrs, role: 'button', id: 'pay-link' }; delete p.attrs!.type; }),
  variant('d08', 'drift', 'a test id is added and the id changes', (t) => { pay(t).attrs!['data-testid'] = 'pay-button'; pay(t).attrs!.id = 'x1'; }),
  variant('d09', 'drift', 'the actions move to a new section', (t) => { const a = actions(t); const form = find(t, (n) => n.attrs?.id === 'order-form')!; form.children = form.children!.filter((c) => c !== a); form.children.push({ tag: 'section', attrs: { class: 'footer' }, children: [a] }); pay(t).attrs!.id = 'pay-2'; }),
  variant('d10', 'drift', 'a generated class hash changes on every build', (t) => { pay(t).attrs!.class = 'btn primary css-1x9k2'; pay(t).attrs!.id = 'btn-7f3a'; }),
  variant('d11', 'drift', 'the label is made upper case', (t) => { pay(t).text = 'PAY'; pay(t).attrs!.id = 'pay_upper'; }),
  variant('d12', 'drift', 'the Save button is removed and the id changes', (t) => { const a = actions(t); a.children = a.children!.filter((c) => c.attrs?.id !== 'save'); pay(t).attrs!.id = 'pay-short'; }),
  variant('d13', 'drift', 'the label is reworded (Pay to Complete purchase)', (t) => { pay(t).text = 'Complete purchase'; pay(t).attrs!.id = 'complete'; }),
  variant('f01', 'defect', 'the Pay button is gone', (t) => { const a = actions(t); a.children = a.children!.filter((c) => c !== pay(t)); }),
  variant('f02', 'defect', 'Pay is replaced by a Delete order button with the same classes', (t) => { const p = pay(t); p.text = 'Delete order'; delete p.attrs!['data-truth']; p.attrs!.id = 'delete-order'; }),
  variant('f03', 'defect', 'the Pay button is hidden', (t) => { pay(t).attrs!.hidden = ''; pay(t).attrs!.id = 'pay-h'; }),
  variant('f04', 'defect', 'the Pay button is disabled', (t) => { pay(t).attrs!.disabled = ''; pay(t).attrs!.id = 'pay-d'; }),
  variant('f05', 'defect', 'two Pay buttons are on the page', (t) => { const a = actions(t); const p = pay(t); const copy = clone(p); delete copy.attrs!['data-truth']; copy.attrs!.id = 'pay-copy'; p.attrs!.id = 'pay-a'; a.children!.push(copy); }),
  variant('f06', 'defect', 'Pay is replaced by Subscribe in the same place', (t) => { const p = pay(t); p.text = 'Subscribe'; delete p.attrs!['data-truth']; p.attrs!.id = 'sub2'; }),
  variant('f07', 'defect', 'the button is renamed Refund (wrong action, similar look)', (t) => { const p = pay(t); p.text = 'Refund'; delete p.attrs!['data-truth']; p.attrs!.id = 'refund'; }),
  variant('f08', 'defect', 'the button still says Pay but now sends a refund (no locator can see this)', (t) => { pay(t).attrs!.id = 'pay-r'; pay(t).attrs!['data-action'] = 'refund'; }),
];
