/* Zip 181 (🎾181.audit): every screen, for the player, the organizer, View only and View as, in light and dark at 320 to 430 px and iPhone Air (420).
 * The full fake world on Tue Dec 22, 2026: games this week, next week and two or more weeks out, two 2 court games, up to 3 guests, credit, unpaid
 * people and a tournament. On every screen: no sideways scroll, no words cut off or past the edge, no "undefined" or "NaN", no long dash,
 * no page error, and every control big enough to tap. Pictures go to .data/zip181-sweep (SWEEP_SHOTS=1).
 *
 *   SWEEP_TEXT=130: the same with larger text.
 *   node e2e/zip181-sweep.cjs [player] [admin] [viewonly] [viewas]     (also run by npm run test:e2e -- zip181-sweep)
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
process.env.ORGANIZER_READONLY_PIN = '555111';
const { boot, ROOT } = require('./zip74-boot.cjs');
const SHOTS = path.join(ROOT, '.data', 'zip181-sweep');
const parts = process.argv.slice(2).filter((x) => /^[a-z]+$/.test(x));
const wants = (p) => parts.length === 0 || parts.includes(p);
const NOW = Date.parse('2026-12-22T19:00:00.000Z'); // Tue Dec 22, 2:00 PM Eastern, a game tonight
const WIDTHS = (process.env.SWEEP_WIDTHS ?? '320,360,375,390,393,420,430').split(',').map(Number);
const looks = WIDTHS.flatMap((w) => ['light', 'dark'].map((s) => [w, s]));
const problems = new Map();
// Zip 194: the switches that are on on the live site (Dec 24, 2026). The fake world starts without a few of them (CourtReserve sync is the big one:
// it changes every organizer card), so without this the sweep looked at screens nobody has any more.
const LIVE_SWITCHES = `acting_others adjust_credit admin_r2 admin_r3 admin_undo admin_v2 after_game_card alert_cards alerts_cleanup auto_finalize booking_hours
  card_cleanup card_time_buttons cheaper_fix checkin_pay_line christmas_skin color_cleanup courtreserve_sync deadline_notes early_bird extended_time game_day_card
  game_day_text guest_spot home_collapse home_screen_tip instant_taps last_call_texts late_fee_split late_fees money_note money_rework overachiever pay_always
  pay_note pay_sheet player_cards player_fix1 players_redo players_sheet_redo quick_tourney seat_dots second_chance short_games speed_direct_load
  speed_fewer_queries speed_last_screen_admin speed_last_screen spent_totals swap_button tap_guard_fix texts_r2 time_shift tonight_glow totals_refresh
  tournaments unpaid_nudge venmo_auto_paid venmo_request venue_alert`.trim().split(/\s+/).map((x) => `${x}_on`);
function asLive(dbFile) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA busy_timeout = 5000');
  const { id } = db.prepare('SELECT id FROM groups LIMIT 1').get();
  const on = new Set(db.prepare("SELECT task FROM task_log WHERE session_id IS NULL AND kind = 'mark'").all().map((r) => r.task));
  const add = LIVE_SWITCHES.filter((t) => !on.has(t));
  const put = db.prepare("INSERT INTO task_log (id, group_id, session_id, task, kind, at) VALUES (?, ?, NULL, ?, 'mark', ?)");
  for (const t of add) put.run(crypto.randomUUID(), id, t, new Date(NOW).toISOString());
  // And the longest tournament name there is on live ("The Cold Open" is 8 letters shorter).
  db.prepare("UPDATE tournaments SET name = 'The Americano Classic' WHERE name = 'The Cold Open'").run();
  db.close();
  return add;
}
let screens = 0;

/** Everything wrong with what is on the page now (runs in the page). `root`: only inside it (an open sheet). */
function look(rootSel) {
  const root = (rootSel && [...document.querySelectorAll(rootSel)].pop()) || document.body;
  const out = [];
  const vw = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > window.innerWidth) out.push(`the page is ${document.documentElement.scrollWidth} px wide on ${window.innerWidth}`);
  const seen = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !e.closest('.sr-only, .hv2-a11y, [aria-hidden="true"]') && e.getBoundingClientRect().width > 1;
  const seen2 = (e) => e.checkVisibility() && e.getBoundingClientRect().width > 1;
  const name = (e) => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(' ').slice(0, 2).join('.')} "${(e.innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 50)}"`;
  // A strip that scrolls sideways on purpose (the ticker, a row of chips) may run past the edge.
  const strip = (e) => {
    for (let p = e; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return true;
    return false;
  };
  for (const e of root.querySelectorAll('*')) {
    const words = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!words || !seen(e) || /^(OPTION|SCRIPT|STYLE)$/.test(e.tagName)) continue;
    const st = getComputedStyle(e);
    const r = e.getBoundingClientRect();
    // (A very long name in the header ends in "..." on purpose, docs/SITE_RULES.md.)
    // (A long tournament name on the organizer's card shrinks, then ends in "..." on a phone narrower than Alex's: Zip 146.)
    if (!strip(e) && !e.closest('[class*="ticker"], [class*="marquee"], header h1') && !(vw < 420 && e.matches('.tm-hc-name'))) {
      if (r.right > vw + 1 || r.left < -1) out.push(`past the edge: ${name(e)}`);
      for (let p = e; p && p !== root.parentElement; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (ps.overflowX === 'visible' && ps.overflowY === 'visible') continue;
        if (p === e ? e.scrollWidth > e.clientWidth + 1 && st.display !== 'inline' : r.right > p.getBoundingClientRect().right + 1.5) {
          out.push(`cut off: ${name(e)}`);
          break;
        }
        if (/hidden|clip/.test(ps.overflowY) && (p === e ? e.scrollHeight > e.clientHeight + 3 && st.display !== 'inline' : r.bottom > p.getBoundingClientRect().bottom + 3 && r.top < p.getBoundingClientRect().bottom)) {
          out.push(`cut off below: ${name(e)}`);
          break;
        }
      }
    }
  }
  const text = root.innerText;
  for (const m of text.match(/.{0,30}(undefined|NaN|\[object|\bnull\b|—|Invalid Date|\$-|-\$).{0,30}/g) ?? []) out.push(`words: ${m.trim()}`);
  // A folded canceled game: the word at most twice (its heading and its pill), never a third time as its second line.
  for (const row of root.querySelectorAll('.hv2-short')) if (seen2(row) && ((row.innerText || '').match(/\bCanceled\b/gi) || []).length > 2) out.push(`Canceled said three times: ${name(row)}`);
  // The player balls stay inside their card (12 in on a "tonight" card ran 34 px too far).
  for (const row of root.querySelectorAll('.dots')) {
    const card = row.closest('article, .card');
    const last = [...row.querySelectorAll('.ball')].filter(seen2).pop();
    if (!card || !last) continue;
    const edge = card.getBoundingClientRect().right - parseFloat(getComputedStyle(card).paddingRight);
    if (last.getBoundingClientRect().right > edge + 2) out.push(`balls past the card's edge: ${name(card)}`);
  }
  // Zip 194: the round badge on a date tile's corner never covers the day word (TONIGHT lost its T on the organizer's cards).
  for (const badge of root.querySelectorAll('[data-cr-badge], .tile-check')) {
    const tag = badge.parentElement?.querySelector('.day-tag');
    if (!tag || !seen2(badge) || !seen2(tag)) continue;
    const words = document.createRange();
    words.selectNodeContents(tag);
    const t = words.getBoundingClientRect();
    const c = badge.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(tag).fontSize);
    // The capital letters themselves: about 0.73 of the letter size, centered in the line.
    const top = t.top + (t.height - size * 0.73) / 2;
    const far = Math.hypot(c.left + c.width / 2 - Math.min(t.right, c.left + c.width / 2), c.top + c.height / 2 - top);
    if (far < c.width / 2 - 0.75) out.push(`the badge covers ${Math.round((c.width / 2 - far) * 10) / 10} px of "${tag.textContent}"`);
  }
  // Two pieces of words, or words and a button beside them, drawn on top of each other in one card.
  for (const card of root.querySelectorAll('article, .card, dialog[open] .sheet-body')) {
    const bits = [...card.querySelectorAll('*')].filter((e) => seen(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).slice(0, 160).map((e) => {
      const range = document.createRange();
      const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
      range.setStart(own[0], 0);
      range.setEnd(own[own.length - 1], own[own.length - 1].length);
      return [e, own.length === 1 ? [...range.getClientRects()] : []];
    });
    for (const b of card.querySelectorAll('button, a[href]')) if (seen(b) && !(b.innerText || '').trim()) bits.push([b, [(b.querySelector('svg') ?? b).getBoundingClientRect()]]);
    for (let i = 0; i < bits.length; i++)
      for (let j = i + 1; j < bits.length; j++) {
        const [a, xs] = bits[i];
        const [b, ys] = bits[j];
        if (a.contains(b) || b.contains(a)) continue;
        // Line by line: a small note that wraps to a second line is not on top of the words before it.
        if (xs.some((x) => ys.some((y) => Math.min(x.right, y.right) - Math.max(x.left, y.left) > 3 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 4))) out.push(`on top of each other: ${name(a)} / ${name(b)}`);
      }
  }
  // Controls: at least 40 px to tap one way or the other counting the invisible edge (the site's own floor is 44, measured in the audit scripts).
  for (const b of root.querySelectorAll('button, a[href], select')) {
    if (!seen(b) || b.closest('p, .legal')) continue;
    const r = b.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) continue;
    let up = 0;
    let down = 0;
    const hit = (y) => {
      const t = document.elementFromPoint(r.left + r.width / 2, y);
      return t && (b.contains(t) || t.contains(b) === false && t.closest('button, a, select, label') === b);
    };
    while (up < 30 && r.top - up - 1 > 0 && hit(r.top - up - 1)) up++;
    while (down < 30 && r.bottom + down + 1 < innerHeight && hit(r.bottom + down + 1)) down++;
    if (r.height + up + down < 30 && r.top > 60 && r.bottom < innerHeight - 90) out.push(`small to tap (${Math.round(r.height + up + down)} px): ${name(b)}`);
    if (!(b.innerText || '').trim() && !b.getAttribute('aria-label') && !b.querySelector('[aria-label], title, .sr-only')) out.push(`a control with no name: ${b.outerHTML.slice(0, 90)}`);
  }
  return [...new Set(out)];
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: `zip181-sweep-${process.env.E2E_PORT || 5481}`, port: Number(process.env.E2E_PORT) || 5481, seedIso: '2026-12-22T14:00:00.000Z', nowMs: NOW, calm: false, stages: true });
  // Zip 194: SWEEP_TEXT=130 looks at every screen with the phone's Larger Text (the same way e2e/zip18.cjs does it).
  const text = Number(process.env.SWEEP_TEXT ?? 100);
  const note = async (p, where, w, scheme, root, tag) => {
    screens++;
    if (text !== 100) {
      await p.page.addStyleTag({ content: `html { font-size: ${text}% !important; } body { font-size: ${(17 * text) / 100}px !important; }` });
      await p.page.waitForTimeout(400);
    }
    for (const x of [...(await p.page.evaluate(look, root)), ...p.errors.splice(0).map((e) => `page error: ${e}`)]) {
      const k = `${where} | ${x}`;
      problems.set(k, [...(problems.get(k) ?? []), `${w}${scheme[0]}`]);
    }
    if (process.env.SWEEP_SHOTS && ((w === 390 && scheme === 'light') || (w === 320 && scheme === 'dark') || (w === 420 && scheme === 'dark')))
      await p.page.screenshot({ path: path.join(SHOTS, `${(tag ?? where).replace(/[^a-zA-Z0-9]+/g, '-')}-${w}-${scheme}.png`), fullPage: !root });
  };
  const until = (loc, ms = 1500) => loc.first().waitFor({ timeout: ms }).then(() => true, () => false);
  const shut = async (page) => {
    for (let i = 0; i < 4 && (await page.locator('dialog[open], [data-exit-pop], [role="menu"]').count()); i++) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);
    }
  };
  /** Opens one thing, looks at it, closes it. Not there: said once at the end (never a silent skip). */
  const opens = async (p, where, w, scheme, loc) => {
    if (!(await loc.count())) return void problems.set(`${where} | not there to open`, [...(problems.get(`${where} | not there to open`) ?? []), `${w}${scheme[0]}`]);
    await loc.first().click();
    const ok = await until(p.page.locator('dialog[open], [data-exit-pop], [role="menu"]'), 5000);
    await p.page.waitForTimeout(350);
    if (!ok) problems.set(`${where} | nothing opened`, [...(problems.get(`${where} | nothing opened`) ?? []), `${w}${scheme[0]}`]);
    else await note(p, where, w, scheme, 'dialog[open], [data-exit-pop], [role="menu"]');
    await shut(p.page);
  };

  // ---- the world: two 2 court games, 3 guests on one player, 1 on another, and a tournament with tickets open
  await b.stage('zip172_start');
  await b.stage('zip70_start');
  const d = await b.call('GET', '/api/admin/dashboard');
  const id = (n) => d.players.find((p) => p.name === n).id;
  const two = '00000172-0000-4000-8000-000000000002';
  for (const [who, name] of [['Christopher Vanderberg', 'Bartholomew'], ['Christopher Vanderberg', 'Lee'], ['Christopher Vanderberg', 'Cam'], ['Sage', 'Theodora']]) await b.call('POST', `/api/admin/sessions/${two}/guest`, { playerId: id(who), name });
  // Tonight's 2 court game is full: 12 in with guests.
  for (const [who, name] of [['Vic', 'Sam'], ['Vic', 'Kit'], ['Vic', 'Max'], ['Wren', 'Billy']]) await b.call('POST', '/api/admin/sessions/00000172-0000-4000-8000-000000000001/guest', { playerId: id(who), name });
  const added = asLive(b.dbFile);
  console.log(`  switched on as on live: ${added.join(', ') || 'nothing missing'}`);
  const later = d.sessions.filter((s) => Date.parse(s.startsAt) > NOW + 14 * 86_400_000 && !s.state.flags.canceled);
  if (!later.length) throw new Error('no game two weeks out');
  const weeks = d.sessions.filter((s) => Date.parse(s.startsAt) > NOW).map((s) => Math.floor((Date.parse(s.startsAt) - NOW) / (7 * 86_400_000)));
  if (!d.tournament) throw new Error('no tournament in the world');
  console.log(`  games by week from today: ${[0, 1, 2, 3].map((k) => weeks.filter((x) => x === k).length).join(', ')}; tournament ${d.tournament ? d.tournament.name : 'none'}`);

  const people = ['Vic', 'Wren', 'Zoe', 'Quinn', 'Rowan', 'Parker', 'Reese', 'Sage', 'Christopher Vanderberg'];
  const jobs = [];
  if (wants('player'))
    for (const [w, scheme] of looks)
      jobs.push(async () => {
        // Every person at the two edges, the two people with the most on their screen at every width.
        for (const who of w === 320 || w === 420 ? people : ['Vic', 'Christopher Vanderberg']) {
          const p = await b.pickedPage(who, { width: w, scheme });
          await note(p, `player ${who} Home`, w, scheme);
          const more = p.page.locator('[data-later-toggle], button:has-text("More games"), button:has-text("Show all")');
          if (await more.count()) {
            await more.first().click();
            await p.page.waitForTimeout(400);
            await note(p, `player ${who} Home, every game`, w, scheme);
          }
          if (who === 'Vic' || who === 'Christopher Vanderberg') {
            await opens(p, 'player Pay sheet', w, scheme, p.page.locator('main a.pay-btn, main .pay-btn'));
            await opens(p, 'player Drop out', w, scheme, p.page.locator('[data-exit]'));
            if (await p.page.locator('header [data-credit-chip]').count()) await opens(p, 'player credit sheet', w, scheme, p.page.locator('header [data-credit-chip]'));
          }
          await p.ctx.close();
        }
        const p = await b.newPage({ width: w, scheme });
        await p.page.goto(`${b.BASE}/`);
        await until(p.page.locator('.name-grid'), 15000);
        await note(p, 'player Who are you', w, scheme);
        await p.ctx.close();
      });
  const adminTour = async (p, who, w, scheme) => {
    const tab = async (label) => {
      await p.page.locator('.tabbar button', { hasText: label }).first().click();
      await p.page.waitForTimeout(700);
    };
    await note(p, `${who} Home`, w, scheme);
    const all = p.page.locator('main button', { hasText: /^Show all/ });
    if (await all.count()) {
      await all.first().click();
      await p.page.waitForTimeout(400);
      await note(p, `${who} Home, every game`, w, scheme);
    }
    await opens(p, `${who} Players sheet`, w, scheme, p.page.locator(`#session-${two} [data-paid-cell]`));
    await opens(p, `${who} game menu`, w, scheme, p.page.locator(`#session-${two} button[aria-label^="Game menu"]`));
    await tab('Players');
    await note(p, `${who} Players`, w, scheme);
    await tab('Money');
    await note(p, `${who} Money`, w, scheme);
    for (const seg of ['Games', 'Credit', 'Totals', 'Owed', 'Months']) {
      const s = p.page.locator('main button, main [role="tab"]').filter({ hasText: new RegExp(`^${seg}`) });
      if (!(await s.count())) continue;
      await s.first().click();
      await p.page.waitForTimeout(700);
      await note(p, `${who} Money ${seg}`, w, scheme);
    }
    await shut(p.page);
    await tab('History');
    await note(p, `${who} History`, w, scheme);
    await tab('Settings');
    await note(p, `${who} Settings`, w, scheme);
    // Every section, and the ones inside them (a tap on each closed one, so each loads what it shows).
    for (let round = 0; round < 3; round++) {
      await p.page.evaluate(() => document.querySelectorAll('main details:not([open]) > summary').forEach((x) => x.checkVisibility() && x.click()));
      await p.page.waitForTimeout(500);
    }
    await p.page.waitForTimeout(400);
    await note(p, `${who} Settings, all open`, w, scheme);
  };
  if (wants('admin')) for (const [w, scheme] of looks) jobs.push(async () => {
    const p = await b.adminHome({ width: w, scheme });
    await adminTour(p, 'admin', w, scheme);
    await p.ctx.close();
  });
  if (wants('viewonly')) for (const [w, scheme] of looks.filter(([w]) => [320, 390, 420].includes(w))) jobs.push(async () => {
    const p = await b.newPage({ width: w, scheme });
    const r = await p.ctx.request.post(`${b.BASE}/api/admin/login`, { data: { pin: '555111' }, headers: { Origin: b.BASE } });
    if (!r.ok()) throw new Error(`view only sign-in: ${r.status()}`);
    await p.page.goto(`${b.BASE}/admin`);
    await p.page.locator('.tabbar').waitFor({ timeout: 30000 });
    await p.page.waitForTimeout(1000);
    await adminTour(p, 'view only', w, scheme);
    await p.ctx.close();
  });
  if (wants('viewas')) for (const [w, scheme] of looks.filter(([w]) => [320, 390, 420].includes(w))) jobs.push(async () => {
    for (const who of ['Vic', 'Christopher Vanderberg']) {
      const p = await b.adminHome({ width: w, scheme });
      await p.page.locator('header').getByRole('button', { name: /View as/ }).click();
      const pick = p.page.locator('dialog[open]');
      await pick.waitFor();
      await p.page.waitForTimeout(300);
      if (who === 'Vic') await note(p, 'View as sheet', w, scheme, 'dialog[open]');
      await pick.getByRole('button', { name: who }).first().click();
      await p.page.waitForTimeout(150);
      await note(p, `View as ${who}, loading`, w, scheme);
      // The Viewing as card looks the same while the page loads (it used to start as another bar and jump).
      const bar = () => p.page.evaluate(() => { const e = document.querySelector('.demo-bars'); return e ? `${e.lastElementChild.className} ${Math.round(e.lastElementChild.getBoundingClientRect().height)} px` : 'none'; });
      const early = await bar();
      await p.page.locator('.schedule article').first().waitFor({ timeout: 40000 });
      await p.page.waitForTimeout(1200);
      await note(p, `View as ${who}`, w, scheme);
      if (early !== (await bar())) problems.set(`View as ${who} | the Viewing as card changed after loading: "${early}" then "${await bar()}"`, [`${w}${scheme[0]}`]);
      await p.ctx.close();
    }
  });
  const lanes = Number(process.env.SWEEP_LANES ?? 2);
  let broke = 0;
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      for (let j; (j = jobs.shift()); )
        await j().catch((e) => {
          broke++;
          console.log(`  ✗ a screen did not open: ${String(e.message).split('\n').slice(0, 3).join(' ')}`);
        });
    }),
  );
  // Zip 183: a Pickup tourney night, step by step (each step resets the one game, so after everything else): the organizer's Home and what opens by
  // itself, and a player in it, at the two edges.
  if (wants('quick'))
    for (const s of ['1', '2', '3', '3b', '3c', '4', '5', '6a', '6b', '7', '8']) {
      await b.stage(`zip183_s${s.replace('6a', '6')}`);
      await Promise.all(
        [[320, 'dark'], [420, 'light'], [390, 'light']].flatMap(([w, scheme]) => [
          (async () => {
            const p = await b.newPage({ width: w, scheme, organizer: true });
            await p.page.goto(`${b.BASE}/admin`);
            await p.page.locator('.tabbar').waitFor({ timeout: 30000 });
            await p.page.waitForTimeout(1200);
            await note(p, `pickup tourney step ${s} admin`, w, scheme);
            const all = p.page.locator('[data-qt-home] button', { hasText: 'All rounds' });
            if (s === '1' || s === '2') {
              await p.page.locator('[data-game-gear="00000183-0000-4000-8000-000000000001"]').click();
              await p.page.waitForTimeout(300);
              await note(p, `pickup tourney gear`, w, scheme, '[role="menu"]');
              await p.page.locator('[data-menu-quick]').click();
              await until(p.page.locator('[data-qt-setup]'), 8000);
              await p.page.waitForTimeout(300);
              await note(p, `pickup tourney setup`, w, scheme, 'dialog[open]');
            } else if (s === '3' || s === '3b') {
              await p.page.locator('[data-qt-choose]').click();
              await until(p.page.locator('[data-qt-teams]'), 8000);
              await note(p, `pickup tourney teams`, w, scheme, 'dialog[open]');
            } else if (await all.count()) await opens(p, `pickup tourney step ${s} all rounds`, w, scheme, all);
            await p.ctx.close();
          })(),
          (async () => {
            const p = await b.pickedPage('Vic', { width: w, scheme });
            await note(p, `pickup tourney step ${s} player`, w, scheme);
            await p.ctx.close();
          })(),
        ]),
      ).catch((e) => {
        broke++;
        console.log(`  ✗ a pickup tourney screen did not open: step ${s}: ${String(e.message).split('\n').slice(0, 3).join(' ')}`);
      });
    }
  await b.close();
  for (const [k, at] of [...problems].sort()) console.log(`  ✗ ${k}  [${at.join(' ')}]`);
  const failed = problems.size + broke;
  console.log(`\n${screens} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
