// Zip 127 (🎾127.five levels): the one level rewrite (shared/levelRewrite.ts says what it changes). Reads with `wrangler d1 execute --remote`,
// prints the before and after list (names and levels only), and writes ONLY with --apply.
//
//   npx vite-node scripts/zip127-rewrite.ts -- --db pickleball-preview            # dry run: the list, nothing written
//   npx vite-node scripts/zip127-rewrite.ts -- --db pickleball-preview --apply    # write it (the preview)
//
// The live database (`pickleball`) is refused unless --live-go is given too: Alex's typed go in chat, AFTER a backup and a Time Travel
// bookmark, migration 0033 and the Zip 127 code already live. A dry run on live (no --apply) is a read only and is always allowed.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  changeLine,
  missingNames,
  PLAYER_NAMES_SQL,
  RECS_SQL,
  type RecRow,
  rewritePlan,
  SIGNUPS_SQL,
  type SignupLevelRow,
  SNAPSHOT_SQL,
  type SnapshotRow,
} from '../shared/levelRewrite';

const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const opt = (f: string) => {
  const i = args.indexOf(f);
  return i >= 0 ? args[i + 1] : undefined;
};
const db = opt('--db') ?? 'pickleball-preview';
const apply = flag('--apply');
if (db !== 'pickleball-preview' && db !== 'pickleball') throw new Error(`Unknown database ${db}.`);
if (db === 'pickleball' && apply && !flag('--live-go')) {
  console.error('Refused: writing the LIVE database needs --live-go (Alex’s typed go in chat, after a backup and a Time Travel bookmark).');
  process.exit(2);
}

const wr = (a: string[]) => execFileSync('npx', ['wrangler', ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
function read<T>(sql: string): T[] {
  const out = JSON.parse(wr(['d1', 'execute', db, '--remote', '--json', '--command', sql])) as { results: T[] }[];
  return out[0]?.results ?? [];
}

const groups = read<{ id: string }>('SELECT id FROM groups ORDER BY created_at');
const groupId = opt('--group') ?? (groups.length === 1 ? groups[0].id : undefined);
if (!groupId) throw new Error(`${groups.length} groups: name one with --group.`);

const plan = () =>
  rewritePlan(read<SnapshotRow>(SNAPSHOT_SQL(groupId)), read<SignupLevelRow>(SIGNUPS_SQL(groupId)), read<RecRow>(RECS_SQL(groupId)));
const before = plan();
const names = read<{ name: string }>(PLAYER_NAMES_SQL(groupId)).map((r) => r.name);
console.log(`Database: ${db}${apply ? '' : ' (dry run: nothing written)'}`);
console.log(`Changes (name, old, new): ${before.changes.length}`);
for (const c of before.changes) console.log(`  ${changeLine(c)}`);
const missing = missingNames(names);
if (missing.length) console.log(`On Alex’s list but not an active player here: ${missing.join(', ')}`);

if (apply && before.sql.length) {
  const dir = mkdtempSync(join(tmpdir(), 'zip127-'));
  const file = join(dir, 'rewrite.sql');
  writeFileSync(file, `${before.sql.join('\n')}\n`);
  wr(['d1', 'execute', db, '--remote', '--file', file, '--yes']);
  const again = plan();
  console.log(`Written. A second look finds ${again.changes.length} changes left (0 expected).`);
  if (again.changes.length) process.exit(1);
}
