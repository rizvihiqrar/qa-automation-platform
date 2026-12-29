import { attr, classesOf, flatten, usable } from './dom.ts';
import type { El, Node } from './dom.ts';

// What a recorded test knows about the element: the way it was found, and what it looked like then.
export type Recorded = { id: string; tag: string; classes: string[]; text: string; type: string; name: string; parentTag: string };
export type Strategy = 'strict' | 'naive' | 'guarded';
export type Found = { node: Node | null; how: 'id' | 'healed' | 'not found'; score?: number; suggestion?: Node };

export const RECORDED: Recorded = { id: 'pay', tag: 'button', classes: ['btn', 'primary'], text: 'Pay', type: 'submit', name: '', parentTag: 'div' };

const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ');

// A similarity score: how much does this element look like the one that was recorded?
export function score(e: El, r: Recorded): number {
  const n = e.node;
  let s = 0;
  if (n.tag === r.tag) s += 1;
  const a = classesOf(n);
  const union = new Set([...a, ...r.classes]).size;
  if (union > 0) s += (2 * a.filter((c) => r.classes.includes(c)).length) / union;
  const text = norm(n.text ?? '');
  if (text === norm(r.text)) s += 4;
  else if (text !== '' && (text.includes(norm(r.text)) || norm(r.text).includes(text))) s += 2;
  if (r.type && attr(n, 'type') === r.type) s += 1;
  if (r.name && attr(n, 'name') === r.name) s += 4;
  if (e.parent && e.parent.tag === r.parentTag) s += 0.5;
  return s;
}

// Guarded healing refuses unless the match is strong, the label agrees, the element can be used
// and there is exactly one clear winner. A refused heal still names its best guess for a person.
export const GUARD = { minScore: 5, minMargin: 1.5 };

export function locate(root: Node, strategy: Strategy, r: Recorded = RECORDED): Found {
  const els = flatten(root);
  const byId = els.filter((e) => attr(e.node, 'id') === r.id);
  if (byId.length >= 1) return { node: byId[0]!.node, how: 'id' };
  if (strategy === 'strict') return { node: null, how: 'not found' };
  const ranked = els
    .filter((e) => e.node.tag !== 'body')
    .map((e) => ({ e, s: score(e, r) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.e.index - b.e.index);
  const top = ranked[0];
  if (!top) return { node: null, how: 'not found' };
  if (strategy === 'naive') return { node: top.e.node, how: 'healed', score: top.s };
  const second = ranked[1];
  const label = norm(top.e.node.text ?? '');
  const labelAgrees = label !== '' && (label.includes(norm(r.text)) || norm(r.text).includes(label));
  const clear = !second || top.s - second.s >= GUARD.minMargin;
  const ok = top.s >= GUARD.minScore && labelAgrees && usable(top.e.node) && clear;
  return ok ? { node: top.e.node, how: 'healed', score: top.s } : { node: null, how: 'not found', score: top.s, suggestion: top.e.node };
}
