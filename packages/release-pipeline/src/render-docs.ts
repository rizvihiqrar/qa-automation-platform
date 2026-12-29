import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoText } from './demo.ts';
import { PKG } from './paths.ts';

const NAME = 'release-pipeline';
const TAGLINE = 'Build, test, scan, gate, deploy. Nothing ships on a no-go.';
const ALT = 'Console output of the pipeline: a good service is released, the same version is refused, a bug and a leaked key stop at the gate, and the workflow passes 7 of 7 rules where a seeded one passes 1.';

const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function consoleSvg(text: string): string {
  const lines = text.split('\n').filter((l, i, a) => !(l === '' && i === a.length - 1));
  const longest = Math.max(...lines.map((l) => l.length));
  const width = Math.max(1026, 48 + Math.ceil(longest * 8.6)); // about 8.4 pixels a character in 14 pixel monospace
  const height = 56 + lines.length * 22;
  const rows = lines.map((l, i) => {
    const fill = l.startsWith('PASS') || l.startsWith('Released') ? '#4ade80' : l.startsWith('FAIL') || l.startsWith('Not released') ? '#f87171' : l.startsWith('SKIP') ? '#fbbf24' : l.startsWith('$') ? '#94a3b8' : '#e2e8f0';
    return `  <text x="24" y="${54 + i * 22}" xml:space="preserve" fill="${fill}">${xml(l)}</text>`;
  });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="t">`,
    `  <title id="t">${xml(ALT)}</title>`,
    `  <rect width="${width}" height="${height}" rx="10" fill="#0f172a"/>`,
    `  <rect width="${width}" height="26" rx="10" fill="#1e293b"/>`,
    `  <g font-family="Consolas, Menlo, 'DejaVu Sans Mono', monospace" font-size="14">`,
    ...rows,
    '  </g>',
    '</svg>',
    '',
  ].join('\n');
}

export function bannerSvg(): string {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="240" viewBox="0 0 1280 240" role="img" aria-labelledby="t d">',
    `  <title id="t">${NAME}</title>`,
    `  <desc id="d">${xml(TAGLINE)}</desc>`,
    '  <rect width="1280" height="240" rx="12" fill="#0f172a"/>',
    '  <rect x="0" y="228" width="1280" height="12" fill="#2563eb"/>',
    '  <g fill="none" stroke="#38bdf8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">',
    '    <circle cx="70" cy="120" r="14"/>',
    '    <circle cx="125" cy="120" r="14"/>',
    '    <circle cx="180" cy="120" r="14" stroke="#f59e0b"/>',
    '    <circle cx="235" cy="120" r="14"/>',
    '    <path d="M84 120h27M139 120h27M194 120h27" stroke="#f8fafc" stroke-opacity="0.7"/>',
    '  </g>',
    `  <text x="290" y="112" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="64" font-weight="700" fill="#f8fafc">${NAME}</text>`,
    `  <text x="292" y="162" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="28" fill="#cbd5e1">${xml(TAGLINE)}</text>`,
    '</svg>',
    '',
  ].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(path.join(PKG, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(PKG, 'docs', 'console.svg'), consoleSvg(await demoText()));
  fs.writeFileSync(path.join(PKG, 'docs', 'banner.svg'), bannerSvg());
  console.log('wrote docs/console.svg and docs/banner.svg');
}
