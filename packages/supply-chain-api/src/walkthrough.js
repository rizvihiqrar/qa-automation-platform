// Runs the four worked examples against a fresh API and prints each step as a sentence.
//   node src/walkthrough.js                  all four, correct API
//   node src/walkthrough.js --bug last-unit  the same, with one rule switched off: shows the bug caught
// Exits 1 when an example fails.

import { start } from './server.js';
import { client, EXAMPLES } from './examples.js';

const i = process.argv.indexOf('--bug');
const bugs = i > 0 ? [process.argv[i + 1]] : [];
const app = await start({ bugs });
const api = client(app.url);
let failed = 0;

if (bugs.length) console.log(`Planted bug: ${bugs[0]}\n`);
for (const example of EXAMPLES) {
  console.log(`${example.title}\n  Risk: ${example.risk}`);
  try {
    await example.run(api, (line) => console.log(`  - ${line}`));
    console.log('  PASS\n');
  } catch (err) {
    failed += 1;
    console.log(`  FAIL: ${err.message}\n`);
  }
}
await app.close();
console.log(`${EXAMPLES.length - failed} of ${EXAMPLES.length} examples passed`);
process.exitCode = failed ? 1 : 0;
