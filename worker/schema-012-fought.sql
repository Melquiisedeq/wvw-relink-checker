-- Twelfth change to D1 "wvwrelink", after schema-011-fights.sql. One statement, run in the D1 console
-- BEFORE the Worker code that writes it merges. Without the table the readers' messages still go in;
-- only this write fails (Workers Logs: "fought": "failed", with the rows), and GET /api/fought answers 503.
-- What each team killed and lost in each skirmish, on the four maps together, one row once the next
-- skirmish shows (fightsEnded in worker/fights.mjs), none for a skirmish in which the game zeroed a map or
-- showed its old counts again. Kept for good: the daily cleanup deletes kills only.
-- Undo, after a revert of the code: DROP TABLE fought;
CREATE TABLE fought (
  match        TEXT    NOT NULL,   -- '1-1' .. '2-9'
  start        INTEGER NOT NULL,   -- the match's start_time, epoch ms
  skirmish     INTEGER NOT NULL,   -- 1 .. 84
  team_red     INTEGER,            -- the 5-digit team ids: a color is another team the next week;
  team_blue    INTEGER,            -- NULL when the body did not name them
  team_green   INTEGER,
  kills_red    INTEGER NOT NULL,
  kills_blue   INTEGER NOT NULL,
  kills_green  INTEGER NOT NULL,
  deaths_red   INTEGER NOT NULL,
  deaths_blue  INTEGER NOT NULL,
  deaths_green INTEGER NOT NULL,
  since        INTEGER NOT NULL,   -- epoch s: the stretch the counts cover, short of the
  until        INTEGER NOT NULL,   -- skirmish when the game's API stood still
  at           INTEGER NOT NULL,   -- epoch s by the Worker's clock, when written
  PRIMARY KEY (match, start, skirmish)
) WITHOUT ROWID;
