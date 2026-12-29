import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PKG } from './paths.ts';

export type Variant = 'good' | 'next-version' | 'bug' | 'secret' | 'import' | 'bad-version' | 'no-tests' | 'broken-test-file';

export interface Fixture {
  root: string;
  service: string;
  work: string;
  target: string;
  cleanup: () => void;
}

const edit = (file: string, from: string | RegExp, to: string): void => {
  const text = fs.readFileSync(file, 'utf8');
  const next = text.replace(from, to);
  if (next === text) throw new Error(`fixture: nothing to change in ${file} for ${String(from)}`);
  fs.writeFileSync(file, next);
};

// A copy of the service in a temporary folder, with one thing wrong when the variant asks for it.
export function makeFixture(variant: Variant = 'good'): Fixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'release-pipeline-'));
  const service = path.join(root, 'service');
  fs.cpSync(path.join(PKG, 'service'), service, { recursive: true });
  const app = path.join(service, 'app.mjs');
  if (variant === 'next-version') fs.writeFileSync(path.join(service, 'VERSION'), '1.4.1\n');
  if (variant === 'bad-version') fs.writeFileSync(path.join(service, 'VERSION'), 'v1.4\n');
  // The quantity limit is one too high, so the "refuses a quantity over the limit" test fails.
  if (variant === 'bug') edit(app, 'qty > QTY_MAX)', 'qty > QTY_MAX + 1)');
  if (variant === 'secret') fs.appendFileSync(app, "\nconst deployKey = 'AKIAIOSFODNN7EXAMPLE';\n");
  if (variant === 'import') edit(app, "import http from 'node:http';", "import http from 'node:http';\nimport leftPad from 'left-pad';");
  if (variant === 'no-tests') fs.rmSync(path.join(service, 'test'), { recursive: true, force: true });
  if (variant === 'broken-test-file') fs.writeFileSync(path.join(service, 'test', 'broken.test.mjs'), "import './does-not-exist.mjs';\n");
  return { root, service, work: path.join(root, 'work'), target: path.join(root, 'staging'), cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}
