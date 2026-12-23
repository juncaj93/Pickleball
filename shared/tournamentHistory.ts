// Zip 125 (🎾125.tourney drilldown): History > Tournaments > one finished tournament (organizer only, read only). The detail page shows the final
// standings, every game in order with its score, and the prizes as End tournament recorded them. Loaded only on the tap, one request
// (GET /api/admin/tournament-history/:id, server/tournamentHistory.ts), one database trip. Pure helpers here so the server and the tests share
// them. Nothing here works out a ranking (the order is End's saved order, shared/results.ts boardRows) or any money (the credit is read from
// the ledger rows End wrote).
import type { AdminDayGame, AdminRoundGame, EndStanding, TournamentFormat } from './tournament';

/** The three styles as the organizer knows them (Pick your partner is played as Locked doubles: format 'doubles', pick_partner 1). */
export type HistoryStyle = 'doubles' | 'americano' | 'partner';

/** One standings row: the End card's row (shared/results.ts boardRows), plus one small gray line with the other tiebreaker number. */
export interface HistoryStanding extends EndStanding {
  /** "62 points scored" (Locked doubles) or "+12 point difference" (Americano). Absent when no score was saved. */
  detail?: string;
}

/** One finish that was awarded: 1st place (the champion credit and the medal) or 2nd place (the 2nd place credit). */
export interface HistoryPrize {
  award: 'champion' | 'second' | 'overachiever';
  /** "1st place" / "2nd place" / (Zip 130) "Overachiever award". */
  place: string;
  /** Locked doubles and Pick your partner: the team's name. */
  team?: string;
  /** The gold medal came with it (1st place). */
  medal: boolean;
  /** Who got it and the credit the ledger holds for them ($0: none was written, e.g. the organizer or a $0 prize). */
  people: { name: string; cents: number; organizer?: true }[];
}

export interface TournamentDetailView {
  id: string;
  name: string;
  date: string | null;
  format: TournamentFormat;
  style: HistoryStyle;
  /** "Locked doubles", "Americano", "Pick your partner". */
  styleName: string;
  players: number;
  /** The gold medal's name (a team with its players, or one player); null when nobody has it. */
  winner: { name: string; players?: string[] } | null;
  standings: HistoryStanding[];
  standingsNote: string;
  /** Every game in its order. Locked doubles: the organizer's day view games (src/pages/admin/scoreboardData.ts boardGame draws them). */
  games: { kind: 'doubles'; list: AdminDayGame[] } | { kind: 'americano'; list: AdminRoundGame[]; sits: { round: number; names: string[] }[] };
  /** A plain line when games or scores are missing ("No games were saved for this tournament."). */
  gamesNote?: string;
  prizes: HistoryPrize[];
  /** The credit End wrote for this tournament, in all (the ledger's award rows). */
  paidCents: number;
  /** Zip 183: a Pickup tourney: no prizes on its page; `early`: ended before every game was played. */
  quick?: true;
  early?: true;
}

/** The ledger reasons End writes (server/tournamentEnd.ts awardReason). */
export const prizeReasons = (tournamentId: string): [string, string, string] => [`tour:${tournamentId}:champion`, `tour:${tournamentId}:second`, `tour:${tournamentId}:overachiever`];

/** "+4", "0", "−4" (the site's minus sign, as diffLabel writes it). */
export const signedNumber = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

/** A saved result with the fields the prizes need. */
export interface PrizeResult {
  player_id: string;
  display_name: string;
  award: string | null;
  medal: number;
  team_name?: string | null;
}

/** One award credit row of the ledger (reason 'tour:<id>:champion' or ':second'). */
export interface PrizeLedgerRow {
  player_id: string;
  amount_cents: number;
  reason: string;
  display_name: string | null;
}

/**
 * The prizes as recorded: one block per finish that was awarded (1st, then 2nd), its people from the saved results (award), each with the
 * credit the ledger holds for them. A ledger row whose player has no saved award (should not happen) still shows under its finish, so no
 * money row is ever left out. Nothing is worked out from prices or settings.
 */
export function prizesOf(
  tournamentId: string,
  results: readonly PrizeResult[],
  ledger: readonly PrizeLedgerRow[],
  orgId: string | null,
  /** Zip 130: the Overachiever award End recorded (the winners and their ids), or null. */
  overWon: { winners: { id: string; name: string }[] } | null = null,
): { prizes: HistoryPrize[]; paidCents: number } {
  const [champ, second, over] = prizeReasons(tournamentId);
  const ours = ledger.filter((l) => l.reason === champ || l.reason === second || l.reason === over);
  const prizes: HistoryPrize[] = [];
  for (const award of ['champion', 'second'] as const) {
    const reason = award === 'champion' ? champ : second;
    const who = results.filter((r) => r.award === award);
    const rows = ours.filter((l) => l.reason === reason);
    const people = who.map((r) => {
      const cents = rows.filter((l) => l.player_id === r.player_id).reduce((s, l) => s + l.amount_cents, 0);
      return { name: r.display_name, cents, ...(orgId && r.player_id === orgId ? { organizer: true as const } : {}) };
    });
    for (const l of rows) if (!who.some((r) => r.player_id === l.player_id)) people.push({ name: l.display_name ?? 'A player', cents: l.amount_cents });
    if (!people.length) continue;
    const team = who.find((r) => r.team_name)?.team_name ?? undefined;
    prizes.push({ award, place: award === 'champion' ? '1st place' : '2nd place', ...(team ? { team } : {}), medal: who.some((r) => r.medal === 1), people });
  }
  // Zip 130: the Overachiever award, from End's record (who won) and the ledger (what each got; the organizer none).
  const overRows = ours.filter((l) => l.reason === over);
  const overPeople = (overWon?.winners ?? []).map((w) => ({
    name: w.name,
    cents: overRows.filter((l) => l.player_id === w.id).reduce((s, l) => s + l.amount_cents, 0),
    ...(orgId && w.id === orgId ? { organizer: true as const } : {}),
  }));
  for (const l of overRows) if (!(overWon?.winners ?? []).some((w) => w.id === l.player_id)) overPeople.push({ name: l.display_name ?? 'A player', cents: l.amount_cents });
  if (overPeople.length) prizes.push({ award: 'overachiever', place: 'Overachiever award', medal: false, people: overPeople });
  return { prizes, paidCents: ours.reduce((s, l) => s + l.amount_cents, 0) };
}

/** Americano: each player's point difference over the games with a score (their side's points minus the other side's). */
export function americanoDiffs(games: readonly AdminRoundGame[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of games) {
    if (g.status === 'skipped' || g.scoreA === null || g.scoreB === null) continue;
    for (const id of g.a.ids) out.set(id, (out.get(id) ?? 0) + g.scoreA - g.scoreB);
    for (const id of g.b.ids) out.set(id, (out.get(id) ?? 0) + g.scoreB - g.scoreA);
  }
  return out;
}

/** Locked doubles: each team's (seat's) points scored over the games with a result and a score (the tie rule's last number). */
export function doublesScored(games: readonly AdminDayGame[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const g of games) {
    if (g.skipped || !g.winner || g.scoreA === null || g.scoreB === null || !g.a || !g.b) continue;
    out.set(g.a.seat, (out.get(g.a.seat) ?? 0) + g.scoreA);
    out.set(g.b.seat, (out.get(g.b.seat) ?? 0) + g.scoreB);
  }
  return out;
}
