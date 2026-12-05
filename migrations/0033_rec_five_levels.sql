-- Zip 127 (🎾127.five levels): FIVE levels instead of seven (2.0 2.5 3.0 3.5 4.0, stored 200 250 300 350 400). Migration 0032 locked the
-- Rec column (players.rec_level) to the seven old levels, so a Rec of 2.0 or 4.0 could not be saved. This swaps that lock for the five levels.
-- Approved by Alex (Option A, Dec 4, 2026). PREVIEW FIRST; on live only with Alex's typed go, backup and Time Travel bookmark first, and BEFORE
-- the Zip 127 code (the new code saves 2.0 and 4.0). Deploy the code RIGHT AFTER: the Zip 126 code still offers 2.7, 3.2, 3.4 and 3.6 in the
-- Rec picker and the Level check card, and saving one of those fails this lock (an error; the Level check Save fails whole) until the new code
-- is live (review). A code rollback to Zip 126 needs the undo steps at the end of this file FIRST.
--
-- Only the players table, only its rec_level column. SQLite cannot change a CHECK in place, so the column is rebuilt inside players:
--   1. copy every saved Rec aside (a helper column), snapped to the nearest of the five (a tie goes up: 2.75 -> 3.0; 3.4 -> 3.5; 3.6 -> 3.5);
--   2. drop rec_level, add it back with the five-level lock;
--   3. put the copied Recs back and drop the helper column.
-- Every player keeps a Rec if they had one (on the nearest of the five); nobody gains one. No other table, column, index or row changes.
-- Live on Fri Dec 4, 2026 (read only): 2 Recs, 3.4 -> 3.5 and 3.5 -> 3.5.
--
--   players.rec_level   the organizer's recommended level in hundredths (one of the five levels, 200 to 400), or NULL (no Rec).
ALTER TABLE players ADD COLUMN rec_level_0033 INTEGER;
UPDATE players SET rec_level_0033 = CASE
  WHEN rec_level IS NULL THEN NULL
  WHEN rec_level < 225 THEN 200
  WHEN rec_level < 275 THEN 250
  WHEN rec_level < 325 THEN 300
  WHEN rec_level < 375 THEN 350
  ELSE 400 END;
ALTER TABLE players DROP COLUMN rec_level;
ALTER TABLE players ADD COLUMN rec_level INTEGER CHECK (rec_level IS NULL OR rec_level IN (200, 250, 300, 350, 400));
UPDATE players SET rec_level = rec_level_0033 WHERE rec_level_0033 IS NOT NULL;
ALTER TABLE players DROP COLUMN rec_level_0033;

-- Undo (back to 0032's seven-level lock; a 2.0 Rec becomes 2.5 and a 4.0 Rec becomes 3.6, the nearest the old lock allows):
--   ALTER TABLE players ADD COLUMN rec_level_0033 INTEGER;
--   UPDATE players SET rec_level_0033 = CASE WHEN rec_level = 200 THEN 250 WHEN rec_level = 400 THEN 360 ELSE rec_level END;
--   ALTER TABLE players DROP COLUMN rec_level;
--   ALTER TABLE players ADD COLUMN rec_level INTEGER CHECK (rec_level IS NULL OR rec_level IN (250, 275, 300, 320, 340, 350, 360));
--   UPDATE players SET rec_level = rec_level_0033 WHERE rec_level_0033 IS NOT NULL;
--   ALTER TABLE players DROP COLUMN rec_level_0033;
