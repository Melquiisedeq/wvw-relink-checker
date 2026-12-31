-- Eleventh change to D1 "wvwrelink", after schema-010-taken-types.sql. One statement, run in the
-- D1 console BEFORE the Worker code that reads it merges: without the column every message with a
-- match body and /api/latest are a 503. The code from before it leaves the column alone.
-- The kills and deaths of each team on each map: the last half hour's readings and the one the
-- running skirmish began with, as JSON (fightsNext in worker/fights.mjs).
-- Undo, after a revert of the code: ALTER TABLE latest DROP COLUMN fights;
ALTER TABLE latest ADD COLUMN fights TEXT;
