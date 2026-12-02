-- Zip 115, "Pick your partner" (shared/partner.ts): the third tournament style. Players pick their own partner at sign up; the organizer
-- approves each pair; the night is played exactly like Locked doubles (the format stays 'doubles', so every Locked doubles screen and rule
-- works unchanged). Alex OK'd this migration on the PREVIEW database (Tue Dec 1, 2026) and on LIVE (Wed Dec 2, 2026; run before the
-- Zip 115 code).
--
-- Additive only: ONE new nullable column on tournaments and FOUR new nullable columns on tournament_signups. Every row that exists today
-- (The Cold Open included) gets NULL in all of them, which means "not Pick your partner, nobody picked anyone": every screen reads exactly as
-- before. No existing table, column, row or index is changed, filled, dropped or renamed. Code from before Zip 115 never reads these columns,
-- so a code rollback needs NO database step.
--
--   tournaments.pick_partner          1: this tournament is Pick your partner (players pick their partner). NULL: Locked doubles or Americano as
--                                     before (the format column says which).
--   tournament_signups.partner_id     the player this player picked as a partner (a players.id), or NULL (the open list: no partner yet). Two
--                                     players who picked each other are a pair. No foreign key (a removed player simply reads as nobody).
--   tournament_signups.partner_at     when they picked (UTC ISO): the newest ask is the one shown first.
--   tournament_signups.team_name      the pair's team name (either teammate saves it; the same name is written to both rows; last save wins).
--   tournament_signups.pair_ok        when the organizer approved this pair (UTC ISO), written to both rows; cleared when the pair changes.
ALTER TABLE tournaments ADD COLUMN pick_partner INTEGER CHECK (pick_partner IS NULL OR pick_partner = 1);
ALTER TABLE tournament_signups ADD COLUMN partner_id TEXT;
ALTER TABLE tournament_signups ADD COLUMN partner_at TEXT;
ALTER TABLE tournament_signups ADD COLUMN team_name TEXT CHECK (team_name IS NULL OR length(team_name) BETWEEN 1 AND 24);
ALTER TABLE tournament_signups ADD COLUMN pair_ok TEXT;

-- Undo (only to remove the feature's data entirely; a code rollback never needs it):
--   ALTER TABLE tournament_signups DROP COLUMN pair_ok;
--   ALTER TABLE tournament_signups DROP COLUMN team_name;
--   ALTER TABLE tournament_signups DROP COLUMN partner_at;
--   ALTER TABLE tournament_signups DROP COLUMN partner_id;
--   ALTER TABLE tournaments DROP COLUMN pick_partner;
