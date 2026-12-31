import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { RULES, section, statusOf } from '../src/projects.ts';
import { byId, changed, edit, failedIds, findingsFor, PROJECTS } from './helpers.ts';

describe('the rule list', () => {
  test('has eight rules AD-1 to AD-8, every finding carries its rule, and the real projects pass all eight', () => {
    assert.deepEqual(RULES.map((r) => r.id), ['AD-1', 'AD-2', 'AD-3', 'AD-4', 'AD-5', 'AD-6', 'AD-7', 'AD-8']);
    assert.deepEqual(findingsFor(PROJECTS).map((f) => f.id), RULES.map((r) => r.id));
    for (const f of findingsFor(PROJECTS)) assert.ok(f.pass, `${f.id}: ${f.detail}`);
  });
  test('the copy used by the tests passes too, so every break below is the only change', () => {
    assert.deepEqual(failedIds(changed(() => {})), []);
  });
});

describe('AD-1 six numbered folders', () => {
  test('a missing folder fails and says how many there are', () => {
    const f = changed((d) => fs.rmSync(d('06-alerts-and-budgets'), { recursive: true }));
    assert.match(byId(f, 'AD-1').detail, /5 folders, expected 6/);
  });
  test('a folder with the wrong number, no README or no diagram fails', () => {
    assert.match(byId(changed((d) => fs.renameSync(d('03-access-review'), d('09-access-review'))), 'AD-1').detail, /09-access-review should be named 0[0-9]-something|should be named/);
    assert.match(byId(changed((d) => fs.rmSync(path.join(d('02-hub-and-spoke-network'), 'README.md'))), 'AD-1').detail, /02-hub-and-spoke-network has no README\.md/);
    assert.match(byId(changed((d) => fs.rmSync(path.join(d('02-hub-and-spoke-network'), 'diagram.mmd'))), 'AD-1').detail, /has no diagram\.mmd/);
  });
});

