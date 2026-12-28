#!/usr/bin/env node
// npm run demo: runs the six seeded scenarios, prints one line each, then the full table for the error spike.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { formatTable } from './report.ts';
import { loadScenarios, runScenario, type ScenarioRun } from './scenarios.ts';

export const SCENARIOS_FILE = fileURLToPath(new URL('../examples/seeded-scenarios.json', import.meta.url));
export const SHOWN = 'error-spike-at-25';

export function runDemo(): ScenarioRun[] {
  return loadScenarios(SCENARIOS_FILE).map(runScenario);
}

const pad = (s: string, w: number): string => s + ' '.repeat(Math.max(0, w - s.length));

export function formatDemo(runs: ScenarioRun[], shownName: string = SHOWN): string {
  const rows = runs.map((r) => {
    const stopped = r.result.rollback ? `rolled back at ${r.result.rollback.stage}` : r.result.outcome === 'held' ? `held at ${r.result.trafficNewVersion}%` : 'reached 100%';
    return [r.scenario.name, r.result.outcome, stopped, r.mismatches.length === 0 ? 'as expected' : `MISMATCH: ${r.mismatches.join('; ')}`];
  });
  const head = ['Scenario', 'Outcome', 'Where', 'Check'];
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] as string).length)));
  const line = (r: string[]): string => r.map((c, i) => (i === r.length - 1 ? c : pad(c, w[i] as number))).join('  ');
  const shown = runs.find((r) => r.scenario.name === shownName);
  if (!shown) throw new Error(`The demo shows the table of the scenario "${shownName}", but the scenarios file has no scenario with that name. Scenarios: ${runs.map((r) => r.scenario.name).join(', ')}.`);
  return [line(head), w.map((n) => '-'.repeat(n)).join('  '), ...rows.map(line), '', `Scenario ${shownName}:`, formatTable(shown.result)].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const runs = runDemo();
  console.log(formatDemo(runs));
  process.exitCode = runs.some((r) => r.mismatches.length > 0) ? 2 : runs.every((r) => r.result.exitCode === 0) ? 0 : 1;
}
