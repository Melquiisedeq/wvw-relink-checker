-- Eighth change to D1 "wvwrelink", after schema-007-notes.sql. Eight statements,
-- one per Execute in the console. Without the columns every message with a match body
-- and /api/latest are a 503: they come before the Worker code that reads them.
-- What each team took this week, counted by the Worker from the readers' bodies
-- (takenNext in worker/index.mjs): the capture points and the flips of each team,
-- since the week began or since these columns came, whichever is later.
ALTER TABLE latest ADD COLUMN taken_red INTEGER;
ALTER TABLE latest ADD COLUMN taken_blue INTEGER;
ALTER TABLE latest ADD COLUMN taken_green INTEGER;
ALTER TABLE latest ADD COLUMN flips_red INTEGER;
ALTER TABLE latest ADD COLUMN flips_blue INTEGER;
ALTER TABLE latest ADD COLUMN flips_green INTEGER;
-- Each map's flips of the last 30 minutes, epoch s as the game dates them (takenAt), by the team that took them:
-- {"<map id>": [[red], [blue], [green]]}.
ALTER TABLE latest ADD COLUMN flip_times TEXT;
-- Each counted objective of the stored body as [id, team (0 red, 1 blue, 2 green, -1 none),
-- capture value, when it was last taken (epoch s, 0 with no date)]: what the next body is compared with, without parsing the stored one.
ALTER TABLE latest ADD COLUMN owners TEXT;
