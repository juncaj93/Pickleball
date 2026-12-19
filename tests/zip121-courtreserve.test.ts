// Zip 121 (🎾121.courtreserve): the feed reader and the matching rules (shared/courtReserve.ts), with a fake feed. Never the real link.
import { describe, expect, it } from 'vitest';
import {
  courtIssues,
  courtOpensMs,
  courtsOf,
  crAlerts,
  type CrEvent,
  type CrGame,
  type CrInput,
  type CrMarks,
  dayKey,
  feedVersion,
  issueWords,
  MAX_CREATES_PER_POLL,
  NO_MARKS,
  noCourtHidden,
  parseFeed,
  remindUntil,
  syncPlan,
} from '../shared/courtReserve';
import { zonedTimeToUtc } from '../shared/time';

const TZ = 'America/Detroit';
const LINKS = { bookings: 'https://example.test/bookings' };
const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** Eastern wall time to ISO. */
const et = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(zonedTimeToUtc(y, mo, d, h, mi, TZ)).toISOString();
/** The feed's own UTC stamp ("20261209T000000Z") for an ISO time. */
const z = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');

let seq = 13765_000;
/** One VEVENT the way ical.net writes it (CRLF, the court in DESCRIPTION, the venue in LOCATION). */
function vevent(start: string, end: string, description: string, o: { uid?: string; summary?: string } = {}): string {
  return [
    'BEGIN:VEVENT',
    `DTEND:${z(end)}`,
    `DTSTAMP:20261203T120000Z`,
    `DTSTART:${z(start)}`,
    'LOCATION:Northville Pickleball Club',
    'SEQUENCE:0',
    `SUMMARY:${o.summary ?? 'Pickleball'}`,
    `DESCRIPTION:${description}`,
    `UID:${o.uid ?? `CR_13765@${seq++}`}`,
    'END:VEVENT',
  ].join('\r\n');
}
const feed = (...events: string[]) => ['BEGIN:VCALENDAR', 'PRODID:-//github.com/rianjs/ical.net//NONSGML ical.net 4.0//EN', 'VERSION:2.0', ...events, 'END:VCALENDAR', ''].join('\r\n');

function events(text: string): CrEvent[] {
  const r = parseFeed(text, TZ);
  if (!r.ok) throw new Error(`not read: ${r.why}`);
  return r.events;
}

const NOW = Date.parse(et(2026, 12, 3, 12)); // Thu Dec 3, noon Eastern

function game(id: string, startsAt: string, o: Partial<CrGame> = {}): CrGame {
  return { id, startsAt, endsAt: new Date(Date.parse(startsAt) + 2 * HOUR).toISOString(), canceled: false, booked: false, court: null, inCount: 3, ...o };
}
function input(evs: CrEvent[], games: CrGame[], o: Partial<CrInput> = {}): CrInput {
  return { nowMs: NOW, tz: TZ, events: evs, games, tours: [], marks: NO_MARKS, ...o };
}
const marks = (m: Partial<CrMarks>): CrMarks => ({ ...NO_MARKS, ...m });

