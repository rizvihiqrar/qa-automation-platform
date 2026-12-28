// Reads the .sql files of the pack, checks each header, and refuses any file that could write.
import fs from 'node:fs';
import path from 'node:path';

export class SqlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SqlError';
  }
}

export type Kind = 'problem' | 'summary';

export interface QueryFile {
  name: string;
  file: string;
  sql: string;
  title: string;
  kind: Kind;
  finds: string;
  why: string;
  limits: string;
}

/** Words that change data or the database. They are refused anywhere outside a comment, a string or a quoted name. */
export const WRITE_WORDS: readonly string[] = [
  'INSERT', 'UPDATE', 'DELETE', 'DROP', 'ALTER', 'CREATE', 'ATTACH', 'DETACH', 'PRAGMA',
  'VACUUM', 'REINDEX', 'ANALYZE', 'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE', 'LOAD_EXTENSION',
];

/** Removes comments and replaces strings and quoted names with a space, so only real SQL words are left. */
export function stripSql(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const c = sql[i] as string;
    const next = sql[i + 1];
    if (c === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i += 1;
      out += ' ';
    } else if (c === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) throw new SqlError('a comment that starts with /* is never closed');
      i = end + 2;
      out += ' ';
    } else if (c === "'" || c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c;
      i += 1;
      let closed = false;
      while (i < sql.length) {
        if (sql[i] === close) {
          if (close !== ']' && sql[i + 1] === close) { i += 2; continue; }
          closed = true;
          i += 1;
          break;
        }
        i += 1;
      }
      if (!closed) throw new SqlError(`a quote that starts with ${c} is never closed`);
      out += ' ';
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

/** Throws when the text is not exactly one SELECT (or WITH ... SELECT) with no write word in it. */
export function assertReadOnly(sql: string): void {
  const bare = stripSql(sql);
  const words = bare.match(/[A-Za-z_][A-Za-z_0-9]*/g) ?? [];
  const bad = words.find((w) => WRITE_WORDS.includes(w.toUpperCase()));
  if (bad !== undefined) throw new SqlError(`it contains the write word ${bad.toUpperCase()}; only reading queries are allowed`);
  if (/\bREPLACE\b(?!\s*\()/i.test(bare)) throw new SqlError("it contains the write word REPLACE (the replace() function is fine)");
  const statements = bare.split(';').map((s) => s.trim()).filter((s) => s !== '');
  if (statements.length === 0) throw new SqlError('it has no query in it');
  if (statements.length > 1) throw new SqlError('it holds more than one statement; use one query per file');
  const first = (statements[0] as string).match(/^[A-Za-z_]+/)?.[0]?.toUpperCase() ?? '';
  if (first !== 'SELECT' && first !== 'WITH') throw new SqlError(`it starts with ${first === '' ? 'something that is not SQL' : first}; a query must start with SELECT or WITH`);
}

const HEADER_KEYS = ['title', 'kind', 'finds', 'why', 'limits'] as const;

/** Reads the leading comment lines "-- Key: value". */
export function parseHeader(sql: string): { title: string; kind: Kind; finds: string; why: string; limits: string } {
  const found: Record<string, string> = {};
  for (const raw of sql.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    if (!line.startsWith('--')) break;
    const m = line.match(/^--\s*([A-Za-z]+):\s*(.*)$/);
    if (!m) throw new SqlError(`header line "${line}" is not in the form -- Key: value`);
    const key = (m[1] as string).toLowerCase();
    if (!(HEADER_KEYS as readonly string[]).includes(key)) throw new SqlError(`header key "${m[1]}" is not one of Title, Kind, Finds, Why, Limits`);
    if (Object.hasOwn(found, key)) throw new SqlError(`header key "${m[1]}" appears twice`);
    found[key] = (m[2] as string).trim();
  }
  for (const key of ['title', 'kind', 'finds', 'why']) {
    if (!found[key]) throw new SqlError(`the header is missing "${key[0]?.toUpperCase()}${key.slice(1)}" (say what the query finds and why)`);
  }
  if (found.kind !== 'problem' && found.kind !== 'summary') throw new SqlError(`Kind must be problem or summary, not "${found.kind}"`);
  return { title: found.title as string, kind: found.kind, finds: found.finds as string, why: found.why as string, limits: found.limits ?? '' };
}

/** Loads every .sql file in the folder. All files are checked first; one bad file stops the whole run. */
export function loadQueries(dir: string): QueryFile[] {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new SqlError(`The query folder ${dir} does not exist.`);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  if (files.length === 0) throw new SqlError(`No .sql files in ${dir}.`);
  const queries: QueryFile[] = [];
  const problems: string[] = [];
  for (const file of files) {
    const name = file.slice(0, -4);
    try {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) throw new SqlError('the file name may only hold lower case letters, digits and single dashes');
      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      const header = parseHeader(sql);
      assertReadOnly(sql);
      queries.push({ name, file: path.join(dir, file), sql, ...header });
    } catch (e) {
      if (!(e instanceof SqlError)) throw e;
      problems.push(`${file}: ${e.message}`);
    }
  }
  if (problems.length > 0) throw new SqlError(`Refused to run, nothing was executed:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  return queries;
}
