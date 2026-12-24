// Zip 48 (speed split): the guard. Builds the site twice, the real way (organizer screens in their own file) and the old way (PB_ONE_FILE=1,
// everything in one file, vite.config.ts), and checks:
// 1. Size budget: a player's first visit (the page, its script and its style file) stays within the Zip 48 size plus a small margin, so the
//    player download cannot silently get fat again. If a change really needs more, raise the budget here on purpose and say why.
// 2. Players get no organizer file: the page names no organizer file, and the player script holds no organizer screen.
// 3. /admin starts the organizer files at once (dist/admin.html), with the organizer style file AFTER the main one.
// 4. Same look on /admin: the style rules /admin ends up with (main file, then organizer file) are, rule for rule and in order, the ones the
//    old one-file build had. Fails, for example, when a new style file is added at the end of src/main.tsx but not to src/admin-late.css.
// 5. The player copy of the credit list styles (src/credit-history.css) is still an exact copy of its block in src/credit-admin.css.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** Zip 48 sizes, gzipped (Sun Nov 15, 2026): script 136.6 KB, style 35.0 KB, page 0.9 KB. Budget = that plus about 3%.
 *  Zip 71 (Nov 20): script 141 -> 141.2 on purpose. Main sat 23 bytes under 141; the one-banner fix (the style news as the date card's
 *  second line, src/pages/PlayerHome.tsx) adds about 60 bytes gzipped to the player script. Game night's own code is in the tournament chunk.
 *  Zip 74 (Nov 20): script 141.2 -> 141.5 on purpose. The two game night alerts at the top of Home (shorter games, the Final) and the
 *  trophy badge sit with the other tournament alerts in src/pages/PlayerHome.tsx and src/AlertCard.tsx: about 230 bytes gzipped (141.43 KB). */
// Zip 76: 141.5 to 142.3 on purpose (the Drop out money words, Full, Is this you Back, the Want in time and the Nice toast, about 0.7 KB).
// Zip 77: 142.3 to 143.3 on purpose. Back closes the open sheet (the 🎾75 audit): every sheet of the site is in the player script, so its
// history steps are too (src/backStack.ts, about 650 bytes gzipped); plus the 2 second check and the server clock readings (src/livecore.ts).
// The reveal itself and its clock math are in the tournament chunk. Main (Zip 76) 142.08 KB, this zip 143.10 KB; the first visit total 177.8 -> 179.
// Zip 80: 143.3 to 143.6 on purpose. /setup on a site that is set up asks /api/status first and says "Already set up" (the 🎾75 audit), and the
// Venmo note names each date once ("4 games on Thu Nov 19"): main (Zip 79) 143.11 KB, this zip 143.44 KB; the first visit 176.7 -> 177.0.
// Zip 83: 143.6 to 144.6 on purpose. The gold cup on every player Home (its drawing, the round button, the one GET on a tap, and a safe loader
// that shows "Could not load" instead of a blank page if the wall's own file cannot be fetched): about 1.0 KB gzipped (main 143.2, this zip
// 144.5). The Champions wall itself is its own file (ChampionsSheet), fetched only on the first tap.
// Zip 85: 144.6 to 145.6 on purpose: the You owe card for a tournament ticket owed after Didn't pay on the night (Pay sheet, I paid) and
// the night hold (a phone left on during the tournament night keeps checking).
// Zip 86: the tournament's row in the player's week list (src/TourWeekRow.tsx, its placement and Lock in rule in PlayerHome) and the player
// rhythm: main (Zip 85) 145.50 KB script + 33.13 KB style, this zip 146.34 + 33.54; the first visit about 179.5 -> 180.8.
// Zip 90: 146.5 to 147.0 on purpose (total 181.2 to 181.8): the prize reveal's header masking has to live on Home itself (the medal and
// credit held back until each card is flipped, the chip's hold, the one-row player header rules), about 0.5 KB script and 0.35 KB style
// gzipped; the reveal itself (cards, flight, burst) stays in the lazy TourAwards file. Main (Zip 89) about 146.2 KB script, this zip 146.7.
// Zip 102: script 147.0 to 147.5 (the skin store starts from the first paint, about 0.2 KB gzipped), total 181.8 to 182.3.
// Zip 163: script 147.5 to 147.9 on purpose (total 182.3 to 182.7): the tournament's game-card row is back in the player's games list
// (src/TourListRow.tsx, src/tourRow.ts, shared/slimTour.ts listTourOf; about 0.2 KB gzipped, close to what Zip 162 removed). Main 147.4 KB.
// Zip 167: script 147.9 to 148.1, total 182.7 to 183.0 on purpose (the quiet "Didn't pay" link, its hook and the take-back wording, about 0.4 KB).
// Zip 169: total 183.0 to 184.0 on purpose (measured 183.84; script and style stay inside their own limits): "Verifying payment" (spinner, words, link) on
// the game card, the slim row, the list row and the Pay sheet, the Pay later link, the compact "I'm in" with its icon, and the blue Pay button; about 1.1 KB gzipped.
// Zip 169 (size fix): total 184.0 to 184.1 on purpose (measured 184.02): the Verifying block's sizes in px with the modest Larger Text growth.
// Zip 172: script 148.1 to 148.7, total 184.1 to 184.7 on purpose (measured 148.63 and 184.59): two courts on the player card (the quiet
// "2 courts" label, "Court 15+16", the map lighting both courts, the 2-court price note), about 0.5 KB gzipped.
// Zip 178: script 148.7 to 149.7, total 184.7 to 185.7 on purpose (measured 149.6): closed alerts saved per player (src/dismissals.ts: the save
// with retries, View as, sending up the phone's old memory), about 1 KB gzipped.
// Zip 179: script 149.7 to 150.5, total 185.7 to 186.5 on purpose (measured 150.42 script): up to 3 guests on the player card (their names, which one
// to remove, the spots still owed) and Pay coming back after paid, about 0.8 KB gzipped.
// Zip 180: script 150.5 to 153.4, total 186.5 to 189.4 on purpose (measured 153.3): the instant first view now draws what the loaded page shows
// (header, courts, guests, medals, the tournament banner and row, the buttons held, money rows' room), about 2.9 KB gzipped.
// Zip 182: script 153.4 to 153.8, total 189.4 to 189.8 on purpose (measured 153.6): the credit alert says whose money it is when guests are in it.
// Zip 183: script 153.8 to 154.1, total 189.8 to 190.1 on purpose: a Pickup tourney's card at the top of Home, in the saved first
// view too, and Home following its night, about 0.25 KB gzipped (the night's screens themselves stay in the tournament file).
// Zip 186: 154.1 to 154.2. No player code changed (the built files differ only in file names and the short names the build picks, 33 bytes; main was at 154.0996).
export const BUDGET = { scriptKB: 154.2, styleKB: 36.5, pageKB: 1.5, totalKB: 190.1 };

