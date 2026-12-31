import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { parseDiagram } from '../src/diagrams.ts';
import { loadProjects, statusOf } from '../src/projects.ts';
import { PKG } from '../src/paths.ts';
import { PROJECTS } from './helpers.ts';

const projects = loadProjects(PROJECTS);

describe('the six real projects', () => {
  test('are the six in the order of the ideas list, three built here, one built in cicd-pipeline-demo, two planned', () => {
    assert.deepEqual(projects.map((p) => [p.dir, statusOf(p.readme!)]), [
      ['01-landing-zone-policy', 'Planned, not built'],
      ['02-hub-and-spoke-network', 'Planned, not built'],
      ['03-access-review', 'Built'],
      ['04-terraform-pipeline', 'Built'],
      ['05-kubernetes-policy', 'Built'],
      ['06-alerts-and-budgets', 'Built'],
    ]);
  });
  test('every built project that lives in this repository links a package that exists, and the Terraform one links the other repository', () => {
    for (const [dir, pkg] of [['03-access-review', 'access-review-check'], ['05-kubernetes-policy', 'kubernetes-starter'], ['06-alerts-and-budgets', 'alert-budget-check']] as const) {
      assert.ok(projects.find((p) => p.dir === dir)!.readme!.includes(`(../../../${pkg}/README.md)`), dir);
      assert.ok(fs.existsSync(path.join(PKG, '..', pkg, 'README.md')), pkg);
    }
    assert.ok(projects.find((p) => p.dir === '04-terraform-pipeline')!.readme!.includes('https://github.com/rizvihiqrar/cicd-pipeline-demo'));
  });
  test('every drawing shows at least one dashed drawn-only box except where nothing costs money, and has between 6 and 24 boxes', () => {
    for (const p of projects) {
      const d = parseDiagram(p.diagram!);
      const boxes = d.nodes.filter((n) => !n.isSubgraph);
      assert.ok(boxes.length >= 6 && boxes.length <= 24, `${p.dir} has ${boxes.length} boxes`);
      assert.ok(boxes.some((n) => n.cls === 'drawn'), `${p.dir} draws something it does not deploy`);
    }
  });
  test('every drawing defines the drawn class the way the others do, so they look the same', () => {
    const classDefs = new Set(projects.map((p) => /^\s*classDef drawn .*$/m.exec(p.diagram!)?.[0]?.trim()));
    assert.equal(classDefs.size, 1);
    assert.ok([...classDefs][0], 'a classDef drawn line exists');
  });
  test('the costly Azure services are only ever drawn, never claimed as deployed', () => {
    for (const p of projects) for (const n of parseDiagram(p.diagram!).nodes) if (/Firewall|VPN Gateway|Bastion|Kubernetes Service/.test(n.label)) assert.equal(n.cls, 'drawn', `${p.dir}: ${n.label}`);
  });
  test('the figures quoted for the built projects match the packages they point at', () => {
    const count = (pkg: string): number => {
      let n = 0;
      for (const f of fs.readdirSync(path.join(PKG, '..', pkg, 'test')).filter((x) => x.endsWith('.test.ts'))) n += (fs.readFileSync(path.join(PKG, '..', pkg, 'test', f), 'utf8').match(/^\s*test\(/gm) ?? []).length;
      return n;
    };
    const says = (dir: string): string => projects.find((p) => p.dir === dir)!.readme!;
    assert.ok(says('03-access-review').includes(`${count('access-review-check')} tests`), `access-review-check has ${count('access-review-check')}`);
    assert.ok(says('05-kubernetes-policy').includes(`${count('kubernetes-starter')} tests`), `kubernetes-starter has ${count('kubernetes-starter')}`);
    assert.ok(says('06-alerts-and-budgets').includes(`${count('alert-budget-check')} tests`), `alert-budget-check has ${count('alert-budget-check')}`);
  });
});
