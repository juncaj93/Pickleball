// Zip 42 (Nov 2026): GUEST_SPOT ("Guest spot"), ships OFF. The organizer adds a GUEST (a plus one) to a player's sign-up.
//
// THE RULES (locked by Alex):
// 1. The organizer adds a guest from the player's three-dots menu on the Players sheet ("Add a guest"), first name only. Zip 179 (Alex): the
//    player can too, from their own card, before the start; up to 3 guests per player per game (the button goes at 3). The organizer can also
//    add one after the start, and after Finalize (at that game's final price; who else pays what does not change).
// 2. The guest takes a real spot like a player: it counts toward the head count. Zip 113: no waitlist, so a game already at the
//    database's 12 refuses the guest.
// 3. The host owes $28 for both: the guest's $14 sits on the host's own seat (no account, no credit for the guest). The final
//    price uses the real head count (host + guest both count). Credit back, refunds and late fees all land on the host.
// 4. Everywhere a list of players shows, the pair reads "Rowan + Sam (guest)", two ball circles. A game with no guest looks
//    exactly like today.
// 5. The host sees "Remove guest" on their own card. A host who already paid $28 and removes the guest gets $14 as credit.
// 6. The host dropping out takes the guest too (the confirm says so; "you still owe $28" only for a late drop).
// 7. The organizer removing the host removes the guest too.
// 8. One alert for a pair ("... (and guest Sam)"); the organizer gets an alert when the host removes the guest. Nothing ever
//    tries to reach a guest (no phone).
// 9. The switch: wrangler.toml kill switch (allowed unless "off"), a Settings > Feature switches row (one task_log row) and a
//    private per-phone link (/admin?guestspot=on). With it off nobody can add a guest and the site is exactly main.
//
// WHERE A GUEST LIVES (migration 0021): four columns on the HOST's own session_players row (guest_name, guest_status,
// guest_seq, guest_at). So the guest's money is the host's seat money: every payment, credit entry, refund and late fee is
// the host's by construction, and nothing in the credit ledger ever names a guest.
// A seat with a guest in counts as 2 people ("units"): it is priced at 2 x the per-person price, and every count of who is
// in adds the guests. A game with no guest has units 1 everywhere, so it reads exactly as before.

export const GUEST_SPOT = { task: 'guest_spot_on', header: 'X-Guest-Spot', link: 'guestspot', env: 'GUEST_SPOT', name: 'Guest spot' } as const;

/** The wrangler.toml kill switch: allowed unless it says "off". Who gets it is Settings' call (or the private link). */
export function guestSpotAllowed(flag: string | undefined | null): boolean {
  return (flag ?? 'on').trim().toLowerCase() !== 'off';
}

/** Zip 179 (Alex): a player can bring up to this many guests to a game. */
export const MAX_GUESTS = 3;

/** The guest columns as they come off a session_players row (missing on a database before migration 0021). */
export interface GuestCols {
  status: string;
  guest_name?: string | null;
  guest_status?: string | null;
  played?: number | null;
  late_drop_at?: string | null;
  late_drop_done_at?: string | null;
  /** Round 2 (migration 0022): after Finalize, did the guest play (0: no; NULL: not finalized, or played with the host). */
  guest_played?: number | null;
  /** Round 2: 1 when the guest's share was marked paid before the host's. */
  guest_first?: number | null;
}

export type GuestStatus = 'confirmed' | 'waitlisted' | 'late';

// ---------- Zip 179: up to 3 guests on one seat, with no database change ----------
// One guest is stored exactly as before (guest_name "Sam" plus guest_status, guest_played, guest_first). With more, guest_name holds one guest
// per line. A mark in front of a name (never a letter, so never part of a name, cleanGuestName) says what the one-guest columns say for one:
//   !  removed late, the spot still owed      #  did not play (off the price)
//   $  share marked paid before the host's    +  added after Finalize (at that game's final price; N does not change)
//   ~  a sub just took this spot (only between two steps of one tap; counted nowhere)
// guest_status is 'confirmed' while any guest is in, 'late' when only owed spots are left. guest_played 0 still means "none of them played".

