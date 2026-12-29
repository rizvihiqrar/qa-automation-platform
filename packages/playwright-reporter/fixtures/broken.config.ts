import { defineConfig } from '@playwright/test';

// A run that stops before any test: the setup step throws. No test fails, but the run is not a pass.
export default defineConfig({
  testDir: './suite',
  testMatch: '*.fixture.ts',
  globalSetup: './broken-setup.ts',
  reporter: [['../src/reporter.ts', { outputDir: process.env.REPORT_DIR ?? '../output/broken' }]],
});