const ROOT = join(__dirname, '..');
let split = '';
let one = '';

function build(outDir: string, extraEnv: Record<string, string> = {}) {
  execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production', APP_BUILD: 'zip48-test', ...extraEnv },
    stdio: 'pipe',
  });
}

const asset = (dir: string, re: RegExp) => {
  const hits = readdirSync(join(dir, 'assets')).filter((f) => re.test(f));
  if (hits.length !== 1) throw new Error(`expected one ${re} in ${dir}/assets, found ${hits.join(', ') || 'none'}`);
  return hits[0];
};
const read = (dir: string, f: string) => readFileSync(join(dir, f), 'utf8');
const gzKB = (text: string) => gzipSync(Buffer.from(text), { level: 9 }).length / 1024;

/**
 * Zip 55: a rule that only names the tournament's own classes (.tc-..., .tm-..., the .tc card itself, the tm- sheets), or an @media block made
 * only of such rules. Such a rule can only style the tournament's own elements, so its place in the file order changes nothing else.
 */
export function isTournamentRule(rule: string): boolean {
  // Zip 59: the ticket punch's keyframes (named tc-...): they only move the tournament's own elements.
  if (/^@keyframes\s+(tc|tm)-/.test(rule)) return true;
  // Zip 63: a container query (the ticket card sizes its top line to itself) counts like a media query.
  const m = /^@(?:media|container)[^{]*\{([\s\S]*)\}$/.exec(rule);
  if (m) {
    const inner = cssRules(m[1]);
    return inner.length > 0 && inner.every(isTournamentRule);
  }
  const brace = rule.indexOf('{');
  if (brace < 0) return false;
  const selectors = rule.slice(0, brace).split(',');
  // Every selector must name a tournament class (it may also sit under :root, html or a theme attribute, which only narrows it).
  return selectors.every((sel) => /\.(tc|tm)(-[a-z0-9-]+)?\b/.test(sel));
}

/** Top-level CSS rules of a minified file, in order (an @media block counts as one). */
export function cssRules(css: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  let quote: string | null = null;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        out.push(css.slice(start, i + 1).trim());
        start = i + 1;
      }
    } else if (c === ';' && depth === 0) {
      out.push(css.slice(start, i + 1).trim());
      start = i + 1;
    }
  }
  return out.filter(Boolean);
}

