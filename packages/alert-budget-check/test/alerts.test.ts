import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { checkConfig, ConfigError, loadModel, RULES } from '../src/alerts.ts';
import { byId, changed, changedDir, DATA, failedIds, findingsFor, real } from './helpers.ts';

describe('loading the files', () => {
  test('a missing file is an error that names the file and the folder', () => {
    const dir = changedDir(() => {});
    fs.rmSync(path.join(dir, 'budgets.json'));
    assert.throws(() => loadModel(dir), (e: Error) => e instanceof ConfigError && /cannot read budgets\.json/.test(e.message));
  });
  test('bad JSON, a non-object and a missing list are errors that name the file', () => {
    const dir = changedDir(() => {});
    fs.writeFileSync(path.join(dir, 'budgets.json'), '{');
    assert.throws(() => loadModel(dir), /budgets\.json: not valid JSON/);
    fs.writeFileSync(path.join(dir, 'budgets.json'), '[]');
    assert.throws(() => loadModel(dir), /budgets\.json: the top level must be an object/);
    fs.writeFileSync(path.join(dir, 'budgets.json'), '{}');
    assert.throws(() => loadModel(dir), /budgets\.json: no budgets list/);
  });
  test('a resource with no name or type is an error', () => {
    assert.throws(() => findingsFor(changedDir((f) => { f['resources.json'].resources.push({ name: 'x' }); })), /resource 7 needs a name and a type/);
  });
  test('tag names are read without regard to capitals', () => {
    const f = changed((x) => { x['resources.json'].resources[0].tags = { 'Cost-Center': 'cc-1' }; });
    assert.equal(byId(f, 'AB-6').pass, true);
  });
  test('the required tag defaults to cost-center', () => {
    assert.equal(loadModel(changedDir((f) => { delete f['resources.json'].requiredTag; })).requiredTag, 'cost-center');
  });
});

describe('the rule list', () => {
  test('has seven rules AB-1 to AB-7 and every finding carries its rule', () => {
    assert.deepEqual(RULES.map((r) => r.id), ['AB-1', 'AB-2', 'AB-3', 'AB-4', 'AB-5', 'AB-6', 'AB-7']);
    assert.deepEqual(findingsFor(DATA).map((f) => f.id), RULES.map((r) => r.id));
  });
  test('the real files pass all seven', () => {
    for (const f of findingsFor(DATA)) assert.ok(f.pass, `${f.id}: ${f.detail}`);
  });
  test('the same files always give the same findings, and the file system is the only thing read', () => {
    assert.deepEqual(findingsFor(DATA), findingsFor(DATA));
    assert.equal(checkConfig(real(), () => true).every((f) => f.pass), true);
  });
});

describe('AB-1 every resource type has an alert', () => {
  test('a new resource type with no alert fails and names the resource', () => {
    const f = changed((x) => { x['resources.json'].resources.push({ name: 'redis-desk', type: 'Microsoft.Cache/Redis', environment: 'prod', tags: { 'cost-center': 'cc-1' } }); });
    assert.deepEqual(failedIds(f), ['AB-1']);
    assert.match(byId(f, 'AB-1').detail, /Microsoft\.Cache\/Redis \(redis-desk\) has no alert rule/);
  });
  test('removing the only alert for a type fails', () => {
    const f = changed((x) => { x['alert-rules.json'].alertRules = x['alert-rules.json'].alertRules.filter((a: any) => a.id !== 'alr-sql-dtu'); }); // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.deepEqual(failedIds(f), ['AB-1']);
    assert.match(byId(f, 'AB-1').detail, /Microsoft\.Sql\/servers\/databases \(sql-desk-prod\)/);
  });
  test('type names match without regard to capitals', () => {
    const f = changed((x) => { x['alert-rules.json'].alertRules[0].targetType = 'MICROSOFT.COMPUTE/VIRTUALMACHINES'; });
    assert.equal(byId(f, 'AB-1').pass, true);
  });
  test('two resources of one type need one alert, and both are named when it is missing', () => {
    const f = changed((x) => { x['alert-rules.json'].alertRules.shift(); });
    assert.match(byId(f, 'AB-1').detail, /\(vm-desk-dev, vm-desk-prod\)/);
  });
});

describe('AB-2 every alert has an action group', () => {
  test('an unknown action group fails and names the alert', () => {
    const f = changed((x) => { x['alert-rules.json'].alertRules[0].actionGroup = 'ag-nobody'; });
    assert.deepEqual(failedIds(f), ['AB-2']);
    assert.match(byId(f, 'AB-2').detail, /alr-vm-cpu .* names the action group ag-nobody, which does not exist/);
  });
  test('an alert with no action group fails', () => {
    const f = changed((x) => { x['alert-rules.json'].alertRules[1].actionGroup = ''; });
    assert.match(byId(f, 'AB-2').detail, /alr-sql-dtu .* names no action group/);
  });
  test('names match without regard to capitals', () => {
    assert.equal(byId(changed((x) => { x['alert-rules.json'].alertRules[0].actionGroup = 'AG-ONCALL'; }), 'AB-2').pass, true);
  });
});

