/* Zip 171: one look for every game comment. A 3, a 22 and a 90 character comment, light and dark, at 393 px and with Larger Text.
 *   node e2e/zip171.cjs        (screenshots go to ZIP171_SHOTS if set, never into the repo)
 */
const path = require('node:path');
const { mkdirSync } = require('node:fs');
const L = require('./layout-lib.cjs');

const PORT = Number(process.env.E2E_PORT) || 5371;
const TOKEN = 'zip171-setup-token-0123456789';
const SHOTS = process.env.ZIP171_SHOTS || '';
const TEXTS = { three: 'NYE', mid: 'Court 3 is booked, bring', long: 'Moved to the back courts for league night, parking is around the side of the gym' };
let failed = 0;
const check = async (name, fn) => {
  try { await fn(); console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n      ${String(e.message || e).slice(0, 900)}`); }
};
const assert = (c, m) => { if (!c) throw new Error(m); };

(async () => {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  const { BASE } = await L.startSite({ port: PORT, name: 'zip171', token: TOKEN });
  const w = await L.seed({ BASE, token: TOKEN });
  const { browser, post, idOf, areq } = w;
  const days = { three: '05', mid: '06', long: '07' };
  const ids = {};
  for (const k of Object.keys(TEXTS)) {
    const r = await post(areq, '/api/admin/sessions', { startsAt: new Date(`2026-11-${days[k]}T16:00:00-05:00`).toISOString(), endsAt: new Date(`2026-11-${days[k]}T17:30:00-05:00`).toISOString(), note: TEXTS[k] });
    const j = await r.json(); if (!j.id) console.log('add failed', k, JSON.stringify(j)); ids[k] = j.id;
  }
  for (const scheme of ['light', 'dark']) {
    for (const pct of [100, 200]) {
      await check(`comments, 393 px ${scheme}, text ${pct}%`, async () => {
        const ctx = await browser.newContext({ viewport: { width: 393, height: 850 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: L.UA, colorScheme: scheme });
        await post(ctx.request, '/api/me', { playerId: idOf('Ryan') });
        await ctx.addInitScript(() => { try { localStorage.setItem('pb_games_filter', 'all'); } catch {} });
        const page = await ctx.newPage();
        await page.goto(BASE);
        await page.locator('.schedule article').first().waitFor();
        const more = page.getByRole('button', { name: /^More games/ });
        if (await more.count()) await more.click();
        if (pct !== 100) await page.addStyleTag({ content: `html{font-size:${pct}% !important}body{font-size:${(17 * pct) / 100}px !important}` });
        await page.waitForTimeout(400);
        const out = await page.evaluate((ids) => {
          const res = {};
          for (const [k, id] of Object.entries(ids)) {
            const card = document.getElementById(`row-${id}`);
            const n = card && card.querySelector('.game-note');
            if (!n) { res[k] = null; continue; }
            const cs = getComputedStyle(n), r = n.getBoundingClientRect(), cr = card.getBoundingClientRect();
            res[k] = { w: r.width, h: r.height, right: r.right, cardRight: cr.right, bg: cs.backgroundColor, bw: cs.borderTopWidth, br: cs.borderTopLeftRadius, fw: cs.fontWeight, pt: cs.paddingTop, pb: cs.paddingBottom, pl: cs.paddingLeft, mt: cs.marginTop, lh: cs.lineHeight, fs: cs.fontSize, scrollW: n.scrollWidth, clientW: n.clientWidth };
          }
          res.dpr = window.devicePixelRatio; res.pageScroll = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          return res;
        }, ids);
        const bad = [];
        for (const k of Object.keys(TEXTS)) {
          const m = out[k];
          if (!m) { bad.push(`${k}: no comment`); continue; }
          if (m.bg !== 'rgba(0, 0, 0, 0)') bad.push(`${k}: has a fill ${m.bg}`);
          if (parseFloat(m.bw) < 1 || m.br !== '14px' || m.fw !== '400') bad.push(`${k}: border/radius/weight ${m.bw} ${m.br} ${m.fw} dpr ${out.dpr}`);
          if (m.pt !== '5px' || m.pb !== '6px' || m.pl !== '12px' || m.mt !== '2px') bad.push(`${k}: spacing ${m.pt} ${m.pb} ${m.pl} ${m.mt}`);
          if (m.right > m.cardRight + 0.5) bad.push(`${k}: runs past the card`);
          if (m.scrollW > m.clientW + 1) bad.push(`${k}: text overflows its box`);
        }
        if (out.three && out.long && out.three.w >= out.long.w) bad.push('short comment is not narrower than the long one');
        if (out.pageScroll > 0) bad.push(`sideways scroll ${out.pageScroll}`);
        if (SHOTS) for (const k of Object.keys(ids)) await page.locator(`#row-${ids[k]}`).screenshot({ path: path.join(SHOTS, `comment-${k}-${scheme}-${pct}.png`) });
        await ctx.close();
        assert(bad.length === 0, bad.join(' | '));
      });
    }
  }
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
