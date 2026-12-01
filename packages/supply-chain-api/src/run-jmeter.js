// Starts the API, runs the JMeter plan against it without the GUI, then applies the limits.
//   npm run perf:jmeter                              uses JMETER_HOME, or jmeter on the PATH
//   SUPPLY_BUGS=last-unit npm run perf:jmeter        the same run with a planted bug: it must fail
// Writes reports/jmeter/results.jtl, reports/jmeter/report/ (JMeter's HTML dashboard) and reports/jmeter/jmeter.log
// (CI keeps reports/ as the job's artifact).
// Exits 1 when a limit is broken.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { start } from './server.js';
import { gate, markdown, planLabels, readFile, readJtl, summarize } from './jtl.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAN = path.join(ROOT, 'jmeter', 'supply-chain.jmx');
const OUT = path.join(ROOT, 'reports', 'jmeter');

function jmeterCommand() {
  const exe = process.platform === 'win32' ? 'jmeter.bat' : 'jmeter';
  return process.env.JMETER_HOME ? path.join(process.env.JMETER_HOME, 'bin', exe) : exe;
}

// spawn, not spawnSync: the API runs in this same process and must keep answering.
// No shell, so a path is never expanded; Windows needs one only to run a .bat file.
function run(command, args) {
  return new Promise((resolve) => {
    const windows = process.platform === 'win32';
    const child = windows
      ? spawn([command, ...args].map((a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a)).join(' '), { shell: true, stdio: 'inherit' })
      : spawn(command, args, { stdio: 'inherit' });
    child.on('error', () => resolve(127));          // not found (no shell on Linux)
    child.on('close', (code) => resolve(code));
  });
}

const bugs = (process.env.SUPPLY_BUGS ?? '').split(',').filter(Boolean);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const app = await start({ bugs });
const port = new URL(app.url).port;
console.log(`API on ${app.url}${bugs.length ? ` with planted bug(s): ${bugs.join(', ')}` : ''}`);

let code;
try {
  code = await run(jmeterCommand(), [
    '-n', '-t', PLAN,
    '-l', path.join(OUT, 'results.jtl'),
    '-j', path.join(OUT, 'jmeter.log'),
    '-e', '-o', path.join(OUT, 'report'),
    '-Jhost=127.0.0.1', `-Jport=${port}`,
    '-Jjmeter.save.saveservice.output_format=csv',
  ]);
} finally {
  await app.close();
}
if (code !== 0) {
  const missing = code === 127 || code === 9009 || !fs.existsSync(path.join(OUT, 'jmeter.log'));
  console.error(missing
    ? `JMeter was not found at ${jmeterCommand()}: set JMETER_HOME to the unzipped JMeter folder (see JMETER-LESSON.md)`
    : `JMeter exited with ${code}; see reports/jmeter/jmeter.log`);
  process.exit(1);
}

const summary = summarize(readJtl(readFile(path.join(OUT, 'results.jtl'))));
const limits = JSON.parse(readFile(path.join(ROOT, 'jmeter', 'limits.json')));
const problems = gate(summary, limits, planLabels(readFile(PLAN)));
const report = markdown(summary, problems);
console.log(`\n${report}`);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
process.exitCode = problems.length ? 1 : 0;
