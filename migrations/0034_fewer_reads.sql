-- Zip 148, "Fewer reads" (spend fewer database rows). Indexes only.
--
-- Why: Cloudflare's free plan lets the whole account read 5,000,000 database rows a day, and Alex's other site shares that cap. On Wed Dec 9
-- this database read 2,013,293 rows although the group only has about 35 games, 90 sign-ups and 730 History lines. The reason is a few small
-- tables read in full by questions that only want a handful of rows, asked every 5 seconds by every open screen:
--   * History (admin_audit_log): "which games were canceled with a charge" and "who had a late fee cleared" filter on the kind of line, but the
--     only index is (group, time), so each ask read every History line the group has ever made (about 700) to keep about 16.
--   * Switches and marks (task_log): "is this switch on?", the shared read of every switch, and the per-game marks the organizer's 5-second
--     check fingerprints were found through an index that has to go back to the table for every row (two reads per row), and the single-switch
--     questions read every switch row (about 70) to find one.
-- An index is a table of contents: it lets the database jump to the rows it needs instead of reading the whole table.
--
-- Five indexes:
-- 1. idx_audit_group_action_time: History lines by group, kind of line, time. The cancel-charge read, the late-fee reads and the money note read
--    only the lines of their own kind.
-- 2. idx_task_log_marks: every mark (a switch row or a game's mark) by group, game, name and time. "Is this switch on?" jumps straight to its
--    row; the shared read of all switches reads just the switch rows; the organizer's 5-second check reads "which marks does each game have"
--    already in the order it wants (no sort); the alert tick walks the games that matter instead of every mark ever made.
-- 3. idx_task_log_marks_by_name: the same marks by group and name first. Without it the "hidden games" read (one name, every game) is drawn
--    to index 2 and reads every game mark.
-- 4. idx_task_log_group_names: the rows that belong to no game, by group and name, whatever their kind. The CourtReserve read (every 5-minute
--    tick and every organizer Home) finds its few "cr_" rows by name instead of reading every switch row.
-- 5. idx_session_players_late_drops: only the seats dropped late (a handful), by player. The organizer Home's late-drop count reads those
--    instead of every game and every seat.
--
-- Additive only: no column, row, money record or answer changes. Nothing existing is dropped or rewritten. Code that does not know about these
-- indexes (every earlier build) works the same on the migrated database, so a code rollback needs NO database step.
-- Cost: each new History line or task_log row writes one or two extra index entries. A handful a day.
--
-- Rollback (each instant, touches no data):
--   DROP INDEX IF EXISTS idx_audit_group_action_time;
--   DROP INDEX IF EXISTS idx_task_log_marks;
--   DROP INDEX IF EXISTS idx_task_log_marks_by_name;
--   DROP INDEX IF EXISTS idx_task_log_group_names;
--   DROP INDEX IF EXISTS idx_session_players_late_drops;
CREATE INDEX IF NOT EXISTS idx_audit_group_action_time ON admin_audit_log (group_id, action, created_at);
CREATE INDEX IF NOT EXISTS idx_task_log_marks ON task_log (group_id, session_id, task, at) WHERE kind = 'mark';
CREATE INDEX IF NOT EXISTS idx_task_log_marks_by_name ON task_log (group_id, task, session_id, at) WHERE kind = 'mark';
CREATE INDEX IF NOT EXISTS idx_task_log_group_names ON task_log (group_id, task) WHERE session_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_session_players_late_drops ON session_players (player_id, session_id) WHERE late_drop_at IS NOT NULL;