/**
 * What actually decides the look: when the same rule appears twice, the later copy always wins over the earlier one (same selector, same
 * strength, later), so the earlier copy can be dropped without changing anything on screen.
 */
export function effective(rules: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = rules.length - 1; i >= 0; i--) {
    if (seen.has(rules[i])) continue;
    seen.add(rules[i]);
    out.push(rules[i]);
  }
  return out.reverse();
}

beforeAll(() => {
  split = mkdtempSync(join(tmpdir(), 'pb-zip48-split-'));
  one = mkdtempSync(join(tmpdir(), 'pb-zip48-one-'));
  build(split);
  build(one, { PB_ONE_FILE: '1' });
}, 240_000);

afterAll(() => {
  for (const d of [split, one]) if (d) rmSync(d, { recursive: true, force: true });
});

describe('Zip 48: the player download', () => {
  it('stays within the size budget', () => {
    const page = read(split, 'index.html');
    const script = read(split, `assets/${asset(split, /^index-.*\.js$/)}`);
    const style = read(split, `assets/${asset(split, /^index-.*\.css$/)}`);
    const sizes = { pageKB: gzKB(page), scriptKB: gzKB(script), styleKB: gzKB(style) };
    const total = sizes.pageKB + sizes.scriptKB + sizes.styleKB;
    expect(sizes.scriptKB, `player script ${sizes.scriptKB.toFixed(1)} KB gzipped`).toBeLessThanOrEqual(BUDGET.scriptKB);
    expect(sizes.styleKB, `player style ${sizes.styleKB.toFixed(1)} KB gzipped`).toBeLessThanOrEqual(BUDGET.styleKB);
    expect(sizes.pageKB).toBeLessThanOrEqual(BUDGET.pageKB);
    expect(total, `player first visit ${total.toFixed(1)} KB gzipped`).toBeLessThanOrEqual(BUDGET.totalKB);
    // Before Zip 48 (main 1b06c34..b8ba448, the same measure): script 227.0 KB + style 46.6 KB. The split must keep at least 80 KB of that off.
    expect(227.0 + 46.6 - (sizes.scriptKB + sizes.styleKB)).toBeGreaterThan(80);
  });

  it('names no organizer file and holds no organizer screen', () => {
    const page = read(split, 'index.html');
    expect(page).not.toMatch(/AdminEntry|zip11-|tournamentSchedule-/);
    const script = read(split, `assets/${asset(split, /^index-.*\.js$/)}`);
    // Zip 144: the organizer file plus its tab files (Players, Money, History, Settings: src/pages/admin/tabFiles.ts, fetched when opened).
    const tabFiles = readdirSync(join(split, 'assets')).filter((f) => /^(PlayersTab|MoneyTab|HistoryTab|SettingsTab)-.*\.js$/.test(f));
    expect(tabFiles.length, 'one file per tab').toBe(4);
    const admin = [`assets/${asset(split, /^AdminEntry-.*\.js$/)}`, ...tabFiles.map((f) => `assets/${f}`)].map((f) => read(split, f)).join('\n');
    // The player file names no tab file either: they are reached only through the organizer file.
    for (const f of tabFiles) expect(script.includes(f), `${f} in the player file`).toBe(false);
    // Words only the organizer screens draw: in the organizer files, not in the player file.
    for (const w of ['Feature switches', 'Cancel game', 'Mark refunded', 'Add game', 'Edit game', 'Venue charge']) {
      expect(admin.includes(w), `"${w}" in the organizer file`).toBe(true);
      expect(script.includes(w), `"${w}" in the player file`).toBe(false);
    }
    // The player file only reaches the organizer file through the one on-demand import.
    expect(script.match(/AdminEntry-[\w-]+\.js/g)?.length ?? 0).toBeGreaterThan(0);
    expect(script).not.toMatch(/^import[^;]*AdminEntry/m);
  });
});

