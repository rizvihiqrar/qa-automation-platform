import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { normalize } from '../src/cluster.ts';
import { checkSync, compare, format, images, isHealthy, isSynced, namespacesOf, parseObjects, readGit, RULES, SyncError, unready } from '../src/sync.ts';
import { containerOf, desired, find, fixture, REPO, synced } from './helpers.ts';

const byId = (r: ReturnType<typeof checkSync>, id: string) => r.find((x) => x.id === id)!;
const tmp = (files: Record<string, string>): string => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-'));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
    fs.writeFileSync(path.join(d, f), text);
  }
  return d;
};

describe('reading Git', () => {
  test('reads the four objects in file order and finds the one namespace', () => {
    assert.deepEqual(desired().map((o) => `${o.kind}/${o.metadata.name}`), ['Namespace/desk-gitops', 'ConfigMap/desk-queue-config', 'Deployment/desk-queue', 'Service/desk-queue']);
    assert.deepEqual(namespacesOf(desired()), ['desk-gitops']);
  });
  test('reads folders inside folders, and skips files that are not YAML', () => {
    const d = tmp({ 'a/one.yaml': 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: one\n', 'b/two.yml': 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: two\n', 'notes.md': '# not yaml' });
    assert.deepEqual(readGit(d).map((o) => o.metadata.name), ['one', 'two']);
  });
  test('reads several documents in one file and skips empty ones', () => {
    assert.equal(parseObjects('---\napiVersion: v1\nkind: Namespace\nmetadata:\n  name: a\n---\n---\napiVersion: v1\nkind: Namespace\nmetadata:\n  name: b\n', 'x.yaml').length, 2);
  });
  test('refuses a missing folder, an empty folder, bad YAML, an object without a name, and a duplicate', () => {
    assert.throws(() => readGit(path.join(os.tmpdir(), 'gd-no-such-folder')), /is not a folder/);
    assert.throws(() => readGit(tmp({ 'a.txt': 'x' })), /holds no Kubernetes objects/);
    assert.throws(() => readGit(tmp({ 'a.yaml': 'kind: [unclosed' })), SyncError);
    assert.throws(() => readGit(tmp({ 'a.yaml': 'kind: ConfigMap\nmetadata:\n  name: x\n' })), /needs apiVersion, kind and metadata.name/);
    const one = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: x\n';
    assert.throws(() => readGit(tmp({ 'a.yaml': one, 'b.yaml': one })), /ConfigMap\/x is defined twice/);
  });
});

describe('a cluster that matches Git', () => {
  test('has no differences and passes all six rules, Synced and Healthy', () => {
    assert.deepEqual(compare(desired(), synced()), []);
    const r = checkSync(desired(), synced());
    assert.equal(r.length, RULES.length);
    for (const x of r) assert.ok(x.pass, `${x.id}: ${x.detail}`);
    assert.ok(isSynced(r) && isHealthy(r));
  });
  test('ignores what only the cluster adds: defaults, ids and status', () => {
    const live = synced();
    containerOf(live).terminationMessagePath = '/dev/termination-log';
    find(live, 'Deployment', 'desk-queue').spec.progressDeadlineSeconds = 600;
    find(live, 'Service', 'desk-queue').spec.clusterIP = '10.96.0.10';
    assert.deepEqual(compare(desired(), live), []);
  });
  test('ignores an unmanaged object in the namespace, such as the root certificate map', () => {
    const live = synced();
    live.push({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'kube-root-ca.crt', namespace: 'desk-gitops' } });
    assert.deepEqual(compare(desired(), live), []);
  });
});

describe('GD-1 and GD-3: missing and extra objects', () => {
  test('a missing Service, ConfigMap, Deployment or Namespace is named', () => {
    for (const [kind, name] of [['Service', 'desk-queue'], ['ConfigMap', 'desk-queue-config'], ['Deployment', 'desk-queue'], ['Namespace', 'desk-gitops']]) {
      const live = synced().filter((o) => !(o.kind === kind && o.metadata.name === name));
      const r = checkSync(desired(), live);
      assert.equal(byId(r, 'GD-1').pass, false, kind);
      assert.match(byId(r, 'GD-1').detail, new RegExp(`${kind}/${name} is in Git but not in the cluster`));
      assert.equal(isSynced(r), false);
    }
  });
  test('an extra object marked as managed is drift, and one that is not marked is left alone', () => {
    const live = synced();
    const stray = { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'stray', namespace: 'desk-gitops', labels: { 'gitops-demo/managed': 'true' } } };
    live.push(stray as never);
    const r = checkSync(desired(), live);
    assert.match(byId(r, 'GD-3').detail, /ConfigMap\/stray is in the cluster, marked as managed, but not in Git/);
    assert.equal(isSynced(r), false, 'an extra object alone makes it OutOfSync');
    assert.equal(compare(desired(), live)[0]!.namespace, 'desk-gitops');
    delete (stray.metadata as Record<string, unknown>).labels;
    assert.equal(byId(checkSync(desired(), live), 'GD-3').pass, true);
  });
  test('an extra managed Service or Deployment is drift too', () => {
    const live = synced();
    live.push({ apiVersion: 'v1', kind: 'Service', metadata: { name: 'old', namespace: 'desk-gitops', labels: { 'gitops-demo/managed': 'true' } } } as never);
    assert.match(byId(checkSync(desired(), live), 'GD-3').detail, /Service\/old/);
  });
});

