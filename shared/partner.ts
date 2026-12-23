// Zip 115 (🎾115.partner): "Pick your partner", the third tournament style, as pure functions (the server, the organizer's file and the player's
// tournament file all read these, so they always agree). The night itself is Locked doubles (tournaments.format stays 'doubles'; the flag is
// tournaments.pick_partner, migration 0031). Here: who is paired with whom, who asked whom, who is still open, and the organizer's ranking by
// team total. Players never see a level: the player view built from this carries names only.
//
//   A pair       two players on the list who picked each other (tournament_signups.partner_id both ways).
//   An ask       a player on the list who picked someone who has not picked them back. It stands while that person is in no pair; once they
//                pair with someone else, or pick someone else themselves, the server clears it (partner_at 'no:<their id>': "turned down").
//   Open         on the list, in no pair, no ask standing (Find a partner lists them, tagged Open).
//   Approved     the organizer's OK on a pair (pair_ok on both rows). Teams lock from approved pairs only.

/** One sign-up as these rules read it (the server maps its rows to this; tests build them by hand). */
export interface PartnerRow {
  playerId: string;
  name: string;
  /** 'in' is on the list; anything else (out, kept) is not. */
  status: string;
  /** The level that counts, hundredths (the organizer's when set, else the player's pick). */
  level: number;
  partnerId: string | null;
  partnerAt: string | null;
  teamName: string | null;
  pairOk: string | null;
}

export interface PairOf {
  /** The two players, the one who picked first first. */
  a: string;
  b: string;
  /** When the pair formed (the later of the two picks). */
  at: string;
  approved: boolean;
  teamName: string | null;
}

export interface AskOf {
  from: string;
  to: string;
  at: string;
  /** The organizer already approved it (it becomes a team once the other player says yes). */
  approved: boolean;
}

export interface PairState {
  pairs: PairOf[];
  asks: AskOf[];
  /** On the list, in no pair, no ask standing, in sign-up order. */
  open: string[];
  /** Player id -> their partner (pairs only). */
  partnerOf: Map<string, string>;
}

/** The marker partner_at holds after an ask was turned down (the asker's row): 'no:<the other player's id>'. */
export const TURNED_DOWN = 'no:';
export const turnedDownOf = (partnerAt: string | null | undefined): string | null =>
  typeof partnerAt === 'string' && partnerAt.startsWith(TURNED_DOWN) ? partnerAt.slice(TURNED_DOWN.length) || null : null;

/** THE pair rule. Rows in sign-up order. */
export function pairState(rows: readonly PartnerRow[]): PairState {
  const inRows = rows.filter((r) => r.status === 'in');
  const byId = new Map(inRows.map((r) => [r.playerId, r]));
  const partnerOf = new Map<string, string>();
  const pairs: PairOf[] = [];
  for (const r of inRows) {
    if (!r.partnerId || partnerOf.has(r.playerId) || r.partnerId === r.playerId) continue;
    const o = byId.get(r.partnerId);
    if (!o || o.partnerId !== r.playerId) continue;
    partnerOf.set(r.playerId, o.playerId);
    partnerOf.set(o.playerId, r.playerId);
    const [first, second] = (r.partnerAt ?? '') <= (o.partnerAt ?? '') ? [r, o] : [o, r];
    pairs.push({
      a: first.playerId,
      b: second.playerId,
      at: second.partnerAt ?? first.partnerAt ?? '',
      approved: !!r.pairOk && !!o.pairOk,
      teamName: r.teamName ?? o.teamName ?? null,
    });
  }
  const asks: AskOf[] = [];
  for (const r of inRows) {
    if (!r.partnerId || partnerOf.has(r.playerId) || r.partnerId === r.playerId) continue;
    // An ask stands while the other player is in no pair (they may not be on the list yet: the ask card asks them to sign up).
    if (partnerOf.has(r.partnerId)) continue;
    asks.push({ from: r.playerId, to: r.partnerId, at: r.partnerAt ?? '', approved: !!r.pairOk });
  }
  const asking = new Set(asks.map((x) => x.from));
  const open = inRows.filter((r) => !partnerOf.has(r.playerId) && !asking.has(r.playerId)).map((r) => r.playerId);
  pairs.sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0));
  return { pairs, asks, open, partnerOf };
}