describe('Zip 48: /admin', () => {
  it('admin.html is the same page plus the organizer files, style after the main style', () => {
    const page = read(split, 'index.html');
    const admin = read(split, 'admin.html');
    const js = asset(split, /^AdminEntry-.*\.js$/);
    const css = asset(split, /^AdminEntry-.*\.css$/);
    const added = admin.split('\n').filter((l) => !page.split('\n').includes(l));
    expect(added.map((l) => l.trim())).toEqual([
      '<!-- Zip 48: /admin only. The organizer files, started at once (vite.config.ts, adminPage). -->',
      `<link rel="modulepreload" crossorigin href="/assets/${js}">`,
      // The server code the organizer file and View as's copy share (Zip 81: now named venueHours, the venue hours code moved into it out of the
      // player's file; named zip11 until Zip 57; the build now names the same shared file after
      // shared/tournamentSchedule.ts, one of the modules in it; Zip 114: the same shared file, now named after shared/tournamentClash.ts, which the
      // downgrade's server code also reads; Zip 135: the same shared file, now named after shared/americanoRule.ts, the Americano ranking words
      // History's server code and the organizer's Standings both read).
      `<link rel="modulepreload" crossorigin href="/assets/${asset(split, /^(zip11|tournamentSchedule|venueHours|tournamentClash|americanoRule)-.*\.js$/)}">`,
      // Zip 56: the ticket rules (shared/tournamentTickets.ts), shared by the organizer file, the player's tournament file and View as's copy of
      // the server, so the build keeps them in one small file of their own (no style). Zip 66: that file also holds the new shared helpers
      // (shared/tournamentNudge.ts), so the build names it after them. Zip 72: the score words (shared/scores.ts) join the same file, and the
      // build names it after them. Zip 115: Pick your partner's pair rules (shared/partner.ts) join it too, and the build names it after them.
      // Zip 175: the same file, same size, now named after shared/levelCheck.ts.
      `<link rel="modulepreload" crossorigin href="/assets/${asset(split, /^(tournament(Tickets|Nudge)|scores|partner|levelCheck)-.*\.js$/)}">`,
      // Zip 55: the tournament calendar and level list, shared with the player's tournament file (src/tournament/parts.tsx), and its style.
      `<link rel="modulepreload" crossorigin href="/assets/${asset(split, /^parts-.*\.js$/)}">`,
      `<link rel="stylesheet" crossorigin href="/assets/${asset(split, /^parts-.*\.css$/)}">`,
      `<link rel="stylesheet" crossorigin href="/assets/${css}">`,
    ]);
    // Nothing of the page was lost.
    expect(admin.split('\n').filter((l) => !added.includes(l))).toEqual(page.split('\n'));
    const mainCss = asset(split, /^index-.*\.css$/);
    expect(admin.indexOf(`/assets/${mainCss}`)).toBeGreaterThan(0);
    expect(admin.indexOf(`/assets/${css}`)).toBeGreaterThan(admin.indexOf(`/assets/${mainCss}`));
  });

  it('gets exactly the old style order, rule for rule', () => {
    // Zip 55: the tournament's own rules (src/tournament/tournament.css, now in the shared parts-*.css, and src/pages/admin/tournament-admin.css)
    // only ever name the tournament's own classes (tc-, tm-), so where they sit in the order cannot change any other screen: they are checked
    // for that below and left out of the order comparison. Every other rule keeps exactly the old order.
    const tour = (r: string) => isTournamentRule(r);
    const partsRules = cssRules(read(split, `assets/${asset(split, /^parts-.*\.css$/)}`));
    expect(partsRules.length).toBeGreaterThan(20);
    expect(partsRules.filter((r) => !tour(r))).toEqual([]);
    const mainRules = cssRules(read(split, `assets/${asset(split, /^index-.*\.css$/)}`)).filter((r) => !tour(r));
    const adminRules = cssRules(read(split, `assets/${asset(split, /^AdminEntry-.*\.css$/)}`)).filter((r) => !tour(r));
    const oldRules = cssRules(read(one, `assets/${asset(one, /^index-.*\.css$/)}`)).filter((r) => !tour(r));
    expect(oldRules.length).toBeGreaterThan(2000);
    const now = effective([...mainRules, ...adminRules]);
    const before = effective(oldRules);
    // First difference, in words, if any.
    const at = now.findIndex((r, i) => r !== before[i]);
    expect(at === -1 ? null : { at, now: now[at]?.slice(0, 120), before: before[at]?.slice(0, 120) }).toBeNull();
    expect(now.length).toBe(before.length);
    // The Christmas skin still comes last on /admin (its rules sit under html[data-skin='christmas']).
    expect(now[now.length - 1]).toMatch(/skin/);
  });

  it('the one-file build really is the old layout (no organizer file of its own styles)', () => {
    expect(readdirSync(join(one, 'assets')).filter((f) => /^AdminEntry-.*\.css$/.test(f))).toEqual([]);
  });
});

describe('Zip 48: the player copy of the credit list styles', () => {
  it('is an exact copy of its block in credit-admin.css', () => {
    const copy = readFileSync(join(ROOT, 'src/credit-history.css'), 'utf8');
    const block = copy.slice(copy.indexOf('.credit-history {'));
    expect(block.length).toBeGreaterThan(100);
    expect(readFileSync(join(ROOT, 'src/credit-admin.css'), 'utf8')).toContain(block.trimEnd());
  });
});
