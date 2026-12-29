import { build } from './build.ts';
import { deploy, type DeployResult, type Smoke, defaultSmoke } from './deploy.ts';
import { decideRelease, type Verdict } from './gate.ts';
import { runTests, testSummary } from './runTests.ts';
import { scan } from './scan.ts';
import { type Context, StageError } from './util.ts';

export type StageName = 'build' | 'test' | 'scan' | 'gate' | 'deploy';
export interface StageResult {
  stage: StageName;
  status: 'PASS' | 'FAIL' | 'SKIP';
  detail: string;
}
export interface PipelineResult {
  stages: StageResult[];
  deployed: DeployResult | null;
  verdict: Verdict | null;
}

const ORDER: StageName[] = ['build', 'test', 'scan', 'gate', 'deploy'];

// build, test and scan always run (a failing test does not hide a failing scan), the Release Gate decides,
// and deploy only starts on a "go".
export async function runPipeline(ctx: Context, target: string, smoke: Smoke = defaultSmoke): Promise<PipelineResult> {
  const stages: StageResult[] = [];
  const result: PipelineResult = { stages, deployed: null, verdict: null };
  const skipRest = (from: StageName, why: string): void => {
    for (const s of ORDER.slice(ORDER.indexOf(from))) stages.push({ stage: s, status: 'SKIP', detail: why });
  };
  try {
    const manifest = build(ctx);
    stages.push({ stage: 'build', status: 'PASS', detail: `${manifest.name} ${manifest.version}, ${manifest.files.length} files` });
  } catch (err) {
    if (!(err instanceof StageError)) throw err;
    stages.push({ stage: 'build', status: 'FAIL', detail: err.message.replace(/^build: /, '') });
    skipRest('test', 'the build failed');
    return result;
  }
  try {
    const report = await runTests(ctx);
    const bad = report.stats.unexpected > 0 || report.errors.length > 0;
    stages.push({ stage: 'test', status: bad ? 'FAIL' : 'PASS', detail: testSummary(report) });
  } catch (err) {
    if (!(err instanceof StageError)) throw err;
    stages.push({ stage: 'test', status: 'FAIL', detail: err.message.replace(/^test: /, '') });
  }
  const findings = scan(ctx);
  const badScan = findings.filter((f) => !f.pass);
  stages.push({ stage: 'scan', status: badScan.length === 0 ? 'PASS' : 'FAIL', detail: badScan.length === 0 ? `${findings.length} of ${findings.length} scan rules passed` : badScan.map((f) => `${f.id} ${f.detail}`).join('; ') });
  try {
    const verdict = await decideRelease(ctx);
    result.verdict = verdict;
    stages.push({ stage: 'gate', status: verdict.decision === 'go' ? 'PASS' : 'FAIL', detail: verdict.decision === 'go' ? `GO for ${verdict.version}` : `NO-GO for ${verdict.version}: ${verdict.reasons.join('; ')}` });
    if (verdict.decision !== 'go') {
      skipRest('deploy', 'the gate said no-go');
      return result;
    }
  } catch (err) {
    if (!(err instanceof StageError)) throw err;
    stages.push({ stage: 'gate', status: 'FAIL', detail: err.message.replace(/^gate: /, '') });
    skipRest('deploy', 'there is no gate verdict');
    return result;
  }
  try {
    const d = await deploy(ctx, target, smoke);
    result.deployed = d;
    stages.push({ stage: 'deploy', status: 'PASS', detail: `${d.version} is live${d.previous ? ` (was ${d.previous})` : ''}, smoke test passed` });
  } catch (err) {
    if (!(err instanceof StageError)) throw err;
    stages.push({ stage: 'deploy', status: 'FAIL', detail: err.message.replace(/^deploy /, '') });
  }
  return result;
}

export function formatPipeline(r: PipelineResult): string {
  const lines = r.stages.map((s) => `${s.status} ${s.stage.padEnd(6)} ${s.detail}`);
  const passed = r.stages.filter((s) => s.status === 'PASS').length;
  lines.push(r.deployed ? `Released ${r.deployed.version}: ${passed} of ${r.stages.length} stages passed` : `Not released: ${passed} of ${r.stages.length} stages passed`);
  return lines.join('\n');
}
