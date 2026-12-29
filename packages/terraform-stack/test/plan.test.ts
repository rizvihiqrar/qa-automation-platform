import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CREATE_BUDGET, checkPlan, imageProblem, parsePlan, permission, PlanError, portOpenToAll, RULES } from '../src/plan.ts';
import { byId, changed, failedIds, fixture } from './helpers.ts';

describe('the rule list', () => {
  test('has eight rules TF-1 to TF-8 and every finding carries its rule', () => {
    assert.deepEqual(RULES.map((r) => r.id), Array.from({ length: 8 }, (_, i) => `TF-${i + 1}`));
    assert.deepEqual(checkPlan(fixture('clean')).map((f) => f.id), RULES.map((r) => r.id));
  });
  test('the clean plan passes all eight', () => {
    for (const f of checkPlan(fixture('clean'))) assert.ok(f.pass, `${f.id}: ${f.detail}`);
  });
});

describe('reading a plan', () => {
  test('text that is not JSON is an error that says what to run', () => {
    assert.throws(() => parsePlan('{nope'), (e: Error) => e instanceof PlanError && /terraform show -json/.test(e.message));
  });
  test('JSON that is not a plan is an error', () => {
    assert.throws(() => parsePlan('{"a":1}'), /not a plan/);
    assert.throws(() => parsePlan('[]'), /not a plan/);
  });
  test('the plan fixtures are what terraform show -json writes', () => {
    for (const n of ['clean', 'destroy', 'seeded']) assert.ok(fixture(n).format_version && fixture(n).planned_values, n);
  });
});

describe('helpers', () => {
  test('imageProblem: latest, no tag and a bare registry port fail; a tag or a digest passes', () => {
    assert.match(imageProblem('a:latest')!, /latest/);
    assert.match(imageProblem('a')!, /no tag/);
    assert.match(imageProblem('registry:5000/a')!, /no tag/);
    assert.equal(imageProblem('a:1.0.0'), null);
    assert.equal(imageProblem('a@sha256:' + 'b'.repeat(64)), null);
  });
  test('permission reads octal and treats anything odd as fully open', () => {
    assert.equal(permission('0644'), 0o644);
    assert.equal(permission('600'), 0o600);
    assert.equal(permission('rw-r--r--'), 0o777);
    assert.equal(permission(undefined), 0o777);
    assert.equal(permission('0899'), 0o777);
  });
});

describe('TF-1 providers', () => {
  test('a provider without a version constraint fails and names it', () => {
    const plan = changed(({ plan: p }) => { delete p.configuration.provider_config.random.version_constraint; });
    assert.deepEqual(failedIds(plan), ['TF-1']);
    assert.match(byId(checkPlan(plan), 'TF-1').detail, /provider random/);
  });
  test('an empty constraint fails too', () => {
    assert.deepEqual(failedIds(changed(({ plan }) => { plan.configuration.provider_config.local.version_constraint = ''; })), ['TF-1']);
  });
});

describe('TF-2 deletes and replaces', () => {
  test('a delete fails and says deleted', () => {
    const plan = changed(({ changes }) => { changes[0]!.change.actions = ['delete']; });
    assert.deepEqual(failedIds(plan), ['TF-2']);
    assert.match(byId(checkPlan(plan), 'TF-2').detail, /would be deleted/);
  });
  test('delete then create is a replace and says replaced', () => {
    const plan = changed(({ changes }) => { changes[0]!.change.actions = ['delete', 'create']; });
    assert.match(byId(checkPlan(plan), 'TF-2').detail, /would be replaced/);
  });
  test('an update in place and a no-op pass', () => {
    assert.deepEqual(failedIds(changed(({ changes }) => { changes[0]!.change.actions = ['update']; changes[1]!.change.actions = ['no-op']; })), []);
  });
  test('the destroy plan fails only TF-2 and lists every resource', () => {
    const f = checkPlan(fixture('destroy'));
    assert.deepEqual(f.filter((x) => !x.pass).map((x) => x.id), ['TF-2']);
    assert.equal((byId(f, 'TF-2').detail.match(/would be deleted/g) ?? []).length, 8);
  });
});

