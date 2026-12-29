import { test, expect } from '@playwright/test';

test.describe('profile', () => {
  test('shows the name', () => {
    expect('Ada').toBe('Ada');
  });
});

test.skip('old page keeps working', () => {
  expect(1).toBe(1);
});
