import { attr } from './dom.ts';
import { locate } from './locate.ts';
import type { Found, Strategy } from './locate.ts';
import { VARIANTS } from './pages.ts';
import type { Variant } from './pages.ts';

export const STRATEGIES: Strategy[] = ['strict', 'naive', 'guarded'];
// healed: found the Pay button again. missed: found nothing. wrong: found another element.
// caught: a defect was refused (good). false heal: a defect was healed over (bad).
export type Outcome = 'healed' | 'missed' | 'wrong' | 'caught' | 'false heal';
export type Cell = { variant: string; strategy: Strategy; outcome: Outcome; how: Found['how'] };

export function outcomeOf(v: Variant, f: Found): Outcome {
  if (v.kind === 'drift') {
    if (!f.node) return 'missed';
    return attr(f.node, 'data-truth') === 'pay' ? 'healed' : 'wrong';
  }
  return f.node ? 'false heal' : 'caught';
}

export function measure(variants: Variant[] = VARIANTS): Cell[] {
  const cells: Cell[] = [];
  for (const v of variants) {
    const page = v.build();
    for (const s of STRATEGIES) {
      const f = locate(page, s);
      cells.push({ variant: v.id, strategy: s, outcome: outcomeOf(v, f), how: f.how });
    }
  }
  return cells;
}

export type Summary = { strategy: Strategy; drift: number; healed: number; wrong: number; missed: number; defects: number; caught: number; falseHeals: number };

export function summarize(cells: Cell[], variants: Variant[] = VARIANTS): Summary[] {
  return STRATEGIES.map((strategy) => {
    const mine = cells.filter((c) => c.strategy === strategy);
    const n = (o: Outcome) => mine.filter((c) => c.outcome === o).length;
    return {
      strategy,
      drift: variants.filter((v) => v.kind === 'drift').length,
      healed: n('healed'),
      wrong: n('wrong'),
      missed: n('missed'),
      defects: variants.filter((v) => v.kind === 'defect').length,
      caught: n('caught'),
      falseHeals: n('false heal'),
    };
  });
}
