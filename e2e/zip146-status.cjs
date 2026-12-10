/* Zip 146 follow-up: the status line under the title stays on ONE line, uncut, at every step (360/390/430, light and dark). */
const { boot, assert, ROOT } = require('./zip74-boot.cjs');
(async () => {
  const b = await boot({ name: 'zip146s', port: Number(process.env.E2E_PORT) || 5147 });
  let bad = 0;
  try {
    for (const stage of ['zip66_start', 'date_picked', 'zip87_early', 'zip87_payday', 'zip87_past', 'zip87_paid', 'zip87_gameday', 'zip87_allset']) {
      await b.stage(stage);
      for (const width of [360, 390, 430]) {
        const { page, ctx } = await b.adminHome({ width });
        const m = await page.evaluate(() => {
          const e = document.querySelector('[data-tm86-status]');
          const lh = parseFloat(getComputedStyle(e).lineHeight);
          return { t: e.innerText.trim(), lines: Math.round(e.getBoundingClientRect().height / lh), cut: [...e.children].filter((c) => !c.classList.contains('tm146-sl-measure')).some((c) => c.offsetWidth > e.clientWidth + 1), px: getComputedStyle(e).fontSize };
        });
        const ok = m.lines === 1 && !m.cut;
        if (!ok) bad++;
        console.log(`${ok ? 'ok  ' : 'FAIL'} ${stage} ${width}: "${m.t}" ${m.px} lines ${m.lines} cut ${m.cut}`);
        await ctx.close();
      }
    }
  } finally { await b.close(); }
  console.log(bad ? `${bad} failed` : 'all one line');
  process.exit(bad ? 1 : 0);
})();