describe('GD-2: changed fields', () => {
  test('a different replica count names both numbers', () => {
    const live = synced();
    find(live, 'Deployment', 'desk-queue').spec.replicas = 5;
    assert.match(byId(checkSync(desired(), live), 'GD-2').detail, /Deployment\/desk-queue spec\.replicas: is 5, Git says 2/);
  });
  test('a different image names both images', () => {
    const live = synced();
    containerOf(live).image = 'desk-queue:2.0.0';
    assert.match(byId(checkSync(desired(), live), 'GD-2').detail, /containers\[desk-queue\]\.image: is "desk-queue:2\.0\.0", Git says "desk-queue:1\.0\.0"/);
  });
  test('an environment variable added by hand, changed by hand or removed by hand is drift', () => {
    let live = synced();
    containerOf(live).env.push({ name: 'EXTRA', value: '1' });
    assert.match(byId(checkSync(desired(), live), 'GD-2').detail, /env\[EXTRA\]: is in the cluster, Git does not list it/);
    live = synced();
    containerOf(live).env[0].value = '9090';
    assert.match(byId(checkSync(desired(), live), 'GD-2').detail, /env\[PORT\]\.value: is "9090", Git says "8080"/);
    live = synced();
    containerOf(live).env = containerOf(live).env.slice(1);
    assert.match(byId(checkSync(desired(), live), 'GD-2').detail, /env\[PORT\]: is missing, Git lists it/);
  });
  test('a second container (a sidecar) added by hand is drift', () => {
    const live = synced();
    find(live, 'Deployment', 'desk-queue').spec.template.spec.containers.push({ name: 'sidecar', image: 'busybox:1.36' });
    assert.match(byId(checkSync(desired(), live), 'GD-2').detail, /containers\[sidecar\]: is in the cluster, Git does not list it/);
  });
  test('a changed config map value and a removed label are drift', () => {
    const live = synced();
    find(live, 'ConfigMap', 'desk-queue-config').data.LOG_LEVEL = 'debug';
    delete find(live, 'Deployment', 'desk-queue').metadata.labels['gitops-demo/managed'];
    const d = byId(checkSync(desired(), live), 'GD-2').detail;
    assert.match(d, /ConfigMap\/desk-queue-config data\.LOG_LEVEL: is "debug", Git says "info"/);
    assert.match(d, /Deployment\/desk-queue metadata\.labels\.gitops-demo\/managed: is missing/);
  });
  test('a list of plain values must match exactly, and an object where a list belongs is reported', () => {
    let live = synced();
    containerOf(live).securityContext.capabilities.drop = ['NET_RAW'];
    assert.match(byId(checkSync(desired(), live), 'GD-2').detail, /capabilities\.drop: is \["NET_RAW"\], Git says \["ALL"\]/);
    live = synced();
    containerOf(live).env = { PORT: '8080' };
    assert.match(byId(checkSync(desired(), live), 'GD-2').detail, /env: is \{"PORT":"8080"\}, Git says a list/);
  });
  test('a Service whose port was moved is drift', () => {
    const live = synced();
    find(live, 'Service', 'desk-queue').spec.ports[0].port = 8081;
    assert.match(byId(checkSync(desired(), live), 'GD-2').detail, /ports\[http\]\.port: is 8081, Git says 80/);
  });
  test('a number in Git equals the same text in the cluster, and an annotation Git states is compared', () => {
    const d = desired();
    find(d, 'Deployment', 'desk-queue').spec.template.spec.containers[0].resources.limits.cpu = 1;
    const live = synced();
    containerOf(live).resources.limits.cpu = '1';
    assert.deepEqual(compare(d, live), []);
    containerOf(live).resources.limits.cpu = '2';
    assert.match(compare(d, live)[0]!.detail, /limits\.cpu: is "2", Git says 1/);
    const withNote = desired();
    find(withNote, 'Service', 'desk-queue').metadata.annotations = { owner: 'support' };
    assert.match(compare(withNote, synced())[0]!.detail, /metadata\.annotations: is missing/);
  });
  test('the cluster read keeps annotations Git could state and drops the ones kubectl and Kubernetes write', () => {
    const o = normalize({ apiVersion: 'v1', kind: 'Service', metadata: { name: 'x', annotations: { owner: 'support', 'kubectl.kubernetes.io/last-applied-configuration': '{}', 'deployment.kubernetes.io/revision': '3' } } } as never);
    assert.deepEqual(o.metadata.annotations, { owner: 'support' });
    assert.equal(normalize({ apiVersion: 'v1', kind: 'Service', metadata: { name: 'x', annotations: { 'deployment.kubernetes.io/revision': '1' } } } as never).metadata.annotations, undefined);
  });
  test('a status written in Git is not compared', () => {
    const d = desired();
    (find(d, 'Deployment', 'desk-queue') as Record<string, unknown>).status = { readyReplicas: 99 };
    assert.deepEqual(compare(d, synced()), []);
  });
});

