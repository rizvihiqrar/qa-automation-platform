// A spec is Markdown with one numbered requirement per line: "R12. A customer must ...".
export type Requirement = { id: string; text: string };

export class InputError extends Error {}

export function parseSpec(markdown: string): Requirement[] {
  const out: Requirement[] = [];
  const seen = new Set<string>();
  for (const [i, raw] of markdown.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const m = /^(R\d+)\.\s+(\S.*)$/.exec(line);
    if (!m) throw new InputError(`Line ${i + 1} is not a requirement (expected "R1. text"): ${line.slice(0, 60)}`);
    const id = m[1]!;
    if (seen.has(id)) throw new InputError(`Requirement ${id} appears twice (line ${i + 1})`);
    seen.add(id);
    out.push({ id, text: m[2]!.trim() });
  }
  if (out.length === 0) throw new InputError('The spec has no requirements');
  return out;
}
