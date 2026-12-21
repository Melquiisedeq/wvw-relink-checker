-- Ninth change to D1 "wvwrelink", after schema-008-taken.sql. Run in the D1 console, one
-- Execute per statement, BEFORE the Worker code that stops writing these columns merges
-- (they are NOT NULL: the new code's inserts fail while they exist). Until the merge, a push
-- that arrives in between fails once and the next one (6 h) carries it.
-- A hotfix's line goes out with the reading that brings it: no wait, so nothing to count.
ALTER TABLE note_line DROP COLUMN seen;
ALTER TABLE note_line DROP COLUMN last;
ALTER TABLE note_served DROP COLUMN ripe;
-- Forces the next reading through the whole path, which rebuilds the published lines: without it
-- the same reading as the last one only moves `wiki`, and the lines that were waiting stay out.
UPDATE note_served SET push = '';
