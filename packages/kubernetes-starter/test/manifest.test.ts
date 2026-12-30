import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { denyAllProblem, imageProblem, ManifestError, parseManifests, RULES } from '../src/manifest.ts';
import { byId, changed, check, realResources } from './helpers.ts';

const failedIds = (r: ReturnType<typeof changed>): string[] => check(r).filter((f) => !f.pass).map((f) => f.id);

describe('reading manifests', () => {
  test('a file with several documents gives one resource each', () => {
    const r = parseManifests('kind: Namespace\nmetadata:\n  name: a\n---\nkind: Service\nmetadata:\n  name: b\n  namespace: a\n');
    assert.deepEqual(r.map((x) => `${x.kind}/${x.name}`), ['Namespace/a', 'Service/b']);
    assert.equal(r[1]!.namespace, 'a');
    assert.equal(r[0]!.namespace, null);
  });
  test('an empty document between separators is skipped', () => {
    assert.equal(parseManifests('---\n---\nkind: Namespace\nmetadata:\n  name: a\n---\n').length, 1);
  });
  test('broken YAML is an error that names the document', () => {
    assert.throws(() => parseManifests('kind: Namespace\nmetadata: [\n', 'f.yaml'), (e: Error) => e instanceof ManifestError && /f\.yaml, document 1/.test(e.message));
  });
  test('a document with no kind, no name or no mapping is an error', () => {
    assert.throws(() => parseManifests('metadata:\n  name: a\n'), /no kind/);
    assert.throws(() => parseManifests('kind: Service\nmetadata: {}\n'), /no metadata.name/);
    assert.throws(() => parseManifests('- a\n- b\n'), /not a mapping/);
  });
  test('the real manifests are a namespace, a deployment, a service, a pod disruption budget and two network policies', () => {
    assert.deepEqual(realResources().map((r) => r.kind).sort(), ['Deployment', 'Namespace', 'NetworkPolicy', 'NetworkPolicy', 'PodDisruptionBudget', 'Service']);
  });
});

describe('the rule list', () => {
  test('has twelve rules numbered K8-1 to K8-12 and every finding carries its rule', () => {
    assert.deepEqual(RULES.map((r) => r.id), Array.from({ length: 12 }, (_, i) => `K8-${i + 1}`));
    assert.deepEqual(check(realResources()).map((f) => f.id), RULES.map((r) => r.id));
  });
  test('the real manifests pass all twelve', () => {
    for (const f of check(realResources())) assert.ok(f.pass, `${f.id}: ${f.detail}`);
  });
});

describe('K8-1 image tag', () => {
  test('latest, no tag and an empty tag fail; a version or a digest passes', () => {
    assert.match(imageProblem('desk-queue:latest')!, /latest/);
    assert.match(imageProblem('desk-queue')!, /no tag/);
    assert.match(imageProblem('desk-queue:')!, /latest/);
    assert.match(imageProblem('Desk-Queue:LATEST')!, /latest/);
    assert.equal(imageProblem('desk-queue:1.0.0'), null);
    assert.equal(imageProblem('registry.local:5000/team/desk-queue:2'), null);
    assert.equal(imageProblem('desk-queue@sha256:' + 'a'.repeat(64)), null);
  });
  test('a registry port is not mistaken for a tag', () => {
    assert.match(imageProblem('registry.local:5000/desk-queue')!, /no tag/);
  });
  test('an unpinned image in the deployment fails K8-1 only', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { container.image = 'desk-queue:latest'; })), ['K8-1']);
  });
  test('an init container is checked too', () => {
    const r = changed(({ pod }) => { pod.initContainers = [{ name: 'wait', image: 'busybox', securityContext: { runAsUser: 1000, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true }, readinessProbe: {}, livenessProbe: {}, resources: { requests: { cpu: '1m', memory: '1Mi' }, limits: { cpu: '1m', memory: '1Mi' } } }]; });
    assert.match(byId(check(r), 'K8-1').detail, /container wait: busybox has no tag/);
  });
});

