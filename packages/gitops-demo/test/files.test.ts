import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { parse } from 'yaml';
import { PKG } from '../src/paths.ts';
import { desired, find, REPO } from './helpers.ts';

describe('the folder that stands for Git', () => {
  test('every object is in one namespace that Git also creates, and is marked as managed', () => {
    const d = desired();
    for (const o of d) {
      assert.equal(o.metadata.labels?.['gitops-demo/managed'], 'true', `${o.kind}/${o.metadata.name} is marked`);
      if (o.kind !== 'Namespace') assert.equal(o.metadata.namespace, 'desk-gitops');
    }
    assert.equal(d.filter((o) => o.kind === 'Namespace').length, 1);
  });
  test('the files are numbered so a namespace is applied before what sits in it', () => {
    const names = fs.readdirSync(REPO);
    assert.deepEqual(names, [...names].sort());
    assert.match(names[0]!, /^00-namespace/);
  });
  test('the Deployment keeps the habits the Kubernetes package checks: non-root, read-only disk, limits, a probe', () => {
    const c = find(desired(), 'Deployment', 'desk-queue').spec.template.spec.containers[0];
    assert.equal(c.securityContext.runAsNonRoot, true);
    assert.equal(c.securityContext.readOnlyRootFilesystem, true);
    assert.ok(c.resources.limits.memory && c.resources.limits.cpu);
    assert.equal(c.readinessProbe.httpGet.path, '/health');
    assert.equal(find(desired(), 'Deployment', 'desk-queue').spec.replicas, 2);
  });
  test('the Service finds the Deployment: same selector, and a target port that has that name', () => {
    const dep = find(desired(), 'Deployment', 'desk-queue');
    const svc = find(desired(), 'Service', 'desk-queue');
    assert.deepEqual(svc.spec.selector, dep.spec.selector.matchLabels);
    assert.ok(dep.spec.template.spec.containers[0].ports.some((p: { name: string }) => p.name === svc.spec.ports[0].targetPort));
  });
  test('the config map key the Deployment reads exists', () => {
    const cm = find(desired(), 'ConfigMap', 'desk-queue-config');
    const ref = find(desired(), 'Deployment', 'desk-queue').spec.template.spec.containers[0].env.find((e: { name: string }) => e.name === 'LOG_LEVEL').valueFrom.configMapKeyRef;
    assert.equal(ref.name, cm.metadata.name);
    assert.ok(ref.key in cm.data);
  });
  test('the image is the one docker-packaging builds', () => {
    const image = find(desired(), 'Deployment', 'desk-queue').spec.template.spec.containers[0].image;
    assert.equal(image, 'desk-queue:1.0.0');
    assert.ok(fs.existsSync(path.join(PKG, '..', 'docker-packaging', 'Dockerfile')));
  });
});

describe('the Argo CD Application', () => {
  const app = parse(fs.readFileSync(path.join(PKG, 'argocd', 'application.yaml'), 'utf8'));
  test('points at the folder in this repository, and the folder exists', () => {
    assert.equal(app.kind, 'Application');
    assert.equal(app.spec.source.path, 'packages/gitops-demo/repo/apps/desk-queue');
    assert.ok(fs.existsSync(path.join(PKG, '..', '..', app.spec.source.path)));
    assert.equal(app.spec.source.targetRevision, 'main');
  });
  test('deploys into the namespace Git creates, with prune and self-heal on, which is what the sync command plays', () => {
    assert.equal(app.spec.destination.namespace, 'desk-gitops');
    assert.equal(app.spec.syncPolicy.automated.prune, true);
    assert.equal(app.spec.syncPolicy.automated.selfHeal, true);
  });
});

describe('the saved clusters', () => {
  test('hold only what the comparison reads: no ids, versions or timestamps', () => {
    for (const f of ['live-synced', 'live-drifted']) {
      const text = fs.readFileSync(path.join(PKG, 'fixtures', `${f}.json`), 'utf8');
      for (const bad of ['"uid"', 'resourceVersion', 'creationTimestamp', 'managedFields']) assert.ok(!text.includes(bad), `${f} has ${bad}`);
    }
  });
});