/** One guest of a seat. */
export interface Guest {
  name: string;
  /** Removed late (or left late with the host): the spot is still owed. */
  late?: boolean;
  /** Did not play: off the price. */
  out?: boolean;
  /** Its share was marked paid before the host's. */
  first?: boolean;
  /** Added after Finalize. */
  after?: boolean;
}

/** Every guest on the seat, in the order they were added. A leftover name with no status is no guest. */
export function guestsOf(r: GuestCols): Guest[] {
  if (!r.guest_name || (r.guest_status !== 'confirmed' && r.guest_status !== 'late')) return [];
  const parts = r.guest_name.split('\n').filter(Boolean);
  return parts.flatMap((part) => {
    const m = /^([!#$+~]*)(.*)$/su.exec(part)!;
    const f = m[1];
    if (f.includes('~') || !m[2]) return [];
    return [
      {
        name: m[2],
        ...(r.guest_status === 'late' || f.includes('!') ? { late: true } : {}),
        ...(r.guest_played === 0 || f.includes('#') ? { out: true } : {}),
        ...((parts.length === 1 && r.guest_first === 1) || f.includes('$') ? { first: true } : {}),
        ...(f.includes('+') ? { after: true } : {}),
      },
    ];
  });
}

export interface GuestPack {
  guest_name: string | null;
  guest_status: 'confirmed' | 'late' | null;
  guest_played: number | null;
  guest_first: number | null;
}

/** The columns for these guests. `played`: the game is finalized (a guest not marked out played). */
export function packGuests(list: readonly Guest[], played = false): GuestPack {
  if (!list.length) return { guest_name: null, guest_status: null, guest_played: null, guest_first: null };
  const allOut = list.every((g) => g.out);
  const one = list.length === 1;
  return {
    guest_name: list.map((g) => `${!one && g.late ? '!' : ''}${!allOut && g.out ? '#' : ''}${!one && g.first ? '$' : ''}${g.after ? '+' : ''}${g.name}`).join('\n'),
    guest_status: list.some((g) => !g.late) ? 'confirmed' : 'late',
    guest_played: allOut ? 0 : played ? 1 : null,
    guest_first: one && list[0].first ? 1 : null,
  };
}

/** The guests who hold a spot right now (the host is in and so are they). */
export function guestsInOf(r: GuestCols): Guest[] {
  return r.status === 'confirmed' ? guestsOf(r).filter((g) => !g.late) : [];
}

/** The guests whose spot is an open late debt on the host's seat (see guestLate). */
export function guestsLateOf(r: GuestCols): Guest[] {
  if (r.status !== 'confirmed' && !(r.status === 'withdrawn' && !!r.late_drop_at && !r.late_drop_done_at)) return [];
  return guestsOf(r).filter((g) => g.late);
}

/**
 * The guests on the seat with their own share of its price, in order: everyone on it who counts in seatUnits, while at least one guest is in.
 * Empty: the seat is one person's (or a host with only an owed spot left, which is paid together with their own).
 */
export function guestsPayingOf(r: GuestCols): Guest[] {
  return guestIn(r) ? guestsOf(r).filter((g) => !g.out) : [];
}

/** The seat holds at least one guest's spot right now. */
export function guestIn(r: GuestCols): boolean {
  return guestsInOf(r).length > 0;
}

/**
 * A guest's share is an open late debt on the host's seat: the host dropped late with the guest in and the game was left short, or
 * (round 3) the host stayed in and removed the guest late with the game left below 4. A sub or the organizer ends it.
 */
export function guestLate(r: GuestCols): boolean {
  return guestsLateOf(r).length > 0;
}

/** Round 3: the host is still in, and owes a removed guest's spot until someone takes it. */
export function guestOwed(r: GuestCols): boolean {
  return r.status === 'confirmed' && guestLate(r);
}

/**
 * Who did not play, as Finalize sends it: a host's id takes all their guests out (what an older page sends), "id:Sam" just that guest.
 */
export type GuestsOut = ReadonlySet<string>;
export const guestOutKey = (hostId: string, guest: string): string => `${hostId}:${guest}`;
export const guestIsOut = (out: GuestsOut, hostId: string, guest: string): boolean => out.has(hostId) || out.has(guestOutKey(hostId, guest));

/** Two guests of one host never share a name: each has their own row, their own Paid and their own Remove. */
export const sameGuest = (a: string, b: string): boolean => a.normalize('NFC').toLocaleLowerCase('en-US') === b.normalize('NFC').toLocaleLowerCase('en-US');

/** "Sam", "Sam and Kit", "Sam, Kit and Lee". */
export function namesAnd(names: readonly string[]): string {
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Round 3 (Alex): how many spots a late leave leaves the game short. `othersLeft`: everyone still in after the leave (the people waiting move
 * in at once, so they count). The game needs `min` (4, the organizer counted); a leave owes for at most the spots it takes (`spots`: 2 for a
 * host and one guest, 1 for one person). A guest is an extra person: a game that still has 4 needs none of the spots.
 */
export function lateShortSpots(othersLeft: number, spots: number, min = 4): number {
  return Math.max(0, Math.min(spots, min - othersLeft));
}

/**
 * How many people this seat pays for: the host, plus each guest who is in (or whose spot is part of an open late debt).
 * Round 2 (Alex): a guest marked "did not play" at Finalize comes off. Zip 49: so does an owed spot Finalize marked out (a no-show host in a
 * game short by fewer spots than the seat held); a Reopen puts it back.
 */
export function seatUnits(r: GuestCols): number {
  return 1 + guestsInOf(r).filter((g) => !g.out).length + guestsLateOf(r).filter((g) => r.status !== 'confirmed' || !g.out).length;
}

/** Everyone in: the confirmed seats plus their guests who are in. */
export function headCount(rows: GuestCols[]): number {
  let n = 0;
  for (const r of rows) if (r.status === 'confirmed') n += 1 + guestsInOf(r).length;
  return n;
}

/** Guests in among these rows. */
export function guestsIn(rows: GuestCols[]): number {
  return rows.reduce((n, r) => n + guestsInOf(r).length, 0);
}

/** "Rowan + Sam (guest)". */
export function pairName(host: string, guest: string): string {
  return `${host} + ${guest} (guest)`;
}

/** "Rowan (and guest Sam)" for alerts; "Rowan (and guests Sam and Kit)". */
export function alertName(host: string, guest: string | readonly string[] | null | undefined): string {
  const names = !guest ? [] : typeof guest === 'string' ? [guest] : guest;
  return names.length ? `${host} (and guest${names.length > 1 ? 's' : ''} ${namesAnd(names)})` : host;
}

export const GUEST_NAME_MAX = 20;

/**
 * The guest's first name as typed: trimmed, inner spaces collapsed, the first letter capitalized. Letters (any language),
 * spaces, hyphens, apostrophes and periods only, 1 to 20 characters. Null when it is not a usable first name.
 */
export function cleanGuestName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  // Zip 49 (audit F-21): one spelling for the same letters ("José" typed with a separate accent mark is the same name), and at most 2 accent
  // marks on a letter (stacked marks draw over the lines above and below).
  const s = input.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (s.length < 1 || s.length > GUEST_NAME_MAX) return null;
  if (!/^[\p{L}][\p{L}\p{M} '’.-]*$/u.test(s)) return null;
  if (/\p{M}{3,}/u.test(s)) return null;
  // A first letter whose capital is two letters ("ß" is "SS") stays as typed, so the name never grows past 20.
  const cap = s.charAt(0).toLocaleUpperCase('en-US');
  return (cap.length === 1 ? cap : s.charAt(0)) + s.slice(1);
}

/** The guest of a player-screen or admin roster entry, as sent to the screens. */
export interface GuestView {
  name: string;
  status: 'confirmed' | 'late';
}

/** Every guest to show on the seat (in, or a spot still owed). No waitlist since Zip 113: an old waiting guest (none on live) is not shown. */
export function guestViewsOf(r: GuestCols): GuestView[] {
  return [...guestsInOf(r).map((g) => ({ name: g.name, status: 'confirmed' as const })), ...guestsLateOf(r).map((g) => ({ name: g.name, status: 'late' as const }))];
}

/**
 * The confirm a host reads before dropping out with a guest in (Alex's wording). `late`: after 10:00 PM the night before with late fees on; `spots` is
 * how many spots the game would be left short (0 to 2) and `owesCents` what that costs if nobody takes them. Outside the window: as before.
 */
export function hostDropText(
  guest: string | readonly string[],
  late: { cutoff: string; spots: number; owesCents: number; paid?: boolean; backCents?: number } | null,
  fmt: (cents: number) => string,
  moneyLine = '',
): string {
  const names = typeof guest === 'string' ? [guest] : guest;
  const many = names.length > 1;
  const all = many ? `All ${names.length + 1} spots open up` : 'Both spots open up';
  const out = `Your guest${many ? 's' : ''} ${namesAnd(names)} drop${many ? '' : 's'} out too.`;
  if (!late) return `${out} ${all} for someone else.${moneyLine}`;
  if (late.spots <= 0) return `${out} ${all}. You don’t owe anything because the game still has 4 players.${moneyLine}`;
  const past = `It’s past the ${late.cutoff} cutoff. ${out}`;
  const spotWord = late.spots === 1 ? 'your spot' : `your ${late.spots} spots`;
  // Every spot is short: nothing comes back. Fewer: the rest of what they paid comes back as credit.
  const spare = names.length + 1 - late.spots;
  const whose = many ? '' : 'Your guest’s';
  // Zip 76: already paid: the money stays on the game, nothing more is owed.
  if (late.paid)
    return `${past} Your ${fmt(late.owesCents)} stays on this game unless someone takes ${spotWord}.${
      spare === 0 ? '' : late.backCents ? ` ${many ? 'The other' : whose} ${fmt(late.backCents)} comes back as credit.` : many ? '' : ` ${whose} spot isn’t needed.`
    }`;
  return `${past} If no one takes ${spotWord}, you still owe ${fmt(late.owesCents)}.${spare > 0 && !many ? ` ${whose} spot isn’t needed.` : ''}`;
}

/**
 * The confirm a host reads before removing their guest (mock player_pair_3). `late`: after 10:00 PM the night before with late fees on, and removing the
 * guest would leave the game below 4: the guest's share stays owed until someone takes the spot. Otherwise as before.
 */
export function removeGuestText(guest: string, guestShareCents: number, paid: boolean, fmt: (cents: number) => string, late: { cutoff: string } | null = null): string {
  if (late)
    return paid
      ? `It’s past the ${late.cutoff} cutoff and the game would drop below 4. ${guest}’s ${fmt(guestShareCents)} stays on this game unless someone takes the spot.`
      : `It’s past the ${late.cutoff} cutoff and the game would drop below 4. If no one takes ${guest}’s spot, you still owe ${fmt(guestShareCents)}.`;
  return paid ? `${guest} comes off your tab. ${guest}’s ${fmt(guestShareCents)} goes to your credit.` : `${guest} comes off your tab. You owe ${fmt(guestShareCents)} less.`;
}

/**
 * A names line with guests (player cards, organizer cards): a guest right after its host reads "Rowan + Sam (guest)" (`guestAt`
 * marks it); a guest whose host is not next to it reads "Sam (Rowan's guest)". With no guest
 * the names come back exactly as given and `guestAt` is missing, so the line is drawn as before.
 */
export function guestLine(list: readonly { name: string; guestOf?: string }[]): { names: string[]; guestAt?: boolean[] } {
  if (!list.some((p) => !!p.guestOf)) return { names: list.map((p) => p.name) };
  const names: string[] = [];
  const guestAt: boolean[] = [];
  list.forEach((p, i) => {
    const prev = list[i - 1];
    // Zip 179: right after the host, or after another guest of the same host who is.
    const paired = !!p.guestOf && !!prev && (prev.guestOf ? prev.guestOf === p.guestOf && guestAt[i - 1] : prev.name === p.guestOf);
    names.push(p.guestOf && !paired ? `${p.name} (${p.guestOf}’s guest)` : p.name);
    guestAt.push(paired);
  });
  return { names, guestAt };
}

/** The organizer's roster rows as a names list: each seat that is in, its guest right after it. */
export function rosterLine(
  roster: readonly { name: string; status: string; playerId: string; guests?: { name: string; status: string }[] }[],
  skipId?: string | null,
): { names: string[]; guestAt?: boolean[] } {
  const rows = roster.filter((r) => r.playerId !== skipId);
  return guestLine(rows.filter((r) => r.status === 'confirmed').flatMap((r) => [{ name: r.name }, ...(r.guests ?? []).filter((g) => g.status === 'confirmed').map((g) => ({ name: g.name, guestOf: r.name }))]));
}

/** A names line as plain text: "Rowan + Sam (guest), Parker" (no guest: the names joined with ", ", exactly as before). */
export function lineText(line: { names: string[]; guestAt?: boolean[] }): string {
  return line.names.map((n, i) => (line.guestAt?.[i] ? ` + ${n} (guest)` : `${i > 0 ? ', ' : ''}${n}`)).join('');
}

/**
 * Round 2 (Alex): each person on a seat has their own paid line, while the money stays ONE record on the host's seat. `coveredCents` is what the
 * seat holds now (its payment when paid, else credit and earlier cash on it), `priceCents` the seat's whole price (one equal share each).
 * The money covers guests whose share was marked paid first (`first`), then the host, then the other guests in the order they were added, one
 * whole share at a time. So the "owes" always add up to exactly what the seat still owes, with part credit or a new final price on it too.
 */
export function sharesPaid(coveredCents: number, priceCents: number, guests: readonly Pick<Guest, 'first'>[]): { host: boolean; hostOwesCents: number; shareCents: number; guests: { paid: boolean; owesCents: number }[] } {
  const share = Math.floor(priceCents / (guests.length + 1));
  let left = Math.max(0, coveredCents);
  const take = () => {
    const owes = Math.max(0, share - left);
    left = Math.max(0, left - share);
    return owes;
  };
  const owes: number[] = guests.map(() => 0);
  guests.forEach((g, i) => { if (g.first) owes[i] = take(); });
  const hostOwesCents = take();
  guests.forEach((g, i) => { if (!g.first) owes[i] = take(); });
  return { host: hostOwesCents === 0, hostOwesCents, shareCents: share, guests: owes.map((c) => ({ paid: c === 0, owesCents: c })) };
}

/**
 * Round 2 (Alex): the Who played sheet's notes for pairs. A host marked out takes the guest out too: "Parker didn't play, so Billy didn't
 * either." A guest marked out alone: "Billy didn't play. Parker pays for 1 share." Nothing for a pair that both played.
 */
export function whoPlayedNotes(
  hosts: { host: string; guests: { name: string; out: boolean }[]; hostPlayed: boolean; organizer?: boolean }[],
  /**
   * Zip 49 (Alex): with late fees on and fewer than 4 played (`played`, the organizer counted), a host and guests who did not play owe only the
   * spots the game is short: "Parker owes $14, for the 1 spot the game was short." Left out: the notes exactly as before.
   */
  fee?: { played: number; flatCents: number; fmt: (cents: number) => string },
): string[] {
  const owes = (host: string, spotsHeld: number) => {
    if (!fee || fee.played >= 4) return '';
    const spots = lateShortSpots(fee.played, spotsHeld);
    return ` ${host} owes ${fee.fmt(fee.flatCents * spots)}, for the ${spots === 1 ? '1 spot' : `${spots} spots`} the game was short.`;
  };
  return hosts.flatMap((p) => {
    if (!p.guests.length) return [];
    // (The organizer pays the venue, never the group: no "owes" for them.)
    if (!p.hostPlayed) return [`${p.host} didn’t play, so ${namesAnd(p.guests.map((g) => g.name))} didn’t either.${p.organizer ? '' : owes(p.host, p.guests.length + 1)}`];
    const out = p.guests.filter((g) => g.out).map((g) => g.name);
    const n = 1 + p.guests.length - out.length;
    return out.length ? [`${namesAnd(out)} didn’t play. ${p.host} pays for ${n} share${n === 1 ? '' : 's'}.`] : [];
  });
}