describe('K8-2 and K8-3 probes', () => {
  test('no readiness probe fails K8-2 only', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { delete container.readinessProbe; })), ['K8-2']);
  });
  test('no liveness probe fails K8-3 only', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { delete container.livenessProbe; })), ['K8-3']);
  });
  test('the finding says which container', () => {
    const r = changed(({ container }) => { delete container.readinessProbe; });
    assert.match(byId(check(r), 'K8-2').detail, /Deployment\/desk-queue container desk-queue/);
  });
  test('a second container without a probe is caught', () => {
    const r = changed(({ pod, container }) => { pod.containers.push({ ...structuredClone(container), name: 'sidecar', readinessProbe: undefined }); });
    assert.match(byId(check(r), 'K8-2').detail, /container sidecar/);
  });
});

describe('K8-4 requests and limits', () => {
  test('no resources fails', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { delete container.resources; })), ['K8-4']);
  });
  test('requests without limits fails and says limits', () => {
    const r = changed(({ container }) => { delete container.resources.limits; });
    assert.match(byId(check(r), 'K8-4').detail, /limits/);
    assert.doesNotMatch(byId(check(r), 'K8-4').detail, /requests/);
  });
  test('limits without requests fails and says requests', () => {
    const r = changed(({ container }) => { delete container.resources.requests; });
    assert.match(byId(check(r), 'K8-4').detail, /requests/);
  });
  test('memory missing from the limits fails', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { delete container.resources.limits.memory; })), ['K8-4']);
  });
  test('cpu missing from the requests fails', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { delete container.resources.requests.cpu; })), ['K8-4']);
  });
});

describe('K8-5 non-root', () => {
  test('runAsUser 0 fails even with runAsNonRoot true', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { container.securityContext.runAsUser = 0; })), ['K8-5']);
  });
  test('no user setting fails', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { delete container.securityContext.runAsUser; delete container.securityContext.runAsNonRoot; })), ['K8-5']);
  });
  test('runAsNonRoot true without a number passes', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { delete container.securityContext.runAsUser; })), []);
  });
  test('runAsNonRoot false fails', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { delete container.securityContext.runAsUser; container.securityContext.runAsNonRoot = false; })), ['K8-5']);
  });
  test('runAsNonRoot false fails even when a user above 0 is set', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { container.securityContext.runAsNonRoot = false; })), ['K8-5']);
  });
  test('a pod-level user of 0 is not rescued by runAsNonRoot on the container', () => {
    const r = changed(({ pod, container }) => { delete container.securityContext.runAsUser; pod.securityContext = { runAsUser: 0 }; });
    assert.deepEqual(failedIds(r), ['K8-5']);
  });
  test('a pod-level user covers the container', () => {
    const r = changed(({ pod, container }) => { delete container.securityContext.runAsUser; delete container.securityContext.runAsNonRoot; pod.securityContext = { runAsUser: 2000 }; });
    assert.deepEqual(failedIds(r), []);
  });
});

describe('K8-6 privileges', () => {
  test('privileged fails and says so', () => {
    const r = changed(({ container }) => { container.securityContext.privileged = true; });
    assert.deepEqual(failedIds(r), ['K8-6']);
    assert.match(byId(check(r), 'K8-6').detail, /is privileged/);
  });
  test('allowPrivilegeEscalation left out fails, because the default is true', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { delete container.securityContext.allowPrivilegeEscalation; })), ['K8-6']);
  });
  test('allowPrivilegeEscalation true fails', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { container.securityContext.allowPrivilegeEscalation = true; })), ['K8-6']);
  });
});

describe('K8-7 read-only root filesystem', () => {
  test('false fails', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { container.securityContext.readOnlyRootFilesystem = false; })), ['K8-7']);
  });
  test('left out fails', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { delete container.securityContext.readOnlyRootFilesystem; })), ['K8-7']);
  });
  test('a missing securityContext fails K8-5, K8-6 and K8-7 together', () => {
    assert.deepEqual(failedIds(changed(({ container }) => { delete container.securityContext; })), ['K8-5', 'K8-6', 'K8-7']);
  });
});

