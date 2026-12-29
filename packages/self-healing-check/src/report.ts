import type { Cell, Summary } from './measure.ts';
import type { Strategy } from './locate.ts';
import type { Variant } from './pages.ts';

const pct = (a: number, b: number): string => `${a} of ${b}`;

export function renderMarkdown(cells: Cell[], summary: Summary[], variants: Variant[], strategies: Strategy[]): string {
  const lines = ['# Do Self-Healing Locators Actually Heal?', '', '| Strategy | Harmless changes healed | Wrong element | Missed | Defects refused | Defects healed over |', '|---|---:|---:|---:|---:|---:|'];
  for (const s of summary) lines.push(`| ${s.strategy} | ${pct(s.healed, s.drift)} | ${s.wrong} | ${s.missed} | ${pct(s.caught, s.defects)} | ${s.falseHeals} |`);
  lines.push('', `| Variant | What changed | ${strategies.join(' | ')} |`, `|---|---|${strategies.map(() => '---').join('|')}|`);
  for (const v of variants) lines.push(`| ${v.id} | ${v.what} | ${strategies.map((s) => cells.find((c) => c.variant === v.id && c.strategy === s)!.outcome).join(' | ')} |`);
  return lines.join('\n') + '\n';
}
