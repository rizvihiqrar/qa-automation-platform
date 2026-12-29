import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PKG } from './paths.ts';
import { dockerAvailable, kindAvailable, kubectlAvailable, run, waitUntil } from './kube.ts';

export const NS = 'desk-gitops';
export const IMAGE = 'desk-queue:1.0.0';
export const REPO_DIR = path.join(PKG, 'repo', 'apps', 'desk-queue');

export interface Lab {
  name: string;
  kubeconfig: string;
  kubectl: (args: string[], timeout?: number, input?: string) => ReturnType<typeof run>;
  stop: () => void;
}

export function missingTools(): string[] {
  return [!dockerAvailable() && 'a Docker engine', !kindAvailable() && 'kind', !kubectlAvailable() && 'kubectl'].filter((x): x is string => typeof x === 'string');
}

// Starts a one-node kind cluster and loads the Desk Queue image. The caller stops it.
export function startLab(label: string): Lab {
  const name = `${label}-${process.pid}`;
  const kubeconfig = path.join(os.tmpdir(), `${name}.kubeconfig`);
  const build = run('docker', ['build', '-t', IMAGE, path.join(PKG, '..', 'docker-packaging')], 300000);
  if (build.code !== 0) throw new Error(`docker build failed: ${build.err}`);
  const stop = (): void => {
    run('kind', ['delete', 'cluster', '--name', name, '--kubeconfig', kubeconfig], 120000);
    fs.rmSync(kubeconfig, { force: true });
  };
  const create = run('kind', ['create', 'cluster', '--name', name, '--kubeconfig', kubeconfig, '--config', path.join(PKG, 'kind-cluster.yaml'), '--wait', '120s'], 400000);
  if (create.code !== 0) {
    stop();
    throw new Error(`kind create failed: ${create.err}`);
  }
  const load = run('kind', ['load', 'docker-image', IMAGE, '--name', name], 300000);
  if (load.code !== 0) {
    stop(); // do not leave a cluster running when the setup fails
    throw new Error(`kind load failed: ${load.err}`);
  }
  const kubectl = (args: string[], timeout = 120000, input?: string) => run('kubectl', ['--kubeconfig', kubeconfig, ...args], timeout, input);
  return {
    name,
    kubeconfig,
    kubectl,
    stop,
  };
}

export const readyCopies = (lab: Lab): number => {
  const r = lab.kubectl(['get', 'pods', '-n', NS, '-l', 'app=desk-queue', '-o', 'jsonpath={range .items[*]}{.status.containerStatuses[0].ready}{" "}{end}']);
  return r.out.split(' ').filter((x) => x === 'true').length;
};
export const replicasWanted = (lab: Lab): string => lab.kubectl(['get', 'deploy', 'desk-queue', '-n', NS, '-o', 'jsonpath={.spec.replicas}']).out;
export const proxyHealth = (lab: Lab): string => lab.kubectl(['get', '--raw', `/api/v1/namespaces/${NS}/services/http:desk-queue:80/proxy/health`], 30000).out;

// The five kinds of drift the demo is about: a hand-scaled Deployment, a hand-edited image, a deleted Service,
// a stray object marked as managed, and a hand-added environment variable.
export function makeDrift(lab: Lab): void {
  const steps: string[][] = [
    ['scale', 'deployment/desk-queue', '--replicas=5', '-n', NS],
    ['set', 'image', 'deployment/desk-queue', 'desk-queue=desk-queue:2.0.0', '-n', NS],
    ['delete', 'service', 'desk-queue', '-n', NS],
    ['set', 'env', 'deployment/desk-queue', 'EXTRA=1', '-n', NS],
  ];
  for (const s of steps) {
    const r = lab.kubectl(s);
    if (r.code !== 0) throw new Error(`${s.join(' ')} failed: ${r.err}`);
  }
  const stray = ['apiVersion: v1', 'kind: ConfigMap', 'metadata:', '  name: stray', `  namespace: ${NS}`, '  labels:', '    gitops-demo/managed: "true"', 'data:', '  note: added by hand', ''].join('\n');
  const r = lab.kubectl(['apply', '-f', '-'], 60000, stray);
  if (r.code !== 0) throw new Error(`stray config map failed: ${r.err}`);
}

export async function waitForCopies(lab: Lab, n: number, seconds = 120): Promise<void> {
  await waitUntil(`${n} ready copies`, () => readyCopies(lab) === n && replicasWanted(lab) === String(n), seconds);
}
