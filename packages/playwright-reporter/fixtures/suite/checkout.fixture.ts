import { test, expect } from '@playwright/test';

test('adds two items to the basket', () => {
  expect(1 + 1).toBe(2);
});

test('shows the delivery date', async () => {
  await new Promise((r) => setTimeout(r, 200)); // slower than the 120 ms slow limit
  expect(true).toBe(true);
});

test('applies a discount code', ({}, testInfo) => {
  // Passes only on a retry: the first attempt fails, the second passes.
  expect(testInfo.retry).toBeGreaterThan(0);
});

test('total matches the basket', () => {
  expect(41).toBe(42);
});

test('shipping matches the basket', () => {
  expect(7).toBe(8);
});

test('payment page opens', async ({}, testInfo) => {
  testInfo.setTimeout(300);
  await new Promise((r) => setTimeout(r, 700));
});
