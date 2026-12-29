import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from './cli.ts';
import { makeFixture, type Variant } from './fixture.ts';
import { PKG } from './paths.ts';

// Runs the pipeline on the good service, again on the same version, on a version with a bug, on one with a secret,
// and checks the real and the seeded workflow. Every run is in a temporary folder.
export async function demoText(): Promise<string> {
  const out: string[] = [];
  const good = makeFixture('good');
  try {
    const step = async (title: string, argv: string[], cwd: string): Promise<void> => {
      const r = await main(argv, cwd);
      out.push(`$ ${title}`, r.out.trimEnd(), '');
    };
    await step('release-pipeline run', ['run', '--service', good.service, '--work', good.work, '--target', good.target], good.root);
    await step('release-pipeline run   # same version again', ['run', '--service', good.service, '--work', good.work, '--target', good.target], good.root);
    for (const [label, variant] of [['a bug in the quantity limit', 'bug'], ['a key left in the code', 'secret']] as Array<[string, Variant]>) {
      const f = makeFixture(variant);
      try {
        await step(`release-pipeline run   # ${label}`, ['run', '--service', f.service, '--work', f.work, '--target', f.target], f.root);
      } finally {
        f.cleanup();
      }
    }
    await step('release-pipeline check-workflow', ['check-workflow'], PKG);
    await step('release-pipeline check-workflow --workflow examples/release.seeded.yml', ['check-workflow', '--workflow', path.join(PKG, 'examples/release.seeded.yml')], PKG);
  } finally {
    good.cleanup();
  }
  return out.join('\n').trimEnd() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(await demoText());
