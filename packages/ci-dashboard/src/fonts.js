// The dashboard and its report pages use Roboto, the same font as the portfolio site, shipped beside
// the pages (no request to a font service). The font and its licence live in packages/ci-dashboard/fonts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FONT_FILES = ['roboto.woff2', 'OFL-Roboto.txt'];
const SOURCE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts');

// Copies the font and its licence to <outDir>/fonts, where the pages look for them.
export function copyFonts(outDir) {
  const to = path.join(outDir, 'fonts');
  fs.mkdirSync(to, { recursive: true });
  for (const name of FONT_FILES) fs.copyFileSync(path.join(SOURCE, name), path.join(to, name));
  return to;
}
