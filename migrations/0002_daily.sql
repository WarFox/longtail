-- The day (days since 1970, UTC) a daily flight belongs to, or NULL for an endless flight.
ALTER TABLE runs ADD COLUMN daily INTEGER;
CREATE INDEX runs_daily ON runs (daily, score DESC);
