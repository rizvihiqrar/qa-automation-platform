// Eight checks on the project drawings and their READMEs. Folders in, findings out: no Azure account and no network.
import fs from 'node:fs';
import path from 'node:path';
import { parseDiagram } from './diagrams.ts';

export interface Finding {
  id: string;
  title: string;
  pass: boolean;
  detail: string;
}

export const RULES: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'AD-1', title: 'There are exactly six project folders, numbered 01 to 06, each with a README and a diagram' },
  { id: 'AD-2', title: 'Each README has a status and the five sections, in order' },
  { id: 'AD-3', title: 'Each diagram reads cleanly: every arrow joins declared boxes and no box floats alone' },
  { id: 'AD-4', title: 'The drawing in the README is the drawing in diagram.mmd' },
  { id: 'AD-5', title: 'Every drawn-only box is listed under "not deployed", and nothing else is' },
  { id: 'AD-6', title: 'A built project names where it lives and a test count; a planned one claims no tests' },
  { id: 'AD-7', title: 'Every relative link in a README points at a file that exists' },
  { id: 'AD-8', title: 'Only mock names: no tenant or subscription ids, no real addresses' },
];

export const SECTIONS = ['Where it lives', 'What it shows', 'The drawing', 'What was tested', 'What was not deployed on purpose'];
export const STATUS_BUILT = 'Built';
export const STATUS_PLANNED = 'Planned, not built';
export const PROJECT_COUNT = 6;

export interface Project {
  dir: string;
  readme: string | null;
  diagram: string | null;
}

export function loadProjects(projectsDir: string): Project[] {
  if (!fs.existsSync(projectsDir)) throw new Error(`cannot read ${projectsDir}`);
  const read = (f: string): string | null => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n') : null);
  return fs
    .readdirSync(projectsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()
    .map((dir) => ({ dir, readme: read(path.join(projectsDir, dir, 'README.md')), diagram: read(path.join(projectsDir, dir, 'diagram.mmd')) }));
}

// The text under "## heading" up to the next "## " heading, or null when the heading is missing.
export function section(readme: string, heading: string): string | null {
  const lines = readme.split('\n');
  const start = lines.findIndex((l) => l === `## ${heading}`);
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i += 1) {
    if (lines[i]!.startsWith('## ')) {
      end = i;
      break;
    }
  }
  return lines.slice(start + 1, end).join('\n').trim();
}

export const statusOf = (readme: string): string | null => /^\*\*Status:\*\* (.+)$/m.exec(readme)?.[1]?.trim() ?? null;
const LINK = /\]\([^)]+\)|\]\[[^\]]+\]/; // [text](target) or [text][name]
const mermaidOf = (readme: string): string | null => /```mermaid\n([\s\S]*?)\n```/.exec(readme)?.[1] ?? null;

function fail(list: string[], ok: string): { pass: boolean; detail: string } {
  return list.length === 0 ? { pass: true, detail: ok } : { pass: false, detail: list.join('; ') };
}

