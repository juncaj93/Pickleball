-- Zip 182 (🎾182.followups): one index for the Second Chance read on admin Home (server/secondChance.ts marksForRead). Alex approved it
-- (docs/audits/AUDIT_2026-12.md, finding 3).
--
-- That read wants a handful of rows (one or two games near now, six names) and had no index that starts with the game, so it walked every
-- per-game row the group ever had. With this it goes straight to the games it asks for.
--
-- Additive only: one index, no table and no row changes, same answers. Older code never needs it, so a code rollback needs NO database step.
-- Cost: one more index entry for each new per-game task_log row, a handful a day.
-- Undo: DROP INDEX IF EXISTS idx_task_log_game_task;
CREATE INDEX IF NOT EXISTS idx_task_log_game_task ON task_log (session_id, task) WHERE session_id IS NOT NULL;
