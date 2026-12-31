import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { PKG } from '../src/paths.ts';
import { DATA, failedIds, findingsFor, read, real } from './helpers.ts';

describe('the real files', () => {
  test('give every alert rule, resource and budget a unique id or name', () => {
    const m = real();
    for (const names of [m.alertRules.map((a) => a.id), m.resources.map((r) => r.name), m.actionGroups.map((g) => g.name), m.budgets.map((b) => b.name)]) assert.equal(new Set(names).size, names.length);
  });
  test('use only mock names: the example domain and no real address, number or id', () => {
    const text = ['resources.json', 'alert-rules.json', 'action-groups.json', 'budgets.json'].map((f) => fs.readFileSync(path.join(DATA, f), 'utf8')).join('\n');
    for (const e of text.match(/[\w.-]+@[\w.-]+/g) ?? []) assert.match(e, /@mock-company\.example$/, e);
    assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/, 'no real subscription or tenant ids');
    assert.match(text, /\+1-555-01\d\d/, 'the phone number is in the reserved 555-01xx range');
  });
  test('cover five resource types, one alert each, so AB-1 has real work to do', () => {
    assert.equal(new Set(real().resources.map((r) => r.type)).size, 5);
    assert.equal(real().alertRules.length, 5);
  });
  test('have one dev machine with a shutdown time and one prod machine without, so AB-7 is not trivial', () => {
    const vms = real().resources.filter((r) => r.type.endsWith('virtualMachines'));
    assert.deepEqual(vms.map((v) => [v.environment, v.autoShutdown !== null]), [['dev', true], ['prod', false]]);
  });
  test('have a runbook file for every alert and no runbook file nobody uses', () => {
    const used = new Set(real().alertRules.map((a) => path.basename(a.runbook)));
    const onDisk = fs.readdirSync(path.join(DATA, 'runbooks'));
    assert.deepEqual([...used].sort(), onDisk.sort());
  });
});

describe('the flawed set', () => {
  const dir = path.join(PKG, 'examples/flawed');
  test('fails exactly the seven rules, each for the reason it was built to show', () => {
    const findings = findingsFor(dir);
    assert.deepEqual(failedIds(findings), ['AB-1', 'AB-2', 'AB-3', 'AB-4', 'AB-5', 'AB-6', 'AB-7']);
    assert.match(findings[0]!.detail, /applicationGateways \(agw-test\)/);
    assert.match(findings[1]!.detail, /alr-202.*ag-missing/);
    assert.match(findings[2]!.detail, /alr-202.*vm-disk\.md.*alr-203.*no runbook/);
    assert.match(findings[3]!.detail, /oncall-at-mock-company.*ag-finance has no receiver/);
    assert.match(findings[4]!.detail, /no alert at 80 percent.*ag-nobody/);
    assert.match(findings[5]!.detail, /vm-test-dev-2/);
    assert.match(findings[6]!.detail, /vm-test-dev has no auto-shutdown.*"7pm"/);
  });
  test('uses mock names and the visible text avoids the words the portfolio does not use', () => {
    for (const f of ['examples/flawed/resources.json', 'data/resources.json', 'data/alert-rules.json']) assert.doesNotMatch(read(f), /made up|made-up|invented|seeded|planted/i, f);
  });
});
