// Every worked example passes against the correct API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../src/server.js';
import { client, EXAMPLES } from '../src/examples.js';
import { BUGS } from '../src/stock.js';

let app;
before(async () => { app = await start(); });
after(async () => { await app.close(); });

for (const example of EXAMPLES) {
  test(`${example.title}: the correct API passes`, async () => {
    const said = [];
    await example.run(client(app.url), (line) => said.push(line));
    assert.ok(said.length >= 3, 'each example narrates at least three steps');
  });
}

test('there is one example for each planted bug, and one bug for each example', () => {
  assert.deepEqual(EXAMPLES.map((e) => e.id).sort(), [...BUGS].sort());
});