describe('K8-8 copies', () => {
  test('one copy fails and says so', () => {
    const r = changed(({ deployment }) => { deployment.spec.replicas = 1; });
    assert.deepEqual(failedIds(r), ['K8-8']);
    assert.match(byId(check(r), 'K8-8').detail, /replicas is 1/);
  });
  test('replicas left out fails because the default is one', () => {
    const r = changed(({ deployment }) => { delete deployment.spec.replicas; });
    assert.match(byId(check(r), 'K8-8').detail, /replicas not set/);
  });
  test('replicas left out is fine when an autoscaler manages that deployment', () => {
    const hpa = parseManifests('kind: HorizontalPodAutoscaler\nmetadata:\n  name: desk-queue\n  namespace: desk\nspec:\n  scaleTargetRef:\n    kind: Deployment\n    name: desk-queue\n');
    assert.equal(byId(check(changed(({ deployment, resources }) => { delete deployment.spec.replicas; resources.push(...hpa); })), 'K8-8').pass, true);
  });
  test('an autoscaler aimed at a different deployment does not excuse this one', () => {
    const hpa = parseManifests('kind: HorizontalPodAutoscaler\nmetadata:\n  name: other\n  namespace: desk\nspec:\n  scaleTargetRef:\n    kind: Deployment\n    name: other\n');
    assert.equal(byId(check(changed(({ deployment, resources }) => { delete deployment.spec.replicas; resources.push(...hpa); })), 'K8-8').pass, false);
  });
  test('three copies pass', () => {
    assert.deepEqual(failedIds(changed(({ deployment }) => { deployment.spec.replicas = 3; })), []);
  });
});

describe('K8-9 the service finds its pods', () => {
  test('a selector typo fails and shows the selector', () => {
    const r = changed(({ service }) => { service.spec.selector = { app: 'desk-queu' }; });
    assert.deepEqual(failedIds(r), ['K8-9']);
    assert.match(byId(check(r), 'K8-9').detail, /app=desk-queu/);
  });
  test('no selector fails', () => {
    assert.match(byId(check(changed(({ service }) => { delete service.spec.selector; })), 'K8-9').detail, /no selector/);
  });
  test('a target port number nobody opens fails', () => {
    const r = changed(({ service }) => { service.spec.ports[0].targetPort = 9090; });
    assert.match(byId(check(r), 'K8-9').detail, /targetPort 9090/);
  });
  test('a target port name nobody opens fails', () => {
    assert.match(byId(check(changed(({ service }) => { service.spec.ports[0].targetPort = 'web'; })), 'K8-9').detail, /targetPort web/);
  });
  test('the port number 8080 passes as well as the name http', () => {
    assert.deepEqual(failedIds(changed(({ service }) => { service.spec.ports[0].targetPort = 8080; })), []);
  });
  test('no targetPort falls back to port, which is 80 here and so fails', () => {
    assert.match(byId(check(changed(({ service }) => { delete service.spec.ports[0].targetPort; })), 'K8-9').detail, /targetPort 80/);
  });
  test('a service in another namespace does not match the deployment', () => {
    const r = changed(({ service, resources }) => { service.metadata.namespace = 'other'; resources.find((x) => x.kind === 'Service')!.namespace = 'other'; });
    assert.match(byId(check(r), 'K8-9').detail, /matches no workload in its namespace/);
  });
  test('a selector that asks for two labels needs both', () => {
    assert.match(byId(check(changed(({ service }) => { service.spec.selector = { app: 'desk-queue', tier: 'web' }; })), 'K8-9').detail, /tier=web/);
  });
  test('an ExternalName service has no selector and is not an error', () => {
    const r = changed(({ resources }) => { resources.push(...parseManifests('kind: Service\nmetadata:\n  name: hosted-db\n  namespace: desk\nspec:\n  type: ExternalName\n  externalName: db.example.test\n')); });
    assert.equal(byId(check(r), 'K8-9').pass, true);
  });
  test('with no services in the files the rule passes and says zero', () => {
    const r = changed(({ resources }) => { resources.splice(resources.findIndex((x) => x.kind === 'Service'), 1); });
    assert.equal(byId(check(r), 'K8-9').pass, true);
    assert.match(byId(check(r), 'K8-9').detail, /^0 services/);
  });
});

