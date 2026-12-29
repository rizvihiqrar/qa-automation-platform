// Nine checks on a Dockerfile and its .dockerignore. Pure text in, findings out: no Docker needed.

export interface Instruction {
  name: string;
  args: string;
  line: number;
  stage: number;
}

export interface Finding {
  id: string;
  title: string;
  pass: boolean;
  detail: string;
}

export const RULES: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'DK-1', title: 'Every base image has a pinned tag, not latest' },
  { id: 'DK-2', title: 'The final image runs as a user that is not root' },
  { id: 'DK-3', title: 'The final image has a health check' },
  { id: 'DK-4', title: 'No secret is baked in with ENV or ARG' },
  { id: 'DK-5', title: '.dockerignore keeps .git, node_modules and .env out' },
  { id: 'DK-6', title: 'COPY is used, not ADD' },
  { id: 'DK-7', title: 'Nothing downloads a script and pipes it into a shell' },
  { id: 'DK-8', title: 'The start command is in exec form' },
  { id: 'DK-9', title: 'The final image declares the port it listens on' },
];

// Joins lines ending in a backslash, drops comments and blank lines, and numbers the build stages.
export function parseDockerfile(text: string): Instruction[] {
  const physical = text.replace(/\r\n?/g, '\n').split('\n');
  const out: Instruction[] = [];
  let stage = -1;
  let buffer = '';
  let start = 0;
  physical.forEach((raw, i) => {
    const trimmed = raw.trim();
    if (buffer === '' && (trimmed === '' || trimmed.startsWith('#'))) return;
    if (buffer !== '' && (trimmed.startsWith('#') || trimmed === '')) return; // a comment or blank line inside a continued instruction
    if (buffer === '') start = i + 1;
    const continued = /\\\s*$/.test(raw);
    buffer += (buffer === '' ? '' : ' ') + trimmed.replace(/\\\s*$/, '').trim();
    if (continued && i < physical.length - 1) return;
    const m = /^(\S+)\s*(.*)$/.exec(buffer.trim());
    buffer = '';
    if (!m) return;
    const name = m[1]!.toUpperCase();
    if (name === 'FROM') stage += 1;
    out.push({ name, args: m[2]!.trim(), line: start, stage });
  });
  return out;
}

interface FromInfo {
  image: string;
  alias: string | null;
  line: number;
}

function parseFrom(args: string, line: number): FromInfo {
  const words = args.split(/\s+/).filter((w) => !w.startsWith('--'));
  const asAt = words.findIndex((w) => w.toUpperCase() === 'AS');
  return { image: words[0] ?? '', alias: asAt >= 0 ? (words[asAt + 1] ?? '').toLowerCase() : null, line };
}

// "node:24-alpine" ok, "node" and "node:latest" not. A digest always counts as pinned.
function problemWithImage(image: string, earlierAliases: Set<string>): string | null {
  if (image === '' ) return 'FROM has no image';
  if (image.toLowerCase() === 'scratch') return null;
  if (earlierAliases.has(image.toLowerCase())) return null;
  if (image.includes('@sha256:')) return null;
  if (image.startsWith('$') || image.includes('${')) return `${image} is set by a build argument, so the tag cannot be checked`;
  const lastSlash = image.lastIndexOf('/');
  const colon = image.indexOf(':', lastSlash + 1);
  if (colon < 0) return `${image} has no tag`;
  const tag = image.slice(colon + 1);
  if (tag === '' || tag.toLowerCase() === 'latest') return `${image} uses the latest tag`;
  return null;
}

const SECRET_NAME = /(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY)/i;

// ENV and ARG both accept "KEY=value KEY2=value" and the old "ENV KEY value" form.
function assignments(instr: Instruction): Array<{ key: string; value: string }> {
  const out: Array<{ key: string; value: string }> = [];
  const args = instr.args;
  if (!/^[^\s=]+=/.test(args) && instr.name === 'ENV') {
    const m = /^(\S+)\s+(.*)$/.exec(args);
    if (m) out.push({ key: m[1]!, value: m[2]!.trim() });
    return out;
  }
  const re = /([^\s=]+)=("([^"]*)"|'([^']*)'|\S*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(args)) !== null) out.push({ key: m[1]!, value: (m[3] ?? m[4] ?? m[2] ?? '').trim() });
  if (out.length === 0 && instr.name === 'ARG') out.push({ key: args.split(/\s+/)[0] ?? '', value: '' });
  return out;
}

