-- A season starts when the rules change enough that old scores can't be compared with new ones.
ALTER TABLE runs ADD COLUMN season INTEGER NOT NULL DEFAULT 1;
CREATE INDEX runs_season ON runs (season, daily, score DESC);
