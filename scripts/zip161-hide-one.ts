// Zip 161, one-time live fix (Alex's go in START_HERE): take ONE canceled game with no money off the organizer's list and every player
// screen, through the site's own code (server/zip161.ts hideCanceledEverywhere). It records the writes that function makes (task_log marks
// and History lines) and prints them as SQL for `wrangler d1 execute`; it never writes by itself and touches no money, seat or credit row.
//
//   npx vite-node scripts/zip161-hide-one.ts -- --group <group id> --game <game id> --list <0|1> --players <0|1>
//   (--list / --players: whether that mark is already there, read first with a SELECT)
import { hideCanceledEverywhere } from '../server/zip161';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0 || !process.argv[i + 1]) throw new Error(`--${name} is required`);
  return process.argv[i + 1];
};
const quote = (v: unknown) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

export function recorder() {
  const writes: string[] = [];
  const db = {
    prepare(sql: string) {
      let args: unknown[] = [];
      const st = {
        bind(...a: unknown[]) {
          args = a;
          return st;
        },
        async run() {
          let n = 0;
          writes.push(sql.replace(/\?/g, () => quote(args[n++])).replace(/\s+/g, ' ').trim());
          return { meta: { changes: 1 } };
        },
        async all() {
          throw new Error(`no reads here: ${sql}`);
        },
        async first() {
          throw new Error(`no reads here: ${sql}`);
        },
      };
      return st;
    },
  };
  return { db, writes };
}

async function main() {
  const { db, writes } = recorder();
  const ctx = { db, nowIso: new Date().toISOString(), nowMs: Date.now() } as never;
  await hideCanceledEverywhere(ctx, arg('group'), arg('game'), { list: arg('list') === '1', players: arg('players') === '1' });
  console.log(writes.map((w) => `${w};`).join('\n'));
}
if (process.argv.includes('--game')) void main();