describe('TF-2 drift', () => {
  test('a resource changed outside Terraform fails and says so', () => {
    const plan = changed(({ plan: p }) => { p.resource_drift = [{ address: 'local_file.compose["dev"]', change: { actions: ['delete'] } }]; });
    assert.deepEqual(failedIds(plan), ['TF-2']);
    assert.match(byId(checkPlan(plan), 'TF-2').detail, /local_file\.compose\["dev"\] was changed outside Terraform/);
  });
  test('an update seen at refresh time is drift too, and a no-op is not', () => {
    assert.deepEqual(failedIds(changed(({ plan: p }) => { p.resource_drift = [{ address: 'x.y', change: { actions: ['update'] } }]; })), ['TF-2']);
    assert.deepEqual(failedIds(changed(({ plan: p }) => { p.resource_drift = [{ address: 'x.y', change: { actions: ['no-op'] } }]; })), []);
  });
});

describe('TF-3 image and ports', () => {
  test('latest fails', () => {
    assert.deepEqual(failedIds(changed(({ setCompose }) => setCompose('dev', (s) => { s.image = 'desk-queue:latest'; }))), ['TF-3']);
  });
  test('a port on every interface fails, with or without 0.0.0.0', () => {
    for (const port of ['0.0.0.0:8080:8080', '8080:8080']) {
      const plan = changed(({ setCompose }) => setCompose('staging', (s) => { s.ports = [port]; }));
      assert.deepEqual(failedIds(plan), ['TF-3'], port);
    }
  });
  test('the finding names the file and service', () => {
    const plan = changed(({ setCompose }) => setCompose('dev', (s) => { s.image = 'desk-queue'; }));
    assert.match(byId(checkPlan(plan), 'TF-3').detail, /local_file\.compose\["dev"\] service desk-queue: desk-queue has no tag/);
  });
  test('content that is not YAML is reported, not thrown', () => {
    const plan = changed(({ compose }) => { compose('dev').values.content = 'a: [unclosed'; });
    assert.match(byId(checkPlan(plan), 'TF-3').detail, /not valid YAML/);
  });
});

describe('TF-4 service hygiene', () => {
  const missing: Array<[string, (s: any) => void, RegExp]> = [ // eslint-disable-line @typescript-eslint/no-explicit-any
    ['health check', (s) => { delete s.healthcheck; }, /no healthcheck/],
    ['memory limit', (s) => { delete s.mem_limit; }, /no mem_limit/],
    ['read-only disk', (s) => { s.read_only = false; }, /read_only/],
    ['user', (s) => { delete s.user; }, /runs as root/],
  ];
  test('no health check, memory limit, read-only disk or user fails TF-4 only, and the finding says which', () => {
    for (const [name, edit, re] of missing) {
      const plan = changed(({ setCompose }) => setCompose('dev', edit));
      assert.deepEqual(failedIds(plan), ['TF-4'], name);
      assert.match(byId(checkPlan(plan), 'TF-4').detail, re, name);
    }
  });
  test('user 0, root and root:root all count as root', () => {
    for (const user of ['0', 'root', '0:0', 'root:root']) assert.deepEqual(failedIds(changed(({ setCompose }) => setCompose('dev', (s) => { s.user = user; }))), ['TF-4'], user);
  });
  test('user 1000:1000 passes', () => {
    assert.deepEqual(failedIds(changed(({ setCompose }) => setCompose('dev', (s) => { s.user = '1000:1000'; }))), []);
  });
});

