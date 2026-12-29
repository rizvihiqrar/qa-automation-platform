export class InputError extends Error {}

export type Category = { name: string; signs: string[]; next: string };
export type Skill = { name: string; description: string; body: string; categories: Category[]; rules: string[]; format: string[] };

// A skill file is Markdown with a small header (name, description) and sections.
export function parseSkill(text: string): Skill {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(text);
  if (!m) throw new InputError('The skill file must start with a --- header holding name and description');
  const head: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([a-z-]+):\s*(.*)$/.exec(line);
    if (kv) head[kv[1]!] = kv[2]!.trim();
  }
  const body = m[2]!;
  const section = (title: string): string[] => {
    const lines = body.split(/\r?\n/);
    const i = lines.findIndex((l) => l.trim() === `## ${title}`);
    if (i < 0) return [];
    const out: string[] = [];
    for (const l of lines.slice(i + 1)) {
      if (l.startsWith('## ')) break;
      if (l.trim() !== '') out.push(l.trim());
    }
    return out;
  };
  const categories = section('Categories')
    .filter((l) => l.startsWith('|') && !/^\|[-| ]+\|$/.test(l) && !/^\|\s*Category\s*\|/i.test(l))
    .map((l) => {
      const c = l.split('|').slice(1, -1).map((x) => x.trim());
      return { name: c[0] ?? '', signs: (c[1] ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean), next: c[2] ?? '' };
    });
  return { name: head.name ?? '', description: head.description ?? '', body, categories, rules: section('Rules').filter((l) => l.startsWith('- ')).map((l) => l.slice(2)), format: section('Output format') };
}

export type Finding = { rule: string; message: string };

const VAGUE = ['helps with', 'various', 'etc', 'and more', 'things', 'stuff'];

// What a skill file needs to be found and followed: a specific name, a description that says when to use it
// and when not to, the sections an agent follows, and no vague words.
export function lintSkill(s: Skill): Finding[] {
  const f: Finding[] = [];
  const add = (rule: string, message: string): void => void f.push({ rule, message });
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s.name)) add('name', 'The name must be lower-case words joined by dashes');
  if (s.name.length > 64) add('name', 'The name is longer than 64 characters');
  if (s.description === '') add('description', 'There is no description');
  else {
    if (s.description.length > 400) add('description', 'The description is longer than 400 characters');
    if (!/\buse when\b/i.test(s.description)) add('when-to-use', 'The description does not say "Use when" a request should trigger the skill');
    if (!/\bnot for\b/i.test(s.description)) add('when-not', 'The description does not say what it is "Not for", so it may fire on the wrong requests');
    for (const w of VAGUE) if (new RegExp(`\\b${w}\\b`, 'i').test(s.description)) add('vague', `The description uses a vague phrase: "${w}"`);
  }
  for (const title of ['Steps', 'Output format', 'Rules']) if (!new RegExp(`^## ${title}$`, 'm').test(s.body)) add('section', `The skill has no "${title}" section`);
  if (s.categories.length === 0) add('categories', 'The Categories table has no rows');
  for (const c of s.categories) {
    if (c.signs.length === 0) add('categories', `Category "${c.name}" has no signs`);
    if (c.next === '') add('categories', `Category "${c.name}" has no next step`);
  }
  const dup = s.categories.map((c) => c.name).filter((n, i, a) => a.indexOf(n) !== i);
  for (const d of new Set(dup)) add('categories', `Category "${d}" appears twice`);
  if (s.body.split('\n').length > 80) add('length', 'The body is over 80 lines; split it or move detail to a reference file');
  if (/\b(always|never)\b[^.\n]*\b(always|never)\b/i.test(s.description)) add('absolutes', 'Absolute words in the description make the skill brittle');
  return f;
}
