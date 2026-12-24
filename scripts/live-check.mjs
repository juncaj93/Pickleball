// Zip 185: is the live site fine, seen from outside? Read only, no sign-in, no secrets, and it prints no player data.
//
//   npm run live-check                  the three questions, now
//   node scripts/live-check.mjs --after-deploy   right after a deploy (npm run deploy runs this by itself): also that the page being served
//                                       is the one just built, and that the 5 minute clock has reached the site SINCE the deploy (up to 7 minutes)
//   node scripts/live-check.mjs --outside        what GitHub runs every 2 hours (.github/workflows/outside-check.yml): 3 tries, a minute apart
//   --url https://...                   another address (the forced failure test)
//
// The three questions: the page loads (its own script too), the data answers (/api/up and the players' game list), the clock runs.
// Exit code 0: all fine. 1: something is wrong, one plain line each.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const LIVE = 'https://pickleball.juncaj.net';
const SCRIPT = /<script[^>]+type="module"[^>]+src="([^"]+)"/;

/** The page's own script address in its HTML, or null. */
export const scriptOf = (html) => SCRIPT.exec(html)?.[1] ?? null;

/**
 * One look. `get(path)` answers { status, text } or throws. `built`: the script the page must be serving (after a deploy), or null.
 * @returns {Promise<{ problems: string[], clockMinutes: number | null }>} problems in plain words; none means fine
 */
export async function look(get, built = null) {
  const problems = [];
  const read = async (p) => {
    try {
      return await get(p);
    } catch {
      return { status: 0, text: '' };
    }
  };
  const [page, up, list] = await Promise.all([read('/'), read('/api/up'), read('/api/group')]);
  const script = page.status === 200 ? scriptOf(page.text) : null;
  if (!script) problems.push(page.status === 0 ? 'The site did not answer.' : `The page did not load (${page.status}).`);
  else {
    if (built && script !== built) problems.push('The page is still the old version.');
    const js = await read(script);
    // A missing file answers with the page itself (200), so the words matter, not only the number.
    if (js.status !== 200 || /^\s*<!doctype/i.test(js.text) || js.text.length < 1000) problems.push('The page loads but its script does not.');
  }
  let facts = null;
  try {
    facts = up.status === 200 ? JSON.parse(up.text) : null;
  } catch {
    facts = null;
  }
  let games = null;
  try {
    games = list.status === 200 ? JSON.parse(list.text) : null;
  } catch {
    games = null;
  }
  if (!facts || typeof facts !== 'object' || facts.data !== 'ok') problems.push('The data does not answer.');
  else if (!games || typeof games !== 'object') problems.push(`The game list does not answer (${list.status}).`);
  const clockMinutes = typeof facts?.clockMinutes === 'number' ? facts.clockMinutes : null;
  if (facts && facts.clock === 'late') problems.push(`The 5 minute clock stopped ${clockMinutes} minutes ago.`);
  else if (facts && facts.clock !== 'ok') problems.push('Could not tell if the 5 minute clock runs.');
  return { problems, clockMinutes };
}

/**
 * Look until all is fine or the tries run out. `sinceMs`: also wait for a clock tick after that moment.
 * @returns {Promise<string[]>} what is still wrong
 */
export async function check({ get, tries, waitMs, built = null, sinceMs = null, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let problems = [];
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(waitMs);
    const r = await look(get, built);
    problems = r.problems;
    // Whole minutes, rounded down: "3 minutes ago" is at most 4 minutes ago.
    if (!problems.length && sinceMs !== null && (r.clockMinutes === null || now() - (r.clockMinutes + 1) * 60_000 < sinceMs)) problems = ['The 5 minute clock has not run since the deploy.'];
    if (!problems.length) return [];
  }
  return problems;
}

async function main(argv) {
  const url = (argv.includes('--url') ? argv[argv.indexOf('--url') + 1] : LIVE).replace(/\/$/, '');
  const after = argv.includes('--after-deploy');
  const get = async (p) => {
    const res = await fetch(url + p, { headers: { 'Cache-Control': 'no-cache', 'User-Agent': 'pickleball-live-check' }, signal: AbortSignal.timeout(20_000) });
    return { status: res.status, text: await res.text() };
  };
  let built = null;
  if (after) {
    built = scriptOf(readFileSync('dist/index.html', 'utf8'));
    console.log('Live check: page, data, and the clock running again (up to 7 minutes)...');
  }
  const problems = await check({ get, built, sinceMs: after ? Date.now() : null, tries: after ? 22 : argv.includes('--outside') ? 3 : 1, waitMs: after ? 20_000 : 60_000 });
  if (!problems.length) {
    console.log('LIVE CHECK: all fine. The page loads, the data answers, the clock runs.');
    return 0;
  }
  console.log('LIVE CHECK: something is wrong.');
  for (const p of problems) console.log(`- ${p}`);
  if (after) console.log('Roll back now, then tell Alex: docs/DEPLOY.md, "Right after every deploy".');
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