describe('TF-5 files and secrets', () => {
  test('a plain file open to everyone fails', () => {
    const plan = changed(({ resources }) => { resources.find((r) => r.name === 'settings')!.values.file_permission = '0777'; });
    assert.deepEqual(failedIds(plan), ['TF-5']);
    assert.match(byId(checkPlan(plan), 'TF-5').detail, /0777/);
  });
  test('0644 and 0600 on a plain file pass; 0666 fails', () => {
    assert.deepEqual(failedIds(changed(({ resources }) => { resources.find((r) => r.name === 'settings')!.values.file_permission = '0600'; })), []);
    assert.deepEqual(failedIds(changed(({ resources }) => { resources.find((r) => r.name === 'settings')!.values.file_permission = '0666'; })), ['TF-5']);
  });
  test('a secret in a plain file fails and the finding does not print the value', () => {
    const plan = changed(({ resources }) => { resources.find((r) => r.name === 'settings')!.values.content = 'DB_PASSWORD=hunter2\n'; });
    assert.deepEqual(failedIds(plan), ['TF-5']);
    assert.doesNotMatch(byId(checkPlan(plan), 'TF-5').detail, /hunter2/);
  });
  test('names such as API_KEY and PRIVATE_KEY and a prefix like APP_TOKEN are caught', () => {
    for (const line of ['API_KEY=x', 'MY_PRIVATE_KEY=x', 'APP_TOKEN=x', 'db_secret=x']) {
      const plan = changed(({ resources }) => { resources.find((r) => r.name === 'settings')!.values.content = `PORT=8080\n${line}\n`; });
      assert.equal(byId(checkPlan(plan), 'TF-5').pass, false, line);
    }
  });
  test('a sensitive file readable by group or others fails', () => {
    for (const mode of ['0640', '0604', '0644']) {
      const plan = changed(({ resources }) => { resources.find((r) => r.type === 'local_sensitive_file')!.values.file_permission = mode; });
      assert.deepEqual(failedIds(plan), ['TF-5'], mode);
    }
  });
  test('0400 and 0600 on a sensitive file pass', () => {
    for (const mode of ['0400', '0600']) assert.deepEqual(failedIds(changed(({ resources }) => { resources.find((r) => r.type === 'local_sensitive_file')!.values.file_permission = mode; })), [], mode);
  });
});

describe('TF-3 and TF-5 review fixes', () => {
  test('the long port form with a loopback host_ip passes, without one it fails with a readable label', () => {
    assert.deepEqual(failedIds(changed(({ setCompose }) => setCompose('dev', (s) => { s.ports = [{ target: 8080, published: 18080, host_ip: '127.0.0.1' }]; }))), []);
    const plan = changed(({ setCompose }) => setCompose('dev', (s) => { s.ports = [{ target: 8080, published: 18080 }]; }));
    assert.match(byId(checkPlan(plan), 'TF-3').detail, /port 18080:8080 is open on every network interface/);
  });
  test('[::1] and localhost count as loopback; a bare port number does not', () => {
    for (const port of ['[::1]:18080:8080', 'localhost:18080:8080']) assert.deepEqual(failedIds(changed(({ setCompose }) => setCompose('dev', (s) => { s.ports = [port]; }))), [], port);
    assert.deepEqual(failedIds(changed(({ setCompose }) => setCompose('dev', (s) => { s.ports = ['8080']; }))), ['TF-3']);
    assert.equal(portOpenToAll('192.168.1.5:18080:8080'), '192.168.1.5:18080:8080');
  });
  test('a secret in a compose environment list or map fails TF-5 without printing the value', () => {
    for (const env of [['DB_PASSWORD=hunter2'], { DB_PASSWORD: 'hunter2' }]) {
      const plan = changed(({ setCompose }) => setCompose('dev', (s) => { s.environment = env; }));
      assert.deepEqual(failedIds(plan), ['TF-5']);
      assert.match(byId(checkPlan(plan), 'TF-5').detail, /environment DB_PASSWORD/);
      assert.doesNotMatch(byId(checkPlan(plan), 'TF-5').detail, /hunter2/);
    }
  });
  test('a compose environment with only plain settings, or an empty secret, passes', () => {
    assert.deepEqual(failedIds(changed(({ setCompose }) => setCompose('dev', (s) => { s.environment = ['PORT=8080', 'DB_PASSWORD=']; }))), []);
  });
  test('YAML list and key forms of a secret in a plain file are caught', () => {
    for (const line of ['- DB_PASSWORD=x', '  api_token: abc', '"APP_SECRET": "x"']) {
      const plan = changed(({ resources }) => { resources.find((r) => r.name === 'settings')!.values.content = `PORT=8080\n${line}\n`; });
      assert.equal(byId(checkPlan(plan), 'TF-5').pass, false, line);
    }
  });
  test('a plan with no compose file or no environment passes but says there is nothing to check', () => {
    const plan = changed(({ resources }) => { resources.length = 0; });
    assert.match(byId(checkPlan(plan), 'TF-3').detail, /nothing to check/);
    assert.match(byId(checkPlan(plan), 'TF-7').detail, /nothing to check/);
  });
});