describe('the feed reader', () => {
  it('one court: "Court #1 - JPMorgan Chase" keeps the number only; UTC becomes the Eastern evening', () => {
    const e = events(feed(vevent(et(2026, 12, 8, 19), et(2026, 12, 8, 21), 'Court #1 - JPMorgan Chase', { uid: 'CR_13765@900001' })));
    expect(e).toHaveLength(1);
    expect(e[0].courts).toEqual([1]);
    expect(e[0].uid).toBe('CR_13765@900001');
    expect(e[0].start).toBe('2026-12-09T00:00:00.000Z');
    expect(dayKey(Date.parse(e[0].start), TZ)).toBe('2026-12-08'); // UTC says Dec 9; Eastern says Tue Dec 8
  });

  it('two courts are one event with a comma list: both courts, one booking', () => {
    const e = events(feed(vevent(et(2026, 12, 10, 19), et(2026, 12, 10, 21), 'Court #15, Court #16')));
    expect(e).toHaveLength(1);
    expect(e[0].courts).toEqual([15, 16]);
    expect(courtsOf('Court #3 - JPMorgan Chase, Court #4 - JPMorgan Chase')).toEqual([3, 4]);
    expect(courtsOf('Court #12\\, Court #13')).toEqual([12, 13]);
    expect(courtsOf('No court here')).toEqual([]);
  });

  it('folded lines, escaped commas and other titles: only "Pickleball" counts', () => {
    const folded = vevent(et(2026, 12, 8, 19), et(2026, 12, 8, 21), 'Court #1\\, Court #2 - JPMorgan\r\n  Chase').replace('SUMMARY:Pickleball', 'SUMMARY:Pickle\r\n ball');
    const other = vevent(et(2026, 12, 9, 19), et(2026, 12, 9, 21), 'Court #5', { summary: 'Tennis' });
    const e = events(feed(folded, other));
    expect(e).toHaveLength(1);
    expect(e[0].courts).toEqual([1, 2]);
  });

  it('both clock changes: Sun Mar 8 and Sun Nov 1, 2026 (an evening game stays 7:00 PM Eastern either side)', () => {
    const before = events(feed(vevent(et(2026, 3, 7, 19), et(2026, 3, 7, 21), 'Court #2')))[0];
    const after = events(feed(vevent(et(2026, 3, 10, 19), et(2026, 3, 10, 21), 'Court #2')))[0];
    expect(before.start).toBe('2026-03-08T00:00:00.000Z'); // EST: +5
    expect(after.start).toBe('2026-03-10T23:00:00.000Z'); // EDT: +4
    const fallBefore = events(feed(vevent(et(2026, 10, 31, 19), et(2026, 10, 31, 21), 'Court #2')))[0];
    const fallAfter = events(feed(vevent(et(2026, 11, 3, 19), et(2026, 11, 3, 21), 'Court #2')))[0];
    expect(fallBefore.start).toBe('2026-10-31T23:00:00.000Z');
    expect(fallAfter.start).toBe('2026-11-04T00:00:00.000Z');
    for (const e of [before, after, fallBefore, fallAfter]) expect(issueWords({ kind: 'nocourt', id: 'x', date: '', start: e.start }, TZ).title).toMatch(/^No court booked for /);
    expect(new Date(fallAfter.start).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })).toBe('7:00 PM');
  });

  it('empty, broken and not iCal', () => {
    expect(parseFeed('', TZ)).toEqual({ ok: false, why: 'not_ical' });
    expect(parseFeed('<html>Server error</html>', TZ)).toEqual({ ok: false, why: 'not_ical' });
    expect(parseFeed(feed(), TZ)).toEqual({ ok: false, why: 'empty' });
    // A booking with a broken time is skipped; with no readable booking left, the whole read is broken (nothing is unbooked).
    const good = vevent(et(2026, 12, 10, 19), et(2026, 12, 10, 21), 'Court #2');
    const badTime = vevent(et(2026, 12, 8, 19), et(2026, 12, 8, 21), 'Court #1').replace(/DTSTART:\S+/, 'DTSTART:garbage');
    expect(parseFeed(feed(badTime), TZ)).toEqual({ ok: false, why: 'unreadable' });
    expect(events(feed(badTime, good))).toHaveLength(1);
  });

  it('junk that looks like a calendar is a broken read, never "no bookings" (Zip 121 review)', () => {
    const two = [vevent(et(2026, 12, 8, 20), et(2026, 12, 8, 22), 'Court #4'), vevent(et(2026, 12, 10, 19), et(2026, 12, 10, 21), 'Court #2')];
    // CourtReserve renames the title: not one booking reads.
    expect(parseFeed(feed(...two.map((e) => e.replace('SUMMARY:Pickleball', 'SUMMARY:Pickleball Reservation'))), TZ)).toEqual({ ok: false, why: 'unreadable' });
    // Cut off in the middle of a booking, or before the end of the calendar.
    const whole = feed(...two);
    expect(parseFeed(whole.slice(0, whole.indexOf('Court #2')), TZ)).toEqual({ ok: false, why: 'cut' });
    expect(parseFeed(whole.replace('END:VCALENDAR', ''), TZ)).toEqual({ ok: false, why: 'cut' });
  });

  it('a time with its own zone (TZID) is read on that clock; an all-day event is not a booking', () => {
    const chicago = vevent(et(2026, 12, 10, 19), et(2026, 12, 10, 21), 'Court #2').replace(/DTSTART:\S+/, 'DTSTART;TZID=America/Chicago:20261210T190000').replace(/DTEND:\S+/, 'DTEND;TZID="America/Chicago":20261210T210000');
    // 7 PM Chicago is 8 PM Eastern.
    expect(events(feed(chicago))[0].start).toBe(et(2026, 12, 10, 20));
    const local = vevent(et(2026, 12, 10, 19), et(2026, 12, 10, 21), 'Court #2').replace(/DTSTART:\S+/, 'DTSTART:20261210T190000').replace(/DTEND:\S+/, 'DTEND:20261210T210000');
    expect(events(feed(local))[0].start).toBe(et(2026, 12, 10, 19));
    const allDay = vevent(et(2026, 12, 11, 0), et(2026, 12, 12, 0), 'Court #3').replace(/DTSTART:\S+/, 'DTSTART;VALUE=DATE:20261211').replace(/DTEND:\S+/, 'DTEND;VALUE=DATE:20261212');
    expect(events(feed(allDay, local)).map((e) => e.start)).toEqual([et(2026, 12, 10, 19)]);
  });

  it('the version moves only when the bookings move', () => {
    const a = events(feed(vevent(et(2026, 12, 8, 19), et(2026, 12, 8, 21), 'Court #1', { uid: 'u1' })));
    const b = events(feed(vevent(et(2026, 12, 8, 19), et(2026, 12, 8, 21), 'Court #1', { uid: 'u1' })));
    const c = events(feed(vevent(et(2026, 12, 8, 19), et(2026, 12, 8, 21), 'Court #4', { uid: 'u1' })));
    expect(feedVersion(a)).toBe(feedVersion(b));
    expect(feedVersion(a)).not.toBe(feedVersion(c));
  });
});

