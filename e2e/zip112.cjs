/* Zip 112 (🎾112.break rows): a player's Your rounds shows the Break, the Final and 3rd place clearly, every format.
 *
 *   node e2e/zip112.cjs            (ZIP112_SHOTS=all: every width, scheme and text size into .data/zip112-shots; default: 390 only)
 *
 * The preview's calm world on a local server, the clock on Mon Nov 30, 2026, 8:00 PM Eastern, stages "112: breaks".
 *   A   Locked doubles, 5 teams on 2 courts, at 320 / 375 / 390 / 420 / 440 x light and dark x text 100 / 125 / 150 %:
 *       before the night (Vic sits Round 4, Reese sits Round 1), Round 2 now, Round 4 now (Vic's Break blue and the break card), Round 5 now
 *       (the Break gray again), the Final, 3rd place, 5th (done for the night). Rows say Round 1 ... 5 (never Game N or Round 6), exactly one
 *       blue row on the night (none before it), the Break row's color (gray before and after, blue while current), the dotted Final / 3rd
 *       place block before the standings decide it and one solid row after, the header ("ROUND 4 OF 6", "FINAL", "3RD PLACE"), the card's
 *       edge drawn on top of every tinted row (the ::after overlay), solid lines between rows, nothing wider than the screen, no script errors.
 *   B   Americano: the Break row (its own class, lined up like the other rows, not the 5 minute banner), gray before, blue on, gray after.
 *   C   Other nights keep what they had: 4 teams (round labels, no Break), pools (Game labels, Group play header), 1 court (Game labels).
 * Screenshots: .data/zip112-shots (not in git).
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const { boot, assert, flat, ROOT } = require('./zip74-boot.cjs');

const SHOTS = path.join(ROOT, '.data', 'zip112-shots');
const ALL = process.env.ZIP112_SHOTS === 'all';
const NOW = Date.parse('2026-12-01T01:00:00.000Z'); // Mon Nov 30, 8:00 PM Eastern
let passed = 0;
let failed = 0;
async function check(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}\n        ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 5).join('\n        ')}`);
  }
}

/** What Your games / Your rounds shows: each row's label, words, state, kind, background, and the card's edge overlay. */
function facts(page) {
  return page.evaluate(() => {
    const card = document.querySelector('[data-tc-day-games], [data-tc-rounds]');
    if (!card) return null;
    const after = getComputedStyle(card, '::after');
    const rows = [...card.querySelectorAll(':scope > .tc-gd-rows > li')].map((li) => {
      const cs = getComputedStyle(li);
      const left = li.querySelector('.tc-gd-left b');
      const main = li.querySelector('.tc-gd-main');
      const r = li.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      return {
        cls: li.className,
        label: left ? left.textContent.trim() : '',
        text: (li.innerText || '').replace(/\s+/g, ' ').trim(),
        state: li.dataset.state || '',
        brk: li.classList.contains('tc-gd-brk') && !li.hasAttribute('data-tc-day-done-night'),
        po: li.classList.contains('tc-gd-po'),
        bg: cs.backgroundColor,
        borderTop: `${cs.borderTopStyle} ${cs.borderTopWidth}`,
        display: cs.display,
        radius: cs.borderTopLeftRadius,
        mainColor: main ? getComputedStyle(main.querySelector('b') || main).color : '',
        wide: r.left >= c.left - 0.5 && r.right <= c.right + 0.5,
      };
    });
    const lines = [...card.querySelectorAll('.tc-gd-po-line')].map((x) => ({ label: x.querySelector('b').textContent.trim(), sub: x.querySelector('span').textContent.trim() }));
    const rule = card.querySelector('.tc-gd-po-rule');
    return {
      title: card.querySelector('.tc-gd-label').textContent.trim(),
      rows,
      lines,
      rule: rule ? { margin: getComputedStyle(rule).marginLeft, opacity: getComputedStyle(rule).opacity, border: getComputedStyle(rule).borderTopWidth } : null,
      edge: { content: after.content, shadow: after.boxShadow, position: after.position, events: after.pointerEvents, cardPos: getComputedStyle(card).position },
      hero: (document.querySelector('[data-tc-day-progress]') || {}).textContent || '',
      breakCard: (() => {
        const b = document.querySelector('[data-tc-break]');
        // Each line's own words (the kicker is drawn in capitals by CSS).
        return b ? [...b.children].map((x) => x.textContent.trim()).join(' ') : '';
      })(),
      next: (() => {
        const n = document.querySelector('[data-tc-day-next], [data-tc-round-card]');
        return n ? n.innerText.replace(/\s+/g, ' ').trim() : '';
      })(),
      tokens: (() => {
        const probe = document.createElement('div');
        card.appendChild(probe);
        const get = (v) => {
          probe.style.background = v;
          return getComputedStyle(probe).backgroundColor;
        };
        const out = { off: get('var(--tc-gd-off)'), next: get('var(--tc-gd-next)'), done: get('var(--tc-gd-done)'), surface: get('var(--surface)') };
        probe.remove();
        return out;
      })(),
      ink2: (() => {
        const probe = document.createElement('span');
        probe.style.color = 'var(--ink-2)';
        card.appendChild(probe);
        const c = getComputedStyle(probe).color;
        probe.remove();
        return c;
      })(),
    };
  });
}

