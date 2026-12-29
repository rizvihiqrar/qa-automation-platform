// Lints every Playwright package for one class of bug: a Playwright call that returns
// a promise and is not awaited. An unawaited expect races the end of the test, so it
// can pass a broken page or fail a correct one ("Test ended."); that was the llm-judge-
// check H01 flake. Run from the repo root: npm run lint:playwright
import playwright from 'eslint-plugin-playwright';
import tseslint from 'typescript-eslint';

export const PACKAGES = [
  'a11y-aoda-audit',
  'ai-test-generator',
  'bdd-playwright-demo',
  'graphql-test-suite',
  'llm-judge-check',
  'money-course',
  'multi-user-flow-patterns',
  'qa-for-ai-features',
  'qa-practice-api',
  'selector-drill',
  'evidence-pack',
  'playwright-reporter',
  'browser-matrix',
  'synthetic-monitor',
  'visual-regression-demo',
];

const COUNT_BAN = {
  selector: "CallExpression[callee.property.name='count'][arguments.length=0]",
  message: 'locator.count() does not wait. Use await expect(locator).toHaveCount(n).',
};

// A195: a Locator is lazy and finds the element when it is used; isVisible(), textContent()
// and the like return the page as it was at that moment. A result kept in a variable is
// the old page by the time it is used. Read it inside expect(locator) instead, which waits.
const STATE_METHODS = 'isVisible|isHidden|isEnabled|isDisabled|isChecked|isEditable|textContent|innerText|innerHTML|inputValue|getAttribute|allTextContents|allInnerTexts';
const STATE_CALL = `CallExpression[callee.property.name=/^(${STATE_METHODS})$/]`;
const KEPT = ':matches(VariableDeclarator, AssignmentExpression)';
// What a kept read looks like: the variable's value is the await itself, or the await
// inside one or two wrappers (a call such as Number(await ...), a method call on it such
// as (await ...).trim(), or a fallback such as (await ...) ?? '').
const WRAP = ':matches(CallExpression, MemberExpression, LogicalExpression, ChainExpression, TSNonNullExpression)';
const STATE_BAN = [
  `${KEPT} > AwaitExpression > ${STATE_CALL}`,
  `${KEPT} > ${WRAP} > AwaitExpression > ${STATE_CALL}`,
  `${KEPT} > ${WRAP} > ${WRAP} > AwaitExpression > ${STATE_CALL}`,
].map((selector) => ({
  selector,
  message: 'A state read kept in a variable goes stale. Keep the Locator and assert with expect(locator).toBeVisible()/toHaveText()/..., which waits. A read kept to compare with another page may be disabled with a reason.',
}));

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/playwright-report/**',
      '**/test-results/**',
      '**/blob-report/**',
      '**/reports/**',
      '**/coverage/**',
      // Recorded data, not tests that run: AI-written specs kept as generated, and
      // the judge cases, some weakened on purpose (H01 is an unawaited expect).
      'packages/ai-test-generator/eval/runs/**',
      'packages/llm-judge-check/cases/**',
    ],
  },
  {
    files: PACKAGES.map((p) => `packages/${p}/**/*.{js,mjs,cjs,ts,mts}`),
    languageOptions: { parser: tseslint.parser, ecmaVersion: 'latest', sourceType: 'module' },
    plugins: { playwright },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'playwright/missing-playwright-await': 'error',
    },
  },
  {
    // Specs only. A read of locator.count() does not wait for the page, so it can return 0
    // before the list is drawn (the multi-user-flow-patterns flake). Use
    // expect(locator).toHaveCount(n), which waits. Page objects and checks in src/ may
    // count after they have waited for something themselves.
    files: PACKAGES.map((p) => `packages/${p}/**/*.spec.{js,mjs,cjs,ts,mts}`),
    rules: { 'no-restricted-syntax': ['error', COUNT_BAN, ...STATE_BAN] },
  },
  {
    // The check's own proof: a deliberately unawaited expect and a bare count() that must be reported.
    files: ['tools/playwright-lint/fixtures/**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { playwright },
    rules: {
      'playwright/missing-playwright-await': 'error',
      'no-restricted-syntax': ['error', COUNT_BAN, ...STATE_BAN],
    },
  },
];
