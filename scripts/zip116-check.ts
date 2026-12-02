// Zip 116 (🎾116.venue money): the preview's three stages on the fake world (local sqlite, never Cloudflare), "Fewer database trips" on as on
// live: the venue cards on organizer Home, Money > Totals for this month and last month (the venue line, its words, the tournament rows), and
// the trips each answer takes. AT=<ISO> sets the clock (default Wed Dec 2, 2026, noon Eastern).
//   npx vite-node scripts/zip116-check.ts -- [stage ...]
import { handleApi } from '../server/app';
import { createNodeD1 } from '../dev/nodeD1';
import { type Counted, countingDb } from '../dev/countingDb';
import { buildSmallPreview } from './preview-world-small';
import { projectedCard, soFarCard } from '../shared/totalsRefresh';
import { formatPrice } from '../shared/money';
import type { MonthlyMoney } from '../shared/api';

const stages = process.argv.slice(2).filter((a) => a !== '--');
const at = Date.parse(process.env.AT ?? '2026-12-02T17:00:00.000Z');
const { sql } = await buildSmallPreview(at, { calm: true, zip55: true, zip60: true, zip66: true });
const raw = createNodeD1(':memory:');
raw.raw.exec(sql);
const c: Counted = { trips: 0, statements: 0, sql: [] };
const env: any = { DB: countingDb(raw, c), PREVIEW_CALM: 'on', PB_PREVIEW_BUILD: '1' };
async function call(method: string, path: string, cookie = '', body?: unknown) {
  const h = new Headers({ Origin: 'https://preview.example' });
  if (cookie) h.set('Cookie', cookie);
  if (body !== undefined) h.set('Content-Type', 'application/json');
  c.trips = 0; c.statements = 0; c.sql = []; c.seq = []; c.dbMs = 0;
  const res = await handleApi(new Request('https://preview.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, at, () => {});
  const text = await res.text();
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text}`);
  return { res, data: JSON.parse(text), trips: c.trips, statements: c.statements };
}
const admin = (await call('POST', '/api/admin/login', '', { pin: '739514' })).res.headers.getSetCookie().map((x) => x.split(';')[0]).join('; ');
const d = new Date(at);
const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;
const thisMonth = ym(d.getUTCFullYear(), d.getUTCMonth() + 1);
const lastMonth = d.getUTCMonth() === 0 ? ym(d.getUTCFullYear() - 1, 12) : ym(d.getUTCFullYear(), d.getUTCMonth());
const line = (label: string, cents: number) => `    ${label.padEnd(44)} ${formatPrice(cents).padStart(7)}`;
function show(month: string, m: MonthlyMoney, trips: number, statements: number) {
  const t = m.rework!;
  console.log(`  Money ${month} (trips ${trips}, statements ${statements})`);
  for (const [title, card] of [['So far', soFarCard(t)], ['Projected', projectedCard(t)]] as const) {
    console.log(`   ${title}`);
    console.log(line('Membership', card.membershipCents));
    console.log(line(`Court costs (${card.games} games)`, card.courtCents));
    for (const x of card.tournaments) console.log(line(`${x.name} (${x.detail.courtsSub})`, x.detail.courtCents));
    console.log(line(card.venuePaid ? 'Paid to the venue' : 'Owed to venue', card.venueCents));
    console.log(line('Players paid', -card.playersCents));
    for (const x of card.tournaments) console.log(line(`${x.name} tickets (${x.detail.ticketsSub})`, -x.detail.ticketsCents));
    if (card.handCreditCents) console.log(line('Credit you added by hand', card.handCreditCents));
    for (const x of card.tournaments.filter((y) => y.detail.prizeCents)) console.log(line(`${x.name} prizes (credit)`, x.detail.prizeCents));
    console.log(line(`= ${title}${card.netCents < 0 ? ' (credit)' : ''}`, Math.abs(card.netCents)));
  }
}
for (const stage of stages.length ? stages : ['zip116_cold_open', 'zip116_mark_paid', 'zip116_canceled']) {
  const made = await call('POST', '/api/admin/tournament-test', admin, { stage });
  console.log(`\n== ${stage} ${JSON.stringify(made.data)}`);
  await call('GET', '/api/admin/dashboard', admin); // the first load after a stage does the site's upkeep (adds games); time the next one
  const dash = await call('GET', '/api/admin/dashboard', admin);
  const check = await call('GET', '/api/admin/version', admin);
  console.log(`  Home (dashboard trips ${dash.trips}, statements ${dash.statements}; 5 second check trips ${check.trips}, statements ${check.statements}): venue cards ${JSON.stringify((dash.data.venueAlerts ?? []).map((a: any) => `${a.title} / ${a.line}`))}`);
  for (const month of [thisMonth, lastMonth]) {
    const m = await call('GET', `/api/admin/money?month=${month}`, admin);
    show(month, m.data, m.trips, m.statements);
  }
  if (stage === 'zip116_mark_paid') {
    const card = dash.data.venueAlerts[0];
    await call('POST', '/api/admin/venue-alert/paid', admin, { keys: card.keys, cents: card.cents });
    console.log(`  After Mark paid on "${card.title}": Home cards ${JSON.stringify((await call('GET', '/api/admin/dashboard', admin)).data.venueAlerts)}`);
    const m = await call('GET', `/api/admin/money?month=${lastMonth}`, admin);
    show(lastMonth, m.data, m.trips, m.statements);
  }
}
