import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { dockerAvailable, kindAvailable, kubectlAvailable, run, sleep } from '../src/kube.ts';
import { PKG } from '../src/paths.ts';

// These tests start a real one-node kind cluster, load the Desk Queue image into it and apply the manifests.
// They are skipped, with a message, when Docker, kind or kubectl is missing.
const missing = [!dockerAvailable() && 'a Docker engine', !kindAvailable() && 'kind', !kubectlAvailable() && 'kubectl'].filter(Boolean);
const skip = missing.length === 0 ? false : `needs ${missing.join(', ')}`;

// A skipped test counts as a pass, so in CI a missing tool is a failure instead: the job cannot go green without a cluster.
if (skip !== false && process.env.CI) {
  test('the tools the cluster tests need are installed (required in CI)', () => {
    assert.fail(`${skip}; the cluster tests cannot be skipped in CI`);
  });
}

const cluster = `ks-test-${process.pid}`;
const kubeconfig = path.join(os.tmpdir(), `${cluster}.kubeconfig`);
const IMAGE = 'desk-queue:1.0.0';
const MANIFESTS = path.join(PKG, 'manifests');
const kubectl = (args: string[], timeout = 120000) => run('kubectl', ['--kubeconfig', kubeconfig, ...args], timeout);
const proxy = (): string => kubectl(['get', '--raw', '/api/v1/namespaces/desk/services/http:desk-queue:80/proxy/health'], 30000).out;

function readyCount(): number {
  const r = kubectl(['get', 'pods', '-n', 'desk', '-l', 'app=desk-queue', '-o', 'jsonpath={range .items[*]}{.status.containerStatuses[0].ready}{" "}{end}']);
  return r.out.split(' ').filter((x) => x === 'true').length;
}
async function waitFor(what: string, fn: () => boolean, seconds: number): Promise<void> {
  for (let i = 0; i < seconds; i += 1) {
    if (fn()) return;
    await sleep(1000);
  }
  assert.fail(`timed out waiting for ${what}`);
}

describe('Desk Queue on a real kind cluster', { skip }, () => {
  before(() => {
    const build = run('docker', ['build', '-t', IMAGE, path.join(PKG, '..', 'docker-packaging')], 300000);
    assert.equal(build.code, 0, build.err);
    const create = run('kind', ['create', 'cluster', '--name', cluster, '--kubeconfig', kubeconfig, '--config', path.join(PKG, 'kind-cluster.yaml'), '--wait', '120s'], 400000);
    assert.equal(create.code, 0, create.err);
    const load = run('kind', ['load', 'docker-image', IMAGE, '--name', cluster], 300000);
    assert.equal(load.code, 0, load.err);
    const apply = kubectl(['apply', '-f', MANIFESTS]);
    assert.equal(apply.code, 0, apply.err);
  });
  after(() => {
    run('kind', ['delete', 'cluster', '--name', cluster, '--kubeconfig', kubeconfig], 120000);
    fs.rmSync(kubeconfig, { force: true });
  });

  test('the rollout finishes with two ready copies', () => {
    const r = kubectl(['rollout', 'status', 'deployment/desk-queue', '-n', 'desk', '--timeout=150s'], 200000);
    assert.equal(r.code, 0, r.err);
    assert.equal(readyCount(), 2);
  });
  test('the service answers through the cluster', () => {
    assert.match(proxy(), /"status":"ok"/);
  });
  test('the pod disruption budget allows one copy to go at a time', () => {
    const r = kubectl(['get', 'pdb', 'desk-queue', '-n', 'desk', '-o', 'jsonpath={.status.disruptionsAllowed}']);
    assert.equal(r.out, '1');
  });
  test('the container runs as user 1000 and cannot write to its disk', () => {
    assert.equal(kubectl(['exec', '-n', 'desk', 'deploy/desk-queue', '--', 'id', '-u']).out, '1000');
    assert.notEqual(kubectl(['exec', '-n', 'desk', 'deploy/desk-queue', '--', 'touch', '/should-fail']).code, 0);
  });
  test('deleting a pod is healed, and the service keeps answering meanwhile', async () => {
    const pod = kubectl(['get', 'pods', '-n', 'desk', '-l', 'app=desk-queue', '-o', 'jsonpath={.items[0].metadata.name}']).out;
    assert.equal(kubectl(['delete', 'pod', pod, '-n', 'desk', '--wait=false']).code, 0);
    assert.match(proxy(), /"status":"ok"/);
    await waitFor('two ready copies again', () => readyCount() === 2 && kubectl(['get', 'pod', pod, '-n', 'desk']).code !== 0, 90);
  });
  test('a bad image tag stalls the rollout but leaves the old copies serving, and undo recovers', async () => {
    assert.equal(kubectl(['set', 'image', 'deployment/desk-queue', 'desk-queue=desk-queue:9.9.9', '-n', 'desk']).code, 0);
    await waitFor('the new pod to be stuck on its image', () => /ErrImagePull|ImagePullBackOff|ErrImageNeverPull/.test(kubectl(['get', 'pods', '-n', 'desk', '-o', 'jsonpath={.items[*].status.containerStatuses[*].state.waiting.reason}']).out), 90);
    assert.equal(readyCount(), 2, 'both old copies stay ready: maxUnavailable is 0');
    assert.match(proxy(), /"status":"ok"/);
    assert.equal(kubectl(['rollout', 'undo', 'deployment/desk-queue', '-n', 'desk']).code, 0);
    assert.equal(kubectl(['rollout', 'status', 'deployment/desk-queue', '-n', 'desk', '--timeout=120s'], 150000).code, 0);
    assert.equal(readyCount(), 2);
  });
  test('scaling by hand is drift that kubectl diff reports, and applying the files removes it', () => {
    assert.equal(kubectl(['diff', '-f', MANIFESTS]).code, 0, 'no drift to begin with');
    assert.equal(kubectl(['scale', 'deployment/desk-queue', '-n', 'desk', '--replicas=1']).code, 0);
    assert.equal(kubectl(['diff', '-f', MANIFESTS]).code, 1, 'one difference is reported');
    assert.equal(kubectl(['apply', '-f', MANIFESTS]).code, 0);
    assert.equal(kubectl(['diff', '-f', MANIFESTS]).code, 0, 'gone again');
  });
  test('the cluster itself accepts every manifest (a server-side schema check) and rejects a broken one', () => {
    assert.equal(kubectl(['apply', '--dry-run=server', '-f', MANIFESTS]).code, 0);
    const broken = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: broken\n  namespace: desk\nspec:\n  replicas: two\n  selector:\n    matchLabels: {app: broken}\n  template:\n    metadata:\n      labels: {app: broken}\n    spec:\n      containers:\n        - name: b\n          image: b:1\n';
    const r = run('kubectl', ['--kubeconfig', kubeconfig, 'apply', '--dry-run=server', '-f', '-'], 60000, broken);
    assert.notEqual(r.code, 0);
    assert.match(r.err, /replicas/i);
  });
  test('both network policies are in the cluster', () => {
    const names = kubectl(['get', 'networkpolicy', '-n', 'desk', '-o', 'name']).out.split('\n').sort();
    assert.deepEqual(names, ['networkpolicy.networking.k8s.io/allow-http-to-desk-queue', 'networkpolicy.networking.k8s.io/default-deny-all']);
  });
});