describe('AB-3 every alert has a runbook', () => {
  test('no runbook fails', () => {
    const f = changed((x) => { delete x['alert-rules.json'].alertRules[2].runbook; });
    assert.deepEqual(failedIds(f), ['AB-3']);
    assert.match(byId(f, 'AB-3').detail, /alr-storage-avail .* has no runbook/);
  });
  test('a runbook path that is not a file fails', () => {
    const f = changed((x) => { x['alert-rules.json'].alertRules[2].runbook = 'runbooks/missing.md'; });
    assert.match(byId(f, 'AB-3').detail, /points at runbooks\/missing\.md, which is not a file/);
  });
  test('a folder is not a runbook', () => {
    assert.match(byId(changed((x) => { x['alert-rules.json'].alertRules[2].runbook = 'runbooks'; }), 'AB-3').detail, /which is not a file/);
  });
  test('a path that climbs out of the folder is not accepted, even when the file is there', () => {
    const outside = path.join(os.tmpdir(), 'alert-escape.md');
    fs.writeFileSync(outside, '# outside');
    const f = changed((x) => { x['alert-rules.json'].alertRules[2].runbook = '../alert-escape.md'; });
    assert.match(byId(f, 'AB-3').detail, /which is not a file/);
  });
  test('a web link is accepted as given', () => {
    assert.equal(byId(changed((x) => { x['alert-rules.json'].alertRules[2].runbook = 'https://wiki.mock-company.example/runbooks/storage'; }), 'AB-3').pass, true);
  });
  test('every real runbook file says when it fires', () => {
    for (const a of real().alertRules) assert.match(fs.readFileSync(path.join(DATA, a.runbook), 'utf8'), /\*\*When it fires:\*\*/, a.runbook);
  });
});

describe('AB-4 action groups', () => {
  test('a group with no receiver fails', () => {
    const f = changed((x) => { x['action-groups.json'].actionGroups[2].receivers = []; });
    assert.deepEqual(failedIds(f), ['AB-4']);
    assert.match(byId(f, 'AB-4').detail, /ag-finance has no receiver/);
  });
  test('an email, phone or web address that does not look right fails, with the right article', () => {
    assert.match(byId(changed((x) => { x['action-groups.json'].actionGroups[1].receivers[0].target = 'security-at-example'; }), 'AB-4').detail, /ag-security has an email receiver that does not look valid/);
    assert.match(byId(changed((x) => { x['action-groups.json'].actionGroups[0].receivers[1].target = 'call me'; }), 'AB-4').detail, /ag-oncall has a sms receiver/);
    assert.match(byId(changed((x) => { x['action-groups.json'].actionGroups[1].receivers[0] = { type: 'webhook', target: 'http://x.example/hook' }; }), 'AB-4').detail, /a webhook receiver/);
  });
  test('an https webhook passes, and an unknown receiver type fails', () => {
    assert.equal(byId(changed((x) => { x['action-groups.json'].actionGroups[1].receivers[0] = { type: 'webhook', target: 'https://x.example/hook' }; }), 'AB-4').pass, true);
    assert.match(byId(changed((x) => { x['action-groups.json'].actionGroups[1].receivers[0] = { type: 'pigeon', target: 'roof' }; }), 'AB-4').detail, /receiver of the type "pigeon", which is not supported/);
  });
  test('the same group listed twice is reported', () => {
    const f = changed((x) => { x['action-groups.json'].actionGroups.push({ name: 'AG-Oncall', receivers: [{ type: 'email', target: 'a@b.example' }] }); });
    assert.match(byId(f, 'AB-4').detail, /AG-Oncall is listed more than once/);
  });
});

describe('AB-5 budget alerts', () => {
  test('a missing 80 percent alert fails and says which', () => {
    const f = changed((x) => { x['budgets.json'].budgets[0].notifications.splice(1, 1); });
    assert.deepEqual(failedIds(f), ['AB-5']);
    assert.match(byId(f, 'AB-5').detail, /budget-sub-monthly has no alert at 80 percent/);
  });
  test('all three missing are listed together', () => {
    const f = changed((x) => { x['budgets.json'].budgets[0].notifications = []; });
    assert.match(byId(f, 'AB-5').detail, /no alert at 50, 80, 100 percent/);
  });
  test('an alert at 75 instead of 80 does not count', () => {
    const f = changed((x) => { x['budgets.json'].budgets[0].notifications[1].threshold = 75; });
    assert.match(byId(f, 'AB-5').detail, /no alert at 80 percent/);
  });
  test('extra thresholds such as 90 are allowed', () => {
    assert.equal(byId(changed((x) => { x['budgets.json'].budgets[0].notifications.push({ threshold: 90, type: 'Actual', actionGroup: 'ag-oncall' }); }), 'AB-5').pass, true);
  });
  test('a notification that names an unknown action group fails', () => {
    const f = changed((x) => { x['budgets.json'].budgets[0].notifications[0].actionGroup = 'ag-ghost'; });
    assert.match(byId(f, 'AB-5').detail, /at 50 percent names ag-ghost, which does not exist/);
  });
  test('no budget at all fails, and so does an amount of zero', () => {
    assert.match(byId(changed((x) => { x['budgets.json'].budgets = []; }), 'AB-5').detail, /no budget is defined/);
    assert.match(byId(changed((x) => { x['budgets.json'].budgets[0].amount = 0; }), 'AB-5').detail, /no amount above zero/);
  });
});

