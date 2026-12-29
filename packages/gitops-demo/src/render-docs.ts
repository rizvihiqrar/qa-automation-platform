import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoText } from './demo.ts';
import { PKG } from './paths.ts';

const NAME = 'gitops-demo';
const TAGLINE = 'Git says what should run. A sync loop catches drift and heals it.';
const ALT = 'Console output of the sync check: a cluster that matches Git passes 6 of 6 rules, and one changed by hand fails 4.';

const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function consoleSvg(text: string): string {
  const lines = text.split('\n').filter((l, i, a) => !(l === '' && i === a.length - 1));
  const width = 1026;
  const height = 56 + lines.length * 22;
  const rows = lines.map((l, i) => {
    const fill = l.startsWith('PASS') ? '#4ade80' : l.startsWith('FAIL') ? '#f87171' : l.startsWith('$') ? '#94a3b8' : '#e2e8f0';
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
    '  <g fill="none" stroke="#38bdf8" stroke-width="6" stroke-linejoin="round">',
    '    <circle cx="90" cy="96" r="12"/><circle cx="90" cy="164" r="12"/><circle cx="170" cy="124" r="12"/><path d="M90 108 L90 152 M90 140 C90 124 120 124 158 124" stroke="#f59e0b"/>',
    '  </g>',
    '  <path d="M50 184c30 12 60 12 90 0s60-12 90 0" fill="none" stroke="#f8fafc" stroke-opacity="0.7" stroke-width="6" stroke-linecap="round"/>',
    `  <text x="260" y="112" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="64" font-weight="700" fill="#f8fafc">${NAME}</text>`,
    `  <text x="262" y="162" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="28" fill="#cbd5e1">${xml(TAGLINE)}</text>`,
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
