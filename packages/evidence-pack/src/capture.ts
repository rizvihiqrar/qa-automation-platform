import type { Page } from '@playwright/test';
import { buildPage, type PageOptions } from './page.ts';
import type { Scenario } from './scenarios.ts';

export type StepStatus = 'passed' | 'failed' | 'not-run';

export interface CapturedStep {
  /** 1-based position in its scenario. */
  n: number;
  title: string;
  status: StepStatus;
  error?: string;
  durationMs: number;
  /** PNG bytes; a step that never ran has none. */
  png?: Uint8Array;
}

export interface CapturedRun {
  id: string;
  title: string;
  status: 'passed' | 'failed';
  steps: CapturedStep[];
}

/** One line of text with no markup or control characters, so an error can go into a report safely. */
export function oneLine(text: string, max = 300): string {
  const s = text.replace(/\x1b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Runs one scenario on a fresh page. After the first failed step the rest are marked not-run, with no picture. */
export async function captureScenario(page: Page, scenario: Scenario, options: PageOptions = {}): Promise<CapturedRun> {
  await page.setContent(buildPage(options));
  const steps: CapturedStep[] = [];
  let failed = false;
  for (const [i, step] of scenario.steps.entries()) {
    const n = i + 1;
    if (failed) { steps.push({ n, title: step.title, status: 'not-run', durationMs: 0 }); continue; }
    const started = Date.now();
    let error: string | undefined;
    try { await step.run(page); } catch (e) { error = oneLine(e instanceof Error ? e.message : String(e)); }
    // A page that crashed or closed cannot be photographed: record that as the failure instead of losing the whole pack.
    let png: Uint8Array | undefined;
    try { png = new Uint8Array(await page.screenshot()); } catch (e) { error ??= `Could not take the screenshot: ${oneLine(e instanceof Error ? e.message : String(e))}`; }
    steps.push({ n, title: step.title, status: error ? 'failed' : 'passed', ...(error ? { error } : {}), durationMs: Date.now() - started, ...(png ? { png } : {}) });
    if (error) failed = true;
  }
  return { id: scenario.id, title: scenario.title, status: failed ? 'failed' : 'passed', steps };
}

export async function captureAll(page: Page, scenarios: Scenario[], options: PageOptions = {}): Promise<CapturedRun[]> {
  const runs: CapturedRun[] = [];
  for (const s of scenarios) runs.push(await captureScenario(page, s, options));
  return runs;
}