/** The checks every Locked doubles look shares. */
function common(f, where, { night }) {
  assert(f, `${where}: no Your rounds card`);
  assert(f.title === 'Your rounds', `${where}: the card says "${f.title}"`);
  assert(!f.rows.some((r) => /Game \d|Round 6/.test(r.text)), `${where}: a row says Game N or Round 6: ${f.rows.map((r) => r.text).join(' | ')}`);
  assert(!/Round 6|Against the other finalist/.test(f.hero + f.next + f.breakCard), `${where}: Round 6 or the old finalist line on the screen`);
  const blue = f.rows.filter((r) => /tc-gd-s-next/.test(r.cls));
  assert(blue.length === (night ? 1 : 0), `${where}: ${blue.length} blue rows (${blue.map((r) => r.text).join(' | ')})`);
  for (const r of f.rows) {
    if (/tc-gd-s-next/.test(r.cls)) assert(r.bg === f.tokens.next, `${where}: the current row ${r.label} is ${r.bg}, not the blue ${f.tokens.next}`);
    if (r.brk && !/tc-gd-s-next/.test(r.cls)) assert(r.bg === f.tokens.off, `${where}: Break ${r.label} (${r.state}) is ${r.bg}, not the soft gray ${f.tokens.off}`);
    if (r.brk && r.state === 'done') assert(r.mainColor === f.ink2, `${where}: a passed Break's words are ${r.mainColor}, not --ink-2`);
    assert(r.wide, `${where}: row ${r.label} sticks out of the card`);
  }
  for (const [i, r] of f.rows.entries()) {
    if (i === 0) continue;
    // (A 1.5 px line draws as 1 px on a 1x screen.)
    if (r.po) assert(r.borderTop === 'dotted 2px', `${where}: the playoff block's top line is ${r.borderTop}`);
    else assert(/^solid 1(\.5)?px$/.test(r.borderTop), `${where}: the line above ${r.label || r.text} is ${r.borderTop}`);
  }
  assert(f.edge.content !== 'none' && /inset/.test(f.edge.shadow) && f.edge.position === 'absolute' && f.edge.events === 'none' && f.edge.cardPos === 'relative', `${where}: the card's edge overlay: ${JSON.stringify(f.edge)}`);
}

async function shotsAndChecks(b, stage, who, verify, { night = true } = {}) {
  const widths = ALL ? [320, 375, 390, 420, 440] : [320, 390, 440];
  for (const width of widths) {
    for (const scheme of ['light', 'dark']) {
      const { page, ctx, errors } = await b.playerPage(who, { width, scheme, height: 1600 });
      for (const size of ['100%', '125%', '150%']) {
        await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
        await page.waitForTimeout(150);
        const f = await facts(page);
        const where = `${stage} as ${who} at ${width} ${scheme} ${size}`;
        common(f, where, { night });
        verify(f, where);
        await b.noWider(page, where);
        if (ALL || (width === 390 && size === '100%')) {
          const card = page.locator('[data-tc-day]').first();
          await card.screenshot({ path: path.join(SHOTS, `${stage}-${who}-${width}-${scheme}-${size.replace('%', '')}.png`) });
        }
      }
      assert(!errors.length, `${stage} as ${who}: script errors ${errors.join('; ')}`);
      await ctx.close();
    }
  }
}

const labels = (f) => f.rows.map((r) => (r.po ? 'PLAYOFFS' : r.brk ? `${r.label} Break` : r.label || r.text));

