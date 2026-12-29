// Qualifies the practice API once clean and once with each seeded fault in the approvals gateway. The clean run must be qualified
// and every faulty run must not be, so the demo exits 1 if any of them comes out differently.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFECTS } from './gateway.ts';
import { qualify } from './runner.ts';
import { parseRequirements } from './trace.ts';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const requirements = parseRequirements(JSON.parse(fs.readFileSync(path.join(here, 'examples', 'requirements.json'), 'utf8')));
let surprises = 0;
for (const defect of [undefined, ...DEFECTS]) {
  const q = await qualify({ requirements, startApi: true, outDir: path.join(here, 'output', defect ?? 'clean'), defect });
  const failed = q.findings.filter((f) => f.kind === 'failed').map((f) => f.id);
  console.log(`${(defect ?? 'no seeded fault').padEnd(22)} ${q.verdict.padEnd(14)} ${failed.length ? `failed: ${[...new Set(failed)].join(', ')}` : ''}`);
  if ((q.verdict === 'Qualified') !== (defect === undefined)) surprises += 1;
}
console.log(`Evidence for each run is in ${path.join('output', '<name>')}`);
process.exitCode = surprises ? 1 : 0;
