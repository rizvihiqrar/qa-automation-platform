import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { checkManifests, parseManifests } from '../src/manifest.ts';
import { PKG } from '../src/paths.ts';
import { read, realResources } from './helpers.ts';

describe('the real manifests', () => {
  const resources = realResources();
  const deployment = resources.find((r) => r.kind === 'Deployment')!.body as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const container = deployment.spec.template.spec.containers[0];

  test('use one namespace, desk, and the namespace object is there', () => {
    const ns = resources.filter((r) => r.kind !== 'Namespace').map((r) => r.namespace);
    assert.deepEqual([...new Set(ns)], ['desk']);
    assert.ok(resources.some((r) => r.kind === 'Namespace' && r.name === 'desk'));
  });
  test('send probes to the named port, not a number that could drift', () => {
    assert.equal(container.readinessProbe.httpGet.port, 'http');
    assert.equal(container.livenessProbe.httpGet.port, 'http');
    assert.equal(container.ports[0].name, 'http');
    assert.equal(container.ports[0].containerPort, 8080);
  });
  test('probe the path the service really answers on', () => {
    assert.equal(container.readinessProbe.httpGet.path, '/health');
    assert.equal(container.livenessProbe.httpGet.path, '/health');
  });
  test('check readiness faster than liveness, and give liveness a start delay', () => {
    assert.ok(container.readinessProbe.periodSeconds < container.livenessProbe.periodSeconds);
    assert.ok(container.livenessProbe.initialDelaySeconds >= 5);
  });
  test('roll out without ever dropping below the full number of copies', () => {
    assert.equal(deployment.spec.strategy.rollingUpdate.maxUnavailable, 0);
    assert.ok(deployment.spec.strategy.rollingUpdate.maxSurge >= 1);
  });
  test('use a local image that kind can load, with a pull policy that does not go looking for it', () => {
    assert.equal(container.image, 'desk-queue:1.0.0');
    assert.equal(container.imagePullPolicy, 'IfNotPresent');
  });
  test('drop every Linux capability and do not mount the service account token', () => {
    assert.deepEqual(container.securityContext.capabilities.drop, ['ALL']);
    assert.equal(deployment.spec.template.spec.automountServiceAccountToken, false);
  });
  test('keep the memory limit at or above the request and the CPU limit at or above the request', () => {
    const { requests, limits } = container.resources;
    assert.ok(parseInt(limits.memory) >= parseInt(requests.memory));
    assert.ok(parseInt(limits.cpu) >= parseInt(requests.cpu));
  });
  test('have a pod disruption budget that selects the same pods and leaves at least one up', () => {
    const pdb = resources.find((r) => r.kind === 'PodDisruptionBudget')!.body as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.deepEqual(pdb.spec.selector.matchLabels, deployment.spec.selector.matchLabels);
    assert.ok(pdb.spec.minAvailable >= 1 && pdb.spec.minAvailable < deployment.spec.replicas);
  });
  test('name the same image the cluster test builds and loads, and the docker-packaging service really sits next door', () => {
    assert.equal(container.image, /const IMAGE = '([^']+)'/.exec(read('test/cluster.test.ts'))![1]);
    const dockerfile = fs.readFileSync(path.join(PKG, '..', 'docker-packaging', 'Dockerfile'), 'utf8');
    assert.match(dockerfile, /^USER node$/m, 'the image runs as node, which is user 1000 in the node image');
    assert.match(dockerfile, /EXPOSE 8080/);
    assert.equal(container.ports[0].containerPort, 8080);
  });
  test('have a selector that matches the pod labels exactly', () => {
    assert.deepEqual(deployment.spec.selector.matchLabels, deployment.spec.template.metadata.labels);
  });
});

describe('the seeded file', () => {
  const findings = checkManifests(parseManifests(read('examples/deployment.seeded.yaml')));
  test('fails exactly eleven rules and keeps K8-9', () => {
    assert.deepEqual(findings.filter((f) => !f.pass).map((f) => f.id), ['K8-1', 'K8-2', 'K8-3', 'K8-4', 'K8-5', 'K8-6', 'K8-7', 'K8-8', 'K8-10', 'K8-11', 'K8-12']);
    assert.equal(findings.find((f) => f.id === 'K8-9')?.pass, true);
  });
});

describe('the kind cluster file', () => {
  test('publishes no host ports and has one node', () => {
    const text = read('kind-cluster.yaml');
    assert.doesNotMatch(text, /extraPortMappings/);
    assert.equal((text.match(/- role:/g) ?? []).length, 1);
  });
});
