import type { Page } from '@playwright/test';

// A scenario is a short script: each step does one thing, then checks one thing. Every step gets a
// screenshot, taken after the check, so the picture shows what the check saw.

export interface Step {
  title: string;
  /** Does the action and the check; throws (an assertion) when the page is not as expected. */
  run: (page: Page) => Promise<void>;
}

export interface Scenario {
  id: string;
  title: string;
  steps: Step[];
}

async function must(page: Page, selector: string, text: RegExp | string): Promise<void> {
  const found = (await page.locator(selector).first().textContent({ timeout: 2000 })) ?? '';
  const ok = typeof text === 'string' ? found.includes(text) : text.test(found);
  if (!ok) throw new Error(`Expected ${selector} to show ${String(text)}, but it showed "${found}"`);
}

const fill = (page: Page, id: string, value: string) => page.locator(`#${id}`).fill(value);

export const SCENARIOS: Scenario[] = [
  {
    id: 'small-claim',
    title: 'A small claim is accepted',
    steps: [
      { title: 'Open the claim form', run: async (p) => must(p, 'h1', 'Expense Claim') },
      { title: 'Fill in a $48.20 meal claim', run: async (p) => { await fill(p, 'name', 'Maya Okafor'); await fill(p, 'amount', '48.20'); await p.locator('#category').selectOption('Meals'); } },
      { title: 'Submit it', run: async (p) => { await p.getByRole('button', { name: 'Submit Claim' }).click(); await must(p, '[role=status]', 'Claim received: Maya Okafor, $48.20, Meals.'); } },
    ],
  },
  {
    id: 'empty-form',
    title: 'An empty form is refused with the reasons',
    steps: [
      { title: 'Open the claim form', run: async (p) => must(p, 'h1', 'Expense Claim') },
      { title: 'Submit it empty', run: async (p) => { await p.getByRole('button', { name: 'Submit Claim' }).click(); await must(p, '[role=alert]', 'Enter the employee name.'); } },
      { title: 'All three reasons are shown', run: async (p) => { await must(p, '[role=alert]', 'Enter an amount above zero.'); await must(p, '[role=alert]', 'Choose a category.'); } },
    ],
  },
  {
    id: 'large-claim-needs-approver',
    title: 'A claim over $500 needs an approver',
    steps: [
      { title: 'Open the claim form', run: async (p) => must(p, 'h1', 'Expense Claim') },
      { title: 'Enter a $1,250.50 equipment claim', run: async (p) => { await fill(p, 'name', 'Tomas Reyes'); await fill(p, 'amount', '1250.50'); await p.locator('#category').selectOption('Equipment'); await p.locator('#approver').waitFor({ state: 'visible', timeout: 2000 }); } },
      { title: 'Submit without an approver: refused', run: async (p) => { await p.getByRole('button', { name: 'Submit Claim' }).click(); await must(p, '[role=alert]', 'Claims over $500 need an approver.'); } },
      { title: 'Name an approver and submit: accepted with the exact total', run: async (p) => { await fill(p, 'approver', 'Priya Nair'); await p.getByRole('button', { name: 'Submit Claim' }).click(); await must(p, '[role=status]', '$1250.50'); } },
    ],
  },
];
