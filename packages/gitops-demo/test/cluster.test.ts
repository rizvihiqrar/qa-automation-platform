import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { run } from '../src/cli.ts';
import { readLive } from '../src/cluster.ts';
import { compare } from '../src/sync.ts';
import { sleep } from '../src/kube.ts';
import { makeDrift, missingTools, NS, proxyHealth, readyCopies, replicasWanted, startLab, waitForCopies, type Lab } from '../src/lab.ts';
import { PKG } from '../src/paths.ts';
import { desired, REPO } from './helpers.ts';

// These tests start a real one-node kind cluster, load the Desk Queue image and run the sync command against it.
// They are skipped, with a message, when Docker, kind or kubectl is missing.
const missing = missingTools();
const skip = missing.length === 0 ? false : `needs ${missing.join(', ')}`;

// A skipped test counts as a pass, so in CI a missing tool is a failure instead: the job cannot go green without a cluster.
if (skip !== false && process.env.CI) {
  test('the tools the cluster tests need are installed (required in CI)', () => {
    assert.fail(`${skip}; the cluster tests cannot be skipped in CI`);
  });
}

const git = (cwd: string, args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

describe('the sync loop on a real kind cluster', { skip }, () => {
  let lab: Lab;
  const sync = (extra: string[] = [], dir = REPO) => run(['--kubeconfig', lab.kubeconfig, '--dir', dir, ...extra], PKG);

  before(() => {
    lab = startLab('gd-test');
  });
  after(() => lab?.stop());

  test('an empty cluster is OutOfSync: everything in Git is missing', async () => {
    const r = await sync();
    assert.equal(r.code, 1);
    assert.match(r.out, /FAIL GD-1.*Namespace\/desk-gitops is in Git but not in the cluster/);
    assert.match(r.out, /Application desk-queue: OutOfSync/);
  });
  test('--heal makes the first sync: it applies Git, waits for ready copies and ends Synced and Healthy', async () => {
    const r = await sync(['--heal']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Found 4 differences, then applied what Git says\./);
    assert.match(r.out, /Application desk-queue: Synced, Healthy/);
    assert.equal(readyCopies(lab), 2);
    assert.match(proxyHealth(lab), /"status":"ok"/);
  });
  test('the real cluster matches the saved one that the offline tests read', async () => {
    const live = readLive({ kubeconfig: lab.kubeconfig }, desired());
    assert.deepEqual(compare(desired(), live), []);
    const saved = JSON.parse(fs.readFileSync(path.join(PKG, 'fixtures', 'live-synced.json'), 'utf8')) as { items: unknown[] };
    assert.equal(live.length, saved.items.length);
    assert.deepEqual(compare(desired(), saved.items as never), []);
  });
  test('a second sync finds nothing to do and changes nothing', async () => {
    const before = lab.kubectl(['get', 'deploy', 'desk-queue', '-n', NS, '-o', 'jsonpath={.metadata.generation}']).out;
    const r = await sync(['--heal']);
    assert.equal(r.code, 0);
    assert.ok(!r.out.includes('Found'));
    assert.equal(lab.kubectl(['get', 'deploy', 'desk-queue', '-n', NS, '-o', 'jsonpath={.metadata.generation}']).out, before);
  });
  test('scaling by hand is caught, named, and healed back to two copies', async () => {
    assert.equal(lab.kubectl(['scale', 'deployment/desk-queue', '--replicas=5', '-n', NS]).code, 0);
    const found = await sync();
    assert.equal(found.code, 1);
    assert.match(found.out, /spec\.replicas: is 5, Git says 2/);
    const healed = await sync(['--heal']);
    assert.equal(healed.code, 0, healed.out);
    await waitForCopies(lab, 2);
    assert.equal(replicasWanted(lab), '2');
  });
  test('an image changed by hand is caught and put back, and the old copies keep serving meanwhile', async () => {
    assert.equal(lab.kubectl(['set', 'image', 'deployment/desk-queue', 'desk-queue=desk-queue:2.0.0', '-n', NS]).code, 0);
    assert.match((await sync()).out, /image: is "desk-queue:2\.0\.0", Git says "desk-queue:1\.0\.0"/);
    assert.match(proxyHealth(lab), /"status":"ok"/);
    assert.equal((await sync(['--heal'])).code, 0);
    await waitForCopies(lab, 2);
    assert.equal(lab.kubectl(['get', 'deploy', 'desk-queue', '-n', NS, '-o', 'jsonpath={.spec.template.spec.containers[0].image}']).out, 'desk-queue:1.0.0');
  });
  test('a Service deleted by hand comes back', async () => {
    assert.equal(lab.kubectl(['delete', 'service', 'desk-queue', '-n', NS]).code, 0);
    assert.match((await sync()).out, /Service\/desk-queue is in Git but not in the cluster/);
    assert.equal((await sync(['--heal'])).code, 0);
    assert.match(proxyHealth(lab), /"status":"ok"/);
  });
  test('a port added to the Service by hand is caught, and the Service is replaced with its address kept', async () => {
    const address = lab.kubectl(['get', 'service', 'desk-queue', '-n', NS, '-o', 'jsonpath={.spec.clusterIP}']).out;
    const patch = '[{"op":"add","path":"/spec/ports/-","value":{"name":"debug","port":9090,"targetPort":"http"}}]';
    assert.equal(lab.kubectl(['patch', 'service', 'desk-queue', '-n', NS, '--type=json', '-p', patch]).code, 0);
    assert.match((await sync()).out, /ports\[debug\]: is in the cluster, Git does not list it/);
    const healed = await sync(['--heal']);
    assert.equal(healed.code, 0, healed.out);
    assert.match(healed.out, /replaced Service\/desk-queue/);
    assert.equal(lab.kubectl(['get', 'service', 'desk-queue', '-n', NS, '-o', 'jsonpath={.spec.clusterIP}']).out, address);
    assert.ok(!lab.kubectl(['get', 'service', 'desk-queue', '-n', NS, '-o', 'jsonpath={.spec.ports[*].name}']).out.includes('debug'));
  });
  test('a Secret in Git is reported and never sent to the cluster, even with --heal', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-secret-'));
    for (const f of fs.readdirSync(REPO)) fs.copyFileSync(path.join(REPO, f), path.join(dir, f));
    fs.writeFileSync(path.join(dir, '40-secret.yaml'), `apiVersion: v1\nkind: Secret\nmetadata:\n  name: db\n  namespace: ${NS}\nstringData:\n  password: hunter2\n`);
    assert.equal(lab.kubectl(['scale', 'deployment/desk-queue', '--replicas=3', '-n', NS]).code, 0); // a heal only runs when something differs
    const r = await sync(['--heal'], dir);
    assert.equal(r.code, 1);
    await waitForCopies(lab, 2);
    assert.match(r.out, /skipped Secret\/db \(GD-5\)/);
    assert.match(r.out, /FAIL GD-5/);
    assert.notEqual(lab.kubectl(['get', 'secret', 'db', '-n', NS]).code, 0);
  });
  test('a stray managed object is deleted, and an object nobody marked is left alone', async () => {
    const make = (name: string, labels: string): string => ['apiVersion: v1', 'kind: ConfigMap', 'metadata:', `  name: ${name}`, `  namespace: ${NS}`, ...(labels === '' ? [] : ['  labels:', `    ${labels}`]), 'data:', '  a: b', ''].join('\n');
    assert.equal(lab.kubectl(['apply', '-f', '-'], 60000, make('stray', 'gitops-demo/managed: "true"')).code, 0);
    assert.equal(lab.kubectl(['apply', '-f', '-'], 60000, make('bystander', '')).code, 0);
    const found = await sync();
    assert.match(found.out, /ConfigMap\/stray is in the cluster, marked as managed, but not in Git/);
    assert.ok(!found.out.includes('bystander'));
    const healed = await sync(['--heal']);
    assert.match(healed.out, /deleted ConfigMap\/stray/);
    assert.notEqual(lab.kubectl(['get', 'configmap', 'stray', '-n', NS]).code, 0);
    assert.equal(lab.kubectl(['get', 'configmap', 'bystander', '-n', NS]).code, 0);
  });
  test('an environment variable added by hand is caught, and the Deployment is replaced to remove it', async () => {
    assert.equal(lab.kubectl(['set', 'env', 'deployment/desk-queue', 'EXTRA=1', '-n', NS]).code, 0);
    assert.match((await sync()).out, /env\[EXTRA\]: is in the cluster, Git does not list it/);
    const healed = await sync(['--heal']);
    assert.match(healed.out, /replaced Deployment\/desk-queue/);
    assert.equal(healed.code, 0, healed.out);
    await waitForCopies(lab, 2);
    assert.ok(!lab.kubectl(['get', 'deploy', 'desk-queue', '-n', NS, '-o', 'jsonpath={.spec.template.spec.containers[0].env[*].name}']).out.includes('EXTRA'));
  });
  test('all five drifts at once match what the offline tests read, and one heal clears them', async () => {
    makeDrift(lab);
    const live = readLive({ kubeconfig: lab.kubeconfig }, desired());
    const key = (f: { type: string; detail: string }): string => `${f.type} ${f.detail}`;
    const saved = JSON.parse(fs.readFileSync(path.join(PKG, 'fixtures', 'live-drifted.json'), 'utf8')) as { items: never[] };
    assert.deepEqual(compare(desired(), live).map(key).sort(), compare(desired(), saved.items).map(key).sort());
    const healed = await sync(['--heal']);
    assert.equal(healed.code, 0, healed.out);
    assert.match(healed.out, /Found 5 differences/);
    await waitForCopies(lab, 2);
  });
  test('watch mode heals by itself: a hand-scaled Deployment is back to two copies within a few cycles', async () => {
    const child = spawn(process.execPath, [path.join(PKG, 'src', 'cli.ts'), '--kubeconfig', lab.kubeconfig, '--dir', REPO, '--watch', '3', '--cycles', '7', '--heal'], { cwd: PKG });
    let out = '';
    child.stdout.on('data', (c) => (out += String(c)));
    const done = new Promise<number>((resolve) => child.on('close', (code) => resolve(code ?? 1)));
    await sleep(4000);
    assert.equal(lab.kubectl(['scale', 'deployment/desk-queue', '--replicas=4', '-n', NS]).code, 0);
    await done;
    assert.match(out, /^cycle 1: Synced, Healthy$/m);
    assert.match(out, /^cycle \d+: Synced, \w+; found 1 difference, applied what Git says$/m);
    await waitForCopies(lab, 2);
    assert.match((await sync()).out, /Synced, Healthy/);
  });
  test('a Git commit is the deploy: committing three copies changes the cluster, and reverting the commit changes it back', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-git-'));
    for (const f of fs.readdirSync(REPO)) fs.copyFileSync(path.join(REPO, f), path.join(dir, f));
    git(dir, ['init', '-q']);
    git(dir, ['add', '-A']);
    git(dir, ['commit', '-q', '-m', 'start']);
    const svc = path.join(dir, '30-service.yaml');
    fs.writeFileSync(svc, fs.readFileSync(svc, 'utf8').replace('  labels:\n', '  annotations:\n    owner: support\n  labels:\n'));
    git(dir, ['commit', '-q', '-am', 'name an owner']);
    const file = path.join(dir, '20-deployment.yaml');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('replicas: 2', 'replicas: 3'));
    git(dir, ['commit', '-q', '-am', 'three copies']);
    assert.match((await sync([], dir)).out, /spec\.replicas: is 2, Git says 3/);
    assert.equal((await sync(['--heal'], dir)).code, 0);
    await waitForCopies(lab, 3);
    assert.equal(lab.kubectl(['get', 'service', 'desk-queue', '-n', NS, '-o', 'jsonpath={.metadata.annotations.owner}']).out, 'support');
    assert.equal((await sync([], dir)).code, 0, 'an annotation Git states is compared, and matches once applied');
    git(dir, ['revert', '--no-edit', 'HEAD']);
    assert.match((await sync([], dir)).out, /spec\.replicas: is 3, Git says 2/);
    assert.equal((await sync(['--heal'], dir)).code, 0);
    await waitForCopies(lab, 2);
    assert.equal(readyCopies(lab), 2);
  });
});
