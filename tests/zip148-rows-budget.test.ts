// Zip 148 (🎾148.reads): the ROWS half of the SPEED GUARD (docs/SITE_RULES.md). Cloudflare's free plan lets the whole account read 5,000,000 database
// rows a day; this site is about half of what Alex's account spends. scripts/zip148-rows.ts runs the real site code on Cloudflare's own database
// engine (wrangler's workerd, on this machine) and adds up the `rows_read` D1 reports for the seven calls that make up almost all of the day:
// the player and organizer 5 second checks, both Home loads, the Money tab, the History tab and the 5-minute clock. Each may read at most the
// number in scripts/speed-budget.json ("rowsRead") plus 5%. Raise a number only on purpose, in the same commit as the change that needs it.
//
// It starts a local workerd (about 15 seconds). Where that cannot run (no wrangler in node_modules, no network sandbox allowance) the test says so
// and skips; the plan-level guard in tests/zip148-fewer-reads.test.ts still runs everywhere.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const MARGIN = 1.05;
const budget = JSON.parse(readFileSync(path.join(ROOT, 'scripts/speed-budget.json'), 'utf8')) as { rowsRead: Record<string, Record<string, number>> };
const canRun = existsSync(path.join(ROOT, 'node_modules/.bin/wrangler')) && existsSync(path.join(ROOT, 'node_modules/.bin/vite-node')) && process.env.ZIP148_SKIP_ROWS !== '1';

describe('Zip 148 rows-read budget', () => {
  it('names the seven calls at every size', () => {
    const calls = ['player 5-second check', 'player Home load', 'organizer 5-second check', 'organizer Home load', 'Money tab', 'History tab', '5-minute clock tick'];
    for (const size of Object.keys(budget.rowsRead)) expect(Object.keys(budget.rowsRead[size]).sort(), size).toEqual([...calls].sort());
    expect(Object.keys(budget.rowsRead).length).toBeGreaterThan(0);
  });

  (canRun ? it : it.skip)(
    'no call reads more rows than its budget (live-shaped world, local D1 engine)',
    () => {
      const sizes = Object.keys(budget.rowsRead);
      const dir = mkdtempSync(path.join(tmpdir(), 'zip148-rows-'));
      const out = path.join(dir, 'rows.json');
      try {
        execFileSync(path.join(ROOT, 'node_modules/.bin/vite-node'), ['scripts/zip148-rows.ts', '--', '--games', sizes.join(','), '--json', out], {
          cwd: ROOT,
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: 420_000,
          env: { ...process.env, ZIP148_DIR: path.join(dir, 'work') },
        });
        const got = JSON.parse(readFileSync(out, 'utf8')) as Record<string, Record<string, number>>;
        for (const size of sizes) {
          for (const [call, limit] of Object.entries(budget.rowsRead[size])) {
            expect(got[size][call], `${call} at ${size} games read ${got[size][call]} rows; budget ${limit} (limit ${Math.round(limit * MARGIN)})`).toBeLessThanOrEqual(Math.round(limit * MARGIN));
          }
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    480_000,
  );
});
