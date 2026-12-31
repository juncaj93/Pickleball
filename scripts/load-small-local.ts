// The SMALL preview world (the 10 fixed names, docs/PREVIEW_FAKE_DB.md) as if "now" were the given moment, loaded into a LOCAL sqlite
// file (never Cloudflare). Used by e2e/zip18.cjs; the bigger world (scripts/load-seed-local.ts) stays for the older browser tests.
//   npx vite-node scripts/load-small-local.ts -- <file.sqlite> [ISO time, default now] [--calm] [--zip49] [--zip51] [--zip55]   (--calm = the calm profile; with
//   --zip55 it is the preview profile of Zip 55: e2e/zip55.cjs; with
//   --zip49 it is the preview profile of Zip 49: e2e/zip49.cjs; with --zip51 the preview profile of Zip 51: e2e/zip51.cjs; with --zip55 --zip56 the
//   preview profile of Zip 56: e2e/zip56.cjs; with --zip55 --zip60 Zip 60's: no tournament open, e2e/zip60.cjs; add --zip66 for Zip 66's played-lately game, e2e/zip66.cjs)
import { rmSync } from 'node:fs';
import { liveSwitchSql } from './live-switches';
import { createNodeD1 } from '../dev/nodeD1';
import { buildSmallPreview } from './preview-world-small';

const calm = process.argv.includes('--calm');
const zip49 = process.argv.includes('--zip49');
const zip51 = process.argv.includes('--zip51');
const zip55 = process.argv.includes('--zip55');
const zip56 = process.argv.includes('--zip56');
const zip60 = process.argv.includes('--zip60');
const zip66 = process.argv.includes('--zip66');
const zip63 = process.argv.includes('--zip63');
const zip133 = process.argv.includes('--zip133');
const zip140 = process.argv.includes('--zip140');
const zip141 = process.argv.includes('--zip141');
const zip169 = process.argv.includes('--zip169');
const zip192 = process.argv.includes('--zip192');
// --live: every switch that is on on live (scripts/live-switches.ts), as the preview has them. --zip200: Zip 200's calm screen.
const live = process.argv.includes('--live');
const zip200 = process.argv.includes('--zip200');
const zip211 = process.argv.includes('--zip211');
const zip215 = process.argv.includes('--zip215');
const [out, at] = process.argv.slice(2).filter((a) => a !== '--' && a !== '--calm' && a !== '--zip49' && a !== '--zip51' && a !== '--zip55' && a !== '--zip56' && a !== '--zip60' && a !== '--zip66' && a !== '--zip63' && a !== '--zip133' && a !== '--zip140' && a !== '--zip141' && a !== '--zip169' && a !== '--zip192' && a !== '--live' && a !== '--zip200' && a !== '--zip211' && a !== '--zip215');
if (!out) throw new Error('Usage: vite-node scripts/load-small-local.ts -- <file.sqlite> [ISO time]');
const startMs = at ? Date.parse(at) : Date.now();
if (Number.isNaN(startMs)) throw new Error(`Not a time: ${at}`);
const { sql, summary } = await buildSmallPreview(startMs, { calm, zip49, zip51, zip55, zip56, zip60, zip66, zip63, zip133, zip140, zip141, zip169, zip192, zip200, zip211, zip215 });
rmSync(out, { force: true });
const db = createNodeD1(out);
db.raw.exec(sql + (live ? liveSwitchSql(startMs) : ''));
console.log(`Loaded the small fake world for ${new Date(startMs).toISOString()} into ${out}\n${summary.join('\n')}`);