describe('the rules (syncPlan, courtIssues, crAlerts)', () => {
  const tue = et(2026, 12, 8, 19);
  const one = (start = tue, desc = 'Court #4 - JPMorgan Chase', uid = 'CR_13765@1') => events(feed(vevent(start, new Date(Date.parse(start) + 2 * HOUR).toISOString(), desc, { uid })));

  it('rule 1: a booking with no game that day makes one (Booked, its court); past bookings are ignored', () => {
    const past = events(feed(vevent(et(2026, 12, 1, 19), et(2026, 12, 1, 21), 'Court #2', { uid: 'old' })));
    const plan = syncPlan(input([...past, ...one()], []));
    expect(plan.create).toEqual([{ startsAt: tue, endsAt: new Date(Date.parse(tue) + 2 * HOUR).toISOString(), court: 4, uid: 'CR_13765@1' }]);
    expect(plan.book).toEqual([]);
  });

  it('rule 1: a second read creates nothing twice (the game is there now: it is matched)', () => {
    const plan = syncPlan(input(one(), [game('g1', tue, { booked: true, court: 4 })], { marks: marks({ seen: new Map([['g1', 'CR_13765@1']]) }) }));
    expect(plan).toMatchObject({ create: [], book: [], unbook: [], seen: [] });
  });

  it('rule 1: never next to a game already that day (it is matched instead), never on a canceled game day, never on a tournament night', () => {
    expect(syncPlan(input(one(), [game('g1', tue)])).create).toEqual([]);
    expect(syncPlan(input(one(), [game('g1', tue, { canceled: true })])).create).toEqual([]);
    expect(syncPlan(input(one(et(2026, 12, 12, 19), 'Court #15, Court #16'), [], { tours: [{ id: 't1', name: 'The Cold Open', date: '2026-12-12', planEndMin: 21 * 60 + 30 }] })).create).toEqual([]);
  });

  it('rule 1: the cap per read; the rest wait for the next read', () => {
    const many = events(feed(...[8, 9, 10, 11, 14].map((d, k) => vevent(et(2026, 12, d, 19), et(2026, 12, d, 21), `Court #${k + 1}`, { uid: `u${d}` }))));
    const plan = syncPlan(input(many, []));
    expect(plan.create).toHaveLength(MAX_CREATES_PER_POLL);
    expect(plan.waiting).toBe(5 - MAX_CREATES_PER_POLL);
    expect(plan.create.map((c) => dayKey(Date.parse(c.startsAt), TZ))).toEqual(['2026-12-08', '2026-12-09', '2026-12-10']);
  });

  it('rule 2: fill the court and Booked; a court change within 24 hours is told, later ones are not', () => {
    const fill = syncPlan(input(one(), [game('g1', tue)]));
    expect(fill.book).toEqual([{ id: 'g1', uid: 'CR_13765@1', court: 4, courtFrom: null, wasBooked: false }]);
    expect(crAlerts(input(one(), [game('g1', tue)]), fill, [], LINKS)).toEqual([]);
    const far = input(one(tue, 'Court #6'), [game('g1', tue, { booked: true, court: 4 })]);
    const farPlan = syncPlan(far);
    expect(farPlan.book).toEqual([{ id: 'g1', uid: 'CR_13765@1', court: 6, courtFrom: 4, wasBooked: true }]);
    expect(crAlerts(far, farPlan, [], LINKS)).toEqual([]);
    const near = { ...far, nowMs: Date.parse(tue) - 20 * HOUR };
    expect(crAlerts(near, syncPlan(near), [], LINKS)).toEqual([{ sessionId: 'g1', task: 'cr_court:6', text: 'Court changed: Court 4 to Court 6, tomorrow at 7:00 PM.' }]);
    const tonight = { ...far, nowMs: Date.parse(tue) - 3 * HOUR };
    expect(crAlerts(tonight, syncPlan(tonight), [], LINKS)[0].text).toBe('Court changed: Court 4 to Court 6, tonight at 7:00 PM.');
  });

  it('rule 3: a two-court booking on a tournament night pairs to the tournament: no game, no 2 courts card, no Telegram', () => {
    const sat = et(2026, 12, 12, 19, 30);
    const evs = one(sat, 'Court #15, Court #16');
    const i = input(evs, [game('reg', sat, { canceled: true })], { tours: [{ id: 't1', name: 'The Cold Open', date: '2026-12-12', planEndMin: 21 * 60 + 30 }] });
    const plan = syncPlan(i);
    expect(plan).toMatchObject({ create: [], book: [], unbook: [] });
    expect(courtIssues(i)).toEqual([]);
    expect(crAlerts(i, plan, courtIssues(i), LINKS)).toEqual([]);
  });

  it('rule 5: a different time that day: Time does not match (the court still fills); Fix time clears it', () => {
    const i = input(one(et(2026, 12, 8, 19, 30)), [game('g1', tue)]);
    expect(courtIssues(i)).toEqual([{ kind: 'mismatch', id: 'g1', date: '2026-12-08', siteStart: tue, crStart: et(2026, 12, 8, 19, 30), crEnd: et(2026, 12, 8, 21, 30) }]);
    expect(issueWords(courtIssues(i)[0], TZ)).toEqual({ title: 'Time does not match', sub: 'Tue Dec 8: site says 7:00 PM, CourtReserve says 7:30 PM' });
    expect(syncPlan(i).book).toEqual([{ id: 'g1', uid: 'CR_13765@1', court: 4, courtFrom: null, wasBooked: false }]);
    expect(crAlerts(i, syncPlan(i), courtIssues(i), LINKS)).toEqual([]);
    const fixed = input(one(et(2026, 12, 8, 19, 30)), [game('g1', et(2026, 12, 8, 19, 30), { booked: true, court: 4 })]);
    expect(courtIssues(fixed)).toEqual([]);
  });

  it('rule 6 (Zip 165): two bookings the same day are a problem only when their times overlap; the first makes the game, the second never does; card and one Telegram', () => {
    // 7:00 to 9:00 PM and 8:00 to 10:00 PM: two courts held for the same hour.
    const evs = events(feed(vevent(et(2026, 12, 8, 19), et(2026, 12, 8, 21), 'Court #4', { uid: 'a' }), vevent(et(2026, 12, 8, 20), et(2026, 12, 8, 22), 'Court #5', { uid: 'b' })));
    const empty = input(evs, []);
    expect(syncPlan(empty).create.map((c) => c.uid)).toEqual(['a']);
    const withGame = input(evs, [game('g1', tue)]);
    expect(syncPlan(withGame).create).toEqual([]);
    const issues = courtIssues(withGame);
    expect(issues).toEqual([{ kind: 'two', date: '2026-12-08', starts: [et(2026, 12, 8, 19), et(2026, 12, 8, 20)] }]);
    expect(issueWords(issues[0], TZ).title).toBe('Two bookings Tue Dec 8');
    expect(crAlerts(withGame, syncPlan(withGame), issues, LINKS)).toEqual([
      { sessionId: null, task: 'cr_two:2026-12-08', text: 'Two bookings Tue Dec 8: 7:00 PM and 8:00 PM. Cancel one: https://example.test/bookings' },
    ]);
    // Exactly the same time: also an issue, and only the first makes a game.
    const same = events(feed(vevent(tue, et(2026, 12, 8, 21), 'Court #4', { uid: 'a' }), vevent(tue, et(2026, 12, 8, 21), 'Court #5', { uid: 'b' })));
    expect(courtIssues(input(same, [game('g1', tue)])).map((x) => x.kind)).toEqual(['two']);
    expect(syncPlan(input(same, [])).create.map((c) => c.uid)).toEqual(['a']);
    // Three bookings that overlap: the same one card.
    const three = events(feed(vevent(tue, et(2026, 12, 8, 21), 'Court #4', { uid: 'a' }), vevent(tue, et(2026, 12, 8, 21), 'Court #5', { uid: 'b' }), vevent(et(2026, 12, 8, 20), et(2026, 12, 8, 22), 'Court #6', { uid: 'c' })));
    expect(courtIssues(input(three, [game('g1', tue)])).filter((x) => x.kind === 'two')).toHaveLength(1);
  });

  it('rule 6 (Zip 165): different times and back to back are quiet; a tournament night and a 2 court booking are as before', () => {
    // Wed Dec 30: 12:30 and 7:30 PM, on purpose.
    const noon = et(2026, 12, 30, 12, 30);
    const eve = et(2026, 12, 30, 19, 30);
    const diff = events(feed(vevent(noon, et(2026, 12, 30, 14, 30), 'Court #4', { uid: 'n' }), vevent(eve, et(2026, 12, 30, 21, 30), 'Court #5', { uid: 'e' })));
    expect(courtIssues(input(diff, [game('g1', eve)]))).toEqual([]);
    expect(crAlerts(input(diff, [game('g1', eve)]), syncPlan(input(diff, [game('g1', eve)])), [], LINKS)).toEqual([]);
    // Back to back: one ends exactly when the next starts.
    const b2b = events(feed(vevent(tue, et(2026, 12, 8, 21), 'Court #4', { uid: 'a' }), vevent(et(2026, 12, 8, 21), et(2026, 12, 8, 23), 'Court #5', { uid: 'b' })));
    expect(courtIssues(input(b2b, [game('g1', tue)]))).toEqual([]);
    // Tournament night with 2 bookings: quiet.
    const sat = et(2026, 12, 12, 19);
    const tour = events(feed(vevent(sat, et(2026, 12, 12, 21), 'Court #4', { uid: 'a' }), vevent(sat, et(2026, 12, 12, 21), 'Court #5', { uid: 'b' })));
    expect(courtIssues(input(tour, [], { tours: [{ id: 't1', name: 'The Cold Open', date: '2026-12-12', planEndMin: 21 * 60 }] }))).toEqual([]);
    // Zip 172: ONE booking holding 2 courts is a 2-court game (no card); 3 courts still is the card.
    expect(courtIssues(input(one(tue, 'Court #3, Court #4'), [game('g1', tue)]))).toEqual([]);
    expect(courtIssues(input(one(tue, 'Court #3, Court #4, Court #5'), [game('g1', tue)])).map((x) => x.kind)).toEqual(['two_courts']);
  });

  it('rule 1 (Zip 165): the second booking at a different time makes its own game', () => {
    const noon = et(2026, 12, 30, 12, 30);
    const eve = et(2026, 12, 30, 19, 30);
    const diff = events(feed(vevent(noon, et(2026, 12, 30, 14, 30), 'Court #4', { uid: 'n' }), vevent(eve, et(2026, 12, 30, 21, 30), 'Court #5', { uid: 'e' })));
    // The 7:30 PM game exists and is matched; the 12:30 PM booking is free: it makes a game.
    const plan = syncPlan(input(diff, [game('g1', eve, { booked: true, court: 5 })], { marks: marks({ seen: new Map([['g1', 'e']]) }) }));
    expect(plan.create).toEqual([{ startsAt: noon, endsAt: et(2026, 12, 30, 14, 30), court: 4, uid: 'n' }]);
    // A day with no game at all and two bookings at different times: both make a game.
    expect(syncPlan(input(diff, [])).create.map((c) => c.uid)).toEqual(['n', 'e']);
    // Same time, no game: only the first.
    const same = events(feed(vevent(eve, et(2026, 12, 30, 21, 30), 'Court #4', { uid: 'a' }), vevent(eve, et(2026, 12, 30, 21, 30), 'Court #5', { uid: 'b' })));
    expect(syncPlan(input(same, [])).create.map((c) => c.uid)).toEqual(['a']);
    // Same time, one game already matched: the other never makes one.
    expect(syncPlan(input(same, [game('g1', eve)])).create).toEqual([]);
  });

  it('rule 1 (Zip 165): one game and one booking at a different time stays Fix time, no new game; canceled overlap and tournament nights make none', () => {
    const noon = et(2026, 12, 30, 12, 30);
    const eve = et(2026, 12, 30, 19, 30);
    const moved = events(feed(vevent(noon, et(2026, 12, 30, 14, 30), 'Court #4', { uid: 'n' })));
    const i = input(moved, [game('g1', eve)]);
    expect(syncPlan(i).create).toEqual([]);
    expect(courtIssues(i).map((x) => x.kind)).toEqual(['mismatch']);
    // The booking overlaps a canceled game: none.
    const both = events(feed(vevent(noon, et(2026, 12, 30, 14, 30), 'Court #4', { uid: 'n' }), vevent(eve, et(2026, 12, 30, 21, 30), 'Court #5', { uid: 'e' })));
    expect(syncPlan(input(both, [game('g1', eve), game('c1', et(2026, 12, 30, 13), { canceled: true })])).create).toEqual([]);
    // A canceled game at a different time does not block it.
    expect(syncPlan(input(both, [game('g1', eve), game('c1', et(2026, 12, 30, 16), { canceled: true })])).create.map((c) => c.uid)).toEqual(['n']);
    // Tournament night: never.
    const tours = [{ id: 't1', name: 'The Cold Open', date: '2026-12-30', planEndMin: 21 * 60 }];
    expect(syncPlan(input(both, [], { tours })).create).toEqual([]);
  });

  it('rule 1 (Zip 165): two creates in one read respect the per-read limit', () => {
    const days = [8, 9, 10].flatMap((d) => [vevent(et(2026, 12, d, 12), et(2026, 12, d, 14), `Court #1`, { uid: `a${d}` }), vevent(et(2026, 12, d, 19), et(2026, 12, d, 21), `Court #2`, { uid: `b${d}` })]);
    const plan = syncPlan(input(events(feed(...days)), []));
    expect(plan.create).toHaveLength(MAX_CREATES_PER_POLL);
    expect(plan.waiting).toBe(6 - MAX_CREATES_PER_POLL);
  });

  it('rule 7 (Zip 172): 2 courts in one booking sets the game to 2 courts and both numbers, no card, no Telegram; 3 courts keeps the card', () => {
    const i = input(one(tue, 'Court #16, Court #15'), [game('g1', tue, { booked: true, court: 16 })]);
    expect(courtIssues(i)).toEqual([]);
    const plan = syncPlan(i);
    expect(plan.book).toEqual([{ id: 'g1', uid: 'CR_13765@1', court: 15, courtFrom: null, wasBooked: true, courts: 2, court2: 16 }]);
    // Adding a second court is not "Court changed".
    expect(crAlerts(i, plan, [], LINKS)).toEqual([]);
    // Already 2 courts 15+16: nothing to do. Back to one court in CourtReserve: 1 court again.
    expect(syncPlan(input(one(tue, 'Court #15, Court #16'), [game('g1', tue, { booked: true, court: 15, courts: 2, court2: 16 })])).book).toEqual([]);
    expect(syncPlan(input(one(tue, 'Court #15'), [game('g1', tue, { booked: true, court: 15, courts: 2, court2: 16 })])).book).toEqual([
      { id: 'g1', uid: 'CR_13765@1', court: null, courtFrom: null, wasBooked: true, courts: 1, court2: null },
    ]);
    // A finalized game keeps its courts.
    expect(syncPlan(input(one(tue, 'Court #15, Court #16'), [game('g1', tue, { booked: true, court: 15, finalized: true })])).book).toEqual([]);
    // A new game from a 2-court booking is made with 2 courts.
    expect(syncPlan(input(one(tue, 'Court #15, Court #16'), [])).create).toEqual([{ startsAt: tue, endsAt: expect.any(String), court: 15, uid: 'CR_13765@1', courts: 2, court2: 16 }]);
    const three = input(one(tue, 'Court #3, Court #4, Court #5'), [game('g1', tue)]);
    const issues = courtIssues(three);
    expect(issues).toEqual([{ kind: 'two_courts', date: '2026-12-08', id: 'g1', start: tue, courts: [3, 4, 5] }]);
    expect(crAlerts(three, syncPlan(three), issues, LINKS)).toEqual([{ sessionId: null, task: 'cr_2c:2026-12-08', text: '3 courts booked for Tue Dec 8. Cancel one: https://example.test/bookings' }]);
  });

  it('rule 8: the calendar\'s booking vanished with players in: Not booked (never canceled), card and Telegram; back again clears it', () => {
    const seen = marks({ seen: new Map([['g1', 'CR_13765@1']]) });
    const i = input([], [game('g1', tue, { booked: true, court: 4, inCount: 3 })], { marks: seen });
    expect(syncPlan(i).unbook).toEqual([{ id: 'g1', gone: true }]);
    const after = input([], [game('g1', tue, { booked: false, court: 4, inCount: 3 })], { marks: marks({ gone: new Set(['g1']) }) });
    const issues = courtIssues(after);
    expect(issues).toEqual([{ kind: 'gone', id: 'g1', date: '2026-12-08', start: tue, inCount: 3 }]);
    expect(issueWords(issues[0], TZ).title).toBe('Court is gone for Tue Dec 8, 3 in');
    expect(crAlerts(after, syncPlan(after), issues, LINKS)).toEqual([
      { sessionId: 'g1', task: 'cr_gone', text: 'Court is gone for Tue Dec 8, 3 in. CourtReserve no longer shows the booking. Keep the game or cancel it on Home.' },
    ]);
    // Keep: the card goes (the No court card waits until 3 days before).
    expect(courtIssues({ ...after, marks: marks({ gone: new Set(['g1']), keep: new Map([['g1', new Date(NOW).toISOString()]]) }) })).toEqual([]);
    // Back: booked again and the card is gone.
    const back = syncPlan(input(one(), [game('g1', tue, { booked: false, court: 4 })], { marks: marks({ gone: new Set(['g1']) }) }));
    expect(back.back).toEqual(['g1']);
    expect(back.book).toEqual([{ id: 'g1', uid: 'CR_13765@1', court: null, courtFrom: null, wasBooked: false }]);
    // A game Booked by hand that the calendar never showed is left alone.
    expect(syncPlan(input([], [game('g2', tue, { booked: true })])).unbook).toEqual([]);
    // Nobody in: Not booked, quietly.
    expect(syncPlan(input([], [game('g1', tue, { booked: true, inCount: 0 })], { marks: seen })).unbook).toEqual([{ id: 'g1', gone: false }]);
  });

  it('rule 9: canceled on the site with the court still booked: right away, and again 18 hours before if canceled before that', () => {
    const i = input(one(), [game('g1', tue, { canceled: true, canceledAt: new Date(NOW - HOUR).toISOString() })]);
    const issues = courtIssues(i);
    expect(issues).toEqual([{ kind: 'still_booked', id: 'g1', date: '2026-12-08', start: tue, canceledAt: new Date(NOW - HOUR).toISOString() }]);
    expect(crAlerts(i, syncPlan(i), issues, LINKS).map((a) => a.task)).toEqual(['cr_cxl']);
    const at18 = { ...i, nowMs: Date.parse(tue) - 18 * HOUR + 60_000 };
    expect(crAlerts(at18, syncPlan(at18), courtIssues(at18), LINKS).map((a) => a.task)).toEqual(['cr_cxl', 'cr_cxl18']);
    const lateCancel = input(one(), [game('g1', tue, { canceled: true, canceledAt: new Date(Date.parse(tue) - 10 * HOUR).toISOString() })], { nowMs: Date.parse(tue) - 9 * HOUR });
    expect(crAlerts(lateCancel, syncPlan(lateCancel), courtIssues(lateCancel), LINKS).map((a) => a.task)).toEqual(['cr_cxl']);
    // The court canceled on CourtReserve: the card clears.
    expect(courtIssues(input([], [game('g1', tue, { canceled: true })]))).toEqual([]);
  });

  it('rule 10: no booking at 13 and 14 days out: No court card; 15 days: never (courts not open yet); a Booked game: never', () => {
    const at = (days: number) => new Date(NOW + days * DAY).toISOString();
    expect(courtIssues(input([], [game('g13', at(13))])).map((x) => x.kind)).toEqual(['nocourt']);
    // 14 days out: once the court opened at 7:00 AM today.
    expect(courtIssues(input([], [game('g14', at(14))])).map((x) => x.kind)).toEqual(['nocourt']);
    expect(courtIssues(input([], [game('g14', at(14))], { nowMs: courtOpensMs(NOW + 14 * DAY, TZ) - 60_000 }))).toEqual([]);
    expect(courtIssues(input([], [game('g15', at(15))]))).toEqual([]);
    expect(courtIssues(input([], [game('gb', at(5), { booked: true })]))).toEqual([]);
    // At most 2 cards, soonest first.
    expect(courtIssues(input([], [game('a', at(9)), game('b', at(4)), game('c', at(6))])).map((x) => (x as { id: string }).id)).toEqual(['b', 'c']);
  });

  it('rule 10: Keep (quiet until 3 days before) and Remind me (tomorrow; sooner when the game is close)', () => {
    const start = NOW + 10 * DAY;
    const kept = new Date(NOW).toISOString();
    expect(noCourtHidden(start, NOW + DAY, kept, undefined)).toBe(true);
    expect(noCourtHidden(start, start - 3 * DAY - 60_000, kept, undefined)).toBe(true);
    expect(noCourtHidden(start, start - 3 * DAY, kept, undefined)).toBe(false);
    // Keep tapped inside the last 3 days: quiet for good.
    expect(noCourtHidden(start, start - HOUR, new Date(start - 2 * DAY).toISOString(), undefined)).toBe(true);
    expect(remindUntil(NOW, start)).toBe(NOW + DAY);
    expect(remindUntil(NOW, NOW + 3.5 * DAY)).toBe(NOW + 0.5 * DAY);
    expect(remindUntil(NOW, NOW + 2 * DAY)).toBe(NOW + 3 * HOUR);
    expect(noCourtHidden(start, NOW + DAY - 60_000, undefined, kept)).toBe(true);
    expect(noCourtHidden(start, NOW + DAY, undefined, kept)).toBe(false);
    const i = input([], [game('g', new Date(start).toISOString())], { marks: marks({ remind: new Map([['g', kept]]) }) });
    expect(courtIssues(i)).toEqual([]);
    expect(courtIssues({ ...i, nowMs: NOW + DAY })).toHaveLength(1);
  });

  it('rule 11: a tournament plan that ends after the booked court time: may run long; Got it; clears when it fits', () => {
    const sat = et(2026, 12, 12, 19, 30);
    const evs = events(feed(vevent(sat, et(2026, 12, 12, 22), 'Court #15, Court #16')));
    const tour = { id: 't1', name: 'The Cold Open', date: '2026-12-12', planEndMin: 22 * 60 + 15 };
    const i = input(evs, [], { tours: [tour] });
    const issues = courtIssues(i);
    expect(issues).toEqual([{ kind: 'long', tourId: 't1', name: 'The Cold Open', date: '2026-12-12', planEndMin: 1335, bookedUntilMin: 1320 }]);
    expect(issueWords(issues[0], TZ)).toEqual({ title: 'The Cold Open may run long', sub: 'Plan ends about 10:15 PM, court is booked until 10:00 PM' });
    expect(courtIssues({ ...i, marks: marks({ gotIt: new Map([['t1', 1335]]) }) })).toEqual([]);
    // Later again after Got it: back.
    expect(courtIssues({ ...i, tours: [{ ...tour, planEndMin: 1350 }], marks: marks({ gotIt: new Map([['t1', 1335]]) }) })).toHaveLength(1);
    expect(courtIssues({ ...i, tours: [{ ...tour, planEndMin: 1320 }] })).toEqual([]);
    expect(crAlerts(i, syncPlan(i), issues, LINKS)).toEqual([]);
  });

  it('the override: Not booked by hand holds while the same booking shows; a new booking takes over again', () => {
    const held = marks({ hold: new Map([['g1', 'CR_13765@1']]), seen: new Map([['g1', 'CR_13765@1']]) });
    expect(syncPlan(input(one(), [game('g1', tue)], { marks: held }))).toMatchObject({ book: [], dropHold: [], unbook: [] });
    const fresh = syncPlan(input(one(tue, 'Court #4', 'CR_13765@2'), [game('g1', tue)], { marks: held }));
    expect(fresh.dropHold).toEqual(['g1']);
    expect(fresh.book).toHaveLength(1);
    // The held booking is canceled on CourtReserve: the hold goes, the game stays Not booked (nothing to tell: Alex already said so).
    expect(syncPlan(input([], [game('g1', tue)], { marks: held }))).toMatchObject({ dropHold: ['g1'], forget: ['g1'], unbook: [] });
  });

  it('Booked by hand since: the next read drops the hold (the tap writes nothing of its own)', () => {
    const held = marks({ hold: new Map([['g1', 'CR_13765@1']]), seen: new Map([['g1', 'CR_13765@1']]) });
    expect(syncPlan(input(one(), [game('g1', tue, { booked: true, court: 4 })], { marks: held }))).toMatchObject({ dropHold: ['g1'], book: [], unbook: [] });
    // And the booking then going away unbooks it as usual (the hold no longer counts).
    expect(syncPlan(input([], [game('g1', tue, { booked: true, court: 4, inCount: 2 })], { marks: held })).unbook).toEqual([{ id: 'g1', gone: true }]);
  });

  it('a tournament set on the night of a calendar-booked game leaves the game exactly as it is (Zip 121 review)', () => {
    const seen = marks({ seen: new Map([['g1', 'CR_13765@1']]) });
    const tour = { id: 't1', name: 'The Cold Open', date: '2026-12-08', planEndMin: 22 * 60 };
    // With the booking still there, and with it gone: never unbooked, never "Court is gone".
    for (const evs of [one(), []]) {
      const i = input(evs, [game('g1', tue, { booked: true, court: 4, inCount: 3 })], { marks: seen, tours: [tour] });
      expect(syncPlan(i)).toMatchObject({ book: [], unbook: [], create: [], forget: [], dropHold: [] });
      expect(courtIssues(i).filter((x) => x.kind === 'gone')).toEqual([]);
    }
  });
});
