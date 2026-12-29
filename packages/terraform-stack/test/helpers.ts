import fs from 'node:fs';
import path from 'node:path';
import { checkPlan, type Finding } from '../src/plan.ts';
import { PKG } from '../src/paths.ts';

export type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export const read = (f: string): string => fs.readFileSync(path.join(PKG, f), 'utf8').replace(/\r\n/g, '\n');
export const fixture = (name: string): Obj => JSON.parse(read(`fixtures/plan-${name}.json`));
export const byId = (findings: Finding[], id: string): Finding => findings.find((f) => f.id === id)!;
export const failedIds = (plan: Obj): string[] => checkPlan(plan).filter((f) => !f.pass).map((f) => f.id);

// A copy of the clean plan with one change. The helpers find the parts a rule reads.
export function changed(edit: (p: { plan: Obj; resources: Obj[]; changes: Obj[]; compose: (env: string) => Obj; setCompose: (env: string, edit: (svc: Obj) => void) => void }) => void): Obj {
  const plan = structuredClone(fixture('clean'));
  const resources: Obj[] = plan.planned_values.root_module.resources;
  const compose = (env: string): Obj => resources.find((r) => r.type === 'local_file' && r.name === 'compose' && r.index === env)!;
  const setCompose = (env: string, fn: (svc: Obj) => void): void => {
    const r = compose(env);
    const doc = parseYaml(r.values.content);
    fn(doc.services['desk-queue']);
    r.values.content = stringifyYaml(doc);
  };
  edit({ plan, resources, changes: plan.resource_changes, compose, setCompose });
  return plan;
}
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
