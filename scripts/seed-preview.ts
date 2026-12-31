// Wipe and re-fill the FAKE preview database in one command.
//
//   npm run db:seed:preview              build the fake world, load it into pickleball-preview
//   npm run db:seed:preview -- --dry-run build it and run the safety checks, touch nothing remote
//   npm run db:seed:preview -- --full    the WHOLE world (every zip's scenes). The default is the CALM one (PREVIEW CALM RULE, docs/SITE_RULES.md).
//   npm run db:seed:preview -- --zip51   the calm profile of Zip 51 instead of Zip 56's (the default since Zip 56: the tournament at Date picked)
//   npm run db:seed:preview -- --zip55   Zip 55's start instead (the tournament just created, Only me, nobody on the list)
//   npm run db:seed:preview -- --zip56   Zip 56's start instead (the Locked doubles tournament with the date picked, tickets open)
//   npm run db:seed:preview -- --zip60   Zip 60's start instead (the calm profile with NO tournament open, so Create starts on "Let players vote")
//   (no flag: Zip 63's start: Zip 60's profile, then the "Countdown: 2 days left" stage: tickets open, 6 paid, Vic sees the pay countdown)
//   npm run db:seed:preview -- --out x.sql   also keep the SQL it would load
//
// How it works: it plays a fake group on a throwaway in-memory copy of the site (the real site code,
// a fake clock, no network), so every game and every money state comes from the site's own rules
// instead of hand-written rows. Then it loads that into the database named "pickleball-preview".
//
// Safety, in plain words:
//  - It only ever talks to the database named "pickleball-preview" with the id written below, and it
//    refuses to run if that id is the live database's id or the database holds anything that is not
//    marked as fake (the group name must say "PREVIEW, fake data").
//  - It never reads live data and never sends a text or Telegram (the in-memory site has no token).
//  - Everything it writes is fake: made-up names, 313-555-01xx phone numbers, a fake PIN.

import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LIVE_SWITCHES_ON, liveSwitchSql } from './live-switches';
import { buildSmallPreview } from './preview-world-small';

// ---- the two databases, spelled out so a typo can never point this at the real one --------------------
const PREVIEW_DB_NAME = 'pickleball-preview';
const PREVIEW_DB_ID: string = '6f94e087-0596-4286-8945-647923b349a0';
const LIVE_DB_ID: string = '5c939453-ebef-4a1d-869e-9a952339d275';

