-- Zip 183 (🎾183.quick tourney): "Quick tourney", a fun tournament made from a normal game. Alex approved an additive change (Dec 23, 2026).
-- Five NEW tables, nothing else: no column, row or index of an existing table changes. A Quick tourney lives entirely here, so it can run while
-- a planned tournament (the tournaments table) is open and nothing that reads planned tournaments (medals, champions, tickets, credit, levels,
-- History) ever sees one. The teams, games and ties tables have the same columns as the planned ones, so the same schedule, scoring and
-- standings code runs on them (server/quick.ts quickDb).
--   quick_tourneys  one row per Quick tourney: its game (session_id), the format, the courts and the time, and at the end the final standings.
--                   status: 'tickets' (set up or being played: the word the shared night code reads), 'ended', 'canceled' (thrown away).
--                   game_starts_at, game_ends_at: the game's own times it was set up with (the game moved later: it follows).
--   quick_people    who plays: a player (person_of) or a guest (person_of NULL, guest_of = the player who brought them). `player_id` is this
--                   row's own id: the shared code calls it that, and a guest has no players row.
-- No table here points at an existing table (plain ids), so nothing that removes a player or a game can ever be stopped by a Quick tourney.
-- Older code never reads any of it, so a code rollback needs NO database step.
-- Undo (drops every Quick tourney): DROP TABLE quick_ties; DROP TABLE quick_games; DROP TABLE quick_teams; DROP TABLE quick_people; DROP TABLE quick_tourneys;
CREATE TABLE quick_tourneys (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  name TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('doubles', 'americano')),
  pick_partner INTEGER CHECK (pick_partner = 1),
  courts INTEGER NOT NULL CHECK (courts IN (1, 2)),
  court_numbers TEXT,
  final_date TEXT NOT NULL,
  start_minutes INTEGER NOT NULL,
  minutes INTEGER NOT NULL CHECK (minutes > 0),
  game_starts_at TEXT NOT NULL,
  game_ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'tickets' CHECK (status IN ('tickets', 'ended', 'canceled')),
  teams_at TEXT,
  paused_at TEXT,
  award_pick TEXT,
  ended_at TEXT,
  ended_early INTEGER NOT NULL DEFAULT 0 CHECK (ended_early IN (0, 1)),
  results TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- One Quick tourney at a time per game.
CREATE UNIQUE INDEX quick_one_per_game ON quick_tourneys(session_id) WHERE status = 'tickets';
CREATE INDEX quick_by_group ON quick_tourneys(group_id, status, final_date);

CREATE TABLE quick_people (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  tournament_id TEXT NOT NULL REFERENCES quick_tourneys(id),
  group_id TEXT NOT NULL,
  person_of TEXT,
  guest_of TEXT,
  display_name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'in',
  picked_level INTEGER NOT NULL,
  approved_level INTEGER,
  dates TEXT NOT NULL DEFAULT '[]',
  joined_at TEXT NOT NULL,
  backed_out_at TEXT,
  partner_id TEXT,
  partner_at TEXT,
  team_name TEXT,
  pair_ok TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (player_id = id),
  CHECK ((person_of IS NULL) <> (guest_of IS NULL))
);
CREATE INDEX quick_people_by_tourney ON quick_people(tournament_id);

CREATE TABLE quick_teams (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES quick_tourneys(id),
  seat INTEGER NOT NULL CHECK (seat BETWEEN 1 AND 8),
  name TEXT NOT NULL,
  player_a TEXT REFERENCES quick_people(id),
  player_b TEXT REFERENCES quick_people(id),
  pool TEXT CHECK (pool IN ('A', 'B')),
  out_at TEXT,
  changed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tournament_id, seat)
);

CREATE TABLE quick_games (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES quick_tourneys(id),
  num INTEGER NOT NULL CHECK (num >= 1),
  round INTEGER NOT NULL CHECK (round >= 1),
  court INTEGER NOT NULL CHECK (court IN (1, 2)),
  stage TEXT NOT NULL CHECK (stage IN ('pool', 'semi', 'final', 'third', 'tie')),
  pool TEXT CHECK (pool IN ('A', 'B')),
  slot_a TEXT NOT NULL,
  slot_b TEXT NOT NULL,
  play_to INTEGER NOT NULL CHECK (play_to IN (5, 7, 9, 11)),
  claim TEXT CHECK (claim IN ('a', 'b')),
  claim_at TEXT,
  claim_by TEXT,
  disputed_at TEXT,
  winner TEXT CHECK (winner IN ('a', 'b')),
  result_at TEXT,
  result_by TEXT CHECK (result_by IN ('players', 'organizer', 'skipped')),
  skipped INTEGER NOT NULL DEFAULT 0 CHECK (skipped IN (0, 1)),
  seat_a INTEGER,
  seat_b INTEGER,
  score_a INTEGER,
  score_b INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tournament_id, num),
  CHECK (skipped = 0 OR winner IS NULL)
);

CREATE TABLE quick_ties (
  id TEXT PRIMARY KEY,
  tournament_id TEXT NOT NULL REFERENCES quick_tourneys(id),
  tie_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('wheel', 'pick')),
  bye_seat INTEGER,
  picks TEXT,
  game_a INTEGER,
  game_b INTEGER,
  spun_by TEXT,
  spun_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tournament_id, tie_key)
);
