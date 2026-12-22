-- Zip 175 (🎾175.venmo): "Venmo you can trust". Alex approved this ONE database change (Dec 21, 2026). Nothing existing changes.
--
-- 1. venmo_seen.reason: a short code for why an email was ignored ("amount", "two_games", ...; shared/venmoAutoPaid.ts VenmoReason), so the
--    Settings line can say it in plain words. Never a name or a note. NULL on a match and on every row from before this change.
-- 2. venmo_held: a real payment to Alex the site could not match by itself, kept ONLY until he answers its card on Home (Mark paid, Pick who
--    or Ignore), the seat is marked paid by anyone, or 14 days pass. Then the row is deleted. Nothing is ever kept here for a payment that
--    matched, that was already paid, or that was not to him, and nothing at all while the "Venmo auto-paid" switch is off.
--
--   id             the same id as the email's venmo_seen row
--   amount_cents   the amount
--   payer          the payer's Venmo name (NULL on an unknown email)
--   note           the note, only when it is one of the site's own (a personal note never leaves the mail Worker), else NULL
--   subject        only on an unknown "paid" email: its subject line
--   received_at    when the site got it (ISO time)
--   player_id, session_id, tournament_id   who and which game or tournament the note names, when that much is certain
--
-- Additive only. Older code never reads either, so a code rollback needs NO database step. Not in the backup copies (private, short-lived).
-- Rollback:
--   DROP TABLE IF EXISTS venmo_held;
--   ALTER TABLE venmo_seen DROP COLUMN reason;
ALTER TABLE venmo_seen ADD COLUMN reason TEXT;
CREATE TABLE IF NOT EXISTS venmo_held (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payer TEXT,
  note TEXT,
  subject TEXT,
  received_at TEXT NOT NULL,
  player_id TEXT,
  session_id TEXT,
  tournament_id TEXT
);
