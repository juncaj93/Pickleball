-- Zip 159 (🎾159.venmo): "Venmo auto-paid". Alex approved ONE small new table (Dec 15, 2026). Nothing else changes.
--
-- Every Venmo "paid you" email the Venmo mail Worker (worker-mail/) reads becomes one row here, so ONE payment can never be counted twice
-- (Gmail re-forwarding the same email, or anyone replaying it, finds its Transaction ID already here and nothing happens).
--
-- PRIVACY: Alex's Gmail filter also forwards his personal Venmo payments (a cafe, a friend). A row that is NOT a match keeps only the
-- Transaction ID, the amount, the time and the result: payer, note, player, game and tournament stay NULL. Only a match ("marked_paid", or
-- "would_mark" while the switch is off) keeps the payer's name and the note (History needs them). The email itself is never kept anywhere.
-- Rows older than about 120 days are deleted by the site each time a new email arrives (server/venmoAutoPaid.ts).
--
--   id             random row id
--   group_id       the group
--   txn_id         Venmo's Transaction ID (NULL on a refused email that had none)
--   amount_cents   the amount, in cents (NULL on a refused email that had none)
--   received_at    when the site got it (ISO time)
--   result         'marked_paid' | 'would_mark' (a match while the switch was off) | 'no_match' | 'rejected' (failed a check)
--   player_id, session_id, tournament_id, payer, note: only on a match
--
-- One Transaction ID counts once: the unique index below covers every row but a refused one (a refused email can never use up a real
-- payment's ID). Reads: only Settings > Feature switches' one-line status (the newest row) and the duplicate check on each new email. No hot
-- page reads this table.
--
-- Additive only: nothing existing is changed, dropped or renamed. Older code never reads this table, so a code rollback needs NO database step.
-- Rollback (instant, loses only this table's own rows):
--   DROP INDEX IF EXISTS idx_venmo_seen_txn;
--   DROP INDEX IF EXISTS idx_venmo_seen_received;
--   DROP TABLE IF EXISTS venmo_seen;
CREATE TABLE IF NOT EXISTS venmo_seen (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id),
  txn_id TEXT,
  amount_cents INTEGER CHECK (amount_cents IS NULL OR amount_cents > 0),
  received_at TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('marked_paid', 'would_mark', 'no_match', 'rejected')),
  player_id TEXT,
  session_id TEXT,
  tournament_id TEXT,
  payer TEXT,
  note TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_venmo_seen_txn ON venmo_seen (group_id, txn_id) WHERE txn_id IS NOT NULL AND result <> 'rejected';
CREATE INDEX IF NOT EXISTS idx_venmo_seen_received ON venmo_seen (group_id, received_at);
