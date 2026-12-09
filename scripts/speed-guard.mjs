// Zip 143 (🎾143.speed): the size half of the SPEED GUARD. Runs at the end of `npm run build` (so before every deploy, live or preview) and fails
// the build when the files a phone downloads first grow more than the agreed margin over the budget in scripts/speed-budget.json.
//
//   npm run build                  (runs this last)
//   node scripts/speed-guard.mjs   (on an existing dist/; --print shows the numbers and the limits, never fails)
//
// What it counts, gzip-compressed (what goes over the wire; Cloudflare sends at least this small):
//   player  every /assets file dist/index.html names (the player page's script and style)
//   admin   every /assets file dist/admin.html names (the same plus the organizer files it starts at once)
// The limit is the budget plus MARGIN_PCT. The trips half of the guard (admin Home at most 4 database trips, player Home and the 5 second
// checks never more than today) is tests/zip143-speed-guard.test.ts; the server calls a screen makes on load are counted by e2e/zip143.cjs.
// To raise a budget on purpose (a real new feature): change the number in scripts/speed-budget.json in the same commit and say why there.
// A PREVIEW build (PB_PREVIEW_BUILD=1, npm run deploy:preview) only prints: it carries the preview-only test pages, which change how the
// organizer files are split, so it writes no dist/admin.html (vite.config.ts adminPage) and its sizes are not the live ones. The budget is
// for what phones get on live: `npm run build` and `npm run deploy` still fail on it.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
export const MARGIN_PCT = 5;

/** gzip bytes of every /assets file a built page names (script src, stylesheet and modulepreload links), and the list. */
export function pageBytes(html, dist = DIST) {
  const files = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]))];
  let bytes = 0;
  for (const f of files) bytes += gzipSync(readFileSync(path.join(dist, f)), { level: 9 }).length;
  return { bytes, files };
}

export function check(dist = DIST) {
  const budget = JSON.parse(readFileSync(path.join(ROOT, 'scripts/speed-budget.json'), 'utf8'));
  const out = [];
  for (const [name, page] of [['player', 'index.html'], ['admin', 'admin.html']]) {
    const file = path.join(dist, page);
    if (!existsSync(file)) {
      out.push({ name, ok: false, line: `${name}: dist/${page} is missing (build first)` });
      continue;
    }
    const { bytes, files } = pageBytes(readFileSync(file, 'utf8'), dist);
    const base = budget[name].gzipBytes;
    const limit = Math.round(base * (1 + MARGIN_PCT / 100));
    const ok = bytes <= limit;
    out.push({ name, ok, bytes, limit, files, line: `${name} first load: ${(bytes / 1024).toFixed(1)} kB compressed (budget ${(base / 1024).toFixed(1)} kB, limit ${(limit / 1024).toFixed(1)} kB = budget + ${MARGIN_PCT}%), ${files.length} files` });
  }
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const preview = process.env.PB_PREVIEW_BUILD === '1';
  const print = process.argv.includes('--print') || preview;
  if (preview) console.log('Speed guard: preview build, numbers only (the budget is checked on live builds).');
  const res = check();
  for (const r of res) console.log(`${r.ok ? 'Speed guard ok:' : preview ? 'Speed guard, not checked:' : 'SPEED GUARD FAILED:'} ${r.line}`);
  if (!print && res.some((r) => !r.ok)) {
    console.error('The site got heavier than the speed budget allows (docs/SITE_RULES.md, SPEED GUARD). Make it smaller, or raise the budget in scripts/speed-budget.json on purpose and say why.');
    process.exit(1);
  }
}
