// Commands for the incident eval set. Run from the package folder:
//   node src/incident-cli.ts build                          rebuild incident/merged.log and incident/windows.json from incident/raw/
//   node src/incident-cli.ts prepare <prompt>               write one prompt file per window into work/incident-<prompt>/
//   node src/incident-cli.ts record <answers.json> <name> <model> <prompt> [--noise]
//   node src/incident-cli.ts score <run>                    print one run's scores
//   node src/incident-cli.ts gate <run>                     gate a recorded run against the baseline (exit 1 if blocked)
//   node src/incident-cli.ts noise                          how far the unchanged prompt moves on its own
//   node src/incident-cli.ts check                          the CI check
import fs from 'node:fs';
import path from 'node:path';
import { PKG } from './data.ts';
import { DIR, gateByName, loadNoiseRuns, loadRules, loadRuns, loadWindows, measureNoise, promptFiles, rebuilt, referenceRuns, render, score, sha256, validate, type Run, type Score, type Window } from './incident.ts';

const cmd = process.argv[2];
const abs = (rel: string) => path.join(PKG, DIR, rel);

const pct = (s: Score) =>
  `${s.run}: incident or calm right ${s.incidentRight}/${s.n}, cause right ${s.causeRight}/${s.n}, false alarms ${s.falseAlarms.length}, missed ${s.missed.length}, quotes not in the cited line ${s.ungrounded.length}, cited a line that shows it ${s.citedEvidence}, bad replies ${s.badFormat.length}`;

if (process.argv[1]?.endsWith('incident-cli.ts')) {
  if (cmd === 'build') {
    const r = rebuilt();
    fs.writeFileSync(abs('merged.log'), r.merged);
    fs.writeFileSync(abs('windows.json'), r.windows);
    const w = JSON.parse(r.windows) as Window[];
    console.log(`merged.log ${r.merged.split('\n').length - 1} lines, windows.json ${w.length} windows (${w.filter((x) => x.incident).length} incident, ${w.filter((x) => !x.incident).length} calm)`);
  } else if (cmd === 'prepare') {
    const p = promptFiles().find((x) => x.name === process.argv[3]);
    if (!p) throw new Error(`which prompt? one of: ${promptFiles().map((x) => x.name).join(', ')}`);
    const dir = path.join(PKG, 'work', `incident-${p.name}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    for (const w of loadWindows()) fs.writeFileSync(path.join(dir, `${w.id}.txt`), render(p.text, w));
    console.log(`wrote ${loadWindows().length} prompts to ${dir}`);
  } else if (cmd === 'record') {
    const flags = process.argv.slice(3).filter((a) => a.startsWith('--'));
    const [file, name, model, promptName] = process.argv.slice(3).filter((a) => !a.startsWith('--'));
    const bad = flags.filter((f) => f !== '--noise');
    if (bad.length) throw new Error(`unknown option ${bad.join(', ')} (the only option is --noise)`);
    const sub = flags.includes('--noise') ? 'noise' : 'runs';
    const p = promptFiles().find((x) => x.name === promptName);
    if (!file || !name || !model || !p) throw new Error('usage: node src/incident-cli.ts record <answers.json> <name> <model id> <prompt name> [--noise]');
    if (fs.existsSync(abs(`${sub}/${name}.json`))) throw new Error(`${sub}/${name}.json already exists: pick another name, not an overwrite`);
    const windows = loadWindows();
    const run: Run = {
      name, model,
      how: 'A fresh Claude Code subagent that could read only the rendered prompts (one file per window) answered them in order and wrote its replies to a file. No API key; nothing else in its context.',
      template: sha256(p.text),
      prompts: Object.fromEntries(windows.map((w) => [w.id, sha256(render(p.text, w))])),
      answers: validate(JSON.parse(fs.readFileSync(file, 'utf8')), windows.map((w) => w.id)),
    };
    fs.mkdirSync(abs(sub), { recursive: true });
    fs.writeFileSync(abs(`${sub}/${name}.json`), JSON.stringify(run, null, 2) + '\n');
    console.log(`recorded ${DIR}/${sub}/${name}.json: ${run.answers.length} answers for the ${promptName} prompt`);
  } else if (cmd === 'score') {
    const run = [...loadRuns(), ...loadNoiseRuns()].find((r) => r.name === process.argv[3]);
    if (!run) throw new Error(`no recorded run called ${process.argv[3]}`);
    console.log(pct(score(run, loadWindows())));
  } else if (cmd === 'gate') {
    const { verdict, base, cand } = gateByName(process.argv[3] ?? '');
    console.log(pct(base));
    console.log(pct(cand));
    for (const c of verdict.checks) console.log(`  ${c.pass ? 'ok   ' : 'FAIL '} ${c.name}: ${c.detail}`);
    console.log(verdict.pass ? `PASS: ${process.argv[3]} may ship` : `BLOCKED: ${process.argv[3]} makes the answers worse`);
    process.exit(verdict.pass ? 0 : 1);
  } else if (cmd === 'noise') {
    const refs = referenceRuns(loadRules(), loadRuns());
    if (refs.length < 2) throw new Error('no noise runs recorded yet (record the baseline prompt again with --noise)');
    const n = measureNoise(refs, loadWindows(), loadRules());
    for (const r of n.runs) console.log(`${r.name}: incident or calm right ${r.incident}, false alarms ${r.falseAlarms}, cited a line that shows it ${r.cited}, quotes not in the cited line ${r.ungrounded}`);
    console.log(`spread across ${refs.length} runs of the same prompt: incident or calm ${n.incidentSpread}, false alarms ${n.falseAlarmSpread}, cited ${n.citedSpread}`);
    console.log(`gate on identical prompts: ${n.falseAlarms.length} of ${n.comparisons} blocked`);
    for (const a of n.falseAlarms) console.log(`  ${a.candidate}: ${a.why.join('; ')}`);
  } else if (cmd === 'check') {
    await import('./incident-check.ts');
  } else {
    console.error('usage: node src/incident-cli.ts build | prepare <prompt> | record ... | score <run> | gate <run> | noise | check');
    process.exit(2);
  }
}