(async () => {
  mkdirSync(SHOTS, { recursive: true });
  const b = await boot({ name: 'zip112', port: Number(process.env.E2E_PORT) || 5512, seedIso: '2026-11-30T14:00:00.000Z', nowMs: NOW });
  try {
    await b.setClock(NOW);

    await check('A1 before the night: Vic sits Round 4, Reese sits Round 1; the Final and 3rd place block', async () => {
      await b.stage('zip112_before');
      const verify = (sits) => (f, where) => {
        assert(JSON.stringify(labels(f)) === JSON.stringify([1, 2, 3, 4, 5].map((r) => (r === sits ? `Round ${r} Break` : `Round ${r}`)).concat('PLAYOFFS')), `${where}: rows ${labels(f).join(', ')}`);
        const brk = f.rows.find((r) => r.brk);
        assert(brk.text === `Round ${sits} Break Other teams are playing`, `${where}: the Break row says "${brk.text}"`);
        assert(
          JSON.stringify(f.lines) ===
            JSON.stringify([
              { label: 'Final', sub: 'If you finish in the top 2' },
              { label: '3rd place', sub: 'If you finish 3rd or 4th' },
            ]),
          `${where}: the playoff lines ${JSON.stringify(f.lines)}`,
        );
        assert(f.rule && f.rule.margin === '16px' && Number(f.rule.opacity) === 0.7 && f.rule.border === '1px', `${where}: the faint divider ${JSON.stringify(f.rule)}`);
      };
      await shotsAndChecks(b, 'zip112_before', 'Vic', verify(4), { night: false });
      await shotsAndChecks(b, 'zip112_before', 'Reese', verify(1), { night: false });
    });

    await check('A2 Round 2 now: Vic Round 2 blue, the Break ahead gray; Reese past his Break', async () => {
      await b.stage('zip112_round2');
      await shotsAndChecks(b, 'zip112_round2', 'Vic', (f, where) => {
        assert(flat(f.hero) === 'Round 2 of 6', `${where}: the header says ${f.hero}`);
        const r = Object.fromEntries(f.rows.filter((x) => !x.po).map((x) => [x.brk ? 'brk' : x.label, x]));
        assert(r['Round 1'].state === 'done' && /tc-gd-s-done/.test(r['Round 1'].cls), `${where}: Round 1 not done`);
        assert(/tc-gd-s-next/.test(r['Round 2'].cls), `${where}: Round 2 not blue`);
        assert(r.brk.state === 'later', `${where}: the Break is ${r.brk.state}`);
      });
      await shotsAndChecks(b, 'zip112_round2', 'Reese', (f, where) => {
        const brk = f.rows.find((x) => x.brk);
        assert(brk.state === 'done', `${where}: Reese's Round 1 Break is ${brk.state}`);
      });
    });

    await check('A3 Round 4 now: Vic on his break (blue Break, the break card), Round 5 next', async () => {
      await b.stage('zip112_round4');
      await shotsAndChecks(b, 'zip112_round4', 'Vic', (f, where) => {
        assert(flat(f.hero) === 'Round 4 of 6', `${where}: the header says ${f.hero}`);
        const brk = f.rows.find((x) => x.brk);
        assert(/tc-gd-s-next/.test(brk.cls), `${where}: the Break is not the blue row`);
        assert(f.breakCard === 'Round 4 · Your break On break until Round 5 Round 5 is next: vs Dink Dynasty.', `${where}: the break card says "${f.breakCard}"`);
        assert(!f.next, `${where}: the VS card is still there: ${f.next}`);
      });
    });

    await check('A4 Round 5 now: the Break gray again, Round 5 blue; Rowan (sits Round 5) on his last-round break', async () => {
      await b.stage('zip112_round5');
      await shotsAndChecks(b, 'zip112_round5', 'Vic', (f, where) => {
        assert(flat(f.hero) === 'Round 5 of 6', `${where}: the header says ${f.hero}`);
        const brk = f.rows.find((x) => x.brk);
        assert(brk.state === 'done', `${where}: the Break is ${brk.state}`);
        assert(/tc-gd-s-next/.test(f.rows.find((x) => x.label === 'Round 5').cls), `${where}: Round 5 not blue`);
      });
      await shotsAndChecks(b, 'zip112_round5', 'Rowan', (f, where) => {
        assert(f.breakCard === 'Round 5 · Your break On break for the last round', `${where}: the break card says "${f.breakCard}"`);
      });
    });

    await check('A5 the Final decided: Vic one blue Final row, no block; Reese done for the night', async () => {
      await b.stage('zip112_final');
      await shotsAndChecks(b, 'zip112_final', 'Vic', (f, where) => {
        assert(flat(f.hero) === 'Final', `${where}: the header says ${f.hero}`);
        const last = f.rows[f.rows.length - 1];
        assert(last.label === 'Final' && /tc-gd-s-next/.test(last.cls) && /vs Dill With It/.test(last.text) && /Court/.test(last.text), `${where}: the last row is ${last.text}`);
        assert(!f.rows.some((r) => r.po), `${where}: the playoff block is still there`);
      });
      await shotsAndChecks(
        b,
        'zip112_final',
        'Reese',
        (f, where) => {
          const last = f.rows[f.rows.length - 1];
          assert(last.text === 'You are done for the night, thanks for playing' && last.bg === f.tokens.off, `${where}: the last row is ${last.text} (${last.bg})`);
          assert(flat(f.hero) === 'Done', `${where}: the header says ${f.hero}`);
        },
        { night: false },
      );
    });

    await check('A6 3rd place decided: Vic one blue 3rd place row vs Kitchen Crew', async () => {
      await b.stage('zip112_third');
      await shotsAndChecks(b, 'zip112_third', 'Vic', (f, where) => {
        assert(flat(f.hero) === '3rd place', `${where}: the header says ${f.hero}`);
        const last = f.rows[f.rows.length - 1];
        assert(last.label === '3rd place' && /tc-gd-s-next/.test(last.cls) && /vs Kitchen Crew/.test(last.text), `${where}: the last row is ${last.text}`);
      });
    });

    await check('B Americano: the Break row has its own class, lined up, gray before, blue on, gray after', async () => {
      for (const [stage, want, night] of [
        ['zip112_am_before', 'off', false],
        ['zip112_am_break', 'next', true],
        ['zip112_am_after', 'off', true],
      ]) {
        await b.stage(stage);
        for (const scheme of ['light', 'dark']) {
          for (const width of ALL ? [320, 375, 390, 420, 440] : [320, 390]) {
            const { page, ctx, errors } = await b.playerPage('Vic', { width, scheme, height: 1600 });
            const f = await facts(page);
            const where = `${stage} at ${width} ${scheme}`;
            assert(f && f.title === 'Your rounds', `${where}: no Your rounds`);
            const brk = f.rows.find((r) => r.brk);
            assert(brk && !/tc-gd-break\b/.test(brk.cls), `${where}: the Break row ${brk && brk.cls}`);
            assert(brk.text === 'Round 4 Break Other players are playing', `${where}: the Break row says "${brk.text}"`);
            assert(brk.display === 'flex' && brk.radius === '0px', `${where}: the Break row is laid out as the banner (${brk.display}, ${brk.radius})`);
            assert(brk.bg === f.tokens[want], `${where}: the Break row is ${brk.bg}, want ${want} ${f.tokens[want]}`);
            if (stage === 'zip112_am_after') assert(brk.mainColor === f.ink2, `${where}: the passed Break's words are ${brk.mainColor}`);
            const blue = f.rows.filter((r) => /tc-gd-s-next/.test(r.cls));
            assert(blue.length === (night ? 1 : 0), `${where}: ${blue.length} blue rows`);
            for (const [i, r] of f.rows.entries()) if (i) assert(/^solid 1(\.5)?px$/.test(r.borderTop), `${where}: the line above ${r.label} is ${r.borderTop}`);
            assert(/inset/.test(f.edge.shadow), `${where}: no edge overlay`);
            if (stage === 'zip112_am_break') assert(/^Round 4 · Your break/.test(f.breakCard), `${where}: no break card`);
            await b.noWider(page, where);
            if (width === 390) await page.locator('[data-tc-day]').first().screenshot({ path: path.join(SHOTS, `${stage}-Vic-390-${scheme}-100.png`) });
            assert(!errors.length, `${where}: script errors ${errors.join('; ')}`);
            await ctx.close();
          }
        }
      }
    });

    await check('C other nights: 4 teams (Round labels, no Break), pools (Game labels), 1 court is in the unit tests', async () => {
      await b.stage('zip72_scores');
      for (const scheme of ['light', 'dark']) {
        const { page, ctx, errors } = await b.playerPage('Vic', { width: 390, scheme, height: 1600 });
        const f = await facts(page);
        assert(f.title === 'Your rounds', `4 teams: the card says ${f.title}`);
        assert(JSON.stringify(labels(f)) === JSON.stringify(['Round 1', 'Round 2', 'Round 3', 'PLAYOFFS']), `4 teams: rows ${labels(f).join(', ')}`);
        assert(f.lines.map((l) => l.label).join() === 'Final,3rd place', `4 teams: lines ${JSON.stringify(f.lines)}`);
        assert(/^Round 1 of 4$/.test(flat(f.hero)), `4 teams: header ${f.hero}`);
        await page.locator('[data-tc-day]').first().screenshot({ path: path.join(SHOTS, `four-teams-390-${scheme}.png`) });
        assert(!errors.length, `4 teams: ${errors.join('; ')}`);
        await ctx.close();
      }
      const pools = await b.call('GET', '/api/tournament/pools-look');
      const day = pools.day;
      assert(!day.roundRows && !day.breaks, 'pools: round rows or breaks');
      assert(day.games.filter((g) => g.stage === 'pool').every((g) => /^Game \d$/.test(g.label)), `pools: ${day.games.map((g) => g.label).join(', ')}`);
      assert(/^Group play · Round \d of \d$/.test(day.progress.label), `pools: header ${day.progress.label}`);
    });
  } finally {
    await b.close();
  }
  console.log(`\nzip112: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
