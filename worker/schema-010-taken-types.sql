-- Tenth change to D1 "wvwrelink", after schema-009-notes-no-wait.sql. One statement, run in the
-- D1 console BEFORE the Worker code that reads it merges: without the column every message with a
-- match body and /api/latest are a 503.
-- What each team took this week by type of objective, counted and estimated apart, and the trial of
-- the estimate, as JSON (storedTypes in worker/index.mjs).
ALTER TABLE latest ADD COLUMN taken_types TEXT;
