// A "Start here" section at the top of every public repository's README (idea A407): what it is in one
// sentence, the one thing to open first, and how to run it. A recruiter or a new reader should not have to
// guess which of 40 folders to open.
//
//   node scripts/start-here.mjs                       checks the README of this repository
//   node scripts/start-here.mjs --repos               checks the README on main of every repository in scripts/start-here-repos.json
//
// The section is exactly this, within the first 40 lines of the README:
//
//   ## Start here
//
//   - **What it is:** one sentence of at most 25 words.
//   - **Open first:** a link, the page or file to look at first.
//   - **Run it:** a command in backticks, or a link to the live page when there is nothing to run.
//
// Only those three bullets; whatever follows them belongs to the rest of the README.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const FIELDS = ['What it is', 'Open first', 'Run it'];
export const MAX_WORDS = 25;
export const MAX_LINE = 40;

const wordCount = (text) => text.replace(/\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1').trim().split(/\s+/).filter(Boolean).length;
const hasLink = (text) => /\[[^\]]+\]\([^)\s]+\)/.test(text);

/** The problems with a README's Start here section, or [] when it is right. */
export function startHereProblems(markdown) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  // A heading inside a fenced code block is an example, not the section.
  let fenced = false;
  const at = lines.findIndex((l) => {
    if (/^\s*(```|~~~)/.test(l)) fenced = !fenced;
    return !fenced && /^##\s+Start here\s*$/i.test(l);
  });
  if (at < 0) return ['no "## Start here" section'];
  const problems = [];
  if (at >= MAX_LINE) problems.push(`the Start here heading is on line ${at + 1}, after the first ${MAX_LINE} lines`);
  // The bullets are the lines straight after the heading (blank lines allowed); the first other line ends the section.
  const bullets = [];
  for (const l of lines.slice(at + 1)) {
    if (!l.trim()) continue;
    if (/^[-*]\s/.test(l)) bullets.push(l);
    else break;
  }
  FIELDS.forEach((field, i) => {
    const line = bullets[i];
    const m = line && new RegExp(`^[-*]\\s+\\*\\*${field}:\\*\\*\\s*(.+)$`).exec(line);
    if (!m) return problems.push(`bullet ${i + 1} should start with "**${field}:**"`);
    const text = m[1].trim();
    if (field === 'What it is') {
      if (wordCount(text) > MAX_WORDS) problems.push(`"What it is" is ${wordCount(text)} words, over ${MAX_WORDS}`);
      if (/[.!?]\s+[A-Z]/.test(text)) problems.push('"What it is" is more than one sentence');
    }
    if (field === 'Open first' && !hasLink(text)) problems.push('"Open first" has no link');
    if (field === 'Run it' && !(/`[^`]+`/.test(text) || hasLink(text))) problems.push('"Run it" has neither a command in backticks nor a link');
  });
  if (bullets.length > FIELDS.length) problems.push(`${bullets.length} bullets, expected ${FIELDS.length}`);
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const failures = [];
  if (process.argv.includes('--repos')) {
    const repos = JSON.parse(readFileSync(new URL('./start-here-repos.json', import.meta.url), 'utf8'));
    for (const repo of repos) {
      let res;
      try {
        res = await fetch(`https://raw.githubusercontent.com/${repo}/main/README.md`, { signal: AbortSignal.timeout(15000) });
      } catch (e) {
        console.log(`FAIL ${repo}: could not reach GitHub (${e.message})`);
        failures.push(repo);
        continue;
      }
      if (!res.ok) { console.log(`FAIL ${repo}: could not read README.md (${res.status})`); failures.push(repo); continue; }
      const problems = startHereProblems(await res.text());
      console.log(`${problems.length ? 'FAIL' : 'ok  '} ${repo}${problems.length ? `: ${problems.join('; ')}` : ''}`);
      if (problems.length) failures.push(repo);
    }
  } else {
    const problems = startHereProblems(readFileSync(new URL('../README.md', import.meta.url), 'utf8'));
    console.log(problems.length ? `FAIL README.md: ${problems.join('; ')}` : 'ok   README.md');
    if (problems.length) failures.push('README.md');
  }
  process.exit(failures.length ? 1 : 0);
}