export function checkProjects(projects: Project[], projectsDir: string): Finding[] {
  const r: Record<string, { pass: boolean; detail: string }> = {};
  const withReadme = projects.filter((p) => p.readme !== null);

  const a1: string[] = [];
  if (projects.length !== PROJECT_COUNT) a1.push(`${projects.length} folders, expected ${PROJECT_COUNT}`);
  projects.forEach((p, i) => {
    const want = String(i + 1).padStart(2, '0');
    if (!new RegExp(`^${want}-[a-z0-9-]+$`).test(p.dir)) a1.push(`${p.dir} should be named ${want}-something`);
    if (p.readme === null) a1.push(`${p.dir} has no README.md`);
    if (p.diagram === null) a1.push(`${p.dir} has no diagram.mmd`);
  });
  r['AD-1'] = fail(a1, `${projects.length} projects, each with a README and a diagram`);

  const a2: string[] = [];
  for (const p of withReadme) {
    const status = statusOf(p.readme!);
    if (status !== STATUS_BUILT && status !== STATUS_PLANNED) a2.push(`${p.dir}: status must be "${STATUS_BUILT}" or "${STATUS_PLANNED}", not ${status === null ? 'missing' : `"${status}"`}`);
    const headings = p.readme!.split('\n').filter((l) => l.startsWith('## ')).map((l) => l.slice(3));
    if (headings.join('|') !== SECTIONS.join('|')) a2.push(`${p.dir}: sections are [${headings.join(', ')}], expected [${SECTIONS.join(', ')}]`);
    else for (const h of SECTIONS) if ((section(p.readme!, h) ?? '') === '') a2.push(`${p.dir}: the section "${h}" is empty`);
  }
  r['AD-2'] = fail(a2, `${withReadme.length} READMEs with a status and five sections`);

  const a3: string[] = [];
  for (const p of projects.filter((x) => x.diagram !== null)) for (const prob of parseDiagram(p.diagram!).problems) a3.push(`${p.dir}: ${prob}`);
  r['AD-3'] = fail(a3, 'every diagram reads cleanly');

  const a4: string[] = [];
  for (const p of projects.filter((x) => x.readme !== null && x.diagram !== null)) {
    const embedded = mermaidOf(p.readme!);
    if (embedded === null) a4.push(`${p.dir}: the README has no mermaid block`);
    else if (embedded.trim() !== p.diagram!.trim()) a4.push(`${p.dir}: the README drawing differs from diagram.mmd`);
  }
  r['AD-4'] = fail(a4, 'each README shows the same drawing as its diagram file');

  const a5: string[] = [];
  for (const p of projects.filter((x) => x.readme !== null && x.diagram !== null)) {
    const raw = (section(p.readme!, 'What was not deployed on purpose') ?? '').split('\n').filter((l) => l.startsWith('- ')).map((l) => l.slice(2).toLowerCase());
    // The label is the text before the first " (" or colon, compared whole, so a longer name never counts as a match.
    const bullets = raw.map((b) => b.split(/ \(|:/)[0]!.trim());
    const d = parseDiagram(p.diagram!);
    for (const n of d.nodes.filter((x) => !x.isSubgraph)) {
      const listed = bullets.includes(n.label.toLowerCase());
      if (n.cls === 'drawn' && !listed) a5.push(`${p.dir}: "${n.label}" is drawn only but not listed under "not deployed"`);
      if (n.cls !== 'drawn' && listed) a5.push(`${p.dir}: "${n.label}" starts a "not deployed" bullet but is not marked drawn`);
    }
    const labels = d.nodes.filter((x) => !x.isSubgraph && x.cls === 'drawn').map((x) => x.label.toLowerCase());
    raw.forEach((b, i) => { if (b.includes('(drawn only') && !labels.includes(bullets[i]!)) a5.push(`${p.dir}: the bullet "${b}" says drawn only but no drawn box has that label`); });
  }
  r['AD-5'] = fail(a5, 'the drawn-only boxes and the not-deployed lists agree');

  const a6: string[] = [];
  for (const p of withReadme) {
    const status = statusOf(p.readme!);
    const lives = section(p.readme!, 'Where it lives') ?? '';
    const tested = section(p.readme!, 'What was tested') ?? '';
    if (status === STATUS_BUILT) {
      if (!LINK.test(lives)) a6.push(`${p.dir}: built, but "Where it lives" has no link`);
      if (!/\b\d+ (tests|rules)\b/.test(tested)) a6.push(`${p.dir}: built, but "What was tested" has no count of rules or tests`);
      if (/^\s*[-*]\s*Nothing yet/m.test(tested)) a6.push(`${p.dir}: built, but "What was tested" says nothing yet`);
    } else if (status === STATUS_PLANNED) {
      if (!/^\s*-\s*Nothing yet/.test(tested)) a6.push(`${p.dir}: planned, but "What was tested" does not start with "Nothing yet"`);
      if (!/^Not built yet/.test(lives)) a6.push(`${p.dir}: planned, but "Where it lives" does not say it is not built yet`);
      if (LINK.test(lives)) a6.push(`${p.dir}: planned, but "Where it lives" links to something`);
      if (/\b\d+ tests\b/.test(tested.split('\n').filter((l) => !/^\s*-\s*When it is built/.test(l)).join('\n'))) a6.push(`${p.dir}: planned, but "What was tested" quotes a test count`);
    }
  }
  r['AD-6'] = fail(a6, 'each status matches what the README claims');

  const a7: string[] = [];
  for (const p of withReadme) {
    // Inline links [text](target) and reference definitions [name]: target.
    const prose = p.readme!.replace(/```[\s\S]*?```/g, '');
    const targets = [...prose.matchAll(/\]\(([^)]+)\)/g), ...prose.matchAll(/^\[[^\]]+\]:\s+(\S+)/gm)];
    for (const m of targets) {
      const target = m[1]!.split('#')[0]!;
      if (target === '' || /^[a-z]+:/i.test(target)) continue;
      const msg = `${p.dir}: ${m[1]} does not exist`;
      if (!fs.existsSync(path.resolve(projectsDir, p.dir, target)) && !a7.includes(msg)) a7.push(msg);
    }
  }
  r['AD-7'] = fail(a7, 'every relative link resolves');

  const a8: string[] = [];
  for (const p of projects) {
    const text = `${p.readme ?? ''}\n${p.diagram ?? ''}`;
    if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(text)) a8.push(`${p.dir}: holds an id that looks like a real tenant or subscription`);
    for (const e of text.match(/[\w.-]+@[\w.-]+\.\w+/g) ?? []) if (!/\.example$/.test(e)) a8.push(`${p.dir}: the address ${e} is not on the reserved example domain`);
    if (/\b(?:\d{1,3}\.){3}\d{1,3}\b/.test(text.replace(/\b0\.0\.0\.0\/0\b/g, ''))) a8.push(`${p.dir}: holds an IP address`);
  }
  r['AD-8'] = fail(a8, 'only mock names');

  return RULES.map((x) => ({ ...x, ...r[x.id]! }));
}

export function format(findings: Finding[]): string {
  const lines = findings.map((f) => `${f.pass ? 'PASS' : 'FAIL'} ${f.id} ${f.title}${f.pass ? '' : `: ${f.detail}`}`);
  const failed = findings.filter((f) => !f.pass).length;
  lines.push('', `${findings.length - failed} of ${findings.length} rules passed${failed === 0 ? '' : `, ${failed} failed`}`);
  return lines.join('\n');
}
