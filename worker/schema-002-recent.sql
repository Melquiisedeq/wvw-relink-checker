-- Second change to D1 "wvwrelink", after schema.sql. One statement, one
-- Execute in the console. Created before the Worker code that writes it merges.

-- The last 30 minutes of kills, rebuilt when a message lets in a line, or when
-- one of the kills script comes KILLS_SKIP_MS (worker/index.mjs) after the last rebuild, and read by
-- GET /api/kills. One row, so a read costs one row of D1's 5 million a day
-- whatever it asks: a query over the kills table would cost one row per match
-- per tick of those 30 minutes, and reading it by time alone scans all of it -
-- enough of those would stop the database, writes included, until 00:00 UTC.
CREATE TABLE recent (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER NOT NULL, rows TEXT NOT NULL);