/** The asks waiting on this player (newest first): the cards "Wren picked you as a partner". */
export function asksTo(state: PairState, playerId: string): AskOf[] {
  return state.asks.filter((x) => x.to === playerId).sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
}

// ---------------------------------------------------------------------------------------------------------------------
// The organizer's Pairs list (picture ADMIN 2): ranked by team total, pending pairs included
// ---------------------------------------------------------------------------------------------------------------------

/** A level as the organizer's screens show it: this tournament's, else the last one's with its date, else none. */
export interface RatedPlayer {
  id: string;
  name: string;
  /** Hundredths, or null: never rated. */
  level: number | null;
  /** 'now': picked for this tournament; 'set': the organizer's level for this tournament; 'last': their level at their last tournament. */
  from: 'now' | 'set' | 'last' | 'quick' | null;
  /** 'last' only: that tournament's date ('YYYY-MM-DD'). */
  lastDate?: string | null;
  /** Locked in (a paid spot). */
  paid?: boolean;
}

export type PairRowStatus = 'locked' | 'approved' | 'pending' | 'asked' | 'looking';

export interface PairListRow {
  key: string;
  a: RatedPlayer;
  /** Null: a player on their own (Looking). */
  b: RatedPlayer | null;
  status: PairRowStatus;
  /** Hundredths; a player with no level counts as 3.0 (the draft's default). */
  total: number;
  teamName: string | null;
  /** 1, 2, 3 ... among the pairs (the looking players have none). */
  rank: number | null;
}

/** The draft's default level for a player with none (shared/tournamentSchedule.ts uses 300 too). */
export const NO_LEVEL = 300;
const lvl = (p: RatedPlayer | null) => (p ? (p.level ?? NO_LEVEL) : 0);

/**
 * The Pairs list: every pair and every standing ask, strongest total first (pending pairs ranked with the rest), then the players still looking.
 * `rated` has every player the rows name (on the list or asked). Equal totals keep the order the pairs formed.
 */
export function pairList(state: PairState, rated: ReadonlyMap<string, RatedPlayer>): PairListRow[] {
  const who = (id: string): RatedPlayer => rated.get(id) ?? { id, name: 'A player', level: null, from: null };
  const rows: PairListRow[] = [];
  for (const p of state.pairs) {
    const a = who(p.a);
    const b = who(p.b);
    const status: PairRowStatus = !p.approved ? 'pending' : a.paid && b.paid ? 'locked' : 'approved';
    rows.push({ key: `${p.a}+${p.b}`, a, b, status, total: lvl(a) + lvl(b), teamName: p.teamName, rank: null });
  }
  for (const x of state.asks) {
    const a = who(x.from);
    const b = who(x.to);
    rows.push({ key: `${x.from}>${x.to}`, a, b, status: 'asked', total: lvl(a) + lvl(b), teamName: null, rank: null });
  }
  const ranked = rows.map((r, i) => ({ r, i })).sort((x, y) => y.r.total - x.r.total || x.i - y.i).map((x, i) => ({ ...x.r, rank: i + 1 }));
  const alone = state.open.map((id) => ({ key: id, a: who(id), b: null, status: 'looking' as const, total: lvl(who(id)), teamName: null, rank: null }));
  return [...ranked, ...alone];
}

/** "Locked in", "Approved", "Pending approval", "Sage not yet", "Looking": the words on the right of a Pairs row. */
export function pairRowWords(r: PairListRow): string {
  if (r.status === 'locked') return 'Locked in';
  if (r.status === 'approved') return 'Approved';
  if (r.status === 'pending') return 'Pending approval';
  if (r.status === 'asked') return `${firstName(r.b?.name ?? '')} not yet`;
  return 'Looking';
}

/** The ball on a Pairs row is gold once the organizer approved the pair. */
export const pairRowGold = (r: PairListRow): boolean => r.status === 'locked' || r.status === 'approved';

