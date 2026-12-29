import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';
import { analyze, nextHistory } from './analyze.ts';
import type { HistoryEntry, TestRecord } from './analyze.ts';
import { renderHtml } from './render.ts';

export type ReporterOptions = { outputDir?: string; slowMs?: number; keepRuns?: number; title?: string; now?: string };

export function readHistory(file: string): HistoryEntry[] {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch {
    return []; // no file yet, or one that is not valid: start a fresh history
  }
}

export default class SmartReporter implements Reporter {
  private readonly options: ReporterOptions;
  private suite: Suite | undefined;
  private readonly results = new Map<string, TestResult[]>();

  constructor(options: ReporterOptions = {}) {
    this.options = options;
  }

  onBegin(_config: FullConfig, suite: Suite): void {
    this.suite = suite;
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const list = this.results.get(test.id) ?? [];
    list.push(result);
    this.results.set(test.id, list);
  }

  printsToStdio(): boolean {
    return false;
  }

  onEnd(_result: FullResult): void {
    const records: TestRecord[] = (this.suite?.allTests() ?? []).map((test) => {
      const attempts = (this.results.get(test.id) ?? []).map((r) => ({
        status: r.status,
        duration: r.duration,
        ...(r.error?.message ? { error: r.error.message } : {}),
      }));
      const o = test.outcome();
      const outcome = o === 'unexpected' ? 'failed' : o === 'flaky' ? 'flaky' : o === 'skipped' ? 'skipped' : 'passed';
      const project = test.parent.project()?.name ?? '';
      const [, , ...rest] = test.titlePath();
      return { id: `${rest.join(' › ')}${project ? ` [${project}]` : ''}`, title: test.title, file: test.location.file, project, outcome, duration: attempts.reduce((s, a) => s + a.duration, 0), attempts };
    });
    const dir = resolve(this.options.outputDir ?? 'smart-report');
    mkdirSync(dir, { recursive: true });
    const historyFile = join(dir, 'history.json');
    const history = readHistory(historyFile);
    const opts = { slowMs: this.options.slowMs ?? 1000, ...(this.options.keepRuns ? { keepRuns: this.options.keepRuns } : {}) };
    const analysis = analyze(records, history, opts);
    writeFileSync(join(dir, 'report.html'), renderHtml(analysis, this.options.title));
    writeFileSync(join(dir, 'results.json'), JSON.stringify(analysis, null, 2) + '\n');
    writeFileSync(historyFile, JSON.stringify(nextHistory(history, records, this.options.now ?? new Date().toISOString(), this.options.keepRuns), null, 2) + '\n');
  }
}
