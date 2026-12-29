import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, format } from './audit.ts';
import { makeRepo, PKG } from './fixture.ts';

// Prints the audit of a tidy repository, a seeded one, and the two branch protection settings files.
export function demoText(): string {
  const out: string[] = [];
  const section = (title: string, text: string): void => {
    out.push(`$ ${title}`, text.trimEnd(), '');
  };
  const tidy = makeRepo('tidy');
  const seeded = makeRepo('seeded');
  try {
    section('git-habits --repo tidy-repo', format(audit({ repo: tidy })));
    section('git-habits --repo seeded-repo', format(audit({ repo: seeded })));
    section('git-habits --protection examples/protection-good.json', format(audit({ protection: path.join(PKG, 'examples/protection-good.json') })));
    section('git-habits --protection examples/protection-weak.json', format(audit({ protection: path.join(PKG, 'examples/protection-weak.json') })));
  } finally {
    fs.rmSync(tidy, { recursive: true, force: true });
    fs.rmSync(seeded, { recursive: true, force: true });
  }
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(demoText());
