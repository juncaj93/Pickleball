// Zip 152 (🎾152.lists): the admin Players list order. Pure, so the screen and the unit tests share it.
// (a) people in an upcoming game first, the soonest game first; (b) on the same day, the person in MORE upcoming games first; (c) then money:
// Owes, then Held, then Credit, the larger amount first; (d) then A to Z. People with no upcoming game come after, and among them anyone with
// a money chip (same order) comes before anyone without; then A to Z.
export type ChipKindOrder = 'owes' | 'held' | 'credit';

export interface ListSortInput {
  name: string;
  /** The local day ('YYYY-MM-DD') of the soonest upcoming game they are confirmed in (null: none). */
  nextDay: string | null;
  /** Start time of that game, as a tie-break inside one day. */
  nextMs: number | null;
  /** How many upcoming games (this week or next) they are confirmed in. */
  games: number;
  /** Their first (highest priority) money chip, if any. */
  chip: { kind: ChipKindOrder; cents: number } | null;
}

const KIND_RANK: Record<ChipKindOrder, number> = { owes: 0, held: 1, credit: 2 };

export function comparePlayers(a: ListSortInput, b: ListSortInput): number {
  const ag = a.nextDay !== null;
  const bg = b.nextDay !== null;
  if (ag !== bg) return ag ? -1 : 1;
  if (ag && bg) {
    if (a.nextDay !== b.nextDay) return (a.nextDay as string) < (b.nextDay as string) ? -1 : 1;
    if (a.games !== b.games) return b.games - a.games;
  }
  const ac = a.chip;
  const bc = b.chip;
  if (!!ac !== !!bc) return ac ? -1 : 1;
  if (ac && bc) {
    if (ac.kind !== bc.kind) return KIND_RANK[ac.kind] - KIND_RANK[bc.kind];
    if (ac.cents !== bc.cents) return bc.cents - ac.cents;
  }
  return a.name.localeCompare(b.name);
}

/** Sorts a copy of `items` with the rules above; `key` reads the sort fields from an item. */
export function sortPlayers<T>(items: readonly T[], key: (t: T) => ListSortInput): T[] {
  return [...items].sort((x, y) => comparePlayers(key(x), key(y)));
}
