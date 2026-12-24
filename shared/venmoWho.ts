// Zip 185 (🎾185.autopilot): who sent a Venmo payment. Venmo's email shows the payer's NAME and never their @handle (the two real ones Alex let us
// read only show his own, "Sent to @..."), so the saved handles are used the other way round: "@Ryan-Smith-42" spells the name "Ryan Smith".
// Order (Alex): the saved handles first, then the names on the site, then payments the site has already matched (venmo_seen keeps those names).

export interface WhoPlayer {
  id: string;
  display_name: string;
  venmo_handle?: string | null;
  /** Zip 186: Alex applied a payment from this very payer to this player before (venmo_senders): as sure as their own name. */
  taught?: number | boolean | null;
}

const norm = (s: string) => s.normalize('NFKC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
export const nameWords = (s: string) => norm(s).split(' ').filter(Boolean);
export const sameName = (a: string, b: string) => norm(a) === norm(b);

/** Does the site's name ("Christopher V.", "Ryan") agree with the payer's Venmo name ("Christopher Vance", "Ryan Smith")? */
export function namesAgree(siteName: string, payer: string): boolean {
  const a = nameWords(siteName);
  const b = nameWords(payer);
  if (!a.length || !b.length || a[0] !== b[0]) return false;
  if (a.length === 1) return true;
  if (b.length === 1) return false;
  const last = a[a.length - 1].replace(/\.$/, '');
  return !!last && b[b.length - 1].startsWith(last);
}

/** Only the letters, accents off: "Ryan-Smith-42" and "Ryan Smith" are both "ryansmith". */
const letters = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');

/** Does this saved Venmo handle spell the payer's name, first and last? An id link ("id:123") and a one word name never do. */
export function handleSpells(handle: string | null | undefined, payer: string): boolean {
  if (!handle || handle.startsWith('id:')) return false;
  const w = nameWords(payer).map(letters).filter(Boolean);
  const h = letters(handle);
  return w.length >= 2 && h.length >= 5 && (h === w.join('') || h === w[0] + w[w.length - 1]);
}

/** Does this handle spell the same first name with ANOTHER last name ("@Ryan-Jones" for a payer "Ryan Smith")? */
export function handleDenies(handle: string | null | undefined, payer: string): boolean {
  if (!handle || handle.startsWith('id:') || handleSpells(handle, payer)) return false;
  const w = nameWords(payer).map(letters).filter(Boolean);
  const h = letters(handle);
  if (w.length < 2 || !h.startsWith(w[0])) return false;
  const rest = h.slice(w[0].length);
  const last = w[w.length - 1];
  return rest.length >= 3 && !rest.startsWith(last) && !last.startsWith(rest);
}

/** Is this saved handle the player's: it spells the payer's name, or (Zip 186) only their last name and the first names are the same ("@nercesian", Michael). */
export function handleIs(p: WhoPlayer, payer: string): boolean {
  if (handleSpells(p.venmo_handle, payer)) return true;
  const w = nameWords(payer);
  const last = letters(w[w.length - 1] ?? '');
  return w.length >= 2 && last.length >= 5 && !!p.venmo_handle && !p.venmo_handle.startsWith('id:') && letters(p.venmo_handle) === last && nameWords(p.display_name)[0] === w[0];
}

/** Zip 186: may a payment teach the site that this sender is this player? Only when either first name starts with the other ("Chris", "Christopher"). */
export function firstNameFits(siteName: string, payer: string): boolean {
  const a = nameWords(siteName)[0] ?? '';
  const b = nameWords(payer)[0] ?? '';
  return a.length >= 2 && b.length >= 2 && (a.startsWith(b) || b.startsWith(a));
}
/** How a sender's name is kept (venmo_senders.payer). */
export const senderKey = (payer: string): string => norm(payer);

/** A player this payer's earlier payments were matched to by the site's own note, and how many. `other`: payments for them from another Venmo name with the same first name. */
export interface Learned {
  playerId: string;
  times: number;
  other?: true;
}

/**
 * The one player this payer is, or null: the only one whose saved handle spells their name, else the only one with their name (never when that
 * player's handle spells somebody else); Zip 186: a sender Alex taught the site comes between the two. `alone`: no earlier payment of theirs was for anyone else (someone who also pays for a friend could be
 * paying for either).
 */
export function payerIs(players: readonly WhoPlayer[], payer: string, known: readonly Learned[]): { player: WhoPlayer; alone: boolean } | null {
  const learned = known.filter((l) => !l.other);
  const out = (player: WhoPlayer) => ({ player, alone: learned.every((l) => l.playerId === player.id) });
  if (!nameWords(payer).length) return null;
  const spelled = players.filter((p) => handleIs(p, payer));
  if (spelled.length) return spelled.length === 1 ? out(spelled[0]) : null;
  const taught = players.find((p) => p.taught);
  if (taught) return out(taught);
  const agree = players.filter((p) => namesAgree(p.display_name, payer));
  if (agree.length > 1) return null;
  if (agree.length === 1) {
    const p = agree[0];
    const before = learned.some((l) => l.playerId === p.id);
    if (!before && handleDenies(p.venmo_handle, payer)) return null;
    // Only a first name to go by ("Vic"), and the site knows them under another Venmo name ("Vic Doe"): this may be a different Vic.
    if (!before && nameWords(p.display_name).length === 1 && known.some((l) => l.other && l.playerId === p.id)) return null;
    return out(p);
  }
  // Nobody has that name ("Mike" on Venmo, "Michael" here): twice before, always for the same player.
  const first = nameWords(payer)[0];
  if (players.some((p) => nameWords(p.display_name)[0] === first)) return null;
  const same = learned.length === 1 && learned[0].times >= 2 ? players.find((p) => p.id === learned[0].playerId) : undefined;
  return same ? out(same) : null;
}

/**
 * The one player a note's name means, or why not. The note carries the name the site showed that player (their display name, unique in the group).
 * When two or more players share the note's first name, the payer decides: their saved Venmo handle first (Zip 185), then their Venmo name against
 * ALL of them ("Ryan" and "Ryan Jones" both agree with a payer "Ryan Jones": that is two, so nothing), and exactly one must agree; when the note
 * names one of them in full, that one must be the one that agrees.
 */
export function whoIs<P extends WhoPlayer>(players: readonly P[], noteName: string, payer: string): { player: P } | { why: 'same_name' | 'not_in_group' } {
  const first = nameWords(noteName)[0];
  const sameFirst = first ? players.filter((p) => nameWords(p.display_name)[0] === first) : [];
  if (sameFirst.length === 0) return { why: 'not_in_group' };
  const exact = players.filter((p) => sameName(p.display_name, noteName));
  if (exact.length > 1) return { why: 'same_name' };
  if (sameFirst.length === 1) {
    if (exact.length === 1) return { player: exact[0] };
    return nameWords(noteName).length === 1 ? { player: sameFirst[0] } : { why: 'not_in_group' };
  }
  const spelled = sameFirst.filter((p) => handleIs(p, payer));
  const taught = sameFirst.filter((p) => p.taught);
  const agree = spelled.length ? spelled : taught.length ? taught : sameFirst.filter((p) => namesAgree(p.display_name, payer));
  if (agree.length !== 1 || (exact.length > 0 && exact[0] !== agree[0])) return { why: 'same_name' };
  return { player: agree[0] };
}
