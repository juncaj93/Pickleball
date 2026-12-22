// Zip 175 (🎾175.venmo): replay one Venmo email through the site's real mail check and real matcher, against a fake database made on the spot.
// Nothing real is read or changed. SITE_RULES.md, "How to replay a Venmo email".
//
//   npm run venmo:replay -- "Ryan Smith" 28.00 "Pickleball Tue Dec 22 - Ryan" --guest Cam
//   npm run venmo:replay -- saved-email.eml            (a real email saved from Gmail with "Download original"; checked with Venmo's real key)
//
// The fake group has one game on the note's day at 7 PM with the note's player in it ($14 each). --guest NAME gives them a guest (up to 3: repeat it).
import { existsSync, readFileSync } from 'node:fs';
import { zonedTimeToUtc } from '../shared/time';
import { looksLikeVenmo, readSiteNote, readVenmoMail } from '../shared/venmoMail';
import { REASON_WORDS } from '../shared/venmoAutoPaid';
import { noteDay } from '../server/venmoAutoPaid';
import { fakeVenmoMail, replayVenmo } from '../tests/venmo-replay';
import { PIN } from '../tests/harness';
import { world } from '../tests/zip175-world';

const args = process.argv.slice(2).filter((a) => a !== '--');
const guests: string[] = [];
for (let g = args.indexOf('--guest'); g >= 0; g = args.indexOf('--guest')) guests.push(args.splice(g, 2)[1]);
const [first, amount, noteArg] = args;
if (!first || (!existsSync(first) && (!amount || !noteArg))) {
  console.log('npm run venmo:replay -- "Payer Name" 14.00 "Pickleball Tue Dec 22 - Name" [--guest Cam]\nnpm run venmo:replay -- saved-email.eml');
  process.exit(1);
}
const saved = existsSync(first) ? readFileSync(first) : null;
if (saved && !looksLikeVenmo(saved)) {
  console.log('That file is not an email from venmo@venmo.com.');
  process.exit(1);
}
const FROM = 'alexjuncaj+caf_=replay=juncaj.net@gmail.com';
const read = saved ? readVenmoMail(FROM, saved) : null;
const theNote = read ? (read.ok ? read.note : null) : noteArg;
const atMs = saved ? Date.parse(/^Date:\s*(.+)$/im.exec(saved.toString('latin1'))?.[1] ?? '') : Date.now();
const note = theNote ? readSiteNote(theNote) : null;
const known = ['Alex', 'Blair', 'Casey', 'Devon', 'Emery', 'Frankie'];
const w = await world(note && !known.includes(note.name) ? { players: [note.name] } : {});
if (note?.kind === 'game') {
  const id = w.games[0].id;
  await w.join(id, note.name);
  for (const guest of guests) await w.guest(id, note.name, guest);
  const day = noteDay(note, 'America/Detroit', atMs);
  if (day) {
    const at = zonedTimeToUtc(day.y, day.m, day.d, 19, 0, 'America/Detroit');
    w.app.db.raw.prepare('UPDATE sessions SET starts_at = ?, ends_at = ? WHERE id = ?').run(new Date(at).toISOString(), new Date(at + 2 * 3600_000).toISOString(), id);
  }
}
w.app.now = atMs + 30_000;
await w.organizer.call('POST', '/api/admin/login', { pin: PIN });
const r = saved
  ? await replayVenmo(w.app, saved.toString('utf8'), { from: FROM, nowMs: atMs + 30_000, realDns: true })
  : await replayVenmo(w.app, await fakeVenmoMail({ from: first, amount: `$${amount.replace(/^\$/, '')}`, note: noteArg, atMs }));
const why = r.reason ? ` (${REASON_WORDS[r.reason as keyof typeof REASON_WORDS]})` : '';
console.log(`Mail check: ${r.did}`);
console.log(`Matcher: ${r.result ?? 'nothing sent'}${why}`);
console.log(`Settings line: ${await w.line()}`);
