import fs from 'node:fs';
import path from 'node:path';
import { checkManifests, parseManifests, type Finding, type Resource } from '../src/manifest.ts';
import { PKG } from '../src/paths.ts';

export const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');

export function realResources(): Resource[] {
  return fs
    .readdirSync(path.join(PKG, 'manifests'))
    .filter((f) => f.endsWith('.yaml'))
    .sort()
    .flatMap((f) => parseManifests(read(`manifests/${f}`), f));
}

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// A copy of the real manifests with one change applied to the deployment's first container, pod spec or the deployment itself.
export function changed(edit: (c: { deployment: Obj; pod: Obj; container: Obj; service: Obj; resources: Resource[] }) => void): Resource[] {
  const resources = structuredClone(realResources());
  const deployment = resources.find((r) => r.kind === 'Deployment')!;
  const service = resources.find((r) => r.kind === 'Service')!;
  const pod = (deployment.body as Obj).spec.template.spec as Obj;
  edit({ deployment: deployment.body as Obj, pod, container: pod.containers[0] as Obj, service: service.body as Obj, resources });
  return resources;
}

export const byId = (findings: Finding[], id: string): Finding => findings.find((f) => f.id === id)!;
export const check = (resources: Resource[]): Finding[] => checkManifests(resources);
