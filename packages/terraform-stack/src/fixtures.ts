// Writes the three plan fixtures from real Terraform runs. Needs Terraform. The output is committed so the rule tests need no Terraform.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PKG } from './paths.ts';
import { planJson, scratchCopy, terraform } from './terraform.ts';

// Drops the parts that change on every run, so the committed files only change when the stack does.
function steady(json: string): string {
  const plan = JSON.parse(json) as Record<string, unknown>;
  delete plan.timestamp;
  return JSON.stringify(plan, null, 1) + '\n';
}

export function writeFixtures(): void {
  const dir = path.join(PKG, 'fixtures');
  fs.mkdirSync(dir, { recursive: true });
  const clean = scratchCopy(path.join(PKG, 'infra'));
  const first = planJson(clean);
  if (first.code !== 0) throw new Error(first.err);
  fs.writeFileSync(path.join(dir, 'plan-clean.json'), steady(first.json));
  if (terraform(clean, ['apply', '-input=false', '-auto-approve', 'tfplan']).code !== 0) throw new Error('apply failed');
  const destroy = planJson(clean, ['-destroy']);
  if (destroy.code !== 0) throw new Error(destroy.err);
  fs.writeFileSync(path.join(dir, 'plan-destroy.json'), steady(destroy.json));
  const seeded = planJson(scratchCopy(path.join(PKG, 'examples', 'seeded')));
  if (seeded.code !== 0) throw new Error(seeded.err);
  fs.writeFileSync(path.join(dir, 'plan-seeded.json'), steady(seeded.json));
  console.log('wrote fixtures/plan-clean.json, plan-destroy.json and plan-seeded.json');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) writeFixtures();
