import fs from 'node:fs';
import path from 'node:path';
import { PKG } from '../src/paths.ts';
import { readGit, type K8sObject } from '../src/sync.ts';

export const REPO = path.join(PKG, 'repo', 'apps', 'desk-queue');
export const desired = (): K8sObject[] => readGit(REPO);
export const fixture = (name: string): K8sObject[] => (JSON.parse(fs.readFileSync(path.join(PKG, 'fixtures', `${name}.json`), 'utf8')) as { items: K8sObject[] }).items;
export const synced = (): K8sObject[] => fixture('live-synced');

type Obj = Record<string, any>;
export const find = (items: K8sObject[], kind: string, name: string): Obj => {
  const o = items.find((x) => x.kind === kind && x.metadata.name === name);
  if (o === undefined) throw new Error(`${kind}/${name} not in the list`);
  return o as Obj;
};
export const containerOf = (items: K8sObject[]): Obj => find(items, 'Deployment', 'desk-queue').spec.template.spec.containers[0];
