import fs from 'node:fs';
import path from 'node:path';
import { build } from '../src/build.ts';
import { makeFixture, type Fixture, type Variant } from '../src/fixture.ts';
import { decideRelease } from '../src/gate.ts';
import { runTests } from '../src/runTests.ts';
import { scan } from '../src/scan.ts';
import type { Context } from '../src/util.ts';

export const ctxOf = (f: Fixture): Context => ({ serviceDir: f.service, work: f.work });
export const distOf = (f: Fixture): string => path.join(f.work, 'dist');

// Build only.
export function built(variant: Variant = 'good'): Fixture {
  const f = makeFixture(variant);
  build(ctxOf(f));
  return f;
}

// Build, test, scan and gate: ready to deploy when the verdict is go.
export async function gated(variant: Variant = 'good'): Promise<Fixture> {
  const f = built(variant);
  await runTests(ctxOf(f));
  scan(ctxOf(f));
  await decideRelease(ctxOf(f));
  return f;
}

export const readText = (f: string): string => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