describe('K8-10 namespace', () => {
  test('no namespace on the deployment fails', () => {
    const r = changed(({ deployment, resources }) => { delete deployment.metadata.namespace; resources.find((x) => x.kind === 'Deployment')!.namespace = null; });
    assert.match(byId(check(r), 'K8-10').detail, /Deployment\/desk-queue: no namespace/);
  });
  test('the default namespace fails', () => {
    const r = changed(({ resources }) => { for (const x of resources) if (x.kind === 'Service') x.namespace = 'default'; });
    assert.match(byId(check(r), 'K8-10').detail, /Service\/desk-queue: namespace is default/);
  });
  test('the namespace object itself is exempt', () => {
    assert.equal(byId(check(realResources()), 'K8-10').pass, true);
  });
  test('a cluster-wide kind is exempt', () => {
    const r = [...realResources(), ...parseManifests('kind: ClusterRole\nmetadata:\n  name: reader\n')];
    assert.equal(byId(check(r), 'K8-10').pass, true);
  });
});

describe('K8-11 secrets in env', () => {
  test('a password with a value fails and names the variable, not the value', () => {
    const r = changed(({ container }) => { container.env.push({ name: 'DB_PASSWORD', value: 'hunter2' }); });
    assert.deepEqual(failedIds(r), ['K8-11']);
    assert.match(byId(check(r), 'K8-11').detail, /DB_PASSWORD/);
    assert.doesNotMatch(byId(check(r), 'K8-11').detail, /hunter2/);
  });
  test('a token read from a Secret with valueFrom passes', () => {
    const r = changed(({ container }) => { container.env.push({ name: 'API_TOKEN', valueFrom: { secretKeyRef: { name: 'desk', key: 'token' } } }); });
    assert.deepEqual(failedIds(r), []);
  });
  test('an empty value passes and so does a plain setting such as PORT', () => {
    const r = changed(({ container }) => { container.env.push({ name: 'API_KEY', value: '' }); });
    assert.deepEqual(failedIds(r), []);
  });
  test('the names API_KEY, PRIVATE_KEY and ACCESS_KEY are all caught', () => {
    for (const name of ['API_KEY', 'APIKEY', 'PRIVATE_KEY', 'ACCESS_KEY', 'db_secret']) {
      const r = changed(({ container }) => { container.env.push({ name, value: 'x' }); });
      assert.equal(byId(check(r), 'K8-11').pass, false, name);
    }
  });
});

