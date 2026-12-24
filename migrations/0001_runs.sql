CREATE TABLE runs (
  id TEXT PRIMARY KEY,          -- the signed run id, so one flight can be scored once
  player TEXT NOT NULL,         -- hash of a random id kept in the player's browser
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  gems INTEGER NOT NULL,
  chain INTEGER NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX runs_score ON runs (score DESC);
CREATE INDEX runs_at ON runs (at);
CREATE INDEX runs_player ON runs (player, score DESC);