describe('AD-2 status and sections', () => {
  test('a status that is not Built or Planned, not built fails', () => {
    const f = changed((d) => edit(path.join(d('03-access-review'), 'README.md'), (t) => t.replace('**Status:** Built', '**Status:** Done')));
    assert.deepEqual(failedIds(f), ['AD-2']);
    assert.match(byId(f, 'AD-2').detail, /status must be "Built" or "Planned, not built", not "Done"/);
  });
  test('a missing status fails', () => {
    const f = changed((d) => edit(path.join(d('03-access-review'), 'README.md'), (t) => t.replace('**Status:** Built\n', '')));
    assert.match(byId(f, 'AD-2').detail, /not missing/);
  });
  test('sections in the wrong order, or one missing, fail', () => {
    const swapped = changed((d) => edit(path.join(d('05-kubernetes-policy'), 'README.md'), (t) => t.replace('## What it shows', '## Zebra').replace('## Where it lives', '## What it shows').replace('## Zebra', '## Where it lives')));
    assert.match(byId(swapped, 'AD-2').detail, /05-kubernetes-policy: sections are/);
    const missing = changed((d) => edit(path.join(d('05-kubernetes-policy'), 'README.md'), (t) => t.replace('## What was tested', '## Tested')));
    assert.ok(!byId(missing, 'AD-2').pass);
  });
  test('an empty section fails', () => {
    const f = changed((d) => edit(path.join(d('04-terraform-pipeline'), 'README.md'), (t) => t.replace(/## What it shows\n\n[\s\S]*?\n\n## The drawing/, '## What it shows\n\n## The drawing')));
    assert.match(byId(f, 'AD-2').detail, /the section "What it shows" is empty/);
  });
});

describe('AD-3 the drawing reads cleanly', () => {
  test('an arrow to a box that is not there fails and names the project', () => {
    const f = changed((d) => edit(path.join(d('06-alerts-and-budgets'), 'diagram.mmd'), (t) => t + '  report --> nowhere\n'));
    assert.ok(!byId(f, 'AD-3').pass);
    assert.match(byId(f, 'AD-3').detail, /06-alerts-and-budgets: an arrow uses nowhere/);
  });
  test('a box with no arrow fails', () => {
    const f = changed((d) => edit(path.join(d('06-alerts-and-budgets'), 'diagram.mmd'), (t) => t.replace('  classDef', '  lonely["Lonely"]\n  classDef')));
    assert.match(byId(f, 'AD-3').detail, /lonely \("Lonely"\) has no arrow/);
  });
});

describe('AD-4 one drawing, two places', () => {
  test('changing only the diagram file fails, and so does changing only the README', () => {
    const a = changed((d) => edit(path.join(d('01-landing-zone-policy'), 'diagram.mmd'), (t) => t.replace('Allowed regions only', 'Allowed regions')));
    assert.deepEqual(failedIds(a), ['AD-4']);
    const b = changed((d) => edit(path.join(d('01-landing-zone-policy'), 'README.md'), (t) => t.replace('Allowed regions only', 'Allowed regions')));
    assert.deepEqual(failedIds(b), ['AD-4']);
  });
  test('a README with no mermaid block fails', () => {
    const f = changed((d) => edit(path.join(d('01-landing-zone-policy'), 'README.md'), (t) => t.replace('```mermaid', '```text')));
    assert.match(byId(f, 'AD-4').detail, /has no mermaid block/);
  });
});

describe('AD-5 drawn-only boxes', () => {
  test('a drawn-only box that is not listed fails', () => {
    const f = changed((d) => edit(path.join(d('02-hub-and-spoke-network'), 'README.md'), (t) => t.replace('- VPN Gateway (drawn only: it bills by the hour)\n', '')));
    assert.deepEqual(failedIds(f), ['AD-5']);
    assert.match(byId(f, 'AD-5').detail, /"VPN Gateway" is drawn only but not listed/);
  });
  test('a box that is listed as not deployed but is not marked drawn fails, even when its name is part of a longer one', () => {
    const f = changed((d) => {
      edit(path.join(d('02-hub-and-spoke-network'), 'diagram.mmd'), (t) => t.replace('fw["Azure Firewall"]:::drawn', 'fw["Azure Firewall"]'));
      edit(path.join(d('02-hub-and-spoke-network'), 'README.md'), (t) => t.replace('fw["Azure Firewall"]:::drawn', 'fw["Azure Firewall"]'));
    });
    assert.match(byId(f, 'AD-5').detail, /"Azure Firewall" starts a "not deployed" bullet but is not marked drawn/);
  });
  test('a plain word that appears inside a longer drawn name is not mistaken for a match', () => {
    assert.equal(byId(changed(() => {}), 'AD-5').pass, true, 'Service inside Azure Kubernetes Service');
  });
});

describe('AD-5 stale bullets', () => {
  test('a drawn-only bullet that matches no drawn box fails, and a longer name does not stand in for the real one', () => {
    const f = changed((d) => edit(path.join(d('02-hub-and-spoke-network'), 'README.md'), (t) => t.replace('- VPN Gateway (drawn only', '- VPN Gateway Premium (drawn only')));
    assert.match(byId(f, 'AD-5').detail, /"VPN Gateway" is drawn only but not listed/);
    assert.match(byId(f, 'AD-5').detail, /vpn gateway premium.*no drawn box has that label/);
  });
});

describe('AD-6 status and claims agree', () => {
  test('a built project with no link or no count fails', () => {
    const noLink = changed((d) => edit(path.join(d('03-access-review'), 'README.md'), (t) => t.replace(/In this repository: \[access-review-check\]\([^)]+\)\./, 'In this repository.')));
    assert.match(byId(noLink, 'AD-6').detail, /built, but "Where it lives" has no link/);
    const noCount = changed((d) => edit(path.join(d('03-access-review'), 'README.md'), (t) => t.replace(/- 8 rules read[^\n]*\n\n?- 81 tests[^\n]*\n/, '- It works.\n')));
    assert.match(byId(noCount, 'AD-6').detail, /no count of rules or tests/);
  });
  test('a built project that says nothing yet fails', () => {
    const f = changed((d) => edit(path.join(d('03-access-review'), 'README.md'), (t) => t.replace('- 81 tests in', '- Nothing yet. 81 tests in')));
    assert.match(byId(f, 'AD-6').detail, /says nothing yet/);
  });
  test('a planned project that links to a package, quotes tests or drops "Nothing yet" fails', () => {
    const linked = changed((d) => edit(path.join(d('01-landing-zone-policy'), 'README.md'), (t) => t.replace('Not built yet. When it is,', 'Not built yet, see [the checker](../../../access-review-check/README.md). When it is,')));
    assert.match(byId(linked, 'AD-6').detail, /planned, but "Where it lives" links to something/);
    const tests = changed((d) => edit(path.join(d('01-landing-zone-policy'), 'README.md'), (t) => t.replace('- Nothing yet. This project is a drawing and a plan.', '- Nothing yet. 12 tests pass.')));
    assert.match(byId(tests, 'AD-6').detail, /quotes a test count/);
    const notSaid = changed((d) => edit(path.join(d('01-landing-zone-policy'), 'README.md'), (t) => t.replace('Not built yet. When it is,', 'It is somewhere. When it is,')));
    assert.match(byId(notSaid, 'AD-6').detail, /does not say it is not built yet/);
    const dropped = changed((d) => edit(path.join(d('01-landing-zone-policy'), 'README.md'), (t) => t.replace('- Nothing yet.', '- It is fine.')));
    assert.match(byId(dropped, 'AD-6').detail, /does not start with "Nothing yet"/);
  });
  test('a planned project may describe the tests it will have, in the "When it is built" bullet', () => {
    assert.match(section(fs.readFileSync(path.join(PROJECTS, '01-landing-zone-policy', 'README.md'), 'utf8').replace(/\r\n/g, '\n'), 'What was tested')!, /When it is built/);
    assert.equal(byId(changed(() => {}), 'AD-6').pass, true);
  });
});

describe('AD-7 links', () => {
  test('a link to a file that is not there fails and names it', () => {
    const f = changed((d) => edit(path.join(d('05-kubernetes-policy'), 'README.md'), (t) => t.replace('../../../kubernetes-starter/README.md', '../../../kubernetes-starter/NOPE.md')));
    assert.deepEqual(failedIds(f), ['AD-7']);
    assert.match(byId(f, 'AD-7').detail, /NOPE\.md does not exist/);
  });
  test('a web link and a link inside the page are not checked on disk', () => {
    const f = changed((d) => edit(path.join(d('04-terraform-pipeline'), 'README.md'), (t) => t + '\nSee [the top](#what-it-shows) and [the web](https://example.org/x).\n'));
    assert.equal(byId(f, 'AD-7').pass, true);
  });
  test('a link-shaped example inside a code block is not a link', () => {
    const f = changed((d) => edit(path.join(d('04-terraform-pipeline'), 'README.md'), (t) => t + '\n```text\n[x](./not-a-file.md)\n```\n'));
    assert.equal(byId(f, 'AD-7').pass, true);
  });
  test('a link written as a reference definition is checked too', () => {
    const f = changed((d) => edit(path.join(d('04-terraform-pipeline'), 'README.md'), (t) => t + '\nSee [the guide][g].\n\n[g]: ../nowhere/GUIDE.md\n'));
    assert.match(byId(f, 'AD-7').detail, /\.\.\/nowhere\/GUIDE\.md does not exist/);
  });
  test('the same broken link twice is reported once', () => {
    const f = changed((d) => edit(path.join(d('05-kubernetes-policy'), 'README.md'), (t) => t.replaceAll('../../../kubernetes-starter/README.md', '../../../kubernetes-starter/NOPE.md')));
    assert.equal((byId(f, 'AD-7').detail.match(/NOPE/g) ?? []).length, 1);
  });
});

describe('AD-8 mock names only', () => {
  test('a tenant-looking id, a real-looking address or an IP address fails', () => {
    const guid = changed((d) => edit(path.join(d('03-access-review'), 'README.md'), (t) => t + '\nTenant 3f2b8c1e-9a47-4d6e-8b21-5c0d7e1f4a93\n'));
    assert.match(byId(guid, 'AD-8').detail, /id that looks like a real tenant/);
    const mail = changed((d) => edit(path.join(d('03-access-review'), 'README.md'), (t) => t + '\nWrite to admin@company.com\n'));
    assert.match(byId(mail, 'AD-8').detail, /admin@company\.com is not on the reserved example domain/);
    const ip = changed((d) => edit(path.join(d('03-access-review'), 'README.md'), (t) => t + '\nHost 10.20.30.40\n'));
    assert.match(byId(ip, 'AD-8').detail, /holds an IP address/);
  });
  test('the default route 0.0.0.0/0 and an example address are fine', () => {
    const f = changed((d) => edit(path.join(d('02-hub-and-spoke-network'), 'README.md'), (t) => t + '\nContact ops@mock-company.example.\n'));
    assert.equal(byId(f, 'AD-8').pass, true);
  });
});

describe('helpers', () => {
  test('section reads the text between two headings, and the status line', () => {
    const text = '# T\n\n**Status:** Built\n\n## A\n\none\n\n## B\n\ntwo\n';
    assert.equal(section(text, 'A'), 'one');
    assert.equal(section(text, 'B'), 'two');
    assert.equal(section(text, 'C'), null);
    assert.equal(statusOf(text), 'Built');
  });
});