describe('K8-12 deny-all network policy', () => {
  const policies = (r: ReturnType<typeof changed>) => r.filter((x) => x.kind === 'NetworkPolicy');
  const denyAll = (r: ReturnType<typeof changed>) => policies(r).find((x) => x.name === 'default-deny-all')!;
  const without = (r: ReturnType<typeof changed>, name: string): ReturnType<typeof changed> => r.filter((x) => !(x.kind === 'NetworkPolicy' && x.name === name));

  test('no network policy at all fails and names the namespace', () => {
    const r = changed(({ resources }) => { for (const p of policies(resources)) resources.splice(resources.indexOf(p), 1); });
    assert.deepEqual(failedIds(r), ['K8-12']);
    assert.match(byId(check(r), 'K8-12').detail, /namespace desk: no NetworkPolicy/);
  });
  test('only the allow policy is not enough, and the finding says why', () => {
    const r = without(realResources(), 'default-deny-all');
    assert.deepEqual(failedIds(r), ['K8-12']);
    assert.match(byId(check(r), 'K8-12').detail, /allow-http-to-desk-queue: it selects only some pods/);
  });
  test('a deny policy that leaves Egress out fails, because outbound traffic stays open', () => {
    const r = changed(({ resources }) => { (denyAll(resources).body.spec as any).policyTypes = ['Ingress']; }); // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.match(byId(check(r), 'K8-12').detail, /does not list Egress/);
  });
  test('a deny policy that leaves Ingress out fails', () => {
    const r = changed(({ resources }) => { (denyAll(resources).body.spec as any).policyTypes = ['Egress']; }); // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.match(byId(check(r), 'K8-12').detail, /does not list Ingress/);
  });
  test('a deny policy with an allow rule in it fails', () => {
    const r = changed(({ resources }) => { (denyAll(resources).body.spec as any).egress = [{ to: [{ ipBlock: { cidr: '0.0.0.0/0' } }] }]; }); // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.match(byId(check(r), 'K8-12').detail, /it has allow rules/);
  });
  test('a policy that selects pods by label is not a default', () => {
    const r = changed(({ resources }) => { (denyAll(resources).body.spec as any).podSelector = { matchLabels: { app: 'desk-queue' } }; }); // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.match(byId(check(r), 'K8-12').detail, /selects only some pods/);
  });
  test('a missing podSelector, an empty one and empty allow lists all count as deny-all', () => {
    const r = changed(({ resources }) => {
      const spec = denyAll(resources).body.spec as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      delete spec.podSelector;
      spec.ingress = [];
      spec.egress = [];
    });
    assert.deepEqual(failedIds(r), []);
    assert.equal(denyAllProblem(denyAll(r)), null);
  });
  test('a deny-all policy in another namespace does not cover this one', () => {
    const r = changed(({ resources }) => { denyAll(resources).namespace = 'other'; });
    assert.match(byId(check(r), 'K8-12').detail, /namespace desk: no deny-all policy/);
  });
  test('every namespace that runs a workload needs its own, and only the bare one is named', () => {
    const extra = parseManifests('kind: Deployment\nmetadata:\n  name: other\n  namespace: lab\nspec:\n  replicas: 2\n  template:\n    metadata:\n      labels: {app: other}\n    spec:\n      containers:\n        - name: o\n          image: o:1\n');
    const f = byId(check([...realResources(), ...extra]), 'K8-12');
    assert.equal(f.pass, false);
    assert.match(f.detail, /^namespace lab: no NetworkPolicy/);
    assert.doesNotMatch(f.detail, /desk/);
  });
  test('a workload with no namespace is judged as default', () => {
    const f = byId(check(parseManifests('kind: Deployment\nmetadata:\n  name: x\nspec:\n  template:\n    spec:\n      containers:\n        - name: x\n          image: x:1\n')), 'K8-12');
    assert.match(f.detail, /namespace default/);
  });
  test('a namespace with nothing that runs pods needs no policy', () => {
    const f = byId(check(parseManifests('kind: Namespace\nmetadata:\n  name: a\n')), 'K8-12');
    assert.equal(f.pass, true);
    assert.match(f.detail, /nothing to isolate/);
  });
  test('a CronJob, Job or Pod in a namespace with no policy fails too', () => {
    for (const kind of ['CronJob', 'Job', 'Pod']) {
      const f = byId(check(parseManifests(`kind: ${kind}\nmetadata:\n  name: x\n  namespace: batch\n`)), 'K8-12');
      assert.match(f.detail, /namespace batch: no NetworkPolicy/, kind);
    }
  });
  test('an empty selector written as matchLabels {} or matchExpressions [] still selects every pod', () => {
    for (const selector of [{ matchLabels: {} }, { matchExpressions: [] }, { matchLabels: {}, matchExpressions: [] }]) {
      const r = changed(({ resources }) => { (denyAll(resources).body.spec as any).podSelector = selector; }); // eslint-disable-line @typescript-eslint/no-explicit-any
      assert.deepEqual(failedIds(r), [], JSON.stringify(selector));
    }
  });
  test('a selector with a label or an expression selects only some pods', () => {
    const r = changed(({ resources }) => { (denyAll(resources).body.spec as any).podSelector = { matchExpressions: [{ key: 'app', operator: 'Exists' }] }; }); // eslint-disable-line @typescript-eslint/no-explicit-any
    assert.match(byId(check(r), 'K8-12').detail, /selects only some pods/);
  });
});

describe('other workload kinds', () => {
  test('a StatefulSet container is checked, but only a Deployment needs two copies', () => {
    const text = 'kind: StatefulSet\nmetadata:\n  name: db\n  namespace: x\nspec:\n  template:\n    metadata:\n      labels: {app: db}\n    spec:\n      containers:\n        - name: db\n          image: db\n';
    const f = check(parseManifests(text));
    assert.equal(byId(f, 'K8-1').pass, false);
    assert.equal(byId(f, 'K8-8').pass, true);
  });
  test('files with no workloads pass the container rules', () => {
    const f = check(parseManifests('kind: Namespace\nmetadata:\n  name: a\n'));
    assert.equal(f.filter((x) => !x.pass).length, 0);
  });
});
