-- Zip 186 (🎾186.venmo): "Remember senders". Alex approved this ONE small database change (Dec 23, 2026). Nothing existing changes.
--
-- One row per Venmo sender the site was taught about, by Alex's own taps:
--   a player      he applied a payment to the player whose first name fits the sender's ("Chris Vance" is "Christopher V."): the next payment from
--                 that Venmo name matches like the player's own name. Money sent for someone else never makes a row.
--   not a player  he tapped "Always ignore <first name>": later payments skip the Home card and show as Ignored.
--
--   payer          the sender's Venmo name, small letters and single spaces (Venmo's email never shows their @username)
--   player_id      the player this sender is, or NULL
--   always_ignore  1: "Always ignore" is on (only without a player)
--   taught_by      the venmo_seen id of the payment that taught it: "Change game" or "Not pickleball" on that payment deletes the row
--
-- Private (names of people who sent Alex money): never in a player's answer and not in the backup copies, like venmo_seen and venmo_held.
--
-- Additive only. Older code never reads it, so a code rollback needs NO database step. Rollback:
--   DROP TABLE IF EXISTS venmo_senders;
CREATE TABLE IF NOT EXISTS venmo_senders (
  group_id TEXT NOT NULL REFERENCES groups(id),
  payer TEXT NOT NULL,
  player_id TEXT,
  always_ignore INTEGER NOT NULL DEFAULT 0,
  taught_by TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (group_id, payer)
);
