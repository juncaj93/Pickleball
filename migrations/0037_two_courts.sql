-- Zip 172 (🎾172.two-courts): a game can hold two courts side by side. Alex approved this one small change (Dec 19, 2026).
--
--   sessions.courts   how many courts the game has, 1 or 2. Every existing game starts at 1 (the default), so nothing it shows or charges moves.
--   sessions.court2   the second court's number (1 to 16), or NULL (not set). The first court stays in sessions.court (migration 0017).
--
-- With 2 courts a game seats 8, so its final price is floor(8 x flat / N) (shared/pricing.ts) and its court cost counts twice (server/repo.ts
-- courtCostOf). With 1 court everything is exactly as before.
--
-- Additive only: no existing table, column, index or row is changed, dropped or renamed. Older code never reads these columns (it reads
-- sessions with SELECT * and ignores them), so a code rollback needs NO database step. Backups carry them like every sessions column.
-- Rollback (only if ever needed; SQLite 3.35+, as D1):
--   ALTER TABLE sessions DROP COLUMN court2;
--   ALTER TABLE sessions DROP COLUMN courts;
ALTER TABLE sessions ADD COLUMN courts INTEGER NOT NULL DEFAULT 1 CHECK (courts IN (1, 2));
ALTER TABLE sessions ADD COLUMN court2 INTEGER CHECK (court2 IS NULL OR (court2 >= 1 AND court2 <= 16));
