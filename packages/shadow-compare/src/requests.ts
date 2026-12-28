// The requests file: a JSON list, or JSON-lines (one request per line). Every bad entry is reported, with its line or position.
import fs from 'node:fs';

export interface RequestSpec {
  method: string;
  path: string;
  headers: Record<string, string>;
  /** Text to send as the body, or null. An object or list in the file is sent as JSON. */
  body: string | null;
  name: string | null;
}

export class InputError extends Error {
  problems: string[];
  constructor(problems: string[]) {
    super(problems.join('\n'));
    this.name = 'InputError';
    this.problems = problems;
  }
}

export const METHODS = ['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'];
export const MAX_REQUESTS = 5000;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Returns the request, or the problem with it. */
export function toRequest(raw: unknown): RequestSpec | string {
  if (!isObject(raw)) return 'must be an object with a method and a path.';
  const get = (k: string): unknown => (Object.hasOwn(raw, k) ? raw[k] : undefined);
  const method = get('method');
  if (typeof method !== 'string' || !METHODS.includes(method.toUpperCase())) return `method must be one of ${METHODS.join(', ')}.`;
  const p = get('path');
  if (typeof p !== 'string' || !p.startsWith('/')) return 'path must be text starting with / (a full URL is not allowed).';
  if (/[\s\\]/.test(p) || p.startsWith('//')) return 'path must not hold spaces or backslashes, or start with //.';
  const headers: Record<string, string> = Object.create(null) as Record<string, string>;
  const h = get('headers');
  if (h !== undefined) {
    if (!isObject(h)) return 'headers must be an object of text values.';
    for (const [k, v] of Object.entries(h)) {
      if (typeof v !== 'string') return `header "${k}" must be text.`;
      if (k.toLowerCase() === 'host') return 'the host header cannot be set.';
      headers[k] = v;
    }
  }
  const b = get('body');
  const body = b === undefined || b === null ? null : typeof b === 'string' ? b : JSON.stringify(b);
  if (body !== null && typeof b !== 'string' && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
    headers['content-type'] = 'application/json';
  }
  const name = get('name');
  if (name !== undefined && typeof name !== 'string') return 'name must be text.';
  return { method: method.toUpperCase(), path: p, headers: { ...headers }, body, name: typeof name === 'string' && name !== '' ? name : null };
}

export function parseRequests(text: string): RequestSpec[] {
  const clean = text.replace(/^\uFEFF/, '');
  const problems: string[] = [];
  const out: RequestSpec[] = [];
  if (clean.trim() === '') throw new InputError(['The requests file is empty.']);
  if (clean.trimStart().startsWith('[')) {
    let list: unknown;
    try { list = JSON.parse(clean); } catch { throw new InputError(['The requests file looks like a JSON list but is not valid JSON.']); }
    (list as unknown[]).forEach((raw, i) => {
      const r = toRequest(raw);
      if (typeof r === 'string') problems.push(`Request ${i + 1}: ${r}`);
      else out.push(r);
    });
  } else {
    clean.split(/\r\n|\n|\r/).forEach((line, i) => {
      if (line.trim() === '') return;
      let raw: unknown;
      try { raw = JSON.parse(line); } catch { problems.push(`Line ${i + 1}: not valid JSON.`); return; }
      const r = toRequest(raw);
      if (typeof r === 'string') problems.push(`Line ${i + 1}: ${r}`);
      else out.push(r);
    });
  }
  if (problems.length === 0 && out.length === 0) problems.push('The requests file has no requests.');
  if (problems.length === 0 && out.length > MAX_REQUESTS) problems.push(`The requests file has ${out.length} requests; the limit is ${MAX_REQUESTS}.`);
  if (problems.length > 0) throw new InputError(problems);
  return out;
}

export function loadRequests(file: string): RequestSpec[] {
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { throw new InputError([`Cannot read the requests file ${file}.`]); }
  return parseRequests(text);
}