describe('AB-5 notification types', () => {
  test('a notification with no type, or an unknown type, does not count toward a threshold', () => {
    const f = changed((x) => { x['budgets.json'].budgets[0].notifications[2].type = ''; });
    assert.match(byId(f, 'AB-5').detail, /no alert at 100 percent/);
    assert.match(byId(f, 'AB-5').detail, /at 100 percent has the type "", which must be Actual or Forecasted/);
  });
  test('Actual and Forecasted both count, in any capitals', () => {
    assert.equal(byId(changed((x) => { x['budgets.json'].budgets[0].notifications[0].type = 'FORECASTED'; x['budgets.json'].budgets[0].notifications[1].type = 'actual'; }), 'AB-5').pass, true);
  });
});

describe('AB-1 type names', () => {
  test('two resources whose types differ only in capitals count as one type', () => {
    const f = changed((x) => { x['resources.json'].resources.push({ name: 'vm-extra', type: 'microsoft.compute/virtualmachines', environment: 'prod', tags: { 'cost-center': 'cc-1' } }); });
    assert.equal(byId(f, 'AB-1').pass, true);
    assert.match(byId(f, 'AB-1').detail, /5 resource types in use/);
  });
});

describe('AB-6 the cost tag', () => {
  test('a resource with no tag fails and names it', () => {
    const f = changed((x) => { delete x['resources.json'].resources[3].tags['cost-center']; });
    assert.deepEqual(failedIds(f), ['AB-6']);
    assert.match(byId(f, 'AB-6').detail, /stdeskprod has no cost-center tag value/);
  });
  test('an empty or blank value fails', () => {
    assert.match(byId(changed((x) => { x['resources.json'].resources[0].tags['cost-center'] = '  '; }), 'AB-6').detail, /vm-desk-dev/);
  });
  test('the file can name a different required tag', () => {
    const f = changed((x) => { x['resources.json'].requiredTag = 'project'; });
    assert.match(byId(f, 'AB-6').detail, /vm-desk-dev has no project tag value/);
  });
});

describe('AB-7 dev auto-shutdown', () => {
  test('a dev virtual machine with no auto-shutdown fails', () => {
    const f = changed((x) => { delete x['resources.json'].resources[0].autoShutdown; });
    assert.deepEqual(failedIds(f), ['AB-7']);
    assert.match(byId(f, 'AB-7').detail, /vm-desk-dev has no auto-shutdown/);
  });
  test('a time that is not HH:MM fails; 00:00 and 23:59 pass; 24:00 fails', () => {
    for (const bad of ['7pm', '19:60', '24:00', '9:00', '']) assert.match(byId(changed((x) => { x['resources.json'].resources[0].autoShutdown.time = bad; }), 'AB-7').detail, /not HH:MM/, bad);
    for (const ok of ['00:00', '23:59', '19:00']) assert.equal(byId(changed((x) => { x['resources.json'].resources[0].autoShutdown.time = ok; }), 'AB-7').pass, true, ok);
  });
  test('a time with no time zone fails', () => {
    assert.match(byId(changed((x) => { x['resources.json'].resources[0].autoShutdown.timeZone = ''; }), 'AB-7').detail, /no time zone/);
  });
  test('production machines are not asked for a shutdown, and a non-VM dev resource is not either', () => {
    assert.equal(byId(findingsFor(DATA), 'AB-7').pass, true);
    const f = changed((x) => { x['resources.json'].resources[2].environment = 'dev'; });
    assert.equal(byId(f, 'AB-7').pass, true);
  });
  test('the environment is read without regard to capitals', () => {
    const f = changed((x) => { x['resources.json'].resources[1].environment = 'DEV'; });
    assert.match(byId(f, 'AB-7').detail, /vm-desk-prod has no auto-shutdown/);
  });
  test('with no dev machines the pass message says so', () => {
    assert.match(byId(changed((x) => { x['resources.json'].resources[0].environment = 'test'; }), 'AB-7').detail, /no dev virtual machines/);
  });
});
