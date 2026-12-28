import fs from 'node:fs';
import { readJson } from './config.ts';
import { InputError, type Config, type Observation } from './types.ts';

const METRIC = /^[A-Za-z][A-Za-z0-9_]*$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function count(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && Number.isInteger(n) && n >= 0 ? n : null;
}

function amount(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null;
}

/** Checks one row. The stage may be a name ("25%") or a number (25). */
export function parseObservation(raw: unknown, where: string, problems: string[]): Observation | null {
  if (!isObject(raw)) {
    problems.push(`${where}: must be an object.`);
    return null;
  }
  const before = problems.length;
  const stageRaw = raw.stage;
  let stage = '';
  if (typeof stageRaw === 'number' && Number.isFinite(stageRaw)) stage = String(stageRaw);
  else if (typeof stageRaw === 'string' && stageRaw.trim() !== '') stage = stageRaw.trim();
  else problems.push(`${where}.stage: must be a stage name such as "25%" or a number.`);
  const requests = count(raw.requests);
  if (requests === null) problems.push(`${where}.requests: must be a whole number, 0 or more.`);
  const errors = count(raw.errors);
  if (errors === null) problems.push(`${where}.errors: must be a whole number, 0 or more.`);
  const slow = count(raw.slow);
  if (slow === null) problems.push(`${where}.slow: must be a whole number, 0 or more.`);
  if (requests !== null && errors !== null && errors > requests) problems.push(`${where}.errors: ${errors} is more than the ${requests} requests.`);
  if (requests !== null && slow !== null && slow > requests) problems.push(`${where}.slow: ${slow} is more than the ${requests} requests.`);
  let p95Ms: number | null = null;
  if (raw.p95Ms !== undefined && raw.p95Ms !== null && raw.p95Ms !== '') {
    p95Ms = amount(raw.p95Ms);
    if (p95Ms === null) problems.push(`${where}.p95Ms: must be a number of milliseconds, 0 or more.`);
  }
  const extras: Record<string, number> = {};
  if (raw.extras !== undefined) {
    if (!isObject(raw.extras)) problems.push(`${where}.extras: must be an object of metric names to numbers.`);
    else {
      for (const [k, v] of Object.entries(raw.extras)) {
        const n = amount(v);
        if (!METRIC.test(k)) problems.push(`${where}.extras: "${k}" is not a metric name.`);
        else if (n === null) problems.push(`${where}.extras.${k}: must be a number, 0 or more.`);
        else extras[k] = n;
      }
    }
  }
  if (problems.length > before) return null;
  return { stage, requests: requests as number, errors: errors as number, slow: slow as number, p95Ms, extras };
}

export function parseObservations(raw: unknown): Observation[] {
  const list = Array.isArray(raw) ? raw : isObject(raw) && Array.isArray(raw.observations) ? raw.observations : null;
  if (list === null) throw new InputError(['Observations must be a list, or an object with an "observations" list.']);
  const problems: string[] = [];
  const out: Observation[] = [];
  list.forEach((r: unknown, i: number) => {
    const o = parseObservation(r, `observations[${i}]`, problems);
    if (o) out.push(o);
  });
  if (problems.length > 0) throw new InputError(problems);
  return out;
}

/** CSV with a header row: stage,requests,errors,slow, then optional p95Ms and any other numeric columns (they become extras). No quoting. */
export function parseCsv(text: string): Observation[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) throw new InputError(['The observations CSV is empty. It needs a header row and one row per stage.']);
  const header = (lines[0] as string).split(',').map((h) => h.trim());
  const problems: string[] = [];
  for (const need of ['stage', 'requests', 'errors', 'slow']) if (!header.includes(need)) problems.push(`The CSV header has no "${need}" column.`);
  if (new Set(header).size !== header.length) problems.push('The CSV header repeats a column name.');
  if (problems.length > 0) throw new InputError(problems);
  const out: Observation[] = [];
  lines.slice(1).forEach((line, i) => {
    const cells = line.split(',').map((c) => c.trim());
    const where = `CSV row ${i + 2}`;
    if (cells.length !== header.length) return void problems.push(`${where}: ${cells.length} cells, the header has ${header.length}.`);
    const raw: Record<string, unknown> = {};
    const extras: Record<string, unknown> = {};
    header.forEach((h, c) => {
      const cell = cells[c] as string;
      if (['stage', 'requests', 'errors', 'slow', 'p95Ms'].includes(h)) raw[h] = cell;
      else if (cell !== '') extras[h] = cell;
    });
    raw.extras = extras;
    const o = parseObservation(raw, where, problems);
    if (o) out.push(o);
  });
  if (out.length === 0 && problems.length === 0) problems.push('The observations CSV has a header but no rows.');
  if (problems.length > 0) throw new InputError(problems);
  return out;
}

export function loadObservations(file: string): Observation[] {
  if (/\.csv$/i.test(file)) {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      throw new InputError([`Cannot read the observations file ${file}.`]);
    }
    return parseCsv(text);
  }
  return parseObservations(readJson(file, 'observations'));
}

/** The stage an observation names: a stage name first, then, for a number, the stage with that percent. */
export function resolveStage(config: Config, name: string): string | null {
  const byName = config.stages.find((s) => s.name === name);
  if (byName) return byName.name;
  if (/^\d+(\.\d+)?$/.test(name)) return config.stages.find((s) => s.percent === Number(name))?.name ?? null;
  return null;
}

/** Every observation must name a stage of the config (by name, or by percent for a number), and each stage may appear once. Returns the observations with the stage names filled in. */
export function checkAgainstConfig(config: Config, observations: Observation[]): Observation[] {
  const names = config.stages.map((s) => s.name);
  const seen = new Set<string>();
  const problems: string[] = [];
  const out: Observation[] = [];
  for (const o of observations) {
    const name = resolveStage(config, o.stage);
    if (name === null) problems.push(`Observation for "${o.stage}": no such stage. Stages are ${names.join(', ')}.`);
    else if (seen.has(name)) problems.push(`Observation for "${o.stage}" appears twice.`);
    else {
      seen.add(name);
      out.push({ ...o, stage: name });
    }
  }
  if (problems.length > 0) throw new InputError(problems);
  return out;
}