function normaliseIgnoreLine(line: string): string {
  return line.trim().replace(/^!?/, '').replace(/^\*\*\//, '').replace(/^\//, '').replace(/\/+$/, '');
}

export function ignoreCovers(ignoreText: string, wanted: string): boolean {
  let covered = false;
  for (const raw of ignoreText.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const negated = line.startsWith('!');
    const entry = normaliseIgnoreLine(line);
    const hit = entry === wanted || (wanted === '.env' && entry === '.env*') || (wanted === '.env' && entry === '*.env');
    if (hit) covered = !negated;
  }
  return covered;
}

export const IGNORE_WANTED = ['.git', 'node_modules', '.env'] as const;

export function checkDockerfile(dockerfile: string, dockerignore: string | null): Finding[] {
  const all = parseDockerfile(dockerfile);
  const froms = all.filter((i) => i.name === 'FROM');
  const lastStage = froms.length === 0 ? 0 : all.filter((i) => i.name === 'FROM').length - 1;
  const final = all.filter((i) => i.stage === lastStage && i.name !== 'FROM');
  const findings: Finding[] = [];
  const add = (id: string, pass: boolean, detail: string): void => {
    const rule = RULES.find((r) => r.id === id)!;
    findings.push({ id, title: rule.title, pass, detail });
  };

  // DK-1
  const aliases = new Set<string>();
  const imageProblems: string[] = [];
  if (froms.length === 0) imageProblems.push('there is no FROM line');
  for (const f of froms) {
    const info = parseFrom(f.args, f.line);
    const problem = problemWithImage(info.image, aliases);
    if (problem) imageProblems.push(`line ${f.line}: ${problem}`);
    if (info.alias) aliases.add(info.alias);
  }
  add('DK-1', imageProblems.length === 0, imageProblems.length === 0 ? `${froms.length} base image${froms.length === 1 ? '' : 's'} pinned` : imageProblems.join('; '));

  // DK-2
  const users = final.filter((i) => i.name === 'USER');
  const lastUser = users[users.length - 1];
  if (!lastUser) add('DK-2', false, 'no USER line, so the container runs as root');
  else {
    const who = (lastUser.args.split(/\s+/)[0] ?? '').split(':')[0]!.toLowerCase();
    const root = who === 'root' || who === '0' || who === '';
    add('DK-2', !root, root ? `line ${lastUser.line}: the last USER is ${who === '' ? 'empty' : who}` : `runs as ${who}`);
  }

  // DK-3
  const health = final.filter((i) => i.name === 'HEALTHCHECK');
  const lastHealth = health[health.length - 1];
  if (!lastHealth) add('DK-3', false, 'no HEALTHCHECK line');
  else if (/^NONE\b/i.test(lastHealth.args)) add('DK-3', false, `line ${lastHealth.line}: HEALTHCHECK NONE switches the check off`);
  else add('DK-3', /\bCMD\b/i.test(lastHealth.args), /\bCMD\b/i.test(lastHealth.args) ? `line ${lastHealth.line}` : `line ${lastHealth.line}: HEALTHCHECK has no CMD`);

  // DK-4
  const secrets: string[] = [];
  for (const i of all.filter((x) => x.name === 'ENV' || x.name === 'ARG')) {
    for (const { key, value } of assignments(i)) if (SECRET_NAME.test(key) && value !== '') secrets.push(`line ${i.line}: ${key}`);
  }
  add('DK-4', secrets.length === 0, secrets.length === 0 ? 'no secret-looking name has a value' : secrets.join('; '));

  // DK-5
  if (dockerignore === null) add('DK-5', false, 'there is no .dockerignore');
  else {
    const missing = IGNORE_WANTED.filter((w) => !ignoreCovers(dockerignore, w));
    add('DK-5', missing.length === 0, missing.length === 0 ? 'all three are ignored' : `not ignored: ${missing.join(', ')}`);
  }

  // DK-6
  const adds = all.filter((i) => i.name === 'ADD');
  add('DK-6', adds.length === 0, adds.length === 0 ? 'only COPY is used' : `ADD on line ${adds.map((a) => a.line).join(', ')}`);

  // DK-7
  const pipes = all.filter((i) => i.name === 'RUN' && (/\b(curl|wget)\b[^|;&]*\|\s*(sudo\s+)?(ba|z|da)?sh\b/i.test(i.args) || /\b(ba|z|da)?sh\b\s+(-c\s+)?["']?\$\(\s*(curl|wget)\b/i.test(i.args) || /\b(ba|z|da)?sh\b\s+<\(\s*(curl|wget)\b/i.test(i.args)));
  add('DK-7', pipes.length === 0, pipes.length === 0 ? 'no download is piped into a shell' : `line ${pipes.map((p) => p.line).join(', ')}`);

  // DK-8
  const starts = final.filter((i) => i.name === 'CMD' || i.name === 'ENTRYPOINT');
  if (starts.length === 0) add('DK-8', false, 'no CMD or ENTRYPOINT');
  else {
    const shellForm = starts.filter((s) => !s.args.startsWith('['));
    add('DK-8', shellForm.length === 0, shellForm.length === 0 ? 'exec form' : `line ${shellForm.map((s) => s.line).join(', ')} is in shell form, so SIGTERM never reaches the app`);
  }

  // DK-9
  const expose = final.filter((i) => i.name === 'EXPOSE');
  const ports = expose.flatMap((e) => e.args.split(/\s+/)).filter((p) => /^[0-9]{1,5}(\/(tcp|udp))?$/i.test(p));
  add('DK-9', ports.length > 0, ports.length > 0 ? `port ${ports.join(', ')}` : 'no EXPOSE with a port number');

  return findings;
}

export function format(findings: Finding[]): string {
  const lines = findings.map((f) => `${f.pass ? 'PASS' : 'FAIL'} ${f.id}  ${f.title}: ${f.detail}`);
  const failed = findings.filter((f) => !f.pass).length;
  lines.push(`${findings.length - failed} of ${findings.length} passed`);
  return lines.join('\n');
}
