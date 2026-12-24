// Zip 191: the outside check tells Alex by Telegram, straight to Telegram, so it works with the whole site down.
// One message when the site goes down, one when it is fine again, nothing in between, no email.
//
//   node scripts/outside-tell.mjs <state file> <found file>     .github/workflows/outside-check.yml runs this after the look
//
// The state file remembers "already told" (GitHub keeps it between runs). The logs of a public repository are public, so this prints
// no token, no chat ID, no address with the token in it and none of Telegram's answer but its number and its one line of reason.
// Exit code 1, a red run in GitHub: a secret is missing, or Telegram did not take the message (nothing is remembered; the next run tries again).
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const LIVE = 'https://pickleball.juncaj.net';

export const eastern = (ms) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'America/Detroit', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
    .format(ms)
    .replace(' at ', ', ')
    .replace(/\u202f/g, ' ');

export function words({ down, test, problems, now }) {
  const lines = [`${test ? 'TEST: ' : ''}${down ? '🔴 The pickleball site has a problem.' : '✅ The pickleball site is fine again.'}`];
  if (test) lines.push('Only a test. The real site is fine.');
  if (down) lines.push(...(problems.length ? problems : ['- The check itself could not run.']));
  lines.push(`${down ? 'Seen' : 'Checked'} ${eastern(now)} Eastern.`, LIVE);
  return lines.join('\n');
}

/** What this run has to say. A test never touches the real memory, and the next normal run that finds the site fine ends it. */
export function plan({ fine, pretend, state }) {
  if (pretend) return !fine && !state.test ? [{ key: 'test', down: true }] : [];
  const out = [];
  if (!fine && !state.real) out.push({ key: 'real', down: true });
  if (fine && state.real) out.push({ key: 'real', down: false });
  if (fine && state.test) out.push({ key: 'test', down: false });
  return out;
}

export async function send(env, text, doFetch = fetch) {
  let res;
  try {
    res = await doFetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, link_preview_options: { is_disabled: true } }),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    // Never the error itself: it can carry the address, and the address carries the token.
    throw new Error('Telegram did not answer.');
  }
  const body = await res.json().catch(() => null);
  if (res.ok && body?.ok === true) return;
  let why = typeof body?.description === 'string' ? body.description : '';
  for (const secret of [env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID]) if (secret) why = why.split(secret).join('***');
  throw new Error(`Telegram refused the message (${res.status}). ${why}`.trim());
}

/** Send what there is to say. `remember(state)` is called after each message Telegram took. */
export async function tell({ env, fine, pretend, problems, state, remember, fetch: doFetch, now = Date.now() }) {
  const missing = ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'].filter((n) => !env[n]?.trim());
  if (missing.length) throw new Error(`Missing GitHub secret: ${missing.join(' and ')}. Settings > Secrets and variables > Actions.`);
  const clean = { TELEGRAM_BOT_TOKEN: env.TELEGRAM_BOT_TOKEN.trim(), TELEGRAM_CHAT_ID: env.TELEGRAM_CHAT_ID.trim() };
  let kept = { real: !!state.real, test: !!state.test };
  const said = plan({ fine, pretend, state: kept });
  for (const m of said) {
    await send(clean, words({ down: m.down, test: m.key === 'test', problems, now }), doFetch);
    kept = { ...kept, [m.key]: m.down };
    remember(kept);
  }
  return said;
}

async function main([stateFile, foundFile]) {
  const read = (file) => {
    try {
      return readFileSync(file, 'utf8');
    } catch {
      return '';
    }
  };
  let state = {};
  try {
    state = JSON.parse(read(stateFile)) ?? {};
  } catch {
    state = {};
  }
  const remember = (next) => {
    mkdirSync(path.dirname(stateFile), { recursive: true });
    writeFileSync(stateFile, JSON.stringify(next));
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'changed=yes\n');
  };
  try {
    const said = await tell({
      env: process.env,
      fine: process.env.FINE === 'yes',
      pretend: process.env.PRETEND === 'true',
      problems: read(foundFile).split('\n').filter((l) => l.startsWith('- ')),
      state,
      remember,
    });
    console.log(said.length ? `Sent ${said.length} Telegram message(s).` : 'Nothing new to say.');
    return 0;
  } catch (err) {
    console.log(`::error::${err.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
