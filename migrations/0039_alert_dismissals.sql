-- Zip 178 (🎾178.saved-x): "Alerts you X out stay gone on every phone". Alex approved ONE small new table (Dec 21, 2026).
-- One row per alert a player closed: who, which alert (the same text the phone used to remember), and when. Rows older than 90 days are
-- deleted when a new one is saved (server/dismissals.ts). Not in the backup file (losing them only shows an old alert once more).
-- Additive only. Older code never reads it, so a code rollback needs NO database step. Undo: DROP TABLE IF EXISTS alert_dismissals;
CREATE TABLE IF NOT EXISTS alert_dismissals (
  group_id TEXT NOT NULL REFERENCES groups(id),
  player_id TEXT NOT NULL,
  alert_key TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (group_id, player_id, alert_key)
);
