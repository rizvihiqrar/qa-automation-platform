// Deliberate breaks, kept in CI: with one rule switched off, its own example must fail and
// the other three must still pass. A test that cannot fail proves nothing; one that fails
// for every bug does not say which rule broke.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../src/server.js';
import { client, EXAMPLES } from '../src/examples.js';
import { BUGS, createStore } from '../src/stock.js';

for (const bug of BUGS) {
  test(`planted bug ${bug}: only its own example fails`, async () => {
    const app = await start({ bugs: [bug] });
    try {
      const outcome = {};
      for (const example of EXAMPLES) {
        try {
          await example.run(client(app.url), () => {});
          outcome[example.id] = 'pass';
        } catch {
          outcome[example.id] = 'fail';
        }
      }
      assert.deepEqual(outcome, Object.fromEntries(EXAMPLES.map((e) => [e.id, e.id === bug ? 'fail' : 'pass'])));
    } finally {
      await app.close();
    }
  });
}

test('an unknown bug name is refused, so a typo cannot quietly test the correct API', () => {
  assert.throws(() => createStore({ bugs: ['last-unti'] }), /unknown bug: last-unti/);
});
