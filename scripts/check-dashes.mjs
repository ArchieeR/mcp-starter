// Fails if any source or doc has an en or em dash (house copy rule).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
const bad = [];
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    if (['node_modules', '.git', '.wrangler'].includes(f)) continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|md|mjs|sql|jsonc)$/.test(f) && /[\u2013\u2014]/.test(readFileSync(p, 'utf8'))) bad.push(p);
  }
};
walk('.');
if (bad.length) {
  console.error('Long dashes found in:\n' + bad.join('\n'));
  process.exit(1);
}
