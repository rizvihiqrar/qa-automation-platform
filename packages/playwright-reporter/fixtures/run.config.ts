import { defineConfig } from '@playwright/test';

// The fixture suite behind the tests and the demo: no browser is opened, so it runs anywhere.
// REPORT_DIR says where the reporter writes; RETRIES lets a test run with or without retries.
export default defineConfig({
  testDir: './suite',
  testMatch: '*.fixture.ts',
  retries: Number(process.env.RETRIES ?? 1),
  workers: 1,
  reporter: [['../src/reporter.ts', { outputDir: process.env.REPORT_DIR ?? '../output/demo', slowMs: 120, now: process.env.REPORT_NOW ?? '2026-01-01T00:00:00.000Z' }]],
});