/** "3.5 + 3.0 = 6.5" (a level shown with one decimal; none: "?"), or "3.2 alone". */
export function pairSums(r: PairListRow): string {
  const one = (p: RatedPlayer) => (p.level === null ? '?' : levelText(p.level));
  if (!r.b) return `${one(r.a)} alone`;
  return `${one(r.a)} + ${one(r.b)} = ${levelText(r.total)}`;
}

/** 350 -> "3.5", 360 -> "3.6", 660 -> "6.6", 325 -> "3.25". */
export const levelText = (hundredths: number): string => (Math.round(hundredths) / 100).toFixed(2).replace(/0$/, '');

/** The organizer's Home button line: "4 pairs · 2 waiting · 1 looking" (a part at 0 is left out; nothing yet: "No pairs yet"). */
export function pairsLine(state: PairState): string {
  const pending = state.pairs.filter((p) => !p.approved).length;
  const waiting = pending + state.asks.length;
  const parts = [
    state.pairs.length ? `${state.pairs.length} ${state.pairs.length === 1 ? 'pair' : 'pairs'}` : '',
    waiting ? `${waiting} waiting` : '',
    state.open.length ? `${state.open.length} looking` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'No pairs yet';
}

/** Where a pair would rank among the others (the organizer's "Where they'd rank"): the list of pairs with this one added, strongest first. */
export function rankWith(rows: readonly PairListRow[], add: { key: string; a: RatedPlayer; b: RatedPlayer }, without: readonly string[] = []): PairListRow[] {
  const keep = rows.filter((r) => r.b && !without.includes(r.a.id) && !without.includes(r.b.id));
  const mine: PairListRow = { key: add.key, a: add.a, b: add.b, status: 'pending', total: lvl(add.a) + lvl(add.b), teamName: null, rank: null };
  // Equal totals: the new pair goes above the ones already there (it is the one being looked at).
  return [mine, ...keep].map((r, i) => ({ r, i })).sort((x, y) => y.r.total - x.r.total || x.i - y.i).map((x, i) => ({ ...x.r, rank: i + 1 }));
}

/** "Christopher Vanderberg" -> "Christopher". */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || name;

/** "Quinn + Christopher": a pair's short name on the organizer's rows. */
export const pairName = (a: string, b: string): string => `${firstName(a)} + ${firstName(b)}`;

/**
 * Teams lock from the approved pairs: every player locked in must be in an approved pair whose two players are both locked in. Returns the pairs
 * to make teams of, or what is missing ("Sage has no partner yet.", "Reese hasn't paid.", "Wren + Parker are not approved yet.").
 */
export function teamsFromPairs(state: PairState, locked: ReadonlySet<string>, names: ReadonlyMap<string, string>): { ok: true; pairs: PairOf[] } | { ok: false; why: string } {
  const nm = (id: string) => firstName(names.get(id) ?? 'A player');
  const pairs: PairOf[] = [];
  for (const p of state.pairs) {
    const inA = locked.has(p.a);
    const inB = locked.has(p.b);
    if (!inA && !inB) continue;
    if (!inA || !inB) return { ok: false, why: `${nm(inA ? p.b : p.a)} hasn’t paid.` };
    if (!p.approved) return { ok: false, why: `${pairName(names.get(p.a) ?? '', names.get(p.b) ?? '')} is not approved yet.` };
    pairs.push(p);
  }
  const paired = new Set(pairs.flatMap((p) => [p.a, p.b]));
  const loose = [...locked].filter((id) => !paired.has(id));
  if (loose.length) return { ok: false, why: `${loose.map(nm).join(', ')} ${loose.length === 1 ? 'has' : 'have'} no partner yet.` };
  if (pairs.length < 3) return { ok: false, why: `Needs at least 3 teams. ${pairs.length} ${pairs.length === 1 ? 'is' : 'are'} ready.` };
  if (pairs.length > 8) return { ok: false, why: `${pairs.length} teams. 8 at most.` };
  return { ok: true, pairs };
}

/** The style's name and the rule line under it on cards and the sign up sheet. */
export const PARTNER_NAME = 'Pick your partner';