// ---- talking to Cloudflare (only the preview database, guarded) --------------------------------------------
function wrangler(args: string[]): string {
  return execFileSync('npx', ['wrangler', ...args], { cwd: process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function runJson(sql: string): Record<string, unknown>[] {
  const out = wrangler(['d1', 'execute', PREVIEW_DB_NAME, '--remote', '--json', '--command', sql]);
  const i = out.indexOf('\n[\n') >= 0 ? out.indexOf('\n[\n') + 1 : out.indexOf('[');
  return JSON.parse(out.slice(i))[0].results;
}

/** Refuse unless the target is the fake database and holds only fake data. */
function guardTarget() {
  if (PREVIEW_DB_ID === LIVE_DB_ID) throw new Error('Refusing: the preview id equals the live id.');
  const info = wrangler(['d1', 'info', PREVIEW_DB_NAME, '--json']);
  const parsed = JSON.parse(info.slice(info.indexOf('{')));
  const id = String(parsed.uuid ?? parsed.id ?? '');
  if (id !== PREVIEW_DB_ID) throw new Error(`Refusing: "${PREVIEW_DB_NAME}" has id ${id}, expected ${PREVIEW_DB_ID}.`);
  if (id === LIVE_DB_ID) throw new Error('Refusing: that is the live database.');
  const groups = runJson('SELECT name FROM groups') as { name: string }[];
  const odd = groups.filter((g) => !String(g.name).includes('PREVIEW, fake data'));
  if (odd.length) throw new Error(`Refusing: the target has a group that is not marked fake (${JSON.stringify(odd)}).`);
  return { id, groups: groups.length };
}

async function main() {
  const args = process.argv.slice(2);
  // Zip 192: its three cards on the calm start with no tournament (Zip 60's profile).
  const zip192 = args.includes('--zip192');
  if (zip192) args.push('--zip60');
  const dry = args.includes('--dry-run');
  const outIdx = args.indexOf('--out');
  const outFile = outIdx >= 0 ? args[outIdx + 1] : null;

  console.log('Building the fake world on a throwaway in-memory copy...');
  // The SMALL world (Alex, Nov 8): the fixed names of docs/PREVIEW_FAKE_DB.md, nothing else (scripts/preview-world-small.ts).
  // Zip 55: the calm preview opens on the Tournaments scene alone (scripts/preview-world-small.ts step 28). `--zip51` builds Zip 51's calm profile
  // instead (its two late-drop games and the Venue charge alert's cards). Zip 56 (step 29): the tournament starts with its date picked for
  // Everyone (which opens tickets; nobody has paid); `--zip55` builds Zip 55's start instead (Only me, nobody on the list).
  const zip51 = args.includes('--zip51');
  // Zip 60 (🎾60.formatvote): the default profile now has NO tournament open (Create starts on "Let players vote"; the Tournament test page has the vote
  // stages). `--zip56` builds Zip 56's start (the Locked doubles tournament at Date picked), `--zip55` Zip 55's (just created, Only me).
  const zip56 = args.includes('--zip56');
  // Zip 63: the default is Zip 60's profile with the "Countdown: 2 days left" stage on top; `--zip60` builds Zip 60's start alone.
  const zip60only = args.includes('--zip60');
  const zip60 = !zip51 && !args.includes('--zip55') && !zip56;
  // Zip 133 (🎾133.guest): the default opens on the "133: organizer guest" games, WITHOUT Zip 83's ended tournament (its Level check card and the
  // players' night view would bury them). `--zip63` builds the older default (the ended tournament) instead; every stage is on the test page.
  // Zip 169 (🎾169.signup-verify): the default now opens on the sign-up / verifying stage (Zip 133's and Zip 141's games and the ended tournament are one tap away,
  // or `--zip141` builds the old default).
  // Zip 172 (🎾172.two-courts): the default opens on the two-courts stage (two 2-court games); `--zip169` builds Zip 169's start instead.
  // Zip 179 (🎾179.guests): the default opens on Zip 133's three games; `--zip172` builds Zip 172's start instead.
  // Zip 182 (🎾182.followups): the "182" stage. Zip 183 (🎾183.quick tourney): the default opens on step 1 (a game with 8 in on 2 courts);
  // `--zip182` and `--zip179` build those starts instead.
  // Zip 186 (🎾186.venmo): the default opens on the Venmo card's step v1; `--zip183` builds Zip 183's start instead.
  const older = ['--zip63', '--zip145', '--zip141', '--zip169', '--zip172'].some((f) => args.includes(f));
  // Zip 188 (🎾188.autofinal): the default opens on its step a; `--zip186` builds Zip 186's start instead.
  const newer = zip60 && !zip60only && !older && !['--zip179', '--zip182', '--zip183'].some((f) => args.includes(f));
  const zip186 = newer && args.includes('--zip186');
  // Zip 193 (🎾193.alerts): the default opens on its steps a and b; `--zip188` builds Zip 188's start instead.
  const zip188 = newer && !zip186 && args.includes('--zip188');
  const zip193 = newer && !zip186 && !zip188 && args.includes('--zip193');
  // Zip 195 (🎾195.cleanup): the default opens on its steps a and b; `--zip193` builds Zip 193's start instead.
  const zip195 = newer && !zip186 && !zip188 && !zip193;
  // Zip 200 (🎾200.admin): the default opens on its own three games; `--zip195` builds Zip 195's start instead.
  const zip200 = zip195 && !args.includes('--zip195');
  // Zip 204 (🎾204.deadline): the default opens on its own four games for the note by Pay; `--zip200` builds Zip 200's start instead.
  const zip204 = zip200 && !args.includes('--zip200');
  // Zip 205 (🎾205.tilde): the default opens on its own four games for the "~" on a time with no court booked; `--zip204` builds Zip 204's start instead.
  const zip205 = zip204 && !args.includes('--zip204');
  // Zip 208 (🎾208.credit): the default opens on its own three games for credit going to the next game; `--zip205` builds Zip 205's start instead.
  const zip208 = zip205 && !args.includes('--zip205');
  // Zip 211 (🎾211.moneyweek): the default opens on its own three games for Money > Games across months; `--zip208` builds Zip 208's start instead.
  const zip211 = zip208 && !args.includes('--zip208');
  // Zip 212 (🎾212.finalcall): the default opens on one booked game with 3 in and the final call it would send; `--zip211` builds Zip 211's start instead.
  const zip212 = zip211 && !args.includes('--zip211');
  // Zip 215 (🎾215.adminhome): the default opens on its own four games for the new admin Home; `--zip212` builds Zip 212's start instead.
  const zip215 = zip212 && !args.includes('--zip212');
  const zip183 = zip60 && !zip60only && !older && !newer && !args.includes('--zip179') && !args.includes('--zip182');
  const zip182 = zip60 && !zip60only && !older && !zip183 && !newer && !args.includes('--zip179');
  const zip179 = zip60 && !zip60only && !zip182 && !zip183 && !newer && !['--zip63', '--zip145', '--zip141', '--zip169', '--zip172'].some((f) => args.includes(f));
  const zip172 = !zip179 && !zip182 && !zip183 && !newer && zip60 && !zip60only && !args.includes('--zip63') && !args.includes('--zip145') && !args.includes('--zip141') && !args.includes('--zip169');
  const zip169 = zip60 && !zip60only && !args.includes('--zip63') && !args.includes('--zip145') && !args.includes('--zip141') && !zip172 && !zip179 && !zip182 && !zip183 && !newer;
  const zip133 = zip60 && !zip60only && !args.includes('--zip63') && !args.includes('--zip145') && !zip169 && !zip172 && !zip179 && !zip182 && !zip183 && !newer;
  const built = await buildSmallPreview(Date.now(), { calm: !args.includes('--full'), zip51, zip55: !zip51, zip56: !zip51 && !args.includes('--zip55') && zip56, zip60, zip63: zip60 && !zip60only && !zip133 && !zip169 && !zip172 && !zip179 && !zip182 && !zip183 && !newer && !args.includes('--zip145'), zip66: zip60 && !zip60only, zip133: false, zip140: zip133, zip141: zip133, zip145: args.includes('--zip145'), zip169, zip172, zip179, zip182, zip183, zip186, zip188, zip192, zip193, zip195: zip195 && !zip200, zip200: zip200 && !zip204, zip204: zip204 && !zip205, zip205: zip205 && !zip208, zip208: zip208 && !zip211, zip211: zip211 && !zip212, zip212: zip212 && !zip215, zip215 });
  const { summary } = built;
  // PREVIEW STARTS LIKE LIVE (SITE_RULES): every switch that is on on live, CourtReserve sync among them, every time (scripts/live-switches.ts).
  const sql = built.sql + liveSwitchSql(Date.now());
  summary.push(`Switches: all ${LIVE_SWITCHES_ON.length} that are on on live`);
  for (const s of summary) console.log('  - ' + s);

  if (outFile) writeFileSync(outFile, sql);
  if (dry) {
    console.log(`Dry run: ${sql.split('\n').length} SQL lines built, nothing remote touched.${outFile ? ` Saved to ${outFile}.` : ''}`);
    return;
  }

  const target = guardTarget();
  console.log(`Target checked: ${PREVIEW_DB_NAME} (${target.id}), fake data only.`);

  const dir = join(tmpdir(), 'pickleball-preview-seed');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'seed.sql');
  writeFileSync(file, sql);
  console.log('Loading it into the preview database (this wipes the old fake data first)...');
  wrangler(['d1', 'execute', PREVIEW_DB_NAME, '--remote', '--yes', '--file', file]);

  const counts = runJson(
    "SELECT (SELECT COUNT(*) FROM players) AS players, (SELECT COUNT(*) FROM sessions) AS games, (SELECT COUNT(*) FROM session_players) AS seats, (SELECT COUNT(*) FROM credit_ledger) AS credit_entries, (SELECT COUNT(*) FROM refund_requests) AS cash_outs",
  )[0];
  console.log('Done. Preview database now holds:', JSON.stringify(counts));
  console.log('Organizer PIN for the preview: see docs/PREVIEW_FAKE_DB.md');
}

main().catch((err) => {
  console.error('Seed failed: ' + (err instanceof Error ? err.message : String(err))); if (process.env.SEED_STACK && err instanceof Error) console.error(err.stack);
  process.exit(1);
});