describe('TF-6 secret variables', () => {
  test('a default fails', () => {
    const plan = changed(({ plan: p }) => { p.configuration.root_module.variables.db_password = { default: 'x', sensitive: true }; });
    assert.match(byId(checkPlan(plan), 'TF-6').detail, /variable db_password has a default/);
    assert.doesNotMatch(byId(checkPlan(plan), 'TF-6').detail, /not sensitive/);
  });
  test('not sensitive fails', () => {
    const plan = changed(({ plan: p }) => { p.configuration.root_module.variables.api_token = {}; });
    assert.match(byId(checkPlan(plan), 'TF-6').detail, /api_token is not sensitive/);
  });
  test('sensitive with no default passes, and a plain variable is left alone', () => {
    assert.deepEqual(failedIds(changed(({ plan: p }) => { p.configuration.root_module.variables.db_password = { sensitive: true }; })), []);
    assert.deepEqual(failedIds(changed(({ plan: p }) => { p.configuration.root_module.variables.region = { default: 'x' }; })), []);
  });
});

describe('TF-7 parity', () => {
  test('an extra resource in one environment fails and says which', () => {
    const plan = changed(({ resources }) => { resources.push({ address: 'local_file.notes["dev"]', type: 'local_file', name: 'notes', index: 'dev', values: { file_permission: '0644', content: 'x', filename: './out/dev/notes.txt' } }); });
    assert.deepEqual(failedIds(plan), ['TF-7']);
    assert.match(byId(checkPlan(plan), 'TF-7').detail, /environment (dev|staging) has .*, the others have /);
    assert.match(byId(checkPlan(plan), 'TF-7').detail, /local_file\.notes/);
  });
  test('a missing resource in one environment fails', () => {
    const plan = changed(({ resources }) => { resources.splice(resources.findIndex((r) => r.name === 'secrets' && r.index === 'staging'), 1); });
    assert.match(byId(checkPlan(plan), 'TF-7').detail, /environment staging has/);
  });
  test('resources with no index are not part of any environment', () => {
    const plan = changed(({ resources }) => { resources.push({ address: 'local_file.readme', type: 'local_file', name: 'readme', values: { file_permission: '0644', content: 'x' } }); });
    assert.deepEqual(failedIds(plan), []);
  });
  test('the real stack has two environments of four resources each', () => {
    assert.match(byId(checkPlan(fixture('clean')), 'TF-7').detail, /^2 environments/);
  });
});

describe('TF-8 budget', () => {
  test(`more than ${CREATE_BUDGET} creates fails and says how many`, () => {
    const plan = changed(({ changes }) => { for (let i = 0; i < 3; i += 1) changes.push({ address: `x.y${i}`, change: { actions: ['create'] } }); });
    assert.deepEqual(failedIds(plan), ['TF-8']);
    assert.match(byId(checkPlan(plan), 'TF-8').detail, /11 resources would be created/);
  });
  test('exactly the budget passes', () => {
    assert.deepEqual(failedIds(changed(({ changes }) => { for (let i = 0; i < 2; i += 1) changes.push({ address: `x.y${i}`, change: { actions: ['create'] } }); })), []);
  });
});

describe('the seeded plan', () => {
  test('fails exactly seven rules and keeps TF-2', () => {
    assert.deepEqual(checkPlan(fixture('seeded')).filter((f) => !f.pass).map((f) => f.id), ['TF-1', 'TF-3', 'TF-4', 'TF-5', 'TF-6', 'TF-7', 'TF-8']);
    assert.equal(byId(checkPlan(fixture('seeded')), 'TF-2').pass, true);
  });
});
