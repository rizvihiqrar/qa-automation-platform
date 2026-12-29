import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { captureAll } from './capture.ts';
import { SCENARIOS } from './scenarios.ts';
import { sha256, verifyPack, writePack } from './pack.ts';

// node src/cli.ts build [--out dir] [--seeded-bug] [--release 2.8.0]
// node src/cli.ts verify --dir dir [--expect <manifest sha256>]
// Exit code: 0 pack made with every scenario passing / pack verified, 1 a scenario failed / pack changed, 2 bad usage.

const args = process.argv.slice(2);
const cmd = args[0];
// An option needs a value that is not another option; a missing or option-like value is bad usage (exit 2).
const bad: string[] = [];
const opt = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = args[i + 1];
  if (v === undefined || v.startsWith('--')) { bad.push(`--${name} needs a value`); return undefined; }
  return v;
};

const out = opt('out') ?? 'evidence-out', release = opt('release') ?? '2.8.0', dir = opt('dir'), expect = opt('expect');
if (bad.length) {
  console.error(`${bad.join('; ')}.`);
  process.exitCode = 2;
} else if (cmd === 'build') {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const runs = await captureAll(page, SCENARIOS, { seededBug: args.includes('--seeded-bug') });
    const manifest = writePack(out, runs, { subject: 'Lantern Freight expense claim form', release, browser: `Chromium ${browser.version()}`, generatedAt: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC' });
    console.log(`Pack written to ${out}: ${manifest.summary.scenarios} scenarios (${manifest.summary.passed} passed, ${manifest.summary.failed} failed), ${manifest.summary.screenshots} screenshots, ${manifest.files.length} files.`);
    console.log(`Manifest SHA-256: ${sha256(fs.readFileSync(path.join(out, 'manifest.json')))}`);
    process.exitCode = manifest.summary.failed ? 1 : 0;
  } finally {
    await browser.close();
  }
} else if (cmd === 'verify') {
  if (!dir || !fs.existsSync(dir)) { console.error('Usage: node src/cli.ts verify --dir <pack folder> [--expect <manifest sha256>]'); process.exitCode = 2; }
  else {
    const r = verifyPack(dir, expect);
    console.log(r.ok ? 'Pack verified: every file is present and unchanged.' : `Pack NOT verified:\n${r.problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exitCode = r.ok ? 0 : 1;
  }
} else {
  console.error('Usage: node src/cli.ts build [--out dir] [--seeded-bug] [--release x]  |  node src/cli.ts verify --dir dir [--expect sha256]');
  process.exitCode = 2;
}
