import { defineConfig } from '@playwright/test';

// repeatEach runs every test twice under one title: the report must keep both.
export default defineConfig({
  testDir: './suite',
  testMatch: 'stable.fixture.ts',
  repeatEach: 2,
  reporter: [['../src/reporter.ts', { outputDir: process.env.REPORT_DIR ?? '../output/repeat' }]],
});
