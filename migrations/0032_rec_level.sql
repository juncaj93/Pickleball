-- Zip 126 (🎾126.rec column): one "Rec" (recommended level) per player, editable any time on Admin > History > Skills. The Level check card's
-- Save writes it too, and a player sees the green RECOMMENDED tag at their next sign-up only when Rec differs from their latest level
-- (shared/levelCheck.ts recShown). PREVIEW ONLY until Alex OKs it on live: run this BEFORE the Zip 126 code on live (the new code reads the
-- column; the old code never does).
--
-- Additive only: ONE new nullable column on players. Every player gets NULL (no Rec: a dash on Skills, nothing on the player's screen). No
-- existing table, column, index or row is changed, dropped or renamed, except that the UPDATE below fills the new column for players who have
-- an UNUSED saved recommendation. A code rollback needs NO database step (code from before Zip 126 never reads rec_level).
--
--   players.rec_level   the organizer's recommended level in hundredths (one of the seven levels, 250 to 360), or NULL (no Rec).
ALTER TABLE players ADD COLUMN rec_level INTEGER CHECK (rec_level IS NULL OR rec_level IN (250, 275, 300, 320, 340, 350, 360));

-- Keep what Alex already saved: the Level check answer (task_log 'level_check:<tournament>:<player>', detail a level) on the player's LAST
-- ended tournament, still unused under the old rule (the player is not locked in for a later tournament that is not canceled: a spot, or a
-- whole-ticket I paid still waiting, on a sign-up still 'in'). Exactly the old read (server/tournament.ts PREVIOUS_LEVEL_SQL before Zip 126).
-- Only a level ABOVE that tournament's level is copied (the old read showed nothing else). A 'no' is not a level and is never copied. Live on Fri Dec 4, 2026 (read only): 2 saved levels, both unused, so 2 players get a Rec.
UPDATE players SET rec_level = (
  SELECT CAST(h.detail AS INTEGER)
  FROM tournament_results r JOIN tournaments t ON t.id = r.tournament_id
  JOIN task_log h ON h.session_id IS NULL AND h.kind = 'mark' AND h.task = 'level_check:' || t.id || ':' || r.player_id
  WHERE r.player_id = players.id AND t.group_id = players.group_id AND t.status = 'ended'
    AND t.id = (SELECT t1.id FROM tournament_results r1 JOIN tournaments t1 ON t1.id = r1.tournament_id
                WHERE r1.player_id = players.id AND t1.group_id = players.group_id AND t1.status = 'ended'
                  AND COALESCE(r1.approved_level, r1.picked_level) IS NOT NULL
                ORDER BY t1.final_date DESC, t1.ended_at DESC, t1.id LIMIT 1)
    AND h.detail IN ('250', '275', '300', '320', '340', '350', '360')
    AND CAST(h.detail AS INTEGER) > COALESCE(r.approved_level, r.picked_level)
    AND NOT EXISTS (SELECT 1 FROM tournament_tickets k JOIN tournaments t2 ON t2.id = k.tournament_id
            JOIN tournament_signups s2 ON s2.tournament_id = k.tournament_id AND s2.player_id = k.player_id AND s2.status = 'in'
            WHERE k.player_id = players.id AND t2.group_id = t.group_id AND t2.id <> t.id AND t2.status <> 'canceled'
              AND t2.created_at > COALESCE(t.ended_at, t.final_date)
              AND (k.place = 'spot' OR (k.place <> 'line' AND k.claim_cents > 0 AND k.credit_cents + k.paid_cents + k.claim_cents >= k.price_cents)))
  LIMIT 1)
WHERE rec_level IS NULL;

-- Undo (only to remove the feature's data entirely; a code rollback never needs it; the old task_log answers are never touched):
--   ALTER TABLE players DROP COLUMN rec_level;