describe('GD-4: ready copies', () => {
  test('a Deployment with fewer ready copies than it wants is Degraded', () => {
    const live = synced();
    find(live, 'Deployment', 'desk-queue').status.readyReplicas = 1;
    const r = checkSync(desired(), live);
    assert.match(byId(r, 'GD-4').detail, /Deployment\/desk-queue has 1 of 2 copies ready/);
    assert.ok(isSynced(r));
    assert.equal(isHealthy(r), false);
  });
  test('extra old copies still counted in status make it Degraded as well, and a missing status counts as none', () => {
    const live = synced();
    find(live, 'Deployment', 'desk-queue').status = { replicas: 3, readyReplicas: 2 };
    assert.equal(unready(live).length, 1);
    delete find(live, 'Deployment', 'desk-queue').status;
    assert.match(unready(live)[0]!, /0 of 2/);
  });
});

describe('GD-5 and GD-6: what Git itself holds', () => {
  test('a Secret in Git fails GD-5 and names it', () => {
    const d = desired();
    d.push({ apiVersion: 'v1', kind: 'Secret', metadata: { name: 'db-password' }, stringData: { password: 'x' } } as never);
    assert.match(byId(checkSync(d, synced()), 'GD-5').detail, /Secret\/db-password is stored in Git/);
  });
  test('an image with no tag or latest fails GD-6, and a tag or a digest passes', () => {
    const set = (image: string): boolean => {
      const d = desired();
      containerOf(d).image = image;
      return byId(checkSync(d, synced()), 'GD-6').pass;
    };
    assert.equal(set('desk-queue'), false);
    assert.equal(set('desk-queue:latest'), false);
    assert.equal(set('registry.example:5000/desk-queue'), false);
    assert.equal(set('desk-queue:1.0.0'), true);
    assert.equal(set('registry.example:5000/desk-queue:1.2.3'), true);
    assert.equal(set('desk-queue@sha256:' + 'a'.repeat(64)), true);
  });
  test('images lists every container and init container', () => {
    const d = desired();
    find(d, 'Deployment', 'desk-queue').spec.template.spec.initContainers = [{ name: 'wait', image: 'busybox:1.36' }];
    assert.deepEqual(images(d), ['Deployment/desk-queue desk-queue: desk-queue:1.0.0', 'Deployment/desk-queue wait: busybox:1.36']);
  });
});

describe('the report', () => {
  test('prints one line per rule, the totals and the application status', () => {
    const text = format(checkSync(desired(), synced()), 'desk-queue');
    assert.equal(text.split('\n').filter((l) => l.startsWith('PASS')).length, 6);
    assert.match(text, /6 of 6 rules passed\nApplication desk-queue: Synced, Healthy\n$/);
  });
  test('a drifted cluster is OutOfSync and Degraded, with every failing rule explained', () => {
    const text = format(checkSync(desired(), fixture('live-drifted')), 'desk-queue');
    assert.match(text, /2 of 6 rules passed, 4 failed/);
    assert.match(text, /Application desk-queue: OutOfSync, Degraded/);
    assert.equal(text.split('\n').filter((l) => l.startsWith('FAIL')).length, 4);
  });
  test('the rule ids are GD-1 to GD-6 in order, each with a title', () => {
    assert.deepEqual(RULES.map((r) => r.id), ['GD-1', 'GD-2', 'GD-3', 'GD-4', 'GD-5', 'GD-6']);
    for (const r of RULES) assert.ok(r.title.length > 10);
  });
  test('the saved drifted cluster shows all five kinds of drift', () => {
    const f = compare(desired(), fixture('live-drifted'));
    assert.deepEqual(f.map((x) => x.type).sort(), ['changed', 'changed', 'changed', 'extra', 'missing']);
    assert.ok(fs.existsSync(REPO));
  });
});
