// Zip 119 (🎾119.late arrivals): RUNNING LATE and MIGHT BE LATE, the stored marks and their words. Shared by the server (the night's facts
// and the organizer's taps) and the screens (the amber line, the 15 minute nudge, the teams card's chip).
//
// Stored with no migration, exactly how Start now is kept (server/tournament.ts START_COL): ONE task_log row per tournament for each kind
// (kind 'mark', no game), its `detail` a JSON list, read as a column of the tournament row's own statement (no new trip, no new statement):
//   'tournament_late:<id>'   Running late on the night: [{ u, at, here?, out? }], one entry per mark, in the order they were made. `u` is the
//                            unit: a team's id (Locked doubles, Pick your partner: the TEAM is late) or a player's id (Americano: the player).
//                            `at` the tap; `here` They're here; `out` Not coming (Player left did the rest). An entry with neither is still late.
//   'tournament_maybe:<id>'  Might be late before the night: the units tagged, in the order they were tagged (["teamId", ...]).
// The rule that uses Running late is shared/rollingCourts.ts (the replay); the order of the first sits is shared/firstSit.ts.

export const LATE_TASK = "tournament_late:";
export const MAYBE_TASK = "tournament_maybe:";

/** One Running late mark. */
export interface LateMark {
  u: string;
  at: string;
  here?: string;
  out?: string;
}

const isIso = (x: unknown): x is string =>
  typeof x === "string" && Number.isFinite(Date.parse(x));

/** The stored marks (bad or missing JSON: none). */
export function parseLate(json: string | null | undefined): LateMark[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    if (!Array.isArray(v)) return [];
    return v
      .filter(
        (x) =>
          x &&
          typeof x === "object" &&
          typeof x.u === "string" &&
          x.u &&
          isIso(x.at),
      )
      .map((x) => ({
        u: x.u as string,
        at: x.at as string,
        ...(isIso(x.here) ? { here: x.here as string } : {}),
        ...(isIso(x.out) ? { out: x.out as string } : {}),
      }));
  } catch {
    return [];
  }
}

/** The tagged units (bad or missing JSON: none), each once, in tag order. */
export function parseMaybe(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const v = JSON.parse(json);
    return Array.isArray(v)
      ? [
          ...new Set(
            v.filter((x): x is string => typeof x === "string" && x.length > 0),
          ),
        ]
      : [];
  } catch {
    return [];
  }
}

/** Still late now: marked, and neither They're here nor Not coming yet. */
export const isOpen = (m: LateMark): boolean => !m.here && !m.out;

/** The marks still open (one per unit: a unit is never marked twice at once). */
export function openMarks(marks: readonly LateMark[]): LateMark[] {
  const seen = new Set<string>();
  return marks.filter(
    (m) => isOpen(m) && !seen.has(m.u) && (seen.add(m.u), true),
  );
}

/** The marks as the rule's spans, keyed by what the replay calls the players (`keyOf`: a team id -> "T3"; a player id as it is). */
export function lateSpans(
  marks: readonly LateMark[],
  keyOf: (u: string) => string | null = (u) => u,
): { key: string; from: number; until: number | null }[] {
  const out: { key: string; from: number; until: number | null }[] = [];
  for (const m of marks) {
    const key = keyOf(m.u);
    if (!key) continue;
    const ends = [m.here, m.out]
      .filter((x): x is string => !!x)
      .map((x) => Date.parse(x));
    out.push({
      key,
      from: Date.parse(m.at),
      until: ends.length ? Math.min(...ends) : null,
    });
  }
  return out;
}

/** The 15 minute nudge (Alex): after this many minutes marked late the amber line adds one short line. */
export const NUDGE_MINUTES = 15;

/** Whole minutes since the mark (never below 0). */
export const minutesLate = (at: string, nowIso: string): number =>
  Math.max(0, Math.floor((Date.parse(nowIso) - Date.parse(at)) / 60_000));

/** The nudge line: "Still waiting. 15 min." from 15 minutes on (the minutes keep counting), else null. */
export function nudgeWords(at: string, nowIso: string): string | null {
  const m = minutesLate(at, nowIso);
  return m >= NUDGE_MINUTES ? `Still waiting. ${m} min.` : null;
}

/** "Running late: Parker + Quinn" (a team's two first names joined, or one player's name). */
export const lateLine = (label: string): string => `Running late: ${label}`;

/**
 * Zip 119: a break (Zip 89: nobody sits, 5 minutes after every 2nd round) is skipped when a game of the round after it already went on a court
 * before the round before it ended. Only a late hold does that (a held game finishes its round late while later games played on): that round
 * has begun, so no break is owed and its other games are not kept waiting for one nobody sees. With no Running late mark: never (as before).
 */
export function dropBrokenBreaks(
  breaks: Map<number, number>,
  breakMs: number,
  anyLate: boolean,
  startsOf: (round: number) => number[],
): Map<number, number> {
  if (!anyLate) return breaks;
  for (const [round, until] of [...breaks])
    if (startsOf(round).some((ms) => ms < until - breakMs))
      breaks.delete(round);
  return breaks;
}
